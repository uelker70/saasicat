// A held pilot coming back at the moment its deletion could begin
// (`SC-CANC-039`), against PostgreSQL, through this adapter: the platform's own
// services over its repositories, the application's subscription row among
// them. In memory a lock is whatever the fake says it is, and a read on the
// transaction sees what every other read sees; that the row is held until the
// transaction ends, and that whoever waited then reads the pilot another
// connection changed meanwhile, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { eq } from 'drizzle-orm';

import {
    DrizzleInstallationMarkRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionEndRepository,
    DrizzleSubscriptionNoticeRepository,
    DrizzleSubscriptionUsageAdapter,
    DrizzleTenantAccessHoldRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTenantSubscriptionWrite,
    DrizzleTransactionRunner,
    saasicatSchema,
} from '../../dist/index.js';
import {
    THE_PILOTS_SUBSCRIPTION,
    THE_VERSION_ON_SALE,
    assertADeletionFirstRefusesTheReturn,
    assertAMarkTakenOffMeanwhileRefusesTheReturn,
    assertAReturnFirstKeepsTheTenant,
} from '../../../nest/tests/helpers/a-return-beside-a-deletion.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { planVersions, subscriptions } = saasicatSchema;
const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

/** The pilot with its subscriber and its subscription that ended, over an empty database. */
async function anInstallation() {
    const { tenantId } = THE_PILOTS_SUBSCRIPTION;
    const updatedAt = new Date();
    const subscribers = new DrizzleSubscriberRepository(db);
    assert.ok(await subscribers.createForTenant({ tenantId, legalName: 'Fahrschule Weber' }));
    await db.insert(planVersions).values({ ...THE_VERSION_ON_SALE, updatedAt });
    await db.insert(subscriptions).values({ ...THE_PILOTS_SUBSCRIPTION, updatedAt });
    return {
        subscribers,
        writes: new DrizzleTenantSubscriptionWrite(db),
        takeTheMarkOff: () =>
            db
                .update(subscriptions)
                .set({ isPilot: false })
                .where(eq(subscriptions.tenantId, tenantId)),
        ports: {
            holds: new DrizzleTenantAccessHoldRepository(db),
            ends: new DrizzleSubscriptionEndRepository(db),
            records: new DrizzleTenantDeletionRepository(db),
            notices: new DrizzleSubscriptionNoticeRepository(db),
            marks: new DrizzleInstallationMarkRepository(db),
            contracts: new DrizzleSubscriptionContractRepository(db),
            transactions: new DrizzleTransactionRunner(db),
            subscriptions: new DrizzleSubscriptionUsageAdapter(db),
        },
    };
}

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a held pilot coming back at the moment its deletion could begin, against PostgreSQL', () => {
    beforeEach(() =>
        // Everything the cases write names the tenant, its subscriber or the
        // version on sale.
        pool.query(
            'TRUNCATE tenant_access_holds, subscription_ends, subscription_end_announcements, ' +
                'subscribers, installation_marks, subscription_notices, subscriptions, ' +
                'plan_versions CASCADE',
        ),
    );

    test('the deletion first: the return waits for it and is refused, as the tenant is being deleted', async () =>
        assertADeletionFirstRefusesTheReturn(await anInstallation()));

    test('the return first: the deletion waits for it and begins nothing, and the tenant is back', async () =>
        assertAReturnFirstKeepsTheTenant(await anInstallation()));

    test('the mark taken off while it waits: the return reads the pilot once it has the lock, and is refused', async () =>
        assertAMarkTakenOffMeanwhileRefusesTheReturn(await anInstallation()));
});
