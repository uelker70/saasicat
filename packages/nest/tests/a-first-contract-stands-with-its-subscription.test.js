// The first contract of a subscription is written for the subscription as it
// stands when it is written: none for one that is over by then, and any other
// ends with it (`SC-SUB-063`). First through the routes, with what the account
// then asks; then at the moment an end and the contract meet, in memory here
// and against PostgreSQL through both adapters.

import { Logger } from '@nestjs/common';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { anInstallationInMemory } from './helpers/a-contract-ends-with-its-subscription.js';
import {
    ENDS_BY_ITS_START,
    assertAnEndWaitsForTheFirstContract,
    assertItEndsOnTheDayACancellationLands,
    assertItEndsWithAnEndAtOnce,
    assertItRunsOnWhereTheCancellationIsWithdrawn,
    assertNoneBesideTheContractOfAReturn,
    assertNoneForASubscriptionThatIsOver,
    assertTheSecondOfTwoSucceedsTheFirst,
} from './helpers/a-first-contract-beside-an-end.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';

const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
const DAYS = 86_400_000;

/** What the platform logs as an error while a test runs. */
const logged = [];
beforeEach((t) => {
    logged.length = 0;
    t.mock.method(Logger.prototype, 'error', (message) => logged.push(String(message)));
});
afterEach((t) => t.mock.restoreAll());

/**
 * The tenant on 16 November, on STANDARD at 49 a month, told that a feature is
 * withdrawn, so that it may end at once: with the contract it is on, or with
 * none, as one whose contract was never written.
 */
async function aTenantThatMayEnd(t, { underContract }) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, charged: underContract });
    if (!underContract) tenant.account.contracts.byId.clear();
    tenant.at(CHANGE);
    return endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE });
}

/** `work` once a change is committed, before the contract that follows it is asked for. */
function beforeItsContract(tenant, work) {
    const { freeze } = tenant;
    const freezeOnPlanChange = freeze.freezeOnPlanChange.bind(freeze);
    freeze.freezeOnPlanChange = async (...args) => {
        freeze.freezeOnPlanChange = freezeOnPlanChange;
        await work();
        return freezeOnPlanChange(...args);
    };
}

/** The tenant's contracts, each as `[from, until, status, its lines]`. */
const contractsKept = ({ account }) =>
    [...account.contracts.byId.values()].map((contract) => [
        contract.effectiveFrom.toISOString(),
        contract.effectiveUntil?.toISOString() ?? null,
        contract.status,
        contract.lineItems.map(({ sourceKey }) => sourceKey),
    ]);

const AT_THE_CHANGE = CHANGE.toISOString();
const STANDARD_ALONE = [NOVEMBER.toISOString(), AT_THE_CHANGE, 'terminated', ['STANDARD']];
const WITH_THE_ADD_ON = ['STANDARD', 'WAREHOUSE'];

// @requirement SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over
describe('an add-on is booked and the subscription ended at once, its contract still to be written', () => {
    test('at the same moment, under the contract it is on: that contract is the last, nothing is charged after it, and nothing is logged', async (t) => {
        const tenant = await aTenantThatMayEnd(t, { underContract: true });
        beforeItsContract(tenant, tenant.endsIt);

        await tenant.book(WAREHOUSE);

        assert.deepEqual(contractsKept(tenant), [STANDARD_ALONE]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [24.5, 0, 0]);
        assert.deepEqual(logged, []);
    });

    test('at the same moment, under no contract: none is written, and nothing is charged', async (t) => {
        const tenant = await aTenantThatMayEnd(t, { underContract: false });
        beforeItsContract(tenant, tenant.endsIt);

        await tenant.book(WAREHOUSE);

        assert.deepEqual(contractsKept(tenant), []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [0, 0, 0]);
        assert.deepEqual(logged, []);
    });

    for (const underContract of [true, false]) {
        const under = underContract ? 'under the contract it is on' : 'under no contract';
        test(`three days later, ${under}: the time it was used is charged as where the contract came first`, async (t) => {
            const ends = async (tenant) => {
                t.mock.timers.tick(3 * DAYS);
                await tenant.endsIt();
            };
            const contractLast = await aTenantThatMayEnd(t, { underContract });
            beforeItsContract(contractLast, () => ends(contractLast));
            await contractLast.book(WAREHOUSE);
            const asked = await contractLast.chargedBy(MONTHS);
            t.mock.timers.reset();

            const contractFirst = await aTenantThatMayEnd(t, { underContract });
            await contractFirst.book(WAREHOUSE);
            await ends(contractFirst);

            // 49 and 2.50 less twelve of thirty days of each: 29.40 and 0.50.
            assert.deepEqual(asked, [29.9, 0, 0]);
            assert.deepEqual(await contractFirst.chargedBy(MONTHS), asked);
            const until = new Date(CHANGE.getTime() + 3 * DAYS).toISOString();
            const ofTheBooking = [AT_THE_CHANGE, until, 'terminated', WITH_THE_ADD_ON];
            assert.deepEqual(contractsKept(contractLast).at(-1), ofTheBooking);
            // The one before ends as this one begins, though it had ended later by then.
            assert.deepEqual(contractsKept(contractFirst), contractsKept(contractLast));
            assert.deepEqual(logged, []);
        });
    }

    test('a change of plan in its place is refused, the subscription having moved, and writes no contract', async (t) => {
        const tenant = await aTenantThatMayEnd(t, { underContract: true });
        tenant.beforeTheLock(async () => {
            tenant.beforeTheLock(null);
            await tenant.endsIt();
        });

        await assert.rejects(tenant.change('BUSINESS'), (error) => {
            assert.equal(error.getResponse().code, 'SUBSCRIPTION_CHANGED');
            return true;
        });

        assert.deepEqual(contractsKept(tenant), [STANDARD_ALONE]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [24.5, 0, 0]);
    });

    test('a cancellation for 1 December in its place: the contract of the booking ends on that day, and so does what is charged', async (t) => {
        const tenant = await aTenantThatMayEnd(t, { underContract: false });
        beforeItsContract(tenant, async () => {
            Object.assign(tenant.account.subscription, {
                canceledAt: CHANGE,
                canceledEffectiveAt: DECEMBER,
            });
        });

        await tenant.book(WAREHOUSE);

        assert.deepEqual(contractsKept(tenant), [
            [AT_THE_CHANGE, DECEMBER.toISOString(), 'active', WITH_THE_ADD_ON],
        ]);
        assert.deepEqual((await tenant.chargedBy(MONTHS)).slice(1), [0, 0]);
        assert.deepEqual(logged, []);
    });
});

