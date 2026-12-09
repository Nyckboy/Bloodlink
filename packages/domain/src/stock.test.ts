import { computeStockStatus, crossedBelowThreshold } from './stock';
import { distanceKm, isValidPoint } from './geo';

describe('stock status', () => {
  it('classifies levels against the threshold', () => {
    expect(computeStockStatus(9, 15)).toBe('CRITICAL');
    expect(computeStockStatus(12, 15)).toBe('LOW');
    expect(computeStockStatus(15, 15)).toBe('LOW');
    expect(computeStockStatus(16, 15)).toBe('HEALTHY');
  });

  it('detects only downward threshold crossings', () => {
    expect(crossedBelowThreshold(16, 15, 15)).toBe(true);
    expect(crossedBelowThreshold(15, 14, 15)).toBe(false);
    expect(crossedBelowThreshold(10, 20, 15)).toBe(false);
  });
});

describe('geo', () => {
  it('computes Rabat to Casablanca distance (~87 km)', () => {
    const d = distanceKm({ lat: 33.9716, lng: -6.8498 }, { lat: 33.5731, lng: -7.5898 });
    expect(d).toBeGreaterThan(80);
    expect(d).toBeLessThan(95);
  });

  it('validates coordinates', () => {
    expect(isValidPoint({ lat: 33.97, lng: -6.85 })).toBe(true);
    expect(isValidPoint({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidPoint({ lat: NaN, lng: 0 })).toBe(false);
  });
});
