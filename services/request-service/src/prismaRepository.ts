import { Prisma, PrismaClient } from '../generated/prisma';
import type { BloodType } from '@bloodlink/domain';
import type { IdempotencyStore } from '@bloodlink/events';
import type {
  DonorAlert,
  DonorResponse,
  NewRequest,
  RequestRepository,
  RequestStatus,
  ResponseCounts,
  ResponseStatus,
  Suggestion,
  Target,
  UrgentRequest,
  Urgency
} from './model';

type RequestRow = Awaited<ReturnType<PrismaClient['urgentRequest']['findFirstOrThrow']>>;
type ResponseRow = Awaited<ReturnType<PrismaClient['requestResponse']['findFirstOrThrow']>>;
type SuggestionRow = Awaited<ReturnType<PrismaClient['stockSuggestion']['findFirstOrThrow']>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRequest = (r: RequestRow): UrgentRequest => ({
  id: r.id,
  centerId: r.centerId,
  centerName: r.centerName,
  centerAddress: r.centerAddress,
  centerLat: r.centerLat,
  centerLng: r.centerLng,
  requiredTypes: r.requiredTypes as BloodType[],
  unitsNeeded: r.unitsNeeded,
  urgency: r.urgency as Urgency,
  deadline: r.deadline.toISOString(),
  status: r.status as RequestStatus,
  notes: r.notes,
  createdBy: r.createdBy,
  notifiedCount: r.notifiedCount,
  closedAt: r.closedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString()
});

const toResponse = (r: ResponseRow): DonorResponse => ({
  id: r.id,
  requestId: r.requestId,
  donorId: r.donorId,
  bloodType: r.bloodType as BloodType,
  distanceKm: r.distanceKm,
  status: r.status as ResponseStatus,
  donationId: r.donationId,
  respondedAt: r.respondedAt.toISOString()
});

const toSuggestion = (s: SuggestionRow): Suggestion => ({
  id: s.id,
  centerId: s.centerId,
  bloodType: s.bloodType as BloodType,
  units: s.units,
  minThreshold: s.minThreshold,
  createdAt: s.createdAt.toISOString()
});

const emptyCounts = (): ResponseCounts => ({
  accepted: 0,
  declined: 0,
  arrived: 0,
  donated: 0,
  notEligible: 0
});
const COUNT_KEY: Record<ResponseStatus, keyof ResponseCounts> = {
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  ARRIVED: 'arrived',
  DONATED: 'donated',
  NOT_ELIGIBLE: 'notEligible'
};

