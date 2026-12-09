import { BLOOD_TYPES, BloodType, computeStockStatus, crossedBelowThreshold } from '@bloodlink/domain';
import { createEvent, EventEnvelope } from '@bloodlink/events';
import { HttpError } from '@bloodlink/common';
import type { Center, CenterInput, CenterStatus, InventoryRepository, Stock, StockView } from './model';

export const SERVICE_NAME = 'inventory-service';
export const DEFAULT_THRESHOLD = 10;
/** A whole-blood donation gives one bag. */
export const UNITS_PER_DONATION = 1;

export interface Publisher {
  publish(event: EventEnvelope): Promise<void>;
}
export interface Ctx {
  correlationId?: string;
}
type Log = { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };

const view = (s: Stock): StockView => ({ ...s, status: computeStockStatus(s.units, s.minThreshold) });
const sortStocks = (a: Stock, b: Stock) =>
  BLOOD_TYPES.indexOf(a.bloodType) - BLOOD_TYPES.indexOf(b.bloodType);

export class InventoryService {
  constructor(
    private readonly repo: InventoryRepository,
    private readonly publisher: Publisher,
    private readonly logger: Log
  ) {}

  // ---------- Centres ----------

  /** I-01: an agent registers their centre; it stays PENDING until an admin verifies it. */
  async registerCenter(agentId: string, input: CenterInput): Promise<Center> {
    if (await this.repo.findCenterByMember(agentId))
      throw HttpError.conflict('You are already linked to a centre');
    return this.repo.createCenter(agentId, input, DEFAULT_THRESHOLD);
  }

  async myCenter(agentId: string): Promise<Center> {
    const center = await this.repo.findCenterByMember(agentId);
    if (!center) throw HttpError.notFound('No centre registered for this account yet');
    return center;
  }

  listCenters(status?: CenterStatus): Promise<Center[]> {
    return this.repo.listCenters(status);
  }

  /** Public information of a verified centre (donors see where to go). */
  async publicCenter(id: string) {
    const c = await this.repo.findCenter(id);
    if (!c || c.status !== 'VERIFIED') throw HttpError.notFound('Centre not found');
    const { id: cid, name, city, address, lat, lng, phone, openingHours } = c;
    return { id: cid, name, city, address, lat, lng, phone, openingHours };
  }

  async setCenterStatus(id: string, status: 'VERIFIED' | 'REJECTED', reason?: string): Promise<Center> {
    const c = await this.repo.findCenter(id);
    if (!c) throw HttpError.notFound('Centre not found');
    return this.repo.setCenterStatus(id, status, status === 'REJECTED' ? (reason ?? null) : null);
  }

  // ---------- Stock ----------

  private async verifiedCenterOf(agentId: string): Promise<Center> {
    const center = await this.myCenter(agentId);
    if (center.status !== 'VERIFIED') {
      throw HttpError.forbidden('Your centre must be verified by an administrator first');
    }
    return center;
  }

  async myStocks(agentId: string): Promise<StockView[]> {
    const center = await this.myCenter(agentId);
    return (await this.repo.listStocks(center.id)).sort(sortStocks).map(view);
  }

  /** I-02 + I-03: moves bags in or out and publishes stock.low when the threshold is crossed. */
  async move(agentId: string, bloodType: BloodType, delta: number, ctx: Ctx = {}) {
    const center = await this.verifiedCenterOf(agentId);
    const result = await this.repo.applyMovement(
      center.id,
      bloodType,
      delta,
      delta > 0 ? 'IN' : 'OUT',
      agentId
    );
    if (!result) {
      throw HttpError.badRequest(`Cannot remove ${Math.abs(delta)} bag(s): not enough ${bloodType} in stock`);
    }
    const lowAlert = crossedBelowThreshold(result.before, result.after, result.minThreshold);
    if (lowAlert) await this.publishLow(center.id, bloodType, result.after, result.minThreshold, ctx);
    return {
      bloodType,
      units: result.after,
      minThreshold: result.minThreshold,
      status: computeStockStatus(result.after, result.minThreshold),
      lowAlert
    };
  }

  /** Raising the threshold above the current level counts as crossing it (publishes stock.low). */
  async setThreshold(agentId: string, bloodType: BloodType, minThreshold: number, ctx: Ctx = {}) {
    const center = await this.verifiedCenterOf(agentId);
    const { units, previousThreshold } = await this.repo.setThreshold(center.id, bloodType, minThreshold);
    const lowAlert = units > previousThreshold && units <= minThreshold;
    if (lowAlert) await this.publishLow(center.id, bloodType, units, minThreshold, ctx);
    return { bloodType, units, minThreshold, status: computeStockStatus(units, minThreshold), lowAlert };
  }

  /** I-04: national dashboard for admins. */
  async overview() {
    const [centers, stocks] = await Promise.all([this.repo.listCenters('VERIFIED'), this.repo.listStocks()]);
    const verified = new Set(centers.map((c) => c.id));
    const relevant = stocks.filter((s) => verified.has(s.centerId));
    const national = BLOOD_TYPES.map((bloodType) => {
      const rows = relevant.filter((s) => s.bloodType === bloodType);
      const units = rows.reduce((n, s) => n + s.units, 0);
      const minThreshold = rows.reduce((n, s) => n + s.minThreshold, 0);
      return {
        bloodType,
        units,
        minThreshold,
        status: computeStockStatus(units, minThreshold),
        centersBelowThreshold: rows.filter((s) => s.units <= s.minThreshold).length
      };
    });
    return {
      national,
      centers: centers.map((c) => ({
        id: c.id,
        name: c.name,
        city: c.city,
        stocks: relevant
          .filter((s) => s.centerId === c.id)
          .sort(sortStocks)
          .map(view)
      }))
    };
  }

  // ---------- Internal (service to service) ----------

  async memberCenter(keycloakId: string) {
    const c = await this.repo.findCenterByMember(keycloakId);
    if (!c) throw HttpError.notFound('No centre for this agent');
    return {
      id: c.id,
      name: c.name,
      city: c.city,
      address: c.address,
      lat: c.lat,
      lng: c.lng,
      status: c.status
    };
  }

  // ---------- Events ----------

  /** donation.confirmed: one more bag of the donor's type in the centre's stock. */
  async onDonationConfirmed(centerId: string, bloodType: BloodType): Promise<void> {
    const center = await this.repo.findCenter(centerId);
    if (!center) throw new Error(`Unknown centre ${centerId}`);
    const result = await this.repo.applyMovement(centerId, bloodType, UNITS_PER_DONATION, 'DONATION', null);
    if (!result) throw new Error('Stock update failed');
  }

  private async publishLow(
    centerId: string,
    bloodType: BloodType,
    units: number,
    minThreshold: number,
    ctx: Ctx
  ) {
    try {
      await this.publisher.publish(
        createEvent(
          'stock.low',
          { centerId, bloodType, units, minThreshold },
          { source: SERVICE_NAME, correlationId: ctx.correlationId }
        )
      );
    } catch (err) {
      this.logger.error({ err, centerId, bloodType }, 'Failed to publish stock.low');
    }
  }
}
