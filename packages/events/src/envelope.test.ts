import { createEvent, parseEvent } from './envelope';
import { MemoryIdempotencyStore } from './bus';

describe('event envelope', () => {
  const payload = { centerId: 'c1', bloodType: 'A+' as const, units: 12, minThreshold: 15 };

  it('creates a valid envelope with id and timestamp', () => {
    const e = createEvent('stock.low', payload, { source: 'inventory-service', correlationId: 'abc' });
    expect(e.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(e.type).toBe('stock.low');
    expect(e.correlationId).toBe('abc');
    expect(new Date(e.occurredAt).toString()).not.toBe('Invalid Date');
  });

  it('rejects invalid payloads at publish time', () => {
    expect(() =>
      createEvent('stock.low', { ...payload, bloodType: 'Z' } as never, { source: 'test' })
    ).toThrow();
  });

  it('round-trips through JSON', () => {
    const e = createEvent('stock.low', payload, { source: 'inventory-service' });
    expect(parseEvent(Buffer.from(JSON.stringify(e)))).toEqual(e);
  });

  it('rejects unknown event types and missing ids', () => {
    expect(() => parseEvent(JSON.stringify({ type: 'nope', eventId: 'x', payload: {} }))).toThrow(/Unknown/);
    expect(() => parseEvent(JSON.stringify({ type: 'stock.low', payload }))).toThrow(/eventId/);
  });
});

describe('MemoryIdempotencyStore', () => {
  it('records each event once per consumer', async () => {
    const s = new MemoryIdempotencyStore();
    expect(await s.tryRecord('e1', 'q1')).toBe(true);
    expect(await s.tryRecord('e1', 'q1')).toBe(false);
    expect(await s.tryRecord('e1', 'q2')).toBe(true);
    await s.forget('e1', 'q1');
    expect(await s.tryRecord('e1', 'q1')).toBe(true);
  });
});
