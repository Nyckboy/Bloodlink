export type StockStatus = 'CRITICAL' | 'LOW' | 'HEALTHY';

/** CRITICAL at or below 60 % of the threshold, LOW at or below the threshold (I-03). */
export function computeStockStatus(units: number, minThreshold: number): StockStatus {
  if (units <= Math.floor(minThreshold * 0.6)) return 'CRITICAL';
  if (units <= minThreshold) return 'LOW';
  return 'HEALTHY';
}

/** True when a stock movement makes the level cross the threshold downwards (publish stock.low). */
export function crossedBelowThreshold(before: number, after: number, minThreshold: number): boolean {
  return before > minThreshold && after <= minThreshold;
}
