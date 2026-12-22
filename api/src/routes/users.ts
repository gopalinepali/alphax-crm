import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { badRequest, conflict, notFound } from '../lib/errors';
import { auth, requireRole } from '../middleware/auth';
import { publicUser } from './auth';

export const usersRouter = Router();

const roleEnum = z.enum(['ADMIN', 'MANAGER', 'SALES_REP']);

usersRouter.get('/', async (req, res) => {
  const { orgId } = auth(req);
  const users = await prisma.user.findMany({
    where: { organizationId: orgId },
    select: { ...publicUser, _count: { select: { assignedLeads: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json(users);
});

usersRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const { orgId } = auth(req);
  const body = z
    .object({
      name: z.string().trim().min(1).max(100),
      email: z.string().trim().toLowerCase().email(),
      password: z.string().min(8).max(128),
      role: roleEnum.default('SALES_REP'),
    })
    .parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('Email already in use');
  const user = await prisma.user.create({
    data: { organizationId: orgId, email: body.email, name: body.name, role: body.role, passwordHash: await bcrypt.hash(body.password, 10) },
    select: publicUser,
  });
  res.status(201).json(user);
});

usersRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  const { orgId, userId } = auth(req);
  const body = z
    .object({ name: z.string().trim().min(1).max(100).optional(), role: roleEnum.optional(), isActive: z.boolean().optional() })
    .parse(req.body);
  const target = await prisma.user.findFirst({ where: { id: String(req.params.id), organizationId: orgId } });
  if (!target) throw notFound('User');
  if (target.id === userId && (body.role && body.role !== 'ADMIN' || body.isActive === false)) {
    throw badRequest('You cannot demote or deactivate yourself');
  }
  // Never leave an organization without an active admin.
  if (target.role === 'ADMIN' && ((body.role && body.role !== 'ADMIN') || body.isActive === false)) {
    const admins = await prisma.user.count({ where: { organizationId: orgId, role: 'ADMIN', isActive: true } });
    if (admins <= 1) throw badRequest('Organization must keep at least one active admin');
  }
  const user = await prisma.user.update({ where: { id: target.id }, data: body, select: publicUser });
  if (body.isActive === false) {
    await prisma.lead.updateMany({ where: { organizationId: orgId, assignedToId: target.id }, data: { assignedToId: null } });
  }
  res.json(user);
});
