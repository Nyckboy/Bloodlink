export type Sex = 'M' | 'F';

/**
 * Eligibility rules (B-01). The minimum delay between two whole-blood donations
 * must be validated with the CRTS/CNTS, so it is configurable per sex.
 * Defaults are placeholders until the transfusion centre confirms them.
 */
export interface EligibilityRules {
  minAge: number;
  maxAge: number;
  minWeightKg: number;
  minDaysBetweenDonations: Record<Sex, number>;
}

export const DEFAULT_RULES: EligibilityRules = {
  minAge: 18,
  maxAge: 65,
  minWeightKg: 50,
  minDaysBetweenDonations: { M: 56, F: 84 }
};

export interface DonorHealthInfo {
  birthDate?: Date | string | null;
  weightKg?: number | null;
  sex?: Sex | null;
  lastDonationDate?: Date | string | null;
}

export type IneligibilityReason = 'AGE' | 'WEIGHT' | 'RECOVERY_PERIOD';

export interface EligibilityResult {
  eligible: boolean;
  age: number | null;
  daysRemaining: number;
  nextEligibleDate: string | null;
  reasons: IneligibilityReason[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDayUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function calculateAge(
  birthDate: Date | string | null | undefined,
  today: Date = new Date()
): number | null {
  const birth = toDate(birthDate);
  if (!birth) return null;
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const m = today.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) age--;
  return age;
}

/** Date from which the donor may give again, or null if they never donated. */
export function nextEligibleDate(
  info: Pick<DonorHealthInfo, 'sex' | 'lastDonationDate'>,
  rules: EligibilityRules = DEFAULT_RULES
): Date | null {
  const last = toDate(info.lastDonationDate);
  if (!last) return null;
  // Unknown sex: use the most conservative delay.
  const delay = info.sex
    ? rules.minDaysBetweenDonations[info.sex]
    : Math.max(...Object.values(rules.minDaysBetweenDonations));
  return new Date(startOfDayUtc(last).getTime() + delay * DAY_MS);
}

export function evaluateEligibility(
  info: DonorHealthInfo,
  today: Date = new Date(),
  rules: EligibilityRules = DEFAULT_RULES
): EligibilityResult {
  const reasons: IneligibilityReason[] = [];
  const age = calculateAge(info.birthDate, today);
  if (age === null || age < rules.minAge || age > rules.maxAge) reasons.push('AGE');
  if (info.weightKg == null || info.weightKg < rules.minWeightKg) reasons.push('WEIGHT');

  let daysRemaining = 0;
  const next = nextEligibleDate(info, rules);
  if (next) {
    const diff = Math.ceil((next.getTime() - startOfDayUtc(today).getTime()) / DAY_MS);
    if (diff > 0) {
      daysRemaining = diff;
      reasons.push('RECOVERY_PERIOD');
    }
  }

  return {
    eligible: reasons.length === 0,
    age,
    daysRemaining,
    nextEligibleDate: next ? next.toISOString().slice(0, 10) : null,
    reasons
  };
}
