// The run that makes a scheduled plan change keeps the account around it, as a
// renewal job does. The change opens a period at the new price on its day, so
// the charge is on the account, and can be invoiced, as soon as the run made
// it. And it moves the subscription's window, so what the window that ends
// still owes is charged before: a window that moved on uncharged is not
// charged afterwards.
//
// The tenant is on STANDARD at 49 a month, charged for November, with a change
// to Business at 99 scheduled for 1 December and made by the run that morning
// (`helpers/a-tenant-changing-its-plan.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import {
    CONTRACT_FREEZE_PORT_TOKEN,
    PendingPlanMaterializationService,
    SubscriberChargeService,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { aTenant, DECEMBER, NOVEMBER, ON_THE_DAY } from './helpers/a-tenant-changing-its-plan.js';
import { line, utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { answersEverything, bootable, everythingOnOptions } from './helpers/operator-routes.js';
import { schedulingThe } from './helpers/scheduled-change-run.js';

const NOVEMBER_AT_49 = ['2026-11-01', 49];
const DECEMBER_AT_99 = ['2026-12-01', 99];

/** The plan's periods on the account: from which day, and at what price. */
const planPeriodsOf = ({ account }) =>
    account.ledger.rows
        .filter((charge) => charge.source === 'plan')
        .map((charge) => [charge.periodStart.toISOString().slice(0, 10), charge.amountNet]);

/** A tenant with the change to Business scheduled, set up as `setup` says. */
async function dueForBusiness(t, setup = {}) {
    const tenant = await aTenant(t, { addOns: [], ...setup });
    tenant.schedule('BUSINESS');
    return tenant;
}

/** The same, its contract written and November charged by nobody yet. */
async function dueWithNothingCharged(t) {
    const tenant = await dueForBusiness(t, { charged: false });
    await tenant.account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
    });
    return tenant;
}

/**
 * The application's renewal job rolled the window into December before the run
 * came, and has not charged it: the change that is due opens that period.
 */
function rolledIntoDecember(tenant) {
    Object.assign(tenant.account.subscription, {
        currentPeriodStart: DECEMBER,
        currentPeriodEnd: utc('2027-01-01'),
    });
    return tenant;
}

