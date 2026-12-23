// A discount is agreed with a plan at its price, and with the add-ons beside
// it at theirs, and both can cost less by the time it is taken: the subscriber
// moves to a smaller plan, or the add-on ends. It takes what it is on costs,
// and no more — a month asks nothing rather than less than nothing, and the
// free months of an add-on that ended do not come off the plan.
//
// Standard at 49 from January 2026, its discounts agreed for three months.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ARCHIVE, anAccount, discountLine, line, utc } from './helpers/charge-journal.js';

const [JANUARY, FEBRUARY, MARCH, APRIL, MAY] = [1, 2, 3, 4, 5].map((month) =>
    utc(`2026-0${month}-01`),
);
const MONTHS = [JANUARY, FEBRUARY, MARCH, APRIL, MAY];

const STANDARD = () => line('plan', 'STANDARD', 49);
const smaller = (net) => line('plan', 'BASIC', net);

const code = (net, durationValue = 3, durationType = 'MONTHS') => ({
    code: 'WELCOME',
    durationType,
    durationValue,
    resolvedAmountNet: net,
});
/** Three months of `net` off what `on` names. */
const promotion = (net, on) => ({
    id: `intro-${on}`,
    type: 'intro',
    value: { price: 0, months: 3 },
    label: 'Intro',
    resolvedAmountNet: net,
    appliesTo: [on],
    billingCycle: 'monthly',
});

