import { z } from 'zod';
import { BLOOD_TYPES } from '@bloodlink/domain';

export const matchQuerySchema = z.object({
  requestId: z.string().optional(),
  requiredTypes: z.array(z.enum(BLOOD_TYPES)).min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  exact: z.boolean().optional(),
  excludeDonorIds: z.array(z.string()).max(5000).optional(),
  limit: z.number().int().min(1).max(1000).optional()
});
