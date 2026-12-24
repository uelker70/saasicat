// The days of one month can cost different amounts: a plan moved up on the 16th
// costs more from the 16th on. While a feature is not available, the reduction
// takes off each day it is missing the named share, and never more than that
// day costs. What a dearer day could still bear is no reason to take more off
// one that costs nothing.
//
// Each case is one April of 30 days, brought up to date every day, and once
// more by a single run on its last day: both come to the amounts beside it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    agreed,
    onPlan,
    reductionLine,
    refreshed,
    sumOf,
    withdrawnFrom,
} from './helpers/a-contract-written-again.js';
import {
    anAccount,
    cancelledOwing,
    line,
    planReductionLine,
    utc,
} from './helpers/charge-journal.js';

const DAY = 24 * 3_600_000;
const FIRST = utc('2026-04-01');
const LAST = utc('2026-04-30');

const planLine = (key, priceNet, billingCycle = 'monthly') =>
    line('plan', key, priceNet, {
        billingCycle,
        sourceVersionId: 'pv-standard',
        featuresSnapshot: ['EXPORT'],
    });

/**
 * An account whose plan costs `price` from 1 April and moves up as `upgrades`
 * say, `[day, price]` each, with a feature missing from `from` that takes `by`
 * off a period.
 */
async function aPlan({ price, by, from, upgrades = [], discounts = [], yearly = false }) {
    const cycle = yearly ? 'yearly' : 'monthly';
    const account = anAccount({
        subscription: {
            billingCycle: cycle.toUpperCase(),
            startedAt: FIRST,
            currentPeriodStart: FIRST,
            currentPeriodEnd: utc(yearly ? '2027-04-01' : '2026-05-01'),
        },
    });
    const withdrawal = withdrawnFrom(account, { from: utc(from), net: by, on: 'plan', cycle });
    const contracts = [
        [FIRST, 'STANDARD', price],
        ...upgrades.map(([on, to]) => [utc(on), 'PRO', to]),
    ];
    const conclude = async ([effectiveFrom, key, net]) => {
        if (effectiveFrom > FIRST) await account.supersede(effectiveFrom);
        const reduction = planReductionLine(by, { billingCycle: cycle });
        await account.contract({
            effectiveFrom,
            lineItems: [
                planLine(key, net, cycle),
                ...(effectiveFrom > FIRST ? [] : [...discounts, reduction]),
            ],
        });
    };
    const isDue = (now) => contracts.length > 0 && contracts[0][0] <= now;
    return {
        account,
        withdrawal,
        /** Runs every day from the last one to `until`, or once on `until`. */
        async runs({ since = FIRST, until = LAST, everyDay = true } = {}) {
            for (let now = since; now <= until; now = new Date(now.getTime() + DAY)) {
                while (isDue(now)) await conclude(contracts.shift());
                if (everyDay || now.getTime() === until.getTime()) await account.charge(now);
            }
        },
        /** What the reduction holds, and what the period costs with it. */
        costs() {
            const { rows } = account.ledger;
            const isTheReduction = ({ sourceRef }) => sourceRef.startsWith('feature-withdrawal:');
            return { reduced: 0 - sumOf(rows.filter(isTheReduction)), asked: sumOf(rows) };
        },
    };
}

