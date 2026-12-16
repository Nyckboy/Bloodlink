import type { EventBus, EventPayload, IdempotencyStore } from '@bloodlink/events';
import type { MatchingService } from './service';

export async function registerConsumers(bus: EventBus, service: MatchingService, store: IdempotencyStore) {
  await bus.subscribe(
    'donors',
    ['donor.updated'],
    async (event) => {
      await service.onDonorUpdated(event.payload as EventPayload<'donor.updated'>, event.occurredAt);
    },
    store
  );
}
