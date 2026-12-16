import { randomUUID } from 'node:crypto';
import type { BloodType } from '@bloodlink/domain';
import { createEvent, EventEnvelope, EventInput, EventPayload, EventType } from '@bloodlink/events';
import { HttpError } from '@bloodlink/common';
import type { CenterDirectory, MatchingClient } from './clients';
import type { DonorResponse, RequestRepository, ResponseStatus, UrgentRequest, Urgency } from './model';

export const SERVICE_NAME = 'request-service';
export const DONATION_VOLUME_ML = 450;

export interface Publisher {
  publish(event: EventEnvelope): Promise<void>;
}
export interface Ctx {
  correlationId?: string;
}
type Log = { error(obj: unknown, msg?: string): void; info(obj: unknown, msg?: string): void };

export interface CreateRequestInput {
  requiredTypes: BloodType[];
  unitsNeeded: number;
  urgency: Urgency;
  deadline: string;
  notes?: string | null;
  suggestionId?: string;
}

export class RequestService {
  constructor(
    private readonly repo: RequestRepository,
    private readonly centers: CenterDirectory,
    private readonly matching: MatchingClient,
    private readonly publisher: Publisher,
    private readonly logger: Log,
    private readonly now: () => Date = () => new Date()
  ) {}

  /** Events are best effort: the database is the source of truth and the action must not fail. */
  private async emit<T extends EventType>(type: T, payload: EventInput<T>, ctx: Ctx): Promise<void> {
    try {
      await this.publisher.publish(
        createEvent(type, payload, { source: SERVICE_NAME, correlationId: ctx.correlationId })
      );
    } catch (err) {
      this.logger.error({ err, type }, 'Failed to publish event');
    }
  }

  /** Publishes request.closed with the donors who were still on their way. */
  private async announceClosed(req: UrgentRequest, reason: 'FULFILLED' | 'EXPIRED' | 'CANCELLED', ctx: Ctx) {
    const responses = await this.repo.listResponses(req.id);
    const pendingDonorIds = responses
      .filter((r) => r.status === 'ACCEPTED' || r.status === 'ARRIVED')
      .map((r) => r.donorId);
    await this.emit(
      'request.closed',
      { requestId: req.id, centerId: req.centerId, reason, pendingDonorIds },
      ctx
    );
  }

  private async verifiedCenter(agentId: string, ctx: Ctx) {
    const center = await this.centers.centerOf(agentId, ctx.correlationId);
    if (!center) throw HttpError.forbidden('Register your centre before publishing requests');
    if (center.status !== 'VERIFIED')
      throw HttpError.forbidden('Your centre must be verified by an administrator first');
    return center;
  }

  /** Loads a request of the agent's centre; another centre's request looks like it does not exist. */
  private async ownRequest(agentId: string, requestId: string, ctx: Ctx): Promise<UrgentRequest> {
    const center = await this.verifiedCenter(agentId, ctx);
    const req = await this.repo.findRequest(requestId);
    if (!req || req.centerId !== center.id) throw HttpError.notFound('Request not found');
    return req;
  }

  private async ownResponse(agentId: string, requestId: string, responseId: string, ctx: Ctx) {
    const req = await this.ownRequest(agentId, requestId, ctx);
    const resp = await this.repo.findResponse(responseId);
    if (!resp || resp.requestId !== req.id) throw HttpError.notFound('Response not found');
    return { req, resp };
  }

  // ---------- Centre agent ----------

