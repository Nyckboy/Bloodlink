import type { EventBus, EventPayload, IdempotencyStore } from '@bloodlink/events';
import type { InventoryService } from './service';

export async function registerConsumers(bus: EventBus, service: InventoryService, store: IdempotencyStore) {
  await bus.subscribe(
    'donations',
    ['donation.confirmed'],
    async (event) => {
      const p = event.payload as EventPayload<'donation.confirmed'>;
      await service.onDonationConfirmed(p.centerId, p.bloodType);
    },
    store
  );
}
