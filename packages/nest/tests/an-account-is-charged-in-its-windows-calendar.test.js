// An account is charged period by period along the chain of its window, and
// the chain is counted in the calendar the subscription's row records.
//
// The derivation rebuilds the chain from the boundaries it has stored and
// compares each step to the millisecond: it finds a discount's index on it,
// and catches up the periods a renewal job skipped along it. A window counted
// in Berlin keeps meeting its boundaries over both changes of the clocks; a
// row that records no zone keeps meeting its UTC-stable ones.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { anAccount, discountLine, line } from './helpers/charge-journal.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const STANDARD = () => line('plan', 'STANDARD', 49);

// Half past midnight in Berlin on the 31st, or the last day of a shorter month.
const IN_BERLIN = [
    '2026-01-30T23:30:00.000Z',
    '2026-02-27T23:30:00.000Z',
    '2026-03-30T22:30:00.000Z', // the clocks went forward on 29 March
    '2026-04-29T22:30:00.000Z',
    '2026-05-30T22:30:00.000Z',
    '2026-06-29T22:30:00.000Z',
    '2026-07-30T22:30:00.000Z',
    '2026-08-30T22:30:00.000Z',
    '2026-09-29T22:30:00.000Z',
    '2026-10-30T23:30:00.000Z', // and back on 25 October
    '2026-11-29T23:30:00.000Z',
    '2026-12-30T23:30:00.000Z',
];

// The same days, UTC-stable: what a row recording no zone has stored.
const IN_UTC = [
    '2026-01-31T00:30:00.000Z',
    '2026-02-28T00:30:00.000Z',
    '2026-03-31T00:30:00.000Z',
    '2026-04-30T00:30:00.000Z',
    '2026-05-31T00:30:00.000Z',
    '2026-06-30T00:30:00.000Z',
    '2026-07-31T00:30:00.000Z',
    '2026-08-31T00:30:00.000Z',
    '2026-09-30T00:30:00.000Z',
    '2026-10-31T00:30:00.000Z',
    '2026-11-30T00:30:00.000Z',
    '2026-12-31T00:30:00.000Z',
];

const code = (durationType, durationValue) => ({
    code: 'WELCOME20',
    label: '20 %',
    valueType: 'PERCENT',
    value: 20,
    resolvedAmountNet: 9.8,
    durationType,
    durationValue,
});

/** A monthly subscription on the 31st, its window opened at `boundaries[0]` in `billingTimeZone`. */
function accountOn(boundaries, billingTimeZone) {
    return anAccount({
        subscription: {
            startedAt: at(boundaries[0]),
            currentPeriodStart: at(boundaries[0]),
            currentPeriodEnd: at(boundaries[1]),
            billingAnchorDay: 31,
            billingTimeZone,
        },
    });
}

/**
 * Concludes `discount` with the first period, charges it, and then charges once
 * more after a renewal job that did not run until November: the plan periods
 * and the discounts written, by the moment each starts.
 */
async function caughtUpOverBothChanges(boundaries, billingTimeZone, discount) {
    const account = accountOn(boundaries, billingTimeZone);
    await account.contract({
        effectiveFrom: at(boundaries[0]),
        offer: 'offer-1',
        lineItems: [STANDARD(), discount],
    });
    await account.charge(new Date(at(boundaries[0]).getTime() + 3_600_000));
    account.roll(at(boundaries[10]), at(boundaries[11]));
    await account.charge(new Date(at(boundaries[10]).getTime() + 3_600_000));
    const startsOf = (source) =>
        account.ledger.rows
            .filter((row) => row.source === source)
            .map((row) => row.periodStart.toISOString())
            .sort();
    return { plan: startsOf('plan'), discounts: startsOf('discount') };
}

describe('a window counted in Berlin, caught up over both changes of the clocks', () => {
    test('is charged every period once, none missing, and its discount for its first cycles', async () => {
        const charged = await caughtUpOverBothChanges(
            IN_BERLIN,
            BERLIN,
            discountLine(9.8, { promoCode: code('BILLING_CYCLES', 3) }),
        );
        assert.deepEqual(charged.plan, IN_BERLIN.slice(0, 11));
        assert.deepEqual(charged.discounts, IN_BERLIN.slice(0, 3));
    });

    test('and a discount for three months in the months that start before three months are up', async () => {
        const charged = await caughtUpOverBothChanges(
            IN_BERLIN,
            BERLIN,
            discountLine(9.8, { promoCode: code('MONTHS', 3) }),
        );
        assert.deepEqual(charged.discounts, IN_BERLIN.slice(0, 3));
    });
});

describe('a window whose row records no zone, caught up over the same changes', () => {
    test('meets its UTC-stable boundaries: every period once, its discount for its first cycles', async () => {
        const charged = await caughtUpOverBothChanges(
            IN_UTC,
            null,
            discountLine(9.8, { promoCode: code('BILLING_CYCLES', 3) }),
        );
        assert.deepEqual(charged.plan, IN_UTC.slice(0, 11));
        assert.deepEqual(charged.discounts, IN_UTC.slice(0, 3));
    });

    test('and a discount for three months in its first three', async () => {
        const charged = await caughtUpOverBothChanges(
            IN_UTC,
            null,
            discountLine(9.8, { promoCode: code('MONTHS', 3) }),
        );
        assert.deepEqual(charged.discounts, IN_UTC.slice(0, 3));
    });
});

describe('an add-on booked in a period the clocks change in', () => {
    // 31 a month, so a day is 1. The whole period it is a part of runs from
    // half past midnight to half past midnight in Berlin: an hour short of
    // 31 days in March, an hour over in October — 31 days either way.
    async function firstCharge(periodStart, periodEnd, bookedAt) {
        const account = accountOn(IN_BERLIN, BERLIN);
        account.roll(at(periodStart), at(periodEnd));
        await account.contract({
            effectiveFrom: at(IN_BERLIN[0]),
            lineItems: [
                STANDARD(),
                line('bundle', 'ARCHIVE', 31, { sourceVersionId: 'bv-archive' }),
            ],
        });
        account.book({
            startedAt: at(bookedAt),
            currentPeriodStart: at(bookedAt),
            currentPeriodEnd: at(periodEnd),
            createdAt: at(bookedAt),
            updatedAt: at(bookedAt),
        });
        await account.charge(at(bookedAt));
        return account.ledger.rows
            .filter((row) => row.source === 'bundle')
            .map((row) => [row.periodStart.toISOString(), row.amountNet]);
    }

    test('is charged its remaining days of 31 when the clocks went forward', async () => {
        // Booked at midnight on 21 March: 10 days to 31 March, less half an hour.
        assert.deepEqual(
            await firstCharge(IN_BERLIN[1], IN_BERLIN[2], '2026-03-20T23:00:00.000Z'),
            [['2026-03-20T23:00:00.000Z', 10]],
        );
    });

    test('and when they went back', async () => {
        // Booked at midnight on 21 October: 10 days to 31 October, and an hour and a half.
        assert.deepEqual(
            await firstCharge(IN_BERLIN[8], IN_BERLIN[9], '2026-10-20T22:00:00.000Z'),
            [['2026-10-20T22:00:00.000Z', 10]],
        );
    });
});
