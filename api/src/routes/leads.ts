import { Router } from 'express';
import { Prisma, type LeadStage } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { logActivity } from '../lib/activity';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { auth, requireRole, type AuthContext } from '../middleware/auth';
import { enqueueScoring, enqueueRescore } from '../queues';
import { getOrCreateIcp, toScoringIcp } from '../services/icp';
import { draftOutreach } from '../ai/outreach';
import { toScoringLead } from '../jobs/scoring';

export const leadsRouter = Router();

const STAGES = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'] as const;
const SORTABLE = ['score', 'createdAt', 'name', 'rating', 'reviewCount', 'updatedAt'] as const;

const csv = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(values)));

const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  stage: csv(STAGES),
  tier: csv(['HOT', 'WARM', 'COLD']),
  scoreStatus: csv(['PENDING', 'SCORING', 'SCORED', 'FAILED']),
  campaignId: z.string().optional(),
  assignedToId: z.string().optional(), // a user id, "me", or "unassigned"
  minScore: z.coerce.number().min(0).max(100).optional(),
  maxScore: z.coerce.number().min(0).max(100).optional(),
  hasWebsite: z.enum(['true', 'false']).optional(),
  sort: z.enum(SORTABLE).default('score'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});

export function buildLeadWhere(orgId: string, userId: string, q: z.infer<typeof listQuery>): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = { organizationId: orgId };
  if (q.search) {
    where.OR = ['name', 'category', 'city', 'address', 'domain', 'phone'].map((f) => ({
      [f]: { contains: q.search, mode: 'insensitive' },
    }));
  }
  if (q.stage.length) where.stage = { in: q.stage };
  if (q.tier.length) where.scoreTier = { in: q.tier };
  if (q.scoreStatus.length) where.scoreStatus = { in: q.scoreStatus };
  if (q.campaignId) where.campaignId = q.campaignId;
  if (q.assignedToId === 'me') where.assignedToId = userId;
  else if (q.assignedToId === 'unassigned') where.assignedToId = null;
  else if (q.assignedToId) where.assignedToId = q.assignedToId;
  if (q.minScore != null || q.maxScore != null) where.score = { gte: q.minScore, lte: q.maxScore };
  if (q.hasWebsite) where.website = q.hasWebsite === 'true' ? { not: null } : null;
  return where;
}

