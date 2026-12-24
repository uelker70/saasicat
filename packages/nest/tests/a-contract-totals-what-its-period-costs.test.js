// What a contract states as its total is what one of its periods costs the
// tenant: a discount counts as often as the account takes it off in that
// period, and everything taken off one item shares what the item costs.
//
// Each contract is written by the service that writes it in an installation.
// Its total is held against two figures it is not worked out from: the amount
// written out beside each case, and what the account asks for the period once
// every month of it was charged.
//
// STANDARD costs 49 a month or 490 a year, Calendar 10 a month or 100 a year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import { FeatureWithdrawalContractService } from '../dist/billing/index.js';
import * as contractsEntry from '../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';

import {
    STANDARD_YEARLY,
    aChargedTenant,
    comesBack,
    endedAtOnce,
} from './helpers/a-return-over-its-account.js';
import {
    PLANS,
    TRIAL_ENDED,
    aTrial,
    booked,
    contractOn,
    hoursAfter,
    scheduled,
    trialOn,
} from './helpers/a-trial-to-convert.js';
import { anAccount, discountLine, line, utc } from './helpers/charge-journal.js';
import { addOn } from './helpers/covered-add-ons.js';
import { discountsOverAccount } from './helpers/discounts-as-charged.js';
import { subscribersFor } from './helpers/subscribers.js';
import {
    RETURN_AT,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    aTenantThatEnded,
} from './helpers/subscription-return.js';

const { contractTotalsOf, recordContractLinesMoney, SubscriptionContractService } = contractsEntry;

const { standard } = PLANS;
const calendar = addOn('bv-calendar-1', 'Calendar', ['CALENDAR'], 10, { yearlyNet: '100.00' });
const CALENDAR_BOOKING = `booking-${calendar.id}`;
const BY_THE_MONTH = 'MONTHLY';
const BY_THE_YEAR = 'YEARLY';
const MONTHS_A_YEAR = 12;

const sumOf = (charges) =>
    charges.reduce((cents, charge) => cents + toCents(charge.amountNet), 0) / 100;
/** What `entries` come to with 19 % on the net of each period charged, rounded for each. */
const grossOf = (entries) => {
    const periods = Map.groupBy(entries, ({ periodStart, periodEnd }) =>
        [periodStart.getTime(), periodEnd.getTime()].join(),
    );
    const gross = [...periods.values()].map((charges) =>
        Math.round((toCents(sumOf(charges)) * 119) / 100),
    );
    return gross.reduce((cents, one) => cents + one, 0) / 100;
};

const promotion = (on, net, value, type = 'intro') => ({
    id: `promotion-${on}`,
    type,
    value,
    label: 'Promotion',
    resolvedAmountNet: net,
    appliesTo: [on],
    billingCycle: 'monthly',
});
const forMonths = (on, net, months) => promotion(on, net, { price: 0, months });
const onPlan = (net, months) => forMonths('STANDARD', net, months);
const onCalendar = (net, months) => forMonths(calendar.bundleKey, net, months);
const agreed = (...promotions) =>
    discountLine(sumOf(promotions.map((one) => ({ amountNet: one.resolvedAmountNet }))), {
        promotions,
    });
const codeFor = (net, durationType, durationValue) =>
    discountLine(net, {
        promoCode: { code: 'CODE', durationType, durationValue, resolvedAmountNet: net },
    });
const derived = (sourceKey, net, metadata) =>
    line('discount', sourceKey, -net, { metadata: { generated: true, ...metadata } });
const calendarHeld = (net, until) =>
    derived('retirement-hold:r-1', net, {
        source: 'retirement',
        priceHold: {
            retirementId: 'r-1',
            subscriptionBundleId: CALENDAR_BOOKING,
            bundleVersionId: calendar.id,
            until,
            resolvedAmountNet: net,
        },
    });
const calendarReduced = (net) =>
    derived(`feature-withdrawal:fw-1:${CALENDAR_BOOKING}`, net, {
        source: 'feature-withdrawal',
        reduction: {
            withdrawalId: 'fw-1',
            line: 'bundle',
            key: calendar.bundleKey,
            subscriptionBundleId: CALENDAR_BOOKING,
            amountNet: net,
        },
    });

/**
 * The trial beside a contract agreed to with `lines`, converted, and every
 * month of the first contract period charged: the contract, and what the
 * account asks for that period.
 */
