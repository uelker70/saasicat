// A discount belongs to the agreement it was made in: the contract that records
// it and the contracts that replace that one, each where the one before ends.
// It ends where they do. A subscription started again after its end is under
// an agreement of its own, and takes nothing of the old one's discounts — not
// on the new periods that fall on the old ones' days, and not what was left of
// them on a year.
//
// Standard at 49 from April 2026, a code taking 9.80 off each of twelve
// months; what comes after it costs 59 a month and 590 a year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { anAccount, discountLine, line, utc } from './helpers/charge-journal.js';

const STANDARD = () => line('plan', 'STANDARD', 49);
const MONTHLY = () => line('plan', 'STANDARD', 59);
const YEARLY = () => line('plan', 'STANDARD', 590, { billingCycle: 'yearly' });
const WELCOME = () =>
    discountLine(9.8, {
        promoCode: {
            code: 'WELCOME20',
            durationType: 'MONTHS',
            durationValue: 12,
            resolvedAmountNet: 9.8,
        },
    });

const APRIL = utc('2026-04-01');
const MAY = utc('2026-05-01');
const JUNE = utc('2026-06-01');
const JULY = utc('2026-07-01');

/** Standard under the code from April, charged for it; its contract ends at `until` where one is given. */
async function underTheCode({ until = null } = {}) {
    const account = anAccount({
        subscription: { startedAt: APRIL, currentPeriodStart: APRIL, currentPeriodEnd: MAY },
    });
    await account.contract({ effectiveFrom: APRIL, until, lineItems: [STANDARD(), WELCOME()] });
    await account.charge(APRIL);
    return account;
}

/** Rolls the window to `start` until `end` and charges it. */
async function renewed(account, start, end) {
    account.roll(start, end);
    await account.charge(start);
}

const discounts = (account) =>
    account
        .entries()
        .filter(([, source]) => source === 'discount')
        .map(([start, , origin, amount]) => [start, origin, amount]);
const APRILS = ['2026-04-01', 'activation', -9.8];

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a subscription started again after its contract ended', () => {
    test('at the very moment the old one ended: none of the code, then or later', async () => {
        const account = await underTheCode({ until: MAY });

        await account.contract({ effectiveFrom: MAY, lineItems: [MONTHLY()] });
        await renewed(account, MAY, JUNE);
        await renewed(account, JUNE, JULY);

        assert.deepEqual(discounts(account), [APRILS]);
    });

    test('by the year: what is left of the code is not taken off it', async () => {
        const account = await underTheCode({ until: utc('2026-04-16') });

        await account.contract({ effectiveFrom: utc('2026-04-16'), lineItems: [YEARLY()] });
        Object.assign(account.subscription, { billingCycle: 'YEARLY', billingAnchorDay: 16 });
        await renewed(account, utc('2026-04-16'), utc('2027-04-16'));

        assert.deepEqual(discounts(account), [APRILS]);
    });

    test('after the contract was written again meanwhile: the last one’s end is the end', async () => {
        const account = await underTheCode();
        await account.supersede(utc('2026-04-10'));
        await account.contract({
            effectiveFrom: utc('2026-04-10'),
            until: MAY,
            lineItems: [STANDARD()],
        });

        await account.contract({ effectiveFrom: MAY, lineItems: [MONTHLY()] });
        await renewed(account, MAY, JUNE);

        assert.deepEqual(discounts(account), [APRILS]);
    });

    test('under the same code again: the new agreement’s own, from its first period', async () => {
        const account = await underTheCode({ until: MAY });

        const again = await account.contract({
            effectiveFrom: utc('2026-05-10'),
            lineItems: [MONTHLY(), WELCOME()],
        });
        account.subscription.billingAnchorDay = 10;
        await renewed(account, utc('2026-05-10'), utc('2026-06-10'));
        await renewed(account, utc('2026-06-10'), utc('2026-07-10'));

        assert.deepEqual(discounts(account).slice(1), [
            ['2026-05-10', 'renewal', -9.8],
            ['2026-06-10', 'renewal', -9.8],
        ]);
        assert.ok(account.ledger.rows.slice(2).every((row) => row.contractId === again.id));
    });

    test('a discount booked after the end stays as it was written, and nothing is booked against it', async () => {
        const account = await underTheCode({ until: MAY });
        await account.contract({ effectiveFrom: MAY, lineItems: [MONTHLY()] });
        const [, april] = account.ledger.rows;
        account.ledger.rows.push({
            ...april,
            id: 'charge-written-in-may',
            origin: 'renewal',
            periodStart: MAY,
            periodEnd: JUNE,
            bookedAt: MAY,
        });

        await renewed(account, MAY, JUNE);
        await renewed(account, JUNE, JULY);

        assert.deepEqual(
            account
                .entries()
                .slice(2)
                .map(([start, source, , amount]) => [start, source, amount])
                .sort(),
            [
                ['2026-05-01', 'discount', -9.8],
                ['2026-05-01', 'plan', 59],
                ['2026-06-01', 'plan', 59],
            ],
        );
    });
});

