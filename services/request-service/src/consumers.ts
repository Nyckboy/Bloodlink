import type { EventBus, EventPayload, IdempotencyStore } from '@bloodlink/events';
import type { RequestService } from './service';

export async function registerConsumers(bus: EventBus, service: RequestService, store: IdempotencyStore) {
  await bus.subscribe(
    'stock-alerts',
    ['stock.low'],
    async (event) => service.onStockLow(event.payload as EventPayload<'stock.low'>),
    store
  );
}
