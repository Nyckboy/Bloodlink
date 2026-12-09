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
  /** Inserts the donation and moves lastDonationDate forward if newer. Returns false if it already existed. */
  recordDonation(donation: Donation): Promise<boolean>;
  ping(): Promise<boolean>;
}
