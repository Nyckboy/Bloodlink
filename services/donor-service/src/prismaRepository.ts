import { Prisma, PrismaClient } from '../generated/prisma';
import type { BloodType, GeoPoint, Sex } from '@bloodlink/domain';
import type { IdempotencyStore } from '@bloodlink/events';
import type { Donation, Donor, DonorContact, DonorInput, DonorPatch, DonorRepository } from './model';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : s);

// `location` is a PostGIS column unknown to Prisma: read it with raw SQL.
const SELECT_DONOR = Prisma.sql`
  SELECT id, keycloak_id, first_name, last_name, phone, blood_type, birth_date, sex, weight_kg, city, address,
         ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
         alert_radius_km, available, last_donation_date, consent_at, created_at, updated_at
  FROM donors`;

interface DonorRow {
  id: string;
  keycloak_id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  blood_type: string | null;
  birth_date: Date | null;
  sex: string | null;
  weight_kg: Prisma.Decimal | null;
  city: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  alert_radius_km: number;
  available: boolean;
  last_donation_date: Date | null;
  consent_at: Date;
  created_at: Date;
  updated_at: Date;
}

function toDonor(r: DonorRow): Donor {
  return {
    id: r.id,
    keycloakId: r.keycloak_id,
    firstName: r.first_name,
    lastName: r.last_name,
    phone: r.phone,
    bloodType: r.blood_type as BloodType | null,
    birthDate: day(r.birth_date),
    sex: r.sex as Sex | null,
    weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
    city: r.city,
    address: r.address,
    location: r.lat == null || r.lng == null ? null : { lat: r.lat, lng: r.lng },
    alertRadiusKm: r.alert_radius_km,
    available: r.available,
    lastDonationDate: day(r.last_donation_date),
    consentAt: r.consent_at.toISOString(),
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString()
  };
}

function scalarData(input: DonorPatch) {
  const { location: _location, birthDate, lastDonationDate, ...rest } = input;
  return {
    ...rest,
    ...(birthDate !== undefined && { birthDate: toDate(birthDate) }),
    ...(lastDonationDate !== undefined && { lastDonationDate: toDate(lastDonationDate) })
  };
}

export class PrismaDonorRepository implements DonorRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private async one(where: Prisma.Sql): Promise<Donor | null> {
    const rows = await this.prisma.$queryRaw<DonorRow[]>`${SELECT_DONOR} WHERE ${where} LIMIT 1`;
    return rows[0] ? toDonor(rows[0]) : null;
  }

  async listPage(afterId: string | null, limit: number): Promise<Donor[]> {
    const where = afterId ? Prisma.sql`WHERE id > ${afterId}::uuid` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<DonorRow[]>`${SELECT_DONOR} ${where} ORDER BY id LIMIT ${limit}`;
    return rows.map(toDonor);
  }

  findByKeycloakId(keycloakId: string) {
    return this.one(Prisma.sql`keycloak_id = ${keycloakId}`);
  }

  findById(id: string) {
    return this.one(Prisma.sql`id = ${id}::uuid`);
  }

  private async setLocation(tx: Prisma.TransactionClient, id: string, location: GeoPoint | null) {
    if (location) {
      await tx.$executeRaw`UPDATE donors SET location = ST_SetSRID(ST_MakePoint(${location.lng}, ${location.lat}), 4326)::geography WHERE id = ${id}::uuid`;
    } else {
      await tx.$executeRaw`UPDATE donors SET location = NULL WHERE id = ${id}::uuid`;
    }
  }

  async create(keycloakId: string, input: DonorInput): Promise<Donor> {
    const id = await this.prisma.$transaction(async (tx) => {
      const created = await tx.donor.create({
        // The donor id is the Keycloak user id (sub): one identity across all services.
        data: {
          ...(scalarData(input) as Prisma.DonorCreateInput),
          id: keycloakId,
          keycloakId,
          consentAt: new Date()
        }
      });
      if (input.location) await this.setLocation(tx, created.id, input.location);
      return created.id;
    });
    return (await this.findById(id))!;
  }

  async update(id: string, patch: DonorPatch): Promise<Donor> {
    await this.prisma.$transaction(async (tx) => {
      await tx.donor.update({ where: { id }, data: scalarData(patch) as Prisma.DonorUpdateInput });
      if (patch.location !== undefined) await this.setLocation(tx, id, patch.location);
    });
    return (await this.findById(id))!;
  }

  async listDonations(donorId: string): Promise<Donation[]> {
    const rows = await this.prisma.donation.findMany({ where: { donorId }, orderBy: { date: 'desc' } });
    return rows.map((r) => ({ ...r, date: day(r.date)!, bloodType: r.bloodType as BloodType }));
  }

  async donationDatesSince(donorId: string, since: string): Promise<string[]> {
    const rows = await this.prisma.donation.findMany({
      where: { donorId, date: { gte: new Date(`${since}T00:00:00Z`) } },
      select: { date: true },
      orderBy: { date: 'desc' }
    });
    return rows.map((r) => day(r.date)!);
  }

  async recordDonation(d: Donation): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.donation.findUnique({ where: { id: d.id } });
      if (existing) return false;
      const date = new Date(`${d.date}T00:00:00Z`);
      await tx.donation.create({ data: { ...d, date } });
      await tx.donor.updateMany({
        where: { id: d.donorId, OR: [{ lastDonationDate: null }, { lastDonationDate: { lt: date } }] },
        data: { lastDonationDate: date }
      });
      return true;
    });
  }

  async setEmail(id: string, email: string): Promise<void> {
    // OR null: in SQL, NOT (email = x) is never true when email IS NULL
    await this.prisma.donor.updateMany({
      where: { id, OR: [{ email: null }, { email: { not: email } }] },
      data: { email }
    });
  }

  async contact(id: string): Promise<DonorContact | null> {
    const d = await this.prisma.donor.findUnique({
      where: { id },
      select: { id: true, firstName: true, email: true }
    });
    return d ? { donorId: d.id, firstName: d.firstName, email: d.email } : null;
  }

  async ping(): Promise<boolean> {
    await this.prisma.$queryRaw`SELECT 1`;
    return true;
  }
}

export class PrismaIdempotencyStore implements IdempotencyStore {
  constructor(private readonly prisma: PrismaClient) {}

  async tryRecord(eventId: string, consumer: string): Promise<boolean> {
    try {
      await this.prisma.processedEvent.create({ data: { eventId, consumer } });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
  }

  async forget(eventId: string, consumer: string): Promise<void> {
    await this.prisma.processedEvent.deleteMany({ where: { eventId, consumer } });
  }
}