const FROM_THE_FIRST = '2026-04-01';
// 50 a month more from the 16th: 25.00 for its 15 days.
const FIFTY_MORE_FROM_THE_16TH = [['2026-04-16', 50]];

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a reduction in a month that grows dearer inside it', () => {
    for (const [what, plan, reduced, asked] of [
        [
            'free to the 15th: the ten days from the 5th are nothing to take from',
            { price: 0, by: 10, from: '2026-04-05', upgrades: FIFTY_MORE_FROM_THE_16TH },
            5,
            20,
        ],
        [
            'each day of it dearer than the share: all 26 days from the 5th',
            { price: 49, by: 10, from: '2026-04-05', upgrades: [['2026-04-16', 99]] },
            8.67,
            65.33,
        ],
        [
            'the share one that a day before the 16th costs: whole',
            { price: 10, by: 10, from: FROM_THE_FIRST, upgrades: [['2026-04-16', 40]] },
            10,
            15,
        ],
        [
            'the share just under that',
            { price: 10, by: 9.98, from: FROM_THE_FIRST, upgrades: [['2026-04-16', 40]] },
            9.98,
            15.02,
        ],
        [
            'the share just over it: held to it before the 16th alone',
            { price: 10, by: 10.02, from: FROM_THE_FIRST, upgrades: [['2026-04-16', 40]] },
            10.01,
            14.99,
        ],
        [
            'the share one that a day from the 16th on costs: nothing is left',
            { price: 10, by: 40, from: FROM_THE_FIRST, upgrades: [['2026-04-16', 40]] },
            25,
            0,
        ],
        [
            'the share just under that',
            { price: 10, by: 39.98, from: FROM_THE_FIRST, upgrades: [['2026-04-16', 40]] },
            24.99,
            0.01,
        ],
        [
            'dearer on the 11th and on the 21st',
            {
                price: 49,
                by: 60,
                from: FROM_THE_FIRST,
                upgrades: [
                    ['2026-04-11', 59],
                    ['2026-04-21', 69],
                ],
            },
            56,
            3,
        ],
        [
            'dearer on its last day alone',
            { price: 49, by: 60, from: FROM_THE_FIRST, upgrades: [['2026-04-30', 79]] },
            49.37,
            0.63,
        ],
        [
            'beside a promotion that leaves 4 of the plan',
            {
                price: 49,
                by: 10,
                from: FROM_THE_FIRST,
                discounts: [agreed(onPlan(45, 12))],
                upgrades: [['2026-04-16', 69]],
            },
            7,
            7,
        ],
    ]) {
        for (const [run, everyDay] of [
            ['every day', true],
            ['one run on the 30th', false],
        ]) {
            test(`${what}; ${run}: ${reduced} off, ${asked} to pay`, async () => {
                const { account, runs, costs } = await aPlan(plan);
                await runs({ everyDay });
                assert.deepEqual(costs(), { reduced, asked });

                const { length } = account.ledger.rows;
                await runs({ since: LAST });
                assert.equal(account.ledger.rows.length, length, 'nothing is written twice');
            });
        }
    }

    test('a year that grows dearer after 200 days', async () => {
        const { runs, costs } = await aPlan({
            price: 490,
            by: 730,
            from: FROM_THE_FIRST,
            upgrades: [['2026-10-18', 1000]],
            yearly: true,
        });
        await runs({ until: utc('2026-10-18'), everyDay: false });
        // 510 more for 165 of 365 days is 230.55. 200 days cost less than the 2.00
        // of the share and are free: 268.49. The other 165 bear it: 330.
        assert.deepEqual(costs(), { reduced: 598.49, asked: 122.06 });
    });
});

// An add-on moved to a version at 30 on the 16th: 30 less its own price more, for half the month.
// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a reduction of an add-on that moves to a dearer version inside its month', () => {
    const movedOnThe16th = async ({ price, from }) => {
        const until = utc('2026-05-01');
        const moved = utc('2026-04-16');
        const account = anAccount({
            subscription: {
                startedAt: FIRST,
                currentPeriodStart: FIRST,
                currentPeriodEnd: until,
            },
        });
        const booking = account.book({
            bundleVersionId: 'bv-1',
            billingCycle: 'MONTHLY',
            startedAt: FIRST,
            createdAt: FIRST,
            currentPeriodStart: FIRST,
            currentPeriodEnd: until,
            pendingBundleVersionId: null,
            pendingVersionEffectiveAt: null,
        });
        withdrawnFrom(account, { from: utc(from), net: 12, on: 'dms', cycle: 'monthly' });
        const concluded = (effectiveFrom, sourceVersionId, priceNet, metadata) =>
            account.contract({
                effectiveFrom,
                lineItems: [
                    planLine('STANDARD', 49),
                    line('bundle', 'DMS', priceNet, {
                        sourceVersionId,
                        featuresSnapshot: ['DMS'],
                        metadata,
                    }),
                    reductionLine({ net: 12, on: 'dms' }),
                ],
            });
        await concluded(FIRST, 'bv-1', price, null);
        await account.charge(utc('2026-04-10'));
        await account.supersede(moved);
        booking.bundleVersionId = 'bv-2';
        await concluded(moved, 'bv-2', 30, {
            addOnSwitch: {
                subscriptionBundleId: booking.id,
                fromBundleVersionId: 'bv-1',
                effectiveAt: moved.toISOString(),
            },
        });
        await account.charge(moved);
        await account.charge(LAST);
        return sumOf(account.ledger.rows.filter(({ source }) => source !== 'plan'));
    };

    test('free to the 15th, the feature missing from the 5th: 6 off the 15 added', async () => {
        assert.equal(await movedOnThe16th({ price: 0, from: '2026-04-05' }), 9);
    });

    test('at 5 to the 15th, missing all month: nothing left of 2.50, and 6 off the 15 after it', async () => {
        assert.equal(await movedOnThe16th({ price: 5, from: FROM_THE_FIRST }), 9);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a free month at 50 a month from the 16th, reduced by 10 from the 5th', () => {
    const world = { price: 0, by: 10, from: '2026-04-05', upgrades: FIFTY_MORE_FROM_THE_16TH };

    test('the feature back on the 21st: ten of the 15 days it was reduced for go back', async () => {
        const { withdrawal, runs, costs } = await aPlan(world);
        await runs({ until: utc('2026-04-18') });
        Object.assign(withdrawal, { liftedFrom: utc('2026-04-21'), liftedAt: utc('2026-04-18') });
        await runs({ since: utc('2026-04-19') });
        assert.deepEqual(costs(), { reduced: 1.67, asked: 23.33 });
    });

    test('the feature back on the 14th, before the month costs anything: no reduction', async () => {
        const { withdrawal, runs, costs } = await aPlan(world);
        await runs({ until: utc('2026-04-10') });
        Object.assign(withdrawal, { liftedFrom: utc('2026-04-14'), liftedAt: utc('2026-04-10') });
        await runs({ since: utc('2026-04-11') });
        assert.deepEqual(costs(), { reduced: 0, asked: 25 });
    });

    test('ended at once on the 21st: five days at 1.67 each, less the share', async () => {
        const { account, runs, costs } = await aPlan(world);
        await runs({ until: utc('2026-04-20') });
        account.endAtOnce(utc('2026-04-21'));
        await runs({ since: utc('2026-04-21'), until: utc('2026-04-21') });
        // 25 less the 16.67 of ten days, less the 1.67 for five.
        assert.deepEqual(costs(), { reduced: 1.67, asked: 6.66 });
    });

    test('the charge for the 16th on not owed after all: those days cost nothing again', async () => {
        const { account, runs, costs } = await aPlan(world);
        await runs({ until: utc('2026-04-20') });
        const { contracts, ledger } = account;
        await cancelledOwing(ledger, utc('2026-04-16'), 0, { contracts });
        await runs({ since: utc('2026-04-21') });
        assert.deepEqual(costs(), { reduced: 0, asked: 0 });
    });
});

