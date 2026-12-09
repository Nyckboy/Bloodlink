import { BLOOD_TYPES, CAN_RECEIVE_FROM, compatibleDonorTypes, isBloodType, isCompatible } from './bloodTypes';

describe('blood compatibility', () => {
  it('O- is the universal donor', () => {
    for (const t of BLOOD_TYPES) expect(isCompatible('O-', t)).toBe(true);
  });

  it('AB+ is the universal recipient', () => {
    expect([...CAN_RECEIVE_FROM['AB+']].sort()).toEqual([...BLOOD_TYPES].sort());
  });

  it('O- can only receive O-', () => {
    expect(CAN_RECEIVE_FROM['O-']).toEqual(['O-']);
  });

  it('Rh+ donors never give to Rh- recipients', () => {
    expect(isCompatible('A+', 'A-')).toBe(false);
    expect(isCompatible('O+', 'O-')).toBe(false);
  });

  it('matches the reference receive table', () => {
    expect(CAN_RECEIVE_FROM['A+']).toEqual(['O-', 'O+', 'A-', 'A+']);
    expect(CAN_RECEIVE_FROM['B-']).toEqual(['O-', 'B-']);
    expect(CAN_RECEIVE_FROM['AB-']).toEqual(['O-', 'A-', 'B-', 'AB-']);
  });

  it('merges donor types for multi-type requests', () => {
    expect(compatibleDonorTypes(['A-', 'B-'])).toEqual(['O-', 'A-', 'B-']);
    expect(compatibleDonorTypes([])).toEqual([]);
  });

  it('validates blood type strings', () => {
    expect(isBloodType('AB+')).toBe(true);
    expect(isBloodType('C+')).toBe(false);
    expect(isBloodType(42)).toBe(false);
  });
});
