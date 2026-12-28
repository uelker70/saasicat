// A retirement moves a tenant on the very day of a change of rhythm they
// scheduled. The move comes first, and where it cannot be made the change is
// made without it: no day lies between the two, so nothing is left uncharged,
// and the move prices from the same date whenever it comes. A move due on an
// earlier day still holds the change up, since the days up to the change would
// be charged by nobody.
//
// STANDARD costs 49 a month and 490 a year, 52 and 520 at the version it is
// replaced by; BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { REFUSED, chooses } from './helpers/a-choice-beside-a-due-change.js';
import {
    byTheYear,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const MONTHS = ['2025-12', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const NIGHTS = { first: 'renewal', fails: 0 };

const onAYear = () => byTheYear('2025-12-01');
const TO_THE_MONTH = schedules('STANDARD', 'MONTHLY');
const TO_THE_YEAR = schedules('STANDARD', 'YEARLY');
const isTold = (on = '2026-12-01T00:00') => [
    '2026-11-05T09:00',
    (tenant) => tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', at(on)),
];
const bindsTo = ({ account }, planVersionId) => {
    account.told[0].content.replacement.planVersionId = planVersionId;
};
/** From the last night of November on, no run finds the replacement. */
const CANNOT_BE_MADE = ['2026-11-30T23:00', (tenant) => bindsTo(tenant, 'pv-gone')];
const theMovesRun = (moment) => [moment, (tenant) => tenant.runsTheMoves(new Date())];
/** The replacement is back at `moment`, and the run of the moves comes. */
const isMadeAt = (moment) => [
    moment,
    (tenant) => {
        bindsTo(tenant, 'pv-standard-3');
        return tenant.runsTheMoves(new Date());
    },
];
const choosesBusiness = (moment) => [
    moment,
    async (tenant) => {
        const { dueNet } = await tenant.preview('BUSINESS');
        const { immediate } = await tenant.change('BUSINESS');
        return { dueNet, immediate };
    },
];

const through = (t, tenant, steps) =>
    throughTheNights(t, {
        tenant,
        steps: steps.sort(([one], [other]) => one.localeCompare(other)),
        until: '2027-03-10',
        order: NIGHTS,
    });

const byMonth = ({ account }) =>
    MONTHS.map((month) => {
        const cents = account.ledger.rows
            .filter(({ periodStart }) => periodStart.toISOString().startsWith(month))
            .reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0);
        return cents / 100;
    });
const reasons = ({ audited }, prefix) =>
    audited.filter(({ action }) => action.startsWith(prefix)).map(({ changes }) => changes.reason);

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a move that cannot be made on the day of the change', () => {
    for (const [what, tenant, scheduled, months] of [
        ['from the year to the month', onAYear, TO_THE_MONTH, [490, 0, 52, 52, 52, 52]],
        ['from the month to the year', onStandard, TO_THE_YEAR, [0, 49, 520, 0, 0, 0]],
    ]) {
        for (const [when, steps] of [
            ['on its date', [theMovesRun('2026-12-01T00:05')]],
            ['two weeks late', [CANNOT_BE_MADE, isMadeAt('2026-12-15T00:15')]],
        ]) {
            test(`${what}, the move made ${when}: each month is charged at the replacement`, async (t) => {
                const moved = await through(t, tenant(), [isTold(), scheduled, ...steps]);

                assert.deepEqual(byMonth(moved), months);
                assert.deepEqual(reasons(moved, 'SCHEDULED_PLAN_CHANGE_FAILED'), []);
            });
        }
    }

    test('the year that is over does not hold who chooses BUSINESS while the move still fails', async (t) => {
        const tenant = await through(t, onAYear(), [
            isTold(),
            TO_THE_MONTH,
            CANNOT_BE_MADE,
            choosesBusiness('2026-12-01T09:00'),
        ]);

        assert.deepEqual(tenant.answers.at(-1), { dueNet: 50, immediate: true });
        assert.deepEqual(byMonth(tenant).slice(3), [99, 99, 99]);
        assert.equal(tenant.account.subscription.billingCycle, 'MONTHLY');
    });

    // The change is not made for the reason of the move, so what would take its place is refused.
    test('a choice is refused while the change waits for a move due the day before', async (t) => {
        const tenant = await through(t, onAYear(), [
            isTold('2026-11-30T00:00'),
            TO_THE_MONTH,
            ['2026-11-29T23:00', (reached) => bindsTo(reached, 'pv-gone')],
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
        ]);

        assert.deepEqual(tenant.answers.at(-1), REFUSED);
        assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD');
        assert.deepEqual(byMonth(tenant), [490, 0, 0, 0, 0, 0], 'the account waits for the move');
    });

    test('one that is due the day before holds the change up, and so does one that cannot be read', async (t) => {
        const cannotBeRead = () => {
            let read;
            return [
                [
                    '2026-11-30T23:00',
                    ({ platform: { notices } }) => {
                        read = notices.listForSubscription;
                        notices.listForSubscription = async () => {
                            throw new Error('the store is down');
                        };
                    },
                ],
                [
                    '2026-12-15T00:15',
                    ({ platform: { notices } }) => {
                        notices.listForSubscription = read;
                    },
                ],
            ];
        };
        for (const [on, [breaks, heals], reason] of [
            [
                '2026-11-30T00:00',
                [CANNOT_BE_MADE, isMadeAt('2026-12-15T00:15')],
                'retirement-move-not-made',
            ],
            ['2026-12-01T00:00', cannotBeRead(), 'failed'],
        ]) {
            const tenant = await through(t, onStandard(), [isTold(on), TO_THE_YEAR, breaks, heals]);
            t.mock.timers.reset();

            assert.deepEqual(reasons(tenant, 'SCHEDULED_PLAN_CHANGE_FAILED'), [reason]);
            assert.equal(tenant.account.subscription.billingCycle, 'YEARLY');
            assert.equal(byMonth(tenant)[2], 520);
        }
    });
});
