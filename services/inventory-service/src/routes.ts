import { Router } from 'express';
import { asyncHandler, requireAuth, requireRole } from '@bloodlink/common';
import {
  bloodTypeParam,
  centerSchema,
  centerStatusSchema,
  listCentersQuery,
  movementSchema,
  thresholdSchema
} from './schemas';
import type { InventoryService } from './service';

export function inventoryRoutes(service: InventoryService): Router {
  const router = Router();
  const ctx = (req: { correlationId?: string }) => ({ correlationId: req.correlationId });

  // ----- Centres (I-01) -----
  router.post(
    '/centers',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      res.status(201).json(await service.registerCenter(req.user!.id, centerSchema.parse(req.body)));
    })
  );
  router.get(
    '/centers/mine',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      res.json(await service.myCenter(req.user!.id));
    })
  );
  router.get(
    '/centers',
    requireRole('ADMIN'),
    asyncHandler(async (req, res) => {
      res.json(await service.listCenters(listCentersQuery.parse(req.query).status));
    })
  );
  router.patch(
    '/centers/:id/status',
    requireRole('ADMIN'),
    asyncHandler(async (req, res) => {
      const { status, reason } = centerStatusSchema.parse(req.body);
      res.json(await service.setCenterStatus(req.params.id, status, reason));
    })
  );
  router.get(
    '/centers/directory',
    requireAuth,
    asyncHandler(async (_req, res) => {
      res.json(await service.directory());
    })
  );
  router.get(
    '/centers/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.publicCenter(req.params.id));
    })
  );

  // ----- Stock (I-02, I-03, I-04) -----
  router.get(
    '/stocks/mine',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      res.json(await service.myStocks(req.user!.id));
    })
  );
  router.post(
    '/stocks/mine/movements',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      const { bloodType, delta } = movementSchema.parse(req.body);
      res.json(await service.move(req.user!.id, bloodType, delta, ctx(req)));
    })
  );
  router.patch(
    '/stocks/mine/:bloodType/threshold',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      const bloodType = bloodTypeParam.parse(req.params.bloodType);
      const { minThreshold } = thresholdSchema.parse(req.body);
      res.json(await service.setThreshold(req.user!.id, bloodType, minThreshold, ctx(req)));
    })
  );
  router.get(
    '/stocks/mine/forecast',
    requireRole('CENTER_AGENT'),
    asyncHandler(async (req, res) => {
      res.json(await service.myForecast(req.user!.id));
    })
  );
  router.get(
    '/stocks/overview',
    requireRole('ADMIN'),
    asyncHandler(async (_req, res) => {
      res.json(await service.overview());
    })
  );

  // ----- Internal: only reachable on the Docker network (the gateway does not route /internal) -----
  router.get(
    '/internal/members/:keycloakId/center',
    asyncHandler(async (req, res) => {
      res.json(await service.memberCenter(req.params.keycloakId));
    })
  );

  // Dev only (never in production): back-dated movements so the forecast has a history.
  if (process.env.NODE_ENV !== 'production') {
    router.post(
      '/internal/dev/centers/:centerId/history',
      asyncHandler(async (req, res) => {
        res.json(await service.seedHistory(req.params.centerId));
      })
    );
    // Runs the hourly shortage forecast now (demo)
    router.post(
      '/internal/dev/forecast/run',
      asyncHandler(async (_req, res) => {
        res.json({ announced: await service.runShortageForecast() });
      })
    );
  }

  router.get(
    '/internal/centers/:centerId',
    asyncHandler(async (req, res) => {
      res.json(await service.publicCenter(req.params.centerId));
    })
  );
  router.get(
    '/internal/centers/:centerId/members',
    asyncHandler(async (req, res) => {
      res.json(await service.centerMembers(req.params.centerId));
    })
  );

  return router;
}
