import { Router } from 'express';
import { asyncHandler, requireRole } from '@bloodlink/common';
import { availabilitySchema, createDonorSchema, updateDonorSchema } from './schemas';
import type { DonorService } from './service';

export function donorRoutes(service: DonorService): Router {
  const router = Router();
  const me = Router();
  me.use(requireRole('DONOR'));

  me.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await service.getMe(req.user!.id));
    })
  );

  me.post(
    '/',
    asyncHandler(async (req, res) => {
      const { consent: _consent, ...input } = createDonorSchema.parse(req.body);
      res.status(201).json(await service.createMe(req.user!.id, input, { correlationId: req.correlationId }));
    })
  );

  me.patch(
    '/',
    asyncHandler(async (req, res) => {
      const patch = updateDonorSchema.parse(req.body);
      res.json(await service.updateMe(req.user!.id, patch, { correlationId: req.correlationId }));
    })
  );

  me.patch(
    '/availability',
    asyncHandler(async (req, res) => {
      const patch = availabilitySchema.parse(req.body);
      const donor = await service.updateMe(req.user!.id, patch, { correlationId: req.correlationId });
      res.json({ available: donor.available, alertRadiusKm: donor.alertRadiusKm });
    })
  );

  me.get(
    '/donations',
    asyncHandler(async (req, res) => {
      res.json(await service.myDonations(req.user!.id));
    })
  );

  router.use('/donors/me', me);
  return router;
}
