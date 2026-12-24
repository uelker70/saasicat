// Whose discount is it? An add-on given for free costs the tenant nothing, and
// nothing comes back where it ends; the plan beside it is owed whole, and its
// rest is worth what was paid for it. So a promotion on an add-on is charged
// beside the add-on's own charge, and whatever ends, is replaced or is reduced
// moves what it is on alone.
//
// What the account holds is held against a second reckoning that calls nothing
// of the platform (`owed`): every period of an item costs its price less the
// discounts on that item, never below nothing, spread evenly over its days, and
// the tenant owes the days up to the end that gives a rest back.
//
// STANDARD at 49 a month and DMS at 15 from 1 November 2026, thirty days.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import { APRIL, anAprilInvoiced, archive, on, standard } from './helpers/an-invoiced-account.js';
import { anAccount, discountLine, line, utc } from './helpers/charge-journal.js';

const DAY_MS = 86_400_000;
const NOVEMBER = utc('2026-11-01');
const HALF = utc('2026-11-16');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const FEBRUARY_16 = utc('2027-02-16');
const DMS = 'booking-1';

const PLANS = {
    STANDARD: { monthly: 49, yearly: 490 },
    BUSINESS: { monthly: 99, yearly: 990 },
};
const DMS_NET = 15;
const DMS_PRICES = { monthly: DMS_NET, yearly: 150 };
/** Of DMS's 150 a year, from 1 December to 16 November, where the plan's year ends: 350 of 365 days. */
const UP_TO_THE_PLANS_YEAR = 143.84;

const daysBetween = (from, to) => Math.round((to - from) / DAY_MS);

/** What a tenant owes of one period: `less` is taken off a month from `less.from` on. */
function owed({ from, to, price, off = 0, until = to, less = null }) {
    const length = daysBetween(from, to);
    const perDay = Math.max(0, price - off) / length;
    let sum = 0;
    for (let day = 0; day < daysBetween(from, until); day++) {
        const isReduced = less !== null && day >= daysBetween(from, less.from);
        sum += isReduced ? Math.max(0, perDay - less.net / length) : perDay;
    }
    return sum;
}

const generated = (key, net, metadata) =>
    line('discount', key, -net, { metadata: { generated: true, ...metadata } });

const promotion = (on, net, months = 1) => ({
    id: `intro-${on}`,
    type: 'intro',
    value: { price: 0, months },
    label: 'Intro',
    resolvedAmountNet: net,
    appliesTo: [on],
    billingCycle: 'monthly',
});

/** The offer's one discount line: each promotion for `months` on what it names. */
function offered({ onPlan = 0, onDms = 0, months }) {
    const promotions = [
        ...(onPlan ? [promotion('STANDARD', onPlan, months)] : []),
        ...(onDms ? [promotion('DMS', onDms, months)] : []),
    ];
    return promotions.length > 0 ? [discountLine(onPlan + onDms, { promotions })] : [];
}

const planLine = (key, billingCycle = 'monthly') =>
    line('plan', key, PLANS[key][billingCycle], {
        billingCycle,
        sourceVersionId: `pv-${key.toLowerCase()}-${billingCycle}`,
        featuresSnapshot: ['EXPORT'],
    });
const dmsLine = (billingCycle = 'monthly') =>
    line('bundle', 'DMS', DMS_PRICES[billingCycle], {
        billingCycle,
        sourceVersionId: 'bv-dms',
        featuresSnapshot: ['EXPORT'],
    });
const heldLine = (net) =>
    generated('hold-dms', net, {
        priceHold: {
            subscriptionBundleId: DMS,
            bundleVersionId: 'bv-dms',
            until: '2027-03-01T00:00:00.000Z',
            resolvedAmountNet: net,
        },
    });
const reducedLine = ({ on, net }) =>
    generated(`feature-withdrawal:fw-1:${on}`, net, {
        source: 'feature-withdrawal',
        reduction: {
            withdrawalId: 'fw-1',
            line: on === 'DMS' ? 'bundle' : 'plan',
            key: on,
            subscriptionBundleId: on === 'DMS' ? DMS : null,
            amountNet: net,
        },
    });

const withdrawn = (account, effectiveFrom) =>
    account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey: 'EXPORT',
        effectiveFrom,
        liftedFrom: null,
        liftedAt: null,
    });

