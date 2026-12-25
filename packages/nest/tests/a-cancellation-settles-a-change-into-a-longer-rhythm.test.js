// A change into a longer rhythm that hangs while its subscriber cancels. Where
// it can be made as they cancel, it is made first, and they leave at the end of
// the period it opened, as after a run that came on time. Where it cannot, the
// cancellation lands as the subscription stands, on the day its page named, and
// the change is settled with it: nobody pays a year for a month. The months up
// to the end cost, and grant, the plan the subscriber stayed on.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { utc } from './helpers/charge-journal.js';
import {
    ORDERS,
    byTheYear,
    cancels,
    chargedFor,
    costsInEveryOrder,
    failingFor,
    onBusiness,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const UNTIL = '2027-02-20';
const AFTER_THE_END = { ...failingFor(20), ...failingFor(40) };
/** Cancels on 10 December, and the change due first cannot be made. */
const cancelsBesideAFailure = [
    '2026-12-10T09:00',
    async (tenant) => {
        tenant.failAt('change', new Error('the store is down'));
        const { canceledEffectiveAt } = await tenant.cancels();
        return canceledEffectiveAt.toISOString().slice(0, 10);
    },
];

/** What `throughTheNights` leaves of a tenant whose change `settled` was never made. */
function neverMade(tenant, [plan, billingCycle]) {
    const { subscription, contracts } = tenant.account;
    assert.deepEqual([subscription.plan, subscription.billingCycle], [plan, billingCycle]);
    assert.equal(contracts.byId.size, 1);
}

describe('a cancellation beside a change into the year', () => {
    for (const [what, given, charged, stays] of [
        [
            'of the same plan',
            () => ({ tenant: onStandard({ addOns: [WAREHOUSE] }) }),
            { plan: 2 * 49, 'bv-warehouse': 2 * 5 },
            ['STANDARD', 'MONTHLY'],
        ],
        [
            'of a smaller plan',
            () => ({ tenant: onBusiness({ addOns: [WAREHOUSE] }) }),
            { plan: 2 * 99, 'bv-warehouse': 2 * 3 },
            ['BUSINESS', 'MONTHLY'],
        ],
    ]) {
        test(`${what} that could not be made: the last month is charged as it ran, and no year`, async (t) => {
            for (const order of Object.values(AFTER_THE_END)) {
                t.mock.timers.reset();
                const tenant = await throughTheNights(t, {
                    ...given(),
                    steps: [schedules('STANDARD', 'YEARLY'), cancelsBesideAFailure],
                    until: UNTIL,
                    order,
                });
                assert.equal(tenant.answers.at(-1), '2027-01-01');
                assert.deepEqual(chargedFor(tenant.account), charged);
                neverMade(tenant, stays);
            }
        });
    }

    costsInEveryOrder(
        'that can be made, on time or as the subscriber cancels: they leave at the end of that year',
        () => ({
            tenant: onStandard(),
            steps: [schedules('STANDARD', 'YEARLY'), cancels('2026-12-10T09:00')],
            until: UNTIL,
        }),
        { plan: 49 + 490 },
        {
            orders: {
                'the renewal before the run': ORDERS['the renewal before the run'],
                ...AFTER_THE_END,
            },
            also: (tenant) => assert.equal(tenant.answers.at(-1), '2027-12-01'),
        },
    );

    test('of a smaller plan, settled: the subscriber keeps what they pay for up to the end', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'YEARLY'), cancelsBesideAFailure],
            until: '2026-12-20',
            order: { first: 'renewal', fails: 40 },
        });
        // What the subscription grants on its own, as where no contract is frozen.
        tenant.account.contracts.byId.clear();
        const { features } = await tenant.platform.entitlements.computeLimits('t1', new Date());
        assert.ok(features.has('AUDIT'), 'BUSINESS is paid for, and holds AUDIT');
    });
});

describe('where the line between settled and made runs', () => {
    /** STANDARD by the month, its change to the year due on 1 December, cancelled to `end`. */
    const cancelledTo = (t, end, { tenant = onStandard(), to = 'YEARLY' } = {}) =>
        throughTheNights(t, {
            tenant,
            steps: [
                schedules('STANDARD', to),
                [
                    '2026-12-10T09:00',
                    ({ account: { subscription } }) => {
                        Object.assign(subscription, {
                            canceledAt: new Date(),
                            canceledEffectiveAt: end,
                        });
                    },
                ],
            ],
            until: '2027-01-03',
            order: { first: 'renewal', fails: 12 },
        });
    const aYearOn = utc('2027-12-01');

    test('a cancellation a millisecond before the first year ends settles the change', async (t) => {
        const { account } = await cancelledTo(t, new Date(aYearOn.getTime() - 1));
        assert.equal(account.subscription.billingCycle, 'MONTHLY');
        assert.deepEqual(chargedFor(account), { plan: 3 * 49 });
    });

    test('one as that year ends does not: it is the end the year was bought for', async (t) => {
        const { account } = await cancelledTo(t, aYearOn);
        assert.equal(account.subscription.billingCycle, 'YEARLY');
        assert.deepEqual(chargedFor(account), { plan: 49 + 490 });
    });

    for (const [what, given, charged] of [
        ['the same rhythm', { tenant: onBusiness(), to: 'MONTHLY' }, { plan: 99 + 49 }],
        ['a shorter one', { tenant: byTheYear('2025-12-01'), to: 'MONTHLY' }, { plan: 490 + 49 }],
    ]) {
        test(`a change into ${what} is made, though the end comes within its first period`, async (t) => {
            const { account } = await cancelledTo(t, utc('2026-12-25'), given);
            assert.equal(account.subscription.pendingPlan, null);
            assert.deepEqual(chargedFor(account), charged);
        });
    }
});