const leadListSelect = {
  id: true, name: true, category: true, city: true, address: true, phone: true, website: true,
  rating: true, reviewCount: true, stage: true, score: true, scoreTier: true, scoreStatus: true,
  scoredIcpVersion: true, campaignId: true, createdAt: true, updatedAt: true,
  assignedTo: { select: { id: true, name: true } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.LeadSelect;

leadsRouter.get('/', async (req, res) => {
  const { orgId, userId } = auth(req);
  const q = listQuery.parse(req.query);
  const where = buildLeadWhere(orgId, userId, q);
  const nullable = ['score', 'rating', 'reviewCount'].includes(q.sort);
  const orderBy = [
    { [q.sort]: nullable ? { sort: q.order, nulls: 'last' } : q.order },
    { id: 'asc' }, // stable pagination
  ] as Prisma.LeadOrderByWithRelationInput[];
  const [items, total, icp] = await Promise.all([
    prisma.lead.findMany({ where, select: leadListSelect, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.lead.count({ where }),
    prisma.idealCustomerProfile.findUnique({ where: { organizationId: orgId }, select: { version: true } }),
  ]);
  res.json({ items, total, page: q.page, pageSize: q.pageSize, icpVersion: icp?.version ?? 1 });
});

/** Pipeline board: leads grouped by stage (top N per stage by score). */
leadsRouter.get('/pipeline', async (req, res) => {
  const { orgId, userId } = auth(req);
  const mine = req.query.mine === 'true';
  const perStage = Math.min(Number(req.query.limit) || 50, 200);
  const base: Prisma.LeadWhereInput = { organizationId: orgId, ...(mine ? { assignedToId: userId } : {}) };
  const [columns, counts] = await Promise.all([
    Promise.all(
      STAGES.map((stage) =>
        prisma.lead.findMany({
          where: { ...base, stage },
          select: leadListSelect,
          orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
          take: perStage,
        }),
      ),
    ),
    prisma.lead.groupBy({ by: ['stage'], where: base, _count: { _all: true } }),
  ]);
  res.json(
    STAGES.map((stage, i) => ({
      stage,
      total: counts.find((c) => c.stage === stage)?._count._all ?? 0,
      leads: columns[i],
    })),
  );
});

async function findLeadOr404(id: string, orgId: string) {
  const lead = await prisma.lead.findFirst({ where: { id, organizationId: orgId } });
  if (!lead) throw notFound('Lead');
  return lead;
}

/** Sales reps may only work leads that are assigned to them (or unclaimed). */
function assertCanWork(ctx: AuthContext, lead: { assignedToId: string | null }) {
  if (ctx.role === 'SALES_REP' && lead.assignedToId && lead.assignedToId !== ctx.userId) {
    throw forbidden('This lead is assigned to another team member');
  }
}

leadsRouter.get('/:id', async (req, res) => {
  const { orgId } = auth(req);
  const lead = await prisma.lead.findFirst({
    where: { id: String(req.params.id), organizationId: orgId },
    include: {
      assignedTo: { select: { id: true, name: true, email: true } },
      campaign: { select: { id: true, name: true } },
      notes: { orderBy: { createdAt: 'desc' }, include: { author: { select: { id: true, name: true } } } },
      activities: { orderBy: { createdAt: 'desc' }, take: 100, include: { actor: { select: { id: true, name: true } } } },
    },
  });
  if (!lead) throw notFound('Lead');
  const icp = await prisma.idealCustomerProfile.findUnique({ where: { organizationId: orgId }, select: { version: true } });
  res.json({ ...lead, icpVersion: icp?.version ?? 1 });
});

const updateSchema = z.object({
  stage: z.enum(STAGES).optional(),
  assignedToId: z.string().nullable().optional(),
});

leadsRouter.patch('/:id', async (req, res) => {
  const ctx = auth(req);
  const body = updateSchema.parse(req.body);
  const lead = await findLeadOr404(String(req.params.id), ctx.orgId);
  assertCanWork(ctx, lead);

  const data: Prisma.LeadUncheckedUpdateInput = {};
  const activities: { type: string; message: string; metadata?: Prisma.InputJsonValue }[] = [];

  if (body.stage && body.stage !== lead.stage) {
    data.stage = body.stage;
    activities.push({ type: 'lead.stage', message: `Stage changed ${lead.stage} → ${body.stage}`, metadata: { from: lead.stage, to: body.stage } });
  }
  if (body.assignedToId !== undefined && body.assignedToId !== lead.assignedToId) {
    // Reps may claim an unassigned lead for themselves; anything else needs a manager.
    const selfClaim = body.assignedToId === ctx.userId && !lead.assignedToId;
    if (ctx.role === 'SALES_REP' && !selfClaim) throw forbidden('Only managers can reassign leads');
    let assigneeName = 'nobody';
    if (body.assignedToId) {
      const assignee = await prisma.user.findFirst({ where: { id: body.assignedToId, organizationId: ctx.orgId, isActive: true } });
      if (!assignee) throw badRequest('Assignee must be an active member of your organization');
      assigneeName = assignee.name;
    }
    data.assignedToId = body.assignedToId;
    activities.push({ type: 'lead.assigned', message: `Assigned to ${assigneeName}` });
  }
  if (!activities.length) return res.json(lead);

  // Optimistic concurrency: only apply if nobody changed the lead since we read it.
  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.lead.updateMany({ where: { id: lead.id, organizationId: ctx.orgId, updatedAt: lead.updatedAt }, data });
    if (!r.count) return null;
    for (const a of activities) await logActivity(tx, { organizationId: ctx.orgId, leadId: lead.id, actorId: ctx.userId, ...a });
    return tx.lead.findUniqueOrThrow({ where: { id: lead.id }, select: leadListSelect });
  });
  if (!updated) return res.status(409).json({ error: 'Lead was modified by someone else; reload and try again' });
  res.json(updated);
});

/** Bulk stage change / assignment from the lead list. */
leadsRouter.post('/bulk', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const ctx = auth(req);
  const body = z
    .object({ ids: z.array(z.string()).min(1).max(500), stage: z.enum(STAGES).optional(), assignedToId: z.string().nullable().optional() })
    .refine((b) => b.stage || b.assignedToId !== undefined, 'Nothing to update')
    .parse(req.body);
  if (body.assignedToId) {
    const ok = await prisma.user.count({ where: { id: body.assignedToId, organizationId: ctx.orgId, isActive: true } });
    if (!ok) throw badRequest('Invalid assignee');
  }
  // Only ids that belong to this tenant are touched or logged.
  const owned = await prisma.lead.findMany({ where: { id: { in: body.ids }, organizationId: ctx.orgId }, select: { id: true } });
  const ids = owned.map((l) => l.id);
  const data: Prisma.LeadUncheckedUpdateManyInput = {};
  if (body.stage) data.stage = body.stage as LeadStage;
  if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId;
  const message = [body.stage && `Stage set to ${body.stage}`, body.assignedToId !== undefined && 'Reassigned'].filter(Boolean).join(', ') + ' (bulk)';
  const r = await prisma.$transaction(async (tx) => {
    const updated = await tx.lead.updateMany({ where: { id: { in: ids }, organizationId: ctx.orgId }, data });
    await tx.activity.createMany({
      data: ids.map((leadId) => ({ organizationId: ctx.orgId, leadId, actorId: ctx.userId, type: 'lead.bulk', message })),
    });
    return updated;
  });
  res.json({ updated: r.count });
});

leadsRouter.post('/:id/notes', async (req, res) => {
  const ctx = auth(req);
  const { body } = z.object({ body: z.string().trim().min(1).max(5000) }).parse(req.body);
  const lead = await findLeadOr404(String(req.params.id), ctx.orgId);
  const note = await prisma.$transaction(async (tx) => {
    const n = await tx.note.create({
      data: { organizationId: ctx.orgId, leadId: lead.id, authorId: ctx.userId, body },
      include: { author: { select: { id: true, name: true } } },
    });
    await logActivity(tx, { organizationId: ctx.orgId, leadId: lead.id, actorId: ctx.userId, type: 'lead.note', message: 'Added a note' });
    return n;
  });
  res.status(201).json(note);
});

leadsRouter.post('/:id/rescore', async (req, res) => {
  const ctx = auth(req);
  const lead = await findLeadOr404(String(req.params.id), ctx.orgId);
  const icp = await getOrCreateIcp(ctx.orgId);
  await prisma.lead.update({ where: { id: lead.id }, data: { scoreStatus: 'PENDING' } });
  await enqueueScoring([{ leadId: lead.id, organizationId: ctx.orgId, icpVersion: icp.version, force: true }], 1);
  await logActivity(prisma, { organizationId: ctx.orgId, leadId: lead.id, actorId: ctx.userId, type: 'lead.rescore', message: 'Re-scoring requested' });
  res.status(202).json({ queued: true });
});

/** Re-evaluate every lead that is stale against the current ICP. */
leadsRouter.post('/rescore-all', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const { orgId } = auth(req);
  const icp = await getOrCreateIcp(orgId);
  await enqueueRescore({ organizationId: orgId, icpVersion: icp.version });
  res.status(202).json({ queued: true });
});

/** AI feature: personalised outreach email draft. */
leadsRouter.post('/:id/outreach', async (req, res) => {
  const ctx = auth(req);
  const { tone } = z.object({ tone: z.enum(['friendly', 'formal', 'concise']).optional() }).parse(req.body ?? {});
  const lead = await findLeadOr404(String(req.params.id), ctx.orgId);
  const [icp, me] = await Promise.all([
    getOrCreateIcp(ctx.orgId),
    prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, include: { organization: true } }),
  ]);
  const draft = await draftOutreach({
    lead: { ...toScoringLead(lead), scoreReasoning: lead.scoreReasoning },
    icp: toScoringIcp(icp),
    senderName: me.name,
    orgName: me.organization.name,
    tone,
  });
  await logActivity(prisma, { organizationId: ctx.orgId, leadId: lead.id, actorId: ctx.userId, type: 'lead.outreach', message: 'Generated an AI outreach draft' });
  res.json(draft);
});
