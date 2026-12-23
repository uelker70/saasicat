// One installation in PostgreSQL as this adapter keeps it: a pilot with its
// subscriber and its subscription that ended — or the subscription a test
// hands in — and the repositories the platform's own services are run over.

import assert from 'node:assert/strict';

import { eq } from 'drizzle-orm';

import {
    DrizzleBundleRepository,
    DrizzleInstallationMarkRepository,
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionBundleRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionEndRepository,
    DrizzleSubscriptionNoticeRepository,
    DrizzleSubscriptionRepository,
    DrizzleSubscriptionUsageAdapter,
    DrizzleTenantAccessHoldRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTenantSubscriptionWrite,
    DrizzleTransactionRunner,
    saasicatSchema,
} from '../../../dist/index.js';
import {
    THE_PILOTS_SUBSCRIPTION,
    THE_VERSION_ON_SALE,
} from '../../../../nest/tests/helpers/a-return-beside-a-deletion.js';

const { planVersions, subscriptions } = saasicatSchema;

/**
 * Empties every table an installation and what happens in it are written to:
 * every row of them names the tenant, its subscriber or the version on sale.
 */
export const emptied = (pool) =>
    pool.query(
        'TRUNCATE tenant_access_holds, subscription_ends, subscription_end_announcements, ' +
            'subscribers, installation_marks, subscription_notices, subscriptions, ' +
            'plan_versions CASCADE',
    );

/**
 * The pilot with its subscriber and its subscription that ended — or with
 * `subscription` — written to the empty database `db` reaches.
 */
export async function anInstallation(db, subscription = THE_PILOTS_SUBSCRIPTION) {
    const { tenantId } = subscription;
    const updatedAt = new Date();
    const subscribers = new DrizzleSubscriberRepository(db);
    assert.ok(await subscribers.createForTenant({ tenantId, legalName: 'Fahrschule Weber' }));
    await db.insert(planVersions).values({ ...THE_VERSION_ON_SALE, updatedAt });
    await db.insert(subscriptions).values({ ...subscription, updatedAt });
    const ofTheTenant = eq(subscriptions.tenantId, tenantId);
    return {
        subscribers,
        writes: new DrizzleTenantSubscriptionWrite(db),
        takeTheMarkOff: () => db.update(subscriptions).set({ isPilot: false }).where(ofTheTenant),
        updates: (columns) => db.update(subscriptions).set(columns).where(ofTheTenant),
        ports: {
            holds: new DrizzleTenantAccessHoldRepository(db),
            ends: new DrizzleSubscriptionEndRepository(db),
            records: new DrizzleTenantDeletionRepository(db),
            notices: new DrizzleSubscriptionNoticeRepository(db),
            marks: new DrizzleInstallationMarkRepository(db),
            contracts: new DrizzleSubscriptionContractRepository(db),
            transactions: new DrizzleTransactionRunner(db),
            subscriptions: new DrizzleSubscriptionUsageAdapter(db),
            ledger: new DrizzleSubscriberLedgerRepository(db),
            lockedSubscriptions: new DrizzleSubscriptionRepository(db),
            bookings: new DrizzleSubscriptionBundleRepository(db),
            bundles: new DrizzleBundleRepository(db),
        },
    };
}
