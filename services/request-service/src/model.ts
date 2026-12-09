import type { BloodType } from '@bloodlink/domain';

export type Urgency = 'CRITICAL' | 'HIGH' | 'NORMAL';
export type RequestStatus = 'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';
export type ResponseStatus = 'ACCEPTED' | 'DECLINED' | 'ARRIVED' | 'DONATED' | 'NOT_ELIGIBLE';
export type CloseReason = 'FULFILLED' | 'EXPIRED' | 'CANCELLED';

export interface UrgentRequest {
  id: string;
  centerId: string;
  centerName: string;
  centerAddress: string;
  centerLat: number;
  centerLng: number;
  requiredTypes: BloodType[];
  unitsNeeded: number;
  urgency: Urgency;
  deadline: string;
  status: RequestStatus;
  notes: string | null;
  createdBy: string;
  notifiedCount: number;
  closedAt: string | null;
  createdAt: string;
}

export type NewRequest = Omit<UrgentRequest, 'id' | 'status' | 'notifiedCount' | 'closedAt' | 'createdAt'>;

export interface Target {
  donorId: string;
  bloodType: BloodType;
  distanceKm: number;
}

export interface DonorResponse {
  id: string;
  requestId: string;
  donorId: string;
  bloodType: BloodType;
  distanceKm: number | null;
  status: ResponseStatus;
  donationId: string | null;
  respondedAt: string;
}

export interface ResponseCounts {
  accepted: number;
  declined: number;
  arrived: number;
  donated: number;
  notEligible: number;
}

export interface RequestSummary extends UrgentRequest {
  counts: ResponseCounts;
}

export interface DonorAlert {
  request: UrgentRequest;
  distanceKm: number;
  myResponse: ResponseStatus | null;
}

export interface Suggestion {
  id: string;
  centerId: string;
  bloodType: BloodType;
  units: number;
  minThreshold: number;
  createdAt: string;
}

export interface RequestRepository {
  createRequest(data: NewRequest): Promise<UrgentRequest>;
  addTargets(requestId: string, targets: Target[], wave: number): Promise<number>;
  findRequest(id: string): Promise<UrgentRequest | null>;
  listByCenter(centerId: string): Promise<RequestSummary[]>;
  counts(requestId: string): Promise<ResponseCounts>;
  findTarget(requestId: string, donorId: string): Promise<Target | null>;
  listAlertsForDonor(donorId: string): Promise<DonorAlert[]>;
  findResponse(id: string): Promise<DonorResponse | null>;
  findResponseOf(requestId: string, donorId: string): Promise<DonorResponse | null>;
  listResponses(requestId: string): Promise<DonorResponse[]>;
  upsertResponse(requestId: string, target: Target, status: ResponseStatus): Promise<DonorResponse>;
  updateResponse(id: string, status: ResponseStatus, donationId?: string): Promise<DonorResponse>;
  /** Closes the request only if it is still OPEN. Returns false if it was already closed. */
  closeRequest(id: string, status: Exclude<RequestStatus, 'OPEN'>): Promise<boolean>;
  findOverdue(now: Date): Promise<UrgentRequest[]>;
  /** Creates an OPEN suggestion unless one already exists for this centre and blood type. */
  upsertSuggestion(s: Omit<Suggestion, 'id' | 'createdAt'>): Promise<Suggestion>;
  listSuggestions(centerId: string): Promise<Suggestion[]>;
  /** Marks an OPEN suggestion of this centre USED or DISMISSED. Returns false if not found. */
  closeSuggestion(id: string, centerId: string, status: 'USED' | 'DISMISSED'): Promise<boolean>;
  ping(): Promise<boolean>;
}