async function converted(t, { lines, from = 'MONTHLY', to = 'YEARLY', calendarBilled }) {
    const addOns = calendarBilled === undefined ? [] : [calendar];
    const trial = await aTrial(t, {
        subscription: trialOn(standard, {
            billingCycle: from,
            ...scheduled(standard, { pendingBillingCycle: to }),
        }),
        contracts: [contractOn(standard, { cycle: from, addOns, lines })],
        bookings: addOns.map((one) =>
            booked(one, {
                billingCycle: calendarBilled,
                agreement: null,
            }),
        ),
        versions: [calendar],
        withdrawn: [{ id: 'fw-1', featureKey: 'CALENDAR' }],
    });
    const contract = await trial.contractOf(await trial.convert());
    const months = to === 'YEARLY' ? MONTHS_A_YEAR : 1;
    for (let month = 0; month < months; month++) {
        const start = new Date(TRIAL_ENDED);
        start.setUTCMonth(start.getUTCMonth() + month);
        await trial.account.renew(hoursAfter(start, 1));
    }
    return { contract, account: trial.account, asked: sumOf(trial.account.ledger.rows) };
}

const discountsOf = ({ lineItems }) => lineItems.filter((one) => one.kind === 'discount');

// @requirement SC-PRIC-012 — A contract mixing rhythms totals one period of its own rhythm
// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a discount by the month in a contract by the year', () => {
    const cases = [
        ['nothing', [], undefined, 490],
        ['20 for two months', [agreed(onPlan(20, 2))], undefined, 450],
        ['10 for eleven months', [agreed(onPlan(10, 11))], undefined, 380],
        ['10 for twelve months', [agreed(onPlan(10, 12))], undefined, 370],
        ['10 for thirteen months, all of it at once', [agreed(onPlan(10, 13))], undefined, 360],
        ['10 for eighteen months', [agreed(onPlan(10, 18))], undefined, 310],
        ['more than the year costs', [agreed(onPlan(49, 18))], undefined, 0],
        [
            'a percentage, which names no duration',
            [agreed(promotion('STANDARD', 20, 40, 'percent'))],
            undefined,
            470,
        ],
        ['a code for three billing periods', [codeFor(10, 'BILLING_CYCLES', 3)], undefined, 460],
        ['a code used once', [codeFor(10, 'ONCE', null)], undefined, 480],
        ['one an application wrote itself', [line('discount', 'own', -20)], undefined, 470],
        ['nothing, beside an add-on', [], BY_THE_MONTH, 610],
        ['4 off the add-on for one month', [agreed(onCalendar(4, 1))], BY_THE_MONTH, 606],
        ['4 off the add-on for eleven months', [agreed(onCalendar(4, 11))], BY_THE_MONTH, 566],
        ['4 off the add-on for twelve months', [agreed(onCalendar(4, 12))], BY_THE_MONTH, 562],
        ['4 off the add-on for thirteen months', [agreed(onCalendar(4, 13))], BY_THE_MONTH, 562],
        ['the add-on free for three months', [agreed(onCalendar(10, 3))], BY_THE_MONTH, 580],
        [
            'more than the add-on costs, for three months',
            [agreed(onCalendar(25, 3))],
            BY_THE_MONTH,
            580,
        ],
        [
            'a percentage off the add-on, for its first month',
            [agreed(promotion(calendar.bundleKey, 5, 50, 'percent'))],
            BY_THE_MONTH,
            605,
        ],
        [
            'the plan and the add-on, for two months and three',
            [agreed(onPlan(20, 2), onCalendar(4, 3))],
            BY_THE_MONTH,
            558,
        ],
        [
            '4 off an add-on billed by the year, for thirteen months',
            [agreed(onCalendar(4, 13))],
            BY_THE_YEAR,
            538,
        ],
        [
            'more than such an add-on costs a month, for three months',
            [agreed(onCalendar(25, 3))],
            BY_THE_YEAR,
            560,
        ],
        [
            'the add-on’s price held until its fourth month begins',
            [calendarHeld(3, '2027-02-16T00:00:00.000Z')],
            BY_THE_MONTH,
            601,
        ],
        [
            'the add-on’s price held a moment longer',
            [calendarHeld(3, '2027-02-16T00:00:00.001Z')],
            BY_THE_MONTH,
            598,
        ],
        ['the add-on reduced for a feature withdrawn', [calendarReduced(4)], BY_THE_MONTH, 562],
        [
            // Two months cost nothing, ten cost 10 − 3 − 4.
            'the add-on free for two months, its price held and reduced',
            [
                agreed(onCalendar(10, 2)),
                calendarHeld(3, '2028-01-01T00:00:00.000Z'),
                calendarReduced(4),
            ],
            BY_THE_MONTH,
            520,
        ],
    ];
    for (const [what, lines, calendarBilled, costs] of cases) {
        test(`${what}: the year costs ${costs}`, async (t) => {
            const { contract, asked } = await converted(t, { lines, calendarBilled });
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
        });
    }

    test('stays on its line as it was agreed, and the account reads all of it', async (t) => {
        const { contract, account } = await converted(t, { lines: [agreed(onPlan(20, 2))] });
        const [discount] = discountsOf(contract);
        assert.deepEqual([discount.priceNet, discount.billingCycle], [-20, 'monthly']);
        assert.deepEqual(discount.metadata.promotionSnapshots, [onPlan(20, 2)]);
        assert.deepEqual(discount.metadata.takenOffInContractPeriod, {
            atOnceNet: 40,
            monthlyNet: [],
        });
        assert.deepEqual(
            account.entries().filter(([, source]) => source === 'discount'),
            [['2026-11-16', 'discount', 'activation', -40]],
        );
    });

    test('takes its tax off with the charge it comes off', async (t) => {
        const lines = [agreed(onPlan(9.99, 18), onCalendar(3.33, 5))];
        const { contract } = await converted(t, { lines, calendarBilled: BY_THE_MONTH });
        // The year is 490 − 179.82 = 310.18, five months are 10 − 3.33 = 6.67
        // and seven are 10: 369.11 + 5 × 7.94 + 7 × 11.90.
        assert.deepEqual(
            [contract.priceSnapshot.totalNet, contract.priceSnapshot.totalGross],
            [413.53, 492.11],
        );
    });

    // The year is 583.10. The add-on's first month is 10 − 3.01 − 1.02 = 5.97, so 7.10, and each
    // of the other eleven 10 − 1.02 = 8.98, so 10.69.
    const INTRO = agreed(onCalendar(3.01, 1));
    const HELD = calendarHeld(1.02, '2028-01-01T00:00:00.000Z');
    // A third takes 2.37 off four of the months: 3.60 in the first, so 4.28, and 6.61, so 7.87.
    const OTHER = agreed({ ...onCalendar(2.37, 4), id: 'promotion-other' });
    for (const [what, lines, gross] of [
        ['before the one that counts in every month', [INTRO, HELD], 707.79],
        ['after the one that counts in every month', [HELD, INTRO], 707.79],
        ['twice, around the one that counts in every month', [INTRO, HELD, OTHER], 696.51],
        ['twice, before the one that counts in every month', [OTHER, INTRO, HELD], 696.51],
        ['twice, after the one that counts in every month', [HELD, OTHER, INTRO], 696.51],
    ]) {
        test(`one that ends within the year, ${what}: ${gross} with the tax`, async (t) => {
            const { contract, account } = await converted(t, {
                lines,
                calendarBilled: BY_THE_MONTH,
            });
            assert.equal(grossOf(account.ledger.rows), gross, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalGross, gross, 'what the contract states');
        });
    }
});

