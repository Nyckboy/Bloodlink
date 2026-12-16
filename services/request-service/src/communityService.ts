import { randomUUID } from 'node:crypto';
import { isCompatible, type BloodType } from '@bloodlink/domain';
import { createEvent, type EventInput, type EventType } from '@bloodlink/events';
import { HttpError, type AuthUser } from '@bloodlink/common';
import type { CenterDirectory, DonorDirectory, MatchingClient } from './clients';
import {
  MAX_DEADLINE_DAYS,
  MAX_OPEN_PER_USER,
  REPORTS_BEFORE_SUSPENSION,
  type CommunityRepository,
  type CommunityRequest,
  type CommunityResponse,
  type CommunityStatus,
  type ReportReason
} from './communityModel';
import { mentionsMoney, type createCommunitySchema } from './communitySchemas';
import type { ResponseStatus } from './model';
import { DONATION_VOLUME_ML, SERVICE_NAME, type Publisher } from './service';
import type { z } from 'zod';

type Ctx = { correlationId?: string };
type CreateInput = z.infer<typeof createCommunitySchema>;

const URGENCY_ORDER = { CRITICAL: 0, HIGH: 1, NORMAL: 2 } as const;
const COMING: ResponseStatus[] = ['ACCEPTED', 'ARRIVED'];
const SHARES_CONTACT: ResponseStatus[] = ['ACCEPTED', 'ARRIVED', 'DONATED'];

/** "Mohamed El Idrissi" -> "Mohamed I." : the full patient name is for the centre and donors who accepted. */
function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first;
}

export class CommunityService {
  constructor(
    private readonly repo: CommunityRepository,
    private readonly centers: CenterDirectory,
    private readonly donors: DonorDirectory,
    private readonly matching: MatchingClient,
    private readonly publisher: Publisher,
    private readonly logger: { error(obj: unknown, msg?: string): void },
    private readonly now: () => Date = () => new Date()
  ) {}

  private async emit<T extends EventType>(type: T, payload: EventInput<T>, ctx: Ctx) {
    try {
      await this.publisher.publish(
        createEvent(type, payload, { source: SERVICE_NAME, correlationId: ctx.correlationId })
      );
    } catch (err) {
      this.logger.error({ err, type }, 'Failed to publish event');
    }
  }

  private async load(id: string): Promise<CommunityRequest> {
    const r = await this.repo.find(id);
    if (!r || r.status === 'REMOVED') throw HttpError.notFound('Request not found');
    return r;
  }

  // ---------- Author ----------

