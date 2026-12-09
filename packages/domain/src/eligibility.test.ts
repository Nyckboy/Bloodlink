import { calculateAge, evaluateEligibility, nextEligibleDate } from './eligibility';

const today = new Date('2026-12-09T10:00:00Z');
const adult = { birthDate: '1996-04-12', weightKg: 72, sex: 'M' as const };

describe('calculateAge', () => {
  it('handles birthdays not yet reached this year', () => {
    expect(calculateAge('2000-12-10', today)).toBe(25);
    expect(calculateAge('2000-12-09', today)).toBe(26);
  });
  it('returns null for missing or invalid dates', () => {
    expect(calculateAge(null, today)).toBeNull();
    expect(calculateAge('not-a-date', today)).toBeNull();
  });
});

describe('evaluateEligibility', () => {
  it('accepts a healthy adult who never donated', () => {
    const r = evaluateEligibility(adult, today);
    expect(r).toMatchObject({
      eligible: true,
      age: 30,
      daysRemaining: 0,
      nextEligibleDate: null,
      reasons: []
    });
  });

  it('rejects minors and donors over 65', () => {
    expect(evaluateEligibility({ ...adult, birthDate: '2010-01-01' }, today).reasons).toContain('AGE');
    expect(evaluateEligibility({ ...adult, birthDate: '1950-01-01' }, today).reasons).toContain('AGE');
  });

  it('rejects unknown age or weight (minimum data required)', () => {
    const r = evaluateEligibility({ sex: 'F' }, today);
    expect(r.reasons).toEqual(['AGE', 'WEIGHT']);
  });

  it('rejects weight under 50 kg', () => {
    expect(evaluateEligibility({ ...adult, weightKg: 49.5 }, today).reasons).toEqual(['WEIGHT']);
  });

  it('applies the recovery period and counts days remaining', () => {
    const r = evaluateEligibility({ ...adult, lastDonationDate: '2026-11-09' }, today);
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual(['RECOVERY_PERIOD']);
    expect(r.nextEligibleDate).toBe('2027-01-04');
    expect(r.daysRemaining).toBe(26);
  });

  it('is eligible again on the exact next eligible date', () => {
    const r = evaluateEligibility({ ...adult, lastDonationDate: '2026-10-14' }, today);
    expect(r.nextEligibleDate).toBe('2026-12-09');
    expect(r.eligible).toBe(true);
  });

  it('uses a longer delay for women by default', () => {
    expect(nextEligibleDate({ sex: 'F', lastDonationDate: '2026-01-01' })?.toISOString().slice(0, 10)).toBe(
      '2026-03-26'
    );
  });

  it('uses the most conservative delay when sex is unknown', () => {
    expect(nextEligibleDate({ lastDonationDate: '2026-01-01' })?.toISOString().slice(0, 10)).toBe(
      '2026-03-26'
    );
  });

  it('accepts custom rules', () => {
    const rules = { minAge: 18, maxAge: 60, minWeightKg: 55, minDaysBetweenDonations: { M: 90, F: 120 } };
    const r = evaluateEligibility({ ...adult, weightKg: 52 }, today, rules);
    expect(r.reasons).toEqual(['WEIGHT']);
  });
});
