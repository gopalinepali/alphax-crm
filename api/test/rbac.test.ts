import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { requireRole } from '../src/middleware/auth';
import { HttpError } from '../src/lib/errors';

const run = (role: 'ADMIN' | 'MANAGER' | 'SALES_REP' | undefined, allowed: ('ADMIN' | 'MANAGER' | 'SALES_REP')[]) => {
  const next = vi.fn();
  const req = { auth: role ? { userId: 'u', orgId: 'o', role } : undefined } as unknown as Request;
  requireRole(...allowed)(req, {} as Response, next);
  return next.mock.calls[0]?.[0] as HttpError | undefined;
};

describe('requireRole', () => {
  it('allows listed roles', () => {
    expect(run('ADMIN', ['ADMIN', 'MANAGER'])).toBeUndefined();
    expect(run('MANAGER', ['ADMIN', 'MANAGER'])).toBeUndefined();
  });
  it('rejects other roles with 403', () => {
    expect(run('SALES_REP', ['ADMIN', 'MANAGER'])?.status).toBe(403);
  });
  it('rejects unauthenticated requests with 401', () => {
    expect(run(undefined, ['ADMIN'])?.status).toBe(401);
  });
});
