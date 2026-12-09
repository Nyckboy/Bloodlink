import amqp, { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { EventEnvelope, EventType } from './catalog';
import { parseEvent } from './envelope';

export const EXCHANGE = 'bloodlink.events';
export const DEAD_LETTER_EXCHANGE = 'bloodlink.dlx';

export interface Logger {
  info(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

export type Handler = (event: EventEnvelope) => Promise<void>;

/**
 * Lets a consumer skip events it has already processed (at-least-once delivery).
 * Each service implements it on top of its own database (e.g. a processed_events table).
 */
export interface IdempotencyStore {
  /** Returns false if the event was already recorded; true if it was recorded now. */
  tryRecord(eventId: string, consumer: string): Promise<boolean>;
  /** Removes the record so a failed handler can be retried. */
  forget(eventId: string, consumer: string): Promise<void>;
}

export class EventBus {
  private conn?: ChannelModel;
  private channel?: ConfirmChannel;

  constructor(
    private readonly url: string,
    private readonly service: string,
    private readonly logger: Logger
  ) {}

  async connect(retries = 10, delayMs = 3000): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        this.conn = await amqp.connect(this.url);
        this.channel = await this.conn.createConfirmChannel();
        await this.channel.assertExchange(EXCHANGE, 'topic', { durable: true });
        await this.channel.assertExchange(DEAD_LETTER_EXCHANGE, 'topic', { durable: true });
        this.conn.on('error', (err) => this.logger.error({ err }, 'RabbitMQ connection error'));
        this.logger.info({ service: this.service }, 'Connected to RabbitMQ');
        return;
      } catch (err) {
        if (attempt >= retries) throw err;
        this.logger.warn({ attempt, err: (err as Error).message }, 'RabbitMQ not ready, retrying');
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  get isConnected(): boolean {
    return Boolean(this.channel);
  }

  async publish(event: EventEnvelope): Promise<void> {
    if (!this.channel) throw new Error('EventBus not connected');
    const ch = this.channel;
    ch.publish(EXCHANGE, event.type, Buffer.from(JSON.stringify(event)), {
      persistent: true,
      contentType: 'application/json',
      messageId: event.eventId,
      correlationId: event.correlationId,
      appId: this.service
    });
    await ch.waitForConfirms();
  }

  /**
   * Subscribes a durable queue `<service>.<name>` to the given event types.
   * Messages that fail are rejected to a dead-letter queue `<queue>.dlq`.
   */
  async subscribe(
    name: string,
    types: EventType[],
    handler: Handler,
    idempotency?: IdempotencyStore
  ): Promise<void> {
    if (!this.channel) throw new Error('EventBus not connected');
    const ch = this.channel;
    const queue = `${this.service}.${name}`;
    const dlq = `${queue}.dlq`;

    await ch.assertQueue(dlq, { durable: true });
    await ch.bindQueue(dlq, DEAD_LETTER_EXCHANGE, queue);
    await ch.assertQueue(queue, {
      durable: true,
      deadLetterExchange: DEAD_LETTER_EXCHANGE,
      deadLetterRoutingKey: queue
    });
    for (const type of types) await ch.bindQueue(queue, EXCHANGE, type);
    await ch.prefetch(10);

    await ch.consume(queue, async (msg: ConsumeMessage | null) => {
      if (!msg) return;
      let event: EventEnvelope;
      try {
        event = parseEvent(msg.content);
      } catch (err) {
        this.logger.error({ err, queue }, 'Invalid event, sending to DLQ');
        ch.nack(msg, false, false);
        return;
      }
      const consumer = queue;
      try {
        if (idempotency && !(await idempotency.tryRecord(event.eventId, consumer))) {
          this.logger.info({ eventId: event.eventId, type: event.type }, 'Duplicate event skipped');
          ch.ack(msg);
          return;
        }
        await handler(event);
        ch.ack(msg);
      } catch (err) {
        this.logger.error({ err, eventId: event.eventId, type: event.type }, 'Event handler failed');
        if (idempotency) await idempotency.forget(event.eventId, consumer).catch(() => undefined);
        // Redeliver once, then dead-letter.
        ch.nack(msg, false, !msg.fields.redelivered);
      }
    });
    this.logger.info({ queue, types }, 'Subscribed');
  }

  async close(): Promise<void> {
    await this.channel?.close().catch(() => undefined);
    await this.conn?.close().catch(() => undefined);
  }
}

/** In-memory store, for tests and services without a database. */
export class MemoryIdempotencyStore implements IdempotencyStore {
  private seen = new Set<string>();
  async tryRecord(eventId: string, consumer: string): Promise<boolean> {
    const key = `${consumer}:${eventId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
  async forget(eventId: string, consumer: string): Promise<void> {
    this.seen.delete(`${consumer}:${eventId}`);
  }
}
