import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

const bloodType = z.enum(BLOOD_TYPES);
const isoDate = z
  .string()
  .datetime({ offset: true })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

/**
 * The single source of truth for every event exchanged on RabbitMQ.
 * Routing key = event type. See docs/events.md for producers and consumers.
 */
export const EventSchemas = {
  'donor.updated': z.object({
    donorId: z.string(),
    bloodType: bloodType.nullable(),
    location: z.object({ lat: z.number(), lng: z.number() }).nullable(),
    alertRadiusKm: z.number(),
    available: z.boolean(),
    birthDate: isoDate.nullable(),
    sex: z.enum(['M', 'F']).nullable(),
    weightKg: z.number().nullable(),
    lastDonationDate: isoDate.nullable()
  }),
  'donors.matched': z.object({
    requestId: z.string(),
    centerId: z.string(),
    requiredTypes: z.array(bloodType),
    urgency: z.enum(['CRITICAL', 'HIGH', 'NORMAL']),
    deadline: isoDate,
    donors: z.array(z.object({ donorId: z.string(), bloodType, distanceKm: z.number() })),
    wave: z.number().int().positive()
  }),
  'request.response': z.object({
    requestId: z.string(),
    centerId: z.string(),
    donorId: z.string(),
    status: z.enum(['ACCEPTED', 'DECLINED', 'ARRIVED', 'DONATED', 'NOT_ELIGIBLE']),
    distanceKm: z.number().nullable()
  }),
  'request.closed': z.object({
    requestId: z.string(),
    centerId: z.string(),
    reason: z.enum(['FULFILLED', 'EXPIRED', 'CANCELLED'])
  }),
  'donation.confirmed': z.object({
    donationId: z.string(),
    donorId: z.string(),
    centerId: z.string(),
    requestId: z.string().nullable(),
    bloodType,
    volumeMl: z.number().int().positive(),
    date: isoDate
  }),
  'stock.low': z.object({
    centerId: z.string(),
    bloodType,
    units: z.number().int().nonnegative(),
    minThreshold: z.number().int().nonnegative()
  }),
  'donor.eligible.again': z.object({
    donorId: z.string(),
    eligibleSince: isoDate
  })
} as const;

export type EventType = keyof typeof EventSchemas;
export type EventPayload<T extends EventType> = z.infer<(typeof EventSchemas)[T]>;
export const EVENT_TYPES = Object.keys(EventSchemas) as EventType[];

export interface EventEnvelope<T extends EventType = EventType> {
  eventId: string;
  type: T;
  occurredAt: string;
  source: string;
  correlationId?: string;
  payload: EventPayload<T>;
}
