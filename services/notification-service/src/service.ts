import type { EventPayload } from '@bloodlink/events';
import { HttpError } from '@bloodlink/common';
import { emailOf, render } from './messages';
import type {
  Directory,
  Mailer,
  NewNotification,
  Notification,
  NotificationStore,
  PushSender,
  PushStore,
  PushSubscriptionData,
  Realtime
} from './model';

export const SERVICE_NAME = 'notification-service';

interface Logger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface NotificationDeps {
  store: NotificationStore;
  pushStore: PushStore;
  realtime: Realtime;
  push: PushSender | null;
  mailer: Mailer | null;
  directory: Directory;
  logger: Logger;
  appUrl: string;
}

/**
 * notification-service decides HOW people are told (N-01..N-03). Other services only publish facts;
 * each handler turns one fact into notifications: in-app journal + live Socket.IO + web push,
 * and email for donor alerts. A channel failing never fails the others.
 */
export class NotificationService {
  constructor(private readonly d: NotificationDeps) {}

  /** Stores and delivers one notification. Returns false for a duplicate (already delivered). */
  async notify(n: NewNotification, opts: { email?: boolean } = {}): Promise<boolean> {
    const saved = await this.d.store.insert(n);
    if (!saved) return false;
    this.d.realtime.toUser(n.userId, 'notification', saved);
    await Promise.all([this.sendPush(saved), opts.email ? this.sendEmail(saved) : Promise.resolve()]);
    return true;
  }

  private async sendPush(n: Notification) {
    if (!this.d.push) return;
    const subs = await this.d.pushStore.listFor(n.userId);
    const { fr } = render(n.type, n.params);
    for (const sub of subs) {
      try {
        await this.d.push.send(sub, { title: fr.title, body: fr.body, url: n.link ?? '/' });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404 / 410: the browser unsubscribed, forget it
        if (status === 404 || status === 410) await this.d.pushStore.removeEndpoint(sub.endpoint);
        else this.d.logger.warn({ err, userId: n.userId }, 'Web push failed');
      }
    }
  }

  private async sendEmail(n: Notification) {
    if (!this.d.mailer) return;
    try {
      const contact = await this.d.directory.donorContact(n.userId);
      if (!contact?.email) return;
      const mail = emailOf(n.type, n.params, contact.firstName, this.d.appUrl, n.link);
      await this.d.mailer.send(contact.email, mail.subject, mail.text);
    } catch (err) {
      this.d.logger.warn({ err, userId: n.userId }, 'Email failed');
    }
  }

  // ---------- Event handlers ----------

  /** N-01: compatible donors nearby are alerted (in-app, push and email). */
  async onDonorsMatched(p: EventPayload<'donors.matched'>) {
    const community = p.kind === 'COMMUNITY';
    let created = 0;
    for (const donor of p.donors) {
      const ok = await this.notify(
        {
          userId: donor.donorId,
          type: community ? 'COMMUNITY_ALERT' : 'REQUEST_ALERT',
          params: {
            requestId: p.requestId,
            centerName: p.centerName,
            centerCity: p.centerCity,
            hospitalName: p.hospitalName,
            bloodTypes: p.requiredTypes,
            urgency: p.urgency,
            deadline: p.deadline,
            distanceKm: donor.distanceKm
          },
          link: community ? '/community' : '/donor',
          dedupeKey: `alert:${p.requestId}:${donor.donorId}`
        },
        { email: true }
      );
      if (ok) created++;
    }
    return created;
  }

  /** Community: the author is told who is coming and when the centre confirms a donation. */
  private async onCommunityResponse(p: EventPayload<'request.response'>, eventId: string) {
    const agents = await this.d.directory.centerAgents(p.centerId);
    // The centre's community page refreshes itself.
    for (const agentId of agents)
      this.d.realtime.toUser(agentId, 'community.updated', { requestId: p.requestId });
    if (!p.requesterId) return 0;
    this.d.realtime.toUser(p.requesterId, 'community.updated', { requestId: p.requestId });
    const type =
      p.status === 'ACCEPTED' ? 'COMMUNITY_RESPONSE' : p.status === 'DONATED' ? 'COMMUNITY_DONATED' : null;
    if (!type) return 0;
    const contact =
      type === 'COMMUNITY_RESPONSE' ? await this.d.directory.donorContact(p.donorId).catch(() => null) : null;
    const ok = await this.notify({
      userId: p.requesterId,
      type,
      params: {
        requestId: p.requestId,
        bloodType: p.bloodType ?? null,
        donorFirstName: contact?.firstName ?? null
      },
      link: '/community',
      dedupeKey: `community:${eventId}`
    });
    return ok ? 1 : 0;
  }

  async onCommunityVerified(p: EventPayload<'community.verified'>) {
    return this.notify({
      userId: p.requesterId,
      type: 'COMMUNITY_VERIFIED',
      params: { requestId: p.requestId, centerName: p.centerName },
      link: '/community',
      dedupeKey: `verified:${p.requestId}`
    });
  }

