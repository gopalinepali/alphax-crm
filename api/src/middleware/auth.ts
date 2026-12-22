import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../lib/errors';

export interface AuthContext {
  userId: string;
  orgId: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface TokenPayload {
  sub: string;
  org: string;
  role: Role;
}

export function signToken(user: { id: string; organizationId: string; role: Role }): string {
  const payload: TokenPayload = { sub: user.id, org: user.organizationId, role: user.role };
  return jwt.sign(payload, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Verifies the JWT, then re-reads the user so that deactivation and role
 * changes take effect immediately rather than when the token expires.
 * The tenant id comes from the database row, never from client input.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(unauthorized());
  let payload: TokenPayload;
  try {
    payload = jwt.verify(header.slice(7), config.JWT_SECRET) as TokenPayload;
  } catch {
    return next(unauthorized('Invalid or expired token'));
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, organizationId: true, role: true, isActive: true },
  });
  if (!user || !user.isActive || user.organizationId !== payload.org) {
    return next(unauthorized('Account disabled or not found'));
  }
  req.auth = { userId: user.id, orgId: user.organizationId, role: user.role };
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!roles.includes(req.auth.role)) return next(forbidden('Insufficient role'));
    next();
  };
}

/** Typed accessor for handlers mounted behind `authenticate`. */
export function auth(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}
