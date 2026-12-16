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
  reasons: ('AGE' | 'WEIGHT' | 'RECOVERY_PERIOD' | 'YEARLY_LIMIT')[];
  intervalDays: number;
  maxDonationsPerYear: number;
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

// ---------- Notifications ----------

export type NotificationType =
  | 'REQUEST_ALERT'
  | 'REQUEST_CLOSED'
  | 'DONOR_RESPONSE'
  | 'DONATION_CONFIRMED'
  | 'STOCK_LOW'
  | 'ELIGIBLE_AGAIN'
  | 'SHORTAGE_FORECAST'
  | 'STOCK_FORECAST'
  | 'COMMUNITY_ALERT'
  | 'COMMUNITY_RESPONSE'
  | 'COMMUNITY_DONATED'
  | 'COMMUNITY_VERIFIED';

export interface AppNotification {
  id: string;
  type: NotificationType;
  params: Record<string, string | number | boolean | null | string[]>;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

// ---------- Centres directory ----------

export type PublicCenter = Pick<
  Center,
  'id' | 'name' | 'city' | 'address' | 'lat' | 'lng' | 'phone' | 'openingHours'
>;

// ---------- Forecast ----------

export type ForecastStatus = 'SHORTAGE_SOON' | 'WATCH' | 'OK' | 'STABLE';

export interface ForecastRow {
  bloodType: BloodType;
  units: number;
  dailyNeed: number;
  daysLeft: number | null;
  emptyOn: string | null;
  status: ForecastStatus;
}

// ---------- Community requests ----------

export type Relation = 'SELF' | 'FAMILY' | 'FRIEND' | 'OTHER';
export type CommunityStatus = 'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED' | 'SUSPENDED' | 'REMOVED';
export type ReportReason = 'FAKE' | 'MONEY' | 'DUPLICATE' | 'OTHER';

export interface CommunityCounts {
  accepted: number;
  arrived: number;
  donated: number;
}

export interface FeedItem {
  id: string;
  patientName: string;
  relation: Relation;
  bloodType: BloodType;
  unitsNeeded: number;
  urgency: Urgency;
  hospitalName: string;
  center: { id: string; name: string; address: string; city: string; lat: number; lng: number };
  deadline: string;
  notes: string | null;
  requesterName: string;
  verified: boolean;
  createdAt: string;
  counts: CommunityCounts;
  compatible: boolean | null;
  alerted: boolean;
  distanceKm: number | null;
  myResponse: ResponseStatus | null;
  contactPhone: string | null;
}

export interface CommunityAnswer {
  id: string;
  status: ResponseStatus;
  donorFirstName: string;
  donorBloodType: BloodType;
  donorPhone: string | null;
  respondedAt: string;
}

export interface CommunityRequest {
  id: string;
  requesterName: string;
  patientName: string;
  relation: Relation;
  bloodType: BloodType;
  unitsNeeded: number;
  urgency: Urgency;
  hospitalName: string;
  contactPhone: string;
  deadline: string;
  notes: string | null;
  status: CommunityStatus;
  centerId: string;
  centerName: string;
  centerAddress: string;
  centerCity: string;
  verifiedAt: string | null;
  verifiedBy: string | null;
  reportCount: number;
  notifiedCount: number;
  createdAt: string;
}

export interface CommunityWithAnswers extends CommunityRequest {
  counts: CommunityCounts;
  responses: CommunityAnswer[];
}

export interface ModerationItem extends CommunityRequest {
  reports: { reporterId: string; reason: ReportReason; createdAt: string }[];
}
