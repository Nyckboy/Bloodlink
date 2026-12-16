import type { ResilientClient } from '@bloodlink/common';
import type { DonorSnapshot } from './model';
import type { MatchingService } from './service';

interface Page {
  items: (DonorSnapshot & { updatedAt: string })[];
  next: string | null;
}

/**
 * Fills an empty read model from donor-service (first start, or after the database was reset).
 * Each row uses the donor's updatedAt as its version, so any newer donor.updated event still wins.
 */
export async function resyncFromDonorService(
  service: MatchingService,
  donors: ResilientClient
): Promise<number> {
  let after: string | null = null;
  let total = 0;
  do {
    const query: string = after ? `&after=${encodeURIComponent(after)}` : '';
    const page: Page = await donors.get<Page>(`/internal/donors?limit=500${query}`);
    for (const { updatedAt, ...snapshot } of page.items) {
      await service.onDonorUpdated(snapshot, updatedAt);
      total++;
    }
    after = page.next;
  } while (after);
  return total;
}
