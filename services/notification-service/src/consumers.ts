import type { EventBus, EventPayload, IdempotencyStore } from '@bloodlink/events';
import type { NotificationService } from './service';

export async function registerConsumers(
  bus: EventBus,
  service: NotificationService,
  store: IdempotencyStore
) {
  await bus.subscribe(
    'alerts',
    ['donors.matched', 'request.closed', 'donation.confirmed', 'donor.eligible.again', 'community.verified'],
    async (event) => {
      switch (event.type) {
        case 'donors.matched':
          await service.onDonorsMatched(event.payload as EventPayload<'donors.matched'>);
          break;
        case 'request.closed':
          await service.onRequestClosed(event.payload as EventPayload<'request.closed'>);
          break;
        case 'donation.confirmed':
          await service.onDonationConfirmed(event.payload as EventPayload<'donation.confirmed'>);
          break;
        case 'donor.eligible.again':
          await service.onEligibleAgain(event.payload as EventPayload<'donor.eligible.again'>);
          break;
        case 'community.verified':
          await service.onCommunityVerified(event.payload as EventPayload<'community.verified'>);
          break;
      }
    },
    store
  );
  await bus.subscribe(
    'centers',
    ['request.response', 'stock.low', 'stock.shortage.forecast'],
    async (event) => {
      if (event.type === 'stock.shortage.forecast') {
        await service.onShortageForecast(event.payload as EventPayload<'stock.shortage.forecast'>);
      } else if (event.type === 'request.response') {
        await service.onRequestResponse(event.payload as EventPayload<'request.response'>, event.eventId);
      } else {
        await service.onStockLow(event.payload as EventPayload<'stock.low'>, event.eventId);
      }
    },
    store
  );
}