const IN_NOVEMBER = {
    startedAt: NOVEMBER,
    currentPeriodStart: NOVEMBER,
    currentPeriodEnd: DECEMBER,
};
const bookDms = (account, at = NOVEMBER, rest = {}) =>
    account.book({
        bundleVersionId: 'bv-dms',
        startedAt: at,
        currentPeriodStart: at,
        currentPeriodEnd: DECEMBER,
        createdAt: at,
        ...rest,
    });

/**
 * An account charged on 1 November: `onPlan` and `onDms` a month off each for
 * `months`, DMS's price `held` lower, a feature withdrawn that takes
 * `less.net` a month off `less.on` from `less.from`, and DMS booked at
 * `bookedAt`, or by nobody with null.
 */
async function concluded({
    onPlan = 0,
    onDms = 0,
    months = 1,
    held = 0,
    less = null,
    bookedAt = NOVEMBER,
} = {}) {
    const account = anAccount({ subscription: IN_NOVEMBER });
    if (bookedAt && bookedAt <= NOVEMBER) bookDms(account, bookedAt);
    if (less) withdrawn(account, less.from);
    await account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: [
            planLine('STANDARD'),
            dmsLine(),
            ...offered({ onPlan, onDms, months }),
            ...(held ? [heldLine(held)] : []),
            ...(less ? [reducedLine(less)] : []),
        ],
    });
    await account.charge(NOVEMBER);
    if (bookedAt && bookedAt > NOVEMBER) {
        bookDms(account, bookedAt);
        await account.charge(bookedAt);
    }
    if (less) await account.charge(less.from);
    return account;
}

async function changedTo(account, at, lineItems) {
    await account.supersede(at);
    await account.contract({ effectiveFrom: at, lineItems });
}

/** The line a change writes for DMS, which it ends at `at` because it holds DMS whole. */
const coveredLine = (at) =>
    generated(`covered-add-on:${DMS}:${at.toISOString()}`, 0, {
        source: 'covered-add-on',
        subscriptionBundleId: DMS,
        bundleVersionId: 'bv-dms',
        endedAt: at.toISOString(),
    });

/** Something comes to hold DMS whole at `at`, which ends it; the plan runs on in `planCycle`. */
async function dmsCovered(account, at, { planCycle = 'monthly' } = {}) {
    account.endedByChange(at, DMS);
    await changedTo(account, at, [planLine('STANDARD', planCycle), coveredLine(at)]);
    await account.charge(at);
}

/**
 * The plan turns yearly at `at`, onto one that holds DMS where `covers` says
 * so. DMS turns yearly with it once its month is over where `follows` does.
 */
async function turnsYearly(account, at, { covers = false, follows = false } = {}) {
    if (covers) account.endedByChange(at, DMS);
    if (follows) account.bookings[0].billingCycle = null;
    await changedTo(
        account,
        at,
        covers
            ? [planLine('BUSINESS', 'yearly'), coveredLine(at)]
            : [planLine('STANDARD', 'yearly'), dmsLine(follows ? 'yearly' : 'monthly')],
    );
    Object.assign(account.subscription, {
        billingCycle: 'YEARLY',
        billingAnchorDay: at.getUTCDate(),
    });
    account.roll(
        at,
        new Date(Date.UTC(at.getUTCFullYear() + 1, at.getUTCMonth(), at.getUTCDate())),
    );
    await account.charge(at);
}

/** The plan turns monthly at `at`, with DMS's months beside it. */
async function turnsMonthly(account, at) {
    await changedTo(account, at, [planLine('STANDARD'), dmsLine()]);
    const [month, day] = [at.getUTCMonth(), at.getUTCDate()];
    Object.assign(account.subscription, { billingCycle: 'MONTHLY', billingAnchorDay: day });
    account.roll(at, new Date(Date.UTC(at.getUTCFullYear(), month + 1, day)));
    await account.renew(at);
}

/** The renewal job on each of `days`. */
async function renewedOn(account, ...days) {
    for (const day of days) await account.renew(utc(day));
}

/** The subscription ends at once at `at`, over a feature withdrawn: every rest is credited. */
async function endedAtOnce(account, at) {
    const isWithdrawn = account.told.some(({ kind }) => kind === 'feature-withdrawn');
    if (!isWithdrawn) withdrawn(account, at);
    account.endAtOnce(at);
    const running = await account.contracts.findActiveByTenantId('t1', at);
    await account.contracts.terminate(running.id, {
        tenantId: running.tenantId,
        effectiveUntil: at,
    });
    await account.charge(at);
}

