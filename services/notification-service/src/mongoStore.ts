import { Db, MongoServerError, ObjectId } from 'mongodb';
import type { IdempotencyStore } from '@bloodlink/events';
import type {
  NewNotification,
  Notification,
  NotificationStore,
  PushStore,
  PushSubscriptionData
} from './model';

interface NotificationDoc extends NewNotification {
  _id: ObjectId;
  createdAt: Date;
  readAt: Date | null;
}

const toNotification = (d: NotificationDoc): Notification => ({
  id: d._id.toHexString(),
  userId: d.userId,
  type: d.type,
  params: d.params,
  link: d.link,
  dedupeKey: d.dedupeKey,
  createdAt: d.createdAt.toISOString(),
  readAt: d.readAt ? d.readAt.toISOString() : null
});

const isDuplicate = (err: unknown) => err instanceof MongoServerError && err.code === 11000;

/** MongoDB journal of notifications (cahier: notification-service on MongoDB). */
export class MongoNotificationStore implements NotificationStore {
  constructor(private readonly db: Db) {}

  private get col() {
    return this.db.collection<NotificationDoc>('notifications');
  }

  async init() {
    await this.col.createIndex({ dedupeKey: 1 }, { unique: true });
    await this.col.createIndex({ userId: 1, createdAt: -1 });
    // Keep one year of history
    await this.col.createIndex({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });
  }

  async insert(n: NewNotification): Promise<Notification | null> {
    const doc: NotificationDoc = { ...n, _id: new ObjectId(), createdAt: new Date(), readAt: null };
    try {
      await this.col.insertOne(doc);
      return toNotification(doc);
    } catch (err) {
      if (isDuplicate(err)) return null;
      throw err;
    }
  }

  async list(userId: string, limit: number) {
    const docs = await this.col.find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray();
    return docs.map(toNotification);
  }

  unreadCount(userId: string) {
    return this.col.countDocuments({ userId, readAt: null });
  }

  async markRead(userId: string, id?: string) {
    const filter: Record<string, unknown> = { userId, readAt: null };
    if (id) {
      if (!ObjectId.isValid(id)) return;
      filter._id = new ObjectId(id);
    }
    await this.col.updateMany(filter, { $set: { readAt: new Date() } });
  }
}

interface PushDoc extends PushSubscriptionData {
  userId: string;
  createdAt: Date;
}

export class MongoPushStore implements PushStore {
  constructor(private readonly db: Db) {}

  private get col() {
    return this.db.collection<PushDoc>('push_subscriptions');
  }

  async init() {
    await this.col.createIndex({ endpoint: 1 }, { unique: true });
    await this.col.createIndex({ userId: 1 });
  }

  async save(userId: string, sub: PushSubscriptionData) {
    await this.col.updateOne(
      { endpoint: sub.endpoint },
      { $set: { userId, keys: sub.keys }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true }
    );
  }

  async remove(userId: string, endpoint: string) {
    await this.col.deleteOne({ userId, endpoint });
  }

  async removeEndpoint(endpoint: string) {
    await this.col.deleteOne({ endpoint });
  }

  async listFor(userId: string) {
    const docs = await this.col.find({ userId }).toArray();
    return docs.map((d) => ({ endpoint: d.endpoint, keys: d.keys }));
  }
}

export class MongoIdempotencyStore implements IdempotencyStore {
  constructor(private readonly db: Db) {}

  private get col() {
    return this.db.collection<{ _id: string; processedAt: Date }>('processed_events');
  }

  async init() {
    await this.col.createIndex({ processedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });
  }

  async tryRecord(eventId: string, consumer: string) {
    try {
      await this.col.insertOne({ _id: `${consumer}:${eventId}`, processedAt: new Date() });
      return true;
    } catch (err) {
      if (isDuplicate(err)) return false;
      throw err;
    }
  }

  async forget(eventId: string, consumer: string) {
    await this.col.deleteOne({ _id: `${consumer}:${eventId}` });
  }
}

/** VAPID keys generated once and kept in Mongo when they are not given by the environment. */
export async function loadVapidKeys(db: Db, generate: () => { publicKey: string; privateKey: string }) {
  const col = db.collection<{ _id: string; publicKey: string; privateKey: string }>('settings');
  const found = await col.findOne({ _id: 'vapid' });
  if (found) return { publicKey: found.publicKey, privateKey: found.privateKey };
  const keys = generate();
  try {
    await col.insertOne({ _id: 'vapid', ...keys });
    return keys;
  } catch (err) {
    // Another instance created them at the same time
    if (isDuplicate(err)) return (await col.findOne({ _id: 'vapid' }))!;
    throw err;
  }
}
