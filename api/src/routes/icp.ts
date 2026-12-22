import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { logActivity } from '../lib/activity';
import { auth, requireRole } from '../middleware/auth';
import { getOrCreateIcp } from '../services/icp';
import { enqueueRescore } from '../queues';
import { suggestIcp } from '../ai/icpSuggest';

export const icpRouter = Router();

const list = (max: number) => z.array(z.string().trim().min(1).max(80)).max(max).default([]);
const icpSchema = z.object({
  description: z.string().trim().max(2000).default(''),
  targetCategories: list(20),
  targetLocations: list(20),
  keywords: list(30),
  excludedKeywords: list(30),
  minRating: z.number().min(0).max(5).nullable().default(null),
  minReviews: z.number().int().min(0).max(100000).nullable().default(null),
  requireWebsite: z.boolean().default(false),
});

icpRouter.get('/', async (req, res) => {
  const { orgId } = auth(req);
  const icp = await getOrCreateIcp(orgId);
  const [total, stale] = await Promise.all([
    prisma.lead.count({ where: { organizationId: orgId } }),
    prisma.lead.count({ where: { organizationId: orgId, OR: [{ scoredIcpVersion: null }, { scoredIcpVersion: { lt: icp.version } }] } }),
  ]);
  res.json({ ...icp, leadStats: { total, pendingReevaluation: stale } });
});

/** Updating criteria bumps the version and triggers background re-evaluation of all leads. */
icpRouter.put('/', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { orgId, userId } = auth(req);
  const body = icpSchema.parse(req.body);
  const current = await getOrCreateIcp(orgId);
  const keys = Object.keys(body) as (keyof typeof body)[];
  const changed = keys.some((k) => JSON.stringify(body[k]) !== JSON.stringify(current[k]));
  if (!changed) return res.json({ ...current, reevaluating: false });

  const icp = await prisma.idealCustomerProfile.update({
    where: { organizationId: orgId },
    data: { ...body, version: { increment: 1 } },
  });
  await logActivity(prisma, { organizationId: orgId, actorId: userId, type: 'icp.updated', message: `Ideal customer profile updated to v${icp.version}` });
  await enqueueRescore({ organizationId: orgId, icpVersion: icp.version });
  res.json({ ...icp, reevaluating: true });
});

icpRouter.post('/suggest', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { businessDescription } = z.object({ businessDescription: z.string().trim().min(10).max(2000) }).parse(req.body);
  res.json(await suggestIcp(businessDescription));
});
