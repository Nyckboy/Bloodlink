import type { BloodType } from '@bloodlink/domain';
import type { ResponseStatus, Urgency } from './model';

/**
 * Community requests: anyone signed in (donor, centre agent, admin) asks blood for a patient.
 * The blood is always collected at a VERIFIED centre (never at the bedside), the author only says
 * "the donor arrived", and the centre confirms the donation after the medical check.
 */
export type Relation = 'SELF' | 'FAMILY' | 'FRIEND' | 'OTHER';
export type CommunityStatus = 'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED' | 'SUSPENDED' | 'REMOVED';
export type ReportReason = 'FAKE' | 'MONEY' | 'DUPLICATE' | 'OTHER';

export const MAX_OPEN_PER_USER = 3;
export const REPORTS_BEFORE_SUSPENSION = 3;
export const MAX_DEADLINE_DAYS = 7;

export interface CommunityRequest {
  id: string;
  requesterId: string;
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
  centerLat: number;
  centerLng: number;
  verifiedAt: string | null;
  verifiedBy: string | null;
  reportCount: number;
  notifiedCount: number;
  closedAt: string | null;
  createdAt: string;
}

export type NewCommunityRequest = Omit<
  CommunityRequest,
  'id' | 'status' | 'verifiedAt' | 'verifiedBy' | 'reportCount' | 'notifiedCount' | 'closedAt' | 'createdAt'
>;

export interface CommunityResponse {
  id: string;
  requestId: string;
  donorId: string;
  status: ResponseStatus;
  /** Shared with the family and the centre only because the donor accepted. */
  donorFirstName: string;
  donorPhone: string | null;
  donorBloodType: BloodType;
  /** Known only when the donor was alerted by matching. */
  distanceKm: number | null;
  donationId: string | null;
  respondedAt: string;
}

export interface CommunityReport {
  requestId: string;
  reporterId: string;
  reason: ReportReason;
  createdAt: string;
}

export interface CommunityCounts {
  accepted: number;
  arrived: number;
  donated: number;
}

export interface CommunityRepository {
  create(data: NewCommunityRequest): Promise<CommunityRequest>;
  addTargets(requestId: string, targets: { donorId: string; distanceKm: number }[]): Promise<number>;
  find(id: string): Promise<CommunityRequest | null>;
  countOpenBy(requesterId: string): Promise<number>;
  /** Open requests, most urgent first. */
  listOpen(): Promise<CommunityRequest[]>;
  listByRequester(requesterId: string): Promise<CommunityRequest[]>;
  /** Requests collected at this centre: open ones and those closed in the last 7 days. */
  listByCenter(centerId: string, since: Date): Promise<CommunityRequest[]>;
  listSuspended(): Promise<CommunityRequest[]>;
  /** distance (km) for each request this donor was alerted for. */
  targetsOf(donorId: string): Promise<Map<string, number>>;
  responses(requestId: string): Promise<CommunityResponse[]>;
  responsesOf(donorId: string): Promise<Map<string, CommunityResponse>>;
  findResponse(id: string): Promise<CommunityResponse | null>;
  upsertResponse(r: Omit<CommunityResponse, 'id' | 'respondedAt' | 'donationId'>): Promise<CommunityResponse>;
  updateResponse(id: string, status: ResponseStatus, donationId?: string): Promise<CommunityResponse>;
  counts(requestId: string): Promise<CommunityCounts>;
  /** Moves the request to `to` only if its status is one of `from`. Returns false otherwise. */
  transition(id: string, from: CommunityStatus[], to: CommunityStatus): Promise<boolean>;
  verify(id: string, by: string): Promise<boolean>;
  /** Records a report once per user. Returns the new report count, or null if already reported. */
  report(r: Omit<CommunityReport, 'createdAt'>): Promise<number | null>;
  reportsOf(requestId: string): Promise<CommunityReport[]>;
  findOverdue(now: Date): Promise<CommunityRequest[]>;
}
