import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    ORDERS,
    byTheYear,
    chargedFor,
    onBusiness,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const DATE = utc('2026-12-01');
const byMilliseconds = (moment, milliseconds) => new Date(moment.getTime() + milliseconds);

/**
 * BUSINESS at 99 a month with the change to STANDARD at 49 scheduled for
 * 1 December, on the last night of November; `sets` is written to the
 * subscription, and its window rolled to December, as a renewal does.
 */
async function rolledIntoDecember(t, sets = {}) {
    const tenant = await throughTheNights(t, {
        tenant: onBusiness(),
        steps: [schedules('STANDARD', 'MONTHLY')],
        until: '2026-11-30',
        order: ORDERS['the renewal before the run'],
    });
    Object.assign(tenant.account.subscription, sets);
    tenant.account.roll(DATE, utc('2027-01-01'));
    return tenant;
}

/** The lines the account's service writes to its log from now on; a warning fails the test. */
function logOf({ service }) {
    const said = [];
    service.logger = {
        log: (entry) => said.push(entry),
        warn: (entry) => assert.fail(`warned: ${entry}`),
        error: (entry) => assert.fail(`an error: ${entry}`),
    };
    return said;
}

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('what the account charges while a scheduled change is due', () => {
    for (const [when, now] of [
        ['a millisecond before the date', byMilliseconds(DATE, -1)],
        ['at the date itself', DATE],
        ['a millisecond after it', byMilliseconds(DATE, 1)],
        ['weeks after it', utc('2026-12-20')],
    ]) {
        test(`${when}, no period of the old plan from the date`, async (t) => {
            const { account } = await rolledIntoDecember(t);
            await account.charge(now);
            assert.deepEqual(chargedFor(account), { plan: 99 });
        });
    }

    for (const [what, sets] of [
        ['nothing is scheduled', { pendingPlan: null, pendingEffectiveAt: null }],
        [
            'the change is scheduled for a millisecond later',
            { pendingEffectiveAt: byMilliseconds(DATE, 1) },
        ],
    ]) {
        test(`${what}: the account does not wait`, async (t) => {
            const { account } = await rolledIntoDecember(t, sets);
            await account.charge(DATE);
            assert.deepEqual(chargedFor(account), { plan: 2 * 99 });
        });
    }

    test('a cancellation that takes effect a millisecond after the date leaves the change to be made: the account waits', async (t) => {
        const { account } = await rolledIntoDecember(t, {
            canceledAt: utc('2026-11-20'),
            canceledEffectiveAt: byMilliseconds(DATE, 1),
        });
        await account.charge(utc('2026-12-02'));
        assert.deepEqual(chargedFor(account), { plan: 99 });
    });

    // @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
    test('asked for what came before a change made now, it charges the periods running then', async (t) => {
        const { account } = await rolledIntoDecember(t);
        await account.service.recordChargesBefore('t1', utc('2026-12-10'));
        assert.deepEqual(chargedFor(account), { plan: 2 * 99 });
    });

    test('it says that it waits, for whom and since when, once in each run that finds it waiting', async (t) => {
        const { account } = await rolledIntoDecember(t);
        const said = logOf(account);
        await account.charge(DATE);
        assert.equal(said.length, 1);
        assert.match(said[0], /tenant t1 waits for the change of its plan of 2026-12-01T00:00:00/);
    });

    for (const [what, sets] of [
        ['nothing is due yet', { pendingEffectiveAt: byMilliseconds(DATE, 1) }],
        ['nothing is scheduled', { pendingPlan: null, pendingEffectiveAt: null }],
        [
            'the cancellation settles the change',
            { canceledAt: utc('2026-11-20'), canceledEffectiveAt: DATE },
        ],
    ]) {
        test(`where ${what}, it says nothing of waiting`, async (t) => {
            const { account } = await rolledIntoDecember(t, sets);
            const said = logOf(account);
            await account.charge(DATE);
            assert.deepEqual(said, []);
        });
    }

    test('an add-on booked meanwhile is charged with the change, for the days from its booking', async (t) => {
        const { account, booksPastWhatIsDue, at, run } = await rolledIntoDecember(t);
        at(utc('2026-12-02'));
        await booksPastWhatIsDue(ADD_ONS.storage);
        assert.deepEqual(chargedFor(account), { plan: 99 });

        assert.deepEqual(await run(utc('2026-12-03')), { applied: 1 });

        // 30 of 31 days.
        assert.deepEqual(chargedFor(account), { plan: 99 + 49, 'bv-storage': 4.84 });
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('the moment a run finds a change due', () => {
    for (const [when, now, applied] of [
        ['a millisecond before the date', byMilliseconds(DATE, -1), 0],
        ['at the date itself', DATE, 1],
        ['a millisecond after it', byMilliseconds(DATE, 1), 1],
    ]) {
        test(`${when}: ${applied} made, with the window and the contract from the date`, async (t) => {
            const { account, contractAt, run } = await rolledIntoDecember(t);

            assert.deepEqual(await run(now), { applied });

            await account.charge(byMilliseconds(DATE, 1));
            const { subscription } = account;
            assert.deepEqual(chargedFor(account), { plan: applied ? 99 + 49 : 99 });
            if (!applied) return;
            assert.deepEqual(
                [subscription.currentPeriodStart, subscription.currentPeriodEnd],
                [DATE, utc('2027-01-01')],
            );
            const contract = await contractAt(utc('2026-12-02'));
            assert.deepEqual(contract.effectiveFrom, DATE);
            // Priced from where it begins, it says so nowhere else.
            const plan = contract.lineItems.find((item) => item.kind === 'plan');
            assert.equal(plan.metadata?.pricedFrom, undefined);
        });
    }
});

/** 490 a year since January 2026, and the change to 49 a month scheduled for 1 January 2027. */
const throughNewYear = (t, { steps = [], until = '2027-01-01', nights = 0 } = {}) =>
    throughTheNights(t, {
        tenant: byTheYear('2026-01-01', {
            subscription: { minimumTermUntil: utc('2027-01-01') },
        }),
        steps: [schedules('STANDARD', 'MONTHLY'), ...steps],
        until,
        order: { first: 'renewal', fails: nights },
    });

describe('how long a change commits the subscription', () => {
    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('a scheduled change commits it to the end of the window it opens, however late it is made', async (t) => {
        for (const nights of [0, 9]) {
            t.mock.timers.reset();
            const { account } = await throughNewYear(t, { until: '2027-01-15', nights });
            assert.deepEqual(account.subscription.minimumTermUntil, utc('2027-02-01'));
        }
    });

    // @requirement SC-CHG-002 — An immediate change may improve the service; it may not shorten the commitment
    for (const [what, minimumTermUntil, committedTo] of [
        ['a commitment that ends before it', DATE, '2027-11-16'],
        ['one that ends with it', utc('2027-11-16'), '2027-11-16'],
        ['one that ends a day after it, which stays', utc('2027-11-17'), '2027-11-17'],
        ['none', null, '2027-11-16'],
    ]) {
        test(`a change made at once commits it to the end of the window it opens, beside ${what}`, async (t) => {
            const { account } = await throughTheNights(t, {
                tenant: onBusiness({
                    planVersionId: 'pv-standard',
                    subscription: { minimumTermUntil },
                }),
                steps: [['2026-11-16T00:00', (tenant) => tenant.change('BUSINESS', 'YEARLY')]],
                until: '2026-11-20',
                order: ORDERS['the renewal before the run'],
            });
            assert.deepEqual(account.subscription.minimumTermUntil, utc(committedTo));
        });
    }

    test('a change made at once within its window leaves the commitment as it was', async (t) => {
        const { account } = await throughTheNights(t, {
            tenant: onBusiness({
                planVersionId: 'pv-standard',
                subscription: { minimumTermUntil: DATE },
            }),
            steps: [['2026-11-16T00:00', (tenant) => tenant.change('BUSINESS')]],
            until: '2026-11-20',
            order: ORDERS['the renewal before the run'],
        });
        assert.equal(account.subscription.plan, 'BUSINESS', 'premise: the change was made');
        assert.deepEqual(account.subscription.minimumTermUntil, DATE);
    });

    test('a subscription already cancelled to a later day stays committed to that day', async (t) => {
        const landsInMarch = {
            canceledAt: utc('2026-12-20'),
            canceledEffectiveAt: utc('2027-03-01'),
            minimumTermUntil: utc('2027-03-01'),
        };
        const { account } = await throughNewYear(t, {
            steps: [
                [
                    '2026-12-20T00:00',
                    (tenant) => {
                        Object.assign(tenant.account.subscription, landsInMarch);
                    },
                ],
            ],
        });
        assert.equal(account.subscription.billingCycle, 'MONTHLY', 'premise: the change was made');
        assert.deepEqual(account.subscription.minimumTermUntil, utc('2027-03-01'));
    });
});

// @requirement SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing
describe('a cancellation that takes effect while a scheduled change is still due', () => {
    const NEW_YEAR = utc('2027-01-01');
    /** Cancels the subscription to `effectiveAt`, declared on 20 December. */
    const cancelledTo = (effectiveAt) => [
        '2026-12-20T09:00',
        ({ account: { subscription } }) => {
            Object.assign(subscription, {
                canceledAt: new Date(),
                canceledEffectiveAt: effectiveAt,
            });
        },
    ];

    for (const [when, effectiveAt] of [
        ['a millisecond before the date', byMilliseconds(NEW_YEAR, -1)],
        ['on the date', NEW_YEAR],
    ]) {
        test(`${when}, it settles the change: nothing is charged or concluded from there`, async (t) => {
            const { account } = await throughNewYear(t, {
                steps: [cancelledTo(effectiveAt)],
                until: '2027-04-05',
            });
            assert.deepEqual(chargedFor(account), { plan: 490 });
            assert.equal(account.subscription.billingCycle, 'YEARLY');
            assert.equal(account.contracts.byId.size, 1);
        });
    }

    for (const [name, nights] of [
        ['on time', 0],
        ['before the end', 9],
        ['on the night after the end', 31],
        ['days after the end', 35],
    ]) {
        test(`a month after the date, the change is made ${name}: the month costs the month's price, and the subscription stays ended`, async (t) => {
            const end = utc('2027-02-01');
            const { account, audited, run, contractAt } = await throughNewYear(t, {
                steps: [cancelledTo(end)],
                until: '2027-04-05',
                nights,
            });
            const { subscription } = account;

            // Not the year at 490 that a renewal before the run opened.
            assert.deepEqual(chargedFor(account), { plan: 490 + 49 });
            assert.equal(subscription.billingCycle, 'MONTHLY');
            assert.equal(subscription.pendingPlan, null);
            assert.deepEqual(subscription.canceledEffectiveAt, end);
            assert.equal(await contractAt(end), null);
            const concluded = [...account.contracts.byId.values()].at(-1);
            assert.deepEqual(concluded.effectiveUntil, end);
            assert.ok(concluded.effectiveFrom < end, 'the contract begins after the end');

            const made = audited.length;
            assert.deepEqual(await run(utc('2027-04-06')), { applied: 0 });
            assert.equal(audited.length, made, 'a later run found the change due again');
        });
    }

    test('an add-on booked in that month is charged with it, and nothing after the end', async (t) => {
        const { account } = await throughNewYear(t, {
            steps: [
                cancelledTo(utc('2027-02-01')),
                ['2027-01-05T09:00', (tenant) => tenant.booksPastWhatIsDue(ADD_ONS.storage)],
            ],
            until: '2027-04-05',
            nights: 35,
        });
        // 27 of 31 days.
        assert.deepEqual(chargedFor(account), { plan: 490 + 49, 'bv-storage': 4.35 });
    });
});
