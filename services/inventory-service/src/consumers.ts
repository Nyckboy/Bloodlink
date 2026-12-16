import type { EventBus, EventPayload, IdempotencyStore } from '@bloodlink/events';
import type { InventoryService } from './service';

export async function registerConsumers(bus: EventBus, service: InventoryService, store: IdempotencyStore) {
  await bus.subscribe(
    'donations',
    ['donation.confirmed'],
    async (event) => {
      const p = event.payload as EventPayload<'donation.confirmed'>;
      // A donation given for a named patient (community request) is not general stock.
      if (p.forPatient) return;
      await service.onDonationConfirmed(p.centerId, p.bloodType);
    },
    store
  );
}
