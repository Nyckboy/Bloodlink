export const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

export const RARE_BLOOD_TYPES: readonly BloodType[] = ['O-', 'A-', 'B-', 'AB-'];

/** Donor blood type -> recipient types it can be given to (red cells, ABO/Rh). */
export const CAN_DONATE_TO: Record<BloodType, readonly BloodType[]> = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+']
};

/** Recipient blood type -> donor types it can receive from. Derived from CAN_DONATE_TO. */
export const CAN_RECEIVE_FROM: Record<BloodType, readonly BloodType[]> = Object.fromEntries(
  BLOOD_TYPES.map((recipient) => [
    recipient,
    BLOOD_TYPES.filter((donor) => CAN_DONATE_TO[donor].includes(recipient))
  ])
) as unknown as Record<BloodType, readonly BloodType[]>;

export function isBloodType(value: unknown): value is BloodType {
  return typeof value === 'string' && (BLOOD_TYPES as readonly string[]).includes(value);
}

export function isCompatible(donor: BloodType, recipient: BloodType): boolean {
  return CAN_DONATE_TO[donor].includes(recipient);
}

/**
 * Donor types that can answer a request needing any of `requiredTypes`
 * (an urgent request may list several types, see R-01).
 */
export function compatibleDonorTypes(requiredTypes: readonly BloodType[]): BloodType[] {
  const set = new Set<BloodType>();
  for (const t of requiredTypes) CAN_RECEIVE_FROM[t].forEach((d) => set.add(d));
  return BLOOD_TYPES.filter((t) => set.has(t));
}
