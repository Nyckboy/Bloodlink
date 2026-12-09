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
}

export interface MatchQuery {
  requestId: string;
  requiredTypes: BloodType[];
  lat: number;
  lng: number;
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
