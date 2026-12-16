import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

/**
 * Blood donation is free in Morocco (Law 03-94): a request mentioning money is refused.
 * French, English, Darija/Arabic words. A word boundary keeps "madame" or "payer" in "pays" safe.
 */
const MONEY =
  /(\b(dh|dhs|mad|dirhams?|argent|payer|paiement|pay[eé]|virement|r[eé]mun[eé]ration|r[eé]compense|prix|money|cash|pay|payment|flous|flouss)\b|درهم|دراهم|فلوس|ثمن|مقابل مادي)/i;

export function mentionsMoney(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => !!t && MONEY.test(t));
}

const phone = z
  .string()
  .trim()
  .regex(/^[+0-9 ()-]{8,20}$/, 'Invalid phone number');

export const createCommunitySchema = z
  .object({
    patientName: z.string().trim().min(2).max(100),
    relation: z.enum(['SELF', 'FAMILY', 'FRIEND', 'OTHER']),
    bloodType: z.enum(BLOOD_TYPES),
    unitsNeeded: z.number().int().min(1).max(10),
    urgency: z.enum(['CRITICAL', 'HIGH', 'NORMAL']),
    hospitalName: z.string().trim().min(2).max(150),
    centerId: z.string().min(1),
    contactPhone: phone,
    deadline: z.string().datetime({ offset: true }),
    notes: z.string().trim().max(300).nullable().optional()
  })
  .strict();

export const communityRespondSchema = z.object({ status: z.enum(['ACCEPTED', 'DECLINED']) }).strict();
export const closeSchema = z.object({ reason: z.enum(['FULFILLED', 'CANCELLED']) }).strict();
export const reportSchema = z.object({ reason: z.enum(['FAKE', 'MONEY', 'DUPLICATE', 'OTHER']) }).strict();
export const moderationSchema = z.object({ action: z.enum(['RESTORE', 'REMOVE']) }).strict();
