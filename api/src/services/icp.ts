import type { IdealCustomerProfile } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { IcpForScoring } from '../ai/types';

export async function getOrCreateIcp(organizationId: string): Promise<IdealCustomerProfile> {
  return prisma.idealCustomerProfile.upsert({
    where: { organizationId },
    create: { organizationId, targetCategories: [], targetLocations: [], keywords: [], excludedKeywords: [] },
    update: {},
  });
}

export const toScoringIcp = (icp: IdealCustomerProfile): IcpForScoring => ({
  description: icp.description,
  targetCategories: icp.targetCategories,
  targetLocations: icp.targetLocations,
  keywords: icp.keywords,
  excludedKeywords: icp.excludedKeywords,
  minRating: icp.minRating,
  minReviews: icp.minReviews,
  requireWebsite: icp.requireWebsite,
  version: icp.version,
});
