// What a subscription pays while a feature it holds is withdrawn: its line
// reduced by the operator's amount for exactly the days without the feature —
// charged with the period where the period is charged then, credited from the
// date where the period was charged before, and taken back for the days the
// feature was there again — and, where it ends at once, the unused rest of
// what it was charged.
//
// Every case goes through `SubscriberChargeService.recordDueCharges` over a
// monthly subscription at 49 on `STANDARD`, which grants `EXPORT`, whose window
// a test rolls the way a renewal job does. The operator named a reduction of
// 10 a month for it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    anAccount,
    cancelledOwing,
    line,
    planReductionLine,
    utc,
} from './helpers/charge-journal.js';

const plan = (priceNet = 49, overrides = {}) =>
    line('plan', 'STANDARD', priceNet, {
        sourceVersionId: 'pv-standard',
        featuresSnapshot: ['EXPORT'],
        ...overrides,
    });

/** The reduction line the announcement adds for the plan. */
const planReduction = (amountNet = 10, overrides = {}) => planReductionLine(amountNet, overrides);

/** The reduction line the announcement adds for one booking of an add-on. */
const bookingReduction = (subscriptionBundleId, amountNet) =>
    line('discount', `feature-withdrawal:fw-1:${subscriptionBundleId}`, -amountNet, {
        metadata: {
            generated: true,
            source: 'feature-withdrawal',
            reduction: {
                withdrawalId: 'fw-1',
                line: 'bundle',
                key: 'ARCHIVE',
                subscriptionBundleId,
                amountNet,
            },
        },
    });

const withdrawal = (fields = {}) => ({
    id: 'fw-1',
    featureKey: 'EXPORT',
    effectiveFrom: utc('2026-03-15'),
    liftedFrom: null,
    liftedAt: null,
    ...fields,
});

/** Lifts `withdrawn` from `from`, as the operator's lift on `recordedOn` records it. */
function lift(withdrawn, from, recordedOn) {
    withdrawn.liftedFrom = utc(from);
    withdrawn.liftedAt = utc(recordedOn);
}

/** An account charged January to March on `STANDARD`, with an add-on where `lines` books one. */
async function chargedThroughMarch(lines = [plan()]) {
    const account = anAccount();
    await account.contract({ lineItems: lines });
    await account.charge(utc('2026-01-10'));
    for (const [start, end] of [
        ['2026-02-01', '2026-03-01'],
        ['2026-03-01', '2026-04-01'],
    ]) {
        account.roll(utc(start), utc(end));
        await account.charge(utc(start));
    }
    return account;
}

/** The announcement on 10 March: the withdrawal told, and the successor carrying its reductions. */
async function announced(account, fields = {}, lineItems = [plan(), planReduction()]) {
    const told = account.toldOfWithdrawal(withdrawal(fields));
    await account.supersede(utc('2026-03-10'));
    await account.contract({ effectiveFrom: utc('2026-03-10'), lineItems });
    return told;
}

async function renew(account, start, end, at = utc(start)) {
    account.roll(utc(start), utc(end));
    for (const booking of account.bookings) {
        booking.currentPeriodStart = utc(start);
        booking.currentPeriodEnd = utc(end);
    }
    return account.charge(at);
}

const at = (iso) => new Date(iso);
const since = (account, day) => account.entries().filter(([start]) => start >= day);

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a period charged before the withdrawal takes effect', () => {
    test('is credited from its date for the rest of the period, and not before the date', async () => {
        const account = await chargedThroughMarch();
        await announced(account);

        assert.deepEqual(await account.charge(at('2026-03-14T23:59:00.000Z')), [], 'not before');
        await account.charge(utc('2026-03-15'));

        // 17 of March's 31 days without the feature: 10 × 17 / 31.
        assert.deepEqual(since(account, '2026-03-02'), [
            ['2026-03-15', 'discount', 'credit', -5.48],
        ]);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a period charged while the feature is withdrawn', () => {
    test('is reduced with its charge, and the next one is not once the feature is back', async () => {
        const account = await chargedThroughMarch();
        const told = await announced(account);
        await account.charge(utc('2026-03-15'));
        await renew(account, '2026-04-01', '2026-05-01');

        told.liftedFrom = utc('2026-05-01');
        await renew(account, '2026-05-01', '2026-06-01');

        assert.deepEqual(since(account, '2026-04-01'), [
            ['2026-04-01', 'discount', 'renewal', -10],
            ['2026-04-01', 'plan', 'renewal', 49],
            ['2026-05-01', 'plan', 'renewal', 49],
        ]);
    });

    test('is reduced in advance for the days from a date that falls inside it', async () => {
        const account = await chargedThroughMarch();
        await announced(account, { effectiveFrom: utc('2026-04-15') });
        await account.charge(utc('2026-03-20'));
        await renew(account, '2026-04-01', '2026-05-01');

        // 16 of April's 30 days: 10 × 16 / 30.
        assert.deepEqual(since(account, '2026-03-02'), [
            ['2026-04-01', 'discount', 'renewal', -5.33],
            ['2026-04-01', 'plan', 'renewal', 49],
        ]);
    });

    test('is reduced pro rata where the return is known when it is charged', async () => {
        const account = await chargedThroughMarch();
        const told = await announced(account);
        await account.charge(utc('2026-03-15'));
        told.liftedFrom = utc('2026-04-11');
        await renew(account, '2026-04-01', '2026-05-01');
        await account.charge(utc('2026-04-20'));

        // 10 of April's 30 days, and nothing to take back afterwards.
        assert.deepEqual(since(account, '2026-04-01'), [
            ['2026-04-01', 'discount', 'renewal', -3.33],
            ['2026-04-01', 'plan', 'renewal', 49],
        ]);
    });

    test('is reduced by its share where the end of the add-on cuts it short', async () => {
        const account = anAccount();
        const archive = () =>
            line('bundle', 'ARCHIVE', 10, {
                sourceVersionId: 'bv-archive',
                featuresSnapshot: ['EXPORT'],
            });
        await account.contract({ lineItems: [plan(), archive()] });
        const booking = account.book({
            startedAt: utc('2026-01-01'),
            currentPeriodStart: utc('2026-01-01'),
            canceledAt: utc('2026-01-05'),
            canceledEffectiveAt: utc('2026-02-11'),
        });
        await account.charge(utc('2026-01-10'));
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-02-01') }));
        await account.supersede(utc('2026-01-20'));
        await account.contract({
            effectiveFrom: utc('2026-01-20'),
            lineItems: [plan(), archive(), bookingReduction(booking.id, 4)],
        });

        await account.renew(utc('2026-02-01'));

        // Ten of February's 28 days, of the 10 a month and of the 4 off it.
        assert.deepEqual(since(account, '2026-02-01'), [
            ['2026-02-01', 'bundle', 'renewal', 3.57],
            ['2026-02-01', 'discount', 'renewal', -1.43],
            ['2026-02-01', 'plan', 'renewal', 49],
        ]);
    });

    test('is never taken below nothing', async () => {
        const account = await chargedThroughMarch();
        await announced(account, {}, [plan(), planReduction(60)]);
        await account.charge(utc('2026-03-15'));
        await renew(account, '2026-04-01', '2026-05-01');

        assert.deepEqual(since(account, '2026-04-01'), [
            ['2026-04-01', 'discount', 'renewal', -49],
            ['2026-04-01', 'plan', 'renewal', 49],
        ]);
    });
});

