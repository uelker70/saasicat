// While a feature the subscription pays for is not available, the account
// takes the reduction off for the days without it. A contract written while it
// is missing, or before it goes, states what the first period it prices costs
// with those days, as far as they are known when it is written.
//
// Each total is held against the amount written out beside the case and against
// what the account asks once the period was charged.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import {
    BOOKED,
    DECEMBER,
    JANUARY,
    START,
    aTenantWithAContractAhead,
} from './helpers/a-contract-ahead.js';
import {
    DMS,
    DMS_BY_THE_YEAR,
    agreed,
    dmsHeld,
    onDms,
    onPlan,
    reductionLine,
    sumOf,
    writtenAgain,
} from './helpers/a-contract-written-again.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS } from './helpers/covered-add-ons.js';

/** Paid for since January, written again on 15 March: it prices April, 30 days at 49. */
const MARCH = '2026-03-15';
const TEN = { net: 10 };

async function holds({ at = MARCH, ...world }, total) {
    const { contract, asked } = await writtenAgain({ ...world, at: utc(at) });
    const { priceSnapshot } = contract;
    assert.equal(priceSnapshot.totalNet, total, 'what the contract states');
    assert.equal(asked, total, 'what the account asks for');
    return contract;
}

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a reduction in a contract written while the subscription runs', () => {
    for (const [what, days, total] of [
        ['from the first day of the period, with no end known', {}, 39],
        ['from the day before it', { from: '2026-03-31' }, 39],
        ['from its second day', { from: '2026-04-02' }, 39.33],
        ['from the middle of it', { from: '2026-04-16' }, 44],
        ['from its last day', { from: '2026-04-30' }, 48.67],
        ['from the first day of the period after it', { from: '2026-05-01' }, 49],
        ['until the day before it', { from: '2026-03-20', until: '2026-03-31' }, 49],
        ['until its first day', { from: '2026-03-20', until: '2026-04-01' }, 49],
        ['until its second day', { until: '2026-04-02' }, 48.67],
        ['until the middle of it', { until: '2026-04-16' }, 44],
        ['until its last day', { until: '2026-04-30' }, 39.33],
        ['until the first day of the period after it', { until: '2026-05-01' }, 39],
        ['until the day after that', { until: '2026-05-02' }, 39],
        ['for ten days within it', { from: '2026-04-11', until: '2026-04-21' }, 45.67],
    ]) {
        test(`${what}: ${total}`, async () => {
            await holds({ reduction: { ...TEN, ...days } }, total);
        });
    }

    for (const [what, world, total] of [
        [
            'by the year, until the middle of it: 182 of 365 days',
            { cycle: 'yearly', reduction: { net: 100, until: '2027-07-02' } },
            440.14,
        ],
        [
            'on an add-on by the month beside a year, until its fourth month is half over',
            { cycle: 'yearly', dms: DMS, reduction: { net: 6, on: 'dms', until: '2027-04-16' } },
            649,
        ],
        [
            'on an add-on by the month, until the middle of it',
            { dms: DMS, reduction: { net: 6, on: 'dms', until: '2026-04-16' } },
            61,
        ],
        [
            'on an add-on by the year beside a year',
            {
                cycle: 'yearly',
                dms: DMS_BY_THE_YEAR,
                reduction: { net: 60, on: 'dms', until: '2027-07-02' },
            },
            610.08,
        ],
        [
            'more than the plan costs, until the middle of it: no more than those days cost',
            { reduction: { net: 60, until: '2026-04-16' } },
            24.5,
        ],
        [
            'beside a promotion that leaves 4 of the plan: no more than those days cost after it',
            { lines: [agreed(onPlan(45, 12))], reduction: { ...TEN, until: '2026-04-16' } },
            2,
        ],
        [
            'beside a promotion that leaves nothing of the plan',
            { lines: [agreed(onPlan(49, 12))], reduction: { ...TEN, until: '2026-04-16' } },
            0,
        ],
        [
            'on an add-on beside a promotion that leaves 2 of it',
            {
                dms: DMS,
                lines: [agreed(onDms(13, 12))],
                reduction: { net: 6, on: 'dms', until: '2026-04-16' },
            },
            50,
        ],
        [
            'on an add-on beside its price held',
            {
                dms: DMS,
                lines: [dmsHeld(13, '2027-01-01')],
                reduction: { net: 6, on: 'dms', until: '2026-04-16' },
            },
            50,
        ],
        [
            'the invoice of the period that runs cancelled',
            { owing: 49, reduction: { ...TEN, until: '2026-04-16' } },
            44,
        ],
    ]) {
        test(`${what}: ${total}`, async () => {
            await holds({ at: world.cycle === 'yearly' ? '2026-06-15' : MARCH, ...world }, total);
        });
    }

    test('names on its line what it takes off, and in its record what it was named at', async () => {
        const contract = await holds({ reduction: { ...TEN, until: '2026-04-16' } }, 44);
        const [reduction] = contract.lineItems.filter(({ kind }) => kind === 'discount');
        assert.equal(reduction.priceNet, -5);
        assert.equal(reduction.metadata.reduction.amountNet, 10);
    });
});