/** The freeze of `tenant` asked for its first contract from `CHANGE`, by a caller that read `endsAt`. */
const asksForTheFirst = ({ freeze }, endsAt) =>
    freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', CHANGE, endsAt);

// @requirement SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over
describe('where a first contract ends, by what its caller read and what the subscription records', () => {
    const SOONER = new Date('2026-11-20T00:00:00.000Z');

    for (const [what, recorded, named, until] of [
        ['neither knows an end', null, null, null],
        ['the caller named the end recorded', DECEMBER, DECEMBER, DECEMBER],
        ['the caller read none, and one is recorded', DECEMBER, null, DECEMBER],
        ['the caller read an earlier one', DECEMBER, SOONER, DECEMBER],
        ['the caller read a later one', SOONER, DECEMBER, SOONER],
        ['the caller names one the subscription does not record', null, DECEMBER, DECEMBER],
    ]) {
        test(`${what}: ${until?.toISOString().slice(0, 10) ?? 'it runs on'}`, async (t) => {
            const tenant = await aTenantThatMayEnd(t, { underContract: false });
            const { subscription } = tenant.account;
            if (recorded) {
                Object.assign(subscription, { canceledAt: CHANGE, canceledEffectiveAt: recorded });
            }

            await asksForTheFirst(tenant, named);

            assert.deepEqual(contractsKept(tenant), [
                [AT_THE_CHANGE, until?.toISOString() ?? null, 'active', ['STANDARD']],
            ]);
        });
    }

    for (const [what, columns] of [
        [
            'ended, whatever end its caller names',
            { canceledAt: CHANGE, canceledEffectiveAt: CHANGE },
        ],
        ['cancelled in the one column older rows carry', { canceledAt: CHANGE }],
        ['that stands cancelled without a date', { status: 'CANCELED' }],
    ]) {
        test(`a subscription ${what}: refused, and nothing is written`, async (t) => {
            const tenant = await aTenantThatMayEnd(t, { underContract: false });
            Object.assign(tenant.account.subscription, columns);

            await assert.rejects(asksForTheFirst(tenant, JANUARY), (error) => {
                assert.equal(error.getStatus(), 409);
                const { code, params } = error.getResponse();
                assert.equal(code, 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED');
                assert.deepEqual(params, { tenantId: 't1', at: AT_THE_CHANGE });
                return true;
            });

            assert.deepEqual(contractsKept(tenant), []);
        });
    }

    test('asked for twice, as a call that is repeated does: one contract', async (t) => {
        const tenant = await aTenantThatMayEnd(t, { underContract: false });

        await asksForTheFirst(tenant, null);
        await asksForTheFirst(tenant, null).catch(() => {});

        assert.equal(contractsKept(tenant).length, 1);
    });
});

// @requirement SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over
describe('a first contract and an end at the same moment', () => {
    for (const [when, earlier] of Object.entries(ENDS_BY_ITS_START)) {
        test(`the subscription ended ${when} its start, once it was composed: none is written`, () =>
            assertNoneForASubscriptionThatIsOver(anInstallationInMemory(), earlier));
    }

    test('the subscription ended a moment after its start: it is written with that end', () =>
        assertItEndsWithAnEndAtOnce(anInstallationInMemory()));

    test('the subscription was cancelled for a later day once it was composed: it ends on that day', () =>
        assertItEndsOnTheDayACancellationLands(anInstallationInMemory()));

    test('the cancellation it was composed for is withdrawn: it runs on', () =>
        assertItRunsOnWhereTheCancellationIsWithdrawn(anInstallationInMemory()));

    test('it has the lock first: the end waits, and ends it', () =>
        assertAnEndWaitsForTheFirstContract(anInstallationInMemory()));

    test('two at once: the second waits and succeeds the first, and one runs', () =>
        assertTheSecondOfTwoSucceedsTheFirst(anInstallationInMemory()));

    test('the tenant came back meanwhile: none is written beside the contract of the return', () =>
        assertNoneBesideTheContractOfAReturn(anInstallationInMemory()));
});
