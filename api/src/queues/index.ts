import { Queue, type JobsOptions } from 'bullmq';
import { createRedis } from '../lib/redis';

export const QUEUE = {
  discovery: 'lead-discovery',
  scoring: 'lead-scoring',
  rescore: 'lead-rescore',
} as const;

export interface DiscoveryJob { campaignId: string; organizationId: string }
export interface ScoringJob { leadId: string; organizationId: string; icpVersion: number; force?: boolean }
export interface RescoreJob { organizationId: string; icpVersion: number }

const defaults: JobsOptions = {
  attempts: 4,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: { age: 3600, count: 2000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

let queues: { discovery: Queue; scoring: Queue; rescore: Queue } | null = null;

export function getQueues() {
  if (!queues) {
    const connection = createRedis();
    queues = {
      discovery: new Queue(QUEUE.discovery, { connection, defaultJobOptions: defaults }),
      scoring: new Queue(QUEUE.scoring, { connection, defaultJobOptions: defaults }),
      rescore: new Queue(QUEUE.rescore, { connection, defaultJobOptions: { ...defaults, attempts: 3 } }),
    };
  }
  return queues;
}

/**
 * Job ids make enqueueing idempotent: adding the same id twice while the first
 * job still exists is a no-op in BullMQ, so double-clicks, retries of the
 * enqueueing request, and overlapping rescore sweeps do not duplicate work.
 */
export const jobIds = {
  discovery: (campaignId: string, run: number) => `discover-${campaignId}-${run}`,
  score: (leadId: string, icpVersion: number) => `score-${leadId}-v${icpVersion}`,
  rescore: (orgId: string, icpVersion: number) => `rescore-${orgId}-v${icpVersion}`,
};

export async function enqueueDiscovery(data: DiscoveryJob, run = Date.now()) {
  await getQueues().discovery.add('discover', data, { jobId: jobIds.discovery(data.campaignId, run) });
}

export async function enqueueScoring(jobs: ScoringJob[], priority?: number) {
  if (!jobs.length) return;
  await getQueues().scoring.addBulk(
    jobs.map((data) => ({
      name: 'score',
      data,
      opts: {
        // A forced manual rescore must run even if an automatic one already completed.
        jobId: data.force ? `${jobIds.score(data.leadId, data.icpVersion)}-${Date.now()}` : jobIds.score(data.leadId, data.icpVersion),
        ...(priority ? { priority } : {}),
      },
    })),
  );
}

export async function enqueueRescore(data: RescoreJob) {
  await getQueues().rescore.add('rescore', data, { jobId: jobIds.rescore(data.organizationId, data.icpVersion) });
}

export async function closeQueues() {
  if (!queues) return;
  await Promise.all(Object.values(queues).map((q) => q.close()));
  queues = null;
}