/** A plan that grants two features, at 10 a month. */
const twoFeaturePlan = () => plan(10, { featuresSnapshot: ['EXPORT', 'IMPORT'] });

/** The reduction line of withdrawal `id` for the plan. */
const reductionOf = (id, amountNet) =>
    line('discount', `feature-withdrawal:${id}`, -amountNet, {
        metadata: {
            generated: true,
            source: 'feature-withdrawal',
            reduction: {
                withdrawalId: id,
                line: 'plan',
                key: 'STANDARD',
                subscriptionBundleId: null,
                amountNet,
            },
        },
    });

/** Both features withdrawn, each reducing the plan by its whole price, announced at `at`. */
async function twoWithdrawals(account, at, first, second) {
    const told = [
        account.toldOfWithdrawal(withdrawal({ id: 'fw-1', featureKey: 'EXPORT', ...first })),
        account.toldOfWithdrawal(withdrawal({ id: 'fw-2', featureKey: 'IMPORT', ...second })),
    ];
    await account.supersede(at);
    await account.contract({
        effectiveFrom: at,
        lineItems: [twoFeaturePlan(), reductionOf('fw-1', 10), reductionOf('fw-2', 10)],
    });
    return told;
}

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('two withdrawals of one line', () => {
    test('each take off their own days, up to what those days cost', async () => {
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        await twoWithdrawals(
            account,
            utc('2026-03-10'),
            { effectiveFrom: utc('2026-04-01'), liftedFrom: utc('2026-04-16') },
            { effectiveFrom: utc('2026-04-16') },
        );
        await renew(account, '2026-04-01', '2026-05-01');

        // Fifteen of April's thirty days each, at 10 a month.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-01'),
            [
                ['2026-04-01', 'feature-withdrawal:fw-1', 'renewal', -5],
                ['2026-04-01', 'feature-withdrawal:fw-2', 'renewal', -5],
            ],
        );
    });

    test('take off no more than their days cost where another discount lowers the period', async () => {
        // Agreed with the contract of 10 March, so April is the first period it takes 8.00 off.
        const promo = line('discount', 'promo:SPRING', -8);
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        account.toldOfWithdrawal(
            withdrawal({ effectiveFrom: utc('2026-04-16'), featureKey: 'EXPORT' }),
        );
        await account.supersede(utc('2026-03-10'));
        await account.contract({
            effectiveFrom: utc('2026-03-10'),
            lineItems: [twoFeaturePlan(), promo, reductionOf('fw-1', 10)],
        });
        await renew(account, '2026-04-01', '2026-05-01');

        // April costs 2.00 after the 8.00 off; half of it is without the feature.
        assert.deepEqual(
            account
                .discounts()
                .filter(([day, ref]) => day >= '2026-04-01' && ref === 'feature-withdrawal:fw-1'),
            [['2026-04-01', 'feature-withdrawal:fw-1', 'renewal', -1]],
        );
    });

    test('never take more together than their days cost, and the other gains what one gives back', async () => {
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        await renew(account, '2026-04-01', '2026-05-01');
        const [first] = await twoWithdrawals(
            account,
            utc('2026-04-10'),
            { effectiveFrom: utc('2026-04-10') },
            { effectiveFrom: utc('2026-04-10') },
        );
        await account.charge(utc('2026-04-10'));
        // From 10 April both are missing: 21 of 30 days, 7.00 for the first. That
        // is all those days cost, and the nine before them had both features.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-10'),
            [['2026-04-10', 'feature-withdrawal:fw-1', 'credit', -7]],
        );
        first.liftedFrom = utc('2026-04-20');
        await account.charge(utc('2026-04-21'));

        // From 20 April the first is back, and its days return to the second.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-10'),
            [
                ['2026-04-10', 'feature-withdrawal:fw-1', 'credit', -7],
                ['2026-04-10', 'feature-withdrawal:fw-2', 'credit', -3.67],
                ['2026-04-20', 'feature-withdrawal:fw-1', 'reductionTakenBack', 3.67],
            ],
        );
        assert.deepEqual(await account.charge(utc('2026-04-22')), [], 'and nothing again');
    });

    test('give the other nothing of the days one returns before they have returned', async () => {
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        await renew(account, '2026-04-01', '2026-05-01');
        const [first] = await twoWithdrawals(
            account,
            utc('2026-04-10'),
            { effectiveFrom: utc('2026-04-10') },
            { effectiveFrom: utc('2026-04-10') },
        );
        await account.charge(utc('2026-04-10'));
        first.liftedFrom = utc('2026-04-20');

        // Lifted on the 15th from the 20th: until then the first still holds
        // those days, so a run between asks to write nothing — not even an
        // entry the account would turn away.
        const asked = account.ledger.offered.length;
        await account.charge(utc('2026-04-15'));
        await account.charge(utc('2026-04-19'));
        assert.deepEqual(account.ledger.offered.slice(asked), []);
        await account.charge(utc('2026-04-21'));
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-10'),
            [
                ['2026-04-10', 'feature-withdrawal:fw-1', 'credit', -7],
                ['2026-04-10', 'feature-withdrawal:fw-2', 'credit', -3.67],
                ['2026-04-20', 'feature-withdrawal:fw-1', 'reductionTakenBack', 3.67],
            ],
        );
    });

    test('never take more together than the period costs before one returns, where the other holds nothing yet', async () => {
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        const [first] = await twoWithdrawals(
            account,
            utc('2026-03-10'),
            { effectiveFrom: utc('2026-04-01') },
            { effectiveFrom: utc('2026-04-10') },
        );
        // The first takes all of April's 10.00, so the second is charged nothing off.
        await renew(account, '2026-04-01', '2026-05-01');
        first.liftedFrom = utc('2026-04-20');

        assert.deepEqual(await account.charge(utc('2026-04-15')), [], 'nothing before the 20th');
        await account.charge(utc('2026-04-21'));
        // 19 days for the first, 6.33; the second gets the 3.67 that leaves.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-01'),
            [
                ['2026-04-01', 'feature-withdrawal:fw-1', 'renewal', -10],
                ['2026-04-10', 'feature-withdrawal:fw-2', 'credit', -3.67],
                ['2026-04-20', 'feature-withdrawal:fw-1', 'reductionTakenBack', 3.67],
            ],
        );
    });

    test('never take more together than the period costs where one begins after the other', async () => {
        const account = await chargedThroughMarch([twoFeaturePlan()]);
        await renew(account, '2026-04-01', '2026-05-01');
        await twoWithdrawals(
            account,
            utc('2026-04-01'),
            { effectiveFrom: utc('2026-04-10') },
            { effectiveFrom: utc('2026-04-01') },
        );
        await account.charge(utc('2026-04-01'));
        await account.charge(utc('2026-04-10'));

        // The second is credited at once what the first will leave it, and the
        // first its own share on its date: 10.00 together, never more.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-01'),
            [
                ['2026-04-01', 'feature-withdrawal:fw-2', 'credit', -3],
                ['2026-04-10', 'feature-withdrawal:fw-1', 'credit', -7],
            ],
        );
        assert.deepEqual(
            await account
                .charge(utc('2026-05-01'))
                .then((entries) =>
                    entries.filter(
                        (entry) =>
                            entry.source === 'discount' && entry.periodStart < utc('2026-05-01'),
                    ),
                ),
            [],
            'and nothing taken back at its end',
        );
    });
});

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a reduction granted for days the feature turned out to be there', () => {
    test('is taken back from the day it returned, on that day', async () => {
        const account = await chargedThroughMarch();
        const told = await announced(account);
        await account.charge(utc('2026-03-15'));
        await renew(account, '2026-04-01', '2026-05-01');
        told.liftedFrom = utc('2026-04-21');

        assert.deepEqual(await account.charge(at('2026-04-20T12:00:00.000Z')), [], 'not before');
        await account.charge(utc('2026-04-21'));

        // April was reduced by 10 for 30 days; 10 of them had the feature back.
        assert.deepEqual(since(account, '2026-04-02'), [
            ['2026-04-21', 'discount', 'reductionTakenBack', 3.33],
        ]);
    });

    test('takes nothing back where the withdrawal was lifted before its date', async () => {
        const account = await chargedThroughMarch();
        const told = await announced(account, { effectiveFrom: utc('2026-04-15') });
        told.liftedFrom = utc('2026-03-25');
        await renew(account, '2026-04-01', '2026-05-01');
        await account.charge(utc('2026-04-20'));

        assert.deepEqual(since(account, '2026-03-02'), [['2026-04-01', 'plan', 'renewal', 49]]);
    });

    test('ends with a change into a longer rhythm, which credits the rest of the period', async () => {
        const account = await chargedThroughMarch();
        await announced(account);
        await account.charge(utc('2026-03-15'));
        await renew(account, '2026-04-01', '2026-05-01');

        // On 16 April the subscriber moves to the yearly rhythm.
        await account.supersede(utc('2026-04-16'));
        await account.contract({
            effectiveFrom: utc('2026-04-16'),
            lineItems: [plan(490, { billingCycle: 'yearly' })],
        });
        account.subscription.billingCycle = 'YEARLY';
        account.roll(utc('2026-04-16'), utc('2027-04-16'));
        await account.charge(utc('2026-04-16'));

        // The new period is 490 less what was left of April at 49; the
        // reduction for those 15 days goes back with it.
        assert.deepEqual(since(account, '2026-04-02'), [
            ['2026-04-16', 'discount', 'reductionTakenBack', 5],
            ['2026-04-16', 'plan', 'planChange', 465.5],
        ]);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('the line a reduction stays with', () => {
    test('is the plan in its rhythm on any version that grants the feature', async () => {
        const account = await chargedThroughMarch();
        await announced(account);
        await account.charge(utc('2026-03-15'));
        // A retirement moves the subscription to the next version on 1 April.
        await account.supersede(utc('2026-04-01'));
        await account.contract({
            effectiveFrom: utc('2026-04-01'),
            lineItems: [plan(52, { sourceVersionId: 'pv-next' })],
        });
        await renew(account, '2026-04-01', '2026-05-01');

        assert.deepEqual(since(account, '2026-04-01'), [
            ['2026-04-01', 'discount', 'renewal', -10],
            ['2026-04-01', 'plan', 'renewal', 52],
        ]);
    });

    test('and not a version that no longer grants it', async () => {
        const account = await chargedThroughMarch();
        await announced(account);
        await account.charge(utc('2026-03-15'));
        await account.supersede(utc('2026-04-01'));
        await account.contract({
            effectiveFrom: utc('2026-04-01'),
            lineItems: [plan(39, { sourceVersionId: 'pv-lite', featuresSnapshot: [] })],
        });
        await renew(account, '2026-04-01', '2026-05-01');

        assert.deepEqual(since(account, '2026-04-01'), [['2026-04-01', 'plan', 'renewal', 39]]);
    });

    test('and not another plan the subscriber changed to', async () => {
        const account = await chargedThroughMarch();
        await announced(account);
        await account.charge(utc('2026-03-15'));
        await account.supersede(utc('2026-04-01'));
        await account.contract({
            effectiveFrom: utc('2026-04-01'),
            lineItems: [line('plan', 'PREMIUM', 79, { featuresSnapshot: ['EXPORT'] })],
        });
        await renew(account, '2026-04-01', '2026-05-01');

        assert.deepEqual(since(account, '2026-04-01'), [['2026-04-01', 'plan', 'renewal', 79]]);
    });
});

// @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
describe('ending at once while the feature is withdrawn', () => {
    /** An account with an add-on at 10 a month, the withdrawal in effect from 1 April. */
    async function withAnAddOn() {
        const account = anAccount();
        await account.contract({
            lineItems: [plan(), line('bundle', 'ARCHIVE', 10, { sourceVersionId: 'bv-archive' })],
        });
        account.book({
            startedAt: utc('2026-01-01'),
            currentPeriodStart: utc('2026-01-01'),
            currentPeriodEnd: utc('2026-02-01'),
        });
        await account.charge(utc('2026-01-10'));
        for (const [start, end] of [
            ['2026-02-01', '2026-03-01'],
            ['2026-03-01', '2026-04-01'],
        ]) {
            await renew(account, start, end);
        }
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-04-01') }));
        await account.supersede(utc('2026-03-20'));
        await account.contract({
            effectiveFrom: utc('2026-03-20'),
            lineItems: [
                plan(),
                line('bundle', 'ARCHIVE', 10, { sourceVersionId: 'bv-archive' }),
                planReduction(),
            ],
        });
        await renew(account, '2026-04-01', '2026-05-01');
        return account;
    }

    for (const [name, chargedFirst, creditedBetween] of [
        ['no contract records the reduction yet, the period charged before its date', true, false],
        [
            'no contract records the reduction yet, the period charged while the feature is withdrawn',
            false,
            false,
        ],
        // The end then takes back the part of that reduction it credits as rest.
        ['a run between the date and the end has credited the whole reduction', true, true],
    ]) {
        test(`shows first what it then credits: ${name}`, async () => {
            let account;
            let written = false;
            account = anAccount({
                reductions: {
                    async linesFor() {
                        return written ? [] : [planReduction()];
                    },
                    async recordReductions(tenantId, now) {
                        if (written) return 'nothing';
                        written = true;
                        await account.supersede(now);
                        await account.contract({
                            effectiveFrom: now,
                            lineItems: [plan(), planReduction()],
                        });
                        return 'written';
                    },
                },
            });
            await account.contract({ lineItems: [plan()] });
            await account.charge(utc('2026-01-10'));
            for (const [start, end] of [
                ['2026-02-01', '2026-03-01'],
                ['2026-03-01', '2026-04-01'],
            ]) {
                await renew(account, start, end);
            }
            if (chargedFirst) await renew(account, '2026-04-01', '2026-05-01');
            account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-04-01') }));
            if (!chargedFirst) {
                // Charged without the line: writing it failed, as it may.
                written = true;
                await renew(account, '2026-04-01', '2026-05-01');
                written = false;
            }
            if (creditedBetween) await account.charge(utc('2026-04-05'));

            const shown = await account.service.creditOfEnding('t1', [null], utc('2026-04-11'));
            account.endAtOnce(utc('2026-04-11'));
            const atTheEnd = (await account.charge(utc('2026-04-11'))).filter(
                (entry) => entry.periodStart.getTime() === utc('2026-04-11').getTime(),
            );

            const cents = atTheEnd.reduce(
                (sum, entry) => sum + Math.round(entry.amountNet * 100),
                0,
            );
            assert.equal(shown.creditNet, -cents / 100);
        });
    }

    // @requirement SC-BUN-064 — An add-on ending with its plan is not refunded, unless a withdrawal ends it at once
    test('credits the unused rest of the plan and of every add-on, net of the reduction', async () => {
        const account = await withAnAddOn();
        account.endAtOnce(utc('2026-04-11'));
        await account.charge(utc('2026-04-11'));

        // 20 of April's 30 days unused: 49 × 20 / 30 and 10 × 20 / 30, and the
        // reduction for those days goes back with them.
        assert.deepEqual(since(account, '2026-04-02'), [
            ['2026-04-11', 'bundle', 'credit', -6.67],
            ['2026-04-11', 'discount', 'reductionTakenBack', 6.67],
            ['2026-04-11', 'plan', 'credit', -32.67],
        ]);
        assert.deepEqual(await account.charge(utc('2026-05-01')), [], 'and nothing after');
    });

    test('credits no more than the period cost, however the rest and the reduction round', async () => {
        const account = await chargedThroughMarch([plan(10.01)]);
        await announced(account, { effectiveFrom: utc('2026-04-01') }, [
            plan(10.01),
            planReduction(10.01),
        ]);
        await renew(account, '2026-04-01', '2026-05-01');
        account.endAtOnce(utc('2026-04-16'));
        await account.charge(utc('2026-04-16'));

        // April cost nothing: 10.01, less the reduction of 10.01. Half a cent
        // either way would credit a cent nobody paid.
        const april = account.entries().filter(([day]) => day >= '2026-04-01');
        const cents = april.reduce((sum, [, , , amount]) => sum + Math.round(amount * 100), 0);
        assert.equal(cents, 0, JSON.stringify(april));
    });

    test("credits no more than a longer rhythm's period cost, whatever the period it replaced gave back", async () => {
        const account = anAccount({
            subscription: {
                startedAt: utc('2027-03-01'),
                currentPeriodStart: utc('2027-03-01'),
                currentPeriodEnd: utc('2027-04-01'),
            },
        });
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2027-03-01') }));
        await account.contract({
            effectiveFrom: utc('2027-03-01'),
            lineItems: [plan(1), planReduction(1)],
        });
        await account.charge(utc('2027-03-01'));
        // Into the yearly rhythm on 16 March, reduced to nothing there too. The
        // year has 366 days, so half of it falls on half a cent.
        await account.supersede(utc('2027-03-16'));
        await account.contract({
            effectiveFrom: utc('2027-03-16'),
            lineItems: [
                plan(1.83, { billingCycle: 'yearly' }),
                planReduction(1.83, {
                    sourceKey: 'feature-withdrawal:fw-1:yearly',
                    billingCycle: 'yearly',
                }),
            ],
        });
        account.subscription.billingCycle = 'YEARLY';
        account.roll(utc('2027-03-16'), utc('2028-03-16'));
        await account.charge(utc('2027-03-16'));
        account.endAtOnce(utc('2027-09-15'));
        await account.charge(utc('2027-09-15'));

        // March gave back its reduction from the 16th, which belongs to March:
        // the year cost nothing, so its end credits nothing either.
        const atTheEnd = account.entries().filter(([day]) => day === '2027-09-15');
        const cents = atTheEnd.reduce((sum, [, , , amount]) => sum + Math.round(amount * 100), 0);
        assert.equal(cents, 0, JSON.stringify(atTheEnd));
    });

    test('credits the rest of a booking that ends at once alone, and its reduction', async () => {
        const account = anAccount();
        await account.contract({
            lineItems: [
                plan(),
                line('bundle', 'ARCHIVE', 10, {
                    sourceVersionId: 'bv-archive',
                    featuresSnapshot: ['EXPORT'],
                }),
            ],
        });
        const booking = account.book({
            startedAt: utc('2026-01-01'),
            currentPeriodStart: utc('2026-01-01'),
            currentPeriodEnd: utc('2026-02-01'),
        });
        await account.charge(utc('2026-01-10'));
        await renew(account, '2026-02-01', '2026-03-01');
        await renew(account, '2026-03-01', '2026-04-01');
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-04-01') }));
        await account.supersede(utc('2026-03-20'));
        await account.contract({
            effectiveFrom: utc('2026-03-20'),
            lineItems: [
                plan(),
                line('bundle', 'ARCHIVE', 10, {
                    sourceVersionId: 'bv-archive',
                    featuresSnapshot: ['EXPORT'],
                }),
                bookingReduction(booking.id, 4),
            ],
        });
        await renew(account, '2026-04-01', '2026-05-01');

        account.endAtOnce(utc('2026-04-11'), booking.id);
        await account.charge(utc('2026-04-11'));

        assert.deepEqual(since(account, '2026-04-01'), [
            ['2026-04-01', 'bundle', 'renewal', 10],
            ['2026-04-01', 'discount', 'renewal', -4],
            ['2026-04-01', 'plan', 'renewal', 49],
            ['2026-04-11', 'bundle', 'credit', -6.67],
            ['2026-04-11', 'discount', 'reductionTakenBack', 2.67],
        ]);
    });

    test('shows first the credit it then writes, and writes nothing to show it', async () => {
        const account = await withAnAddOn();
        const before = account.entries().length;
        const shown = await account.service.creditOfEnding('t1', [null], utc('2026-04-11'));
        assert.equal(account.entries().length, before, 'the preview writes nothing');

        account.endAtOnce(utc('2026-04-11'));
        const written = await account.charge(utc('2026-04-11'));

        assert.deepEqual(shown, { creditNet: 32.67, currency: 'EUR' });
        const cents = written.reduce((sum, entry) => sum + Math.round(entry.amountNet * 100), 0);
        assert.equal(-cents / 100, shown.creditNet);
    });

    // @requirement SC-BUN-064 — An add-on ending with its plan is not refunded, unless a withdrawal ends it at once
    test('credits nothing for an end the account was not told was at once', async () => {
        const account = await withAnAddOn();
        // The same moment, but recorded as an ordinary end.
        account.subscription.canceledAt = utc('2026-04-11');
        account.subscription.canceledEffectiveAt = utc('2026-04-11');
        await account.charge(utc('2026-04-11'));

        assert.deepEqual(since(account, '2026-04-02'), []);
    });

    test('credits nothing where the end recorded is not the one the notice names', async () => {
        const account = await withAnAddOn();
        account.endAtOnce(utc('2026-04-11'));
        account.subscription.canceledEffectiveAt = utc('2026-04-12');
        await account.charge(utc('2026-04-12'));

        assert.deepEqual(
            since(account, '2026-04-02').filter(([, , origin]) => origin === 'credit'),
            [],
        );
    });

    test('writes each entry once however often the account is brought up to date', async () => {
        const account = await withAnAddOn();
        account.endAtOnce(utc('2026-04-11'));
        await account.charge(utc('2026-04-11'));
        const after = account.entries().length;
        assert.deepEqual(await account.charge(utc('2026-04-12')), []);
        assert.equal(account.entries().length, after);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a reduction no contract records yet', () => {
    test('is written into the contract before the period is charged', async () => {
        const calls = [];
        let account;
        account = anAccount({
            reductions: {
                async recordReductions(tenantId, now) {
                    calls.push(tenantId);
                    if (calls.length > 1) return 'nothing';
                    await account.supersede(now);
                    await account.contract({
                        effectiveFrom: now,
                        lineItems: [plan(), planReduction()],
                    });
                    return 'written';
                },
            },
        });
        await account.contract({ lineItems: [plan()] });
        await account.charge(utc('2026-01-10'));
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-02-01') }));
        await renew(account, '2026-02-01', '2026-03-01');

        assert.deepEqual(since(account, '2026-02-01'), [
            ['2026-02-01', 'discount', 'renewal', -10],
            ['2026-02-01', 'plan', 'renewal', 49],
        ]);
        assert.deepEqual(calls, ['t1']);
    });

    test('is asked for only where the subscription was told of a withdrawal', async () => {
        const calls = [];
        const account = anAccount({
            reductions: { recordReductions: async (tenantId) => calls.push(tenantId) },
        });
        await account.contract({ lineItems: [plan()] });
        await account.charge(utc('2026-01-10'));
        assert.deepEqual(calls, []);
    });

    test('leaves the rest charged where writing it fails', async () => {
        const account = anAccount({
            reductions: {
                recordReductions: async () => {
                    throw new Error('database gone');
                },
            },
        });
        await account.contract({ lineItems: [plan()] });
        account.toldOfWithdrawal(withdrawal({ effectiveFrom: utc('2026-02-01') }));
        await account.charge(utc('2026-01-10'));
        assert.deepEqual(account.entries(), [['2026-01-01', 'plan', 'activation', 49]]);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a period whose invoice was cancelled', () => {
    test('the reduction does not grow into the discount the cancellation took back', async () => {
        // Agreed with the contract of 10 March, so April is the period it takes 9.80 off.
        const promo = line('discount', 'promo:SPRING', -9.8);
        const account = await chargedThroughMarch();
        await announced(account, { effectiveFrom: utc('2026-04-01') }, [
            plan(),
            promo,
            planReduction(49),
        ]);
        await renew(account, '2026-04-01', '2026-05-01');
        // No more than April costs after the 9.80.
        assert.deepEqual(
            account.discounts().filter(([day]) => day >= '2026-04-01'),
            [
                ['2026-04-01', 'feature-withdrawal:fw-1', 'renewal', -39.2],
                ['2026-04-01', 'promo:SPRING', 'renewal', -9.8],
            ],
        );

        // The 49, the 9.80 and the 39.20 each move to nothing: April stands at nothing.
        await cancelledOwing(account.ledger, utc('2026-04-01'), 0, {
            contracts: account.contracts,
        });

        assert.deepEqual(await account.charge(utc('2026-04-10')), []);
    });
});

/**
 * April on `STANDARD` at 49, charged on its first day, with the reduction of
 * `by` a month for the withdrawal from `from`. With `toldLater` the withdrawal
 * is announced after April was charged, so the run on its date credits it.
 * With `returns`, `[from, recordedOn]`, it is lifted before April is charged.
 */
async function anApril({ by, from = utc('2026-04-01'), toldLater = false, returns = null }) {
    const account = anAccount({
        subscription: {
            startedAt: utc('2026-04-01'),
            currentPeriodStart: utc('2026-04-01'),
            currentPeriodEnd: utc('2026-05-01'),
        },
    });
    const withdrawn = withdrawal({ effectiveFrom: from });
    if (returns) lift(withdrawn, ...returns);
    const tell = () => account.toldOfWithdrawal(withdrawn);
    if (!toldLater) tell();
    await account.contract({
        effectiveFrom: utc('2026-04-01'),
        lineItems: [plan(), planReduction(by)],
    });
    await account.charge(utc('2026-04-01'));
    return { account, tell, withdrawn };
}

/** Cancels April's invoice, its 49 owed at `owed`, as the operator's cancellation writes it. */
const aprilCancelledTo = (account, owed) =>
    cancelledOwing(account.ledger, utc('2026-04-01'), owed, { contracts: account.contracts });

/** The cancellation's counter-entries, as `[source, amount]`. */
const correctionsIn = (account) =>
    account.ledger.rows
        .filter((row) => row.origin === 'correction')
        .map((row) => [row.source, row.amountNet]);

const aprilAsks = (account) =>
    account.ledger.rows.reduce((sum, row) => sum + Math.round(row.amountNet * 100), 0) / 100;

/** April charged at 49, the reduction of 10 from the 16th credited by the run on that day: −5. */
async function creditedOnItsOwn() {
    const { account, tell } = await anApril({
        by: 10,
        from: utc('2026-04-16'),
        toldLater: true,
    });
    tell();
    await account.charge(utc('2026-04-16'));
    return account;
}

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a reduction on an invoice cancelled in part keeps the amount named for its days', () => {
    test('reduced by 10 and owed at 29: the 10 stays, April asks 19, and no run moves it', async () => {
        const { account } = await anApril({ by: 10 });
        await aprilCancelledTo(account, 29);

        assert.deepEqual(correctionsIn(account), [['plan', -20]]);
        assert.equal(aprilAsks(account), 19);
        assert.deepEqual(await account.charge(utc('2026-04-20')), []);
    });

    test('reduced by 10 and owed at nothing: the reduction falls to nothing with it', async () => {
        const { account } = await anApril({ by: 10 });
        await aprilCancelledTo(account, 0);

        assert.deepEqual(correctionsIn(account), [
            ['plan', -49],
            ['discount', 10],
        ]);
        assert.equal(aprilAsks(account), 0);
        assert.deepEqual(await account.charge(utc('2026-04-20')), []);
    });

    test('reduced by 49 and owed at 29: the reduction falls to the 29 left, never below nothing', async () => {
        const { account } = await anApril({ by: 49 });
        await aprilCancelledTo(account, 29);

        assert.deepEqual(correctionsIn(account), [
            ['plan', -20],
            ['discount', 20],
        ]);
        assert.equal(aprilAsks(account), 0);
        assert.deepEqual(await account.charge(utc('2026-04-20')), []);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a period cancelled in part before its reduction is credited', () => {
    // From 16 April, 15 of April's 30 days are without the feature.
    const cases = [
        {
            name: 'owed at 29, reduced by 10: the 5 named for the days, 24 in all',
            by: 10,
            owed: 29,
            credited: [-5],
            total: 24,
        },
        {
            name: 'owed at 29, reduced by 49: no more than the 14.50 the days cost at 29',
            by: 49,
            owed: 29,
            credited: [-14.5],
            total: 14.5,
        },
        {
            name: 'owed at nothing: nothing is credited',
            by: 10,
            owed: 0,
            credited: [],
            total: 0,
        },
    ];
    for (const { name, by, owed, credited, total } of cases) {
        test(name, async () => {
            const { account, tell } = await anApril({
                by,
                from: utc('2026-04-16'),
                toldLater: true,
            });
            await aprilCancelledTo(account, owed);
            tell();

            const written = await account.charge(utc('2026-04-16'));

            assert.deepEqual(
                written.map((entry) => entry.amountNet),
                credited,
            );
            assert.equal(aprilAsks(account), total);
        });
    }
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a reduction credited on an invoice of its own, after the period’s invoice is cancelled', () => {
    test('owed at nothing: the next run takes the 5 back, and April asks nothing', async () => {
        const account = await creditedOnItsOwn();
        await aprilCancelledTo(account, 0);
        assert.equal(aprilAsks(account), -5, 'the cancellation reaches only its own invoice');

        const written = await account.charge(utc('2026-04-20'));

        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.amountNet]),
            [['reductionTakenBack', 5]],
        );
        assert.equal(aprilAsks(account), 0);
        assert.deepEqual(await account.charge(utc('2026-05-10')), [], 'once');
    });

    test('owed at 29: the 5 stays, 24 in all', async () => {
        const account = await creditedOnItsOwn();
        await aprilCancelledTo(account, 29);

        assert.deepEqual(await account.charge(utc('2026-04-20')), []);
        assert.equal(aprilAsks(account), 24);
    });

    test('owed at 8: the days cost 4 of it, and the next run takes back 1', async () => {
        const account = await creditedOnItsOwn();
        await aprilCancelledTo(account, 8);

        const written = await account.charge(utc('2026-04-20'));

        assert.deepEqual(
            written.map((entry) => entry.amountNet),
            [1],
        );
        assert.equal(aprilAsks(account), 4);
    });

    test('ended at once on the 20th, then owed at nothing: what is left of the reduction goes back too', async () => {
        const account = await creditedOnItsOwn();
        account.endAtOnce(utc('2026-04-20'));
        await account.charge(utc('2026-04-20'));
        await aprilCancelledTo(account, 0);

        const written = await account.charge(utc('2026-04-25'));

        // The end gave back 11 of the 15 days (3.67); the 4 days left (1.33)
        // reduced a month that is owed nothing.
        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.amountNet]),
            [['reductionTakenBack', 1.33]],
        );
    });
});

// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a reduction credited on an invoice of its own, the period’s invoice cancelled more than once', () => {
    test('owed at 8, then its replacement owed at nothing: 1 goes back, then the 4 left, each an entry of its own', async () => {
        const account = await creditedOnItsOwn();
        await aprilCancelledTo(account, 8);
        await account.charge(utc('2026-04-20'));
        await aprilCancelledTo(account, 0);

        const written = await account.charge(utc('2026-04-22'));

        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.amountNet]),
            [['reductionTakenBack', 4]],
        );
        assert.equal(aprilAsks(account), 0);
        // Both from the reduction's first day; the second under the next number.
        assert.deepEqual(account.discounts(), [
            ['2026-04-16', 'feature-withdrawal:fw-1', 'credit', -5],
            ['2026-04-16', 'feature-withdrawal:fw-1', 'reductionTakenBack', 1],
            ['2026-04-16', 'feature-withdrawal:fw-1#1', 'reductionTakenBack', 4],
        ]);
        assert.deepEqual(await account.charge(utc('2026-05-10')), [], 'once');
    });

    test('owed at 29, at 8, at 3 and at nothing in turn: each run takes back what the cancellation before it left uncovered', async () => {
        const account = await creditedOnItsOwn();
        const takenBack = [];
        for (const [owed, day] of [
            [29, '2026-04-17'],
            [8, '2026-04-18'],
            [3, '2026-04-19'],
            [0, '2026-04-20'],
        ]) {
            await aprilCancelledTo(account, owed);
            const written = await account.charge(utc(day));
            takenBack.push(written.map((entry) => entry.amountNet));
        }

        // The 15 days cost 14.50, then 4, 1.50 and nothing: the 5 stays, then
        // falls to each.
        assert.deepEqual(takenBack, [[], [1], [2.5], [1.5]]);
        assert.equal(aprilAsks(account), 0);
    });

    // @requirement SC-PRIC-053 — A charge is written once for its contract line and period, however often it is derived
    test('two runs at once after the second cancellation write its move once', async () => {
        const account = await creditedOnItsOwn();
        await aprilCancelledTo(account, 8);
        await account.charge(utc('2026-04-20'));
        await aprilCancelledTo(account, 0);

        const runs = await Promise.all([
            account.charge(utc('2026-04-22')),
            account.charge(utc('2026-04-22')),
        ]);

        assert.deepEqual(
            runs.flat().map((entry) => entry.amountNet),
            [4],
        );
        assert.equal(aprilAsks(account), 0);
    });
});

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a reduction on an invoice cancelled in part, the feature back on the 16th', () => {
    test('reduced by 10, owed at 29: half of the 10 is taken back, 24 in all', async () => {
        const { account, withdrawn } = await anApril({ by: 10 });
        await aprilCancelledTo(account, 29);
        withdrawn.liftedFrom = utc('2026-04-16');

        const written = await account.charge(utc('2026-04-16'));

        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.amountNet]),
            [['reductionTakenBack', 5]],
        );
        assert.equal(aprilAsks(account), 24);
    });

    test('reduced by 49, owed at 29: the 15 days without it keep 14.50, at what they cost', async () => {
        const { account, withdrawn } = await anApril({ by: 49 });
        await aprilCancelledTo(account, 29);
        withdrawn.liftedFrom = utc('2026-04-16');

        const written = await account.charge(utc('2026-04-16'));

        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.amountNet]),
            [['reductionTakenBack', 14.5]],
        );
        assert.equal(aprilAsks(account), 14.5);
    });
});

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a reduction whose feature returns on 25 April, April’s invoice cancelled before that day', () => {
    // From 10 April the feature is missing: 15 of April's 30 days until the
    // return, 21 to the month's end. Reduced by the whole 49 a month.
    const RETURN = '2026-04-25';

    /** The moves the run on `day` writes, as `[from, origin, amount]`. */
    const movesOn = async (account, day) =>
        (await account.charge(utc(day))).map((entry) => [
            entry.periodStart.toISOString().slice(0, 10),
            entry.origin,
            entry.amountNet,
        ]);

    /**
     * Credited from the 10th for the 15 days by the run at `creditedAt`, the
     * return recorded on `recordedOn` before it.
     */
    async function creditedKnowingTheReturn({
        recordedOn = '2026-04-05',
        creditedAt = utc('2026-04-10'),
    } = {}) {
        const { account, tell } = await anApril({
            by: 49,
            from: utc('2026-04-10'),
            toldLater: true,
            returns: [RETURN, recordedOn],
        });
        tell();
        await account.charge(creditedAt);
        return account;
    }

    /** Credited from the 10th for the 21 days by the run at `creditedAt`, the return recorded on the 11th. */
    async function creditedBeforeTheReturn(creditedAt = utc('2026-04-10')) {
        const { account, tell, withdrawn } = await anApril({
            by: 49,
            from: utc('2026-04-10'),
            toldLater: true,
        });
        tell();
        await account.charge(creditedAt);
        lift(withdrawn, RETURN, '2026-04-11');
        return account;
    }

    test('credited knowing the return, owed at nothing: the 24.50 go back at once, and nothing on the 25th', async () => {
        const account = await creditedKnowingTheReturn();
        assert.equal(aprilAsks(account), 24.5);
        await aprilCancelledTo(account, 0);

        assert.deepEqual(await movesOn(account, '2026-04-13'), [
            ['2026-04-10', 'reductionTakenBack', 24.5],
        ]);
        assert.deepEqual(await movesOn(account, RETURN), []);
        assert.equal(aprilAsks(account), 0);
    });

    test('credited knowing the return, owed at 29: the 10 its 15 days no longer cost go back at once', async () => {
        const account = await creditedKnowingTheReturn();
        await aprilCancelledTo(account, 29);

        // 29 × 15/30 = 14.50 is what the 15 days cost now.
        assert.deepEqual(await movesOn(account, '2026-04-13'), [
            ['2026-04-10', 'reductionTakenBack', 10],
        ]);
        assert.deepEqual(await movesOn(account, RETURN), []);
        assert.equal(aprilAsks(account), 14.5);
    });

    test('charged with April knowing the return on the 21st, owed at 29: what its 20 days no longer cost goes back at once', async () => {
        const { account } = await anApril({
            by: 49,
            returns: ['2026-04-21', '2026-03-20'],
        });
        // 49 × 20/30 with the month, and the cancellation keeps what 29 covers.
        await aprilCancelledTo(account, 29);
        assert.equal(aprilAsks(account), 0);

        // 29 × 20/30 = 19.33 is what the 20 days cost now.
        assert.deepEqual(await movesOn(account, '2026-04-03'), [
            ['2026-04-01', 'reductionTakenBack', 9.67],
        ]);
        assert.deepEqual(await movesOn(account, '2026-04-21'), []);
        assert.equal(aprilAsks(account), 9.67);
    });

    test('credited before the return was recorded, owed at 29: what even its 21 days no longer cost goes back at once, the rest on the 25th', async () => {
        const account = await creditedBeforeTheReturn();
        assert.equal(aprilAsks(account), 14.7);
        await aprilCancelledTo(account, 29);

        // 34.30 for the 21 days; at 29 they cost 20.30, and the 15 until the
        // return 14.50.
        assert.deepEqual(await movesOn(account, '2026-04-13'), [
            ['2026-04-10', 'reductionTakenBack', 14],
        ]);
        assert.deepEqual(await movesOn(account, RETURN), [[RETURN, 'reductionTakenBack', 5.8]]);
        assert.equal(aprilAsks(account), 14.5);
    });

    test('credited before the return was recorded, owed at nothing: all of it goes back at once', async () => {
        const account = await creditedBeforeTheReturn();
        await aprilCancelledTo(account, 0);

        assert.deepEqual(await movesOn(account, '2026-04-13'), [
            ['2026-04-10', 'reductionTakenBack', 34.3],
        ]);
        assert.deepEqual(await movesOn(account, RETURN), []);
        assert.equal(aprilAsks(account), 0);
    });

    test('credited before the return was recorded, owed at 29, and brought up to date only after the return: both in one run', async () => {
        const account = await creditedBeforeTheReturn();
        await aprilCancelledTo(account, 29);

        assert.deepEqual(await movesOn(account, '2026-04-26'), [
            ['2026-04-10', 'reductionTakenBack', 14],
            [RETURN, 'reductionTakenBack', 5.8],
        ]);
        assert.equal(aprilAsks(account), 14.5);
    });

    test('cancelled only after the return, to 29 and then to nothing: the days went back on the 25th, each cancellation takes back what it leaves uncovered', async () => {
        const account = await creditedBeforeTheReturn();
        assert.deepEqual(await movesOn(account, RETURN), [[RETURN, 'reductionTakenBack', 9.8]]);
        await aprilCancelledTo(account, 29);
        assert.deepEqual(await movesOn(account, '2026-04-27'), [
            ['2026-04-10', 'reductionTakenBack', 10],
        ]);
        await aprilCancelledTo(account, 0);
        assert.deepEqual(await movesOn(account, '2026-04-28'), [
            ['2026-04-10', 'reductionTakenBack', 14.5],
        ]);
        assert.equal(aprilAsks(account), 0);
    });

    // Every credit here is booked from the 10th; what tells them apart is
    // whether the run that wrote it already knew of the return.
    for (const [when, credited, atOnce, onTheReturn] of [
        [
            'a moment before the return was recorded',
            () => creditedBeforeTheReturn(at('2026-04-10T23:59:59.999Z')),
            14,
            [[RETURN, 'reductionTakenBack', 5.8]],
        ],
        [
            'in the run at the moment the return was recorded',
            () =>
                creditedKnowingTheReturn({
                    recordedOn: '2026-04-11',
                    creditedAt: utc('2026-04-11'),
                }),
            10,
            [],
        ],
        [
            'only the day after the return was recorded',
            () =>
                creditedKnowingTheReturn({
                    recordedOn: '2026-04-11',
                    creditedAt: utc('2026-04-12'),
                }),
            10,
            [],
        ],
    ]) {
        test(`credited ${when}, owed at 29: what goes back at once is ${atOnce}, and the 25th takes back what only a credit made before that record held`, async () => {
            const account = await credited();
            await aprilCancelledTo(account, 29);

            assert.deepEqual(await movesOn(account, '2026-04-14'), [
                ['2026-04-10', 'reductionTakenBack', atOnce],
            ]);
            assert.deepEqual(await movesOn(account, RETURN), onTheReturn);
            assert.equal(aprilAsks(account), 14.5);
        });
    }
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
// @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
describe('ending at once on the 16th, April’s invoice cancelled in part', () => {
    // 15 of April's 30 days are left at the end. Answers what the end wrote and what April asks.
    async function endedOnTheSixteenth(account) {
        account.endAtOnce(utc('2026-04-16'));
        const written = await account.charge(utc('2026-04-16'));
        return {
            written: written.map((entry) => [entry.source, entry.origin, entry.amountNet]),
            asks: aprilAsks(account),
        };
    }

    test('reduced by 10, owed at 29: 5 of the reduction given back, 14.50 credited, 9.50 asked', async () => {
        const { account } = await anApril({ by: 10 });
        await aprilCancelledTo(account, 29);

        assert.deepEqual(await endedOnTheSixteenth(account), {
            written: [
                ['discount', 'reductionTakenBack', 5],
                ['plan', 'credit', -14.5],
            ],
            asks: 9.5,
        });
    });

    test('reduced in full, owed at 29: the 14.50 the reduction held for the rest goes back, and nothing is asked', async () => {
        const { account } = await anApril({ by: 49 });
        await aprilCancelledTo(account, 29);

        assert.deepEqual(await endedOnTheSixteenth(account), {
            written: [
                ['discount', 'reductionTakenBack', 14.5],
                ['plan', 'credit', -14.5],
            ],
            asks: 0,
        });
    });

    test('reduced in full, owed at nothing: nothing is given back or credited', async () => {
        const { account } = await anApril({ by: 49 });
        await aprilCancelledTo(account, 0);

        assert.deepEqual(await endedOnTheSixteenth(account), { written: [], asks: 0 });
    });

    test('owed at 29 first, then reduced from the 10th and credited by no run: the six days at 29, 8.70 asked', async () => {
        const { account, tell } = await anApril({
            by: 49,
            from: utc('2026-04-10'),
            toldLater: true,
        });
        await aprilCancelledTo(account, 29);
        tell();

        // 29 × 6/30 for the days without the feature, 29 × 15/30 for the rest.
        assert.deepEqual(await endedOnTheSixteenth(account), {
            written: [
                ['discount', 'credit', -5.8],
                ['plan', 'credit', -14.5],
            ],
            asks: 8.7,
        });
    });

    test('owed at nothing first, then reduced from the 10th: nothing is credited', async () => {
        const { account, tell } = await anApril({
            by: 49,
            from: utc('2026-04-10'),
            toldLater: true,
        });
        await aprilCancelledTo(account, 0);
        tell();

        assert.deepEqual(await endedOnTheSixteenth(account), { written: [], asks: 0 });
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('a reduction held to what its period costs grows each time the period comes to cost more', () => {
    /** Moves April onto `key` at `priceNet` from `day`, as an immediate upgrade writes it. */
    async function upgraded(account, day, key, priceNet) {
        await account.supersede(utc(day));
        await account.contract({
            effectiveFrom: utc(day),
            lineItems: [line('plan', key, priceNet, { featuresSnapshot: ['EXPORT'] })],
        });
        return account.charge(utc(day));
    }

    test('60 a month named on April at 49, upgraded on the 11th to 59 and on the 21st to 69: it grows to each, and April asks what its last ten days cost beyond the 60', async () => {
        const { account } = await anApril({ by: 60 });
        await upgraded(account, '2026-04-11', 'PLUS', 59);
        await upgraded(account, '2026-04-21', 'MAX', 69);

        // A day costs 1.63, from the 11th 1.97 and from the 21st 2.30; the 60 is
        // 2.00 a day. It takes 16.33, 19.67 and 20 for ten days each.
        assert.deepEqual(account.discounts(), [
            ['2026-04-01', 'feature-withdrawal:fw-1', 'activation', -49],
            ['2026-04-01', 'feature-withdrawal:fw-1', 'credit', -6.67],
            ['2026-04-01', 'feature-withdrawal:fw-1#1', 'credit', -0.33],
        ]);
        assert.equal(aprilAsks(account), 3);
        assert.deepEqual(await account.charge(utc('2026-04-22')), [], 'once');
    });

    test('credited 24.50 from the 16th, cut to 4 by a cancellation to 8, then upgraded to 99 on the 20th: it grows back with what April costs', async () => {
        const { account, tell } = await anApril({
            by: 49,
            from: utc('2026-04-16'),
            toldLater: true,
        });
        tell();
        await account.charge(utc('2026-04-16'));
        await aprilCancelledTo(account, 8);
        await account.charge(utc('2026-04-17'));
        assert.equal(aprilAsks(account), 4);

        const written = await upgraded(account, '2026-04-20', 'PRO', 99);

        // April costs 8 and from the 20th 50 × 11/30 = 18.33 more. The four days
        // from the 16th cost 1.07, and the eleven after them more than the 1.63 a
        // day named, 17.97: 19.03, so the reduction grows from 4 by 15.03.
        assert.deepEqual(
            written.map((entry) => [entry.origin, entry.source, entry.amountNet]),
            [
                ['planChange', 'plan', 18.33],
                ['credit', 'discount', -15.03],
            ],
        );
        assert.equal(aprilAsks(account), 7.3);
    });
});

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a reduction lifted from its own first day, April’s invoice cancelled before', () => {
    test('charged with April for 21 days, owed at 29, lifted from the 10th: what 29 no longer covers and the days it kept both go back on the 10th, each an entry of its own', async () => {
        const { account, withdrawn } = await anApril({ by: 49, from: utc('2026-04-10') });
        // 49 × 21/30 = 34.30 with the month; the cancellation keeps the 29 it covers.
        await aprilCancelledTo(account, 29);
        lift(withdrawn, '2026-04-10', '2026-04-05');

        const written = await account.charge(utc('2026-04-10'));

        // At 29 the 21 days cost 20.30: 8.70 is no longer covered, and the
        // feature is missed on none of them.
        assert.deepEqual(
            written.map((entry) => [entry.sourceRef, entry.origin, entry.amountNet]),
            [
                ['feature-withdrawal:fw-1', 'reductionTakenBack', 8.7],
                ['feature-withdrawal:fw-1#1', 'reductionTakenBack', 20.3],
            ],
        );
        assert.equal(aprilAsks(account), 29);
        assert.deepEqual(await account.charge(utc('2026-04-11')), [], 'once');
    });
});
