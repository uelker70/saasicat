// A tenant on STANDARD at 490 a year who chose the month from 1 December, and
// whose version is replaced from 1 January. Both cost what they cost from their
// own date: 49 for December, 52 from January. Where the change is not made by
// the time of the move, the move waits for it, since moved first, December would
// cost what the replacement does. It waits only for a change somebody makes.
//
// STANDARD costs 49 a month, its replacement 52 (520 a year), BUSINESS 99.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import { refusedWith } from './helpers/covered-add-ons.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const FEBRUARY = utc('2027-02-01');
const THE_FIFTH = at('2027-01-05T00:15');
const MONTHS = [utc('2025-12-01'), DECEMBER, JANUARY, FEBRUARY];
const EACH_FROM_ITS_DATE = [490, 49, 52, 52];
const DOWN = () => new Error('the store is down');

const NONE_MOVED = { moved: 0, failed: 0 };
const ONE_MOVED = { moved: 1, failed: 0 };
const MOVED = ['PLAN_VERSION_RETIREMENT_MOVE', null];
const CHANGE_FAILED = ['SCHEDULED_PLAN_CHANGE_FAILED', 'failed'];
const DISAGREES = ['SCHEDULED_PLAN_CHANGE_FAILED', 'query-disagrees'];
/** What the runs recorded, each as `[action, reason]`. */
const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);
const isBoundTo = ({ account }) => account.subscription.planVersion.id;

