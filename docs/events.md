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

| Event | Producer | Consumers | What it carries |
|---|---|---|---|
| `donor.updated` | donor-service | matching-service (PostGIS read model) | profile, location, availability, radius, last 12 months of donation dates |
| `donors.matched` | request-service | notification-service (alert the donors) | `kind` URGENT or COMMUNITY, donor ids + distance, centre, hospital |
| `request.response` | request-service | notification-service (agents live; family for COMMUNITY) | response status, donor blood type, `requesterId` |
| `request.closed` | request-service | notification-service (tell donors still on the way) | reason, `pendingDonorIds` |
| `donation.confirmed` | request-service | donor-service (history), inventory-service (+1 bag unless `forPatient`) | donor, centre, blood type, `forPatient` |
| `stock.low` | inventory-service | request-service (pre-filled request), notification-service (agents) | units, threshold |
| `stock.shortage.forecast` | inventory-service (hourly job) | notification-service (invite eligible donors of that type, tell agents) | units, use per day, days left, empty date, week |
| `community.verified` | request-service | notification-service (tell the family) | request, requester, centre name |
| `donor.eligible.again` | reward-service (S4) | notification-service | donor |

## Queues and rules

- Each consumer declares a durable queue named `<service>.<name>`, e.g. `donor-service.donations`.
- A failed message is redelivered once, then goes to `<queue>.dlq` via the exchange `bloodlink.dlx`.
- Consumers are **idempotent**: they record `(eventId, consumer)` in their own `processed_events` table
  and skip duplicates.
- Publishing uses confirm channels and persistent messages. If notification-service is down, its queue
  keeps the messages and alerts go out when it restarts (CDC section 5, "Disponibilité").
