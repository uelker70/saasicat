// A contract replaced before it began was in force on no day: a tenant that
// concluded an offer in its trial and then books an add-on has two contracts
// from the same start, and only the second one counts. Every charge is priced
// by it, so a period is one invoice; a discount both of them name is one
// discount, counted from the first period that was paid.

// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';
import { anAccount, discountLine, line, utc } from './helpers/charge-journal.js';

const START = utc('2026-11-16');
const DECEMBER = utc('2026-12-16');
const JANUARY = utc('2027-01-16');
const FEBRUARY = utc('2027-02-16');

const plan = (net = 49, key = 'STANDARD') =>
    line('plan', key, net, { sourceVersionId: `pv-${key.toLowerCase()}` });
const calendar = () => line('bundle', 'CALENDAR', 10, { sourceVersionId: 'bv-calendar' });
const twoMonthsHalfPrice = () =>
    discountLine(20, {
        promotions: [{ id: 'launch', type: 'intro', value: { months: 2 }, resolvedAmountNet: 20 }],
    });

/** Stores hand contracts of one start out newest first or oldest first; neither may matter. */
const inEitherOrder = (contracts, newestFirst) => ({
    list: async (filter, tx) => {
        const listed = await contracts.list(filter, tx);
        return newestFirst ? [...listed].reverse() : listed;
    },
});

/**
 * The account of a tenant whose contract from 16 November, `agreed`, was
 * replaced before it began by one that says `now` — after `meanwhile`, what
 * the account did while the first still stood.
 */
async function replacedBeforeItBegan(
    { agreed, now, meanwhile = async () => {}, subscription = {} },
    newestFirst,
) {
    const contracts = new FakeSubscriptionContractRepository();
    const read = inEitherOrder(contracts, newestFirst);
    const account = anAccount({
        subscription: {
            currentPeriodStart: START,
            currentPeriodEnd: DECEMBER,
            billingAnchorDay: 16,
            startedAt: START,
            ...subscription,
        },
        contracts: new Proxy(contracts, {
            get: (target, key) => {
                if (key === 'list') return read.list;
                const member = target[key];
                return typeof member === 'function' ? member.bind(target) : member;
            },
        }),
    });
    const first = await account.contract({ effectiveFrom: START, lineItems: agreed });
    await meanwhile(account);
    await contracts.supersede(first.id, { tenantId: 't1', at: START, readEffectiveUntil: null });
    const second = await account.contract({ effectiveFrom: START, lineItems: now });
    return { account, first, second };
}

function bookCalendar(account) {
    account.book({
        bundleVersionId: 'bv-calendar',
        startedAt: utc('2026-11-12'),
        currentPeriodStart: START,
        currentPeriodEnd: DECEMBER,
    });
}

/** Moves plan and add-on on a month and charges it, as the renewal does. */
async function renewed(account, start, end) {
    account.roll(start, end);
    for (const booking of account.bookings) {
        Object.assign(booking, { currentPeriodStart: start, currentPeriodEnd: end });
    }
    await account.charge(start);
}

for (const newestFirst of [false, true]) {
    const order = newestFirst ? 'newest first' : 'oldest first';

    describe(`a contract replaced before it began, contracts listed ${order}`, () => {
        test('two months are charged under the contract that replaced it, each line once', async () => {
            const { account, second } = await replacedBeforeItBegan(
                { agreed: [plan()], now: [plan(), calendar()], meanwhile: bookCalendar },
                newestFirst,
            );

            await account.charge(START);
            await renewed(account, DECEMBER, JANUARY);

            assert.deepEqual(account.entries(), [
                ['2026-11-16', 'bundle', 'bundleBooking', 10],
                ['2026-11-16', 'plan', 'activation', 49],
                ['2026-12-16', 'bundle', 'renewal', 10],
                ['2026-12-16', 'plan', 'renewal', 49],
            ]);
            assert.deepEqual(contractsCharged(account), [second.id]);
        });

        test('a period that opens before the contract does is priced by the contract that replaced it', async () => {
            const opened = utc('2026-11-15');
            const { account, second } = await replacedBeforeItBegan(
                {
                    agreed: [plan()],
                    now: [plan(), calendar()],
                    meanwhile: (one) => {
                        bookCalendar(one);
                        one.bookings[0].currentPeriodStart = opened;
                    },
                    subscription: { currentPeriodStart: opened },
                },
                newestFirst,
            );

            await account.charge(opened);

            assert.deepEqual(contractsCharged(account), [second.id]);
            assert.equal(account.ledger.rows.length, 2);
        });

        test('a discount both name runs its two months, counted from a period charged before the replacement', async () => {
            const opened = utc('2026-11-15');
            const { account } = await replacedBeforeItBegan(
                {
                    agreed: [plan(), twoMonthsHalfPrice()],
                    now: [plan(), calendar(), twoMonthsHalfPrice()],
                    meanwhile: (one) => one.charge(opened),
                    subscription: {
                        currentPeriodStart: opened,
                        billingAnchorDay: 15,
                        currentPeriodEnd: utc('2026-12-15'),
                    },
                },
                newestFirst,
            );

            await renewed(account, utc('2026-12-15'), utc('2027-01-15'));
            await renewed(account, utc('2027-01-15'), utc('2027-02-15'));

            assert.deepEqual(
                account.discounts().map(([day, , , amount]) => [day, amount]),
                [
                    ['2026-11-15', -20],
                    ['2026-12-15', -20],
                ],
            );
        });

        test('a discount both name runs its two months from the first period paid', async () => {
            const { account } = await replacedBeforeItBegan(
                {
                    agreed: [plan(), twoMonthsHalfPrice()],
                    now: [plan(), twoMonthsHalfPrice(), calendar()],
                    meanwhile: bookCalendar,
                },
                newestFirst,
            );

            await account.charge(START);
            await renewed(account, DECEMBER, JANUARY);
            await renewed(account, JANUARY, FEBRUARY);

            assert.deepEqual(
                account.discounts().map(([day, , , amount]) => [day, amount]),
                [
                    ['2026-11-16', -20],
                    ['2026-12-16', -20],
                ],
            );
        });

        test('an upgrade both name is charged once, under the contract that replaced it', async () => {
            const { account, second } = await replacedBeforeItBegan(
                {
                    agreed: [plan(99, 'BUSINESS')],
                    now: [plan(99, 'BUSINESS'), calendar()],
                    meanwhile: async (one) => {
                        const running = await one.contract({
                            effectiveFrom: utc('2026-11-01'),
                            until: START,
                            lineItems: [plan()],
                        });
                        await one.charge(utc('2026-11-01'));
                        assert.deepEqual(contractsCharged(one), [running.id]);
                    },
                    subscription: {
                        startedAt: utc('2026-11-01'),
                        currentPeriodStart: utc('2026-11-01'),
                        currentPeriodEnd: utc('2026-12-01'),
                        billingAnchorDay: 1,
                    },
                },
                newestFirst,
            );

            await account.charge(START);

            const upgrade = account.ledger.rows.filter((row) => row.origin === 'planChange');
            assert.deepEqual(
                upgrade.map((row) => [row.contractId, row.amountNet]),
                [[second.id, 25]],
            );
        });
    });
}

function contractsCharged(account) {
    return [...new Set(account.ledger.rows.map((row) => row.contractId))];
}