/** That tenant, its rhythm changed from `due` on, and neither made. */
async function aTenantWithBoth(
    t,
    { due = DECEMBER, into = 'MONTHLY', cycle = 'YEARLY', ...options } = {},
) {
    const tenant = await aTenantChangingItsPlan(t, {
        cycle,
        startedAt: utc(cycle === 'YEARLY' ? '2025-12-01' : '2026-11-01'),
        heals: true,
        ...options,
    });
    tenant.schedule({ plan: 'STANDARD', names: null, cycle: into, at: due });
    await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
    return tenant;
}
const movesAt = (tenant, moment) => {
    tenant.at(moment);
    return tenant.runsTheMoves(moment);
};
/** `tenant` cancelled in December, to `day`. */
const endsOn = (tenant, day) => {
    tenant.at(at('2026-12-10T09:00'));
    Object.assign(tenant.account.subscription, {
        canceledAt: new Date(),
        canceledEffectiveAt: day,
    });
    return tenant.freeze.endOnCancellation('t1');
};
/** A query that names every change otherwise than its subscription schedules it: no run can make one. */
const namesItOtherwise = (found) => found.map((change) => ({ ...change, pendingPlan: 'ECO' }));

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('a change of rhythm due before the move, and neither made', () => {
    test('the run of the moves comes first: it leaves the move, which is no failure, to the run after the change', async (t) => {
        const tenant = await aTenantWithBoth(t);

        assert.deepEqual(await movesAt(tenant, at('2027-01-05T00:05')), NONE_MOVED);
        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard', []]);

        assert.deepEqual(await tenant.run(THE_FIFTH), { applied: 1 });
        assert.deepEqual(await movesAt(tenant, at('2027-01-05T00:20')), ONE_MOVED);

        assert.deepEqual(recorded(tenant), [MOVED]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), EACH_FROM_ITS_DATE);
    });

    test('the change fails past the date of the move, and succeeds then', async (t) => {
        const tenant = await aTenantWithBoth(t);
        for (const night of ['2026-12-01T00:15', '2026-12-20T00:15', '2027-01-01T00:10']) {
            tenant.failAt('change', DOWN());
            assert.deepEqual(await tenant.run(at(night)), { applied: 0 });
        }

        assert.deepEqual(await movesAt(tenant, at('2027-01-01T00:20')), NONE_MOVED);
        assert.deepEqual(await tenant.run(THE_FIFTH), { applied: 1 });
        assert.deepEqual(await movesAt(tenant, at('2027-01-05T00:20')), ONE_MOVED);

        assert.deepEqual(recorded(tenant), [CHANGE_FAILED, MOVED]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), EACH_FROM_ITS_DATE);
    });

    test('the subscription ended in between: the move follows the change after the end', async (t) => {
        const tenant = await aTenantWithBoth(t);
        await endsOn(tenant, FEBRUARY);

        assert.deepEqual(await movesAt(tenant, at('2027-02-05T00:05')), NONE_MOVED);
        await tenant.run(at('2027-02-05T00:15'));
        assert.deepEqual(await movesAt(tenant, at('2027-02-05T00:20')), ONE_MOVED);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [490, 49, 52, 0]);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a tenant who acts before either is made', () => {
    test('changes the plan: both are made, and the page asks again once', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(at('2027-01-05T09:00'));

        await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard-3', [MOVED]]);
        const { immediate } = await tenant.change('BUSINESS');

        assert.equal(immediate, true);
        // 52 less the 27 of 31 days left of it, and 99 less as much: 40.94 on the day.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [490, 49, 52 + 40.94, 99]);
    });

    test('comes back after the end: both are charged before the new subscription', async (t) => {
        const tenant = await aTenantWithBoth(t);
        await endsOn(tenant, FEBRUARY);
        const [, comesBack] = comesBackTo('ECO', 'MONTHLY');
        tenant.at(at('2027-02-05T10:00'));

        await comesBack(tenant);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [490, 49, 52, 29]);
    });

    test('cancels: both are made, and what then stands is cancelled', async (t) => {
        const tenant = await aTenantWithBoth(t);
        const now = at('2027-01-05T09:00');
        tenant.at(now);

        await tenant.cancels();

        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard-3', [MOVED]]);
        assert.deepEqual(tenant.account.subscription.canceledAt, now);
        assert.deepEqual((await tenant.chargedBy(MONTHS)).slice(0, 3), [490, 49, 52]);
    });

    test('cancels while the change cannot be made: the move goes on waiting', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(at('2027-01-05T09:00'));
        tenant.failAt('change', DOWN());

        await tenant.cancels();

        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard', [CHANGE_FAILED]]);
    });

    test('changes the plan while the change fails: refused, and the move is not made ahead of it', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(at('2027-01-05T09:00'));
        tenant.failAt('change', DOWN());

        await assert.rejects(
            tenant.change('BUSINESS'),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
        );

        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard', [CHANGE_FAILED]]);
    });

    // The year they chose from December is never made, and what they ask for
    // now takes its place: left waiting, nobody would charge January.
    describe('and whose change no run can make', () => {
        const aTenantWhoseChangeFails = async (t, options) => {
            const tenant = await aTenantWithBoth(t, {
                cycle: 'MONTHLY',
                into: 'YEARLY',
                names: namesItOtherwise,
                ...options,
            });
            for (const month of [DECEMBER, JANUARY]) {
                tenant.at(month);
                await tenant.account.renew(month);
            }
            tenant.at(at('2027-01-05T09:00'));
            return tenant;
        };

        test('changes the plan: the move is made without it', async (t) => {
            const tenant = await aTenantWhoseChangeFails(t);

            await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));
            await tenant.change('BUSINESS');

            assert.deepEqual(recorded(tenant), [DISAGREES, MOVED]);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [0, 49, 52 + 40.94, 99]);
        });

        const toldOfAWithdrawal = async (t, withdrawn) =>
            endsAtOnceUnder(await aTenantWhoseChangeFails(t, { addOns: [WAREHOUSE] }), withdrawn);

        test('ends the subscription at once: the move is made without it, and January charged', async (t) => {
            const tenant = await toldOfAWithdrawal(t, { featureKey: 'EXPORT' });

            await assert.rejects(tenant.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
            assert.equal(isBoundTo(tenant), 'pv-standard-3');
            await tenant.endsIt();

            const january = tenant.account.ledger.rows
                .filter(({ source, periodStart }) => source === 'plan' && periodStart >= JANUARY)
                .map(({ amountNet }) => Number(amountNet));
            assert.deepEqual(january, [52, -45.29]);
        });

        test('ends an add-on alone at once, which leaves the change due: the move goes on waiting', async (t) => {
            const tenant = await toldOfAWithdrawal(t, { featureKey: 'WAREHOUSE', endsAddOn: true });

            await tenant.endsIt();

            assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard', [DISAGREES]]);
        });
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a move that has no change to wait for', () => {
    const assertItMoves = async (t, options, now = THE_FIFTH) => {
        const tenant = await aTenantWithBoth(t, options);
        assert.deepEqual(await movesAt(tenant, now), ONE_MOVED);
        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-standard-3', [MOVED]]);
        return tenant;
    };

    for (const { what, ...options } of [
        { what: 'nothing makes scheduled changes', scheduledChangesAreMade: false },
        { what: 'the application does not name the change', names: () => [] },
        { what: 'the change is of the same day', due: JANUARY },
        { what: 'the change is of the day after', due: utc('2027-01-02') },
        {
            what: 'the subscription is in a trial',
            subscription: { status: 'TRIAL', trialEndsAt: FEBRUARY },
            charged: false,
        },
    ]) {
        test(`where ${what}`, (t) => assertItMoves(t, options));
    }

    test('where a cancellation settles the change', async (t) => {
        const tenant = await aTenantWithBoth(t, { cycle: 'MONTHLY', into: 'YEARLY' });
        await endsOn(tenant, utc('2027-03-01'));

        assert.deepEqual(await movesAt(tenant, THE_FIFTH), ONE_MOVED);
    });

    test('a change of the millisecond before is waited for', async (t) => {
        const tenant = await aTenantWithBoth(t, { due: new Date(JANUARY.getTime() - 1) });

        assert.deepEqual(await movesAt(tenant, THE_FIFTH), NONE_MOVED);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('the application’s query in the run of the moves', () => {
    const counted = (answer = (found) => found) => {
        const calls = [];
        return { calls, names: (found, now) => (calls.push(now), answer(found)) };
    };

    test('is asked where a change comes before the move, and else not', async (t) => {
        for (const [due, asked] of [
            [DECEMBER, [THE_FIFTH]],
            [JANUARY, []],
        ]) {
            const { calls, names } = counted();
            await movesAt(await aTenantWithBoth(t, { due, names }), THE_FIFTH);
            assert.deepEqual(calls, asked);
            t.mock.timers.reset();
        }
    });

    test('that throws fails the move, which is not made at a price nobody checked', async (t) => {
        const { names } = counted(() => {
            throw DOWN();
        });
        const tenant = await aTenantWithBoth(t, { names });

        assert.deepEqual(await movesAt(tenant, THE_FIFTH), { moved: 0, failed: 1 });

        assert.deepEqual(
            [isBoundTo(tenant), recorded(tenant)],
            ['pv-standard', [['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'failed']]],
        );
    });
});
