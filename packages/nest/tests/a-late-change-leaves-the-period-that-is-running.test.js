// A scheduled change whose run comes periods after its date. The price, the
// contract and the count of the periods begin at the date; the subscription is
// left in the period that runs when the change is made, or in its last one
// where it has ended by then. The account charges the periods in between, each
// once. So whatever the subscriber does next is decided on the month they are
// in and not on one that is over.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 and 990. Warehouse
// costs 3 beside BUSINESS and else 5.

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
    looksAndChanges,
    onBusiness,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const ON_TIME = { 'the renewal before the run': ORDERS['the renewal before the run'] };
/** Made on 15 January 2027, one period after the first ended. */
const ON_TIME_OR_IN_JANUARY = { ...ON_TIME, ...failingFor(45) };
/** Made on 5 February and on 10 March 2027. */
const TWO_AND_THREE_PERIODS_LATE = { ...ON_TIME, ...failingFor(66), ...failingFor(99) };
const UNTIL_MARCH = '2027-03-12';

const windowOf = ({ account: { subscription } }) => [
    subscription.currentPeriodStart,
    subscription.currentPeriodEnd,
];
const commitmentOf = ({ account: { subscription } }) => subscription.minimumTermUntil;
const planPeriods = ({ account }) =>
    account.ledger.rows
        .filter(({ source }) => source === 'plan')
        .map(({ periodStart }) => periodStart.toISOString().slice(0, 10));
/** The next time the store is asked to make a change, it fails. */
const failingToMakeIt = ([at, take]) => [
    at,
    (tenant) => {
        tenant.failAt('change', new Error('the store is down'));
        return take(tenant);
    },
];

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('what follows on the day a late change is made', () => {
    costsInEveryOrder(
        'a cancellation lands at the end of the month it is declared in',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), cancels('2027-01-15T10:00')],
            until: '2027-03-05',
        }),
        { plan: 99 + 2 * 49 },
        {
            orders: ON_TIME_OR_IN_JANUARY,
            also: (tenant) => assert.equal(tenant.answers.at(-1), '2027-02-01'),
        },
    );

    costsInEveryOrder(
        'a change to the year sets off the rest of the month it is made in',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                looksAndChanges('BUSINESS', 'YEARLY', '2027-01-15T10:00'),
            ],
            until: '2027-03-05',
        }),
        // 17 of 31 days of 49 are 26.87.
        { plan: 99 + 2 * 49 + 963.13 },
        {
            orders: ON_TIME_OR_IN_JANUARY,
            also: (tenant) =>
                assert.deepEqual(tenant.answers.at(-1), { dueNet: 963.13, immediate: true }),
        },
    );
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('the periods between the date of a change and its run', () => {
    costsInEveryOrder(
        'from one month to another, with an add-on',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: UNTIL_MARCH,
        }),
        { plan: 99 + 4 * 49, 'bv-warehouse': 3 + 4 * 5 },
        {
            orders: TWO_AND_THREE_PERIODS_LATE,
            also(tenant) {
                assert.deepEqual(windowOf(tenant), [utc('2027-03-01'), utc('2027-04-01')]);
                assert.deepEqual(planPeriods(tenant), [
                    '2026-11-01',
                    '2026-12-01',
                    '2027-01-01',
                    '2027-02-01',
                    '2027-03-01',
                ]);
            },
        },
    );

    costsInEveryOrder(
        'from the year to the month, with an add-on',
        () => ({
            tenant: byTheYear('2025-12-01', { addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: UNTIL_MARCH,
        }),
        // Sixteen months of the add-on since December 2025.
        { plan: 490 + 4 * 49, 'bv-warehouse': 16 * 5 },
        {
            orders: TWO_AND_THREE_PERIODS_LATE,
            also: (tenant) =>
                assert.deepEqual(windowOf(tenant), [utc('2027-03-01'), utc('2027-04-01')]),
        },
    );

    costsInEveryOrder(
        'from the month to the year, whose first period still runs',
        () => ({
            tenant: onStandard(),
            steps: [schedules('STANDARD', 'YEARLY')],
            until: UNTIL_MARCH,
        }),
        { plan: 49 + 490 },
        {
            orders: TWO_AND_THREE_PERIODS_LATE,
            also(tenant) {
                assert.deepEqual(windowOf(tenant), [utc('2026-12-01'), utc('2027-12-01')]);
                assert.deepEqual(commitmentOf(tenant), utc('2027-12-01'));
            },
        },
    );

    costsInEveryOrder(
        'cancelled while the change hung, and made after the end',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), failingToMakeIt(cancels('2027-01-10T09:00'))],
            until: '2027-03-05',
        }),
        { plan: 99 + 2 * 49 },
        {
            orders: failingFor(66),
            also(tenant) {
                assert.equal(tenant.answers.at(-1), '2027-02-01');
                assert.deepEqual(windowOf(tenant), [utc('2027-01-01'), utc('2027-02-01')]);
                assert.deepEqual(commitmentOf(tenant), utc('2027-02-01'));
                assert.deepEqual(
                    tenant.account.subscription.canceledEffectiveAt,
                    utc('2027-02-01'),
                );
            },
        },
    );

    // The run comes on 5 March, in the period from 28 February.
    costsInEveryOrder(
        'dated the 31st and made after a short month, it is billed on the 31st again',
        () => ({
            tenant: onBusiness({ startedAt: utc('2026-12-31') }),
            steps: [schedules('STANDARD', 'MONTHLY', '2027-01-10T09:00')],
            until: '2027-04-02',
        }),
        { plan: 99 + 3 * 49 },
        {
            orders: { ...ON_TIME, ...failingFor(33) },
            also(tenant) {
                assert.deepEqual(planPeriods(tenant), [
                    '2026-12-31',
                    '2027-01-31',
                    '2027-02-28',
                    '2027-03-31',
                ]);
                assert.deepEqual(windowOf(tenant), [utc('2027-03-31'), utc('2027-04-30')]);
                assert.equal(tenant.account.subscription.billingAnchorDay, 31);
            },
        },
    );
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('the period a change made late leaves the subscription in', () => {
    /** BUSINESS by the month, its change to STANDARD due on 1 December, on the last night of 2026. */
    const onTheLastNight = (t) =>
        throughTheNights(t, {
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: '2026-12-30',
            order: { first: 'renewal', fails: 99 },
        });

    for (const [when, now, window] of [
        [
            'a millisecond before the first period ends: that one',
            new Date(utc('2027-01-01').getTime() - 1),
            [utc('2026-12-01'), utc('2027-01-01')],
        ],
        [
            'as the next one begins: that one',
            utc('2027-01-01'),
            [utc('2027-01-01'), utc('2027-02-01')],
        ],
    ]) {
        test(`${when}, and each month since the date is charged once`, async (t) => {
            const tenant = await onTheLastNight(t);

            assert.deepEqual(await tenant.run(now), { applied: 1 });

            assert.deepEqual(windowOf(tenant), window);
            assert.deepEqual(commitmentOf(tenant), window[1]);
            await tenant.account.renew(utc('2027-01-02'));
            assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 2 * 49 });
        });
    }
});