/** The journal of `tenant` fails at each call `failsAt` names, counted from 1. */
function journalFailing(t, tenant, failsAt) {
    const { service } = tenant.account;
    let calls = 0;
    for (const asked of ['recordDueCharges', 'recordChargesBefore']) {
        const record = service[asked].bind(service);
        t.mock.method(service, asked, async (...args) => {
            calls += 1;
            if (failsAt.includes(calls)) throw new Error('the journal is down');
            return record(...args);
        });
    }
}

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('the run charges the change it makes', () => {
    test('its first period is on the account at the new price once the change is made, and no period of the old one beside it', async (t) => {
        const tenant = await dueForBusiness(t);

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('made two days late, the period is charged from the day the change was scheduled for, and by the next call no second time', async (t) => {
        const tenant = await dueForBusiness(t);

        assert.deepEqual(await tenant.run(utc('2026-12-03')), { applied: 1 });
        await tenant.account.charge(utc('2026-12-04'));

        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a change of rhythm is charged the year it opens', async (t) => {
        const tenant = await aTenant(t, { addOns: [] });
        tenant.schedule('STANDARD', 'YEARLY');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, ['2026-12-01', 490]]);
    });

    test('a journal that fails then does not undo the change, and the next call charges it', async (t) => {
        const logged = t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await dueForBusiness(t);
        journalFailing(t, tenant, [2]);

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49]);
        assert.match(String(logged.mock.calls.at(-1).arguments[0]), /tenant t1.*journal is down/);

        await tenant.account.charge(ON_THE_DAY);
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a change whose contract could not be written is charged once, when the next run makes it', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await dueForBusiness(t, { freeze: { fails: 1 } });

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49]);

        assert.deepEqual(await tenant.run(new Date('2026-12-01T04:35:00.000Z')), { applied: 1 });
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a change not made, which stays due, charges nothing for the day it was to take effect', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = rolledIntoDecember(await dueForBusiness(t, { freeze: { fails: 1 } }));

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49]);
    });

    test('an installation that keeps no journal makes the change, and charges nothing', async (t) => {
        const tenant = await dueForBusiness(t, { journal: false });

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49]);
    });
});

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('a change made late for a tenant that never had a contract', () => {
    const JANUARY_AT_99 = ['2027-01-01', 99];
    const FEBRUARY_AT_99 = ['2027-02-01', 99];

    for (const [when, setup, moment, periods] of [
        ['two days late: the period from its date', {}, '2026-12-03', [DECEMBER_AT_99]],
        ['on the last day of that period', {}, '2026-12-31', [DECEMBER_AT_99]],
        ['on the first day of the next', {}, '2027-01-01', [JANUARY_AT_99]],
        ['two months late: only the period running then', {}, '2027-02-05', [FEBRUARY_AT_99]],
        [
            'after the subscription ended: only its last period',
            { canceledAt: utc('2027-01-10'), canceledEffectiveAt: utc('2027-02-01') },
            '2027-02-05',
            [JANUARY_AT_99],
        ],
    ]) {
        test(`charges, made ${when}`, async (t) => {
            const tenant = await dueForBusiness(t, { charged: false, subscription: setup });

            assert.deepEqual(await tenant.run(utc(moment)), { applied: 1 });
            await tenant.account.charge(utc(moment));

            const [contract, ...others] = await tenant.account.contracts.list({ tenantId: 't1' });
            assert.deepEqual([contract.effectiveFrom, others], [DECEMBER, []]);
            assert.deepEqual(planPeriodsOf(tenant), periods);
        });
    }

    test('beside it, one that had a contract is charged each period since the date', async (t) => {
        const tenant = await dueForBusiness(t);

        assert.deepEqual(await tenant.run(utc('2027-02-05')), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [
            NOVEMBER_AT_49,
            DECEMBER_AT_99,
            JANUARY_AT_99,
            FEBRUARY_AT_99,
        ]);
    });
});

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('the run charges the window it ends before it moves it', () => {
    test('a window nobody charged is charged at its own price, beside the period the change opens', async (t) => {
        const tenant = await dueWithNothingCharged(t);

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a period the renewal job opened on the day of the change is not charged at the price the change ends', async (t) => {
        const tenant = rolledIntoDecember(await dueForBusiness(t));

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a contract the account lacks is written first, and the change still takes effect on its day', async (t) => {
        const tenant = await dueForBusiness(t);
        tenant.account.book({
            bundleVersionId: ADD_ONS.archive.id,
            startedAt: utc('2026-11-20'),
            currentPeriodStart: utc('2026-11-20'),
            currentPeriodEnd: DECEMBER,
            createdAt: utc('2026-11-20'),
        });

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        assert.deepEqual(
            contracts.map(({ effectiveFrom, lineItems }) => [effectiveFrom, lineItems.length]),
            [
                [DECEMBER, 2],
                [new Date(DECEMBER.getTime() - 1), 2],
                [NOVEMBER, 1],
            ],
        );
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });

    test('a change whose contract one begun on its day moves to now is charged from its day, and nothing at the old price', async (t) => {
        const tenant = rolledIntoDecember(await dueForBusiness(t, { charged: false }));
        await tenant.account.contract({
            effectiveFrom: DECEMBER,
            lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
        });

        assert.deepEqual(await tenant.run(utc('2026-12-03')), { applied: 1 });

        assert.deepEqual(planPeriodsOf(tenant), [DECEMBER_AT_99]);
    });

    test('where that fails nothing is changed, the change stays due, and the next run charges and makes it', async (t) => {
        const logged = t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await dueWithNothingCharged(t);
        journalFailing(t, tenant, [1]);

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(tenant.account.subscription.currentPeriodEnd, DECEMBER);
        assert.deepEqual(planPeriodsOf(tenant), []);
        assert.match(String(logged.mock.calls.at(-1).arguments[0]), /tenant t1.*journal is down/);

        assert.deepEqual(await tenant.run(new Date('2026-12-01T04:35:00.000Z')), { applied: 1 });
        assert.deepEqual(planPeriodsOf(tenant), [NOVEMBER_AT_49, DECEMBER_AT_99]);
    });
});

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('where the platform keeps the account, the run of its scheduled changes reaches it', () => {
    test('started through the platform module, it asks the journal for what came before the change', async (t) => {
        t.mock.method(Logger.prototype, 'error', () => {});
        const due = {
            tenantId: 't1',
            pendingPlan: 'BUSINESS',
            pendingEffectiveAt: DECEMBER,
        };
        const options = everythingOnOptions();
        options.tenantBilling = {
            ...options.tenantBilling,
            pendingPlanQueryPort: { findDuePendingPlanChanges: async () => [due] },
            contractFreeze: {
                ...options.tenantBilling.contractFreeze,
                subscriptionContractRepository: { list: async () => [] },
            },
        };
        const platform = bootable(options);
        platform.persistence.core.rlsBypass = { runWithBypass: (work) => work() };
        platform.persistence.entitlement.subscriptionBundleRepository = answersEverything({
            listActiveBySubscription: async () => [],
        });
        // No version was retired, so no move is due before the change.
        platform.persistence.tenantBilling.subscriptionNotices = answersEverything({
            listForSubscription: async () => [],
        });
        platform.persistence.tenantBilling.subscriptionUsagePort = {
            findForTenant: async () => schedulingThe(due, { id: 's1', plan: 'STANDARD' }),
        };
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(platform)],
        })
            // Nothing refuses the change.
            .overrideProvider(CONTRACT_FREEZE_PORT_TOKEN)
            .useValue(freezeOfAChange().port)
            .compile();
        const asked = t.mock.method(
            moduleRef.get(SubscriberChargeService, { strict: false }),
            'recordChargesBefore',
            async () => {
                throw new Error('far enough');
            },
        );

        await moduleRef
            .get(PendingPlanMaterializationService, { strict: false })
            .materializeDuePlanChanges(ON_THE_DAY);

        assert.deepEqual(
            asked.mock.calls.map(({ arguments: [tenantId, movesAt] }) => [tenantId, movesAt]),
            [['t1', DECEMBER]],
        );
        await moduleRef.close();
    });
});
