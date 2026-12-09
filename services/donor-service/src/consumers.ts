import type { EventBus, IdempotencyStore } from '@bloodlink/events';
import type { DonorService } from './service';

export async function registerConsumers(bus: EventBus, service: DonorService, store: IdempotencyStore) {
  await bus.subscribe(
    'donations',
    ['donation.confirmed'],
    async (event) => {
      if (event.type !== 'donation.confirmed') return;
      const p = event.payload as import('@bloodlink/events').EventPayload<'donation.confirmed'>;
      await service.onDonationConfirmed(
        {
          id: p.donationId,
          donorId: p.donorId,
          centerId: p.centerId,
          requestId: p.requestId,
          date: p.date.slice(0, 10),
          volumeMl: p.volumeMl,
          bloodType: p.bloodType,
          status: 'CONFIRMED'
        },
        { correlationId: event.correlationId }
      );
    },
    store
  );
}