  /** N-02: the centre agents see answers live; arrivals and donations are their own actions. */
  async onRequestResponse(p: EventPayload<'request.response'>, eventId: string) {
    if (p.kind === 'COMMUNITY') return this.onCommunityResponse(p, eventId);
    if (p.status !== 'ACCEPTED' && p.status !== 'DECLINED') return 0;
    const agents = await this.d.directory.centerAgents(p.centerId);
    let created = 0;
    for (const agentId of agents) {
      const ok = await this.notify({
        userId: agentId,
        type: 'DONOR_RESPONSE',
        params: {
          requestId: p.requestId,
          status: p.status,
          bloodType: p.bloodType ?? null,
          distanceKm: p.distanceKm
        },
        link: `/center/requests/${p.requestId}`,
        dedupeKey: `response:${eventId}:${agentId}`
      });
      if (ok) created++;
      // The request detail page refreshes itself on this event.
      this.d.realtime.toUser(agentId, 'request.updated', { requestId: p.requestId });
    }
    return created;
  }

  /** Donors who were on their way are told not to come. */
  async onRequestClosed(p: EventPayload<'request.closed'>) {
    let created = 0;
    for (const donorId of p.pendingDonorIds) {
      if (p.reason === 'FULFILLED') continue;
      const ok = await this.notify({
        userId: donorId,
        type: 'REQUEST_CLOSED',
        params: { requestId: p.requestId, reason: p.reason },
        link: p.kind === 'COMMUNITY' ? '/community' : '/donor',
        dedupeKey: `closed:${p.requestId}:${donorId}`
      });
      if (ok) created++;
    }
    return created;
  }

  async onDonationConfirmed(p: EventPayload<'donation.confirmed'>) {
    return this.notify({
      userId: p.donorId,
      type: 'DONATION_CONFIRMED',
      params: { donationId: p.donationId, bloodType: p.bloodType },
      link: '/donor',
      dedupeKey: `donation:${p.donationId}`
    });
  }

  async onStockLow(p: EventPayload<'stock.low'>, eventId: string) {
    const agents = await this.d.directory.centerAgents(p.centerId);
    for (const agentId of agents) {
      await this.notify({
        userId: agentId,
        type: 'STOCK_LOW',
        params: { bloodType: p.bloodType, units: p.units, minThreshold: p.minThreshold },
        link: '/center',
        dedupeKey: `stock:${eventId}:${agentId}`
      });
    }
  }

  async onEligibleAgain(p: EventPayload<'donor.eligible.again'>) {
    return this.notify(
      {
        userId: p.donorId,
        type: 'ELIGIBLE_AGAIN',
        params: { since: p.eligibleSince },
        link: '/donor',
        dedupeKey: `eligible:${p.donorId}:${p.eligibleSince}`
      },
      { email: true }
    );
  }

  /**
   * Shortage forecast: invite eligible donors of the SAME type near the centre (an O- shortage is not
   * solved by O+ donors), at most once a week each, and tell the centre's agents.
   */
  async onShortageForecast(p: EventPayload<'stock.shortage.forecast'>) {
    const donors = await this.d.directory.donorsOfType(p.bloodType, p.lat, p.lng);
    let invited = 0;
    for (const donor of donors) {
      const ok = await this.notify(
        {
          userId: donor.donorId,
          type: 'SHORTAGE_FORECAST',
          params: {
            centerId: p.centerId,
            centerName: p.centerName,
            centerCity: p.centerCity,
            bloodType: p.bloodType,
            emptyOn: p.emptyOn,
            distanceKm: donor.distanceKm
          },
          link: '/donor/centers',
          dedupeKey: `forecast:${p.centerId}:${p.bloodType}:${p.week}:${donor.donorId}`
        },
        { email: true }
      );
      if (ok) invited++;
    }
    for (const agentId of await this.d.directory.centerAgents(p.centerId)) {
      await this.notify({
        userId: agentId,
        type: 'STOCK_FORECAST',
        params: {
          bloodType: p.bloodType,
          emptyOn: p.emptyOn,
          dailyNeed: p.dailyNeed,
          units: p.units,
          invited
        },
        link: '/center',
        dedupeKey: `forecast-agent:${p.centerId}:${p.bloodType}:${p.week}:${agentId}`
      });
    }
    return invited;
  }

  // ---------- API for the signed-in user ----------

  async inbox(userId: string) {
    const [items, unread] = await Promise.all([
      this.d.store.list(userId, 30),
      this.d.store.unreadCount(userId)
    ]);
    return { items, unread };
  }

  markRead(userId: string, id?: string) {
    return this.d.store.markRead(userId, id);
  }

  async subscribePush(userId: string, sub: PushSubscriptionData) {
    if (!this.d.push) throw new HttpError(503, 'Web push is not configured', 'PUSH_DISABLED');
    await this.d.pushStore.save(userId, sub);
  }

  unsubscribePush(userId: string, endpoint: string) {
    return this.d.pushStore.remove(userId, endpoint);
  }
}
