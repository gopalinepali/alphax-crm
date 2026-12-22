import type { Job } from 'bullmq';
import type { Lead, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logActivity } from '../lib/activity';
import { cacheGetJson, cacheSetJson } from '../lib/redis';
import { config } from '../config';
import { scoreLead, scoringCacheKey } from '../ai/scoring';
import type { LeadForScoring, ScoreResult } from '../ai/types';
import { enqueueScoring, type RescoreJob, type ScoringJob } from '../queues';
import { getOrCreateIcp, toScoringIcp } from '../services/icp';
import { maybeCompleteCampaign } from './discovery';

export const toScoringLead = (l: Lead): LeadForScoring => ({
  name: l.name,
  category: l.category,
  address: l.address,
  city: l.city,
  website: l.website,
  phone: l.phone,
  rating: l.rating,
  reviewCount: l.reviewCount,
  businessStatus: l.businessStatus,
  description: l.description,
});

export async function processScoring(job: Job<ScoringJob>) {
  const { leadId, organizationId, force } = job.data;
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId } });
  if (!lead) return { skipped: 'lead-deleted' };

  // Always score against the *current* ICP; a job queued for an older version still does useful work.
  const icpRow = await getOrCreateIcp(organizationId);
  const icp = toScoringIcp(icpRow);

  // Idempotency: an earlier job (or a duplicate delivery) already produced this result.
  if (!force && lead.scoreStatus === 'SCORED' && lead.scoredIcpVersion === icp.version) {
    return { skipped: 'already-scored' };
  }

  await prisma.lead.update({ where: { id: lead.id }, data: { scoreStatus: 'SCORING' } });

  const input = toScoringLead(lead);
  const cacheKey = scoringCacheKey(input, icp);
  let result = force ? null : await cacheGetJson<ScoreResult>(cacheKey);
  const fromCache = !!result;
  if (!result) {
    const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    result = await scoreLead(input, icp, { isFinalAttempt });
    await cacheSetJson(cacheKey, result, config.SCORE_CACHE_TTL_SEC);
  }

  const previous = lead.score;
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      score: result.score,
      scoreTier: result.tier,
      scoreReasoning: result.reasoning,
      scoreFactors: result.factors as unknown as Prisma.InputJsonValue,
      scoreProvider: result.provider + (fromCache ? ' (cached)' : ''),
      scoreStatus: 'SCORED',
      scoredIcpVersion: icp.version,
      scoredAt: new Date(),
    },
  });
  await logActivity(prisma, {
    organizationId,
    leadId: lead.id,
    type: 'lead.scored',
    message:
      previous == null
        ? `AI scored lead ${result.score}/100 (${result.tier})`
        : `Re-scored ${previous} → ${result.score}/100 (${result.tier}) against ICP v${icp.version}`,
    metadata: { provider: result.provider, icpVersion: icp.version },
  });
  await maybeCompleteCampaign(lead.campaignId);
  return { score: result.score };
}

export async function markScoringFailed(job: Job<ScoringJob> | undefined) {
  if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
  const lead = await prisma.lead.findFirst({ where: { id: job.data.leadId, organizationId: job.data.organizationId } });
  if (!lead) return;
  await prisma.lead.update({ where: { id: lead.id }, data: { scoreStatus: 'FAILED' } });
  // FAILED leads are not "pending", so the campaign can still finish.
  await maybeCompleteCampaign(lead.campaignId);
}

/**
 * Re-evaluation after the ICP changes: walk the tenant's leads in pages and
 * enqueue scoring jobs at low priority, so fresh campaign leads still go first.
 */
export async function processRescore(job: Job<RescoreJob>) {
  const { organizationId, icpVersion } = job.data;
  const current = await prisma.idealCustomerProfile.findUnique({ where: { organizationId }, select: { version: true } });
  if (current && current.version !== icpVersion) return { skipped: 'superseded' }; // a newer change will sweep

  let cursor: string | undefined;
  let total = 0;
  for (;;) {
    const page = await prisma.lead.findMany({
      where: { organizationId, OR: [{ scoredIcpVersion: null }, { scoredIcpVersion: { lt: icpVersion } }] },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 500,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (!page.length) break;
    await enqueueScoring(page.map((l) => ({ leadId: l.id, organizationId, icpVersion })), 10);
    total += page.length;
    cursor = page[page.length - 1]!.id;
  }
  await logActivity(prisma, {
    organizationId,
    type: 'icp.rescore',
    message: `Re-evaluating ${total} leads against ICP v${icpVersion}`,
  });
  return { enqueued: total };
}
