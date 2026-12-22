import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { config, aiEnabled, placesEnabled } from './config';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { authenticate } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/error';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';
import { icpRouter } from './routes/icp';
import { campaignsRouter } from './routes/campaigns';
import { leadsRouter } from './routes/leads';
import { dashboardRouter } from './routes/dashboard';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN.split(',').map((s) => s.trim()) }));
  app.use(express.json({ limit: '200kb' }));
  if (config.NODE_ENV !== 'test') app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' } }));

  app.get('/api/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, ai: aiEnabled() ? `openai:${config.OPENAI_MODEL}` : 'heuristic', places: placesEnabled() ? 'google' : 'mock' });
  });

  app.use('/api/auth', authRouter);

  // Everything below requires a valid token; the tenant is taken from it.
  const api = express.Router();
  api.use(authenticate);
  api.use(
    rateLimit({ windowMs: 60_000, limit: config.NODE_ENV === 'test' ? 10_000 : 600, keyGenerator: (req) => req.auth?.userId ?? req.ip ?? 'anon' }),
  );
  api.use('/users', usersRouter);
  api.use('/icp', icpRouter);
  api.use('/campaigns', campaignsRouter);
  api.use('/leads', leadsRouter);
  api.use('/dashboard', dashboardRouter);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