export class PrismaRequestRepository implements RequestRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createRequest(data: NewRequest) {
    return toRequest(
      await this.prisma.urgentRequest.create({ data: { ...data, deadline: new Date(data.deadline) } })
    );
  }

  async addTargets(requestId: string, targets: Target[], wave: number) {
    const { count } = await this.prisma.requestTarget.createMany({
      data: targets.map((t) => ({ requestId, ...t, wave })),
      skipDuplicates: true
    });
    await this.prisma.urgentRequest.update({
      where: { id: requestId },
      data: { notifiedCount: { increment: count } }
    });
    return count;
  }

  async findRequest(id: string) {
    if (!UUID.test(id)) return null;
    const r = await this.prisma.urgentRequest.findUnique({ where: { id } });
    return r ? toRequest(r) : null;
  }

  private async countsFor(requestIds: string[]) {
    const map = new Map<string, ResponseCounts>(requestIds.map((id) => [id, emptyCounts()]));
    if (requestIds.length === 0) return map;
    const rows = await this.prisma.requestResponse.groupBy({
      by: ['requestId', 'status'],
      where: { requestId: { in: requestIds } },
      _count: { _all: true }
    });
    for (const row of rows)
      map.get(row.requestId)![COUNT_KEY[row.status as ResponseStatus]] = row._count._all;
    return map;
  }

  async listByCenter(centerId: string) {
    const rows = await this.prisma.urgentRequest.findMany({
      where: { centerId },
      orderBy: { createdAt: 'desc' }
    });
    const counts = await this.countsFor(rows.map((r) => r.id));
    return rows
      .map((r) => ({ ...toRequest(r), counts: counts.get(r.id)! }))
      .sort((a, b) => Number(b.status === 'OPEN') - Number(a.status === 'OPEN'));
  }

  async counts(requestId: string) {
    return (await this.countsFor([requestId])).get(requestId)!;
  }

  async findTarget(requestId: string, donorId: string) {
    if (!UUID.test(requestId)) return null;
    const t = await this.prisma.requestTarget.findUnique({
      where: { requestId_donorId: { requestId, donorId } }
    });
    return t ? { donorId: t.donorId, bloodType: t.bloodType as BloodType, distanceKm: t.distanceKm } : null;
  }

  async listAlertsForDonor(donorId: string): Promise<DonorAlert[]> {
    const targets = await this.prisma.requestTarget.findMany({
      where: { donorId, request: { status: 'OPEN' } },
      include: { request: true },
      orderBy: { notifiedAt: 'desc' }
    });
    const responses = await this.prisma.requestResponse.findMany({
      where: { donorId, requestId: { in: targets.map((t) => t.requestId) } }
    });
    const mine = new Map(responses.map((r) => [r.requestId, r.status as ResponseStatus]));
    return targets.map((t) => ({
      request: toRequest(t.request),
      distanceKm: t.distanceKm,
      myResponse: mine.get(t.requestId) ?? null
    }));
  }

  async findResponse(id: string) {
    if (!UUID.test(id)) return null;
    const r = await this.prisma.requestResponse.findUnique({ where: { id } });
    return r ? toResponse(r) : null;
  }

  async findResponseOf(requestId: string, donorId: string) {
    const r = await this.prisma.requestResponse.findUnique({
      where: { requestId_donorId: { requestId, donorId } }
    });
    return r ? toResponse(r) : null;
  }

  async listResponses(requestId: string) {
    const rows = await this.prisma.requestResponse.findMany({
      where: { requestId },
      orderBy: { respondedAt: 'asc' }
    });
    return rows.map(toResponse);
  }

  async upsertResponse(requestId: string, target: Target, status: ResponseStatus) {
    const r = await this.prisma.requestResponse.upsert({
      where: { requestId_donorId: { requestId, donorId: target.donorId } },
      create: {
        requestId,
        donorId: target.donorId,
        bloodType: target.bloodType,
        distanceKm: target.distanceKm,
        status
      },
      update: { status, respondedAt: new Date() }
    });
    return toResponse(r);
  }

  async updateResponse(id: string, status: ResponseStatus, donationId?: string) {
    return toResponse(
      await this.prisma.requestResponse.update({ where: { id }, data: { status, donationId } })
    );
  }

  async closeRequest(id: string, status: Exclude<RequestStatus, 'OPEN'>) {
    // Conditional update: two closers (auto-close and expiry job) cannot both win.
    const { count } = await this.prisma.urgentRequest.updateMany({
      where: { id, status: 'OPEN' },
      data: { status, closedAt: new Date() }
    });
    return count === 1;
  }

  async findOverdue(now: Date) {
    const rows = await this.prisma.urgentRequest.findMany({
      where: { status: 'OPEN', deadline: { lt: now } }
    });
    return rows.map(toRequest);
  }

  async upsertSuggestion(s: Omit<Suggestion, 'id' | 'createdAt'>) {
    const existing = await this.prisma.stockSuggestion.findFirst({
      where: { centerId: s.centerId, bloodType: s.bloodType, status: 'OPEN' }
    });
    const row = existing
      ? await this.prisma.stockSuggestion.update({
          where: { id: existing.id },
          data: { units: s.units, minThreshold: s.minThreshold }
        })
      : await this.prisma.stockSuggestion.create({ data: s });
    return toSuggestion(row);
  }

  async listSuggestions(centerId: string) {
    const rows = await this.prisma.stockSuggestion.findMany({
      where: { centerId, status: 'OPEN' },
      orderBy: { createdAt: 'desc' }
    });
    return rows.map(toSuggestion);
  }

  async closeSuggestion(id: string, centerId: string, status: 'USED' | 'DISMISSED') {
    if (!UUID.test(id)) return false;
    const { count } = await this.prisma.stockSuggestion.updateMany({
      where: { id, centerId, status: 'OPEN' },
      data: { status }
    });
    return count === 1;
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
