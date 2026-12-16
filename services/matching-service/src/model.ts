import type { BloodType, GeoPoint, Sex } from '@bloodlink/domain';

/** What matching knows about a donor: exactly the donor.updated payload. */
export interface DonorSnapshot {
  donorId: string;
  bloodType: BloodType | null;
  location: GeoPoint | null;
  alertRadiusKm: number;
  available: boolean;
  birthDate: string | null;
  sex: Sex | null;
  weightKg: number | null;
  lastDonationDate: string | null;
  recentDonationDates: string[];
}

/** A donor inside their own alert radius of the point, with the distance in km. */
export interface Candidate extends DonorSnapshot {
  bloodType: BloodType;
  distanceKm: number;
}

export interface MatchQuery {
  requestId?: string;
  requiredTypes: BloodType[];
  lat: number;
  lng: number;
  /** Only donors of exactly these types (shortage invitations: O+ donors don't fix an O- shortage). */
  exact?: boolean;
  /** Donors already alerted or not to alert (the requester themself). */
  excludeDonorIds?: string[];
  limit?: number;
}

export interface MatchedDonor {
  donorId: string;
  bloodType: BloodType;
  distanceKm: number;
}

export interface ProjectionRepository {
  /** Writes the snapshot unless a newer event already did. Returns false if it was ignored. */
  upsert(snapshot: DonorSnapshot, sourceAt: Date): Promise<boolean>;
  /** Available donors of these types whose own alert radius covers the point, nearest first. */
  candidates(types: BloodType[], point: GeoPoint, excludeDonorIds: string[]): Promise<Candidate[]>;
  count(): Promise<number>;
  availableByType(): Promise<Partial<Record<BloodType, number>>>;
  ping(): Promise<boolean>;
}
