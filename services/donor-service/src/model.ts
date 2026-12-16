import type { BloodType, GeoPoint, Sex } from '@bloodlink/domain';

export interface Donor {
  id: string;
  keycloakId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  bloodType: BloodType | null;
  birthDate: string | null; // YYYY-MM-DD
  sex: Sex | null;
  weightKg: number | null;
  city: string | null;
  address: string | null;
  location: GeoPoint | null;
  alertRadiusKm: number;
  available: boolean;
  lastDonationDate: string | null; // YYYY-MM-DD
  consentAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DonorContact {
  donorId: string;
  firstName: string;
  email: string | null;
}

export interface Donation {
  id: string;
  donorId: string;
  centerId: string;
  requestId: string | null;
  date: string;
  volumeMl: number;
  bloodType: BloodType;
  status: string;
}

export type DonorInput = Omit<Donor, 'id' | 'keycloakId' | 'consentAt' | 'createdAt' | 'updatedAt'>;
export type DonorPatch = Partial<DonorInput>;

export interface DonorRepository {
  findByKeycloakId(keycloakId: string): Promise<Donor | null>;
  findById(id: string): Promise<Donor | null>;
  create(keycloakId: string, input: DonorInput): Promise<Donor>;
  update(id: string, patch: DonorPatch): Promise<Donor>;
  listDonations(donorId: string): Promise<Donation[]>;
  /** Donors ordered by id, after the given id (keyset pagination for the matching resync). */
  listPage(afterId: string | null, limit: number): Promise<Donor[]>;
  /** Dates (YYYY-MM-DD) of the donor's donations on or after the given day. */
  donationDatesSince(donorId: string, since: string): Promise<string[]>;
  /** Inserts the donation and moves lastDonationDate forward if newer. Returns false if it already existed. */
  recordDonation(donation: Donation): Promise<boolean>;
  /** Keeps the login email in sync with Keycloak (used for notification emails only). */
  setEmail(id: string, email: string): Promise<void>;
  /** What notification-service needs to email a donor. */
  contact(id: string): Promise<DonorContact | null>;
  ping(): Promise<boolean>;
}
