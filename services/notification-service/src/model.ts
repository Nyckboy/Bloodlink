/**
 * A notification is stored as a type + params: the web app renders it in the user's language
 * (French or Arabic). Emails and pushes use the server-side templates in messages.ts.
 */
export type NotificationType =
  | 'REQUEST_ALERT'
  | 'REQUEST_CLOSED'
  | 'DONOR_RESPONSE'
  | 'DONATION_CONFIRMED'
  | 'STOCK_LOW'
  | 'ELIGIBLE_AGAIN'
  | 'SHORTAGE_FORECAST'
  | 'STOCK_FORECAST'
  | 'COMMUNITY_ALERT'
  | 'COMMUNITY_RESPONSE'
  | 'COMMUNITY_DONATED'
  | 'COMMUNITY_VERIFIED';

export type Params = Record<string, string | number | boolean | null | string[]>;

export interface NewNotification {
  userId: string;
  type: NotificationType;
  params: Params;
  /** In-app route to open, e.g. /donor or /center/requests/<id>. */
  link: string | null;
  /** Same fact delivered twice = one notification (idempotent consumers). */
  dedupeKey: string;
}

export interface Notification extends NewNotification {
  id: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationStore {
  /** Inserts unless the dedupe key exists. Returns the new notification, or null if it was a duplicate. */
  insert(n: NewNotification): Promise<Notification | null>;
  list(userId: string, limit: number): Promise<Notification[]>;
  unreadCount(userId: string): Promise<number>;
  markRead(userId: string, id?: string): Promise<void>;
}

export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushStore {
  save(userId: string, sub: PushSubscriptionData): Promise<void>;
  remove(userId: string, endpoint: string): Promise<void>;
  removeEndpoint(endpoint: string): Promise<void>;
  listFor(userId: string): Promise<PushSubscriptionData[]>;
}

/** Live delivery to the user's open tabs (Socket.IO). */
export interface Realtime {
  toUser(userId: string, event: string, data: unknown): void;
}

export interface PushSender {
  send(sub: PushSubscriptionData, payload: { title: string; body: string; url: string }): Promise<void>;
}

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

export interface Directory {
  donorContact(donorId: string): Promise<{ firstName: string; email: string | null } | null>;
  centerAgents(centerId: string): Promise<string[]>;
  /** Eligible, available donors of exactly this type within their own radius of the point. */
  donorsOfType(
    bloodType: string,
    lat: number,
    lng: number
  ): Promise<{ donorId: string; distanceKm: number }[]>;
}
