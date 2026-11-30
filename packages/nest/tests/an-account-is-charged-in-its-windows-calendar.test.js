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

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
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

// @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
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

/** Archive, granting `EXPORT`, booked on 31 January for the plan's first period. */
async function withArchiveBooked(archive) {
    const account = accountOn(IN_BERLIN, BERLIN);
    await account.contract({ effectiveFrom: at(IN_BERLIN[0]), lineItems: [STANDARD(), archive] });
    const booking = account.book({
        startedAt: at(IN_BERLIN[0]),
        currentPeriodStart: at(IN_BERLIN[0]),
        currentPeriodEnd: at(IN_BERLIN[1]),
        createdAt: at(IN_BERLIN[0]),
        updatedAt: at(IN_BERLIN[0]),
        pendingBundleVersionId: null,
        pendingVersionEffectiveAt: null,
    });
    await account.charge(new Date(at(IN_BERLIN[0]).getTime() + 3_600_000));
    return { account, booking };
}

const ARCHIVE_V1 = () =>
    line('bundle', 'ARCHIVE', 10, { sourceVersionId: 'bv-archive', featuresSnapshot: ['EXPORT'] });

// Half past midnight on 14 February in Berlin: 14 days before 28 February.
const MID_FEBRUARY = '2026-02-13T23:30:00.000Z';

const entriesOf = (account, source) =>
    account.ledger.rows
        .filter((row) => row.source === source)
        .map((row) => [row.periodStart.toISOString(), row.origin, row.amountNet]);

describe('an add-on period counted in Berlin, from 31 January to 28 February', () => {
    // 28 days from half past midnight to half past midnight in Berlin; counted
    // back from the same end in UTC it would be 27.

    test('a switch to a dearer version is charged the difference for its days of 28', async () => {
        const { account, booking } = await withArchiveBooked(ARCHIVE_V1());
        booking.bundleVersionId = 'bv-archive-2';
        await account.supersede(at(MID_FEBRUARY));
        await account.contract({
            effectiveFrom: at(MID_FEBRUARY),
            lineItems: [
                STANDARD(),
                line('bundle', 'ARCHIVE', 12, {
                    sourceVersionId: 'bv-archive-2',
                    metadata: {
                        addOnSwitch: {
                            subscriptionBundleId: booking.id,
                            fromBundleVersionId: 'bv-archive',
                            effectiveAt: MID_FEBRUARY,
                        },
                    },
                }),
            ],
        });
        await account.charge(at(MID_FEBRUARY));

        // 2 a month more, for 14 of 28 days.
        assert.deepEqual(entriesOf(account, 'bundle'), [
            [IN_BERLIN[0], 'bundleBooking', 10],
            [MID_FEBRUARY, 'bundleChange', 1],
        ]);
    });

    test('a feature withdrawn from it is credited for its days of 28', async () => {
        const { account, booking } = await withArchiveBooked(ARCHIVE_V1());
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'EXPORT',
            effectiveFrom: at(MID_FEBRUARY),
            liftedFrom: null,
        });
        const announcedAt = at('2026-02-10T12:00:00.000Z');
        await account.supersede(announcedAt);
        await account.contract({
            effectiveFrom: announcedAt,
            lineItems: [
                STANDARD(),
                ARCHIVE_V1(),
                line('discount', `feature-withdrawal:fw-1:${booking.id}`, -4, {
                    metadata: {
                        generated: true,
                        source: 'feature-withdrawal',
                        reduction: {
                            withdrawalId: 'fw-1',
                            line: 'bundle',
                            key: 'ARCHIVE',
                            subscriptionBundleId: booking.id,
                            amountNet: 4,
                        },
                    },
                }),
            ],
        });
        await account.charge(at(MID_FEBRUARY));

        // 4 a month off, for 14 of 28 days.
        assert.deepEqual(entriesOf(account, 'discount'), [[MID_FEBRUARY, 'credit', -2]]);
    });
});

describe('a yearly discount on a window counted in Berlin, once it is billed monthly', () => {
    test('takes what is left off the first month, its year counted from the day it began there', async () => {
        // 31 January 2027 at half past midnight in Berlin; 28 February after it.
        const yearOn = '2027-01-30T23:30:00.000Z';
        const account = anAccount({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: at(IN_BERLIN[0]),
                currentPeriodStart: at(IN_BERLIN[0]),
                currentPeriodEnd: at(yearOn),
                billingAnchorDay: 31,
                billingTimeZone: BERLIN,
            },
        });
        await account.contract({
            effectiveFrom: at(IN_BERLIN[0]),
            offer: 'offer-yearly',
            lineItems: [
                line('plan', 'PRO', 990, { billingCycle: 'yearly' }),
                {
                    ...discountLine(99, {
                        promoCode: { ...code('BILLING_CYCLES', 2), resolvedAmountNet: 99 },
                    }),
                    billingCycle: 'yearly',
                },
            ],
        });
        await account.charge(new Date(at(IN_BERLIN[0]).getTime() + 3_600_000));

        account.subscription.billingCycle = 'MONTHLY';
        await account.supersede(at(yearOn));
        await account.contract({ effectiveFrom: at(yearOn), lineItems: [STANDARD()] });
        account.roll(at(yearOn), at('2027-02-27T23:30:00.000Z'));
        await account.charge(new Date(at(yearOn).getTime() + 3_600_000));

        // One yearly share of 99 was left; the first month costs 49.
        assert.deepEqual(
            entriesOf(account, 'discount').map(([start, , amount]) => [start, amount]),
            [
                [IN_BERLIN[0], -99],
                [yearOn, -49],
            ],
        );
    });
});
