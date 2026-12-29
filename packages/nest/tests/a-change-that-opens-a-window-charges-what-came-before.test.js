// Whatever of the platform opens a new billing window charges first what the
// periods before it still owe. The journal finds a period again only from the
// window the subscription is in, so a month nobody has charged when the window
// moves is lost to the operator — and the tenant is charged the new period in
// full, where the page showed it less the unused rest of that month.
//
// The tenant is on STANDARD at 49 a month, charged for November. Its renewal
// job rolled the window into December and has not charged it yet, as one that
// charges a window only before it rolls it leaves every month; on 16 December
// the tenant changes its plan. Business costs 99 a month and 990 a year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger, UnprocessableEntityException } from '@nestjs/common';

import { aTenant, DECEMBER } from './helpers/a-tenant-changing-its-plan.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    ADMIN,
    aTenantThatEnded,
    contractsOf,
    endsOf,
    RETURN_AT,
    TENANT,
} from './helpers/subscription-return.js';

const IN_DECEMBER = utc('2026-12-16');

/** The tenant on 16 December, its month charged where `charged` says so. */
async function inItsSecondMonth(t, { charged = false, ...setup } = {}) {
    const tenant = await aTenant(t, { addOns: [], ...setup });
    Object.assign(tenant.account.subscription, {
        currentPeriodStart: DECEMBER,
        currentPeriodEnd: utc('2027-01-01'),
    });
    t.mock.timers.setTime(IN_DECEMBER.getTime());
    if (charged) await tenant.account.charge(new Date());
    return tenant;
}

/** What stands on the account: what for, from which day, and how much. */
const entriesOf = ({ account }) =>
    account.ledger.rows.map((charge) => [
        charge.origin,
        charge.periodStart.toISOString().slice(0, 10),
        charge.amountNet,
    ]);

/** The journal of `tenant` fails at every call until it is brought back up. */
function journalDown(t, tenant) {
    const calls = ['recordDueCharges', 'recordChargesBefore'].map((asked) =>
        t.mock.method(tenant.account.service, asked, async () => {
            throw new Error('the journal is down');
        }),
    );
    return { up: () => calls.forEach(({ mock }) => mock.restore()) };
}