// @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a contract replaced is no end of its agreement', () => {
    const MAYS = ['2026-05-01', 'renewal', -9.8];

    test('a change scheduled for the end of the period, or a newer version: the code runs on', async () => {
        const account = await underTheCode();

        await account.supersede(MAY);
        await account.contract({ effectiveFrom: MAY, lineItems: [MONTHLY()] });
        await renewed(account, MAY, JUNE);

        assert.deepEqual(discounts(account), [APRILS, MAYS]);
    });

    test('an offer concluded while the subscription runs: the code runs on beside it', async () => {
        const account = await underTheCode();

        await account.supersede(MAY);
        await account.contract({ effectiveFrom: MAY, offer: 'offer-2', lineItems: [MONTHLY()] });
        await renewed(account, MAY, JUNE);

        assert.deepEqual(discounts(account), [APRILS, MAYS]);
    });

    test('an end taken back before its day: the code runs on', async () => {
        const account = await underTheCode({ until: MAY });

        await account.supersede(utc('2026-04-20'));
        await account.contract({ effectiveFrom: utc('2026-04-20'), lineItems: [STANDARD()] });
        await renewed(account, MAY, JUNE);

        assert.deepEqual(discounts(account), [APRILS, MAYS]);
    });

    test('a year begun before an end that is already set: what is left of the code is taken off it', async () => {
        const account = await underTheCode({ until: JULY });

        await account.supersede(utc('2026-04-16'));
        await account.contract({
            effectiveFrom: utc('2026-04-16'),
            until: JULY,
            lineItems: [YEARLY()],
        });
        Object.assign(account.subscription, { billingCycle: 'YEARLY', billingAnchorDay: 16 });
        await renewed(account, utc('2026-04-16'), utc('2027-04-16'));

        assert.deepEqual(discounts(account), [APRILS, ['2026-04-16', 'planChange', -107.8]]);
    });
});

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a plan changed in the middle of the month leaves a discount the months agreed', () => {
    const NOVEMBER = utc('2026-11-01');
    const DECEMBER = utc('2026-12-01');
    const JANUARY = utc('2027-01-01');
    const FEBRUARY = utc('2027-02-01');
    const MARCH = utc('2027-03-01');
    const CHANGED = utc('2026-11-16');
    const promotions = [
        { id: 'promo-start', type: 'intro', value: { months: 3 }, resolvedAmountNet: 9.8 },
    ];
    const promoCode = {
        code: 'START20',
        durationType: 'MONTHS',
        durationValue: 3,
        resolvedAmountNet: 9.8,
    };

    for (const [what, agreed] of [
        ['a promotion', discountLine(9.8, { promotions })],
        ['a code', discountLine(9.8, { promoCode })],
    ]) {
        test(`${what}: November, December and January, and none after`, async () => {
            const account = anAccount({
                subscription: {
                    startedAt: NOVEMBER,
                    currentPeriodStart: NOVEMBER,
                    currentPeriodEnd: DECEMBER,
                },
            });
            await account.contract({ effectiveFrom: NOVEMBER, lineItems: [STANDARD(), agreed] });
            await account.charge(NOVEMBER);

            await account.supersede(CHANGED);
            await account.contract({
                effectiveFrom: CHANGED,
                lineItems: [line('plan', 'BUSINESS', 99)],
            });
            await account.charge(CHANGED);
            await renewed(account, DECEMBER, JANUARY);
            await renewed(account, JANUARY, FEBRUARY);
            await renewed(account, FEBRUARY, MARCH);

            assert.deepEqual(discounts(account), [
                ['2026-11-01', 'activation', -9.8],
                ['2026-12-01', 'renewal', -9.8],
                ['2027-01-01', 'renewal', -9.8],
            ]);
            // The change itself is charged: half a month of what BUSINESS costs more.
            assert.ok(
                account
                    .entries()
                    .some(
                        ([, source, origin, net]) =>
                            [source, origin, net].join() === 'plan,planChange,25',
                    ),
            );
        });
    }
});