/** December, with DMS until `until`. */
async function decemberBegins(account, { until = null } = {}) {
    account.roll(DECEMBER, JANUARY);
    for (const booking of account.bookings) {
        Object.assign(booking, {
            currentPeriodStart: DECEMBER,
            currentPeriodEnd: until ?? JANUARY,
            canceledAt: until && NOVEMBER,
            canceledEffectiveAt: until,
        });
    }
    await account.charge(DECEMBER);
}

const centsOf = (account) =>
    account.ledger.rows.reduce((sum, { amountNet }) => sum + toCents(amountNet), 0);
/** Everything the account asks, in euros. */
const asks = (account) => centsOf(account) / 100;

/** A run repeated writes nothing. */
async function writesNothingMore(account) {
    const before = account.entries();
    await account.charge(account.ledger.rows.at(-1).bookedAt);
    assert.deepEqual(account.entries(), before);
}

/** What `periods` owe together, to the cent. */
const owedTogether = (...periods) =>
    Math.round(periods.reduce((sum, period) => sum + owed(period), 0) * 100) / 100;

const november = (price, rest = {}) => ({ from: NOVEMBER, to: DECEMBER, price, ...rest });
const december = (price, rest = {}) => ({ from: DECEMBER, to: JANUARY, price, ...rest });
const yearFrom = (from, price) => ({
    from,
    to: utc(`2027-${from.toISOString().slice(5, 10)}`),
    price,
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
describe('a promotion on an add-on goes with the add-on', () => {
    const cases = [
        {
            what: 'the add-on ends inside the month: nothing was paid for it, so nothing comes back',
            given: { onDms: 15 },
            happens: (account) => dmsCovered(account, HALF),
            owes: [november(49), november(DMS_NET, { off: 15, until: HALF })],
        },
        {
            what: 'the plan turns yearly: its rest is worth what was paid for the plan',
            given: { onDms: 15 },
            happens: (account) => turnsYearly(account, HALF),
            owes: [november(49, { until: HALF }), yearFrom(HALF, 490)],
        },
        {
            what: 'the plan turns yearly onto one that holds the add-on, whose price was held too',
            given: { onDms: 15, held: 5 },
            happens: (account) => turnsYearly(account, HALF, { covers: true }),
            owes: [november(49, { until: HALF }), yearFrom(HALF, 990)],
        },
        {
            what: 'both are free and both end at once: nothing is paid out',
            given: { onPlan: 49, onDms: 15 },
            happens: (account) => endedAtOnce(account, HALF),
            owes: [],
        },
        {
            what: 'both are free and a feature of the plan is withdrawn: there is nothing to reduce',
            given: {
                onPlan: 49,
                onDms: 15,
                less: { on: 'STANDARD', net: 10, from: utc('2026-11-05') },
            },
            owes: [],
        },
        {
            what: 'a feature of the free add-on is withdrawn: there is nothing to reduce',
            given: { onDms: 15, less: { on: 'DMS', net: 6, from: utc('2026-11-05') } },
            owes: [november(49)],
        },
        {
            what: 'the contract names the add-on and nobody books it: the plan is owed whole',
            given: { onDms: 15, bookedAt: null },
            owes: [november(49)],
        },
        {
            what: 'the add-on is booked three days in: its promotion takes the days it is charged',
            given: { onDms: 5, bookedAt: utc('2026-11-04') },
            // Twenty-seven of the thirty days.
            owes: [november(49), { from: utc('2026-11-04'), to: DECEMBER, price: 13.5, off: 4.5 }],
        },
        {
            what: 'its price is held as well: both together take what it costs, and no more',
            given: { onDms: 15, held: 5 },
            owes: [november(49)],
        },
        {
            what: 'the promotion leaves less than the price held takes off',
            given: { onDms: 12, held: 5 },
            owes: [november(49)],
        },
        {
            what: 'its price is held and its last month is short: the hold takes the days charged',
            given: { held: 5 },
            happens: (account) => decemberBegins(account, { until: utc('2026-12-11') }),
            owes: [
                november(49),
                november(DMS_NET, { off: 5 }),
                december(49),
                december(DMS_NET, { off: 5, until: utc('2026-12-11') }),
            ],
        },
        {
            what: 'its last month is short, and then everything ends: the rest is the plan’s own',
            given: { onDms: 15, months: 3 },
            happens: async (account) => {
                await decemberBegins(account, { until: utc('2026-12-11') });
                await endedAtOnce(account, utc('2026-12-16'));
            },
            owes: [november(49), december(49, { until: utc('2026-12-16') })],
        },
    ];

    for (const { what, given, happens = async () => {}, owes } of cases) {
        test(what, async () => {
            const account = await concluded(given);
            await happens(account);
            assert.equal(asks(account), owedTogether(...owes));
            await writesNothingMore(account);
        });
    }

    test('one line on both: the plan’s part beside the plan, the add-on’s beside the add-on', async () => {
        const account = await concluded({ onPlan: 20, onDms: 15 });
        assert.deepEqual(account.discounts(), [
            ['2026-11-01', 'intro-STANDARD', 'activation', -20],
            ['2026-11-01', `intro-STANDARD@${DMS}`, 'bundleBooking', -15],
        ]);
    });

    test('two promotions on the add-on come off it together, and a code off the plan alone', async () => {
        const account = anAccount({ subscription: IN_NOVEMBER });
        bookDms(account);
        const promotions = [promotion('DMS', 6), { ...promotion('DMS', 12), id: 'second' }];
        const promoCode = { code: 'WELCOME', durationType: 'ONCE', resolvedAmountNet: 40 };
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                planLine('STANDARD'),
                dmsLine(),
                discountLine(55, { promotions, promoCode }),
            ],
        });
        await account.charge(NOVEMBER);
        assert.deepEqual(account.discounts(), [
            ['2026-11-01', 'WELCOME', 'activation', -40],
            ['2026-11-01', `WELCOME@${DMS}`, 'bundleBooking', -15],
        ]);
    });

    test('a percentage off, which names no duration, takes the add-on’s first month', async () => {
        const account = anAccount({ subscription: IN_NOVEMBER });
        bookDms(account);
        const half = { ...promotion('DMS', 7.5), type: 'percent', value: 50 };
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [planLine('STANDARD'), dmsLine(), discountLine(7.5, { promotions: [half] })],
        });
        await account.charge(NOVEMBER);
        await decemberBegins(account);
        assert.deepEqual(account.discounts(), [
            ['2026-11-01', `intro-DMS@${DMS}`, 'bundleBooking', -7.5],
        ]);
    });

    test('counts from the first month that begins with it, where it is agreed inside one', async () => {
        const account = anAccount({ subscription: IN_NOVEMBER });
        await account.contract({ effectiveFrom: NOVEMBER, lineItems: [planLine('STANDARD')] });
        await account.charge(NOVEMBER);
        bookDms(account, HALF);
        const lineItems = [planLine('STANDARD'), dmsLine(), ...offered({ onDms: 15, months: 1 })];
        await changedTo(account, HALF, lineItems);
        await account.charge(HALF);
        assert.equal(asks(account), 49 + 7.5);

        await decemberBegins(account);
        assert.equal(asks(account), 49 + 7.5 + 49);
    });

    test('ends with the agreement: the add-on booked after it is owed whole', async () => {
        const account = await concluded({ onDms: 15, months: 3 });
        const running = await account.contracts.findActiveByTenantId('t1', NOVEMBER);
        await account.contracts.terminate(running.id, {
            tenantId: running.tenantId,
            effectiveUntil: DECEMBER,
        });
        await account.contract({
            effectiveFrom: DECEMBER,
            lineItems: [planLine('STANDARD'), dmsLine()],
        });
        await decemberBegins(account);
        assert.equal(asks(account), 49 + 49 + 15);
    });

    test('is not lost where the add-on is charged while the plan waits for its contract', async () => {
        const account = anAccount({ subscription: IN_NOVEMBER });
        bookDms(account);
        const lineItems = [planLine('STANDARD'), dmsLine(), ...offered({ onDms: 15, months: 1 })];
        await account.contract({ effectiveFrom: NOVEMBER, lineItems });
        const { planVersion } = account.subscription;
        account.subscription.planVersion = { id: 'pv-other', planId: 'OTHER' };
        await account.charge(NOVEMBER);
        assert.equal(asks(account), 0);

        account.subscription.planVersion = planVersion;
        await account.charge(NOVEMBER);
        assert.equal(asks(account), 49);
    });

    test('is not the plan’s part of what a period opened costs', async () => {
        const account = anAccount({
            subscription: { ...IN_NOVEMBER, status: 'CANCELED', canceledEffectiveAt: NOVEMBER },
        });
        bookDms(account);
        const lineItems = [planLine('STANDARD'), dmsLine(), ...offered({ onDms: 15, months: 1 })];
        const opened = await account.service.chargesOfOpening('t1', {
            billingCycle: 'MONTHLY',
            planVersionId: null,
            periodStart: NOVEMBER,
            periodEnd: DECEMBER,
            timeZone: 'UTC',
            contract: account.contractData({ effectiveFrom: NOVEMBER, lineItems }),
        });
        assert.deepEqual([opened.dueNet, opened.planNet], [49, 49]);
    });
});

