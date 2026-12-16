import { Router } from 'express';
import { asyncHandler, requireAuth, requireRole } from '@bloodlink/common';
import {
  closeSchema,
  communityRespondSchema,
  createCommunitySchema,
  moderationSchema,
  reportSchema
} from './communitySchemas';
import type { CommunityService } from './communityService';

/** Community requests: any signed-in user (donor, centre agent, admin). */
export function communityRoutes(service: CommunityService): Router {
  const r = Router();
  const ctx = (req: { correlationId?: string }) => ({ correlationId: req.correlationId });
  const agent = requireRole('CENTER_AGENT');
  const admin = requireRole('ADMIN');

  // ----- Centre agent (fixed paths first) -----
  r.get(
    '/community/center',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.forCenter(req.user!.id, ctx(req)));
    })
  );
  r.post(
    '/community/:id/verify',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.verify(req.user!, req.params.id, ctx(req)));
    })
  );
  r.post(
    '/community/:id/responses/:responseId/confirm',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.confirmDonation(req.user!.id, req.params.id, req.params.responseId, ctx(req)));
    })
  );
  r.post(
    '/community/:id/responses/:responseId/not-eligible',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.markNotEligible(req.user!.id, req.params.id, req.params.responseId, ctx(req)));
    })
  );

  // ----- Admin moderation -----
  r.get(
    '/community/moderation',
    admin,
    asyncHandler(async (_req, res) => {
      res.json(await service.moderationQueue());
    })
  );
  r.post(
    '/community/:id/moderation',
    admin,
    asyncHandler(async (req, res) => {
      res.json(await service.moderate(req.params.id, moderationSchema.parse(req.body).action, ctx(req)));
    })
  );

  // ----- Everyone signed in -----
  r.get(
    '/community/feed',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.feed(req.user!.id, ctx(req)));
    })
  );
  r.get(
    '/community/mine',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.mine(req.user!.id));
    })
  );
  r.post(
    '/community',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.status(201).json(await service.create(req.user!, createCommunitySchema.parse(req.body), ctx(req)));
    })
  );
  r.post(
    '/community/:id/responses',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { status } = communityRespondSchema.parse(req.body);
      res.json(await service.respond(req.user!.id, req.params.id, status, ctx(req)));
    })
  );
  r.post(
    '/community/:id/responses/:responseId/arrived',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.markArrived(req.user!, req.params.id, req.params.responseId, ctx(req)));
    })
  );
  r.post(
    '/community/:id/close',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.close(req.user!, req.params.id, closeSchema.parse(req.body).reason, ctx(req)));
    })
  );
  r.post(
    '/community/:id/report',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await service.report(req.user!.id, req.params.id, reportSchema.parse(req.body).reason));
    })
  );
  return r;
}
