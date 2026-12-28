// A tenant who changes their plan after a retirement's date and before the run
// that moves them. The period from that date is priced by the contract the
// move writes, and nobody moves a subscription that has left the version
// retired. So the change of plan makes the move first, then the change
// scheduled for the same date, and the tenant is asked again beside what that
// leaves. Taking a version offered leaves the version retired as well.
//
// STANDARD costs 49 a month and 490 a year at the version retired, 52 and 520
// at the one it is replaced by; BUSINESS 99 and 990. Each term ends at 10:07,
// between two runs.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import {
    byTheYear,
    chargedFor,
    looksAndChanges,
    onStandard,
    refused,
    schedules,
    takesTheOffer,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const DATE = '2026-12-01T10:07';
const AFTER_IT = '2026-12-01T10:10';
const ORDER = { first: 'renewal', fails: 0 };

const byTheMonth = (more) => onStandard({ startedAt: at('2026-11-01T10:07'), ...more });
const sinceAYear = (more) => ({
    ...byTheYear('2025-12-01', more),
    startedAt: at('2025-12-01T10:07'),
});
const isTold = (on = DATE) => [
    '2026-11-05T09:00',
    (tenant) => tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', at(on)),
];
const theMovesRun = (moment) => [moment, (tenant) => tenant.runsTheMoves(at(moment))];
const movesOf = ({ audited }) =>
    audited.map(({ action }) => action).filter((action) => action.includes('RETIREMENT_MOVE'));

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a change of plan between the date of a retirement and its run', () => {
    const TO_THE_MONTH = schedules('STANDARD', 'MONTHLY');
    const TO_THE_YEAR = schedules('STANDARD', 'YEARLY');

    for (const [what, given, scheduled, cycle, charged] of [
        [
            'from the month to BUSINESS',
            byTheMonth,
            [],
            'MONTHLY',
            // December costs 52, and 47 more from the same day.
            49 + (52 + 47) + 2 * 99,
        ],
        ['from the year to a year of BUSINESS', sinceAYear, [], 'YEARLY', 490 + 520 + 470],
        [
            'with the month scheduled for the same date, to BUSINESS',
            sinceAYear,
            [TO_THE_MONTH],
            'MONTHLY',
            490 + (52 + 47) + 2 * 99,
        ],
        [
            'with the year scheduled for the same date, to a year of BUSINESS',
            byTheMonth,
            [TO_THE_YEAR],
            'YEARLY',
            49 + 520 + 470,
        ],
    ]) {
        for (const [when, run, asksAgain] of [
            ['before the run', '2026-12-01T10:15', ['SUBSCRIPTION_CHANGED']],
            ['after the run', '2026-12-01T10:08', scheduled.length ? ['SUBSCRIPTION_CHANGED'] : []],
        ]) {
            test(`${what}, ${when}`, async (t) => {
                const steps = [
                    isTold(),
                    ...scheduled,
                    looksAndChanges('BUSINESS', cycle, AFTER_IT),
                    theMovesRun(run),
                ].sort(([a], [b]) => a.localeCompare(b));

                const tenant = await throughTheNights(t, {
                    tenant: given(),
                    steps,
                    until: '2027-02-05',
                    order: ORDER,
                });

                assert.deepEqual(chargedFor(tenant.account), { plan: charged });
                assert.deepEqual(refused(tenant), asksAgain);
                assert.deepEqual(movesOf(tenant), ['PLAN_VERSION_RETIREMENT_MOVE']);
                assert.equal(tenant.account.subscription.plan, 'BUSINESS');
            });
        }
    }

    /** From the month to BUSINESS at 10:10, as the page does, before the run. */
    const changesBeforeTheRun = (t, given, steps = [isTold()]) =>
        throughTheNights(t, {
            tenant: given,
            steps: [...steps, looksAndChanges('BUSINESS', 'MONTHLY', AFTER_IT)],
            until: '2026-12-02',
            order: ORDER,
        });
    const movedTo = (tenant) =>
        tenant.changesWritten.map(({ quotedPlanVersionId }) => quotedPlanVersionId);

    test('a retirement that is not due yet moves nothing, and the change is asked once', async (t) => {
        const tenant = await changesBeforeTheRun(t, byTheMonth(), [isTold('2026-12-01T10:11')]);
        assert.deepEqual(movedTo(tenant), ['pv-business']);
        assert.deepEqual([refused(tenant), movesOf(tenant)], [[], []]);
    });

    test('without retirements wired, the change goes through as asked', async (t) => {
        const tenant = await changesBeforeTheRun(t, byTheMonth({ versionsAreRetired: false }));
        assert.deepEqual(movedTo(tenant), ['pv-business']);
        assert.deepEqual([refused(tenant), movesOf(tenant)], [[], []]);
    });

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('a move that cannot be made and a change scheduled for its date: the change waits for the move, and the tenant is not asked again', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: sinceAYear(),
            steps: [
                isTold(),
                TO_THE_MONTH,
                [
                    '2026-12-01T10:09',
                    (reached) =>
                        (reached.account.told[0].content.replacement.planVersionId = 'pv-gone'),
                ],
                looksAndChanges('BUSINESS', 'MONTHLY', AFTER_IT),
            ],
            until: '2026-12-02',
            order: ORDER,
        });
        assert.deepEqual(refused(tenant), []);
        assert.deepEqual(
            tenant.audited.map(({ action, changes }) => [action, changes.reason]),
            [
                ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'contract-not-written'],
                ['SCHEDULED_PLAN_CHANGE_FAILED', 'retirement-move-not-made'],
            ],
        );
        // Neither was made, so what they ask for is decided beside the year
        // that stands, and takes the place of the month scheduled.
        const { plan, billingCycle, pendingPlan } = tenant.account.subscription;
        assert.deepEqual([plan, billingCycle, pendingPlan], ['STANDARD', 'YEARLY', 'BUSINESS']);
    });

    test('a move that cannot be made keeps nobody from changing, and is recorded as by the run', async (t) => {
        const failing = [
            '2026-12-01T10:09',
            (tenant) => tenant.failAt('change', new Error('the store is down')),
        ];
        const tenant = await changesBeforeTheRun(t, byTheMonth(), [isTold(), failing]);
        assert.deepEqual(movedTo(tenant), ['pv-business']);
        assert.deepEqual(refused(tenant), []);
        assert.deepEqual(movesOf(tenant), ['PLAN_VERSION_RETIREMENT_MOVE_FAILED']);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a version offered, taken between the date of a retirement and its run', () => {
    // Version 1 is retired for version 2, at 47 a month; version 3 went on
    // sale since, with something more and something less than version 2 has:
    // beside version 1 it would be taken at once, beside version 2 it waits
    // for the end of the month.
    const isToldOfVersion2 = [
        '2026-11-05T09:00',
        (tenant) => tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-2', at(DATE)),
    ];
    for (const [when, run, asksAgain] of [
        ['before the run', '2026-12-03T10:15', ['VERSION_OFFER_CHANGED']],
        ['after the run', '2026-12-01T10:08', []],
    ]) {
        test(`${when}: December is charged at the replacement, the version taken from January`, async (t) => {
            const tenant = await throughTheNights(t, {
                tenant: byTheMonth({ onSale: { STANDARD: 'pv-standard-3' } }),
                steps: [isToldOfVersion2, takesTheOffer('2026-12-03T10:10'), theMovesRun(run)].sort(
                    ([a], [b]) => a.localeCompare(b),
                ),
                until: '2027-02-05',
                order: ORDER,
            });

            assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 47 + 2 * 52 });
            assert.deepEqual(refused(tenant), asksAgain);
            assert.deepEqual(movesOf(tenant), ['PLAN_VERSION_RETIREMENT_MOVE']);
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-3');
        });
    }

    test('where the move cannot be made, the version offered is taken all the same', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: byTheMonth({ onSale: { STANDARD: 'pv-standard-3' } }),
            steps: [
                isToldOfVersion2,
                [
                    '2026-12-03T10:09',
                    (reached) => reached.failAt('change', new Error('the store is down')),
                ],
                takesTheOffer('2026-12-03T10:10'),
            ],
            until: '2026-12-04',
            order: ORDER,
        });

        assert.deepEqual(refused(tenant), []);
        assert.deepEqual(movesOf(tenant), ['PLAN_VERSION_RETIREMENT_MOVE_FAILED']);
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-3');
    });
});
