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
      res.json(await service.getMe(req.user!.id, req.user!.email));
    })
  );

  me.post(
    '/',
    asyncHandler(async (req, res) => {
      const { consent: _consent, ...input } = createDonorSchema.parse(req.body);
      res
        .status(201)
        .json(
          await service.createMe(req.user!.id, input, { correlationId: req.correlationId }, req.user!.email)
        );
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
  // ----- Internal: only reachable on the Docker network (the gateway does not route /internal) -----
  router.get(
    '/internal/donors/:donorId/card',
    asyncHandler(async (req, res) => {
      res.json(await service.card(req.params.donorId));
    })
  );

  router.get(
    '/internal/donors/:donorId/contact',
    asyncHandler(async (req, res) => {
      res.json(await service.contact(req.params.donorId));
    })
  );

  router.get(
    '/internal/donors',
    asyncHandler(async (req, res) => {
      const after = typeof req.query.after === 'string' && req.query.after ? req.query.after : null;
      const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 1000);
      res.json(await service.snapshots(after, limit));
    })
  );

  return router;
}
