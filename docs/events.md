# Event catalog (RabbitMQ)

Source of truth: [`packages/events/src/catalog.ts`](../packages/events/src/catalog.ts) (zod schemas).
Every event is published on the topic exchange **`bloodlink.events`** with the event type as routing key.

## Envelope

```json
{
  "eventId": "uuid, used for idempotency",
  "type": "donation.confirmed",
  "occurredAt": "2026-12-09T10:00:00.000Z",
  "source": "request-service",
  "correlationId": "same id as the HTTP request that caused it",
  "payload": {}
}
```

## Events

| Event | Producer | Consumers | Status |
|---|---|---|---|
| `donor.updated` | donor-service | matching-service (read model) | produced ✅ |
| `donors.matched` | request-service | notification-service | produced ✅ (once matching exists) |
| `request.response` | request-service | notification-service (WebSocket to centre) | produced ✅ |
| `request.closed` | request-service | notification-service | produced ✅ |
| `donation.confirmed` | request-service ✅ | donor-service ✅, inventory-service ✅, reward-service, matching-service | produced and consumed ✅ |
| `stock.low` | inventory-service ✅ | request-service ✅ (pre-filled request) | ✅ |
| `donor.eligible.again` | reward-service | notification-service | S4 |

## Queues and rules

- Each consumer declares a durable queue named `<service>.<name>`, e.g. `donor-service.donations`.
- A failed message is redelivered once, then goes to `<queue>.dlq` via the exchange `bloodlink.dlx`.
- Consumers are **idempotent**: they record `(eventId, consumer)` in their own `processed_events` table
  and skip duplicates.
- Publishing uses confirm channels and persistent messages. If notification-service is down, its queue
  keeps the messages and alerts go out when it restarts (CDC section 5, "Disponibilité").
