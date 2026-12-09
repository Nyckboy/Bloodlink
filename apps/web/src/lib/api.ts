import { accessToken } from './auth';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
  }
}

/** Calls the API gateway. Errors follow the backend format { error: { code, message } }. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await accessToken();
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.message ?? `HTTP ${res.status}`, data?.error?.code);
  }
  return data as T;
}

// ---------- Types shared by pages ----------

export const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];
export type StockStatus = 'CRITICAL' | 'LOW' | 'HEALTHY';
export type Urgency = 'CRITICAL' | 'HIGH' | 'NORMAL';

export interface Eligibility {
  eligible: boolean;
  age: number | null;
  daysRemaining: number;
  nextEligibleDate: string | null;
  reasons: ('AGE' | 'WEIGHT' | 'RECOVERY_PERIOD')[];
}

export interface Donor {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  bloodType: BloodType | null;
  birthDate: string | null;
  sex: 'M' | 'F' | null;
  weightKg: number | null;
  city: string | null;
  address: string | null;
  location: { lat: number; lng: number } | null;
  alertRadiusKm: number;
  available: boolean;
  lastDonationDate: string | null;
  eligibility: Eligibility;
}

export interface Donation {
  id: string;
  centerId: string;
  requestId: string | null;
  date: string;
  volumeMl: number;
  bloodType: BloodType;
}

export interface Center {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  phone: string | null;
  openingHours: string | null;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  rejectionReason: string | null;
  createdAt: string;
}

export interface Stock {
  bloodType: BloodType;
  units: number;
  minThreshold: number;
  status: StockStatus;
}

export interface UrgentRequest {
  id: string;
  centerName: string;
  centerAddress: string;
  centerLat: number;
  centerLng: number;
  requiredTypes: BloodType[];
  unitsNeeded: number;
  urgency: Urgency;
  deadline: string;
  status: 'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';
  notes: string | null;
  notifiedCount: number;
  createdAt: string;
}

export interface Counts {
  accepted: number;
  declined: number;
  arrived: number;
  donated: number;
  notEligible: number;
}

export type ResponseStatus = 'ACCEPTED' | 'DECLINED' | 'ARRIVED' | 'DONATED' | 'NOT_ELIGIBLE';

export interface DonorResponse {
  id: string;
  donorId: string;
  bloodType: BloodType;
  distanceKm: number | null;
  status: ResponseStatus;
  respondedAt: string;
}

export interface DonorAlert {
  request: UrgentRequest;
  distanceKm: number;
  myResponse: ResponseStatus | null;
}

export interface Suggestion {
  id: string;
  bloodType: BloodType;
  units: number;
  minThreshold: number;
  prefill: { requiredTypes: BloodType[]; unitsNeeded: number; urgency: Urgency };
}
