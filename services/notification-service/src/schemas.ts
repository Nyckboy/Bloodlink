import { z } from 'zod';

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(1000)
    .refine((u) => u.startsWith('https://'), 'Push endpoints must use https'),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) })
});

export const unsubscribeSchema = z.object({ endpoint: z.string().max(1000) });