// @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a discount by the year in a contract by the month', () => {
    const yearly = (net, months) => ({ ...agreed(onPlan(net, months)), billingCycle: 'yearly' });
    for (const [what, lines, costs] of [
        ['one year of it', [yearly(10, 12)], 39],
        ['a second year begun is taken off as well', [yearly(10, 18)], 29],
        ['more than the month costs', [yearly(100, 12)], 0],
    ]) {
        test(`${what}: the month costs ${costs}`, async (t) => {
            const { contract, asked } = await converted(t, {
                lines,
                from: 'YEARLY',
                to: 'MONTHLY',
            });
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
        });
    }
});

/**
 * A subscription by the month since October, on a plan at `plan` with DMS at 15
 * beside it, told on 15 October of a feature withdrawn from November: the
 * contract the announcement writes, and what the account asks for November.
 */
async function reduced({ plan = 49, lines = [], reductions }) {
    const OCTOBER = utc('2026-10-01');
    const NOVEMBER = utc('2026-11-01');
    const ANNOUNCED = utc('2026-10-15');
    const account = anAccount({
        subscription: {
            startedAt: OCTOBER,
            currentPeriodStart: OCTOBER,
            currentPeriodEnd: NOVEMBER,
        },
    });
    const { id: booking } = account.book({
        bundleVersionId: 'bv-dms',
        startedAt: OCTOBER,
        currentPeriodStart: OCTOBER,
        currentPeriodEnd: NOVEMBER,
        createdAt: OCTOBER,
    });
    const isReduced = { featuresSnapshot: ['EXPORT'] };
    await account.contract({
        effectiveFrom: OCTOBER,
        lineItems: [
            line('plan', 'STANDARD', plan, { sourceVersionId: 'pv-standard', ...isReduced }),
            line('bundle', 'DMS', 15, { sourceVersionId: 'bv-dms', ...isReduced }),
            ...lines,
        ],
    });
    await account.charge(OCTOBER);

    const withdrawal = account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey: 'EXPORT',
        effectiveFrom: NOVEMBER,
        liftedFrom: null,
        liftedAt: null,
    });
    const reach = (of, key, reductionNet, subscriptionBundleId) => ({
        line: of,
        key,
        label: key,
        subscriptionBundleId,
        billingCycle: 'MONTHLY',
        reductionNet,
    });
    account.told.at(-1).content = {
        kind: 'feature-withdrawn',
        withdrawalId: 'fw-1',
        featureKey: 'EXPORT',
        featureLabel: 'Export',
        lines: [
            reach('plan', 'STANDARD', reductions.plan, null),
            reach('bundle', 'DMS', reductions.dms, booking),
        ],
    };
    const { service: subscribers } = await subscribersFor(['t1']);
    const contracts = new SubscriptionContractService(account.contracts, subscribers);
    const announcement = new FeatureWithdrawalContractService(
        { list: async () => [withdrawal] },
        account.notices,
        { findForTenant: async () => account.subscription },
        contracts,
        { invalidateTenant() {} },
        discountsOverAccount(contracts, account),
        { listBySubscription: async () => account.bookings },
    );
    assert.equal(await announcement.recordReductions('t1', ANNOUNCED), 'written');
    await account.renew(NOVEMBER);
    return {
        account,
        contract: await contracts.findActiveByTenantId('t1', NOVEMBER),
        asked: sumOf(account.ledger.rows.filter((one) => one.periodStart >= NOVEMBER)),
    };
}

