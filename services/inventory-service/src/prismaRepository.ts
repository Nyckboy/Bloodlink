import { Prisma, PrismaClient } from '../generated/prisma';
import { BLOOD_TYPES, BloodType } from '@bloodlink/domain';
import type { IdempotencyStore } from '@bloodlink/events';
import type { Center, CenterInput, CenterStatus, InventoryRepository, MovementReason, Stock } from './model';

type CenterRow = Awaited<ReturnType<PrismaClient['center']['findFirstOrThrow']>>;
type StockRow = Awaited<ReturnType<PrismaClient['stock']['findFirstOrThrow']>>;

const toCenter = (c: CenterRow): Center => ({
  id: c.id,
  name: c.name,
  city: c.city,
  address: c.address,
  lat: c.lat,
  lng: c.lng,
  phone: c.phone,
  openingHours: c.openingHours,
  status: c.status as CenterStatus,
  rejectionReason: c.rejectionReason,
  createdBy: c.createdBy,
  createdAt: c.createdAt.toISOString()
});

const toStock = (s: StockRow): Stock => ({
  centerId: s.centerId,
  bloodType: s.bloodType as BloodType,
  units: s.units,
  minThreshold: s.minThreshold,
  updatedAt: s.updatedAt.toISOString()
});

export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createCenter(agentId: string, input: CenterInput, defaultThreshold: number): Promise<Center> {
    const center = await this.prisma.$transaction(async (tx) => {
      const c = await tx.center.create({ data: { ...input, createdBy: agentId } });
      await tx.centerMember.create({ data: { keycloakId: agentId, centerId: c.id } });
      await tx.stock.createMany({
        data: BLOOD_TYPES.map((bloodType) => ({ centerId: c.id, bloodType, minThreshold: defaultThreshold }))
      });
      return c;
    });
    return toCenter(center);
  }

  async findCenter(id: string) {
    const c = await this.prisma.center.findUnique({ where: { id } }).catch((err) => {
      // Not a UUID: treat as not found
      if (err instanceof Prisma.PrismaClientKnownRequestError) return null;
      throw err;
    });
    return c ? toCenter(c) : null;
  }

  async listMembers(centerId: string) {
    const rows = await this.prisma.centerMember.findMany({
      where: { centerId },
      select: { keycloakId: true }
    });
    return rows.map((r) => r.keycloakId);
  }

  async findCenterByMember(keycloakId: string) {
    const m = await this.prisma.centerMember.findUnique({ where: { keycloakId }, include: { center: true } });
    return m ? toCenter(m.center) : null;
  }

  async listCenters(status?: CenterStatus) {
    const rows = await this.prisma.center.findMany({
      where: status ? { status } : undefined,
      orderBy: [{ createdAt: 'desc' }]
    });
    return rows.map(toCenter);
  }

  async setCenterStatus(id: string, status: CenterStatus, reason: string | null) {
    return toCenter(
      await this.prisma.center.update({ where: { id }, data: { status, rejectionReason: reason } })
    );
  }

  async listStocks(centerId?: string) {
    return (await this.prisma.stock.findMany({ where: centerId ? { centerId } : undefined })).map(toStock);
  }

  async applyMovement(
    centerId: string,
    bloodType: BloodType,
    delta: number,
    reason: MovementReason,
    actorId: string | null
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Single atomic statement: no lost update when two agents move stock at the same time.
      const rows = await tx.$queryRaw<{ units: number; min_threshold: number }[]>`
        UPDATE stocks SET units = units + ${delta}, updated_at = now()
        WHERE center_id = ${centerId}::uuid AND blood_type = ${bloodType} AND units + ${delta} >= 0
        RETURNING units, min_threshold`;
      if (rows.length === 0) return null;
      const after = rows[0].units;
      await tx.stockMovement.create({
        data: { centerId, bloodType, delta, unitsAfter: after, reason, actorId }
      });
      return { before: after - delta, after, minThreshold: rows[0].min_threshold };
    });
  }

  async setThreshold(centerId: string, bloodType: BloodType, minThreshold: number) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.stock.findUniqueOrThrow({
        where: { centerId_bloodType: { centerId, bloodType } }
      });
      await tx.stock.update({ where: { id: current.id }, data: { minThreshold } });
      return { units: current.units, previousThreshold: current.minThreshold };
    });
  }

  async movementsSince(centerId: string, since: Date) {
    const rows = await this.prisma.stockMovement.findMany({
      where: { centerId, createdAt: { gte: since } },
      select: { bloodType: true, delta: true, createdAt: true }
    });
    return rows.map((r) => ({
      bloodType: r.bloodType as BloodType,
      delta: r.delta,
      at: r.createdAt.toISOString()
    }));
  }

  async recordForecastAlert(centerId: string, bloodType: BloodType, week: number) {
    try {
      await this.prisma.forecastAlert.create({ data: { centerId, bloodType, week } });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
  }

  async insertHistory(
    centerId: string,
    rows: { bloodType: BloodType; delta: number; reason: MovementReason; at: Date }[]
  ) {
    // unitsAfter is not meaningful for synthetic history: the current level is kept.
    await this.prisma.stockMovement.createMany({
      data: rows.map((r) => ({
        centerId,
        bloodType: r.bloodType,
        delta: r.delta,
        unitsAfter: 0,
        reason: r.reason,
        actorId: null,
        note: 'dev history',
        createdAt: r.at
      }))
    });
  }

  async ping() {
    await this.prisma.$queryRaw`SELECT 1`;
    return true;
  }
}

export class PrismaIdempotencyStore implements IdempotencyStore {
  constructor(private readonly prisma: PrismaClient) {}
  async tryRecord(eventId: string, consumer: string) {
    try {
      await this.prisma.processedEvent.create({ data: { eventId, consumer } });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
  }
  async forget(eventId: string, consumer: string) {
    await this.prisma.processedEvent.deleteMany({ where: { eventId, consumer } });
  }
}
