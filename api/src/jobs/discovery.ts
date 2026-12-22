import type { Job } from 'bullmq';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { logActivity } from '../lib/activity';
import { buildQuery, fetchPlacesPage, getPlacesProvider } from '../discovery/provider';
import { enrichPlace, type EnrichedLead } from '../discovery/enrich';
import { GooglePlacesError } from '../discovery/googlePlaces';
import { enqueueScoring, type DiscoveryJob } from '../queues';
import { getOrCreateIcp } from '../services/icp';
import type { PlacesProvider } from '../discovery/types';

/** Thrown for errors that retrying will not fix (bad key, bad request). */
export class NonRetryableError extends Error {}

/**
 * Insert a lead unless the tenant already has it.
 * Two layers of de-duplication:
 *  1. unique (organizationId, dedupeKey) constraint — race-safe even with
 *     several workers inserting concurrently;
 *  2. a soft match on domain / phone to catch the same business listed under
 *     different place ids.
 */
export async function insertLeadIfNew(
  organizationId: string,
  campaignId: string,
  lead: EnrichedLead,
  source: string,
): Promise<{ id: string } | null> {
  const softMatch = [
    lead.domain ? { domain: lead.domain } : null,
    lead.normalizedPhone ? { normalizedPhone: lead.normalizedPhone } : null,
  ].filter(Boolean) as Prisma.LeadWhereInput[];
  if (softMatch.length) {
    const existing = await prisma.lead.findFirst({ where: { organizationId, OR: softMatch }, select: { id: true } });
    if (existing) return null;
  }
  // INSERT ... ON CONFLICT DO NOTHING: a concurrent insert of the same business
  // returns no row instead of raising, so the loser simply counts it as a duplicate.
  const [created] = await prisma.lead.createManyAndReturn({
    data: [{ ...lead, organizationId, campaignId, source }],
    skipDuplicates: true,
    select: { id: true },
  });
  return created ?? null;
}

export async function processDiscovery(job: Job<DiscoveryJob>, provider: PlacesProvider = getPlacesProvider()) {
  const { campaignId, organizationId } = job.data;

  // Claim the campaign. Terminal states are skipped so a stale/duplicate job is harmless.
  const claimed = await prisma.campaign.updateMany({
    where: { id: campaignId, organizationId, status: { in: ['PENDING', 'DISCOVERING', 'FAILED'] } },
    data: {
      status: 'DISCOVERING',
      error: null,
      // A fresh run resets counters; a BullMQ retry of the same run keeps them.
      ...(job.attemptsMade === 0 ? { startedAt: new Date(), totalFound: 0, newLeads: 0, duplicates: 0, completedAt: null } : {}),
    },
  });
  if (claimed.count === 0) {
    logger.info({ campaignId }, 'Discovery skipped: campaign not claimable');
    return { skipped: true };
  }
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const icp = await getOrCreateIcp(organizationId);
  const query = buildQuery(campaign.category, campaign.keywords, campaign.location);

  if (job.attemptsMade === 0) {
    await logActivity(prisma, {
      organizationId, campaignId, type: 'campaign.started',
      message: `Discovery started for "${query}" via ${provider.name}`,
    });
  }

  const newLeadIds: string[] = [];
  let pageToken: string | undefined;
  let seen = 0;

  try {
    do {
      // Respect cancellation between pages.
      const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { status: true } });
      if (current?.status === 'CANCELLED') return { cancelled: true };

      const page = await fetchPlacesPage(provider, query, pageToken);
      pageToken = page.nextPageToken;
      const batch = page.places.slice(0, Math.max(0, campaign.maxResults - seen));
      seen += batch.length;

      for (const place of batch) {
        const enriched = await enrichPlace(place);
        const lead = await insertLeadIfNew(organizationId, campaignId, enriched, provider.name);
        if (lead) newLeadIds.push(lead.id);
      }
      // Counters are derived from the database rather than incremented, so a
      // retried job (which re-reads pages it already processed) cannot double-count.
      const newLeads = await prisma.lead.count({
        where: { organizationId, campaignId, createdAt: { gte: campaign.startedAt ?? new Date(0) } },
      });
      await prisma.campaign.update({
        where: { id: campaignId },
        data: { totalFound: seen, newLeads, duplicates: Math.max(0, seen - newLeads) },
      });
      await job.updateProgress(Math.round((seen / campaign.maxResults) * 100));
    } while (pageToken && seen < campaign.maxResults);
  } catch (err) {
    if (err instanceof GooglePlacesError && !err.retryable) throw new NonRetryableError(err.message);
    throw err;
  } finally {
    // Leads found before a failure are still scored.
    await enqueueScoring(newLeadIds.map((leadId) => ({ leadId, organizationId, icpVersion: icp.version })));
  }

  const totals = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const nextStatus = totals.newLeads > 0 ? 'SCORING' : 'COMPLETED';
  await prisma.campaign.updateMany({
    where: { id: campaignId, status: 'DISCOVERING' },
    data: { status: nextStatus, ...(nextStatus === 'COMPLETED' ? { completedAt: new Date() } : {}) },
  });
  await logActivity(prisma, {
    organizationId, campaignId, type: 'campaign.discovered',
    message: `Found ${totals.totalFound} businesses: ${totals.newLeads} new, ${totals.duplicates} duplicates`,
  });
  // In case all scoring jobs already finished before we flipped the status.
  if (nextStatus === 'SCORING') await maybeCompleteCampaign(campaignId);
  return { found: totals.totalFound, created: newLeadIds.length };
}

/** Moves a campaign from SCORING to COMPLETED once none of its leads await scoring. */
export async function maybeCompleteCampaign(campaignId: string | null) {
  if (!campaignId) return;
  const pending = await prisma.lead.count({
    where: { campaignId, scoreStatus: { in: ['PENDING', 'SCORING'] } },
  });
  if (pending > 0) return;
  const done = await prisma.campaign.updateMany({
    where: { id: campaignId, status: 'SCORING' },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });
  if (done.count) {
    const c = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (c) await logActivity(prisma, { organizationId: c.organizationId, campaignId, type: 'campaign.completed', message: 'Campaign completed: all leads scored' });
  }
}

export async function markDiscoveryFailed(job: Job<DiscoveryJob> | undefined, err: Error) {
  if (!job) return;
  const final = err instanceof NonRetryableError || job.attemptsMade >= (job.opts.attempts ?? 1);
  if (!final) return;
  const { campaignId, organizationId } = job.data;
  await prisma.campaign.updateMany({
    where: { id: campaignId, status: { in: ['PENDING', 'DISCOVERING'] } },
    data: { status: 'FAILED', error: err.message.slice(0, 500) },
  });
  await logActivity(prisma, { organizationId, campaignId, type: 'campaign.failed', message: `Discovery failed: ${err.message.slice(0, 200)}` });
}
