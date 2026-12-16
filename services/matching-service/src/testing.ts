import { distanceKm, type BloodType, type GeoPoint } from '@bloodlink/domain';
import type { Candidate, DonorSnapshot, ProjectionRepository } from './model';

export class InMemoryProjectionRepository implements ProjectionRepository {
  rows = new Map<string, { snapshot: DonorSnapshot; sourceAt: Date }>();

  async upsert(snapshot: DonorSnapshot, sourceAt: Date) {
    const current = this.rows.get(snapshot.donorId);
    if (current && current.sourceAt > sourceAt) return false;
    this.rows.set(snapshot.donorId, { snapshot, sourceAt });
    return true;
  }

  async candidates(types: BloodType[], point: GeoPoint, exclude: string[]) {
    const out: Candidate[] = [];
    for (const { snapshot: d } of this.rows.values()) {
      if (!d.available || !d.bloodType || !d.location || !types.includes(d.bloodType)) continue;
      if (exclude.includes(d.donorId)) continue;
      const km = distanceKm(d.location, point);
      if (km <= d.alertRadiusKm) out.push({ ...d, bloodType: d.bloodType, distanceKm: km });
    }
    return out.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async count() {
    return this.rows.size;
  }

  async availableByType() {
    const out: Partial<Record<BloodType, number>> = {};
    for (const { snapshot: d } of this.rows.values()) {
      if (d.available && d.bloodType) out[d.bloodType] = (out[d.bloodType] ?? 0) + 1;
    }
    return out;
  }

  async ping() {
    return true;
  }
}
