import { createApp } from './app';
import { config, aiEnabled, placesEnabled } from './config';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { closeQueues } from './queues';
import { closeRedis } from './lib/redis';

if (config.NODE_ENV === 'production' && config.JWT_SECRET.startsWith('dev-only')) {
  logger.warn('JWT_SECRET is the development default; set a strong secret for real deployments');
}

const server = createApp().listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, ai: aiEnabled() ? 'openai' : 'heuristic', places: placesEnabled() ? 'google' : 'mock' },
    'API listening',
  );
});

async function shutdown() {
  server.close();
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