  /** R-01 + scenario A steps 1-4. */
  async create(agentId: string, input: CreateRequestInput, ctx: Ctx = {}) {
    const center = await this.verifiedCenter(agentId, ctx);
    if (new Date(input.deadline) <= this.now())
      throw HttpError.badRequest('The deadline must be in the future');

    const created = await this.repo.createRequest({
      centerId: center.id,
      centerName: center.name,
      centerAddress: `${center.address}, ${center.city}`,
      centerLat: center.lat,
      centerLng: center.lng,
      requiredTypes: [...new Set(input.requiredTypes)],
      unitsNeeded: input.unitsNeeded,
      urgency: input.urgency,
      deadline: new Date(input.deadline).toISOString(),
      notes: input.notes ?? null,
      createdBy: agentId
    });
    if (input.suggestionId) await this.repo.closeSuggestion(input.suggestionId, center.id, 'USED');

    const match = await this.matching.findDonors(
      { requestId: created.id, requiredTypes: created.requiredTypes, lat: center.lat, lng: center.lng },
      ctx.correlationId
    );
    let notifiedCount = 0;
    if (match.donors.length > 0) {
      notifiedCount = await this.repo.addTargets(created.id, match.donors, 1);
      await this.emit(
        'donors.matched',
        {
          requestId: created.id,
          centerId: center.id,
          centerName: center.name,
          centerCity: center.city,
          requiredTypes: created.requiredTypes,
          urgency: created.urgency,
          deadline: created.deadline,
          donors: match.donors,
          wave: 1
        },
        ctx
      );
    }
    return { ...created, notifiedCount, matchingAvailable: match.available };
  }

  async listForCenter(agentId: string, ctx: Ctx = {}) {
    const center = await this.verifiedCenter(agentId, ctx);
    return this.repo.listByCenter(center.id);
  }

  /** R-02: who accepted, who came, who donated. The centre only sees distance, never the location. */
  async detailForCenter(agentId: string, requestId: string, ctx: Ctx = {}) {
    const req = await this.ownRequest(agentId, requestId, ctx);
    const [counts, responses] = await Promise.all([
      this.repo.counts(req.id),
      this.repo.listResponses(req.id)
    ]);
    return { ...req, counts, responses };
  }

  async cancel(agentId: string, requestId: string, ctx: Ctx = {}) {
    const req = await this.ownRequest(agentId, requestId, ctx);
    if (!(await this.repo.closeRequest(req.id, 'CANCELLED')))
      throw HttpError.conflict('Request is already closed');
    await this.announceClosed(req, 'CANCELLED', ctx);
    return { ...req, status: 'CANCELLED' as const };
  }

  async markArrived(agentId: string, requestId: string, responseId: string, ctx: Ctx = {}) {
    const { req, resp } = await this.ownResponse(agentId, requestId, responseId, ctx);
    if (resp.status !== 'ACCEPTED') throw HttpError.conflict(`Cannot mark a ${resp.status} donor as arrived`);
    return this.changeResponse(req, resp, 'ARRIVED', ctx);
  }

  /** UC5 2a: the donor came but cannot give on site. Stock and history are not touched. */
  async markNotEligible(agentId: string, requestId: string, responseId: string, ctx: Ctx = {}) {
    const { req, resp } = await this.ownResponse(agentId, requestId, responseId, ctx);
    if (resp.status !== 'ACCEPTED' && resp.status !== 'ARRIVED') {
      throw HttpError.conflict(`Cannot mark a ${resp.status} donor as not eligible`);
    }
    return this.changeResponse(req, resp, 'NOT_ELIGIBLE', ctx);
  }

  /** Scenario A step 7 + R-03: confirms the donation and closes the request when the goal is reached. */
  async confirmDonation(agentId: string, requestId: string, responseId: string, ctx: Ctx = {}) {
    const { req, resp } = await this.ownResponse(agentId, requestId, responseId, ctx);
    if (resp.status !== 'ACCEPTED' && resp.status !== 'ARRIVED') {
      throw HttpError.conflict(`Cannot confirm a donation for a ${resp.status} donor`);
    }
    const donationId = randomUUID();
    const updated = await this.changeResponse(req, resp, 'DONATED', ctx, donationId);
    await this.emit(
      'donation.confirmed',
      {
        donationId,
        donorId: resp.donorId,
        centerId: req.centerId,
        requestId: req.id,
        bloodType: resp.bloodType,
        volumeMl: DONATION_VOLUME_ML,
        date: this.now().toISOString().slice(0, 10)
      },
      ctx
    );
    let requestStatus = req.status;
    if (req.status === 'OPEN') {
      const counts = await this.repo.counts(req.id);
      if (counts.donated >= req.unitsNeeded && (await this.repo.closeRequest(req.id, 'FULFILLED'))) {
        requestStatus = 'FULFILLED';
        await this.announceClosed(req, 'FULFILLED', ctx);
      }
    }
    return { response: updated, requestStatus };
  }

