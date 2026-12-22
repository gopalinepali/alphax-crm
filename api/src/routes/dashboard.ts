import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { auth } from '../middleware/auth';

export const dashboardRouter = Router();

dashboardRouter.get('/', async (req, res) => {
  const { orgId } = auth(req);
  const where = { organizationId: orgId };
  const since = new Date(Date.now() - 13 * 24 * 3600 * 1000);
  since.setHours(0, 0, 0, 0);

  const [total, byStage, byTier, byStatus, avg, campaigns, topLeads, recent, perDay, icp] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ['stage'], where, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ['scoreTier'], where, _count: { _all: true } }),
    prisma.campaign.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.lead.aggregate({ where: { ...where, score: { not: null } }, _avg: { score: true } }),
    prisma.campaign.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, name: true, status: true, totalFound: true, newLeads: true, duplicates: true, createdAt: true },
    }),
    prisma.lead.findMany({
      where: { ...where, score: { not: null }, stage: { notIn: ['WON', 'LOST'] } },
      orderBy: [{ score: 'desc' }, { id: 'asc' }],
      take: 6,
      select: { id: true, name: true, city: true, score: true, scoreTier: true, stage: true },
    }),
    prisma.activity.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 12,
      include: { actor: { select: { name: true } }, lead: { select: { id: true, name: true } } },
    }),
    // Tenant id is passed as a bound parameter; never interpolated.
    prisma.$queryRaw<{ day: Date; count: bigint }[]>(Prisma.sql`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS count
      FROM "Lead" WHERE "organizationId" = ${orgId} AND "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 1`),
    prisma.idealCustomerProfile.findUnique({ where, select: { version: true } }),
  ]);

  const stageCount = (s: string) => byStage.find((r) => r.stage === s)?._count._all ?? 0;
  const won = stageCount('WON');
  const closed = won + stageCount('LOST');

  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(since.getTime() + i * 24 * 3600 * 1000);
    const hit = perDay.find((r) => new Date(r.day).toDateString() === d.toDateString());
    return { date: d.toISOString().slice(0, 10), count: Number(hit?.count ?? 0) };
  });

  res.json({
    totals: {
      leads: total,
      hotLeads: byTier.find((t) => t.scoreTier === 'HOT')?._count._all ?? 0,
      averageScore: avg._avg.score ? Math.round(avg._avg.score) : null,
      winRate: closed ? Math.round((won / closed) * 100) : null,
      activeCampaigns: byStatus.filter((s) => ['PENDING', 'DISCOVERING', 'SCORING'].includes(s.status)).reduce((a, s) => a + s._count._all, 0),
      campaigns: byStatus.reduce((a, s) => a + s._count._all, 0),
      staleLeads: icp ? await prisma.lead.count({ where: { ...where, scoredIcpVersion: { lt: icp.version } } }) : 0,
    },
    stages: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'].map((stage) => ({ stage, count: stageCount(stage) })),
    tiers: ['HOT', 'WARM', 'COLD'].map((tier) => ({ tier, count: byTier.find((t) => t.scoreTier === tier)?._count._all ?? 0 })),
    unscored: byTier.find((t) => t.scoreTier === null)?._count._all ?? 0,
    leadsPerDay: days,
    recentCampaigns: campaigns,
    topLeads,
    recentActivity: recent,
  });
});
