import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { logActivity } from '../lib/activity';
import { badRequest, notFound } from '../lib/errors';
import { auth, requireRole } from '../middleware/auth';
import { enqueueDiscovery } from '../queues';
import { config } from '../config';

export const campaignsRouter = Router();

async function withScoringProgress<T extends { id: string }>(orgId: string, campaigns: T[]) {
  if (!campaigns.length) return [];
  const grouped = await prisma.lead.groupBy({
    by: ['campaignId', 'scoreStatus'],
    where: { organizationId: orgId, campaignId: { in: campaigns.map((c) => c.id) } },
    _count: { _all: true },
  });
  return campaigns.map((c) => {
    const rows = grouped.filter((g) => g.campaignId === c.id);
    const count = (s: string) => rows.find((r) => r.scoreStatus === s)?._count._all ?? 0;
    return { ...c, scoring: { scored: count('SCORED'), pending: count('PENDING') + count('SCORING'), failed: count('FAILED') } };
  });
}

campaignsRouter.get('/', async (req, res) => {
  const { orgId } = auth(req);
  const campaigns = await prisma.campaign.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    include: { createdBy: { select: { id: true, name: true } } },
    take: 100,
  });
  res.json(await withScoringProgress(orgId, campaigns));
});

campaignsRouter.get('/:id', async (req, res) => {
  const { orgId } = auth(req);
  const campaign = await prisma.campaign.findFirst({
    where: { id: String(req.params.id), organizationId: orgId },
    include: {
      createdBy: { select: { id: true, name: true } },
      activities: { orderBy: { createdAt: 'desc' }, take: 50 },
    },
  });
  if (!campaign) throw notFound('Campaign');
  const [withProgress] = await withScoringProgress(orgId, [campaign]);
  res.json(withProgress);
});

campaignsRouter.post('/', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { orgId, userId } = auth(req);
  const body = z
    .object({
      name: z.string().trim().min(1).max(120),
      category: z.string().trim().min(2).max(80),
      keywords: z.array(z.string().trim().min(1).max(50)).max(10).default([]),
      location: z.string().trim().min(2).max(120),
      maxResults: z.number().int().min(1).max(config.MAX_RESULTS_PER_CAMPAIGN).default(40),
    })
    .parse(req.body);
  const campaign = await prisma.campaign.create({ data: { ...body, organizationId: orgId, createdById: userId } });
  await logActivity(prisma, { organizationId: orgId, campaignId: campaign.id, actorId: userId, type: 'campaign.created', message: `Campaign "${campaign.name}" created` });
  await enqueueDiscovery({ campaignId: campaign.id, organizationId: orgId });
  res.status(201).json(campaign);
});

campaignsRouter.post('/:id/cancel', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { orgId, userId } = auth(req);
  const result = await prisma.campaign.updateMany({
    where: { id: String(req.params.id), organizationId: orgId, status: { in: ['PENDING', 'DISCOVERING'] } },
    data: { status: 'CANCELLED', completedAt: new Date() },
  });
  if (!result.count) throw badRequest('Only pending or discovering campaigns can be cancelled');
  await logActivity(prisma, { organizationId: orgId, campaignId: String(req.params.id), actorId: userId, type: 'campaign.cancelled', message: 'Campaign cancelled' });
  res.json({ ok: true });
});

/** Re-run discovery (e.g. after a failure, or to pick up new businesses). Existing leads are de-duplicated. */
campaignsRouter.post('/:id/rerun', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { orgId, userId } = auth(req);
  const result = await prisma.campaign.updateMany({
    where: { id: String(req.params.id), organizationId: orgId, status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } },
    data: { status: 'PENDING', error: null },
  });
  if (!result.count) throw badRequest('Campaign is still running');
  await logActivity(prisma, { organizationId: orgId, campaignId: String(req.params.id), actorId: userId, type: 'campaign.rerun', message: 'Discovery re-run requested' });
  await enqueueDiscovery({ campaignId: String(req.params.id), organizationId: orgId });
  res.json({ ok: true });
});
