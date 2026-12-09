import { evaluateEligibility, EligibilityResult } from '@bloodlink/domain';
import { createEvent, EventEnvelope } from '@bloodlink/events';
import { HttpError } from '@bloodlink/common';
import type { Donation, Donor, DonorInput, DonorPatch, DonorRepository } from './model';

export const SERVICE_NAME = 'donor-service';

export interface Publisher {
  publish(event: EventEnvelope): Promise<void>;
}

export interface Ctx {
  correlationId?: string;
}

export interface DonorView extends Donor {
  eligibility: EligibilityResult;
}

export class DonorService {
  constructor(
    private readonly repo: DonorRepository,
    private readonly publisher: Publisher,
    private readonly logger: { error(obj: unknown, msg?: string): void }
  ) {}

  private view(donor: Donor): DonorView {
    return {
      ...donor,
      eligibility: evaluateEligibility({
        birthDate: donor.birthDate,
        weightKg: donor.weightKg,
        sex: donor.sex,
        lastDonationDate: donor.lastDonationDate
      })
    };
  }

  private async requireByKeycloakId(keycloakId: string): Promise<Donor> {
    const donor = await this.repo.findByKeycloakId(keycloakId);
    if (!donor) throw HttpError.notFound('Donor profile not created yet');
    return donor;
  }

  /**
   * Publishes donor.updated so matching-service can refresh its read model.
   * A broker outage must not fail the user's request: the next update will resync.
   */
  private async announce(donor: Donor, ctx: Ctx): Promise<void> {
    try {
      await this.publisher.publish(
        createEvent(
          'donor.updated',
          {
            donorId: donor.id,
            bloodType: donor.bloodType,
            location: donor.location,
            alertRadiusKm: donor.alertRadiusKm,
            available: donor.available,
            birthDate: donor.birthDate,
            sex: donor.sex,
            weightKg: donor.weightKg,
            lastDonationDate: donor.lastDonationDate
          },
          { source: SERVICE_NAME, correlationId: ctx.correlationId }
        )
      );
    } catch (err) {
      this.logger.error({ err, donorId: donor.id }, 'Failed to publish donor.updated');
    }
  }

  async getMe(keycloakId: string): Promise<DonorView> {
    return this.view(await this.requireByKeycloakId(keycloakId));
  }

  async createMe(keycloakId: string, input: DonorInput, ctx: Ctx = {}): Promise<DonorView> {
    if (await this.repo.findByKeycloakId(keycloakId))
      throw HttpError.conflict('Donor profile already exists');
    const donor = await this.repo.create(keycloakId, input);
    await this.announce(donor, ctx);
    return this.view(donor);
  }

  async updateMe(keycloakId: string, patch: DonorPatch, ctx: Ctx = {}): Promise<DonorView> {
    const current = await this.requireByKeycloakId(keycloakId);
    const donor = await this.repo.update(current.id, patch);
    await this.announce(donor, ctx);
    return this.view(donor);
  }

  async myDonations(keycloakId: string): Promise<Donation[]> {
    const donor = await this.requireByKeycloakId(keycloakId);
    return this.repo.listDonations(donor.id);
  }

  /** Consumer of donation.confirmed: history (D-03) + lastDonationDate for eligibility. */
  async onDonationConfirmed(donation: Donation, ctx: Ctx = {}): Promise<void> {
    const donor = await this.repo.findById(donation.donorId);
    if (!donor) throw new Error(`Unknown donor ${donation.donorId}`);
    const inserted = await this.repo.recordDonation(donation);
    if (inserted) {
      const updated = await this.repo.findById(donation.donorId);
      if (updated) await this.announce(updated, ctx);
    }
  }
}
