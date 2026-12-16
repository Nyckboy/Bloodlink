import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

const bloodType = z.enum(BLOOD_TYPES);
const requestKind = z.enum(['URGENT', 'COMMUNITY']).default('URGENT');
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
    lastDonationDate: isoDate.nullable(),
    /** Donation dates of the last 365 days, so matching can apply the yearly limit (5 M / 3 F). */
    recentDonationDates: z.array(isoDate).default([])
  }),
  'donors.matched': z.object({
    /** URGENT: published by a centre. COMMUNITY: published by anyone for a patient. */
    kind: requestKind,
    requestId: z.string(),
    centerId: z.string(),
    centerName: z.string(),
    centerCity: z.string(),
    hospitalName: z.string().nullable().default(null),
    requiredTypes: z.array(bloodType),
    urgency: z.enum(['CRITICAL', 'HIGH', 'NORMAL']),
    deadline: isoDate,
    donors: z.array(z.object({ donorId: z.string(), bloodType, distanceKm: z.number() })),
    wave: z.number().int().positive()
  }),
  'request.response': z.object({
    kind: requestKind,
    /** Author of a community request (told when a donor accepts). */
    requesterId: z.string().nullable().default(null),
    requestId: z.string(),
    centerId: z.string(),
    donorId: z.string(),
    status: z.enum(['ACCEPTED', 'DECLINED', 'ARRIVED', 'DONATED', 'NOT_ELIGIBLE']),
    bloodType: bloodType.nullable().default(null),
    distanceKm: z.number().nullable()
  }),
  'request.closed': z.object({
    kind: requestKind,
    requestId: z.string(),
    centerId: z.string(),
    reason: z.enum(['FULFILLED', 'EXPIRED', 'CANCELLED']),
    /** Donors who had accepted (or arrived) but not donated yet: they must be told not to come. */
    pendingDonorIds: z.array(z.string()).default([])
  }),
  'donation.confirmed': z.object({
    donationId: z.string(),
    donorId: z.string(),
    centerId: z.string(),
    requestId: z.string().nullable(),
    bloodType,
    volumeMl: z.number().int().positive(),
    date: isoDate,
    /** Given for a named patient (community request): not added to the centre's general stock. */
    forPatient: z.boolean().default(false)
  }),
  /** The forecast says this type runs out within 7 days (at most once a week per centre and type). */
  'stock.shortage.forecast': z.object({
    centerId: z.string(),
    centerName: z.string(),
    centerCity: z.string(),
    lat: z.number(),
    lng: z.number(),
    bloodType,
    units: z.number().int().nonnegative(),
    dailyNeed: z.number().nonnegative(),
    daysLeft: z.number().int().nonnegative(),
    emptyOn: isoDate,
    week: z.number().int()
  }),
  'community.verified': z.object({
    requestId: z.string(),
    requesterId: z.string(),
    centerName: z.string()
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
/** What a producer passes: fields with a default may be left out. */
export type EventInput<T extends EventType> = z.input<(typeof EventSchemas)[T]>;
export const EVENT_TYPES = Object.keys(EventSchemas) as EventType[];

export interface EventEnvelope<T extends EventType = EventType> {
  eventId: string;
  type: T;
  occurredAt: string;
  source: string;
  correlationId?: string;
  payload: EventPayload<T>;
}
