import {
  compatibleDonorTypes,
  evaluateEligibility,
  EligibilityRules,
  rulesFromEnv,
  type BloodType
} from '@bloodlink/domain';
import type { DonorSnapshot, MatchedDonor, MatchQuery, ProjectionRepository } from './model';

export const SERVICE_NAME = 'matching-service';
export const DEFAULT_LIMIT = 200;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Matching (cahier §4.5, M-01): compatible ABO/Rh + available + inside the donor's own alert radius
 * (PostGIS) + eligible under the Moroccan rules, nearest first. Positions never leave the service.
 */
export class MatchingService {
  constructor(
    private readonly repo: ProjectionRepository,
    private readonly rules: EligibilityRules = rulesFromEnv(process.env),
    private readonly now: () => Date = () => new Date()
  ) {}

  /** Consumer of donor.updated. */
  onDonorUpdated(snapshot: DonorSnapshot, occurredAt: string): Promise<boolean> {
    return this.repo.upsert(snapshot, new Date(occurredAt));
  }

  async match(q: MatchQuery): Promise<MatchedDonor[]> {
    const types: BloodType[] = q.exact
      ? [...new Set(q.requiredTypes)]
      : compatibleDonorTypes(q.requiredTypes);
    if (types.length === 0) return [];
    const today = this.now();
    const since = new Date(today.getTime() - YEAR_MS).toISOString().slice(0, 10);
    const candidates = await this.repo.candidates(types, { lat: q.lat, lng: q.lng }, q.excludeDonorIds ?? []);
    return candidates
      .filter(
        (d) =>
          evaluateEligibility(
            {
              birthDate: d.birthDate,
              weightKg: d.weightKg,
              sex: d.sex,
              lastDonationDate: d.lastDonationDate,
              donationsLast12Months: d.recentDonationDates.filter((x) => x >= since).length
            },
            today,
            this.rules
          ).eligible
      )
      .slice(0, q.limit ?? DEFAULT_LIMIT)
      .map((d) => ({
        donorId: d.donorId,
        bloodType: d.bloodType,
        distanceKm: Math.round(d.distanceKm * 10) / 10
      }));
  }

  async stats() {
    return { donors: await this.repo.count(), availableByType: await this.repo.availableByType() };
  }
}
