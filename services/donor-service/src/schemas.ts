import { z } from 'zod';
import { ALERT_RADII_KM, BLOOD_TYPES } from '@bloodlink/domain';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const radius = z
  .number()
  .int()
  .refine(
    (v) => (ALERT_RADII_KM as readonly number[]).includes(v),
    `Radius must be one of ${ALERT_RADII_KM.join(', ')} km`
  );

const profileFields = {
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{9,20}$/, 'Invalid phone number')
    .nullable(),
  bloodType: z.enum(BLOOD_TYPES).nullable(),
  birthDate: date.nullable(),
  sex: z.enum(['M', 'F']).nullable(),
  weightKg: z.number().min(20).max(300).nullable(),
  city: z.string().trim().max(80).nullable(),
  address: z.string().trim().max(200).nullable(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(),
  /** Declared by the donor at sign-up (donations confirmed later update it automatically). */
  lastDonationDate: date.nullable(),
  alertRadiusKm: radius,
  available: z.boolean()
};

/** D-01: create the profile after Keycloak sign-up. Explicit consent is mandatory (CNDP). */
export const createDonorSchema = z
  .object({
    ...profileFields,
    phone: profileFields.phone.default(null),
    bloodType: profileFields.bloodType.default(null),
    birthDate: profileFields.birthDate.default(null),
    sex: profileFields.sex.default(null),
    weightKg: profileFields.weightKg.default(null),
    city: profileFields.city.default(null),
    address: profileFields.address.default(null),
    location: profileFields.location.default(null),
    lastDonationDate: profileFields.lastDonationDate.default(null),
    alertRadiusKm: radius.default(10),
    available: z.boolean().default(true),
    consent: z.literal(true, { errorMap: () => ({ message: 'Explicit consent is required' }) })
  })
  .strict();

export const updateDonorSchema = z.object(profileFields).partial().strict();

/** D-02 */
export const availabilitySchema = z
  .object({ available: z.boolean(), alertRadiusKm: radius })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
