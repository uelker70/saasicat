// A change into a longer rhythm that hangs while its subscription ends. Where
// the subscriber cancels, they leave at the end of the year it opens, as after a
// run that came on time, whether the change can be made as they cancel or not.
// Where the subscription ends otherwise before that year would, by a write of
// the application's own, the change is settled with it: nobody pays a year for a
// month. The months up to the end cost, and grant, the plan the subscriber
// stayed on.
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
    looksAndCancels,
    onBusiness,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const UNTIL = '2027-02-20';
const AFTER_THE_END = { ...failingFor(20), ...failingFor(40) };
/** The application itself writes, on 10 December, that the subscription ends at `end`. */
const endsBy = (end) => [
    '2026-12-10T09:00',
    ({ account: { subscription } }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: end });
    },
];

/** What `throughTheNights` leaves of a tenant whose change `settled` was never made. */
function neverMade(tenant, [plan, billingCycle]) {
    const { subscription, contracts } = tenant.account;
    assert.deepEqual([subscription.plan, subscription.billingCycle], [plan, billingCycle]);
    assert.equal(contracts.byId.size, 1);
}

// @requirement SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing
describe('an end beside a change into the year', () => {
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
        test(`${what}, with the month: that month is charged as it ran, and no year`, async (t) => {
            for (const order of Object.values(AFTER_THE_END)) {
                t.mock.timers.reset();
                const tenant = await throughTheNights(t, {
                    ...given(),
                    steps: [schedules('STANDARD', 'YEARLY'), endsBy(utc('2027-01-01'))],
                    until: UNTIL,
                    order,
                });
                assert.deepEqual(chargedFor(tenant.account), charged);
                neverMade(tenant, stays);
            }
        });
    }

    test('of a smaller plan, settled: the subscriber keeps what they pay for up to the end', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'YEARLY'), endsBy(utc('2027-01-01'))],
            until: '2026-12-20',
            order: { first: 'renewal', fails: 40 },
        });
        // What the subscription grants on its own, as where no contract is frozen.
        tenant.account.contracts.byId.clear();
        const { features } = await tenant.platform.entitlements.computeLimits('t1', new Date());
        assert.ok(features.has('AUDIT'), 'BUSINESS is paid for, and holds AUDIT');
    });
});

// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
describe('a cancellation declared before the change, too late for the end it follows', () => {
    // Cancelled on 20 November with 30 days of notice: 1 December is out of
    // reach, and the period that opens there is the year.
    costsInEveryOrder(
        'buys the year the change opens, however late that is made',
        () => ({
            tenant: onStandard({ noticeDays: 30 }),
            steps: [schedules('STANDARD', 'YEARLY'), cancels('2026-11-20T09:00')],
            until: '2027-12-20',
        }),
        { plan: 49 + 490 },
        {
            orders: { ...ORDERS, ...failingFor(99) },
            also: (tenant) => {
                assert.equal(tenant.answers.at(-1), '2027-12-01');
                assert.equal(tenant.account.subscription.billingCycle, 'YEARLY');
            },
        },
    );
});

// @requirement SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to
describe('a cancellation declared while the change hangs', () => {
    // The renewal carried the month on to 1 January, and fourteen days of notice
    // are owed: in time for that end on the tenth, too late on the 25th. What
    // counts is the year from 1 December.
    for (const [when, at] of [
        ['in time for the month that was renewed', '2026-12-10T09:00'],
        ['too late for it', '2026-12-25T09:00'],
    ]) {
        costsInEveryOrder(
            `${when}, they leave at the end of the year the change opened, as the page said`,
            () => ({
                tenant: onStandard({ noticeDays: 14 }),
                steps: [schedules('STANDARD', 'YEARLY'), looksAndCancels(at, { fails: true })],
                until: '2028-02-05',
            }),
            { plan: 49 + 490 },
            {
                orders: { ...failingFor(30), ...failingFor(60) },
                also: ({ answers, account: { subscription } }) => {
                    assert.equal(answers.at(-1), '2027-12-01');
                    assert.deepEqual(subscription.minimumTermUntil, utc('2027-12-01'));
                },
            },
        );
    }
});

// @requirement SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing
describe('where the row and the installation count in different zones', () => {
    // The row names no zone, so the window running now is counted in UTC. The
    // change opens the next one in the installation's: a year from 01:00 in
    // Berlin on 29 March 2026 is 01:00 there a year later, in summer time by
    // then, and so an hour before the year counted in UTC ends.
    const inBerlin = (more) => ({
        startedAt: utc('2026-01-29'),
        subscription: { billingTimeZone: null, billingAnchorDay: 29 },
        timeZone: 'Europe/Berlin',
        ...more,
    });
    const steps = (plan) => [
        schedules(plan, 'YEARLY', '2026-03-05T09:00'),
        ['2026-03-20T09:00', async (tenant) => (await tenant.cancels()).canceledEffectiveAt],
    ];
    const A_YEAR_ON = '2027-03-28T23:00:00.000Z';

    costsInEveryOrder(
        'the year ends where the cancellation lands, and is made',
        () => ({ tenant: onStandard(inBerlin()), steps: steps('STANDARD'), until: '2027-04-05' }),
        { plan: 49 + 49 + 490 },
        {
            orders: { ...ORDERS, ...failingFor(99) },
            also: ({ answers, account: { subscription } }) => {
                assert.equal(answers.at(-1).toISOString(), A_YEAR_ON);
                assert.equal(subscription.currentPeriodEnd.toISOString(), A_YEAR_ON);
                assert.equal(subscription.billingCycle, 'YEARLY');
            },
        },
    );

    test('the plan the change brings is granted from its date, before the run made it', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness(inBerlin()),
            steps: steps('STANDARD'),
            until: '2026-04-05',
            order: { first: 'renewal', fails: 40 },
        });
        assert.equal(tenant.account.subscription.plan, 'BUSINESS', 'premise: nothing made it yet');
        // What the subscription grants on its own, as where no contract is frozen.
        tenant.account.contracts.byId.clear();
        const { features } = await tenant.platform.entitlements.computeLimits('t1', new Date());
        assert.equal(features.has('AUDIT'), false, 'AUDIT is BUSINESS alone');
    });
});

// @requirement SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing
describe('where the line between settled and made runs', () => {
    /** STANDARD by the month, its change to the year due on 1 December, cancelled to `end`. */
    const cancelledTo = (t, end, { tenant = onStandard(), to = 'YEARLY' } = {}) =>
        throughTheNights(t, {
            tenant,
            steps: [schedules('STANDARD', to), endsBy(end)],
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
