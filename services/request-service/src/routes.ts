import { Router } from 'express';
import { asyncHandler, requireRole } from '@bloodlink/common';
import { createRequestSchema, respondSchema } from './schemas';
import type { RequestService } from './service';

export function requestRoutes(service: RequestService): Router {
  const r = Router();
  const ctx = (req: { correlationId?: string }) => ({ correlationId: req.correlationId });
  const agent = requireRole('CENTER_AGENT');
  const donor = requireRole('DONOR');

  // ----- Donor -----
  r.get(
    '/requests/alerts',
    donor,
    asyncHandler(async (req, res) => {
      res.json(await service.alerts(req.user!.id));
    })
  );
  r.post(
    '/requests/:id/responses',
    donor,
    asyncHandler(async (req, res) => {
      const { status } = respondSchema.parse(req.body);
      res.json(await service.respond(req.user!.id, req.params.id, status, ctx(req)));
    })
  );

  // ----- Centre agent -----
  r.get(
    '/requests/suggestions',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.suggestions(req.user!.id, ctx(req)));
    })
  );
  r.post(
    '/requests/suggestions/:id/dismiss',
    agent,
    asyncHandler(async (req, res) => {
      await service.dismissSuggestion(req.user!.id, req.params.id, ctx(req));
      res.status(204).end();
    })
  );
  r.post(
    '/requests',
    agent,
    asyncHandler(async (req, res) => {
      res.status(201).json(await service.create(req.user!.id, createRequestSchema.parse(req.body), ctx(req)));
    })
  );
  r.get(
    '/requests',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.listForCenter(req.user!.id, ctx(req)));
    })
  );
  r.get(
    '/requests/:id',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.detailForCenter(req.user!.id, req.params.id, ctx(req)));
    })
  );
  r.post(
    '/requests/:id/cancel',
    agent,
    asyncHandler(async (req, res) => {
      res.json(await service.cancel(req.user!.id, req.params.id, ctx(req)));
    })
  );
  const actions = {
    arrived: service.markArrived.bind(service),
    confirm: service.confirmDonation.bind(service),
    'not-eligible': service.markNotEligible.bind(service)
  } as const;
  for (const [path, action] of Object.entries(actions)) {
    r.post(
      `/requests/:id/responses/:responseId/${path}`,
      agent,
      asyncHandler(async (req, res) => {
        res.json(await action(req.user!.id, req.params.id, req.params.responseId, ctx(req)));
      })
    );
  }
  return r;
}
