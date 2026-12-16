import type { BloodType, StockStatus } from '@bloodlink/domain';

export type CenterStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';
export type MovementReason = 'IN' | 'OUT' | 'DONATION';

export interface Center {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  phone: string | null;
  openingHours: string | null;
  status: CenterStatus;
  rejectionReason: string | null;
  createdBy: string;
  createdAt: string;
}

export type CenterInput = Pick<
  Center,
  'name' | 'city' | 'address' | 'lat' | 'lng' | 'phone' | 'openingHours'
>;

export interface Stock {
  centerId: string;
  bloodType: BloodType;
  units: number;
  minThreshold: number;
  updatedAt: string;
}

export interface StockView extends Stock {
  status: StockStatus;
}

export interface MovementResult {
  before: number;
  after: number;
  minThreshold: number;
}

export interface InventoryRepository {
  /** Creates the centre, links the agent to it and creates one empty stock row per blood type. */
  createCenter(agentId: string, input: CenterInput, defaultThreshold: number): Promise<Center>;
  findCenter(id: string): Promise<Center | null>;
  findCenterByMember(keycloakId: string): Promise<Center | null>;
  /** Keycloak ids of the agents of a centre. */
  listMembers(centerId: string): Promise<string[]>;
  listCenters(status?: CenterStatus): Promise<Center[]>;
  setCenterStatus(id: string, status: CenterStatus, reason: string | null): Promise<Center>;
  listStocks(centerId?: string): Promise<Stock[]>;
  /** Atomically applies `delta`. Returns null if the stock would go below zero. */
  applyMovement(
    centerId: string,
    bloodType: BloodType,
    delta: number,
    reason: MovementReason,
    actorId: string | null
  ): Promise<MovementResult | null>;
  setThreshold(
    centerId: string,
    bloodType: BloodType,
    minThreshold: number
  ): Promise<{ units: number; previousThreshold: number }>;
  /** Stock movements of a centre since a date (for the forecast). */
  movementsSince(
    centerId: string,
    since: Date
  ): Promise<{ bloodType: BloodType; delta: number; at: string }[]>;
  /** Records that a shortage was announced. Returns false if it already was this week. */
  recordForecastAlert(centerId: string, bloodType: BloodType, week: number): Promise<boolean>;
  /** Dev only: inserts back-dated movements so the forecast has a history to work on. */
  insertHistory(
    centerId: string,
    rows: { bloodType: BloodType; delta: number; reason: MovementReason; at: Date }[]
  ): Promise<void>;
  ping(): Promise<boolean>;
}
