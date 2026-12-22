/**
 * Idempotent demo seed: two isolated organizations, users of each role, an ICP,
 * a completed campaign with scored leads spread across the pipeline.
 * Leads are scored with the deterministic heuristic here (no API cost at boot);
 * new campaigns created in the UI go through the real queue + AI path.
 */
import bcrypt from 'bcryptjs';
import type { LeadStage, Prisma, Role } from '@prisma/client';
import { prisma } from './lib/prisma';
import { MockPlacesProvider } from './discovery/mockPlaces';
import { enrichPlace } from './discovery/enrich';
import { heuristicScore } from './ai/heuristic';
import { toScoringIcp } from './services/icp';

export const DEMO_PASSWORD = 'Password123!';

const ORGS: { name: string; slug: string; users: { email: string; name: string; role: Role }[]; icp: Prisma.IdealCustomerProfileUncheckedCreateWithoutOrganizationInput; campaign: { name: string; category: string; keywords: string[]; location: string } }[] = [
  {
    name: 'Acme Growth Agency',
    slug: 'acme',
    users: [
      { email: 'admin@acme.test', name: 'Alice Admin', role: 'ADMIN' },
      { email: 'manager@acme.test', name: 'Marco Manager', role: 'MANAGER' },
      { email: 'rep@acme.test', name: 'Riya Rep', role: 'SALES_REP' },
      { email: 'rep2@acme.test', name: 'Sam Seller', role: 'SALES_REP' },
    ],
    icp: {
      description: 'We build websites and run local SEO for independent dental clinics.',
      targetCategories: ['dentist', 'dental'],
      targetLocations: ['Austin'],
      keywords: ['family', 'clinic', 'smile', 'cosmetic'],
      excludedKeywords: ['franchise'],
      minRating: 4.0,
      minReviews: 25,
      requireWebsite: false,
    },
    campaign: { name: 'Austin dental clinics', category: 'dentist', keywords: ['family'], location: 'Austin' },
  },
  {
    name: 'Globex Solutions',
    slug: 'globex',
    users: [
      { email: 'admin@globex.test', name: 'Gina Globex', role: 'ADMIN' },
      { email: 'rep@globex.test', name: 'Gus Rep', role: 'SALES_REP' },
    ],
    icp: {
      description: 'POS and online ordering software for restaurants and cafes.',
      targetCategories: ['restaurant', 'cafe', 'coffee'],
      targetLocations: ['Seattle'],
      keywords: ['bistro', 'kitchen', 'house'],
      excludedKeywords: [],
      minRating: 4.2,
      minReviews: 50,
      requireWebsite: true,
    },
    campaign: { name: 'Seattle coffee shops', category: 'coffee shop', keywords: [], location: 'Seattle' },
  },
];

const STAGE_SPREAD: LeadStage[] = ['NEW', 'NEW', 'NEW', 'CONTACTED', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];

async function seedOrg(def: (typeof ORGS)[number]) {
  if (await prisma.organization.findUnique({ where: { slug: def.slug } })) {
    console.log(`seed: "${def.name}" already present, skipping`);
    return;
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const org = await prisma.organization.create({ data: { name: def.name, slug: def.slug } });
  const users = [];
  for (const u of def.users) users.push(await prisma.user.create({ data: { ...u, passwordHash, organizationId: org.id } }));
  const icp = await prisma.idealCustomerProfile.create({ data: { ...def.icp, organizationId: org.id } });
  const admin = users[0]!;
  const reps = users.filter((u) => u.role !== 'ADMIN');

  const startedAt = new Date(Date.now() - 6 * 24 * 3600 * 1000);
  const campaign = await prisma.campaign.create({
    data: { ...def.campaign, organizationId: org.id, createdById: admin.id, maxResults: 40, status: 'COMPLETED', startedAt, completedAt: startedAt },
  });

  const provider = new MockPlacesProvider();
  const query = `${[def.campaign.category, ...def.campaign.keywords].join(' ')} in ${def.campaign.location}`;
  const places = [...(await provider.searchText(query)).places, ...(await provider.searchText(query, '20')).places];

  let created = 0;
  for (const [i, place] of places.entries()) {
    const lead = await enrichPlace(place, { fetchWebsite: false });
    const dupe = await prisma.lead.findFirst({
      where: { organizationId: org.id, OR: [{ dedupeKey: lead.dedupeKey }, ...(lead.domain ? [{ domain: lead.domain }] : []), ...(lead.normalizedPhone ? [{ normalizedPhone: lead.normalizedPhone }] : [])] },
    });
    if (dupe) continue;
    const s = heuristicScore(lead, toScoringIcp(icp));
    const stage = STAGE_SPREAD[i % STAGE_SPREAD.length]!;
    const createdAt = new Date(startedAt.getTime() + (i % 6) * 24 * 3600 * 1000);
    const assignee = stage === 'NEW' && i % 2 ? null : reps[i % reps.length];
    const row = await prisma.lead.create({
      data: {
        ...lead, organizationId: org.id, campaignId: campaign.id, source: provider.name, stage, createdAt,
        assignedToId: assignee?.id ?? null,
        score: s.score, scoreTier: s.tier, scoreReasoning: s.reasoning, scoreFactors: s.factors as unknown as Prisma.InputJsonValue,
        scoreProvider: s.provider, scoreStatus: 'SCORED', scoredIcpVersion: icp.version, scoredAt: createdAt,
      },
    });
    created++;
    await prisma.activity.createMany({
      data: [
        { organizationId: org.id, leadId: row.id, campaignId: campaign.id, type: 'lead.discovered', message: `Discovered by "${campaign.name}"`, createdAt },
        { organizationId: org.id, leadId: row.id, type: 'lead.scored', message: `AI scored lead ${s.score}/100 (${s.tier})`, createdAt },
        ...(stage !== 'NEW' ? [{ organizationId: org.id, leadId: row.id, actorId: assignee?.id ?? admin.id, type: 'lead.stage', message: `Stage changed NEW → ${stage}`, createdAt }] : []),
      ],
    });
    if (i % 4 === 0) {
      await prisma.note.create({
        data: { organizationId: org.id, leadId: row.id, authorId: (assignee ?? admin).id, body: i % 8 === 0 ? 'Spoke to the office manager — interested, asked for pricing by email.' : 'Left a voicemail. Try again Thursday morning.', createdAt },
      });
    }
  }
  await prisma.campaign.update({ where: { id: campaign.id }, data: { totalFound: places.length, newLeads: created, duplicates: places.length - created } });
  await prisma.activity.create({ data: { organizationId: org.id, campaignId: campaign.id, actorId: admin.id, type: 'campaign.completed', message: `Campaign "${campaign.name}" completed: ${created} new leads`, createdAt: startedAt } });
  console.log(`seed: created "${def.name}" with ${users.length} users and ${created} leads`);
}

async function main() {
  for (const org of ORGS) await seedOrg(org);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
