import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

export const centerSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    city: z.string().trim().min(2).max(80),
    address: z.string().trim().min(3).max(200),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{9,20}$/, 'Invalid phone number')
      .nullable()
      .default(null),
    openingHours: z.string().trim().max(120).nullable().default(null)
  })
  .strict();

export const centerStatusSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    reason: z.string().trim().min(3).max(300).optional()
  })
  .strict()
  .refine((v) => v.status !== 'REJECTED' || v.reason, { message: 'A reason is required to reject a centre' });

export const listCentersQuery = z.object({ status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional() });

/** I-02: bags in (positive) or out (negative). */
export const movementSchema = z
  .object({
    bloodType: z.enum(BLOOD_TYPES),
    delta: z
      .number()
      .int()
      .refine((v) => v !== 0 && Math.abs(v) <= 500, 'Quantity must be between 1 and 500 bags')
  })
  .strict();

export const thresholdSchema = z.object({ minThreshold: z.number().int().min(0).max(1000) }).strict();

export const bloodTypeParam = z.enum(BLOOD_TYPES);