  private async changeResponse(
    req: UrgentRequest,
    resp: DonorResponse,
    status: ResponseStatus,
    ctx: Ctx,
    donationId?: string
  ) {
    const updated = await this.repo.updateResponse(resp.id, status, donationId);
    await this.emit(
      'request.response',
      {
        requestId: req.id,
        centerId: req.centerId,
        donorId: resp.donorId,
        status,
        bloodType: resp.bloodType,
        distanceKm: resp.distanceKm
      },
      ctx
    );
    return updated;
  }

  // ---------- Scenario B: stock.low suggestions ----------

  async onStockLow(p: EventPayload<'stock.low'>) {
    await this.repo.upsertSuggestion({
      centerId: p.centerId,
      bloodType: p.bloodType,
      units: p.units,
      minThreshold: p.minThreshold
    });
  }

  async suggestions(agentId: string, ctx: Ctx = {}) {
    const center = await this.verifiedCenter(agentId, ctx);
    const list = await this.repo.listSuggestions(center.id);
    // Pre-filled request: enough bags to get back above the threshold.
    return list.map((s) => ({
      ...s,
      prefill: {
        requiredTypes: [s.bloodType],
        unitsNeeded: Math.max(1, s.minThreshold - s.units + 1),
        urgency: s.units === 0 ? 'CRITICAL' : 'HIGH'
      }
    }));
  }

  async dismissSuggestion(agentId: string, id: string, ctx: Ctx = {}) {
    const center = await this.verifiedCenter(agentId, ctx);
    if (!(await this.repo.closeSuggestion(id, center.id, 'DISMISSED')))
      throw HttpError.notFound('Suggestion not found');
  }

  // ---------- Donor ----------

  async alerts(donorId: string) {
    return this.repo.listAlertsForDonor(donorId);
  }

  /** Scenario A step 6. Only donors who were alerted can answer. */
  async respond(donorId: string, requestId: string, status: 'ACCEPTED' | 'DECLINED', ctx: Ctx = {}) {
    const req = await this.repo.findRequest(requestId);
    if (!req) throw HttpError.notFound('Request not found');
    const target = await this.repo.findTarget(requestId, donorId);
    if (!target) throw HttpError.forbidden('You were not alerted for this request');
    if (req.status !== 'OPEN') throw HttpError.conflict('This need is already covered, thank you!');
    const existing = await this.repo.findResponseOf(requestId, donorId);
    if (existing && !['ACCEPTED', 'DECLINED'].includes(existing.status)) {
      throw HttpError.conflict('Your response can no longer be changed');
    }
    const resp = await this.repo.upsertResponse(requestId, target, status);
    await this.emit(
      'request.response',
      {
        requestId,
        centerId: req.centerId,
        donorId,
        status,
        bloodType: target.bloodType,
        distanceKm: target.distanceKm
      },
      ctx
    );
    return {
      response: resp,
      center:
        status === 'ACCEPTED'
          ? { name: req.centerName, address: req.centerAddress, lat: req.centerLat, lng: req.centerLng }
          : null
    };
  }

  // ---------- Scheduler (R-03) ----------

  async expireOverdue(): Promise<number> {
    const overdue = await this.repo.findOverdue(this.now());
    let closed = 0;
    for (const req of overdue) {
      if (await this.repo.closeRequest(req.id, 'EXPIRED')) {
        closed++;
        await this.announceClosed(req, 'EXPIRED', {});
      }
    }
    if (closed > 0) this.logger.info({ closed }, 'Expired overdue requests');
    return closed;
  }
}
