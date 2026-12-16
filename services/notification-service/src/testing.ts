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

export class InMemoryNotificationStore implements NotificationStore {
  items: Notification[] = [];
  private seq = 0;
  async insert(n: NewNotification) {
    if (this.items.some((x) => x.dedupeKey === n.dedupeKey)) return null;
    const saved: Notification = {
      ...n,
      id: String(++this.seq),
      createdAt: new Date(Date.UTC(2026, 11, 16, 10, 0, this.seq)).toISOString(),
      readAt: null
    };
    this.items.push(saved);
    return saved;
  }
  async list(userId: string, limit: number) {
    return this.items
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }
  async unreadCount(userId: string) {
    return this.items.filter((n) => n.userId === userId && !n.readAt).length;
  }
  async markRead(userId: string, id?: string) {
    for (const n of this.items)
      if (n.userId === userId && !n.readAt && (!id || n.id === id)) n.readAt = 'now';
  }
}

export class InMemoryPushStore implements PushStore {
  subs: (PushSubscriptionData & { userId: string })[] = [];
  async save(userId: string, sub: PushSubscriptionData) {
    this.subs = this.subs.filter((s) => s.endpoint !== sub.endpoint);
    this.subs.push({ ...sub, userId });
  }
  async remove(userId: string, endpoint: string) {
    this.subs = this.subs.filter((s) => !(s.userId === userId && s.endpoint === endpoint));
  }
  async removeEndpoint(endpoint: string) {
    this.subs = this.subs.filter((s) => s.endpoint !== endpoint);
  }
  async listFor(userId: string) {
    return this.subs.filter((s) => s.userId === userId).map(({ endpoint, keys }) => ({ endpoint, keys }));
  }
}

export class RecordingRealtime implements Realtime {
  sent: { userId: string; event: string; data: unknown }[] = [];
  toUser(userId: string, event: string, data: unknown) {
    this.sent.push({ userId, event, data });
  }
}

export class RecordingPush implements PushSender {
  sent: { endpoint: string; title: string }[] = [];
  failWith: number | null = null;
  async send(sub: PushSubscriptionData, payload: { title: string }) {
    if (this.failWith) throw Object.assign(new Error('push failed'), { statusCode: this.failWith });
    this.sent.push({ endpoint: sub.endpoint, title: payload.title });
  }
}

export class RecordingMailer implements Mailer {
  sent: { to: string; subject: string; text: string }[] = [];
  fail = false;
  async send(to: string, subject: string, text: string) {
    if (this.fail) throw new Error('SMTP down');
    this.sent.push({ to, subject, text });
  }
}

export class FakeDirectory implements Directory {
  contacts = new Map<string, { firstName: string; email: string | null }>();
  agents = new Map<string, string[]>();
  donorsByType = new Map<string, { donorId: string; distanceKm: number }[]>();
  async donorsOfType(bloodType: string) {
    return this.donorsByType.get(bloodType) ?? [];
  }
  async donorContact(donorId: string) {
    return this.contacts.get(donorId) ?? null;
  }
  async centerAgents(centerId: string) {
    return this.agents.get(centerId) ?? [];
  }
}
