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

import { computeNextPeriod } from '../dist/billing/index.js';
import {
    STANDARD_YEARLY,
    aChargedTenant,
    leftWhileTheJobStoodStill,
    shownAndInvoiced,
} from './helpers/a-return-over-its-account.js';
import { STANDARD_MONTHLY, TENANT } from './helpers/subscription-return.js';

/** 1 December 2026, midnight in Berlin. */
const DEC_1 = new Date('2026-11-30T23:00:00.000Z');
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

/**
 * Each end: when it was declared and when it took effect, when the tenant is
 * back, the periods charged by then, and what is set off of the last.
 */
const ENDS = [
    {
        what: 'declared while the month of its row ran',
        declared: at8('2026-10-10'),
        ends: DEC_1,
        back: at8('2026-12-05'),
        charged: [OCTOBER, NOVEMBER],
        rest: 0,
    },
    {
        what: 'declared once that month was over, before the job came',
        declared: at8('2026-11-10'),
        ends: DEC_1,
        back: at8('2026-12-05'),
        charged: [OCTOBER, NOVEMBER],
        rest: 0,
    },
    {
        // 9 of 30 days of the 49 are left from 22 November.
        what: 'inside a month, the tenant back before that month is over',
        declared: at8('2026-10-10'),
        ends: at8('2026-11-20'),
        back: at8('2026-11-22'),
        charged: [OCTOBER, NOVEMBER],
        rest: 14.7,
    },
    {
        what: 'at once, once the month was over: no month is charged for it',
        declared: at8('2026-11-10'),
        ends: at8('2026-11-10'),
        back: at8('2026-11-15'),
        charged: [OCTOBER],
        rest: 0,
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
    })),
];

/** The tenant that left so, the late run of the job come or not. */
async function gone({ declared, ends, back }, ran) {
    const world = await aChargedTenant();
    await leftWhileTheJobStoodStill(world, { declared, ends });
    if (ran === LATE_RUN) {
        const { row } = world.tenant.subscription;
        await world.journal.recordDueCharges(TENANT, back);
        Object.assign(row, computeNextPeriod(row, back));
        await world.journal.recordDueCharges(TENANT, back);
    }
    return world;
}

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-PRIC-120 — A tenant coming back reads what its first invoice asks, to the cent
// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
describe('a return after an end the renewal job had not caught up with', () => {
    for (const { what, charged, rest, ...end } of ENDS) {
        for (const ran of [LATE_RUN, NO_RUN]) {
            for (const [rhythm, choice, price] of [
                ['by the month', STANDARD_MONTHLY, 59],
                ['by the year', STANDARD_YEARLY, 590],
            ]) {
                test(`${what}, ${rhythm}, ${ran}: ${price} less ${rest}`, async (t) => {
                    const world = await gone(end, ran);
                    const due = (price * 100 - rest * 100) / 100;

                    const { shown, invoiced } = await shownAndInvoiced(t, world, {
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
                });
            }
        }
    }

    // STARTER costs 19: the month that still runs has to end first.
    for (const ran of [LATE_RUN, NO_RUN]) {
        test(`on a lower plan while that month runs, ${ran}: it waits for the month to end`, async (t) => {
            const [, , insideAMonth] = ENDS;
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
