import { randomUUID } from 'node:crypto';
import { EventEnvelope, EventInput, EventPayload, EventSchemas, EventType } from './catalog';

export function createEvent<T extends EventType>(
  type: T,
  payload: EventInput<T>,
  opts: { source: string; correlationId?: string }
): EventEnvelope<T> {
  return {
    eventId: randomUUID(),
    type,
    occurredAt: new Date().toISOString(),
    source: opts.source,
    correlationId: opts.correlationId,
    payload: EventSchemas[type].parse(payload) as EventPayload<T>
  };
}

/** Parses and validates a raw message body. Throws if the type is unknown or the payload is invalid. */
export function parseEvent(raw: string | Buffer): EventEnvelope {
  const data = JSON.parse(raw.toString());
  if (!data || typeof data !== 'object' || !(data.type in EventSchemas)) {
    throw new Error(`Unknown event type: ${data?.type}`);
  }
  if (typeof data.eventId !== 'string') throw new Error('Missing eventId');
  const type = data.type as EventType;
  return { ...data, payload: EventSchemas[type].parse(data.payload) } as EventEnvelope;
}
