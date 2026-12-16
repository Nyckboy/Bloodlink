export type Sex = 'M' | 'F';

/**
 * Moroccan whole-blood donation rules (B-01, M-01).
 * Values come from the decree reported by the press (Le360, SNRT, Hespress, Dec. 2026):
 * 60 days / 5 donations a year for men, 90 days / 3 a year for women.
 * They must still be validated with the CNTS / regional CRTS, so every value can be
 * overridden by environment variables (see rulesFromEnv).
 * BloodLink only pre-screens: the physician at the centre takes the final decision.
 */
export interface EligibilityRules {
  minAge: number;
  maxAge: number;
  minWeightKg: number;
  minDaysBetweenDonations: Record<Sex, number>;
  /** Maximum whole-blood donations over a rolling 12 months. */
  maxDonationsPerYear: Record<Sex, number>;
}

export const DEFAULT_RULES: EligibilityRules = {
  minAge: 18,
  maxAge: 65,
  minWeightKg: 50,
  minDaysBetweenDonations: { M: 60, F: 90 },
  maxDonationsPerYear: { M: 5, F: 3 }
};

/** Standard whole-blood bag volume, in ml. */
export const BAG_VOLUME_ML = 450;

/** Communication figure used by transfusion services: one donation can help up to 3 patients. */
export const LIVES_PER_DONATION = 3;

/**
 * Rules with environment overrides: BL_MIN_AGE, BL_MAX_AGE, BL_MIN_WEIGHT_KG,
 * BL_INTERVAL_DAYS_M / _F, BL_MAX_PER_YEAR_M / _F. Invalid values are ignored.
 */
export function rulesFromEnv(
  env: Record<string, string | undefined>,
  base: EligibilityRules = DEFAULT_RULES
): EligibilityRules {
  const num = (name: string, fallback: number): number => {
    const v = Number(env[name]);
    return env[name] !== undefined && env[name] !== '' && Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    minAge: num('BL_MIN_AGE', base.minAge),
    maxAge: num('BL_MAX_AGE', base.maxAge),
    minWeightKg: num('BL_MIN_WEIGHT_KG', base.minWeightKg),
    minDaysBetweenDonations: {
      M: num('BL_INTERVAL_DAYS_M', base.minDaysBetweenDonations.M),
      F: num('BL_INTERVAL_DAYS_F', base.minDaysBetweenDonations.F)
    },
    maxDonationsPerYear: {
      M: num('BL_MAX_PER_YEAR_M', base.maxDonationsPerYear.M),
      F: num('BL_MAX_PER_YEAR_F', base.maxDonationsPerYear.F)
    }
  };
}

export interface DonorHealthInfo {
  birthDate?: Date | string | null;
  weightKg?: number | null;
  sex?: Sex | null;
  lastDonationDate?: Date | string | null;
  /** Confirmed donations over the last 365 days (for the yearly limit). */
  donationsLast12Months?: number | null;
}

export type IneligibilityReason = 'AGE' | 'WEIGHT' | 'RECOVERY_PERIOD' | 'YEARLY_LIMIT';

export interface EligibilityResult {
  eligible: boolean;
  age: number | null;
  daysRemaining: number;
  nextEligibleDate: string | null;
  reasons: IneligibilityReason[];
  /** Rule values applied to this donor (unknown sex uses the most protective ones). */
  intervalDays: number;
  maxDonationsPerYear: number;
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

/** Unknown sex: the most protective rule (longest delay). */
function intervalFor(sex: Sex | null | undefined, rules: EligibilityRules): number {
  return sex ? rules.minDaysBetweenDonations[sex] : Math.max(...Object.values(rules.minDaysBetweenDonations));
}

/** Unknown sex: the most protective rule (lowest yearly limit). */
function yearlyLimitFor(sex: Sex | null | undefined, rules: EligibilityRules): number {
  return sex ? rules.maxDonationsPerYear[sex] : Math.min(...Object.values(rules.maxDonationsPerYear));
}

/** Date from which the donor may give again, or null if they never donated. */
export function nextEligibleDate(
  info: Pick<DonorHealthInfo, 'sex' | 'lastDonationDate'>,
  rules: EligibilityRules = DEFAULT_RULES
): Date | null {
  const last = toDate(info.lastDonationDate);
  if (!last) return null;
  const delay = intervalFor(info.sex, rules);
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

  const maxDonationsPerYear = yearlyLimitFor(info.sex, rules);
  if (info.donationsLast12Months != null && info.donationsLast12Months >= maxDonationsPerYear) {
    reasons.push('YEARLY_LIMIT');
  }

  return {
    eligible: reasons.length === 0,
    age,
    daysRemaining,
    nextEligibleDate: next ? next.toISOString().slice(0, 10) : null,
    reasons,
    intervalDays: intervalFor(info.sex, rules),
    maxDonationsPerYear
  };
}
