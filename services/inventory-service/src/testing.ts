import { randomUUID } from 'node:crypto';
import { BLOOD_TYPES, BloodType } from '@bloodlink/domain';
import type { EventEnvelope } from '@bloodlink/events';
import type { Center, CenterInput, CenterStatus, InventoryRepository, MovementReason, Stock } from './model';
import type { Publisher } from './service';

export class InMemoryInventoryRepository implements InventoryRepository {
  centers: Center[] = [];
  members = new Map<string, string>();
  stocks: Stock[] = [];
  movements: {
    centerId: string;
    bloodType: BloodType;
    delta: number;
    reason: MovementReason;
    at?: string;
  }[] = [];
  forecastAlerts = new Set<string>();
  clock = () => new Date();

  async createCenter(agentId: string, input: CenterInput, defaultThreshold: number) {
    const c: Center = {
      ...input,
      id: randomUUID(),
      status: 'PENDING',
      rejectionReason: null,
      createdBy: agentId,
      createdAt: new Date().toISOString()
    };
    this.centers.push(c);
    this.members.set(agentId, c.id);
    for (const bloodType of BLOOD_TYPES) {
      this.stocks.push({
        centerId: c.id,
        bloodType,
        units: 0,
        minThreshold: defaultThreshold,
        updatedAt: c.createdAt
      });
    }
    return c;
  }
  async findCenter(id: string) {
    return this.centers.find((c) => c.id === id) ?? null;
  }
  async listMembers(centerId: string) {
    return [...this.members.entries()].filter(([, c]) => c === centerId).map(([k]) => k);
  }
  async findCenterByMember(keycloakId: string) {
    const id = this.members.get(keycloakId);
    return id ? this.findCenter(id) : null;
  }
  async listCenters(status?: CenterStatus) {
    return this.centers.filter((c) => !status || c.status === status);
  }
  async setCenterStatus(id: string, status: CenterStatus, reason: string | null) {
    const c = (await this.findCenter(id))!;
    Object.assign(c, { status, rejectionReason: reason });
    return c;
  }
  async listStocks(centerId?: string) {
    return this.stocks.filter((s) => !centerId || s.centerId === centerId);
  }
  private stock(centerId: string, bloodType: BloodType) {
    return this.stocks.find((s) => s.centerId === centerId && s.bloodType === bloodType)!;
  }
  async applyMovement(centerId: string, bloodType: BloodType, delta: number, reason: MovementReason) {
    const s = this.stock(centerId, bloodType);
    if (s.units + delta < 0) return null;
    const before = s.units;
    s.units += delta;
    this.movements.push({ centerId, bloodType, delta, reason, at: this.clock().toISOString() });
    return { before, after: s.units, minThreshold: s.minThreshold };
  }
  async setThreshold(centerId: string, bloodType: BloodType, minThreshold: number) {
    const s = this.stock(centerId, bloodType);
    const previousThreshold = s.minThreshold;
    s.minThreshold = minThreshold;
    return { units: s.units, previousThreshold };
  }
  async movementsSince(centerId: string, since: Date) {
    return this.movements
      .filter((m) => m.centerId === centerId && m.at && m.at >= since.toISOString())
      .map((m) => ({ bloodType: m.bloodType, delta: m.delta, at: m.at! }));
  }
  async recordForecastAlert(centerId: string, bloodType: BloodType, week: number) {
    const key = `${centerId}:${bloodType}:${week}`;
    if (this.forecastAlerts.has(key)) return false;
    this.forecastAlerts.add(key);
    return true;
  }
  async insertHistory(
    centerId: string,
    rows: { bloodType: BloodType; delta: number; reason: MovementReason; at: Date }[]
  ) {
    for (const r of rows)
      this.movements.push({
        centerId,
        bloodType: r.bloodType,
        delta: r.delta,
        reason: r.reason,
        at: r.at.toISOString()
      });
  }
  async ping() {
    return true;
  }
}

export class RecordingPublisher implements Publisher {
  events: EventEnvelope[] = [];
  fail = false;
  async publish(event: EventEnvelope) {
    if (this.fail) throw new Error('broker down');
    this.events.push(event);
  }
}
