// One installation in PostgreSQL as this adapter keeps it: a pilot with its
// subscriber and its subscription that ended, and the repositories the
// platform's own services are run over.

import assert from 'node:assert/strict';

import {
    PrismaInstallationMarkRepository,
    PrismaSubscriberRepository,
    PrismaSubscriptionContractRepository,
    PrismaSubscriptionEndRepository,
    PrismaSubscriptionNoticeRepository,
    PrismaSubscriptionUsageAdapter,
    PrismaTenantAccessHoldRepository,
    PrismaTenantDeletionRepository,
    PrismaTenantSubscriptionWriteAdapter,
    PrismaTransactionRunner,
} from '../../dist/index.js';
import {
    THE_PILOTS_SUBSCRIPTION,
    THE_VERSION_ON_SALE,
} from '../../../nest/tests/helpers/a-return-beside-a-deletion.js';

/** The pilot with its subscriber and its subscription that ended, written to the empty database `prisma` reaches. */
export async function anInstallation(prisma) {
    const { tenantId } = THE_PILOTS_SUBSCRIPTION;
    const subscribers = new PrismaSubscriberRepository(prisma);
    assert.ok(await subscribers.createForTenant({ tenantId, legalName: 'Fahrschule Weber' }));
    await prisma.planVersion.create({ data: THE_VERSION_ON_SALE });
    await prisma.subscription.create({ data: THE_PILOTS_SUBSCRIPTION });
    return {
        subscribers,
        writes: new PrismaTenantSubscriptionWriteAdapter(prisma),
        takeTheMarkOff: () =>
            prisma.subscription.update({ where: { tenantId }, data: { isPilot: false } }),
        ports: {
            holds: new PrismaTenantAccessHoldRepository(prisma),
            ends: new PrismaSubscriptionEndRepository(prisma),
            records: new PrismaTenantDeletionRepository(prisma),
            notices: new PrismaSubscriptionNoticeRepository(prisma),
            marks: new PrismaInstallationMarkRepository(prisma),
            contracts: new PrismaSubscriptionContractRepository(prisma),
            transactions: new PrismaTransactionRunner(prisma),
            subscriptions: new PrismaSubscriptionUsageAdapter(prisma),
        },
    };
}
