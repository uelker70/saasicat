// An end that takes effect while the renewal job does not run: the next run
// writes what a run every day would have written, and never more.
//
// The same life is lived twice, over the services the platform charges with:
// once the job runs each morning, once it runs only on the last one.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import { computeNextPeriod } from '../dist/billing/index.js';
import {
    HOUR,
    aChargedTenant,
    comesBack,
    endedAtOnce,
} from './helpers/a-return-over-its-account.js';
import { ARCHIVE, anAccount, line, utc } from './helpers/charge-journal.js';

const DAY_MS = 86_400_000;
/** 1 December 2026, midnight in Berlin. */
const DEC_1 = new Date('2026-11-30T23:00:00.000Z');
const NOVEMBER = utc('2026-11-16');
const DECEMBER = utc('2026-12-16');
const FEBRUARY_20 = utc('2027-02-20');
const STANDARD = (overrides) => line('plan', 'STANDARD', 49, overrides);

const day = (date) => date.toISOString().slice(0, 10);
const byStart = (a, b) =>
    a.periodStart - b.periodStart ||
    `${a.source}${a.origin}`.localeCompare(`${b.source}${b.origin}`);
/** Every entry of the account, with all that an invoice is made of. */
const entriesOf = (account) =>
    [...account.ledger.rows]
        .sort(byStart)
        .map((row) => [
            row.source,
            row.sourceRef,
            row.origin,
            row.periodStart.toISOString(),
            row.periodEnd.toISOString(),
            row.amountNet,
            row.bookedAt.toISOString(),
        ]);
/** The entries of `source`: the days and the amount of each, the oldest first. */
const chargedOf = (account, source) =>
    [...account.ledger.rows]
        .filter((row) => row.source === source)
        .sort(byStart)
        .map((row) => [day(row.periodStart), day(row.periodEnd), row.amountNet]);
const amountsOf = (account, source) => chargedOf(account, source).map(([, , amount]) => amount);
const totalOf = (account) =>
    account.ledger.rows.reduce((sum, row) => sum + toCents(row.amountNet), 0) / 100;

/**
 * STANDARD at 49 with an add-on at 10, both a month from 16 November, nothing
 * charged yet; `installation` is what else `anAccount` takes.
 */
async function fromNovember({
    subscription = {},
    booking = {},
    lineItems,
    installation = {},
} = {}) {
    const account = anAccount({
        ...installation,
        subscription: {
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            billingAnchorDay: 16,
            ...subscription,
        },
    });
    await account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: lineItems ?? [STANDARD(), ARCHIVE()],
    });
    account.book({
        startedAt: NOVEMBER,
        currentPeriodStart: NOVEMBER,
        currentPeriodEnd: DECEMBER,
        ...booking,
    });
    return account;
}

/** The same, with that month charged. */
async function paidFromNovember(rows) {
    const account = await fromNovember(rows);
    await account.charge(NOVEMBER);
    return account;
}

/**
 * The accounts of `rows` after the job ran on `runs`: first the one with a run
 * on every day before, then the one with that run alone. `happens` is what falls into the gap,
 * done `on` its day before the job of that day.
 */
async function bothWays({ rows, happens = async () => {}, on = NOVEMBER, runs = FEBRUARY_20 }) {
    const accounts = [];
    for (const daily of [true, false]) {
        const account = await paidFromNovember(rows);
        let happened = false;
        for (let now = NOVEMBER; now <= runs; now = new Date(now.getTime() + DAY_MS)) {
            if (!happened && now >= on) {
                await happens(account);
                happened = true;
            }
            if (daily || now.getTime() === runs.getTime()) await account.renew(now);
        }
        accounts.push(account);
    }
    return accounts;
}

/** The account a late run left, which holds entry for entry what the daily one does. */
async function theSameBothWays(life) {
    const [daily, late] = await bothWays(life);
    assert.deepEqual(entriesOf(late), entriesOf(daily));
    return late;
}

/** A cancellation declared on 20 November, taking effect on `endsAt`. */
const cancelled = (endsAt) => ({
    canceledAt: utc('2026-11-20'),
    canceledEffectiveAt: new Date(endsAt),
});

