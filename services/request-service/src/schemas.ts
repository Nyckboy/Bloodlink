import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

export const createRequestSchema = z
  .object({
    requiredTypes: z.array(z.enum(BLOOD_TYPES)).min(1).max(8),
    unitsNeeded: z.number().int().min(1).max(50),
    urgency: z.enum(['CRITICAL', 'HIGH', 'NORMAL']),
    deadline: z.string().datetime({ offset: true }),
    notes: z.string().trim().max(500).nullable().optional(),
    suggestionId: z.string().uuid().optional()
  })
  .strict();

export const respondSchema = z.object({ status: z.enum(['ACCEPTED', 'DECLINED']) }).strict();
