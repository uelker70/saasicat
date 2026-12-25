import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    ORDERS,
    byTheYear,
    costsInEveryOrder,
    failingFor,
    onBusiness,
    onStandard,
    schedules,
    sevenOffForThreeMonths,
    chargedFor,
    throughTheNights,
    writesTheContractAgain,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month. Unless a case
// says otherwise the subscription began on 1 November 2026 and its change is
// scheduled for 1 December. Each amount is every period begun by the last day.

/** Moves the moment the change is scheduled for by `milliseconds`. */
const dateMovedBy = (milliseconds) => [
    '2026-11-12T09:00',
    ({ account: { subscription } }) => {
        subscription.pendingEffectiveAt = new Date(
            subscription.pendingEffectiveAt.getTime() + milliseconds,
        );
    },
];

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('a scheduled change costs the same whichever job comes first and however late its run is', () => {
    costsInEveryOrder(
        'from the month to the year',
        () => ({
            tenant: onStandard(),
            steps: [schedules('STANDARD', 'YEARLY')],
            until: '2027-02-05',
        }),
        { plan: 49 + 490 },
    );

    costsInEveryOrder(
        'from the year to the month',
        () => ({
            tenant: byTheYear('2026-11-01'),
            steps: [schedules('STANDARD', 'MONTHLY', '2027-10-10T09:00')],
            until: '2028-02-05',
        }),
        // November to February by the month.
        { plan: 490 + 4 * 49 },
    );

    costsInEveryOrder(
        'to the cheaper plan',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: '2027-02-05',
        }),
        { plan: 99 + 3 * 49 },
    );

    costsInEveryOrder(
        'with an add-on that costs 3 beside BUSINESS and 5 beside STANDARD',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: '2027-04-05',
        }),
        { plan: 99 + 5 * 49, 'bv-warehouse': 3 + 5 * 5 },
    );

    costsInEveryOrder(
        'with a code for three months, of which one has passed',
        () => ({
            tenant: onBusiness({ lines: [sevenOffForThreeMonths()] }),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until: '2027-02-05',
        }),
        { plan: 99 + 3 * 49, discount: -3 * 7 },
    );

    costsInEveryOrder(
        'with that code into a year, which takes off the two months left',
        () => ({
            tenant: onStandard({ lines: [sevenOffForThreeMonths()] }),
            steps: [schedules('STANDARD', 'YEARLY')],
            until: '2027-02-05',
        }),
        { plan: 49 + 490, discount: -7 - 2 * 7 },
    );

    costsInEveryOrder(
        'with an add-on booked on 20 November that no contract names',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                [
                    '2026-11-20T09:00',
                    ({ account }) => {
                        account.book({
                            bundleVersionId: ADD_ONS.storage.id,
                            startedAt: new Date(),
                            currentPeriodStart: new Date(),
                            currentPeriodEnd: account.subscription.currentPeriodEnd,
                            createdAt: new Date(),
                        });
                    },
                ],
            ],
            until: '2027-02-05',
        }),
        // Eleven of November's thirty days.
        { plan: 99 + 3 * 49, 'bv-storage': 1.83 + 3 * 5 },
    );

    costsInEveryOrder(
        'scheduled a millisecond before the window ends',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), dateMovedBy(-1)],
            until: '2027-02-05',
        }),
        { plan: 99 + 3 * 49 },
    );
});

describe('a scheduled change whose date no route writes', () => {
    test('a millisecond into the next window: it leaves the window a renewal opened before it charged', async (t) => {
        // The millisecond before the date is the old plan's, and the renewal that
        // comes before the run opens a window for it.
        const charged = {};
        for (const [name, order] of Object.entries(ORDERS)) {
            t.mock.timers.reset();
            const { account } = await throughTheNights(t, {
                tenant: onBusiness(),
                steps: [schedules('STANDARD', 'MONTHLY'), dateMovedBy(1)],
                until: '2027-02-05',
                order,
            });
            charged[name] = chargedFor(account).plan;
        }
        assert.deepEqual(Object.values(charged), [296, 246, 296, 296]);
    });
});

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('a contract written again after the date and before the run changes nothing the change costs', () => {
    costsInEveryOrder(
        'from the year to the month',
        () => ({
            tenant: byTheYear('2026-02-01'),
            steps: [schedules('STANDARD', 'MONTHLY'), writesTheContractAgain('2027-02-01T00:15')],
            until: '2027-04-05',
        }),
        { plan: 490 + 3 * 49 },
        { orders: { ...ORDERS, ...failingFor(5) } },
    );

    costsInEveryOrder(
        'to the cheaper plan',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), writesTheContractAgain('2026-12-01T00:15')],
            until: '2027-02-05',
        }),
        { plan: 99 + 3 * 49 },
    );

    costsInEveryOrder(
        'from the month to the year',
        () => ({
            tenant: onStandard(),
            steps: [schedules('STANDARD', 'YEARLY'), writesTheContractAgain('2026-12-01T00:15')],
            until: '2027-02-05',
        }),
        { plan: 49 + 490 },
        {
            also: ({ account }) => {
                assert.deepEqual(
                    account.ledger.rows.map((row) => row.origin),
                    ['activation', 'renewal'],
                    'something was charged and credited again',
                );
            },
        },
    );
});
