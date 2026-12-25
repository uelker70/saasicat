// A tenant who comes back while a change that fell due before the end is not
// made yet. The account waited for that change, so what waited is owed at the
// price the tenant was shown for it, as after a run that came on time. Coming
// back makes the change first; looking at the page writes nothing.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    ORDERS,
    byTheYear,
    cancels,
    chargedFor,
    costsInEveryOrder,
    failingFor,
    onBusiness,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const ON_TIME = { 'the renewal before the run': ORDERS['the renewal before the run'] };
/** STANDARD by the month from the day of the return, which the charge of that day adds. */
const COMES_BACK = 49;

/** Cancels to `end`, a day no route names while the change is due. */
const cancelledTo = (at, end) => [
    at,
    ({ account: { subscription }, freeze }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: utc(end) });
        return freeze.endOnCancellation('t1');
    },
];
/** From BUSINESS to STANDARD on 1 December, cancelled in December to 1 January. */
const cancelledInDecember = (at = '2027-01-02T10:00') => ({
    steps: [
        schedules('STANDARD', 'MONTHLY'),
        cancelledTo('2026-12-10T09:00', '2027-01-01'),
        comesBackTo('STANDARD', 'MONTHLY', at),
    ],
    until: '2027-01-03',
});

// @requirement SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to
describe('a return beside a change that is due', () => {
    costsInEveryOrder(
        'from one month to another: December costs what was shown',
        () => ({ tenant: onBusiness(), ...cancelledInDecember() }),
        { plan: 99 + 49 + COMES_BACK },
        {
            orders: { ...ON_TIME, ...failingFor(99) },
            also: (tenant) =>
                assert.deepEqual(tenant.answers.at(-1), { shown: [COMES_BACK], wrote: 0 }),
        },
    );

    costsInEveryOrder(
        'from the year to the month: the last month is no second year',
        () => ({
            tenant: byTheYear('2026-01-01'),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                cancelledTo('2027-01-10T09:00', '2027-02-01'),
                comesBackTo('STANDARD', 'MONTHLY', '2027-02-05T10:00'),
            ],
            until: '2027-02-06',
        }),
        { plan: 490 + 49 + COMES_BACK },
        {
            orders: failingFor(99),
            // The page counts the account without the change: a year that runs,
            // beside which no month is offered. Asked again, it reads the month.
            also: (tenant) =>
                assert.deepEqual(tenant.answers.at(-1), { shown: [null, COMES_BACK], wrote: 0 }),
        },
    );

    const LATE = { first: 'renewal', fails: 99 };
    const failingOnTheWayBack = () => {
        const { steps, until } = cancelledInDecember();
        const [at, comesBack] = steps.at(-1);
        const beside = (tenant) => {
            tenant.failAt('change', new Error('the store is down'));
            return comesBack(tenant);
        };
        return { steps: [...steps.slice(0, -1), [at, beside]], until };
    };

    test('a change that cannot be made does not keep the tenant out: December costs the plan they were on', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness(),
            ...failingOnTheWayBack(),
            order: LATE,
        });
        assert.equal(tenant.account.subscription.canceledEffectiveAt, null);
        assert.deepEqual(chargedFor(tenant.account), { plan: 2 * 99 + COMES_BACK });
        assert.ok(
            tenant.audited.some(({ action }) => action === 'SCHEDULED_PLAN_CHANGE_FAILED'),
            'the failure is on record',
        );
    });

    test('without the run that makes changes, a return makes none', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness({ scheduledChangesAreMade: false }),
            ...cancelledInDecember(),
            order: LATE,
        });
        assert.deepEqual(chargedFor(tenant.account), { plan: 2 * 99 + COMES_BACK });
        assert.deepEqual(tenant.changesWritten, []);
    });

    test('with nothing due, the run is not asked', async (t) => {
        let asked = 0;
        const tenant = await throughTheNights(t, {
            tenant: onBusiness({
                names: (found) => {
                    asked += 1;
                    return found;
                },
            }),
            steps: [
                cancels('2026-11-10T09:00'),
                comesBackTo('STANDARD', 'MONTHLY', '2026-12-05T10:00'),
            ],
            until: '2026-12-06',
            order: LATE,
        });
        assert.equal(asked, 0);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + COMES_BACK });
    });
});
