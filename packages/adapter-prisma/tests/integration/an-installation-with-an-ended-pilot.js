// One installation in PostgreSQL as this adapter keeps it: a pilot with its
// subscriber and its subscription that ended — or the subscription a test
// hands in — and the repositories the platform's own services are run over.

import assert from 'node:assert/strict';

import {
    PrismaBundleRepository,
    PrismaInstallationMarkRepository,
    PrismaSubscriberLedgerRepository,
    PrismaSubscriberRepository,
    PrismaSubscriptionBundleRepository,
    PrismaSubscriptionContractRepository,
    PrismaSubscriptionEndRepository,
    PrismaSubscriptionNoticeRepository,
    PrismaSubscriptionRepository,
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

/**
 * The pilot with its subscriber and its subscription that ended — or with
 * `subscription` — written to the empty database `prisma` reaches.
 */
export async function anInstallation(prisma, subscription = THE_PILOTS_SUBSCRIPTION) {
    const { tenantId } = subscription;
    const subscribers = new PrismaSubscriberRepository(prisma);
    assert.ok(await subscribers.createForTenant({ tenantId, legalName: 'Fahrschule Weber' }));
    await prisma.planVersion.create({ data: THE_VERSION_ON_SALE });
    await prisma.subscription.create({ data: subscription });
    return {
        subscribers,
        writes: new PrismaTenantSubscriptionWriteAdapter(prisma),
        takeTheMarkOff: () =>
            prisma.subscription.update({ where: { tenantId }, data: { isPilot: false } }),
        updates: (columns) => prisma.subscription.update({ where: { tenantId }, data: columns }),
        ports: {
            holds: new PrismaTenantAccessHoldRepository(prisma),
            ends: new PrismaSubscriptionEndRepository(prisma),
            records: new PrismaTenantDeletionRepository(prisma),
            notices: new PrismaSubscriptionNoticeRepository(prisma),
            marks: new PrismaInstallationMarkRepository(prisma),
            contracts: new PrismaSubscriptionContractRepository(prisma),
            transactions: new PrismaTransactionRunner(prisma),
            subscriptions: new PrismaSubscriptionUsageAdapter(prisma),
            ledger: new PrismaSubscriberLedgerRepository(prisma),
            lockedSubscriptions: new PrismaSubscriptionRepository(prisma),
            bookings: new PrismaSubscriptionBundleRepository(prisma),
            bundles: new PrismaBundleRepository(prisma),
        },
    };
}