const DAYS = { from: '2026-03-10', until: '2026-04-16' };
const ENDS = [
    ['whose end is not known', { from: '2026-03-10' }, 39],
    ['that ends in the middle of the next period', DAYS, 44],
    ['that ended', { from: '2026-02-10', until: '2026-03-10' }, 49],
];

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a reduction no contract names yet, in one composed anew', () => {
    for (const [what, days, total] of ENDS) {
        test(`${what}: ${total}`, async () => {
            await holds({ by: 'freeze', reduction: { ...TEN, ...days } }, total);
        });
    }
});

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a reduction the contract in force names already', () => {
    const recorded = (days, on = 'plan') => ({
        lines: [reductionLine({ net: 10, on })],
        reduction: { ...TEN, on, recorded: true, ...days },
    });
    for (const [what, days, total] of ENDS) {
        test(`${what}: ${total}`, async () => {
            await holds(recorded(days), total);
        });
    }

    test('for a feature the version it is on now does not grant: takes nothing', async () => {
        await holds({ features: ['REPORTS'], ...recorded(DAYS) }, 49);
    });

    test('before a promotion that leaves 4 of the plan: no more than the days cost after it', async () => {
        const { lines, reduction } = recorded(DAYS);
        await holds({ lines: [...lines, agreed(onPlan(45, 12))], reduction }, 2);
    });

    test('for a booking that ended, beside another one on the version: takes nothing', async () => {
        await holds(
            { dms: DMS, rebookedOn: utc('2026-03-01'), ...recorded({ from: '2026-02-10' }, 'dms') },
            64,
        );
    });

    test('the same booking still running: takes its days off', async () => {
        await holds({ dms: DMS, ...recorded(DAYS, 'dms') }, 59);
    });
});

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a reduction in a contract that follows the bookings', () => {
    /** The plan's dashboard withdrawn before the offer began, and reduced by 10 in its contract. */
    async function withoutTheDashboard(t, until) {
        const versions = [...Object.values(ADD_ONS), LATER_VERSIONS.dms2];
        const tenant = await aTenantWithAContractAhead(t, { versions });
        tenant.account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'DASHBOARD',
            effectiveFrom: utc('2026-11-01'),
            liftedFrom: until,
            liftedAt: BOOKED,
        });
        const contract = await tenant.standing();
        const reduction = { ...reductionLine({ net: 10 }), id: 'line-reduction' };
        const lineItems = [...contract.lineItems, reduction];
        tenant.account.contracts.byId.set(contract.id, { ...contract, lineItems });
        return tenant;
    }
    const ofPeriod = ({ account }, start) =>
        sumOf(account.ledger.rows.filter((row) => row.periodStart.getTime() === start.getTime()));

    test('booked before it begins: counts the days of its first paid month', async (t) => {
        // 15 of the 30 days from 16 November.
        const tenant = await withoutTheDashboard(t, utc('2026-12-01'));
        await tenant.book(ADD_ONS.dms);
        assert.equal((await tenant.standing()).priceSnapshot.totalNet, 49 + 15 - 5);
        await tenant.startsPaying();
        assert.equal(ofPeriod(tenant, START), 59);
    });

    test('moved on while it runs: counts the days of the next month the account opens', async (t) => {
        // Ten of the 31 days from 16 December.
        const tenant = await withoutTheDashboard(t, utc('2026-12-26'));
        const booking = await tenant.book(ADD_ONS.dms);
        await tenant.startsPaying();
        const now = utc('2026-11-20');
        tenant.at(now);
        tenant.account.bookings.find(({ id }) => id === booking.id).bundleVersionId =
            LATER_VERSIONS.dms2.id;
        await tenant.contractsAhead.keepInStep('t1', 'sub-1', now);
        const contract = await tenant.contracts.findActiveByTenantId('t1', now);
        assert.deepEqual(contract.effectiveFrom, now);
        const addOn = contract.lineItems.find(({ kind }) => kind === 'bundle').priceNet;
        assert.equal(contract.priceSnapshot.discountNet, 3.23);
        await tenant.pays(DECEMBER, JANUARY);
        assert.equal(contract.priceSnapshot.totalNet, ofPeriod(tenant, DECEMBER));
        assert.equal(toCents(ofPeriod(tenant, DECEMBER)), toCents(49 + addOn) - 323);
    });
});
