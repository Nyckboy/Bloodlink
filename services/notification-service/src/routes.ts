import { Router } from 'express';
import { asyncHandler, requireAuth } from '@bloodlink/common';
import { pushSubscriptionSchema, unsubscribeSchema } from './schemas';
import type { NotificationService } from './service';

export function notificationRoutes(service: NotificationService, vapidPublicKey: string | null): Router {
  const router = Router();
  const me = Router();
  me.use(requireAuth);

  me.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await service.inbox(req.user!.id));
    })
  );

  me.post(
    '/read',
    asyncHandler(async (req, res) => {
      await service.markRead(req.user!.id);
      res.status(204).end();
    })
  );

  me.post(
    '/:id/read',
    asyncHandler(async (req, res) => {
      await service.markRead(req.user!.id, req.params.id);
      res.status(204).end();
    })
  );

  me.get('/push/key', (_req, res) => {
    res.json({ publicKey: vapidPublicKey });
  });

  me.post(
    '/push/subscribe',
    asyncHandler(async (req, res) => {
      await service.subscribePush(req.user!.id, pushSubscriptionSchema.parse(req.body));
      res.status(204).end();
    })
  );

  me.post(
    '/push/unsubscribe',
    asyncHandler(async (req, res) => {
      await service.unsubscribePush(req.user!.id, unsubscribeSchema.parse(req.body).endpoint);
      res.status(204).end();
    })
  );

  router.use('/notifications', me);
  return router;
}