// @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a reduction beside the discounts of the contract in force', () => {
    const PLAN_FREE = onPlan(49, 3);
    const DMS_FREE = forMonths('DMS', 15, 3);
    const dmsHeld = (net) =>
        derived('retirement-hold:r-1', net, {
            source: 'retirement',
            priceHold: {
                retirementId: 'r-1',
                subscriptionBundleId: 'booking-1',
                bundleVersionId: 'bv-dms',
                until: '2027-10-01T00:00:00.000Z',
                resolvedAmountNet: net,
            },
        });
    const cases = [
        ['no discount', {}, { plan: 10, dms: 6 }, 48],
        ['the plan free', { lines: [agreed(PLAN_FREE)] }, { plan: 10, dms: 0 }, 15],
        ['both free', { lines: [agreed(PLAN_FREE, DMS_FREE)] }, { plan: 10, dms: 6 }, 0],
        ['only the add-on free', { lines: [agreed(DMS_FREE)] }, { plan: 10, dms: 6 }, 39],
        ['a plan that costs nothing', { plan: 0 }, { plan: 10, dms: 6 }, 9],
        [
            'a promotion, a price held and a reduction, a cent short of the add-on’s price',
            { lines: [agreed(forMonths('DMS', 5, 3)), dmsHeld(4)] },
            { plan: 0, dms: 5.99 },
            49.01,
        ],
        [
            'the same, a cent above it',
            { lines: [agreed(forMonths('DMS', 5, 3)), dmsHeld(4)] },
            { plan: 0, dms: 6.01 },
            49,
        ],
    ];
    for (const [what, world, reductions, costs] of cases) {
        test(`${what}: the month costs ${costs}`, async () => {
            const { contract, asked } = await reduced({ ...world, reductions });
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
        });
    }

    test('is on its line what it takes off, and in its mark what was named', async () => {
        const { contract } = await reduced({
            lines: [agreed(onPlan(45, 3))],
            reductions: { plan: 10, dms: 0 },
        });
        const reduction = discountsOf(contract).find((one) => one.metadata.reduction);
        assert.deepEqual([reduction.priceNet, reduction.metadata.reduction.amountNet], [-4, 10]);
    });
});

// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a contract a change writes in place of the one in force', () => {
    test('counts a price held for three months of an add-on beside a year: 601', async () => {
        const at = new Date('2026-10-20T08:00:00.000Z');
        const { bookings, contracts, freeze } = await aTenantThatEnded({
            ended: false,
            row: { canceledAt: null, canceledEffectiveAt: null },
        });
        const { id, bundleVersionId } = await bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: at,
        });

        await freeze.freezeOnPlanChange(TENANT, 'STANDARD', 'YEARLY', at, null, {
            retirementId: 'r-1',
            addOn: { bundleVersionId, subscriptionBundleId: id },
            priceHold: {
                amountNet: 3,
                until: new Date('2027-01-20T08:00:00.000Z'),
                lastDay: '2027-01-19',
            },
        });

        const [contract] = await contracts.list({ tenantId: TENANT });
        const { subtotalNet, discountNet, totalNet } = contract.priceSnapshot;
        assert.deepEqual([subtotalNet, discountNet, totalNet], [490 + 12 * 10, 9, 601]);
    });
});

// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('the contract of a return beside a reduction that ends within its first period', () => {
    const LIFTED = new Date('2026-11-05T00:00:00.000Z');
    for (const { choice, reductionNet, stated } of [
        // 16 of the days of its first period, from 20 October until 5 November.
        { choice: STANDARD_MONTHLY, reductionNet: 5, stated: [59, 2.58, 56.42] },
        { choice: STANDARD_YEARLY, reductionNet: 60, stated: [590, 2.63, 587.37] },
    ]) {
        const { billingCycle } = choice;
        test(`${billingCycle}: is written, with the reduction for the days left of it and nothing recorded`, async (t) => {
            const withdrawal = {
                id: 'fw-1',
                featureKey: 'REPORTS',
                effectiveFrom: new Date('2026-09-01T00:00:00.000Z'),
                liftedFrom: LIFTED,
                liftedAt: new Date('2026-10-01T00:00:00.000Z'),
            };
            const reduced = {
                line: 'plan',
                key: 'STANDARD',
                label: 'Standard',
                subscriptionBundleId: null,
                billingCycle,
                reductionNet,
            };
            const notice = {
                kind: 'feature-withdrawn',
                subject: 'fw-1',
                subscriptionId: SUBSCRIPTION,
                delivery: null,
                content: { withdrawalId: 'fw-1', featureLabel: 'Reports', lines: [reduced] },
            };
            const world = await aChargedTenant({
                reductions: { withdrawals: [withdrawal], told: [notice] },
            });
            await endedAtOnce(world, new Date('2026-10-10T08:00:00.000Z'));

            const { returned } = await comesBack(t, world, RETURN_AT, choice);

            const { subtotalNet, discountNet, totalNet } = returned.priceSnapshot;
            assert.deepEqual([subtotalNet, discountNet, totalNet], stated);
            const [reduction] = discountsOf(returned);
            assert.equal(reduction.priceNet, -discountNet);
            assert.equal(reduction.metadata.reduction.amountNet, reductionNet);
            assert.equal('takenOffInContractPeriod' in reduction.metadata, false);
        });
    }
});

// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a record of what a discount takes off that no platform wrote', () => {
    const plan = line('plan', 'STANDARD', 490, { billingCycle: 'yearly' });
    for (const [what, takenOffInContractPeriod] of [
        ['a negative amount', { atOnceNet: -5, monthlyNet: [] }],
        ['more months than a year has', { atOnceNet: 0, monthlyNet: Array(13).fill(1) }],
        ['no list of months', { atOnceNet: 5, monthlyNet: 5 }],
        ['nothing', null],
    ]) {
        test(`${what} is not read: the line counts as often as it falls due`, () => {
            const own = line('discount', 'own', -20, { metadata: { takenOffInContractPeriod } });
            assert.equal(contractTotalsOf([plan, own], 'yearly').totalNet, 250);
        });
    }
});

