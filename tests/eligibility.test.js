const { evaluateEligibility, CAN_RECEIVE_FROM } = require('../src/utils/eligibility');
const { haversineKm, proximity } = require('../src/utils/geo');

function daysAgo(n) {
  return new Date(Date.now() - n * 86400000).toISOString().split('T')[0];
}

const adult = { date_naissance: '1995-01-01', poids: 70 };

describe('Moroccan eligibility rules (M-01)', () => {
  test('men wait 60 days between donations', () => {
    expect(evaluateEligibility({ ...adult, sexe: 'M', dernier_don: daysAgo(59) }).eligible).toBe(false);
    expect(evaluateEligibility({ ...adult, sexe: 'M', dernier_don: daysAgo(61) }).eligible).toBe(true);
  });

  test('women wait 90 days between donations', () => {
    const r = evaluateEligibility({ ...adult, sexe: 'F', dernier_don: daysAgo(70) });
    expect(r.eligible).toBe(false);
    expect(r.intervalDays).toBe(90);
    expect(evaluateEligibility({ ...adult, sexe: 'F', dernier_don: daysAgo(91) }).eligible).toBe(true);
  });

  test('unknown sex uses the most protective rule (90 days)', () => {
    expect(evaluateEligibility({ ...adult, sexe: null, dernier_don: daysAgo(70) }).intervalDays).toBe(90);
  });

  test('yearly cap: 5 for men, 3 for women', () => {
    expect(evaluateEligibility({ ...adult, sexe: 'M', dernier_don: daysAgo(100) }, { donationsLast12Months: 5 }).eligible).toBe(false);
    expect(evaluateEligibility({ ...adult, sexe: 'M', dernier_don: daysAgo(100) }, { donationsLast12Months: 4 }).eligible).toBe(true);
    expect(evaluateEligibility({ ...adult, sexe: 'F', dernier_don: daysAgo(100) }, { donationsLast12Months: 3 }).eligible).toBe(false);
  });

  test('age 18-65 and weight >= 50 kg', () => {
    expect(evaluateEligibility({ date_naissance: daysAgo(17 * 365), poids: 70, sexe: 'M' }).eligible).toBe(false);
    expect(evaluateEligibility({ date_naissance: '1990-01-01', poids: 45, sexe: 'M' }).eligible).toBe(false);
    expect(evaluateEligibility({ date_naissance: '1990-01-01', poids: 50, sexe: 'M' }).eligible).toBe(true);
  });

  test('gives the next eligible date when blocked', () => {
    const r = evaluateEligibility({ ...adult, sexe: 'M', dernier_don: daysAgo(30) });
    expect(r.daysRemaining).toBe(30);
    expect(r.nextEligibleDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('ABO/Rh compatibility', () => {
  test('O- is the universal donor, AB+ the universal receiver', () => {
    for (const type of Object.keys(CAN_RECEIVE_FROM)) {
      expect(CAN_RECEIVE_FROM[type]).toContain('O-');
    }
    expect(CAN_RECEIVE_FROM['AB+']).toHaveLength(8);
    expect(CAN_RECEIVE_FROM['O-']).toEqual(['O-']);
  });

  test('a negative patient never receives positive blood', () => {
    for (const type of ['O-', 'A-', 'B-', 'AB-']) {
      expect(CAN_RECEIVE_FROM[type].some(t => t.endsWith('+'))).toBe(false);
    }
  });
});

describe('Proximity', () => {
  test('Rabat to Casablanca is about 87 km', () => {
    const km = haversineKm(34.0209, -6.8416, 33.5731, -7.5898);
    expect(km).toBeGreaterThan(80);
    expect(km).toBeLessThan(95);
  });

  test('falls back to the same city when GPS is missing', () => {
    const r = proximity({ ville: 'Salé', rayon_alerte_km: 10 }, { ville: 'sale' });
    expect(r.nearby).toBe(true);
  });
});
