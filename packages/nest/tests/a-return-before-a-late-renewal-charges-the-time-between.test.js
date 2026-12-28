// A subscription cancelled for a day to come has periods left that the
// application's renewal job never opened, since it stood still. A tenant who
// comes back then opens a window of its own, and no renewal finds those
// periods any more: the return charges them first, as where the job had run,
// and what still runs of one is set off.
//
// Fahrschule Weber is on STANDARD at 49 a month, charged for October 2026. It
// comes back on STANDARD at 59 a month or 590 a year. The return, its preview
// and the account are the platform's own (`helpers/a-return-over-its-account.js`).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sumToCents } from '@saasicat/core';

import { computeNextPeriod } from '../dist/billing/index.js';
import {
    NOV_1,
    STANDARD_YEARLY,
    aChargedTenant,
    leftWhileTheJobStoodStill,
    shownAndInvoiced,
} from './helpers/a-return-over-its-account.js';
import { STANDARD_MONTHLY, TENANT, requestOf, routeOf } from './helpers/subscription-return.js';

/** 1 December 2026, midnight in Berlin. */
const DEC_1 = new Date('2026-11-30T23:00:00.000Z');
/** 1 January 2027, midnight in Berlin. */
const JAN_1 = new Date('2026-12-31T23:00:00.000Z');
const at8 = (day) => new Date(`${day}T08:00:00.000Z`);

const LATE_RUN = 'after the late run';
const NO_RUN = 'without it';

/** What the plan was charged for, by the UTC day each period begins, net. */
const planOf = ({ ledger }) =>
    ledger.rows
        .filter(({ source }) => source === 'plan')
        .map((row) => [row.periodStart.toISOString().slice(0, 10), row.amountNet]);

const OCTOBER = ['2026-09-30', 49];
const NOVEMBER = ['2026-10-31', 49];
const DECEMBER = ['2026-11-30', 49];
/** What the page names of November while nobody has charged it. */
const NOVEMBER_OPEN = { net: 49, from: NOV_1, until: DEC_1, addOns: null };

/**
 * Each end: when it was declared and when it took effect, when the tenant is
 * back, the periods charged by then, what is set off of the last, and what the
 * page names beside the first invoice where the late run did not come.
 */
const ENDS = [
    {
        what: 'declared while the month of its row ran',
        declared: at8('2026-10-10'),
        ends: DEC_1,
        back: at8('2026-12-05'),
        charged: [OCTOBER, NOVEMBER],
        rest: 0,
        open: NOVEMBER_OPEN,
    },
    {
        // 6 of 31 days of the 49 for December are left from the 26th.
        what: 'in the second month after the one of its row, the tenant back while it runs',
        declared: at8('2026-10-10'),
        ends: at8('2026-12-20'),
        back: at8('2026-12-26'),
        charged: [OCTOBER, NOVEMBER, DECEMBER],
        rest: 9.48,
        open: { net: 98, from: NOV_1, until: JAN_1, addOns: null },
    },
    {
        what: 'declared once that month was over, before the job came',
        declared: at8('2026-11-10'),
        ends: DEC_1,
        back: at8('2026-12-05'),
        charged: [OCTOBER, NOVEMBER],
        rest: 0,
        open: NOVEMBER_OPEN,
    },
    {
        // 9 of 30 days of the 49 are left from 22 November.
        what: 'inside a month, the tenant back before that month is over',
        declared: at8('2026-10-10'),
        ends: at8('2026-11-20'),
        back: at8('2026-11-22'),
        charged: [OCTOBER, NOVEMBER],
        rest: 14.7,
        open: NOVEMBER_OPEN,
    },
    {
        what: 'at once, once the month was over: no month is charged for it',
        declared: at8('2026-11-10'),
        ends: at8('2026-11-10'),
        back: at8('2026-11-15'),
        charged: [OCTOBER],
        rest: 0,
        open: null,
    },
    // Back once the month it ended in is over as well, on its last day or
    // later: the pause is no part of any period.
    ...['2026-12-01', '2026-12-06'].map((back) => ({
        what: `at once, once the month was over, the tenant back on ${back}`,
        declared: at8('2026-11-10'),
        ends: at8('2026-11-10'),
        back: at8(back),
        charged: [OCTOBER],
        rest: 0,
        open: null,
    })),
];

