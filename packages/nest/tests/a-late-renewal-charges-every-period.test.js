// A renewal job that did not run for longer than a period: every period the
// subscription ran is charged on its own, at what applied when it began, and
// the rows of the plan and of each add-on hold the period that runs now.
//
// Every window here is the one the platform answers the job with
// (`computeNextPeriod`, `computeNextBundlePeriod`, through `renew` of
// `helpers/charge-journal.js`), and every amount is read from the account the
// journal wrote.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';
import { computeNextBundlePeriod, computeNextPeriod } from '../dist/billing/index.js';
import { aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { ARCHIVE, anAccount, discountLine, line, utc } from './helpers/charge-journal.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const STANDARD = (priceNet = 49) => line('plan', 'STANDARD', priceNet);
const STANDARD_YEARLY = () => line('plan', 'STANDARD', 490, { billingCycle: 'yearly' });

const NOVEMBER = utc('2026-11-16');
const DECEMBER = utc('2026-12-16');
const JANUARY = utc('2027-01-16');

/**
 * STANDARD at 49 with an add-on at 10, both a month from 16 November, that
 * month charged. `subscription` and `booking` change the rows, `lineItems` the
 * contract, `installation` what else `anAccount` takes.
 */
async function paidFromNovember({
    subscription = {},
    booking = {},
    lineItems = [STANDARD(), ARCHIVE()],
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
    await account.contract({ effectiveFrom: NOVEMBER, lineItems });
    account.book({
        startedAt: NOVEMBER,
        currentPeriodStart: NOVEMBER,
        currentPeriodEnd: DECEMBER,
        ...booking,
    });
    await account.charge(NOVEMBER);
    return account;
}

/** The contract a change writes at `day`: the one before it ends where this begins. */
async function changedOn(account, day, lineItems) {
    await account.supersede(utc(day));
    return account.contract({ effectiveFrom: utc(day), lineItems });
}

const day = (date) => date.toISOString().slice(0, 10);
const windowOf = (row) => [day(row.currentPeriodStart), day(row.currentPeriodEnd)];
const rowsOf = (account, source) =>
    account.ledger.rows
        .filter((row) => row.source === source)
        .sort((a, b) => a.periodStart - b.periodStart);
/** What the account holds of `source`: each entry's days and amount, the oldest first. */
const chargedOf = (account, source) =>
    rowsOf(account, source).map((row) => [day(row.periodStart), day(row.periodEnd), row.amountNet]);
const amountsOf = (account, source) => rowsOf(account, source).map((row) => row.amountNet);
const totalOf = (account) =>
    account.ledger.rows.reduce((sum, row) => sum + toCents(row.amountNet), 0) / 100;

/** Whether each entry of `source` begins where the one before it ends. */
function assertNoGapAndNoOverlap(account, source) {
    const rows = rowsOf(account, source);
    for (const [index, row] of rows.entries()) {
        if (index === 0) continue;
        assert.equal(
            row.periodStart.toISOString(),
            rows[index - 1].periodEnd.toISOString(),
            `${source} period ${index + 1} begins where the one before it ends`,
        );
    }
}

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a renewal job that runs late', () => {
    test('on time, charges the one period that began', async () => {
        const account = await paidFromNovember();

        await account.renew(utc('2026-12-28'));

        assert.equal(totalOf(account), 118);
        assert.deepEqual(windowOf(account.subscription), ['2026-12-16', '2027-01-16']);
        assert.deepEqual(windowOf(account.bookings[0]), ['2026-12-16', '2027-01-16']);
    });

    for (const { runs, total, plan, runsNow } of [
        {
            runs: '2027-01-25',
            total: 177,
            plan: [
                ['2026-11-16', '2026-12-16', 49],
                ['2026-12-16', '2027-01-16', 49],
                ['2027-01-16', '2027-02-16', 49],
            ],
            runsNow: ['2027-01-16', '2027-02-16'],
        },
        {
            runs: '2027-02-20',
            total: 236,
            plan: [
                ['2026-11-16', '2026-12-16', 49],
                ['2026-12-16', '2027-01-16', 49],
                ['2027-01-16', '2027-02-16', 49],
                ['2027-02-16', '2027-03-16', 49],
            ],
            runsNow: ['2027-02-16', '2027-03-16'],
        },
    ]) {
        test(`on ${runs}, charges ${total}: each month of the plan and of the add-on, and both rows hold the month that runs`, async () => {
            const account = await paidFromNovember();

            await account.renew(utc(runs));

            assert.equal(totalOf(account), total);
            assert.deepEqual(chargedOf(account, 'plan'), plan);
            assert.deepEqual(
                chargedOf(account, 'bundle'),
                plan.map(([start, end]) => [start, end, 10]),
            );
            assert.deepEqual(windowOf(account.subscription), runsNow);
            assert.deepEqual(windowOf(account.bookings[0]), runsNow);
        });
    }

    test('a millisecond before a boundary the running month stays, and from the boundary the next one runs', async () => {
        const monthsChargedAt = async (now) => {
            const account = await paidFromNovember();
            await account.renew(now);
            return [chargedOf(account, 'plan').length, windowOf(account.subscription)[0]];
        };

        assert.deepEqual(await monthsChargedAt(new Date(DECEMBER.getTime() - 1)), [
            1,
            '2026-11-16',
        ]);
        assert.deepEqual(await monthsChargedAt(DECEMBER), [2, '2026-12-16']);
        assert.deepEqual(await monthsChargedAt(new Date(JANUARY.getTime() - 1)), [2, '2026-12-16']);
        assert.deepEqual(await monthsChargedAt(JANUARY), [3, '2027-01-16']);
        assert.deepEqual(await monthsChargedAt(new Date(JANUARY.getTime() + 1)), [3, '2027-01-16']);
    });

    test('a second run on the same day changes no window and writes no charge', async () => {
        const account = await paidFromNovember();
        await account.renew(utc('2027-02-20'));
        const rows = account.ledger.rows.length;

        assert.deepEqual(await account.renew(at('2027-02-20T06:00:00.000Z')), []);

        assert.equal(account.ledger.rows.length, rows);
        assert.deepEqual(windowOf(account.subscription), ['2027-02-16', '2027-03-16']);
        assert.deepEqual(windowOf(account.bookings[0]), ['2027-02-16', '2027-03-16']);
    });

    test('late a second time, goes on from where the first late run left off', async () => {
        const account = await paidFromNovember();
        await account.renew(utc('2027-01-25'));

        await account.renew(utc('2027-05-01'));

        assert.deepEqual(amountsOf(account, 'plan'), [49, 49, 49, 49, 49, 49]);
        assert.deepEqual(amountsOf(account, 'bundle'), [10, 10, 10, 10, 10, 10]);
        assertNoGapAndNoOverlap(account, 'plan');
        assertNoGapAndNoOverlap(account, 'bundle');
    });

    test('beside a yearly plan, charges the year once and the monthly add-on for each month', async () => {
        const account = await paidFromNovember({
            subscription: { billingCycle: 'YEARLY', currentPeriodEnd: utc('2027-11-16') },
            lineItems: [STANDARD_YEARLY(), ARCHIVE()],
        });

        await account.renew(utc('2027-02-20'));

        assert.deepEqual(amountsOf(account, 'plan'), [490]);
        assert.deepEqual(amountsOf(account, 'bundle'), [10, 10, 10, 10]);
        assert.deepEqual(windowOf(account.subscription), ['2026-11-16', '2027-11-16']);
        assert.deepEqual(windowOf(account.bookings[0]), ['2027-02-16', '2027-03-16']);
    });

    test('two years late, charges each year of a yearly plan and its yearly add-on', async () => {
        const nextYear = utc('2027-11-16');
        const account = await paidFromNovember({
            subscription: { billingCycle: 'YEARLY', currentPeriodEnd: nextYear },
            booking: { billingCycle: 'YEARLY', currentPeriodEnd: nextYear },
            lineItems: [STANDARD_YEARLY(), { ...ARCHIVE(), priceNet: 100, billingCycle: 'yearly' }],
        });

        await account.renew(utc('2028-12-01'));

        const years = [
            ['2026-11-16', '2027-11-16'],
            ['2027-11-16', '2028-11-16'],
            ['2028-11-16', '2029-11-16'],
        ];
        assert.deepEqual(
            chargedOf(account, 'plan'),
            years.map((year) => [...year, 490]),
        );
        assert.deepEqual(
            chargedOf(account, 'bundle'),
            years.map((year) => [...year, 100]),
        );
        assert.deepEqual(windowOf(account.subscription), years[2]);
    });

    test('a month charged before as part of one long window is not charged again', async () => {
        // The row and the account hold 16 December to 16 March as one period.
        const account = await paidFromNovember();
        const long = [DECEMBER, utc('2027-03-16')];
        account.roll(...long);
        [account.bookings[0].currentPeriodStart, account.bookings[0].currentPeriodEnd] = long;
        await account.charge(utc('2027-02-20'));

        await account.renew(utc('2027-04-20'));

        assert.deepEqual(chargedOf(account, 'plan'), [
            ['2026-11-16', '2026-12-16', 49],
            ['2026-12-16', '2027-03-16', 49],
            ['2027-03-16', '2027-04-16', 49],
            ['2027-04-16', '2027-05-16', 49],
        ]);
        assertNoGapAndNoOverlap(account, 'bundle');
        assert.equal(rowsOf(account, 'bundle').length, 4);
    });
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
// @requirement SC-SUB-004 — A short month does not move the billing day
describe('the boundaries of the periods a late renewal charges', () => {
    test('on the 31st, they fall on the 31st or on the last day of a shorter month', async () => {
        const account = await paidFromNovember({
            subscription: {
                startedAt: utc('2026-12-31'),
                currentPeriodStart: utc('2026-12-31'),
                currentPeriodEnd: utc('2027-01-31'),
                billingAnchorDay: 31,
            },
            booking: {
                startedAt: utc('2026-12-31'),
                currentPeriodStart: utc('2026-12-31'),
                currentPeriodEnd: utc('2027-01-31'),
            },
        });
        await account.charge(utc('2026-12-31'));

        await account.renew(utc('2027-05-02'));

        const months = [
            ['2026-12-31', '2027-01-31'],
            ['2027-01-31', '2027-02-28'],
            ['2027-02-28', '2027-03-31'],
            ['2027-03-31', '2027-04-30'],
            ['2027-04-30', '2027-05-31'],
        ];
        assert.deepEqual(
            chargedOf(account, 'plan'),
            months.map((month) => [...month, 49]),
        );
        assert.deepEqual(
            chargedOf(account, 'bundle'),
            months.map((month) => [...month, 10]),
        );
    });

    // @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
    test('in Berlin, they keep their hour there over the change of the clocks', async () => {
        const first = {
            startedAt: at('2027-01-30T23:30:00.000Z'),
            currentPeriodStart: at('2027-01-30T23:30:00.000Z'),
            currentPeriodEnd: at('2027-02-27T23:30:00.000Z'),
        };
        const account = await paidFromNovember({
            subscription: { ...first, billingAnchorDay: 31, billingTimeZone: BERLIN },
            booking: first,
        });
        await account.charge(at('2027-01-31T08:00:00.000Z'));

        await account.renew(at('2027-05-02T08:00:00.000Z'));

        // Half past midnight in Berlin; the clocks go forward on 28 March.
        const starts = [
            '2027-01-30T23:30:00.000Z',
            '2027-02-27T23:30:00.000Z',
            '2027-03-30T22:30:00.000Z',
            '2027-04-29T22:30:00.000Z',
        ];
        for (const source of ['plan', 'bundle']) {
            assert.deepEqual(
                rowsOf(account, source).map((row) => row.periodStart.toISOString()),
                starts,
            );
            assertNoGapAndNoOverlap(account, source);
        }
    });

    for (const [rhythm, plan] of [
        ['a monthly', { billingCycle: 'MONTHLY', end: '2027-01-31' }],
        ['a yearly', { billingCycle: 'YEARLY', end: '2027-12-31' }],
    ]) {
        for (const runs of ['2027-03-05', '2027-05-10', '2027-07-10']) {
            test(`a row of ${rhythm} plan that records no billing day, run on ${runs}: as many periods, each once and whole`, async () => {
                const account = await paidFromNovember({
                    subscription: {
                        startedAt: utc('2026-12-31'),
                        currentPeriodStart: utc('2026-12-31'),
                        currentPeriodEnd: utc(plan.end),
                        billingCycle: plan.billingCycle,
                        billingAnchorDay: null,
                    },
                    booking: {
                        startedAt: utc('2026-12-31'),
                        currentPeriodStart: utc('2026-12-31'),
                        currentPeriodEnd: utc('2027-01-31'),
                    },
                    lineItems: [
                        plan.billingCycle === 'YEARLY' ? STANDARD_YEARLY() : STANDARD(),
                        ARCHIVE(),
                    ],
                });
                await account.charge(utc('2026-12-31'));

                await account.renew(utc(runs));

                // One period for the month it began in, and one for each month since.
                const months = Number(runs.slice(5, 7));
                assert.deepEqual(amountsOf(account, 'bundle'), Array(months).fill(10));
                assertNoGapAndNoOverlap(account, 'bundle');
                assert.equal(
                    rowsOf(account, 'plan').length,
                    plan.billingCycle === 'YEARLY' ? 1 : months,
                );
                assertNoGapAndNoOverlap(account, 'plan');
            });
        }
    }
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('what changed while the renewal job did not run', () => {
    test('a price that applies from a month in between is charged from that month', async () => {
        const account = await paidFromNovember();
        await changedOn(account, '2027-01-16', [STANDARD(59), ARCHIVE()]);

        await account.renew(utc('2027-02-20'));

        assert.deepEqual(amountsOf(account, 'plan'), [49, 49, 59, 59]);
        assert.deepEqual(amountsOf(account, 'bundle'), [10, 10, 10, 10]);
    });

    // @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
    test('an upgrade inside a month in between costs its difference for the rest of that month', async () => {
        const account = await paidFromNovember();
        // Ten of the thirty-one days from 16 December are left on 6 January.
        await changedOn(account, '2027-01-06', [line('plan', 'PRO', 80), ARCHIVE()]);

        await account.renew(utc('2027-02-20'));

        assert.deepEqual(chargedOf(account, 'plan'), [
            ['2026-11-16', '2026-12-16', 49],
            ['2026-12-16', '2027-01-16', 49],
            ['2027-01-06', '2027-01-16', 10],
            ['2027-01-16', '2027-02-16', 80],
            ['2027-02-16', '2027-03-16', 80],
        ]);
    });

    test('a discount for three months is taken off the first three, and no other', async () => {
        const account = await paidFromNovember({
            lineItems: [
                STANDARD(),
                ARCHIVE(),
                discountLine(9.8, {
                    promoCode: {
                        code: 'WELCOME20',
                        label: '20 %',
                        valueType: 'PERCENT',
                        value: 20,
                        resolvedAmountNet: 9.8,
                        durationType: 'MONTHS',
                        durationValue: 3,
                    },
                }),
            ],
        });

        await account.renew(utc('2027-03-20'));

        assert.deepEqual(
            chargedOf(account, 'discount').map(([start, , amount]) => [start, amount]),
            [
                ['2026-11-16', -9.8],
                ['2026-12-16', -9.8],
                ['2027-01-16', -9.8],
            ],
        );
        assert.deepEqual(amountsOf(account, 'plan'), [49, 49, 49, 49, 49]);
    });

    // @requirement SC-PRIC-055 — Nothing is charged in a trial, without a contract, early, or after the end
    test('a cancellation that lands later: every month up to its day, none from it', async () => {
        const account = await paidFromNovember();
        Object.assign(account.subscription, {
            canceledAt: utc('2027-01-02'),
            canceledEffectiveAt: utc('2027-03-16'),
        });

        await account.renew(utc('2027-02-20'));
        await account.renew(utc('2027-04-20'));

        const months = [
            ['2026-11-16', '2026-12-16'],
            ['2026-12-16', '2027-01-16'],
            ['2027-01-16', '2027-02-16'],
            ['2027-02-16', '2027-03-16'],
        ];
        assert.deepEqual(
            chargedOf(account, 'plan'),
            months.map((month) => [...month, 49]),
        );
        assert.deepEqual(
            chargedOf(account, 'bundle'),
            months.map((month) => [...month, 10]),
        );
    });
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
// @requirement SC-PRIC-058 — An account begins with the current window, and nothing before it is guessed
describe('an account the late renewal finds without a charge', () => {
    test('begins with the period that runs now, and holds no less than one period of each', async () => {
        const account = anAccount({
            subscription: {
                startedAt: NOVEMBER,
                currentPeriodStart: NOVEMBER,
                currentPeriodEnd: DECEMBER,
                billingAnchorDay: 16,
            },
        });
        account.book({
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
        });
        // Its contract was written after the windows had been moved on.
        await account.renew(utc('2027-02-20'));
        await account.contract({ effectiveFrom: NOVEMBER, lineItems: [STANDARD(), ARCHIVE()] });

        await account.charge(utc('2027-02-21'));

        assert.deepEqual(chargedOf(account, 'plan'), [['2027-02-16', '2027-03-16', 49]]);
        assert.deepEqual(chargedOf(account, 'bundle'), [['2027-02-16', '2027-03-16', 10]]);
    });
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
// @requirement SC-BUN-002 — An add-on's periods end on the day the plan's do
describe('an add-on whose first renewal comes late', () => {
    test('stored without a window beside a yearly plan: each month from the start of the paid year', async () => {
        const account = await paidFromNovember({
            subscription: { billingCycle: 'YEARLY', currentPeriodEnd: utc('2027-11-16') },
            booking: {
                startedAt: utc('2026-11-02'),
                currentPeriodStart: null,
                currentPeriodEnd: null,
            },
            lineItems: [STANDARD_YEARLY(), ARCHIVE()],
        });

        await account.renew(utc('2027-02-20'));

        assert.deepEqual(chargedOf(account, 'bundle'), [
            ['2026-11-16', '2026-12-16', 10],
            ['2026-12-16', '2027-01-16', 10],
            ['2027-01-16', '2027-02-16', 10],
            ['2027-02-16', '2027-03-16', 10],
        ]);
        assert.deepEqual(windowOf(account.bookings[0]), ['2027-02-16', '2027-03-16']);
    });

    test('stored without a window, the plan’s boundaries moved from half past two to three by the clocks: no period of minutes', async () => {
        // Half past two in Berlin on 28 February; on 28 March the clocks skip it.
        const start = at('2027-02-28T01:30:00.000Z');
        const account = await paidFromNovember({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: start,
                currentPeriodStart: start,
                currentPeriodEnd: at('2028-02-28T01:30:00.000Z'),
                billingAnchorDay: 28,
                billingTimeZone: BERLIN,
            },
            booking: {
                startedAt: utc('2027-02-10'),
                currentPeriodStart: null,
                currentPeriodEnd: null,
            },
            lineItems: [STANDARD_YEARLY(), ARCHIVE()],
        });
        await account.charge(start);

        await account.renew(at('2027-06-01T08:00:00.000Z'));

        assert.deepEqual(
            rowsOf(account, 'bundle').map((row) => [row.periodStart.toISOString(), row.amountNet]),
            [
                ['2027-02-28T01:30:00.000Z', 10],
                ['2027-03-28T01:00:00.000Z', 10],
                ['2027-04-28T00:30:00.000Z', 10],
                ['2027-05-28T00:30:00.000Z', 10],
            ],
        );
    });

    // @requirement SC-BUN-003 — The first period of a booking is short, and charged for exactly that stretch
    test('booked inside a month: its share of that month, then whole months', async () => {
        const account = await paidFromNovember({
            booking: { startedAt: utc('2026-12-06'), currentPeriodStart: utc('2026-12-06') },
        });
        await account.charge(utc('2026-12-06'));

        await account.renew(utc('2027-02-20'));

        assert.deepEqual(chargedOf(account, 'bundle'), [
            ['2026-12-06', '2026-12-16', 3.33],
            ['2026-12-16', '2027-01-16', 10],
            ['2027-01-16', '2027-02-16', 10],
            ['2027-02-16', '2027-03-16', 10],
        ]);
    });
});

// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
describe('a plan change after a late renewal', () => {
    for (const cycle of ['MONTHLY', 'YEARLY']) {
        test(`to ${cycle}: the preview and the account name the same amount, measured on the month that runs`, async (t) => {
            const tenant = await aTenant(t, { addOns: [] });
            await tenant.account.renew(utc('2027-02-03'));
            t.mock.timers.setTime(utc('2027-02-15').getTime());

            const shown = await tenant.preview('BUSINESS', cycle);
            await tenant.change('BUSINESS', cycle);

            const change = rowsOf(tenant.account, 'plan').find(
                (row) => row.origin === 'planChange',
            );
            assert.equal(shown.proration.daysInPeriod, 28, 'February, not the months skipped');
            assert.equal(shown.proration.daysRemainingInPeriod, 14);
            // Half of the 50 between them, or a year less half of the 49 paid.
            assert.equal(shown.proration.prorataDeltaNet, cycle === 'MONTHLY' ? 25 : 965.5);
            assert.equal(change.amountNet, shown.proration.prorataDeltaNet);
        });
    }
});

// @requirement SC-OPS-008 — A scheduled job that has not run for months catches up in one step
describe('the window a late renewal opens', () => {
    const calendar = { billingAnchorDay: 31, billingTimeZone: null };
    const running = { billingCycle: 'MONTHLY', canceledAt: null, canceledEffectiveAt: null };

    test('is the period of the plan that runs now, its commitment ending with it', () => {
        const next = computeNextPeriod(
            { ...running, ...calendar, currentPeriodEnd: utc('2027-01-31') },
            utc('2027-05-10'),
        );
        assert.deepEqual(next, {
            currentPeriodStart: utc('2027-04-30'),
            currentPeriodEnd: utc('2027-05-31'),
            minimumTermUntil: utc('2027-05-31'),
        });
    });

    test('of an add-on that ends inside the period that runs, stops at that end', () => {
        const next = computeNextBundlePeriod(
            {
                ...running,
                currentPeriodEnd: utc('2027-01-31'),
                canceledEffectiveAt: utc('2027-05-20'),
            },
            { billingCycle: 'MONTHLY', ...calendar, endsAt: null },
            utc('2027-05-10'),
        );
        assert.deepEqual(next, {
            currentPeriodStart: utc('2027-04-30'),
            currentPeriodEnd: utc('2027-05-20'),
        });
    });
});

// A renewal that writes an add-on's row as it read it before a change leaves
// that row behind the account, which charged the days up to the plan's old
// billing day with the change. The window opened from the plan's new day then
// reaches back into them.
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
test('a window that begins in days charged already is charged for its rest alone', async () => {
    const account = await paidFromNovember();
    const newDay = utc('2026-12-10');
    Object.assign(account.subscription, {
        billingCycle: 'YEARLY',
        billingAnchorDay: 10,
        currentPeriodStart: newDay,
        currentPeriodEnd: utc('2027-12-10'),
    });
    await changedOn(account, '2026-12-10', [STANDARD_YEARLY(), ARCHIVE()]);
    Object.assign(account.bookings[0], {
        currentPeriodStart: newDay,
        currentPeriodEnd: utc('2027-01-10'),
    });

    await account.charge(utc('2026-12-20'));
    await account.charge(utc('2026-12-21'));

    // 25 of the 31 days up to 10 January.
    assert.deepEqual(chargedOf(account, 'bundle'), [
        ['2026-11-16', '2026-12-16', 10],
        ['2026-12-16', '2027-01-10', 8.06],
    ]);
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('a scheduled change comes due while the renewal is behind', () => {
    const DUE = JANUARY;
    const A_MS = 1;
    const MOVES_TO_STARTER = {
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: DUE,
    };
    const NOVEMBER_PAID = [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 10],
    ];
    const DECEMBER_CHARGED = [
        ['plan', '2026-12-16', 49],
        ['bundle', '2026-12-16', 10],
    ];
    const entriesOf = (account) =>
        account.ledger.rows.map((row) => [row.source, day(row.periodStart), row.amountNet]);

    /** The change to STARTER at 9, which ends the add-on, made as the run on its date makes it. */
    async function theChangeIsMade(account) {
        Object.assign(account.subscription, {
            plan: 'STARTER',
            currentPeriodStart: DUE,
            currentPeriodEnd: utc('2027-02-16'),
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
        });
        Object.assign(account.bookings[0], { canceledAt: DUE, canceledEffectiveAt: DUE });
        await changedOn(account, '2027-01-16', [line('plan', 'STARTER', 9)]);
    }

    for (const [when, now, charged] of [
        [
            'a millisecond before its date, the period waits for the renewal',
            DUE.getTime() - A_MS,
            [],
        ],
        ['on its date', DUE.getTime(), DECEMBER_CHARGED],
        ['weeks later', utc('2027-02-01').getTime(), DECEMBER_CHARGED],
    ]) {
        test(`${when}: ${JSON.stringify(charged)}`, async () => {
            const account = await paidFromNovember({ subscription: MOVES_TO_STARTER });
            const rows = structuredClone([account.subscription, account.bookings]);
            await account.charge(new Date(now));
            await account.charge(new Date(now));
            assert.deepEqual(entriesOf(account), [...NOVEMBER_PAID, ...charged]);
            assert.deepEqual([account.subscription, account.bookings], rows, 'no row is moved');
        });
    }

    for (const [first, before] of [
        ['the account is charged', (account) => account.charge(DUE)],
        ['the renewal catches up', (account) => account.renew(utc('2027-01-20'))],
        [
            'the run settles the time up to its date',
            (account) => account.service.recordChargesBefore('t1', DUE),
        ],
    ]) {
        test(`${first} before the change is made: the add-on it ends has cost its last month, once`, async () => {
            const account = await paidFromNovember({ subscription: MOVES_TO_STARTER });
            await before(account);
            await theChangeIsMade(account);
            await account.charge(utc('2027-01-20'));
            await account.charge(utc('2027-01-21'));
            assert.deepEqual(entriesOf(account), [
                ...NOVEMBER_PAID,
                ...DECEMBER_CHARGED,
                ['plan', '2027-01-16', 9],
            ]);
        });
    }

    test('a year no renewal opened is charged before the change into months closes it', async () => {
        const begun = utc('2024-11-16');
        const account = anAccount({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: begun,
                currentPeriodStart: begun,
                currentPeriodEnd: utc('2025-11-16'),
                billingAnchorDay: 16,
                ...MOVES_TO_STARTER,
                pendingEffectiveAt: NOVEMBER,
            },
        });
        await account.contract({ effectiveFrom: begun, lineItems: [STANDARD_YEARLY()] });
        await account.charge(begun);

        await account.charge(utc('2026-11-20'));

        assert.deepEqual(chargedOf(account, 'plan'), [
            ['2024-11-16', '2025-11-16', 490],
            ['2025-11-16', '2026-11-16', 490],
        ]);
    });

    test('where no run makes scheduled changes, the account waits for none and charges nothing ahead of the renewal', async () => {
        const account = await paidFromNovember({
            subscription: MOVES_TO_STARTER,
            installation: { scheduledChangesAreMade: false },
        });
        await account.charge(utc('2027-02-01'));
        assert.deepEqual(entriesOf(account), NOVEMBER_PAID);
    });
});