/** The archive, booked with the plan; it ends at `end` where one is given. */
const booked = (end = null, id = 'booking-1', startedAt = JANUARY) => ({
    id,
    subscriptionId: 'sub-1',
    bundleVersionId: 'bv-archive',
    billingCycle: 'MONTHLY',
    startedAt,
    canceledAt: end && JANUARY,
    canceledEffectiveAt: end,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const earlierOf = (a, b) => (b !== null && b < a ? b : a);
const laterOf = (a, b) => (b > a ? b : a);

/**
 * An account charged from January to April under `lineItems`, and from the
 * month `changes` names under the lines it gives, with the last booking moved
 * to the version `moves` names from its month: by month, what was charged
 * for the plan, for the archive, and taken off. A booking's window ends with
 * the booking, or with `isCutShort: false` with the month, as one written
 * before the booking was cancelled does. The account runs `daysLate` days into
 * each month.
 */
async function chargedByMonth({
    lineItems,
    changes = {},
    moves = {},
    bookings = [],
    isCutShort = true,
    daysLate = 0,
}) {
    const account = anAccount();
    account.bookings.push(...bookings);
    await account.contract({ effectiveFrom: JANUARY, lineItems });
    for (const [index, start] of MONTHS.slice(0, -1).entries()) {
        const end = MONTHS[index + 1];
        const month = start.toISOString().slice(0, 7);
        const changed = changes[month];
        if (moves[month]) Object.assign(account.bookings.at(-1), { bundleVersionId: moves[month] });
        if (changed) {
            await account.supersede(start);
            await account.contract({ effectiveFrom: start, lineItems: changed });
        }
        if (index > 0) account.roll(start, end);
        for (const booking of account.bookings) {
            const over =
                booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= start;
            if (over || booking.startedAt >= end) continue;
            Object.assign(booking, {
                currentPeriodStart: laterOf(start, booking.startedAt),
                currentPeriodEnd: earlierOf(end, isCutShort ? booking.canceledEffectiveAt : null),
            });
        }
        await account.charge(new Date(start.getTime() + daysLate * DAY_MS));
    }
    const months = {};
    for (const [start, source, , amount] of account.entries()) {
        const month = (months[start.slice(0, 7)] ??= {});
        month[source] = Math.round(((month[source] ?? 0) + amount) * 100) / 100;
    }
    return months;
}

const takenOff = (months) => Object.values(months).map((month) => month.discount ?? 0);

// @requirement SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs
describe('a discount beside a plan that costs less than the one it was agreed with', () => {
    const agreed = [STANDARD(), discountLine(20, { promoCode: code(20) })];
    for (const [net, off] of [
        [21, -20],
        [20, -20],
        [19, -19],
        [0, 0],
    ]) {
        test(`20 off a plan at ${net} takes ${-off}`, async () => {
            const months = await chargedByMonth({
                lineItems: agreed,
                changes: { '2026-02': [smaller(net)] },
            });
            assert.deepEqual(takenOff(months), [-20, off, off, 0]);
            assert.equal(months['2026-02'].plan, net);
        });
    }

    test('takes all of itself again once the plan costs enough', async () => {
        const months = await chargedByMonth({
            lineItems: agreed,
            changes: { '2026-02': [smaller(19)], '2026-03': [STANDARD()] },
        });
        assert.deepEqual(takenOff(months), [-20, -19, -20, 0]);
    });

    test('is lost for what is left over, and lowers no add-on beside the plan', async () => {
        const months = await chargedByMonth({
            lineItems: [...agreed, ARCHIVE()],
            changes: { '2026-02': [smaller(19), ARCHIVE()] },
            bookings: [booked()],
        });
        assert.deepEqual(months['2026-02'], { bundle: 10, plan: 19, discount: -19 });
    });

    test('a promotion and a code together take the price, not the sum of both', async () => {
        const both = { promotions: [promotion(15, 'STANDARD')], promoCode: code(10) };
        const months = await chargedByMonth({
            lineItems: [STANDARD(), discountLine(25, both)],
            changes: { '2026-02': [smaller(19)] },
        });
        assert.deepEqual(takenOff(months), [-25, -19, -19, 0]);
    });

    test('a code agreed later takes what the first one leaves', async () => {
        const later = { ...code(5), code: 'LATER' };
        const months = await chargedByMonth({
            lineItems: agreed,
            changes: { '2026-02': [smaller(22), discountLine(5, { promoCode: later })] },
        });
        // Two left in February and in March, all five in April.
        assert.deepEqual(takenOff(months), [-20, -22, -22, -5]);
    });
});

// @requirement SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs
describe('a promotion on an add-on', () => {
    const free = discountLine(10, { promotions: [promotion(10, 'ARCHIVE')] });
    const lineItems = [STANDARD(), ARCHIVE(), free];
    const byTheEnd = (bookings, given = {}) => chargedByMonth({ lineItems, bookings, ...given });

    test('runs for its months beside an add-on that runs on', async () => {
        assert.deepEqual(takenOff(await byTheEnd([booked()])), [-10, -10, -10, 0]);
    });

    test('ends with the add-on: the months after cost the plan', async () => {
        const months = await byTheEnd([booked(FEBRUARY)]);
        assert.deepEqual(takenOff(months), [-10, 0, 0, 0]);
        assert.deepEqual(months['2026-02'], { plan: 49 });
    });

    // The days of March the add-on runs, of 31, cost what its promotion takes.
    for (const { until, share } of [
        { until: '2026-03-02', share: 0.32 },
        { until: '2026-03-31', share: 9.68 },
    ]) {
        test(`takes the days of a month the add-on ends in: until ${until}, ${share}`, async () => {
            const months = await byTheEnd([booked(utc(until))]);
            assert.deepEqual(months['2026-03'], { bundle: share, plan: 49, discount: -share });
        });
    }

    test('is whole in a month the add-on is charged whole for, though it ends inside', async () => {
        const months = await byTheEnd([booked(utc('2026-03-16'))], { isCutShort: false });
        assert.deepEqual(months['2026-03'], { bundle: 10, plan: 49, discount: -10 });
        assert.deepEqual(months['2026-04'], { plan: 49 });
    });

    // The month began without the add-on, so its discount was taken without it:
    // a run after the booking says the same as the one on the first.
    for (const daysLate of [0, 20]) {
        test(`takes nothing in a month the add-on is booked again in, run ${daysLate} days in`, async () => {
            const again = [booked(FEBRUARY), booked(null, 'booking-2', utc('2026-03-15'))];
            const months = await byTheEnd(again, { daysLate });
            assert.deepEqual(months['2026-02'], { plan: 49 });
            // Seventeen of the 31 days, from 15 March to 1 April.
            assert.deepEqual(months['2026-03'], { bundle: 5.48, plan: 49 });
        });
    }

    test('takes no more than an add-on that got cheaper costs', async () => {
        const cheaper = [STANDARD(), { ...ARCHIVE(), priceNet: 4 }];
        const months = await byTheEnd([booked()], { changes: { '2026-02': cheaper } });
        assert.deepEqual(takenOff(months), [-10, -4, -4, 0]);
        assert.deepEqual(months['2026-02'], { bundle: 4, plan: 49, discount: -4 });
    });

    describe('on an add-on booked again and then moved by its operator', () => {
        const again = () => [booked(FEBRUARY), booked(null, 'booking-2', FEBRUARY)];
        const moves = { '2026-03': 'bv-moved' };

        test('runs on while the contract of the move is not written', async () => {
            assert.deepEqual(takenOff(await byTheEnd(again(), { moves })), [-10, -10, -10, 0]);
        });

        for (const { price, off } of [
            { price: 6, off: -6 },
            { price: 12, off: -10 },
        ]) {
            test(`takes ${-off} off a replacement at ${price}`, async () => {
                const vault = line('bundle', 'VAULT', price, { sourceVersionId: 'bv-moved' });
                const changes = { '2026-03': [STANDARD(), vault] };
                const months = await byTheEnd(again(), { moves, changes });
                assert.deepEqual(months['2026-03'], { bundle: price, plan: 49, discount: off });
                assert.deepEqual(months['2026-04'], { bundle: price, plan: 49 });
            });
        }
    });

    test('takes the days charged where the add-on is booked again after a gap in the month', async () => {
        const again = [booked(utc('2026-03-10')), booked(null, 'booking-2', utc('2026-03-20'))];
        // Nine of the 31 days, and twelve that the promotion does not reach.
        const months = await byTheEnd(again);
        assert.deepEqual(months['2026-03'], { bundle: 6.77, plan: 49, discount: -2.9 });
    });

    test('is whole in a month the add-on ends with', async () => {
        assert.deepEqual(takenOff(await byTheEnd([booked(MARCH)])), [-10, -10, 0, 0]);
    });

    test('runs on where the add-on is booked again', async () => {
        const again = [booked(FEBRUARY), booked(null, 'booking-2', FEBRUARY)];
        assert.deepEqual(takenOff(await byTheEnd(again)), [-10, -10, -10, 0]);
    });

    test('runs with the contract that names the add-on, where no booking of it is known', async () => {
        assert.deepEqual(takenOff(await byTheEnd([])), [-10, -10, -10, 0]);
    });

    // As the month begins only the contract names the add-on, on whichever day
    // the account runs.
    for (const daysLate of [0, 20]) {
        test(`is whole in a month the add-on is first booked in, run ${daysLate} days in`, async () => {
            const months = await byTheEnd([booked(null, 'booking-1', utc('2026-01-10'))], {
                daysLate,
            });
            assert.deepEqual(months['2026-01'], { bundle: 7.1, plan: 49, discount: -10 });
            assert.deepEqual(months['2026-02'], { bundle: 10, plan: 49, discount: -10 });
        });
    }

    // An offer for the trial's end, whose contract is written again without the
    // add-on before it begins: the discount is repeated, the add-on is not.
    for (const [what, bookings] of [
        ['cancelled', [booked(utc('2025-12-20'), 'booking-1', utc('2025-12-10'))]],
        ['taken out with its booking', []],
    ]) {
        test(`takes nothing off the plan where the add-on was ${what} before its contract began`, async () => {
            const account = anAccount();
            account.bookings.push(...bookings);
            await account.contract({ effectiveFrom: JANUARY, offer: 'offer-1', lineItems });
            await account.supersede(JANUARY);
            const without = [STANDARD(), { ...free }];
            await account.contract({
                effectiveFrom: JANUARY,
                offer: 'offer-1',
                lineItems: without,
            });
            await account.charge(JANUARY);
            assert.deepEqual(account.entries(), [['2026-01-01', 'plan', 'activation', 49]]);
        });
    }

    test('on the plan, runs on when an add-on ends', async () => {
        const onThePlan = discountLine(15, { promotions: [promotion(15, 'STANDARD')] });
        const months = await chargedByMonth({
            lineItems: [STANDARD(), ARCHIVE(), onThePlan],
            bookings: [booked(FEBRUARY)],
        });
        assert.deepEqual(takenOff(months), [-15, -15, -15, 0]);
    });
});

// @requirement SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs
describe('what is left of a discount as the plan turns yearly', () => {
    // February and March of the plan's 15, and of the archive's 10 what each
    // of the two months has of it.
    for (const { what, end, off } of [
        { what: 'an add-on that ended', end: FEBRUARY, off: -30 },
        { what: 'one that ends inside February', end: utc('2026-02-15'), off: -35 },
        { what: 'one that ends with February', end: MARCH, off: -40 },
        { what: 'one that ends inside March', end: utc('2026-03-16'), off: -44.84 },
        { what: 'one that runs on', end: null, off: -50 },
    ]) {
        test(`beside ${what}: ${off}`, async () => {
            const account = anAccount();
            const booking = {
                ...booked(end),
                currentPeriodStart: JANUARY,
                currentPeriodEnd: FEBRUARY,
            };
            account.bookings.push(booking);
            const promotions = [promotion(15, 'STANDARD'), promotion(10, 'ARCHIVE')];
            await account.contract({
                effectiveFrom: JANUARY,
                lineItems: [STANDARD(), ARCHIVE(), discountLine(25, { promotions })],
            });
            await account.charge(JANUARY);

            await account.supersede(FEBRUARY);
            const year = line('plan', 'STANDARD', 490, { billingCycle: 'yearly' });
            await account.contract({ effectiveFrom: FEBRUARY, lineItems: [year, ARCHIVE()] });
            Object.assign(account.subscription, { billingCycle: 'YEARLY' });
            account.roll(FEBRUARY, utc('2027-02-01'));
            if (end !== FEBRUARY) {
                Object.assign(booking, {
                    currentPeriodStart: FEBRUARY,
                    currentPeriodEnd: earlierOf(MARCH, end),
                });
            }
            await account.charge(FEBRUARY);

            const ofTheYear = account
                .entries()
                .filter(([start, source]) => start === '2026-02-01' && source !== 'bundle')
                .map(([, source, , amount]) => [source, amount]);
            assert.deepEqual(ofTheYear.sort(), [
                ['discount', off],
                ['plan', 490],
            ]);
        });
    }
});

// @requirement SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs
describe('what is left of a promotion on an add-on whose price changes later', () => {
    const [FROM_MARCH, FROM_APRIL] = [MARCH, utc('2026-04-01')];
    // Free for January to March at 10 a month, and the plan turns yearly in
    // February: what is left are February and March, as each of them costs.
    for (const { what, from, end, off } of [
        { what: 'to 4 after its last month', from: FROM_APRIL, end: null, off: -20 },
        { what: 'to 4 for its last month', from: FROM_MARCH, end: null, off: -14 },
        { what: 'to 4, withdrawn before it began', from: FROM_MARCH, end: FROM_MARCH, off: -20 },
    ]) {
        test(`${what}: ${off}`, async () => {
            const account = anAccount();
            const booking = {
                ...booked(null),
                currentPeriodStart: JANUARY,
                currentPeriodEnd: FEBRUARY,
            };
            account.bookings.push(booking);
            const free = discountLine(10, { promotions: [promotion(10, 'ARCHIVE')] });
            await account.contract({
                effectiveFrom: JANUARY,
                lineItems: [STANDARD(), ARCHIVE(), free],
            });
            await account.charge(JANUARY);

            await account.supersede(FEBRUARY);
            const year = line('plan', 'STANDARD', 490, { billingCycle: 'yearly' });
            await account.contract({ effectiveFrom: FEBRUARY, lineItems: [year, ARCHIVE()] });
            const cheaper = { ...ARCHIVE(), priceNet: 4 };
            await account.contract({
                effectiveFrom: from,
                until: end,
                lineItems: [year, cheaper],
            });
            Object.assign(account.subscription, { billingCycle: 'YEARLY' });
            account.roll(FEBRUARY, utc('2027-02-01'));
            Object.assign(booking, { currentPeriodStart: FEBRUARY, currentPeriodEnd: MARCH });
            await account.charge(FEBRUARY);

            const ofFebruary = account.entries().filter(([start]) => start === '2026-02-01');
            assert.deepEqual(
                Object.fromEntries(ofFebruary.map(([, source, , amount]) => [source, amount])),
                { bundle: 10, plan: 490, discount: off },
            );
        });
    }
});

// @requirement SC-PRIC-130 — A discount runs as concluded, and takes no more than what it is on costs
describe('what is left of a yearly promotion on an add-on as the plan turns monthly', () => {
    const [NEXT_JANUARY, NEXT_FEBRUARY] = [utc('2027-01-01'), utc('2027-02-01')];
    const yearly = (kind, key, net, rest) =>
        line(kind, key, net, { billingCycle: 'yearly', ...rest });
    const freeFor = (months) => ({
        ...discountLine(100, {
            promotions: [
                {
                    ...promotion(100, 'ARCHIVE'),
                    value: { price: 0, months },
                    billingCycle: 'yearly',
                },
            ],
        }),
        billingCycle: 'yearly',
    });
    const offered = (months) => [
        yearly('plan', 'STANDARD', 490),
        yearly('bundle', 'ARCHIVE', 100, { sourceVersionId: 'bv-archive' }),
        freeFor(months),
    ];
    const firstMonth = async (account, start, end) => {
        Object.assign(account.subscription, { status: 'ACTIVE', billingCycle: 'MONTHLY' });
        account.roll(start, end);
        await account.charge(start);
        const day = start.toISOString().slice(0, 10);
        const entries = account.entries().filter(([from]) => from === day);
        return Object.fromEntries(entries.map(([, source, , amount]) => [source, amount]));
    };

    // The year's 100 comes off the first month as far as the plan goes, and
    // not only the 10 the add-on costs a month.
    test('in the trial: the plan’s price off the first month', async () => {
        const inTheTrial = utc('2025-12-10');
        const account = anAccount({
            subscription: {
                status: 'TRIAL',
                billingCycle: 'YEARLY',
                startedAt: inTheTrial,
                currentPeriodStart: null,
                currentPeriodEnd: null,
            },
        });
        account.bookings.push({
            ...booked(null, 'booking-1', inTheTrial),
            currentPeriodStart: JANUARY,
            currentPeriodEnd: FEBRUARY,
        });
        await account.contract({
            effectiveFrom: inTheTrial,
            offer: 'offer-1',
            lineItems: offered(12),
        });
        const changedAt = utc('2025-12-15');
        await account.supersede(changedAt);
        await account.contract({ effectiveFrom: changedAt, lineItems: [STANDARD(), ARCHIVE()] });

        const month = await firstMonth(account, JANUARY, FEBRUARY);
        assert.deepEqual(month, { bundle: 10, plan: 49, discount: -49 });
    });

    for (const { what, end, month } of [
        { what: 'one that runs on', end: null, month: { bundle: 10, plan: 49, discount: -49 } },
        { what: 'one that ended with the year', end: NEXT_JANUARY, month: { plan: 49 } },
    ]) {
        test(`after a year of two, beside ${what}`, async () => {
            const account = anAccount({
                subscription: {
                    billingCycle: 'YEARLY',
                    currentPeriodStart: JANUARY,
                    currentPeriodEnd: NEXT_JANUARY,
                },
            });
            const booking = {
                ...booked(end),
                billingCycle: 'YEARLY',
                currentPeriodStart: JANUARY,
                currentPeriodEnd: NEXT_JANUARY,
            };
            account.bookings.push(booking);
            await account.contract({ effectiveFrom: JANUARY, lineItems: offered(24) });
            await account.charge(JANUARY);

            await account.supersede(NEXT_JANUARY);
            await account.contract({
                effectiveFrom: NEXT_JANUARY,
                lineItems: end ? [STANDARD()] : [STANDARD(), ARCHIVE()],
            });
            if (!end) {
                Object.assign(booking, {
                    billingCycle: 'MONTHLY',
                    currentPeriodStart: NEXT_JANUARY,
                    currentPeriodEnd: NEXT_FEBRUARY,
                });
            }
            assert.deepEqual(await firstMonth(account, NEXT_JANUARY, NEXT_FEBRUARY), month);
        });
    }
});