/** The tenant that left so, the late run of the job come or not. */
async function gone({ declared, ends, back }, ran, tenant = {}) {
    const world = await aChargedTenant(tenant);
    await leftWhileTheJobStoodStill(world, { declared, ends });
    if (ran === LATE_RUN) {
        const { row } = world.tenant.subscription;
        await world.journal.recordDueCharges(TENANT, back);
        // A run opens one period of a row, and comes again for the next.
        for (let next = computeNextPeriod(row, back); next; next = computeNextPeriod(row, back)) {
            Object.assign(row, next);
            await world.journal.recordDueCharges(TENANT, back);
        }
    }
    return world;
}

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
describe('a return after an end the renewal job had not caught up with', () => {
    for (const { what, charged, rest, open, ...end } of ENDS) {
        for (const ran of [LATE_RUN, NO_RUN]) {
            for (const [rhythm, choice, price] of [
                ['by the month', STANDARD_MONTHLY, 59],
                ['by the year', STANDARD_YEARLY, 590],
            ]) {
                test(`${what}, ${rhythm}, ${ran}: ${price} less ${rest}`, async (t) => {
                    const world = await gone(end, ran);
                    const due = (price * 100 - rest * 100) / 100;

                    const { shown, invoiced, written } = await shownAndInvoiced(t, world, {
                        back: end.back,
                        choice,
                    });

                    assert.deepEqual(shown.blockers, []);
                    assert.deepEqual(
                        [shown.dueNet, shown.proration?.remainderNet ?? 0, invoiced],
                        [due, rest, due],
                    );
                    assert.deepEqual(planOf(world), [
                        ...charged,
                        [end.back.toISOString().slice(0, 10), due],
                    ]);
                    assert.deepEqual(shown.openPeriods, ran === NO_RUN ? open : null);
                    assert.equal(
                        written,
                        sumToCents(shown.dueNet, shown.openPeriods?.net ?? 0),
                        'the page names everything the return writes',
                    );
                });
            }
        }
    }

    test('with an add-on beside the plan: the amount of the time before is both of theirs', async (t) => {
        const world = await gone(ENDS[0], NO_RUN, { addOn: true });

        const { shown, written } = await shownAndInvoiced(t, world, { back: ENDS[0].back });

        assert.deepEqual([shown.dueNet, shown.openPeriods], [59, { ...NOVEMBER_OPEN, net: 59 }]);
        assert.equal(written, 118);
    });

    test('the route names the days of the time before beside its moments', async (t) => {
        const { tenant } = await gone(ENDS[0], NO_RUN);
        t.mock.timers.enable({ apis: ['Date'], now: ENDS[0].back.getTime() });

        const { openPeriods } = await routeOf(tenant).preview(requestOf(), STANDARD_MONTHLY);

        assert.deepEqual(openPeriods, {
            net: 49,
            from: NOV_1.toISOString(),
            until: DEC_1.toISOString(),
            addOns: null,
            fromDays: { until: '2026-10-31', from: '2026-11-01' },
            untilDays: { until: '2026-11-30', from: '2026-12-01' },
        });
    });

    // STARTER costs 19: the month that still runs has to end first.
    for (const ran of [LATE_RUN, NO_RUN]) {
        test(`on a lower plan while that month runs, ${ran}: it waits for the month to end`, async (t) => {
            const insideAMonth = ENDS.find(({ rest }) => rest === 14.7);
            const world = await gone(insideAMonth, ran);
            const { back } = insideAMonth;
            t.mock.timers.enable({ apis: ['Date'], now: back.getTime() });

            const shown = await world.tenant.service.preview(
                TENANT,
                { plan: 'STARTER', planVersionId: 'pv-starter-1', billingCycle: 'MONTHLY' },
                back,
            );

            assert.deepEqual(
                shown.blockers.map(({ code, params }) => [code, params.availableFrom]),
                [['TENANT_RETURN_CHARGED_PERIOD_RUNS', '2026-12-01']],
            );
        });
    }
});
