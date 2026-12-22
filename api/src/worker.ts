import { UnrecoverableError, Worker, type Job } from 'bullmq';
import { config, aiEnabled, placesEnabled } from './config';
import { createRedis, closeRedis } from './lib/redis';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { QUEUE, closeQueues, type DiscoveryJob, type RescoreJob, type ScoringJob } from './queues';
import { markDiscoveryFailed, NonRetryableError, processDiscovery } from './jobs/discovery';
import { markScoringFailed, processRescore, processScoring } from './jobs/scoring';

/** Converts our non-retryable errors into BullMQ's, so the job is not retried. */
const wrap =
  <T>(fn: (job: Job<T>) => Promise<unknown>) =>
  async (job: Job<T>) => {
    try {
      return await fn(job);
    } catch (err) {
      if (err instanceof NonRetryableError) throw new UnrecoverableError(err.message);
      throw err;
    }
  };

const discovery = new Worker<DiscoveryJob>(QUEUE.discovery, wrap(processDiscovery), {
  connection: createRedis(),
  concurrency: config.DISCOVERY_CONCURRENCY,
});
const scoring = new Worker<ScoringJob>(QUEUE.scoring, wrap(processScoring), {
  connection: createRedis(),
  concurrency: config.SCORING_CONCURRENCY,
});
const rescore = new Worker<RescoreJob>(QUEUE.rescore, wrap(processRescore), { connection: createRedis(), concurrency: 1 });
const workers = [discovery, scoring, rescore];

discovery.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, err: err.message }, 'Discovery job failed');
  void markDiscoveryFailed(job, err instanceof UnrecoverableError ? new NonRetryableError(err.message) : err);
});
scoring.on('failed', (job, err) => {
  logger.warn({ jobId: job?.id, err: err.message, attempts: job?.attemptsMade }, 'Scoring job failed');
  void markScoringFailed(job);
});
for (const w of workers) {
  w.on('error', (err) => logger.error({ err: err.message, queue: w.name }, 'Worker error'));
}

logger.info(
  { ai: aiEnabled() ? `openai:${config.OPENAI_MODEL}` : 'heuristic (no OPENAI_API_KEY)', places: placesEnabled() ? 'google' : 'mock' },
  'Workers started',
);

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down workers (finishing in-flight jobs)');
  await Promise.all(workers.map((w) => w.close()));
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
