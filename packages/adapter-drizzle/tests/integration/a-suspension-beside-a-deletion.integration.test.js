// The operator's suspension and the beginning of a tenant's deletion against
// PostgreSQL, through this adapter: the platform's own services over its
// repositories, the two held up at the lock on the reason the deletion begins
// on. In memory a lock is whatever the fake says it is; that the row is held
// until the transaction ends, and that the one who waited then reads what the
// other wrote, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    DrizzleInstallationMarkRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionEndRepository,
    DrizzleSubscriptionNoticeRepository,
    DrizzleTenantAccessHoldRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTransactionRunner,
} from '../../dist/index.js';
import {
    assertADeletionFirstRefusesTheSuspension,
    assertASuspensionFirstHoldsTheDeletion,
} from '../../../nest/tests/helpers/a-suspension-beside-a-deletion.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

/** The tenant `t1` with its subscriber, over an empty database. */
async function anInstallation() {
    const subscribers = new DrizzleSubscriberRepository(db);
    assert.ok(await subscribers.createForTenant({ tenantId: 't1', legalName: 'Autohaus GmbH' }));
    return {
        subscribers,
        ports: {
            holds: new DrizzleTenantAccessHoldRepository(db),
            ends: new DrizzleSubscriptionEndRepository(db),
            records: new DrizzleTenantDeletionRepository(db),
            notices: new DrizzleSubscriptionNoticeRepository(db),
            marks: new DrizzleInstallationMarkRepository(db),
            contracts: new DrizzleSubscriptionContractRepository(db),
            transactions: new DrizzleTransactionRunner(db),
            subscriptions: noPilots,
        },
    };
}

/** The application's subscriptions, each one of `t1` and no pilot. */
const noPilots = {
    listByIds: async (ids) =>
        ids.map((id) => ({ tenantId: 't1', subscription: { id, isPilot: false } })),
};

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a suspension at the moment the deletion begins, against PostgreSQL', () => {
    // Everything both cases write names the tenant or its subscriber.
    beforeEach(() =>
        pool.query(
            'TRUNCATE tenant_access_holds, subscription_ends, subscription_end_announcements, ' +
                'subscribers, installation_marks, subscription_notices CASCADE',
        ),
    );

    test('that comes first is found by the run, which waited for it and begins nothing', async () =>
        assertASuspensionFirstHoldsTheDeletion(await anInstallation()));

    test('that comes second waits for the beginning and is refused, and none is recorded', async () =>
        assertADeletionFirstRefusesTheSuspension(await anInstallation()));
});
