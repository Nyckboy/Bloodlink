import { evaluateEligibility, EligibilityResult, EligibilityRules, rulesFromEnv } from '@bloodlink/domain';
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
    private readonly logger: { error(obj: unknown, msg?: string): void },
    private readonly rules: EligibilityRules = rulesFromEnv(process.env),
    private readonly now: () => Date = () => new Date()
  ) {}

  /** Donation dates over the rolling 12 months used by the yearly limit. */
  private recentDonationDates(donorId: string): Promise<string[]> {
    const since = new Date(this.now().getTime() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return this.repo.donationDatesSince(donorId, since);
  }

  private async view(donor: Donor): Promise<DonorView> {
    const recent = await this.recentDonationDates(donor.id);
    return {
      ...donor,
      eligibility: evaluateEligibility(
        {
          birthDate: donor.birthDate,
          weightKg: donor.weightKg,
          sex: donor.sex,
          lastDonationDate: donor.lastDonationDate,
          donationsLast12Months: recent.length
        },
        this.now(),
        this.rules
      )
    };
  }

  private async requireByKeycloakId(keycloakId: string): Promise<Donor> {
    const donor = await this.repo.findByKeycloakId(keycloakId);
    if (!donor) throw HttpError.notFound('Donor profile not created yet');
    return donor;
  }

  /** What other services may know about a donor (the donor.updated payload): no name, phone or address. */
  private async snapshot(donor: Donor) {
    return {
      donorId: donor.id,
      bloodType: donor.bloodType,
      location: donor.location,
      alertRadiusKm: donor.alertRadiusKm,
      available: donor.available,
      birthDate: donor.birthDate,
      sex: donor.sex,
      weightKg: donor.weightKg,
      lastDonationDate: donor.lastDonationDate,
      recentDonationDates: await this.recentDonationDates(donor.id)
    };
  }

  /**
   * Internal: what request-service needs when a donor answers a community request
   * (compatibility, eligibility, and the name and phone shared with the family once they accept).
   */
  async card(donorId: string) {
    const donor = await this.repo.findById(donorId);
    if (!donor) throw HttpError.notFound('Unknown donor');
    const { eligibility } = await this.view(donor);
    return {
      donorId: donor.id,
      firstName: donor.firstName,
      phone: donor.phone,
      bloodType: donor.bloodType,
      eligible: eligibility.eligible,
      reasons: eligibility.reasons
    };
  }

  /** Internal: first name and email for notification-service. */
  async contact(donorId: string) {
    const c = await this.repo.contact(donorId);
    if (!c) throw HttpError.notFound('Unknown donor');
    return c;
  }

  /** Internal snapshot used by matching-service to fill its read model (keyset pagination). */
  async snapshots(afterId: string | null, limit: number) {
    const page = await this.repo.listPage(afterId, limit);
    return {
      items: await Promise.all(
        page.map(async (d) => ({ ...(await this.snapshot(d)), updatedAt: d.updatedAt }))
      ),
      next: page.length === limit ? page[page.length - 1].id : null
    };
  }

  /**
   * Publishes donor.updated so matching-service can refresh its read model.
   * A broker outage must not fail the user's request: the next update will resync.
   */
  private async announce(donor: Donor, ctx: Ctx): Promise<void> {
    try {
      await this.publisher.publish(
        createEvent('donor.updated', await this.snapshot(donor), {
          source: SERVICE_NAME,
          correlationId: ctx.correlationId
        })
      );
    } catch (err) {
      this.logger.error({ err, donorId: donor.id }, 'Failed to publish donor.updated');
    }
  }

  async getMe(keycloakId: string, email?: string): Promise<DonorView> {
    const donor = await this.requireByKeycloakId(keycloakId);
    if (email) await this.repo.setEmail(donor.id, email);
    return this.view(donor);
  }

  async createMe(keycloakId: string, input: DonorInput, ctx: Ctx = {}, email?: string): Promise<DonorView> {
    if (await this.repo.findByKeycloakId(keycloakId))
      throw HttpError.conflict('Donor profile already exists');
    const donor = await this.repo.create(keycloakId, input);
    if (email) await this.repo.setEmail(donor.id, email);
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