  async create(user: AuthUser, input: CreateInput, ctx: Ctx = {}) {
    if (mentionsMoney(input.notes, input.patientName, input.hospitalName)) {
      throw new HttpError(
        400,
        'Blood donation is free in Morocco (Law 03-94): requests must not mention money',
        'MONEY_FORBIDDEN'
      );
    }
    const deadline = new Date(input.deadline);
    const now = this.now();
    if (deadline <= now) throw HttpError.badRequest('The deadline must be in the future');
    if (deadline.getTime() - now.getTime() > MAX_DEADLINE_DAYS * 86_400_000) {
      throw HttpError.badRequest(`The deadline must be within ${MAX_DEADLINE_DAYS} days`);
    }
    if ((await this.repo.countOpenBy(user.id)) >= MAX_OPEN_PER_USER) {
      throw new HttpError(
        429,
        `You already have ${MAX_OPEN_PER_USER} open requests: close one before publishing another`,
        'TOO_MANY_OPEN_REQUESTS'
      );
    }
    const center = await this.centers.verifiedCenter(input.centerId, ctx.correlationId);
    if (!center) throw HttpError.badRequest('Choose a verified blood centre: blood is collected there');

    const created = await this.repo.create({
      requesterId: user.id,
      requesterName: (user.name ?? '').split(' ')[0] || 'BloodLink',
      patientName: input.patientName,
      relation: input.relation,
      bloodType: input.bloodType,
      unitsNeeded: input.unitsNeeded,
      urgency: input.urgency,
      hospitalName: input.hospitalName,
      contactPhone: input.contactPhone,
      deadline: deadline.toISOString(),
      notes: input.notes ?? null,
      centerId: center.id,
      centerName: center.name,
      centerAddress: center.address,
      centerCity: center.city,
      centerLat: center.lat,
      centerLng: center.lng
    });

    // Compatible, available, eligible donors near the collection centre (never the author).
    const match = await this.matching.findDonors(
      {
        requestId: created.id,
        requiredTypes: [created.bloodType],
        lat: center.lat,
        lng: center.lng,
        excludeDonorIds: [user.id]
      },
      ctx.correlationId
    );
    let notifiedCount = 0;
    if (match.donors.length > 0) {
      notifiedCount = await this.repo.addTargets(created.id, match.donors);
      await this.emit(
        'donors.matched',
        {
          kind: 'COMMUNITY',
          requestId: created.id,
          centerId: center.id,
          centerName: center.name,
          centerCity: center.city,
          hospitalName: created.hospitalName,
          requiredTypes: [created.bloodType],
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

  /** My requests, with the donors who answered (first name and phone: they accepted to share them). */
  async mine(userId: string) {
    const list = await this.repo.listByRequester(userId);
    return Promise.all(
      list.map(async (r) => ({
        ...r,
        counts: await this.repo.counts(r.id),
        responses: (await this.repo.responses(r.id))
          .filter((x) => x.status !== 'DECLINED')
          .map(this.publicResponse)
      }))
    );
  }

  private publicResponse = (x: CommunityResponse) => ({
    id: x.id,
    status: x.status,
    donorFirstName: x.donorFirstName,
    donorBloodType: x.donorBloodType,
    donorPhone: SHARES_CONTACT.includes(x.status) ? x.donorPhone : null,
    respondedAt: x.respondedAt
  });

  private owned(user: AuthUser, r: CommunityRequest) {
    if (r.requesterId !== user.id && !user.roles.includes('ADMIN')) {
      throw HttpError.forbidden('Only the author of this request can manage it');
    }
  }

  /** The author says the donor came (not a medical confirmation: the centre confirms the donation). */
  async markArrived(user: AuthUser, requestId: string, responseId: string, ctx: Ctx = {}) {
    const r = await this.load(requestId);
    this.owned(user, r);
    const resp = await this.repo.findResponse(responseId);
    if (!resp || resp.requestId !== r.id) throw HttpError.notFound('Answer not found');
    if (resp.status !== 'ACCEPTED') throw HttpError.conflict(`Cannot mark a ${resp.status} donor as arrived`);
    const updated = await this.repo.updateResponse(resp.id, 'ARRIVED');
    await this.announceResponse(r, updated, ctx);
    return this.publicResponse(updated);
  }

  async close(user: AuthUser, requestId: string, reason: 'FULFILLED' | 'CANCELLED', ctx: Ctx = {}) {
    const r = await this.load(requestId);
    this.owned(user, r);
    if (!(await this.repo.transition(r.id, ['OPEN', 'SUSPENDED'], reason))) {
      throw HttpError.conflict('This request is already closed');
    }
    await this.announceClosed(r, reason, ctx);
    return { ...r, status: reason };
  }

  private async announceClosed(r: CommunityRequest, reason: 'FULFILLED' | 'CANCELLED' | 'EXPIRED', ctx: Ctx) {
    const pendingDonorIds = (await this.repo.responses(r.id))
      .filter((x) => COMING.includes(x.status))
      .map((x) => x.donorId);
    await this.emit(
      'request.closed',
      { kind: 'COMMUNITY', requestId: r.id, centerId: r.centerId, reason, pendingDonorIds },
      ctx
    );
  }

  private async announceResponse(r: CommunityRequest, resp: CommunityResponse, ctx: Ctx) {
    await this.emit(
      'request.response',
      {
        kind: 'COMMUNITY',
        requesterId: r.requesterId,
        requestId: r.id,
        centerId: r.centerId,
        donorId: resp.donorId,
        status: resp.status,
        bloodType: resp.donorBloodType,
        distanceKm: resp.distanceKm
      },
      ctx
    );
  }

  // ---------- Everyone (donors answer) ----------

  /**
   * Open requests for this user, most urgent first. Patient names are shortened and the family's
   * phone is shown only once the user accepted (Law 09-08).
   */
  async feed(userId: string, ctx: Ctx = {}) {
    const [open, card, targets, mine] = await Promise.all([
      this.repo.listOpen(),
      this.donors.card(userId, ctx.correlationId),
      this.repo.targetsOf(userId),
      this.repo.responsesOf(userId)
    ]);
    const items = await Promise.all(
      open
        .filter((r) => r.requesterId !== userId)
        .map(async (r) => {
          const my = mine.get(r.id) ?? null;
          const sharesContact = !!my && SHARES_CONTACT.includes(my.status);
          return {
            id: r.id,
            patientName: sharesContact ? r.patientName : shortName(r.patientName),
            relation: r.relation,
            bloodType: r.bloodType,
            unitsNeeded: r.unitsNeeded,
            urgency: r.urgency,
            hospitalName: r.hospitalName,
            center: {
              id: r.centerId,
              name: r.centerName,
              address: r.centerAddress,
              city: r.centerCity,
              lat: r.centerLat,
              lng: r.centerLng
            },
            deadline: r.deadline,
            notes: r.notes,
            requesterName: r.requesterName,
            verified: !!r.verifiedAt,
            createdAt: r.createdAt,
            counts: await this.repo.counts(r.id),
            compatible: card?.bloodType ? isCompatible(card.bloodType, r.bloodType) : null,
            alerted: targets.has(r.id),
            distanceKm: targets.get(r.id) ?? null,
            myResponse: my?.status ?? null,
            contactPhone: sharesContact ? r.contactPhone : null
          };
        })
    );
    return items.sort(
      (a, b) =>
        URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] ||
        Number(b.alerted) - Number(a.alerted) ||
        Number(b.verified) - Number(a.verified) ||
        b.createdAt.localeCompare(a.createdAt)
    );
  }

  async respond(userId: string, requestId: string, status: 'ACCEPTED' | 'DECLINED', ctx: Ctx = {}) {
    const r = await this.load(requestId);
    if (r.requesterId === userId) throw HttpError.badRequest('You cannot answer your own request');
    if (r.status !== 'OPEN') throw HttpError.conflict('This need is already covered or closed');
    const card = await this.donors.card(userId, ctx.correlationId);
    if (!card || !card.bloodType) throw HttpError.forbidden('Create your donor profile to answer requests');
    if (status === 'ACCEPTED') {
      if (!isCompatible(card.bloodType, r.bloodType)) {
        throw new HttpError(
          409,
          `Your blood type (${card.bloodType}) cannot be given to a ${r.bloodType} patient`,
          'INCOMPATIBLE'
        );
      }
      if (!card.eligible) throw new HttpError(409, 'You cannot donate yet', 'NOT_ELIGIBLE', card.reasons);
    }
    const existing = (await this.repo.responsesOf(userId)).get(r.id);
    if (existing && !['ACCEPTED', 'DECLINED'].includes(existing.status)) {
      throw HttpError.conflict('You are already checked in for this request');
    }
    const targets = await this.repo.targetsOf(userId);
    const resp = await this.repo.upsertResponse({
      requestId: r.id,
      donorId: userId,
      status,
      donorFirstName: card.firstName,
      donorPhone: card.phone,
      donorBloodType: card.bloodType as BloodType,
      distanceKm: targets.get(r.id) ?? null
    });
    await this.announceResponse(r, resp, ctx);
    return {
      response: { id: resp.id, status: resp.status },
      // Where to go and whom to call: only once the donor accepted
      center:
        status === 'ACCEPTED'
          ? {
              name: r.centerName,
              address: r.centerAddress,
              city: r.centerCity,
              lat: r.centerLat,
              lng: r.centerLng
            }
          : null,
      contactPhone: status === 'ACCEPTED' ? r.contactPhone : null,
      patientName: status === 'ACCEPTED' ? r.patientName : null
    };
  }

  async report(userId: string, requestId: string, reason: ReportReason) {
    const r = await this.load(requestId);
    if (r.requesterId === userId) throw HttpError.badRequest('You cannot report your own request');
    const count = await this.repo.report({ requestId: r.id, reporterId: userId, reason });
    if (count === null) return { alreadyReported: true, suspended: r.status === 'SUSPENDED' };
    // Money is suspended at the first report (Law 03-94); otherwise after 3 reports.
    const suspend = reason === 'MONEY' || count >= REPORTS_BEFORE_SUSPENSION;
    const suspended = suspend ? await this.repo.transition(r.id, ['OPEN'], 'SUSPENDED') : false;
    return { alreadyReported: false, suspended: suspended || r.status === 'SUSPENDED' };
  }

  // ---------- Centre agent (the collection centre) ----------

  private async agentCenter(agentId: string, ctx: Ctx) {
    const center = await this.centers.centerOf(agentId, ctx.correlationId);
    if (!center || center.status !== 'VERIFIED')
      throw HttpError.forbidden('Your centre must be verified first');
    return center;
  }

  private async atMyCenter(agentId: string, requestId: string, ctx: Ctx) {
    const center = await this.agentCenter(agentId, ctx);
    const r = await this.load(requestId);
    if (r.centerId !== center.id) throw HttpError.notFound('Request not found');
    return r;
  }

  async forCenter(agentId: string, ctx: Ctx = {}) {
    const center = await this.agentCenter(agentId, ctx);
    const since = new Date(this.now().getTime() - 7 * 86_400_000);
    const list = await this.repo.listByCenter(center.id, since);
    return Promise.all(
      list.map(async (r) => ({
        ...r,
        counts: await this.repo.counts(r.id),
        responses: (await this.repo.responses(r.id))
          .filter((x) => x.status !== 'DECLINED')
          .map(this.publicResponse)
      }))
    );
  }

  /** "Verified by the centre" badge: the centre confirms the patient's need is real. */
  async verify(agent: AuthUser, requestId: string, ctx: Ctx = {}) {
    const r = await this.atMyCenter(agent.id, requestId, ctx);
    if (r.status !== 'OPEN') throw HttpError.conflict('Only open requests can be verified');
    if (await this.repo.verify(r.id, agent.name ?? 'Centre')) {
      await this.emit(
        'community.verified',
        { requestId: r.id, requesterId: r.requesterId, centerName: r.centerName },
        ctx
      );
    }
    return { ...r, verifiedAt: this.now().toISOString(), verifiedBy: agent.name ?? 'Centre' };
  }

  private async centerResponse(agentId: string, requestId: string, responseId: string, ctx: Ctx) {
    const r = await this.atMyCenter(agentId, requestId, ctx);
    const resp = await this.repo.findResponse(responseId);
    if (!resp || resp.requestId !== r.id) throw HttpError.notFound('Answer not found');
    if (!COMING.includes(resp.status)) throw HttpError.conflict(`Cannot change a ${resp.status} answer`);
    return { r, resp };
  }

  /** After the medical check: the donation counts for the patient (not general stock). */
  async confirmDonation(agentId: string, requestId: string, responseId: string, ctx: Ctx = {}) {
    const { r, resp } = await this.centerResponse(agentId, requestId, responseId, ctx);
    const donationId = randomUUID();
    const updated = await this.repo.updateResponse(resp.id, 'DONATED', donationId);
    await this.announceResponse(r, updated, ctx);
    await this.emit(
      'donation.confirmed',
      {
        donationId,
        donorId: resp.donorId,
        centerId: r.centerId,
        requestId: r.id,
        bloodType: resp.donorBloodType,
        volumeMl: DONATION_VOLUME_ML,
        date: this.now().toISOString().slice(0, 10),
        forPatient: true
      },
      ctx
    );
    let status: CommunityStatus = r.status;
    if (r.status === 'OPEN' && (await this.repo.counts(r.id)).donated >= r.unitsNeeded) {
      if (await this.repo.transition(r.id, ['OPEN'], 'FULFILLED')) {
        status = 'FULFILLED';
        await this.announceClosed(r, 'FULFILLED', ctx);
      }
    }
    return { response: this.publicResponse(updated), requestStatus: status };
  }

  async markNotEligible(agentId: string, requestId: string, responseId: string, ctx: Ctx = {}) {
    const { r, resp } = await this.centerResponse(agentId, requestId, responseId, ctx);
    const updated = await this.repo.updateResponse(resp.id, 'NOT_ELIGIBLE');
    await this.announceResponse(r, updated, ctx);
    return this.publicResponse(updated);
  }

  // ---------- Admin moderation ----------

  async moderationQueue() {
    const list = await this.repo.listSuspended();
    return Promise.all(list.map(async (r) => ({ ...r, reports: await this.repo.reportsOf(r.id) })));
  }

  async moderate(requestId: string, action: 'RESTORE' | 'REMOVE', ctx: Ctx = {}) {
    const r = await this.load(requestId);
    if (r.status !== 'SUSPENDED') throw HttpError.conflict('Only suspended requests can be moderated');
    if (action === 'RESTORE') {
      const to: CommunityStatus = new Date(r.deadline) > this.now() ? 'OPEN' : 'EXPIRED';
      await this.repo.transition(r.id, ['SUSPENDED'], to);
      return { ...r, status: to };
    }
    await this.repo.transition(r.id, ['SUSPENDED'], 'REMOVED');
    await this.announceClosed(r, 'CANCELLED', ctx);
    return { ...r, status: 'REMOVED' as const };
  }

  /** R-03 for community requests: close them at the deadline. */
  async expireOverdue(): Promise<number> {
    let closed = 0;
    for (const r of await this.repo.findOverdue(this.now())) {
      if (await this.repo.transition(r.id, ['OPEN', 'SUSPENDED'], 'EXPIRED')) {
        closed++;
        await this.announceClosed(r, 'EXPIRED', {});
      }
    }
    return closed;
  }
}
