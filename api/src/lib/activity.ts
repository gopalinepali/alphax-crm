import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

type Tx = Prisma.TransactionClient | typeof prisma;

export async function logActivity(
  db: Tx,
  input: {
    organizationId: string;
    type: string;
    message: string;
    leadId?: string | null;
    campaignId?: string | null;
    actorId?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
) {
  await db.activity.create({ data: input });
}
