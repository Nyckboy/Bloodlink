import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from '@bloodlink/events';
import type {
  AgentCenter,
  CenterDirectory,
  DonorCard,
  DonorDirectory,
  MatchingClient,
  MatchQuery
} from './clients';
import type {
  DonorResponse,
  NewRequest,
  RequestRepository,
  RequestStatus,
  ResponseCounts,
  ResponseStatus,
  Suggestion,
  Target,
  UrgentRequest
} from './model';
import type { Publisher } from './service';

const KEY: Record<ResponseStatus, keyof ResponseCounts> = {
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  ARRIVED: 'arrived',
  DONATED: 'donated',
  NOT_ELIGIBLE: 'notEligible'
};

export class InMemoryRequestRepository implements RequestRepository {
  requests: UrgentRequest[] = [];
  targets: (Target & { requestId: string })[] = [];
  responses: DonorResponse[] = [];
  suggestions: (Suggestion & { status: string })[] = [];

  async createRequest(data: NewRequest) {
    const r: UrgentRequest = {
      ...data,
      id: randomUUID(),
      status: 'OPEN',
      notifiedCount: 0,
      closedAt: null,
      createdAt: new Date().toISOString()
    };
    this.requests.push(r);
    return { ...r };
  }
  async addTargets(requestId: string, targets: Target[]) {
    const fresh = targets.filter(
      (t) => !this.targets.some((x) => x.requestId === requestId && x.donorId === t.donorId)
    );
    this.targets.push(...fresh.map((t) => ({ ...t, requestId })));
    this.requests.find((r) => r.id === requestId)!.notifiedCount += fresh.length;
    return fresh.length;
  }
  async findRequest(id: string) {
    const r = this.requests.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async counts(requestId: string) {
    const c: ResponseCounts = { accepted: 0, declined: 0, arrived: 0, donated: 0, notEligible: 0 };
    for (const r of this.responses.filter((x) => x.requestId === requestId)) c[KEY[r.status]]++;
    return c;
  }
  async listByCenter(centerId: string) {
    const list = this.requests.filter((r) => r.centerId === centerId);
    return Promise.all(list.map(async (r) => ({ ...r, counts: await this.counts(r.id) })));
  }
  async findTarget(requestId: string, donorId: string) {
    const t = this.targets.find((x) => x.requestId === requestId && x.donorId === donorId);
    return t ? { donorId: t.donorId, bloodType: t.bloodType, distanceKm: t.distanceKm } : null;
  }
  async listAlertsForDonor(donorId: string) {
    return this.targets
      .filter((t) => t.donorId === donorId)
      .map((t) => ({ t, request: this.requests.find((r) => r.id === t.requestId)! }))
      .filter(({ request }) => request.status === 'OPEN')
      .map(({ t, request }) => ({
        request,
        distanceKm: t.distanceKm,
        myResponse:
          this.responses.find((r) => r.requestId === t.requestId && r.donorId === donorId)?.status ?? null
      }));
  }
  async findResponse(id: string) {
    return this.responses.find((r) => r.id === id) ?? null;
  }
  async findResponseOf(requestId: string, donorId: string) {
    return this.responses.find((r) => r.requestId === requestId && r.donorId === donorId) ?? null;
  }
  async listResponses(requestId: string) {
    return this.responses.filter((r) => r.requestId === requestId);
  }
  async upsertResponse(requestId: string, target: Target, status: ResponseStatus) {
    const existing = await this.findResponseOf(requestId, target.donorId);
    if (existing) {
      existing.status = status;
      return existing;
    }
    const r: DonorResponse = {
      id: randomUUID(),
      requestId,
      donorId: target.donorId,
      bloodType: target.bloodType,
      distanceKm: target.distanceKm,
      status,
      donationId: null,
      respondedAt: new Date().toISOString()
    };
    this.responses.push(r);
    return r;
  }
  async updateResponse(id: string, status: ResponseStatus, donationId?: string) {
    const r = (await this.findResponse(id))!;
    r.status = status;
    if (donationId) r.donationId = donationId;
    return r;
  }
  async closeRequest(id: string, status: Exclude<RequestStatus, 'OPEN'>) {
    const r = this.requests.find((x) => x.id === id);
    if (!r || r.status !== 'OPEN') return false;
    r.status = status;
    r.closedAt = new Date().toISOString();
    return true;
  }
  async findOverdue(now: Date) {
    return this.requests.filter((r) => r.status === 'OPEN' && new Date(r.deadline) < now);
  }
  async upsertSuggestion(s: Omit<Suggestion, 'id' | 'createdAt'>) {
    const existing = this.suggestions.find(
      (x) => x.centerId === s.centerId && x.bloodType === s.bloodType && x.status === 'OPEN'
    );
    if (existing) return Object.assign(existing, s);
    const created = { ...s, id: randomUUID(), createdAt: new Date().toISOString(), status: 'OPEN' };
    this.suggestions.push(created);
    return created;
  }
  async listSuggestions(centerId: string) {
    return this.suggestions.filter((s) => s.centerId === centerId && s.status === 'OPEN');
  }
  async closeSuggestion(id: string, centerId: string, status: 'USED' | 'DISMISSED') {
    const s = this.suggestions.find((x) => x.id === id && x.centerId === centerId && x.status === 'OPEN');
    if (!s) return false;
    s.status = status;
    return true;
  }
  async ping() {
    return true;
  }
}

export class FakeCenterDirectory implements CenterDirectory {
  centers = new Map<string, AgentCenter>();
  async centerOf(agentId: string) {
    return this.centers.get(agentId) ?? null;
  }
  async verifiedCenter(centerId: string) {
    return [...this.centers.values()].find((c) => c.id === centerId && c.status === 'VERIFIED') ?? null;
  }
}

export class FakeDonorDirectory implements DonorDirectory {
  cards = new Map<string, DonorCard>();
  async card(donorId: string) {
    return this.cards.get(donorId) ?? null;
  }
}

export class FakeMatching implements MatchingClient {
  donors: Target[] = [];
  available = true;
  queries: MatchQuery[] = [];
  async findDonors(q: MatchQuery) {
    this.queries.push(q);
    return { available: this.available, donors: this.available ? this.donors : [] };
  }
}

export class RecordingPublisher implements Publisher {
  events: EventEnvelope[] = [];
  async publish(event: EventEnvelope) {
    this.events.push(event);
  }
}
