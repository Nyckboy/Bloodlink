import {
  BLOOD_TYPES,
  BloodType,
  computeStockStatus,
  crossedBelowThreshold,
  FORECAST_LOOKBACK_DAYS,
  forecastStock,
  forecastWeek
} from '@bloodlink/domain';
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
    private readonly logger: Log,
    private readonly now: () => Date = () => new Date()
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
  private toPublic(c: Center) {
    const { id, name, city, address, lat, lng, phone, openingHours } = c;
    return { id, name, city, address, lat, lng, phone, openingHours };
  }

  async publicCenter(id: string) {
    const c = await this.repo.findCenter(id);
    if (!c || c.status !== 'VERIFIED') throw HttpError.notFound('Centre not found');
    return this.toPublic(c);
  }

  /** Verified centres only: the map for donors and the centre picker of community requests. */
  async directory() {
    return (await this.repo.listCenters('VERIFIED')).map((c) => this.toPublic(c));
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

  /** Agents to notify about their centre (notification-service). */
  async centerMembers(centerId: string) {
    return { centerId, agentIds: await this.repo.listMembers(centerId) };
  }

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

  // ---------- Shortage forecast ----------

  /** Days left per blood type, from the last 28 days of movements (see @bloodlink/domain forecast). */
  async forecastFor(center: Center) {
    const now = this.now();
    const since = new Date(now.getTime() - FORECAST_LOOKBACK_DAYS * 86_400_000);
    const [stocks, movements] = await Promise.all([
      this.repo.listStocks(center.id),
      this.repo.movementsSince(center.id, since)
    ]);
    return stocks.sort(sortStocks).map((s) => ({
      bloodType: s.bloodType,
      units: s.units,
      ...forecastStock(
        s.units,
        movements.filter((m) => m.bloodType === s.bloodType),
        now
      )
    }));
  }

  async myForecast(agentId: string) {
    return this.forecastFor(await this.verifiedCenterOf(agentId));
  }

  /**
   * Hourly job: a type that runs out within 7 days is announced once a week per centre,
   * so notification-service invites eligible donors of that exact type before the crisis.
   */
  async runShortageForecast(): Promise<number> {
    const week = forecastWeek(this.now());
    let announced = 0;
    for (const center of await this.repo.listCenters('VERIFIED')) {
      for (const f of await this.forecastFor(center)) {
        if (f.status !== 'SHORTAGE_SOON' || f.daysLeft === null || !f.emptyOn) continue;
        if (!(await this.repo.recordForecastAlert(center.id, f.bloodType, week))) continue;
        announced++;
        try {
          await this.publisher.publish(
            createEvent(
              'stock.shortage.forecast',
              {
                centerId: center.id,
                centerName: center.name,
                centerCity: center.city,
                lat: center.lat,
                lng: center.lng,
                bloodType: f.bloodType,
                units: f.units,
                dailyNeed: f.dailyNeed,
                daysLeft: f.daysLeft,
                emptyOn: f.emptyOn,
                week
              },
              { source: SERVICE_NAME }
            )
          );
        } catch (err) {
          this.logger.error({ err, centerId: center.id }, 'Failed to publish stock.shortage.forecast');
        }
      }
    }
    return announced;
  }

  /**
   * Dev only: 28 days of realistic, deterministic movements so the forecast can be shown.
   * Rare negative types are used faster than they are collected.
   */
  async seedHistory(centerId: string) {
    const center = await this.repo.findCenter(centerId);
    if (!center) throw HttpError.notFound('Centre not found');
    const outPerDay: Record<BloodType, number> = {
      'O-': 2.8,
      'O+': 4,
      'A-': 1,
      'A+': 3.2,
      'B-': 1.1,
      'B+': 1.8,
      'AB-': 0.4,
      'AB+': 0.8
    };
    const inPerDay: Record<BloodType, number> = {
      'O-': 1,
      'O+': 3.9,
      'A-': 0.9,
      'A+': 3.2,
      'B-': 0.6,
      'B+': 1.8,
      'AB-': 0.3,
      'AB+': 0.8
    };
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const rows: { bloodType: BloodType; delta: number; reason: 'IN' | 'OUT'; at: Date }[] = [];
    const now = this.now().getTime();
    for (const bloodType of BLOOD_TYPES) {
      for (let day = FORECAST_LOOKBACK_DAYS; day >= 1; day--) {
        const at = new Date(now - day * 86_400_000);
        const out = Math.round(outPerDay[bloodType] * (0.6 + rand() * 0.8));
        const inn = Math.round(inPerDay[bloodType] * (0.6 + rand() * 0.8));
        if (out) rows.push({ bloodType, delta: -out, reason: 'OUT', at });
        if (inn) rows.push({ bloodType, delta: inn, reason: 'IN', at });
      }
    }
    await this.repo.insertHistory(center.id, rows);
    return { centerId, movements: rows.length };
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
