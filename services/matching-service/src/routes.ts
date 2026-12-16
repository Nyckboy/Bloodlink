import { Router } from 'express';
import { asyncHandler } from '@bloodlink/common';
import { matchQuerySchema } from './schemas';
import type { MatchingService } from './service';

/** Internal API only: the gateway has no route to matching-service. */
export function matchingRoutes(service: MatchingService): Router {
  const router = Router();

  router.post(
    '/internal/match',
    asyncHandler(async (req, res) => {
      res.json({ donors: await service.match(matchQuerySchema.parse(req.body)) });
    })
  );

  router.get(
    '/internal/stats',
    asyncHandler(async (_req, res) => {
      res.json(await service.stats());
    })
  );

  return router;
}
