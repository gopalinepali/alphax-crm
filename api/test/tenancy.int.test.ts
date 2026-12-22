/**
 * Integration tests against a real PostgreSQL: tenant isolation, RBAC and
 * race-safe de-duplication. These are the properties a unit test cannot prove.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { insertLeadIfNew } from '../src/jobs/discovery';
import { enrichPlace } from '../src/discovery/enrich';

const app = createApp();
const tag = randomBytes(4).toString('hex');
const orgIds: string[] = [];

async function register(name: string) {
  const email = `${name}-${tag}@test.local`;
  const res = await request(app).post('/api/auth/register').send({ organizationName: `${name} ${tag}`, name, email, password: 'Password123!' });
  expect(res.status).toBe(201);
  const me = await request(app).get('/api/auth/me').set('authorization', `Bearer ${res.body.token}`);
  orgIds.push(me.body.organization.id);
  return { token: res.body.token as string, orgId: me.body.organization.id as string, userId: me.body.id as string };
}

let A: Awaited<ReturnType<typeof register>>;
let B: Awaited<ReturnType<typeof register>>;
let leadA: string;

beforeAll(async () => {
  A = await register('alpha');
  B = await register('beta');
  const lead = await prisma.lead.create({ data: { organizationId: A.orgId, dedupeKey: `place:${tag}`, name: 'Alpha Secret Lead' } });
  leadA = lead.id;
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

const as = (t: { token: string }) => ({ authorization: `Bearer ${t.token}` });

describe('tenant isolation', () => {
  it('owner can read their lead', async () => {
    const res = await request(app).get(`/api/leads/${leadA}`).set(as(A));
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Alpha Secret Lead');
  });

  it('another tenant gets 404 (not 403, so existence is not leaked)', async () => {
    expect((await request(app).get(`/api/leads/${leadA}`).set(as(B))).status).toBe(404);
    expect((await request(app).patch(`/api/leads/${leadA}`).set(as(B)).send({ stage: 'WON' })).status).toBe(404);
    expect((await request(app).post(`/api/leads/${leadA}/notes`).set(as(B)).send({ body: 'hi' })).status).toBe(404);
  });

  it("another tenant's list and search never include the lead", async () => {
    const res = await request(app).get('/api/leads?search=Alpha%20Secret').set(as(B));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('bulk update ignores ids from another tenant', async () => {
    const res = await request(app).post('/api/leads/bulk').set(as(B)).send({ ids: [leadA], stage: 'LOST' });
    expect(res.body.updated).toBe(0);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadA } });
    expect(lead.stage).toBe('NEW');
    expect(await prisma.activity.count({ where: { leadId: leadA, organizationId: B.orgId } })).toBe(0);
  });

  it('cannot assign a lead to a user from another tenant', async () => {
    const res = await request(app).patch(`/api/leads/${leadA}`).set(as(A)).send({ assignedToId: B.userId });
    expect(res.status).toBe(400);
  });

  it('rejects requests without a valid token', async () => {
    expect((await request(app).get('/api/leads')).status).toBe(401);
    expect((await request(app).get('/api/leads').set('authorization', 'Bearer nope')).status).toBe(401);
  });
});

describe('role-based access', () => {
  let rep: { token: string; userId: string };
  beforeAll(async () => {
    const email = `rep-${tag}@test.local`;
    const created = await request(app).post('/api/users').set(as(A)).send({ name: 'Rep', email, password: 'Password123!', role: 'SALES_REP' });
    expect(created.status).toBe(201);
    const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
    rep = { token: login.body.token, userId: created.body.id };
  });

  it('sales reps cannot create campaigns, users or change the ICP', async () => {
    expect((await request(app).post('/api/campaigns').set(as(rep)).send({ name: 'x', category: 'cafe', location: 'Paris' })).status).toBe(403);
    expect((await request(app).post('/api/users').set(as(rep)).send({ name: 'x', email: `x-${tag}@t.local`, password: 'Password123!' })).status).toBe(403);
    expect((await request(app).put('/api/icp').set(as(rep)).send({})).status).toBe(403);
  });

  it('a rep can claim an unassigned lead but not reassign it to someone else', async () => {
    const claim = await request(app).patch(`/api/leads/${leadA}`).set(as(rep)).send({ assignedToId: rep.userId });
    expect(claim.status).toBe(200);
    const steal = await request(app).patch(`/api/leads/${leadA}`).set(as(rep)).send({ assignedToId: A.userId });
    expect(steal.status).toBe(403);
  });

  it('deactivated users are locked out immediately', async () => {
    await request(app).patch(`/api/users/${rep.userId}`).set(as(A)).send({ isActive: false });
    expect((await request(app).get('/api/leads').set(as(rep))).status).toBe(401);
  });
});

describe('duplicate handling', () => {
  it('concurrent inserts of the same business create exactly one lead', async () => {
    const campaign = await prisma.campaign.create({ data: { organizationId: A.orgId, name: 'c', category: 'cafe', location: 'X' } });
    const lead = await enrichPlace({ placeId: `race-${tag}`, name: 'Race Cafe', phone: '+1 555 000 1111' }, { fetchWebsite: false });
    const results = await Promise.all(Array.from({ length: 8 }, () => insertLeadIfNew(A.orgId, campaign.id, lead, 'test')));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('the same business under a different place id is caught by phone/domain', async () => {
    const campaign = await prisma.campaign.create({ data: { organizationId: A.orgId, name: 'c2', category: 'cafe', location: 'X' } });
    const other = await enrichPlace({ placeId: `race2-${tag}`, name: 'Race Cafe (2)', phone: '(555) 000-1111' }, { fetchWebsite: false });
    expect(await insertLeadIfNew(A.orgId, campaign.id, other, 'test')).toBeNull();
  });

  it('the same business is NOT a duplicate for a different tenant', async () => {
    const campaign = await prisma.campaign.create({ data: { organizationId: B.orgId, name: 'c', category: 'cafe', location: 'X' } });
    const lead = await enrichPlace({ placeId: `race-${tag}`, name: 'Race Cafe', phone: '+1 555 000 1111' }, { fetchWebsite: false });
    expect(await insertLeadIfNew(B.orgId, campaign.id, lead, 'test')).not.toBeNull();
  });
});
