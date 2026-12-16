import { randomUUID } from 'node:crypto';
import type {
  CommunityReport,
  CommunityRepository,
  CommunityRequest,
  CommunityResponse,
  CommunityStatus,
  NewCommunityRequest
} from './communityModel';
import type { ResponseStatus } from './model';

const CLOSED_AT: CommunityStatus[] = ['FULFILLED', 'EXPIRED', 'CANCELLED', 'REMOVED'];

export class InMemoryCommunityRepository implements CommunityRepository {
  requests: CommunityRequest[] = [];
  targets: { requestId: string; donorId: string; distanceKm: number }[] = [];
  responseList: CommunityResponse[] = [];
  reports: CommunityReport[] = [];
  clock = () => new Date();

  async create(data: NewCommunityRequest) {
    const r: CommunityRequest = {
      ...data,
      id: randomUUID(),
      status: 'OPEN',
      verifiedAt: null,
      verifiedBy: null,
      reportCount: 0,
      notifiedCount: 0,
      closedAt: null,
      createdAt: this.clock().toISOString()
    };
    this.requests.push(r);
    return { ...r };
  }
  async addTargets(requestId: string, targets: { donorId: string; distanceKm: number }[]) {
    let n = 0;
    for (const t of targets) {
      if (this.targets.some((x) => x.requestId === requestId && x.donorId === t.donorId)) continue;
      this.targets.push({ requestId, ...t });
      n++;
    }
    this.requests.find((r) => r.id === requestId)!.notifiedCount += n;
    return n;
  }
  async find(id: string) {
    const r = this.requests.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async countOpenBy(requesterId: string) {
    return this.requests.filter(
      (r) => r.requesterId === requesterId && ['OPEN', 'SUSPENDED'].includes(r.status)
    ).length;
  }
  async listOpen() {
    return this.requests.filter((r) => r.status === 'OPEN').map((r) => ({ ...r }));
  }
  async listByRequester(requesterId: string) {
    return this.requests
      .filter((r) => r.requesterId === requesterId && r.status !== 'REMOVED')
      .map((r) => ({ ...r }));
  }
  async listByCenter(centerId: string, since: Date) {
    return this.requests
      .filter(
        (r) =>
          r.centerId === centerId &&
          r.status !== 'REMOVED' &&
          (r.status === 'OPEN' || (r.closedAt !== null && r.closedAt >= since.toISOString()))
      )
      .map((r) => ({ ...r }));
  }
  async listSuspended() {
    return this.requests.filter((r) => r.status === 'SUSPENDED').map((r) => ({ ...r }));
  }
  async targetsOf(donorId: string) {
    return new Map(this.targets.filter((t) => t.donorId === donorId).map((t) => [t.requestId, t.distanceKm]));
  }
  async responses(requestId: string) {
    return this.responseList.filter((r) => r.requestId === requestId).map((r) => ({ ...r }));
  }
  async responsesOf(donorId: string) {
    return new Map(
      this.responseList.filter((r) => r.donorId === donorId).map((r) => [r.requestId, { ...r }])
    );
  }
  async findResponse(id: string) {
    const r = this.responseList.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async upsertResponse(r: Omit<CommunityResponse, 'id' | 'respondedAt' | 'donationId'>) {
    const existing = this.responseList.find((x) => x.requestId === r.requestId && x.donorId === r.donorId);
    if (existing) {
      Object.assign(existing, r, { respondedAt: this.clock().toISOString() });
      return { ...existing };
    }
    const created: CommunityResponse = {
      ...r,
      id: randomUUID(),
      donationId: null,
      respondedAt: this.clock().toISOString()
    };
    this.responseList.push(created);
    return { ...created };
  }
  async updateResponse(id: string, status: ResponseStatus, donationId?: string) {
    const r = this.responseList.find((x) => x.id === id)!;
    r.status = status;
    if (donationId) r.donationId = donationId;
    return { ...r };
  }
  async counts(requestId: string) {
    const n = (s: ResponseStatus) =>
      this.responseList.filter((r) => r.requestId === requestId && r.status === s).length;
    return { accepted: n('ACCEPTED'), arrived: n('ARRIVED'), donated: n('DONATED') };
  }
  async transition(id: string, from: CommunityStatus[], to: CommunityStatus) {
    const r = this.requests.find((x) => x.id === id);
    if (!r || !from.includes(r.status)) return false;
    r.status = to;
    if (CLOSED_AT.includes(to)) r.closedAt = this.clock().toISOString();
    return true;
  }
  async verify(id: string, by: string) {
    const r = this.requests.find((x) => x.id === id);
    if (!r || r.status !== 'OPEN' || r.verifiedAt) return false;
    r.verifiedAt = this.clock().toISOString();
    r.verifiedBy = by;
    return true;
  }
  async report(rep: Omit<CommunityReport, 'createdAt'>) {
    if (this.reports.some((x) => x.requestId === rep.requestId && x.reporterId === rep.reporterId))
      return null;
    this.reports.push({ ...rep, createdAt: this.clock().toISOString() });
    const r = this.requests.find((x) => x.id === rep.requestId)!;
    return ++r.reportCount;
  }
  async reportsOf(requestId: string) {
    return this.reports.filter((r) => r.requestId === requestId);
  }
  async findOverdue(now: Date) {
    return this.requests.filter(
      (r) => ['OPEN', 'SUSPENDED'].includes(r.status) && new Date(r.deadline) < now
    );
  }
}
