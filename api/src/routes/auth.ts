import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, unauthorized } from '../lib/errors';
import { auth, authenticate, signToken } from '../middleware/auth';

export const authRouter = Router();

// Brute-force protection on credential endpoints.
const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const email = z.string().trim().toLowerCase().email();

const registerSchema = z.object({
  organizationName: z.string().trim().min(2).max(100),
  name: z.string().trim().min(1).max(100),
  email,
  password,
});

const slugify = (s: string) =>
  `${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomBytes(3).toString('hex')}`;

// Compared against when the email is unknown, so both paths take a bcrypt-length time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export const publicUser = { id: true, email: true, name: true, role: true, isActive: true, createdAt: true } as const;

/** Self-service sign-up: creates a new isolated organization with the caller as ADMIN. */
authRouter.post('/register', credentialLimiter, async (req, res) => {
  const body = registerSchema.parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('Email already registered');
  const passwordHash = await bcrypt.hash(body.password, 10);
  const user = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({ data: { name: body.organizationName, slug: slugify(body.organizationName) } });
    await tx.idealCustomerProfile.create({
      data: { organizationId: org.id, targetCategories: [], targetLocations: [], keywords: [], excludedKeywords: [] },
    });
    return tx.user.create({
      data: { organizationId: org.id, email: body.email, name: body.name, passwordHash, role: 'ADMIN' },
    });
  });
  res.status(201).json({ token: signToken(user) });
});

authRouter.post('/login', credentialLimiter, async (req, res) => {
  const body = z.object({ email, password: z.string().min(1) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  // Same error for unknown email and wrong password (no account enumeration).
  const ok = user ? await bcrypt.compare(body.password, user.passwordHash) : await bcrypt.compare(body.password, DUMMY_HASH).then(() => false);
  if (!user || !ok) throw unauthorized('Invalid email or password');
  if (!user.isActive) throw unauthorized('Account disabled');
  res.json({ token: signToken(user) });
});

authRouter.get('/me', authenticate, async (req, res) => {
  const { userId } = auth(req);
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { ...publicUser, organization: { select: { id: true, name: true, slug: true } } },
  });
  res.json(user);
});
