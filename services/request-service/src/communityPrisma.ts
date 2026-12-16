import { Prisma, PrismaClient } from '../generated/prisma';
import type { BloodType } from '@bloodlink/domain';
import type {
  CommunityCounts,
  CommunityReport,
  CommunityRepository,
  CommunityRequest,
  CommunityResponse,
  CommunityStatus,
  NewCommunityRequest,
  Relation,
  ReportReason
} from './communityModel';
import type { ResponseStatus, Urgency } from './model';

type RequestRow = Awaited<ReturnType<PrismaClient['communityRequest']['findFirstOrThrow']>>;
type ResponseRow = Awaited<ReturnType<PrismaClient['communityResponse']['findFirstOrThrow']>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOSED_AT: CommunityStatus[] = ['FULFILLED', 'EXPIRED', 'CANCELLED', 'REMOVED'];

const toRequest = (r: RequestRow): CommunityRequest => ({
  ...r,
  relation: r.relation as Relation,
  bloodType: r.bloodType as BloodType,
  urgency: r.urgency as Urgency,
  status: r.status as CommunityStatus,
  deadline: r.deadline.toISOString(),
  verifiedAt: r.verifiedAt?.toISOString() ?? null,
  closedAt: r.closedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString()
});

const toResponse = (r: ResponseRow): CommunityResponse => ({
  id: r.id,
  requestId: r.requestId,
  donorId: r.donorId,
  status: r.status as ResponseStatus,
  donorFirstName: r.donorFirstName,
  donorPhone: r.donorPhone,
  donorBloodType: r.donorBloodType as BloodType,
  distanceKm: r.distanceKm,
  donationId: r.donationId,
  respondedAt: r.respondedAt.toISOString()
});

const urgencyRank = (u: string) => ({ CRITICAL: 0, HIGH: 1 })[u as 'CRITICAL'] ?? 2;

export class PrismaCommunityRepository implements CommunityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: NewCommunityRequest) {
    return toRequest(
      await this.prisma.communityRequest.create({ data: { ...data, deadline: new Date(data.deadline) } })
    );
  }

  async addTargets(requestId: string, targets: { donorId: string; distanceKm: number }[]) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.communityTarget.createMany({
        data: targets.map((t) => ({ requestId, donorId: t.donorId, distanceKm: t.distanceKm })),
        skipDuplicates: true
      });
      await tx.communityRequest.update({
        where: { id: requestId },
        data: { notifiedCount: { increment: count } }
      });
      return count;
    });
  }

  async find(id: string) {
    if (!UUID.test(id)) return null;
    const r = await this.prisma.communityRequest.findUnique({ where: { id } });
    return r ? toRequest(r) : null;
  }

  countOpenBy(requesterId: string) {
    return this.prisma.communityRequest.count({
      where: { requesterId, status: { in: ['OPEN', 'SUSPENDED'] } }
    });
  }

  async listOpen() {
    const rows = await this.prisma.communityRequest.findMany({ where: { status: 'OPEN' }, take: 200 });
    return rows
      .map(toRequest)
      .sort(
        (a, b) => urgencyRank(a.urgency) - urgencyRank(b.urgency) || b.createdAt.localeCompare(a.createdAt)
      );
  }

  async listByRequester(requesterId: string) {
    const rows = await this.prisma.communityRequest.findMany({
      where: { requesterId, status: { not: 'REMOVED' } },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    return rows.map(toRequest);
  }

  async listByCenter(centerId: string, since: Date) {
    const rows = await this.prisma.communityRequest.findMany({
      where: { centerId, OR: [{ status: 'OPEN' }, { closedAt: { gte: since } }], NOT: { status: 'REMOVED' } },
      orderBy: { createdAt: 'desc' }
    });
    return rows.map(toRequest);
  }

  async listSuspended() {
    const rows = await this.prisma.communityRequest.findMany({
      where: { status: 'SUSPENDED' },
      orderBy: { updatedAt: 'desc' }
    });
    return rows.map(toRequest);
  }

  async targetsOf(donorId: string) {
    const rows = await this.prisma.communityTarget.findMany({
      where: { donorId },
      select: { requestId: true, distanceKm: true }
    });
    return new Map(rows.map((r) => [r.requestId, r.distanceKm]));
  }

  async responses(requestId: string) {
    const rows = await this.prisma.communityResponse.findMany({
      where: { requestId },
      orderBy: { respondedAt: 'asc' }
    });
    return rows.map(toResponse);
  }

  async responsesOf(donorId: string) {
    const rows = await this.prisma.communityResponse.findMany({ where: { donorId } });
    return new Map(rows.map((r) => [r.requestId, toResponse(r)]));
  }

  async findResponse(id: string) {
    if (!UUID.test(id)) return null;
    const r = await this.prisma.communityResponse.findUnique({ where: { id } });
    return r ? toResponse(r) : null;
  }

  async upsertResponse(r: Omit<CommunityResponse, 'id' | 'respondedAt' | 'donationId'>) {
    const { requestId, donorId, ...rest } = r;
    const row = await this.prisma.communityResponse.upsert({
      where: { requestId_donorId: { requestId, donorId } },
      create: { requestId, donorId, ...rest },
      update: { ...rest, respondedAt: new Date() }
    });
    return toResponse(row);
  }

  async updateResponse(id: string, status: ResponseStatus, donationId?: string) {
    const row = await this.prisma.communityResponse.update({
      where: { id },
      data: { status, ...(donationId && { donationId }) }
    });
    return toResponse(row);
  }

  async counts(requestId: string): Promise<CommunityCounts> {
    const rows = await this.prisma.communityResponse.groupBy({
      by: ['status'],
      where: { requestId },
      _count: { _all: true }
    });
    const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
    return { accepted: n('ACCEPTED'), arrived: n('ARRIVED'), donated: n('DONATED') };
  }

  async transition(id: string, from: CommunityStatus[], to: CommunityStatus) {
    const { count } = await this.prisma.communityRequest.updateMany({
      where: { id, status: { in: from } },
      data: { status: to, ...(CLOSED_AT.includes(to) && { closedAt: new Date() }) }
    });
    return count > 0;
  }

  async verify(id: string, by: string) {
    const { count } = await this.prisma.communityRequest.updateMany({
      where: { id, status: 'OPEN', verifiedAt: null },
      data: { verifiedAt: new Date(), verifiedBy: by }
    });
    return count > 0;
  }

  async report(r: Omit<CommunityReport, 'createdAt'>) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.communityReport.create({ data: r });
        const updated = await tx.communityRequest.update({
          where: { id: r.requestId },
          data: { reportCount: { increment: 1 } }
        });
        return updated.reportCount;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
      throw err;
    }
  }

  async reportsOf(requestId: string) {
    const rows = await this.prisma.communityReport.findMany({
      where: { requestId },
      orderBy: { createdAt: 'asc' }
    });
    return rows.map((r) => ({
      ...r,
      reason: r.reason as ReportReason,
      createdAt: r.createdAt.toISOString()
    }));
  }

  async findOverdue(now: Date) {
    const rows = await this.prisma.communityRequest.findMany({
      where: { status: { in: ['OPEN', 'SUSPENDED'] }, deadline: { lt: now } }
    });
    return rows.map(toRequest);
  }
}
