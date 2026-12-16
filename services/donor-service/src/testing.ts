import type { EventEnvelope } from '@bloodlink/events';
import type { Donation, Donor, DonorContact, DonorInput, DonorPatch, DonorRepository } from './model';
import type { Publisher } from './service';

/** In-memory repository used by unit and route tests. */
export class InMemoryDonorRepository implements DonorRepository {
  donors: Donor[] = [];
  donations: Donation[] = [];

  async findByKeycloakId(keycloakId: string) {
    return this.donors.find((d) => d.keycloakId === keycloakId) ?? null;
  }
  async findById(id: string) {
    return this.donors.find((d) => d.id === id) ?? null;
  }
  async create(keycloakId: string, input: DonorInput) {
    const now = new Date().toISOString();
    const donor: Donor = {
      ...input,
      id: keycloakId,
      keycloakId,
      consentAt: now,
      createdAt: now,
      updatedAt: now
    };
    this.donors.push(donor);
    return donor;
  }
  async update(id: string, patch: DonorPatch) {
    const donor = (await this.findById(id))!;
    Object.assign(donor, patch, { updatedAt: new Date().toISOString() });
    return donor;
  }
  async listDonations(donorId: string) {
    return this.donations.filter((d) => d.donorId === donorId).sort((a, b) => b.date.localeCompare(a.date));
  }
  async listPage(afterId: string | null, limit: number) {
    return [...this.donors]
      .filter((d) => !afterId || d.id > afterId)
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit);
  }
  async donationDatesSince(donorId: string, since: string) {
    return this.donations
      .filter((d) => d.donorId === donorId && d.date >= since)
      .map((d) => d.date)
      .sort()
      .reverse();
  }
  async recordDonation(d: Donation) {
    if (this.donations.some((x) => x.id === d.id)) return false;
    this.donations.push(d);
    const donor = (await this.findById(d.donorId))!;
    if (!donor.lastDonationDate || donor.lastDonationDate < d.date) donor.lastDonationDate = d.date;
    return true;
  }
  emails = new Map<string, string>();
  async setEmail(id: string, email: string) {
    this.emails.set(id, email);
  }
  async contact(id: string): Promise<DonorContact | null> {
    const d = await this.findById(id);
    return d ? { donorId: d.id, firstName: d.firstName, email: this.emails.get(id) ?? null } : null;
  }
  async ping() {
    return true;
  }
}

export class RecordingPublisher implements Publisher {
  events: EventEnvelope[] = [];
  fail = false;
  async publish(event: EventEnvelope) {
    if (this.fail) throw new Error('broker down');
    this.events.push(event);
  }
}