/** How a tenant takes another plan at once: by a change, or by activating it. */
const WAYS = [
    ['a plan change', (tenant, ...chosen) => tenant.change(...chosen)],
    ['an activation', (tenant, ...chosen) => tenant.onboard(...chosen)],
];

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('a month nobody charged is charged before a change opens a window of its own', () => {
    for (const [what, take] of WAYS) {
        test(`${what} into a year leaves the account as if the month had been charged in time`, async (t) => {
            const late = await inItsSecondMonth(t);
            await take(late, 'BUSINESS', 'YEARLY');
            t.mock.timers.reset();
            const inTime = await inItsSecondMonth(t, { charged: true });
            await take(inTime, 'BUSINESS', 'YEARLY');

            // 990 less 16 of 31 days of the 49 paid for December.
            const expected = [
                ['activation', '2026-11-01', 49],
                ['renewal', '2026-12-01', 49],
                ['planChange', '2026-12-16', 964.71],
            ];
            assert.deepEqual(entriesOf(inTime), expected);
            assert.deepEqual(entriesOf(late), expected);
        });
    }

    test('the change costs what its preview showed', async (t) => {
        const tenant = await inItsSecondMonth(t);
        const shown = await tenant.preview('BUSINESS', 'YEARLY');

        await tenant.change('BUSINESS', 'YEARLY');

        const [, , charged] = entriesOf(tenant).at(-1);
        assert.equal(charged, shown.proration.prorataDeltaNet);
    });

    for (const [what, take] of WAYS) {
        test(`${what} that opens a window is refused where the journal fails, and nothing is written`, async (t) => {
            const tenant = await inItsSecondMonth(t);
            journalDown(t, tenant);

            await assert.rejects(take(tenant, 'BUSINESS', 'YEARLY'), /the journal is down/);

            const { plan, billingCycle, currentPeriodStart } = tenant.account.subscription;
            assert.deepEqual([plan, billingCycle], ['STANDARD', 'MONTHLY']);
            assert.deepEqual(currentPeriodStart, DECEMBER);
            assert.equal((await tenant.account.contracts.list({ tenantId: 't1' })).length, 1);
        });
    }

    test('a change that opens none is made all the same, and the next call charges the month and the difference', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await inItsSecondMonth(t);
        const journal = journalDown(t, tenant);

        await tenant.change('BUSINESS', 'MONTHLY');

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(entriesOf(tenant), [['activation', '2026-11-01', 49]]);

        journal.up();
        await tenant.account.charge(new Date());
        assert.deepEqual(entriesOf(tenant), [
            ['activation', '2026-11-01', 49],
            ['renewal', '2026-12-01', 49],
            ['planChange', '2026-12-16', 25.81],
        ]);
    });

    test('a downgrade, which waits for the end of the period, is scheduled all the same', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await inItsSecondMonth(t);
        await tenant.change('BUSINESS', 'MONTHLY');
        journalDown(t, tenant);

        const answer = await tenant.change('STANDARD', 'MONTHLY');

        assert.equal(answer.immediate, false);
        assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD');
    });

    test('a first activation, before which no contract began, is made all the same: nobody is kept from starting', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await aTenant(t, { addOns: [], charged: false });
        journalDown(t, tenant);

        await tenant.onboard('BUSINESS', 'YEARLY');

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal((await tenant.account.contracts.list({ tenantId: 't1' })).length, 1);
    });

    for (const [what, take] of WAYS) {
        test(`where the account lacks a contract, ${what} is refused as changed once, while the journal writes it, and made then`, async (t) => {
            const tenant = await inItsSecondMonth(t);
            tenant.account.book({
                bundleVersionId: ADD_ONS.archive.id,
                startedAt: utc('2026-12-10'),
                currentPeriodStart: utc('2026-12-10'),
                currentPeriodEnd: utc('2027-01-01'),
                createdAt: utc('2026-12-10'),
            });

            await assert.rejects(take(tenant, 'BUSINESS', 'YEARLY'), (error) => {
                assert.equal(error.response?.code, 'SUBSCRIPTION_CHANGED', error.message);
                return true;
            });
            assert.equal(tenant.account.subscription.plan, 'STANDARD');

            await take(tenant, 'BUSINESS', 'YEARLY');

            assert.equal(tenant.account.subscription.plan, 'BUSINESS');
            const plan = entriesOf(tenant).filter(([origin]) => origin !== 'bundleAdded');
            assert.deepEqual(plan.at(-1), ['planChange', '2026-12-16', 964.71]);
        });
    }

    test('a change refused for another reason leaves the account as it is', async (t) => {
        const tenant = await inItsSecondMonth(t, {
            meanwhile: () => {
                throw new UnprocessableEntityException({ code: 'SUBSCRIBER_REQUIRED' });
            },
        });

        await assert.rejects(tenant.change('BUSINESS', 'YEARLY'), (error) => {
            assert.equal(error.getResponse().code, 'SUBSCRIBER_REQUIRED');
            return true;
        });

        assert.deepEqual(entriesOf(tenant), [['activation', '2026-11-01', 49]]);
    });

    test('a change in a trial, which opens no window, is not held to it', async (t) => {
        const tenant = await aTenant(t, {
            addOns: [],
            charged: false,
            subscription: { status: 'TRIAL', trialEndsAt: utc('2026-12-01') },
        });
        t.mock.method(Logger.prototype, 'error', () => {});
        journalDown(t, tenant);

        await tenant.change('BUSINESS', 'YEARLY');

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
    });
});

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('a return charges what the subscription that ended still owes', () => {
    const YEARLY = { plan: 'STANDARD', planVersionId: 'pv-standard-3', billingCycle: 'YEARLY' };

    /** The journal of `tenant`: what each call asks for, and the window it finds. */
    function askedOf(t, tenant, answers = async () => []) {
        const asked = [];
        for (const what of ['recordDueCharges', 'recordChargesBefore', 'recordWaitedOn']) {
            t.mock.method(tenant.charges, what, async (tenantId, moment) => {
                const { currentPeriodStart } = tenant.subscription.row;
                asked.push([what, tenantId, moment ?? 'now', currentPeriodStart]);
                return answers();
            });
        }
        return asked;
    }

    test('before it opens its own window, and that one afterwards', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: RETURN_AT });
        const tenant = await aTenantThatEnded();
        const ended = tenant.subscription.row.currentPeriodStart;
        const asked = askedOf(t, tenant);

        await tenant.service.takeOut(TENANT, YEARLY, ADMIN, RETURN_AT);

        assert.deepEqual(asked, [
            ['recordChargesBefore', TENANT, RETURN_AT, ended],
            ['recordWaitedOn', TENANT, RETURN_AT, ended],
            ['recordDueCharges', TENANT, 'now', RETURN_AT],
        ]);
    });

    test('where the journal fails the tenant stays ended, and nothing is written', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: RETURN_AT });
        const tenant = await aTenantThatEnded();
        const before = structuredClone(tenant.subscription.row);
        askedOf(t, tenant, async () => {
            throw new Error('the journal is down');
        });

        await assert.rejects(
            tenant.service.takeOut(TENANT, YEARLY, ADMIN, RETURN_AT),
            /the journal is down/,
        );

        assert.deepEqual(tenant.subscription.row, before);
        assert.deepEqual(await contractsOf(tenant), []);
        assert.equal(endsOf(tenant)[0].liftedAt ?? null, null);
    });
});