const secondReduction = (net) => {
    const first = planReductionLine(net);
    const reduction = { ...first.metadata.reduction, withdrawalId: 'fw-2' };
    const metadata = { ...first.metadata, reduction };
    return { ...first, sourceKey: 'feature-withdrawal:fw-2', metadata };
};

/**
 * A plan at `price` since 1 January, paid through March, and in April two of its
 * features missing, each as `[net, from, until]`: reduced by `net` a month from
 * one day of April until another, or to its end where `until` is null.
 */
async function withoutTwoFeatures(first, second, price) {
    const account = anAccount();
    const tell = () => {
        for (const [id, featureKey, [, from, until]] of [
            ['fw-1', 'EXPORT', first],
            ['fw-2', 'IMPORT', second],
        ]) {
            account.toldOfWithdrawal({
                id,
                featureKey,
                effectiveFrom: utc(`2026-04-${from}`),
                liftedFrom: until && utc(`2026-04-${until}`),
                liftedAt: until && utc('2026-03-10'),
            });
        }
    };
    const plan = line('plan', 'STANDARD', price, {
        sourceVersionId: 'pv-standard',
        featuresSnapshot: ['EXPORT', 'IMPORT'],
    });
    const data = account.contractData({
        effectiveFrom: utc('2026-01-01'),
        lineItems: [plan, planReductionLine(first[0]), secondReduction(second[0])],
    });
    await account.contracts.create({
        ...data,
        originalPlanVersionId: 'pv-standard',
        entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: [] },
        priceSnapshot: { ...data.priceSnapshot, billingCycle: 'monthly' },
    });
    for (const day of ['2026-01-01', '2026-02-01', '2026-03-01']) await account.renew(utc(day));
    return {
        account,
        tell,
        aprilAsks: () => sumOf(account.ledger.rows.filter((row) => row.periodStart >= FIRST)),
    };
}

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a contract with two features missing from one plan', () => {
    // [what, the first, the second, what April costs, the plan], each as [net, from, until]
    for (const [what, first, second, total, price = 49] of [
        ['both from the 11th, each worth the plan', [49, '11', '30'], [49, '11', '30'], 17.97],
        ['both for the whole month, 30 and 25 of 49', [30, '01', null], [25, '01', null], 0],
        ['for days that overlap', [49, '01', '21'], [49, '11', null], 0],
        ['for days that overlap, 30 and 25 of 49', [30, '01', '21'], [25, '11', null], 14.33],
        [
            'one after the other, each line to its own cent',
            [10, '02', '09'],
            [10, '09', '16'],
            44.34,
        ],
        [
            'two halves of a plan at 9.99, each 4.995',
            [9.99, '01', '16'],
            [9.99, '16', null],
            0,
            9.99,
        ],
    ]) {
        test(`${what}: ${total}, in the contract and in the account`, async () => {
            const { account, tell, aprilAsks } = await withoutTwoFeatures(first, second, price);
            tell();
            const at = utc('2026-03-15');
            await refreshed(account, { at, ledger: account.ledger });
            const contract = await account.contracts.findActiveByTenantId('t1', at);
            assert.equal(contract.priceSnapshot.totalNet, total, 'what the contract states');

            for (const day of ['2026-04-01', '2026-04-30']) await account.renew(utc(day));
            assert.equal(aprilAsks(), total, 'what the account asks for');
        });
    }
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a month without two features, its invoice cancelled in part', () => {
    test('from the 5th and from the 10th, at half the price: every day without one costs nothing', async () => {
        const { account, tell, aprilAsks } = await withoutTwoFeatures(
            [30, '05', '20'],
            [30, '10', '25'],
            30,
        );
        await account.renew(FIRST);
        tell();
        await account.charge(utc('2026-04-10'));
        // 15 days for the first, and the five after it for the second.
        assert.equal(aprilAsks(), 10);
        await cancelledOwing(account.ledger, FIRST, 15);
        for (const day of ['2026-04-11', '2026-04-30']) await account.charge(utc(day));
        // Ten days with both, at 0.50.
        assert.equal(aprilAsks(), 5);
    });

    test('each credited to the half cent: never below nothing', async () => {
        const { account, tell, aprilAsks } = await withoutTwoFeatures(
            [9.99, '01', '16'],
            [9.99, '16', null],
            9.99,
        );
        await account.renew(FIRST);
        tell();
        await account.charge(utc('2026-04-16'));
        assert.equal(aprilAsks(), 0);
        // Half of 9.97 is 4.985, which rounds up twice.
        await cancelledOwing(account.ledger, FIRST, 9.97);
        await account.charge(utc('2026-04-17'));
        assert.equal(aprilAsks(), 0);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('two reductions that share the whole of a month', () => {
    /** An April told of `first` and `second`, at `price`, brought up to date on `day`. */
    async function toldOn(day, first, second, price) {
        const world = await withoutTwoFeatures(first, second, price);
        await world.account.renew(FIRST);
        world.tell();
        await world.account.charge(utc(`2026-04-${day}`));
        return world;
    }

    for (const [what, first, second] of [
        // 5.00 for the first and 44.01 for the second are a cent more than 49.
        ['the first still ahead, both rounded up', [9.99, '16', null], [49, '01', null]],
        ['the other way round', [49, '01', null], [9.99, '16', null]],
        ['the first at a share that rounds up as well', [10.99, '16', null], [49, '01', null]],
    ]) {
        test(`${what}: a second run at the same moment writes nothing, nor does a later one`, async () => {
            const { account, aprilAsks } = await toldOn('07', first, second, 49);
            const { length } = account.ledger.rows;
            for (const day of ['07', '07', '08', '15']) {
                await account.charge(utc(`2026-04-${day}`));
                assert.equal(account.ledger.rows.length, length, `on ${day} April`);
            }
            for (const day of ['16', '30']) await account.charge(utc(`2026-04-${day}`));
            assert.equal(aprilAsks(), 0, 'and all of April is reduced in the end');
        });
    }

    test('of a free month, dearer from the 15th on: nothing is written twice', async () => {
        // 0.50 more a month from the 15th is 0.27 for its 16 days. Eight of them
        // are the first reduction's, eight the second's, 0.135 each.
        const account = anAccount({
            subscription: {
                startedAt: FIRST,
                currentPeriodStart: FIRST,
                currentPeriodEnd: utc('2026-05-01'),
            },
        });
        const free = agreed(onPlan(19.99, 1));
        const lineItems = [planLine('STANDARD', 19.99), free];
        await account.contract({ effectiveFrom: FIRST, lineItems });
        await account.charge(FIRST);
        for (const [id, from] of [
            ['fw-1', '23'],
            ['fw-2', '11'],
        ]) {
            account.toldOfWithdrawal({
                id,
                featureKey: 'EXPORT',
                effectiveFrom: utc(`2026-04-${from}`),
                liftedFrom: null,
                liftedAt: null,
            });
        }
        const dearer = utc('2026-04-15');
        await account.supersede(dearer);
        await account.contract({
            effectiveFrom: dearer,
            lineItems: [
                planLine('STANDARD', 20.49),
                free,
                planReductionLine(6.6),
                secondReduction(4),
            ],
        });
        await account.charge(dearer);
        const { length } = account.ledger.rows;
        for (const day of ['15', '16', '22']) {
            await account.charge(utc(`2026-04-${day}`));
            assert.equal(account.ledger.rows.length, length, `on ${day} April`);
        }
        await account.charge(LAST);
        assert.equal(sumOf(account.ledger.rows), 0);
    });
});