const A_CHANGE_DUE_BEFORE_THE_END = {
    ...cancelled('2027-02-16'),
    pendingPlan: 'BASIC',
    pendingBillingCycle: 'MONTHLY',
    pendingEffectiveAt: utc('2027-01-16'),
};

const FIRST_TWO_MONTHS = [
    ['2026-11-16', '2026-12-16'],
    ['2026-12-16', '2027-01-16'],
];

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('an end declared before the renewal job stood still, taking effect while it does', () => {
    test('of the subscription, on a boundary: both months of the plan and of the add-on that ends with it', async () => {
        const account = await theSameBothWays({ rows: { subscription: cancelled('2027-01-16') } });

        assert.equal(totalOf(account), 118);
        assert.deepEqual(
            chargedOf(account, 'plan'),
            FIRST_TWO_MONTHS.map((month) => [...month, 49]),
        );
        assert.deepEqual(
            chargedOf(account, 'bundle'),
            FIRST_TWO_MONTHS.map((month) => [...month, 10]),
        );
    });

    for (const [beside, endsAt, months] of [
        ['a millisecond before a boundary', new Date(+utc('2027-01-16') - 1), [49, 49]],
        ['a millisecond after it', new Date(+utc('2027-01-16') + 1), [49, 49, 49]],
        ['where the window of the row ends', DECEMBER, [49]],
    ]) {
        test(`of the subscription, ${beside}: the plan’s months that began before it`, async () => {
            const account = await theSameBothWays({
                rows: { subscription: cancelled(endsAt) },
            });

            assert.deepEqual(amountsOf(account, 'plan'), months);
        });
    }

    test('of the add-on alone: its months up to the end, and the plan’s on to today', async () => {
        const account = await theSameBothWays({ rows: { booking: cancelled('2027-01-16') } });

        assert.deepEqual(amountsOf(account, 'plan'), [49, 49, 49, 49]);
        assert.deepEqual(amountsOf(account, 'bundle'), [10, 10]);
    });

    // @requirement SC-BUN-003 — The first period of a booking is short, and charged for exactly that stretch
    test('of an add-on a few days after a boundary, the run two days late: its share of the month', async () => {
        const account = await theSameBothWays({
            rows: { booking: cancelled('2026-12-20') },
            runs: utc('2026-12-22'),
        });

        // Four of the 31 days from the plan's day in December to the one in January.
        assert.deepEqual(chargedOf(account, 'bundle'), [
            ['2026-11-16', '2026-12-16', 10],
            ['2026-12-16', '2026-12-20', 1.29],
        ]);
    });

    test('of the subscription inside a month: that month of the plan whole, the add-on’s share up to the end', async () => {
        const account = await theSameBothWays({ rows: { subscription: cancelled('2027-01-26') } });

        assert.deepEqual(chargedOf(account, 'plan'), [
            ...FIRST_TWO_MONTHS.map((month) => [...month, 49]),
            ['2027-01-16', '2027-02-16', 49],
        ]);
        assert.deepEqual(
            chargedOf(account, 'bundle').map(([start, end]) => [start, end]),
            [...FIRST_TWO_MONTHS, ['2027-01-16', '2027-01-26']],
        );
    });

    test('of a yearly plan and its monthly add-on: the add-on’s months up to the end', async () => {
        const account = await theSameBothWays({
            rows: {
                subscription: {
                    ...cancelled('2027-11-16'),
                    billingCycle: 'YEARLY',
                    currentPeriodEnd: utc('2027-11-16'),
                },
                lineItems: [line('plan', 'STANDARD', 490, { billingCycle: 'yearly' }), ARCHIVE()],
            },
            runs: utc('2027-12-20'),
        });

        assert.deepEqual(amountsOf(account, 'plan'), [490]);
        assert.deepEqual(amountsOf(account, 'bundle'), Array(12).fill(10));
    });

    test('is charged once, however often the job runs afterwards', async () => {
        const account = await theSameBothWays({ rows: { subscription: cancelled('2027-01-16') } });

        await account.renew(utc('2027-02-21'));
        await account.renew(utc('2027-06-01'));

        assert.equal(totalOf(account), 118);
    });

    test('on an account nothing was charged to yet: from the window of its row to the end', async () => {
        const account = await fromNovember({ subscription: cancelled('2027-01-16') });

        await account.renew(FEBRUARY_20);

        assert.equal(totalOf(account), 118);
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
describe('an add-on that ended before the run that makes switches made the one it had scheduled', () => {
    /** What that run does with a booking that is over: it charges what it ran on, and clears the switch. */
    const lapses = async (account) => {
        await account.charge(FEBRUARY_20);
        Object.assign(account.bookings[0], {
            pendingBundleVersionId: null,
            pendingVersionEffectiveAt: null,
        });
    };
    const rows = {
        booking: {
            ...cancelled('2027-02-16'),
            pendingBundleVersionId: 'bv-archive-2',
            pendingVersionEffectiveAt: DECEMBER,
        },
    };

    for (const [first, happens] of [
        ['that run', lapses],
        ['the renewal', () => {}],
    ]) {
        test(`${first} back first: a renewal charges the version it ran on, on time or late`, async () => {
            const accounts = await bothWays({ rows, happens, on: FEBRUARY_20 });
            for (const account of accounts) {
                await lapses(account);
                await account.renew(utc('2027-02-21'));
            }

            const [daily, late] = accounts;
            assert.deepEqual(entriesOf(late), entriesOf(daily));
            assert.deepEqual(amountsOf(late, 'bundle'), [10, 10, 10]);
        });
    }
});

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
test('a plan change due before the end that no run has made yet: the months before its date, and none from it on', async () => {
    const account = await theSameBothWays({ rows: { subscription: A_CHANGE_DUE_BEFORE_THE_END } });

    assert.deepEqual(
        chargedOf(account, 'plan'),
        FIRST_TWO_MONTHS.map((month) => [...month, 49]),
    );
    assert.deepEqual(amountsOf(account, 'bundle'), [10, 10]);
});

// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
describe('an end declared after the row’s window was over, before the job came', () => {
    const IN_THE_GAP = utc('2026-12-20');
    const cancels =
        (whose, endsAt = '2027-01-16') =>
        (account) =>
            Object.assign(whose(account), {
                canceledAt: IN_THE_GAP,
                canceledEffectiveAt: utc(endsAt),
            });
    const THE_PLAN = ({ subscription }) => subscription;
    const THE_ADD_ON = ({ bookings }) => bookings[0];

    for (const [what, given, plan, addOn] of [
        [
            'the plan’s, the job coming after it took effect',
            { happens: cancels(THE_PLAN) },
            [49, 49],
            [10, 10],
        ],
        [
            'the plan’s, the job coming before it took effect',
            { happens: cancels(THE_PLAN), runs: utc('2027-01-10') },
            [49, 49],
            [10, 10],
        ],
        [
            'the plan’s, a month further on',
            { happens: cancels(THE_PLAN, '2027-02-16') },
            [49, 49, 49],
            [10, 10, 10],
        ],
        [
            'the add-on’s, beside a plan that runs on',
            { happens: cancels(THE_ADD_ON) },
            [49, 49, 49, 49],
            [10, 10],
        ],
    ]) {
        test(`${what}: every month up to it, once`, async () => {
            const account = await theSameBothWays({ rows: {}, on: IN_THE_GAP, ...given });

            assert.deepEqual(amountsOf(account, 'plan'), plan);
            assert.deepEqual(amountsOf(account, 'bundle'), addOn);
        });
    }
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('what a late run leaves uncharged once the end is over', () => {
    const ENDS = utc('2027-01-26');
    const NOVEMBER_ALONE = [
        ['bundle', 10],
        ['plan', 49],
    ];
    const sourcesOf = (account) =>
        account.ledger.rows.map((row) => [row.source, row.amountNet]).sort();
    const withdrawal = {
        id: 'fw-1',
        featureKey: 'EXPORT',
        effectiveFrom: utc('2027-01-20'),
        liftedFrom: null,
        liftedAt: null,
    };

    // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
    for (const [what, end] of [
        [
            'under a withdrawal',
            (one) => {
                one.toldOfWithdrawal(withdrawal);
                one.endAtOnce(ENDS, null);
            },
        ],
        [
            'by the operator',
            ({ subscription }) =>
                Object.assign(subscription, { canceledAt: ENDS, canceledEffectiveAt: ENDS }),
        ],
    ]) {
        test(`an end at once ${what}, after the row’s window was over: no month and no credit`, async () => {
            const [daily, late] = await bothWays({ rows: {}, happens: end, on: ENDS });

            assert.deepEqual(sourcesOf(late), NOVEMBER_ALONE);
            assert.ok(totalOf(daily) > totalOf(late));
        });
    }

    test('an end recorded as its date alone, as older rows hold it', async () => {
        const [, late] = await bothWays({
            rows: { subscription: { canceledAt: utc('2027-01-16') } },
        });

        assert.deepEqual(sourcesOf(late), NOVEMBER_ALONE);
    });

    test('a plan change due before the end in an installation that makes none: neither price from the row’s window on', async () => {
        const account = await paidFromNovember({
            subscription: A_CHANGE_DUE_BEFORE_THE_END,
            installation: { scheduledChangesAreMade: false },
        });

        await account.renew(FEBRUARY_20);

        assert.deepEqual(sourcesOf(account), NOVEMBER_ALONE);
    });

    test('an application that moves no window: the window of the row, and no more', async () => {
        const account = await paidFromNovember({ subscription: cancelled('2027-01-16') });

        await account.charge(FEBRUARY_20);

        assert.deepEqual(sourcesOf(account), NOVEMBER_ALONE);
    });
});

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('a return after an end that took effect while the job stood still', () => {
    for (const ran of [true, false]) {
        test(`${ran ? 'after' : 'without'} the late run: no month twice, and the return’s own alone on its invoice`, async (t) => {
            const world = await aChargedTenant();
            const { row } = world.tenant.subscription;
            await endedAtOnce(world, DEC_1);
            // Declared in October, while the window of the row ran.
            row.canceledAt = utc('2026-10-10');
            if (ran) {
                Object.assign(row, computeNextPeriod(row, utc('2026-12-20')));
                await world.journal.recordDueCharges('t1', utc('2026-12-20'));
            }
            const back = utc('2026-12-22');

            const { invoice } = await comesBack(t, world, back);
            await world.journal.recordDueCharges('t1', new Date(back.getTime() + HOUR));

            assert.equal(invoice.totalNet, 59);
            assert.deepEqual(
                chargedOf(world, 'plan').map(([start]) => start),
                ['2026-09-30', '2026-10-31', '2026-12-22'],
            );
        });
    }
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a boundary the clocks move by half an hour', () => {
    test('costs an add-on without a window no month beside a plan renewed a year late', async () => {
        // Half past two in Berlin; on 28 March 2027 the clocks skip that hour.
        const start = new Date('2026-01-28T01:30:00.000Z');
        const account = anAccount({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: start,
                currentPeriodStart: start,
                currentPeriodEnd: new Date('2027-01-28T01:30:00.000Z'),
                billingAnchorDay: 28,
                billingTimeZone: 'Europe/Berlin',
            },
        });
        await account.contract({
            effectiveFrom: start,
            lineItems: [line('plan', 'STANDARD', 490, { billingCycle: 'yearly' }), ARCHIVE()],
        });
        account.book({
            startedAt: utc('2026-01-10'),
            currentPeriodStart: null,
            currentPeriodEnd: null,
        });
        await account.charge(start);

        await account.renew(new Date('2028-01-28T12:00:00.000Z'));

        // January 2026 to January 2028, the month that runs included.
        assert.deepEqual(amountsOf(account, 'bundle'), Array(25).fill(10));
        const months = account.ledger.rows.filter((row) => row.source === 'bundle').sort(byStart);
        for (const [index, month] of months.slice(1).entries()) {
            assert.deepEqual(month.periodStart, months[index].periodEnd);
        }
    });
});
