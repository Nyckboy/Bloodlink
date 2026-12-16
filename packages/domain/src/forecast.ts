/**
 * Shortage forecast ("O- runs out in 4 days"), deliberately simple and explainable:
 *   net use per day = (2 x average of the last 7 days + average of the last 28 days) / 3
 *   days left       = units in stock / net use per day   (none when collections cover use)
 * The 7-day part reacts fast to a sudden rise; the 28-day part avoids over-reacting to one bad day.
 */
export const FORECAST_LOOKBACK_DAYS = 28;
export const FORECAST_RECENT_DAYS = 7;
/** Below this, eligible donors of the same type are invited before the crisis. */
export const SHORTAGE_DAYS = 7;
export const WATCH_DAYS = 14;

export type ForecastStatus = 'SHORTAGE_SOON' | 'WATCH' | 'OK' | 'STABLE';

export interface MovementPoint {
  delta: number;
  at: Date | string;
}

export interface Forecast {
  /** Net bags used per day (0 when collections cover use). */
  dailyNeed: number;
  daysLeft: number | null;
  emptyOn: string | null;
  status: ForecastStatus;
}

const DAY_MS = 86_400_000;

export function classifyForecast(daysLeft: number | null): ForecastStatus {
  if (daysLeft === null) return 'STABLE';
  if (daysLeft < SHORTAGE_DAYS) return 'SHORTAGE_SOON';
  if (daysLeft < WATCH_DAYS) return 'WATCH';
  return 'OK';
}

export function forecastStock(units: number, movements: MovementPoint[], now: Date = new Date()): Forecast {
  const t = now.getTime();
  let netLong = 0;
  let netRecent = 0;
  for (const m of movements) {
    const age = t - new Date(m.at).getTime();
    if (age < 0 || age > FORECAST_LOOKBACK_DAYS * DAY_MS) continue;
    netLong += m.delta;
    if (age <= FORECAST_RECENT_DAYS * DAY_MS) netRecent += m.delta;
  }
  // Positive = consumption
  const longRate = -netLong / FORECAST_LOOKBACK_DAYS;
  const recentRate = -netRecent / FORECAST_RECENT_DAYS;
  const dailyNeed = Math.max(0, Math.round(((2 * recentRate + longRate) / 3) * 100) / 100);
  const daysLeft = dailyNeed > 0.05 ? Math.max(0, Math.floor(units / dailyNeed)) : null;
  return {
    dailyNeed,
    daysLeft,
    emptyOn: daysLeft === null ? null : new Date(t + daysLeft * DAY_MS).toISOString().slice(0, 10),
    status: classifyForecast(daysLeft)
  };
}

/** Week number used so a shortage is announced at most once a week per centre and type. */
export function forecastWeek(now: Date = new Date()): number {
  return Math.floor(now.getTime() / (7 * DAY_MS));
}