// @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
describe('what is left of a promotion on an add-on, the rhythm changed', () => {
    const PLAN = owedTogether(november(49, { until: HALF }), yearFrom(HALF, 490));
    const free = (months, onDms = 15) => concluded({ onDms, months });

    test('stays with an add-on that keeps its months beside a year of the plan', async () => {
        const account = await free(3);
        await turnsYearly(account, HALF);
        assert.equal(asks(account), PLAN);

        // Its second period runs up to the plan's day; the third month ends within it.
        await renewedOn(account, '2026-12-01', '2027-01-16');
        assert.equal(asks(account), PLAN);
        await writesNothingMore(account);

        await renewedOn(account, '2027-02-16');
        assert.equal(asks(account), PLAN + 15);
    });

    test('ends with an add-on that ends: nothing was paid ahead for it', async () => {
        const account = await free(3);
        await turnsYearly(account, HALF);
        await renewedOn(account, '2026-12-01');
        await dmsCovered(account, utc('2026-12-10'), { planCycle: 'yearly' });
        assert.equal(asks(account), PLAN);
    });

    test('comes off the first year of an add-on that follows the plan, and comes back with it', async () => {
        const account = await free(3);
        await turnsYearly(account, HALF, { follows: true });
        await renewedOn(account, '2026-12-01');
        // Up to the day the plan's year ends, 350 of 365 days: 143.84 of 150.
        // Two months are left of the three: 30 off it.
        assert.equal(asks(account), PLAN + UP_TO_THE_PLANS_YEAR - 30);
        await writesNothingMore(account);

        const to = utc('2027-11-16');
        const year = { from: DECEMBER, to, price: UP_TO_THE_PLANS_YEAR, off: 30 };
        const ended = utc('2027-01-10');
        assert.deepEqual(account.ledger.rows.at(-1).periodEnd, year.to);
        await dmsCovered(account, ended, { planCycle: 'yearly' });
        assert.equal(asks(account), PLAN + owedTogether({ ...year, until: ended }));
    });

    test('is what each month left costs, where the promotion is worth more than the add-on', async () => {
        const account = await free(3, 20);
        await turnsYearly(account, HALF, { follows: true });
        await renewedOn(account, '2026-12-01');
        assert.equal(asks(account), PLAN + UP_TO_THE_PLANS_YEAR - 30);
    });

    test('is what each month left costs, where the add-on costs less by then', async () => {
        const account = await free(6);
        const cheaper = { ...dmsLine(), priceNet: 4 };
        await changedTo(account, DECEMBER, [planLine('STANDARD'), cheaper]);
        await renewedOn(account, '2026-12-01');
        assert.equal(asks(account), 49 + 49);

        await turnsYearly(account, JANUARY, { follows: true });
        await renewedOn(account, '2027-01-01');
        // Four months are left, at 4 each.
        assert.equal(asks(account), 49 + 49 + 490 + 150 - 16);
    });

    test('is taken once: the add-on ended after it, and booked again', async () => {
        const account = await free(24, 5);
        await turnsYearly(account, HALF, { follows: true });
        await renewedOn(account, '2026-12-01');
        // Twenty-three months of 5.
        assert.equal(asks(account), 49 / 2 + 490 + 10 + UP_TO_THE_PLANS_YEAR - 115);
        const ended = utc('2027-01-10');
        await dmsCovered(account, ended, { planCycle: 'yearly' });
        const before = asks(account);

        await changedTo(account, ended, [planLine('STANDARD', 'yearly'), dmsLine('yearly')]);
        const again = { billingCycle: null, currentPeriodEnd: utc('2027-11-16') };
        bookDms(account, utc('2027-02-01'), again);
        await account.charge(utc('2027-02-01'));
        const [charge, ...rest] = account.ledger.rows.slice(-1);
        assert.deepEqual([charge.source, charge.sourceRef, rest], ['bundle', 'booking-2', []]);
        assert.equal(asks(account), Math.round((before + charge.amountNet) * 100) / 100);
    });

    test('is taken once: the add-on turns yearly beside the plan’s months, and back', async () => {
        const account = await free(24, 5);
        const [dms] = account.bookings;
        const turns = async (cycle, start, end) => {
            await changedTo(account, start, [planLine('STANDARD'), dmsLine(cycle)]);
            Object.assign(dms, {
                billingCycle: cycle.toUpperCase(),
                currentPeriodStart: start,
                currentPeriodEnd: end,
            });
            await account.charge(start);
            const day = start.toISOString().slice(0, 10);
            const ofDms = account.entries().filter(([from, , , net]) => from === day && net !== 49);
            return ofDms.map(([, source, , net]) => [source, net]);
        };
        assert.deepEqual(await turns('yearly', DECEMBER, utc('2027-12-01')), [
            ['bundle', 150],
            ['discount', -115],
        ]);
        // Eleven of the promotion's months are still to come, and were paid out with the rest.
        assert.deepEqual(await turns('monthly', utc('2027-12-01'), utc('2028-01-01')), [
            ['bundle', 15],
        ]);
    });

    test('runs its months out where the plan turns yearly and back, whose own is over', async () => {
        const account = await concluded({ onPlan: 20, onDms: 15, months: 6 });
        await turnsYearly(account, HALF);
        await renewedOn(account, '2026-12-01', '2027-01-16');
        await turnsMonthly(account, FEBRUARY_16);
        const before = asks(account);
        // Six months from November: DMS is free up to the period that begins in April,
        // and what was left of the plan's 20 went with its year.
        await renewedOn(account, '2027-03-16', '2027-04-16');
        assert.equal(asks(account), before + 2 * 49);
        await renewedOn(account, '2027-05-16');
        assert.equal(asks(account), before + 3 * 49 + 15);
    });

    test('is there for an add-on booked after the plan turned yearly', async () => {
        const account = await concluded({ onDms: 15, months: 3, bookedAt: null });
        await turnsYearly(account, HALF);
        bookDms(account, HALF, { currentPeriodEnd: utc('2026-12-16') });
        await account.charge(HALF);
        assert.equal(asks(account), PLAN);
    });
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
describe('an entry that took a promotion on an add-on off the plan', () => {
    /** November as it was charged with one entry for the plan's `onPlan` and DMS's 15. */
    async function chargedInOne({ onPlan = 0 } = {}) {
        const account = await concluded({ onPlan, onDms: 15, months: 3, bookedAt: null });
        const [plan] = account.ledger.rows;
        const { lineItems } = await account.contracts.findById(plan.contractId);
        const { id, sourceKey } = lineItems.find((item) => item.kind === 'discount');
        account.ledger.rows.splice(1);
        await account.ledger.recordCharges([
            {
                ...plan,
                contractLineItemId: id,
                source: 'discount',
                sourceRef: sourceKey,
                amountNet: -(onPlan + 15),
            },
        ]);
        return account;
    }

    for (const onPlan of [0, 20, 49]) {
        test(`beside ${onPlan} off the plan: the add-on booked after it gets the month’s promotion once`, async () => {
            const account = await chargedInOne({ onPlan });
            bookDms(account);
            await account.charge(utc('2026-11-04'));
            // November holds the one entry; December is charged item by item.
            assert.equal(asks(account), 49 - onPlan);

            await decemberBegins(account);
            assert.equal(asks(account), 2 * (49 - onPlan));
            await writesNothingMore(account);
        });
    }

    /** The plan's first year as it was charged with `net` off it in one entry, DMS's months left among them. */
    async function restTakenInOne(account, net) {
        const promoted = account.ledger.rows.find(({ source }) => source === 'discount');
        const { lineItems } = await account.contracts.findById(promoted.contractId);
        const { sourceKey } = lineItems.find((item) => item.kind === 'discount');
        const { rows } = account.ledger;
        const isOfTheYear = (row) => row.origin === 'planChange';
        const plan = rows.find((row) => row.source === 'plan' && isOfTheYear(row));
        const own = rows.findIndex((row) => row.source === 'discount' && isOfTheYear(row));
        if (own >= 0) rows.splice(own, 1);
        const { contractId, contractLineItemId } = promoted;
        const entry = { source: 'discount', sourceRef: sourceKey, amountNet: -net };
        await account.ledger.recordCharges([{ ...plan, contractId, contractLineItemId, ...entry }]);
    }

    for (const { what, net, onPlan, follows, dms } of [
        { what: 'whole, the add-on keeping its months', net: 30, dms: 7.5 },
        { what: 'whole, the add-on following', net: 30, follows: true, dms: UP_TO_THE_PLANS_YEAR },
        { what: 'whole, with the plan’s own', net: 70, onPlan: 20, dms: 7.5 },
        { what: 'for the plan alone', net: 40, onPlan: 20, dms: 0 },
    ]) {
        test(`the rest taken ${what}: the add-on’s next period is charged ${dms}`, async () => {
            const account = await concluded({ onPlan, onDms: 15, months: 3 });
            await turnsYearly(account, HALF, { follows });
            await restTakenInOne(account, net);
            const before = asks(account);
            await renewedOn(account, '2026-12-01');
            assert.equal(asks(account), before + dms);
            await writesNothingMore(account);
        });
    }

    test('the rest taken whole, and a promotion that runs into the plan’s second year', async () => {
        const account = await concluded({ onDms: 15, months: 24 });
        await turnsYearly(account, HALF);
        await restTakenInOne(account, 23 * 15);
        await renewedOn(account, '2026-12-01');
        for (let month = 0; month < 11; month++) {
            await account.renew(new Date(Date.UTC(2027, month, 16)));
        }
        const before = asks(account);
        await renewedOn(account, '2027-12-16');
        assert.equal(asks(account), before + 15);
    });

    test('the rest taken whole, and the plan back to monthly while the promotion still runs', async () => {
        const account = await concluded({ onPlan: 20, onDms: 1, months: 12 });
        await renewedOn(account, '2026-12-01');
        await turnsYearly(account, utc('2026-12-10'));
        // Ten months of each are left from January on.
        await restTakenInOne(account, 10 * 21);
        await renewedOn(account, '2027-01-01', '2027-02-10');
        await turnsMonthly(account, FEBRUARY_16);
        const before = asks(account);
        await renewedOn(account, '2027-03-16', '2027-04-16');
        // DMS up to the plan's new day, 10 to 16 March: 3.21 of 15.
        assert.equal(toCents(asks(account)), toCents(before + 2 * (49 + 15) + 3.21));
    });
});

// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('an invoice cancelled over an add-on given for free', () => {
    // April at 49 and the archive at 10, free: what is owed of each line after.
    for (const { owed, asks: left } of [
        { owed: { bundle: 0 }, asks: 49 },
        { owed: { bundle: 5 }, asks: 49 },
        { owed: { plan: 24.5 }, asks: 24.5 },
    ]) {
        test(`owed at ${JSON.stringify(owed)}: ${left}, the promotion following the add-on alone`, async () => {
            const free = discountLine(10, { promotions: [promotion('ARCHIVE', 10)] });
            const world = await anAprilInvoiced({
                lines: [standard(), archive(), free],
                withdrawnFrom: APRIL,
            });
            await world.cancel(world.april, owed, on('04-10'));
            assert.equal(world.asks(), left);
        });
    }
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
// @requirement SC-BUN-096 — An early switch to a dearer replacement holds the add-on's price until the date
test('whatever is discounted, held, reduced and ended, the account asks what is owed of each item', async () => {
    const FROM = utc('2026-11-05');
    const ends = {
        'nothing ends': { happens: async () => {} },
        'something holds the add-on': {
            happens: (account) => dmsCovered(account, HALF),
            dms: HALF,
        },
        'the plan turns yearly': {
            happens: (account) => turnsYearly(account, HALF),
            plan: HALF,
            opens: yearFrom(HALF, 490),
        },
        'the plan turns yearly and holds the add-on': {
            happens: (account) => turnsYearly(account, HALF, { covers: true }),
            plan: HALF,
            dms: HALF,
            opens: yearFrom(HALF, 990),
        },
        'both end at once': {
            happens: (account) => endedAtOnce(account, HALF),
            plan: HALF,
            dms: HALF,
        },
    };
    const reductions = [null, { on: 'STANDARD', net: 10 }, { on: 'DMS', net: 6 }];
    const off = [];
    for (const onPlan of [0, 20, 49, 60])
        for (const onDms of [0, 5, 15, 20])
            for (const held of [0, 5])
                for (const reduced of reductions)
                    for (const [what, { happens, plan, dms, opens }] of Object.entries(ends)) {
                        const less = reduced && { ...reduced, from: FROM };
                        const account = await concluded({ onPlan, onDms, held, less });
                        await happens(account);
                        const lessOf = (item) => (less?.on === item ? less : null);
                        const owes = owedTogether(
                            november(49, { off: onPlan, until: plan, less: lessOf('STANDARD') }),
                            november(DMS_NET, {
                                off: onDms + held,
                                until: dms,
                                less: lessOf('DMS'),
                            }),
                            ...(opens ? [opens] : []),
                        );
                        // Each entry is rounded to the cent of its own.
                        if (Math.abs(asks(account) - owes) <= 0.03) continue;
                        const given = { onPlan, onDms, held, reduced };
                        off.push(`${JSON.stringify(given)}, ${what}: ${asks(account)} for ${owes}`);
                    }
    assert.deepEqual(off, []);
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
// @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
// @requirement SC-BUN-096 — An early switch to a dearer replacement holds the add-on's price until the date
test('the second month asks what is owed of each item as well, however long the discounts run', async () => {
    const DECEMBER_11 = utc('2026-12-11');
    const DECEMBER_16 = utc('2026-12-16');
    const ends = {
        'nothing ends': { happens: decemberBegins },
        'the add-on ends with a short month': {
            happens: (account) => decemberBegins(account, { until: DECEMBER_11 }),
            dms: DECEMBER_11,
        },
        'the add-on ends with a short month, and then everything': {
            happens: async (account) => {
                await decemberBegins(account, { until: DECEMBER_11 });
                await endedAtOnce(account, DECEMBER_16);
            },
            plan: DECEMBER_16,
            dms: DECEMBER_11,
        },
        'something holds the add-on': {
            happens: async (account) => {
                await decemberBegins(account);
                await dmsCovered(account, DECEMBER_16);
            },
            dms: DECEMBER_16,
        },
        'the plan turns yearly': {
            happens: async (account) => {
                await decemberBegins(account);
                await turnsYearly(account, DECEMBER_16);
            },
            plan: DECEMBER_16,
            opens: yearFrom(DECEMBER_16, 490),
        },
        'both end at once': {
            happens: async (account) => {
                await decemberBegins(account);
                await endedAtOnce(account, DECEMBER_16);
            },
            plan: DECEMBER_16,
            dms: DECEMBER_16,
        },
    };
    const off = [];
    for (const months of [1, 2, 3])
        for (const onPlan of [0, 20, 60])
            for (const onDms of [0, 5, 20])
                for (const held of [0, 5])
                    for (const [what, { happens, plan, dms, opens }] of Object.entries(ends)) {
                        const account = await concluded({ onPlan, onDms, months, held });
                        await happens(account);
                        const runsOn = months > 1;
                        const owes = owedTogether(
                            november(49, { off: onPlan }),
                            november(DMS_NET, { off: onDms + held }),
                            december(49, { off: runsOn ? onPlan : 0, until: plan }),
                            december(DMS_NET, { off: (runsOn ? onDms : 0) + held, until: dms }),
                            // Of three months, the third is left to the year.
                            ...(opens ? [{ ...opens, off: months === 3 ? onPlan : 0 }] : []),
                        );
                        await writesNothingMore(account);
                        // Each entry is rounded to the cent of its own.
                        if (Math.abs(asks(account) - owes) <= 0.03) continue;
                        const given = { months, onPlan, onDms, held };
                        off.push(`${JSON.stringify(given)}, ${what}: ${asks(account)} for ${owes}`);
                    }
    assert.deepEqual(off, []);
});
