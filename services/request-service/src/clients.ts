import axios from 'axios';
import type { BloodType } from '@bloodlink/domain';
import { HttpError, ResilientClient } from '@bloodlink/common';
import type { Target } from './model';

export interface AgentCenter {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export interface CenterDirectory {
  /** The centre an agent belongs to, or null if they have none. */
  centerOf(agentId: string, correlationId?: string): Promise<AgentCenter | null>;
  /** A verified centre by id (community requests), or null if unknown or not verified. */
  verifiedCenter(centerId: string, correlationId?: string): Promise<AgentCenter | null>;
}

/** What request-service may know about a donor answering a community request. */
export interface DonorCard {
  donorId: string;
  firstName: string;
  phone: string | null;
  bloodType: BloodType | null;
  eligible: boolean;
  reasons: string[];
}

export interface DonorDirectory {
  /** The donor profile of a user, or null if they have none. */
  card(donorId: string, correlationId?: string): Promise<DonorCard | null>;
}

export interface MatchQuery {
  requestId: string;
  requiredTypes: BloodType[];
  lat: number;
  lng: number;
  /** Donors not to alert, e.g. the author of a community request. */
  excludeDonorIds?: string[];
}

export interface MatchingClient {
  findDonors(q: MatchQuery, correlationId?: string): Promise<{ available: boolean; donors: Target[] }>;
}

/** Asks inventory-service which centre an agent belongs to (short cache: it rarely changes). */
export class HttpCenterDirectory implements CenterDirectory {
  private cache = new Map<string, { value: AgentCenter | null; expires: number }>();

  constructor(
    private readonly client: ResilientClient,
    private readonly ttlMs = 30_000
  ) {}

  async centerOf(agentId: string, correlationId?: string): Promise<AgentCenter | null> {
    const hit = this.cache.get(agentId);
    if (hit && hit.expires > Date.now()) return hit.value;
    let value: AgentCenter | null;
    try {
      value = await this.client.get<AgentCenter>(`/internal/members/${encodeURIComponent(agentId)}/center`, {
        correlationId
      });
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 404) {
        value = null;
      } else {
        throw new HttpError(503, 'Inventory service unavailable, please retry', 'DEPENDENCY_UNAVAILABLE');
      }
    }
    // Only cache verified centres: a pending centre may be verified any minute.
    if (value?.status === 'VERIFIED') this.cache.set(agentId, { value, expires: Date.now() + this.ttlMs });
    return value;
  }

  async verifiedCenter(centerId: string, correlationId?: string): Promise<AgentCenter | null> {
    const c = await getOrNull<Omit<AgentCenter, 'status'>>(
      this.client,
      `/internal/centers/${encodeURIComponent(centerId)}`,
      'Inventory service',
      correlationId
    );
    return c ? { ...c, status: 'VERIFIED' } : null;
  }
}

/** GET helper: 404 -> null, any other failure -> 503 (the caller retries). */
async function getOrNull<T>(client: ResilientClient, url: string, what: string, correlationId?: string) {
  try {
    return await client.get<T>(url, { correlationId });
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 404) return null;
    throw new HttpError(503, `${what} unavailable, please retry`, 'DEPENDENCY_UNAVAILABLE');
  }
}

export class HttpDonorDirectory implements DonorDirectory {
  constructor(private readonly client: ResilientClient) {}

  card(donorId: string, correlationId?: string) {
    return getOrNull<DonorCard>(
      this.client,
      `/internal/donors/${encodeURIComponent(donorId)}/card`,
      'Donor service',
      correlationId
    );
  }
}

/**
 * Calls matching-service (Sprint 3). Until it exists, or when it is down, the request is still
 * created (CDC: a request stays publishable) and `available: false` tells the agent nobody was alerted yet.
 */
export class HttpMatchingClient implements MatchingClient {
  constructor(private readonly client: ResilientClient | null) {}

  async findDonors(q: MatchQuery, correlationId?: string) {
    const client = this.client;
    if (!client) return { available: false, donors: [] };
    return client.withFallback(
      async () => ({
        available: true,
        donors: (await client.post<{ donors: Target[] }>('/internal/match', q, { correlationId })).donors
      }),
      { available: false, donors: [] }
    );
  }
}
