import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import axiosRetry, { exponentialDelay, isNetworkOrIdempotentRequestError } from 'axios-retry';
import CircuitBreaker from 'opossum';
import { HEADERS } from './headers';

export interface ResilientClientOptions {
  baseURL: string;
  /** Per-attempt timeout (CDC: 2 to 3 s). */
  timeoutMs?: number;
  retries?: number;
  /** Breaker opens when this % of calls fail in the rolling window. */
  errorThresholdPercentage?: number;
  /** How long the breaker stays open before trying again. */
  resetTimeoutMs?: number;
}

export interface CallContext {
  correlationId?: string;
}

/**
 * Service-to-service REST client: timeout + retries with exponential backoff (axios-retry)
 * wrapped in a circuit breaker (opossum). Use `call(fn, fallback)` to provide a degraded response.
 */
export class ResilientClient {
  readonly http: AxiosInstance;
  readonly breaker: CircuitBreaker<[() => Promise<unknown>], unknown>;

  constructor(
    readonly name: string,
    opts: ResilientClientOptions
  ) {
    this.http = axios.create({ baseURL: opts.baseURL, timeout: opts.timeoutMs ?? 2500 });
    axiosRetry(this.http, {
      retries: opts.retries ?? 2,
      retryDelay: exponentialDelay,
      retryCondition: (err) => isNetworkOrIdempotentRequestError(err) || err.code === 'ECONNABORTED'
    });
    this.breaker = new CircuitBreaker((fn: () => Promise<unknown>) => fn(), {
      name,
      // Total budget covers the retries; the per-attempt timeout is set on axios.
      timeout: false,
      errorThresholdPercentage: opts.errorThresholdPercentage ?? 50,
      resetTimeout: opts.resetTimeoutMs ?? 10_000,
      volumeThreshold: 5
    });
  }

  private withContext(config: AxiosRequestConfig = {}, ctx?: CallContext): AxiosRequestConfig {
    if (!ctx?.correlationId) return config;
    return { ...config, headers: { ...config.headers, [HEADERS.correlationId]: ctx.correlationId } };
  }

  async get<T>(url: string, ctx?: CallContext, config?: AxiosRequestConfig): Promise<T> {
    return (await this.breaker.fire(
      async () => (await this.http.get<T>(url, this.withContext(config, ctx))).data
    )) as T;
  }

  async post<T>(url: string, body: unknown, ctx?: CallContext, config?: AxiosRequestConfig): Promise<T> {
    return (await this.breaker.fire(
      async () => (await this.http.post<T>(url, body, this.withContext(config, ctx))).data
    )) as T;
  }

  /** Runs a call through the breaker and returns `fallback` if it fails or the breaker is open. */
  async withFallback<T>(call: () => Promise<T>, fallback: T | (() => T)): Promise<T> {
    try {
      return await call();
    } catch {
      return typeof fallback === 'function' ? (fallback as () => T)() : fallback;
    }
  }
}
