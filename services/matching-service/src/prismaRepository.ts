import { Prisma, PrismaClient } from '../generated/prisma';
import type { BloodType, GeoPoint, Sex } from '@bloodlink/domain';
import type { IdempotencyStore } from '@bloodlink/events';
import type { Candidate, DonorSnapshot, ProjectionRepository } from './model';

const day = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

interface CandidateRow {
  donor_id: string;
  blood_type: string;
  lat: number;
  lng: number;
  alert_radius_km: number;
  available: boolean;
  birth_date: Date | null;
  sex: string | null;
  weight_kg: number | null;
  last_donation_date: Date | null;
  recent_donation_dates: Date[];
  distance_m: number;
}

export class PrismaProjectionRepository implements ProjectionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsert(s: DonorSnapshot, sourceAt: Date): Promise<boolean> {
    const point = s.location
      ? Prisma.sql`ST_SetSRID(ST_MakePoint(${s.location.lng}, ${s.location.lat}), 4326)::geography`
      : Prisma.sql`NULL`;
    const dates = s.recentDonationDates.length
      ? Prisma.sql`ARRAY[${Prisma.join(s.recentDonationDates)}]::date[]`
      : Prisma.sql`ARRAY[]::date[]`;
    // The WHERE on the update skips events older than the row (out-of-order delivery).
    const written = await this.prisma.$executeRaw`
      INSERT INTO donor_projection (donor_id, blood_type, location, alert_radius_km, available, birth_date, sex,
        weight_kg, last_donation_date, recent_donation_dates, source_at, updated_at)
      VALUES (${s.donorId}::uuid, ${s.bloodType}, ${point}, ${s.alertRadiusKm}, ${s.available},
        ${s.birthDate}::date, ${s.sex}, ${s.weightKg}, ${s.lastDonationDate}::date, ${dates}, ${sourceAt}, now())
      ON CONFLICT (donor_id) DO UPDATE SET
        blood_type = EXCLUDED.blood_type, location = EXCLUDED.location, alert_radius_km = EXCLUDED.alert_radius_km,
        available = EXCLUDED.available, birth_date = EXCLUDED.birth_date, sex = EXCLUDED.sex,
        weight_kg = EXCLUDED.weight_kg, last_donation_date = EXCLUDED.last_donation_date,
        recent_donation_dates = EXCLUDED.recent_donation_dates, source_at = EXCLUDED.source_at, updated_at = now()
      WHERE donor_projection.source_at <= EXCLUDED.source_at`;
    return written > 0;
  }

  async candidates(types: BloodType[], point: GeoPoint, exclude: string[]): Promise<Candidate[]> {
    const target = Prisma.sql`ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography`;
    const excludeSql = exclude.length
      ? Prisma.sql`AND donor_id::text NOT IN (${Prisma.join(exclude)})`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<CandidateRow[]>`
      SELECT donor_id::text, blood_type, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
        alert_radius_km, available, birth_date, sex, weight_kg, last_donation_date, recent_donation_dates,
        ST_Distance(location, ${target}) AS distance_m
      FROM donor_projection
      WHERE available AND location IS NOT NULL AND blood_type IN (${Prisma.join(types)})
        AND ST_DWithin(location, ${target}, alert_radius_km * 1000)
        ${excludeSql}
      ORDER BY distance_m`;
    return rows.map((r) => ({
      donorId: r.donor_id,
      bloodType: r.blood_type as BloodType,
      location: { lat: r.lat, lng: r.lng },
      alertRadiusKm: r.alert_radius_km,
      available: r.available,
      birthDate: day(r.birth_date),
      sex: r.sex as Sex | null,
      weightKg: r.weight_kg,
      lastDonationDate: day(r.last_donation_date),
      recentDonationDates: r.recent_donation_dates.map((d) => day(d)!),
      distanceKm: r.distance_m / 1000
    }));
  }

  count(): Promise<number> {
    return this.prisma.donorProjection.count();
  }

  async availableByType() {
    const rows = await this.prisma.donorProjection.groupBy({
      by: ['bloodType'],
      where: { available: true, bloodType: { not: null } },
      _count: { _all: true }
    });
    return Object.fromEntries(rows.map((r) => [r.bloodType, r._count._all])) as Partial<
      Record<BloodType, number>
    >;
  }

  async ping(): Promise<boolean> {
    await this.prisma.$queryRaw`SELECT 1`;
    return true;
  }
}

export class PrismaIdempotencyStore implements IdempotencyStore {
  constructor(private readonly prisma: PrismaClient) {}
  async tryRecord(eventId: string, consumer: string) {
    try {
      await this.prisma.processedEvent.create({ data: { eventId, consumer } });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
  }
  async forget(eventId: string, consumer: string) {
    await this.prisma.processedEvent.deleteMany({ where: { eventId, consumer } });
  }
}