// @requirement SC-PRIC-137 — A contract counts each discount it names as often as its account takes it off
describe('a discount line an application takes over from a contract of the platform', () => {
    const NEXT_YEAR = new Date('2027-11-16T00:00:00.000Z');
    const MONEY = { currency: 'EUR', taxRate: 19 };
    // 490 less twelve times 20, with 19 % on the year and on each month.
    const COUNTED = { subtotalNet: 490, discountNet: 240, totalNet: 250, totalGross: 297.5 };

    /** The lines of a year at 490 with 20 off for two months, which the platform totals at 450. */
    async function platformsLines(t) {
        const { contract } = await converted(t, { lines: [agreed(onPlan(20, 2))] });
        assert.equal(contract.priceSnapshot.totalNet, 450);
        return contract.lineItems.map(
            ({ id: _id, contractId: _contract, createdAt: _at, ...line }) => line,
        );
    }
    const statedAs = (lineItems, totals) => ({
        tenantId: 't1',
        status: 'active',
        effectiveFrom: NEXT_YEAR,
        effectiveUntil: null,
        priceSnapshot: { currency: 'EUR', billingCycle: 'yearly', vatRate: 19, ...totals },
        lineItems,
    });
    async function anApplication() {
        const repository = new FakeSubscriptionContractRepository();
        const { service: subscribers } = await subscribersFor(['t1']);
        return { repository, contracts: new SubscriptionContractService(repository, subscribers) };
    }
    /** The offer an application made of `lines` as its own, at the totals it counted. */
    const offerOf = (lines) => ({
        id: 'offer-1',
        status: 'consumed',
        planVersionId: 'pv-standard-1',
        bundleVersionIds: [],
        billingCycle: 'yearly',
        lineItems: lines.map((one) => ({
            ...one,
            metadata: one.metadata && { ...one.metadata, generated: false },
        })),
        priceBreakdown: {
            currency: 'EUR',
            billingCycle: 'yearly',
            vatRate: 19,
            regularNet: COUNTED.subtotalNet,
            effectiveNet: COUNTED.totalNet,
            effectiveGross: COUNTED.totalGross,
        },
    });

    for (const [what, write] of [
        [
            'at the totals it counted',
            (contracts, lines) => contracts.create(statedAs(lines, COUNTED)),
        ],
        [
            'at the totals of the lines it recorded',
            (contracts, lines) => {
                const recorded = recordContractLinesMoney(lines, MONEY);
                return contracts.create(statedAs(recorded, contractTotalsOf(recorded, 'yearly')));
            },
        ],
        [
            'in place of the contract in force',
            async (contracts, lines) => {
                const data = statedAs(lines, COUNTED);
                await contracts.create({ ...data, effectiveFrom: TRIAL_ENDED });
                return (await contracts.replaceActiveContract('t1', data, NEXT_YEAR)).next;
            },
        ],
        [
            'as a successor it writes itself',
            async (contracts, lines) => {
                const data = statedAs(lines, COUNTED);
                const previous = await contracts.create({ ...data, effectiveFrom: TRIAL_ENDED });
                return contracts.writeSuccessor(previous, data, NEXT_YEAR);
            },
        ],
        [
            'in place of a contract that has not begun',
            async (contracts, lines) => {
                const data = statedAs(lines, COUNTED);
                return contracts.replaceBeforeItBegins(await contracts.create(data), data);
            },
        ],
        [
            'where it converts a trial',
            (contracts, lines) => contracts.writeForAConversion(null, statedAs(lines, COUNTED)),
        ],
        [
            'on an offer of its own',
            (contracts, lines) =>
                contracts.createFromOffer(offerOf(lines), {
                    tenantId: 't1',
                    effectiveFrom: NEXT_YEAR,
                }),
        ],
    ]) {
        test(`counts as often as its rhythm falls due, ${what}`, async (t) => {
            const lines = await platformsLines(t);
            const { contracts } = await anApplication();
            const { priceSnapshot, lineItems } = await write(contracts, lines);
            const { subtotalNet, discountNet, totalNet, totalGross } = priceSnapshot;
            assert.deepEqual({ subtotalNet, discountNet, totalNet, totalGross }, COUNTED);
            const [discount] = discountsOf({ lineItems });
            assert.equal('takenOffInContractPeriod' in discount.metadata, false);
            assert.deepEqual(discount.metadata.promotionSnapshots, [onPlan(20, 2)]);
        });
    }

    test('is refused at the total of the contract it comes from, which counted two months', async (t) => {
        const lines = await platformsLines(t);
        const { contracts, repository } = await anApplication();
        const platforms = { ...COUNTED, discountNet: 40, totalNet: 450, totalGross: 535.5 };
        await assert.rejects(contracts.create(statedAs(lines, platforms)), (error) => {
            const { code, params } = error.getResponse();
            assert.equal(code, 'SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP');
            assert.deepEqual(
                [params.field, params.lines, params.stated],
                ['priceSnapshot.discountNet', 240, 40],
            );
            return true;
        });
        assert.deepEqual(await repository.list({ tenantId: 't1' }), []);
    });

    test('has no way in the package to keep the record', () => {
        for (const inner of ['withComposedLines', 'recordComposedLinesMoney', 'withTakenOff']) {
            assert.equal(inner in contractsEntry, false, inner);
        }
    });
});
