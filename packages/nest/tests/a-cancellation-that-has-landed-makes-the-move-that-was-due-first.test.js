// A tenant on STANDARD at 49 a month whose version is replaced by one at 52
// from 1 December, 14:00, when their second month begins. No run made that move.
// Without a notice period, a cancellation declared within the day after a month
// ended lands on that end, some hours back: the move is made first, for a run
// may find no contract to make it under afterwards, and nobody would charge
// December. Any other cancellation leaves the move to its run.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { SIGNING, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { byMonth } from './helpers/a-choice-beside-a-due-change.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { addOn } from './helpers/covered-add-ons.js';
import { DMS, DMS_10, DMS_20 } from './helpers/steps-due-by-date.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const STARTED = at('2026-11-01T14:00');
const RETIRED_FROM = at('2026-12-01T14:00');
const MONTH_ENDS = at('2027-01-01T14:00');
const NEXT_END = at('2027-02-01T14:00');
const AN_HOUR_LATER = at('2027-01-01T15:00');
const HALF_AN_HOUR_LATER = at('2027-01-01T14:30');
const MOVED = 'PLAN_VERSION_RETIREMENT_MOVE';
const MOVE_FAILED = 'PLAN_VERSION_RETIREMENT_MOVE_FAILED';
const DOWN = () => new Error('the store is down');
/** 15 a month, held whole by a plan with DMS once Planner is booked beside it. */
const OFFICE = addOn('bv-office', 'Office', ['DMS', 'CALENDAR'], 15);
const PLANNER = addOn('bv-planner', 'Planner', ['CALENDAR', 'PLAN'], 10);

const actionsOf = ({ audited }) => audited.map(({ action }) => action);
const endOf = ({ account }) => account.subscription.canceledEffectiveAt;

/** What the plan is charged for the months from November on, null where nothing is. */
const planChargedBy = ({ account }) =>
    ['2026-11', '2026-12', '2027-01'].map((month) => {
        const row = account.ledger.rows.find(
            ({ source, periodStart }) =>
                source === 'plan' && periodStart.toISOString().startsWith(month),
        );
        return row ? Number(row.amountNet) : null;
    });

/** Every contract, as the version it bills and the days it holds. */
const contractsOf = ({ account }) =>
    [...account.contracts.byId.values()].map(({ lineItems, effectiveFrom, effectiveUntil }) => [
        lineItems[0].sourceVersionId,
        effectiveFrom.toISOString(),
        effectiveUntil?.toISOString() ?? null,
    ]);

const agreesToNoNotice = ({ account }) => {
    for (const contract of account.contracts.byId.values()) contract.cancellationNoticeDays = 0;
};

/**
 * That tenant, told of the move for `retiredFrom` — of none where it is null —,
 * December opened by the renewal unless `isRenewed` is false. `cancelsAt`
 * declares the cancellation at that moment, for the day the page then names.
 */
async function aTenantNotMoved(
    t,
    {
        retiredFrom = RETIRED_FROM,
        replacement = 'pv-standard-3',
        isRenewed = true,
        ...options
    } = {},
) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, startedAt: STARTED, ...options });
    if (retiredFrom) {
        await tenant.tellsOfTheRetirement('pv-standard', replacement, retiredFrom);
    }
    if (isRenewed) {
        tenant.at(at('2026-12-01T15:00'));
        await tenant.account.renew(new Date());
    }
    return {
        ...tenant,
        async cancelsAt(moment) {
            tenant.at(moment);
            agreesToNoNotice(tenant);
            const shown = await tenant.wouldCancelTo();
            const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());
            assert.deepEqual(canceledEffectiveAt, shown, 'it lands on the day the page named');
        },
        /** The jobs of 5 January: the moves, and the renewal that charges what they priced. */
        async runsTheJobs() {
            tenant.at(at('2027-01-05T00:15'));
            const run = await tenant.runsTheMoves(new Date());
            await tenant.account.renew(new Date());
            return run;
        },
    };
}

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('a cancellation while a retirement’s move is due and not made', () => {
    for (const { when, moment, lands = MONTH_ENDS, makesTheMove, charged = [49, 52, null] } of [
        {
            when: 'a millisecond before the month ends: the run makes the move',
            moment: new Date(MONTH_ENDS.getTime() - 1),
            makesTheMove: false,
        },
        { when: 'as the month ends: it makes the move', moment: MONTH_ENDS, makesTheMove: true },
        {
            when: 'an hour after the month ended: it makes the move',
            moment: AN_HOUR_LATER,
            makesTheMove: true,
        },
        {
            when: 'the day after, when the next month runs: the run makes the move',
            moment: at('2027-01-02T15:00'),
            lands: NEXT_END,
            makesTheMove: false,
            charged: [49, 52, 52],
        },
    ]) {
        test(`${when}, and December costs 52`, async (t) => {
            const tenant = await aTenantNotMoved(t);

            await tenant.cancelsAt(moment);

            assert.deepEqual(endOf(tenant), lands);
            assert.deepEqual(actionsOf(tenant), makesTheMove ? [MOVED] : []);
            assert.deepEqual(await tenant.runsTheJobs(), {
                moved: makesTheMove ? 0 : 1,
                failed: 0,
            });
            assert.deepEqual(actionsOf(tenant), [MOVED]);
            assert.deepEqual(planChargedBy(tenant), charged);
            // The same whoever made the move, within the subscription that ended.
            if (lands === MONTH_ENDS) {
                assert.deepEqual(contractsOf(tenant).at(-1), [
                    'pv-standard-3',
                    '2026-12-01T14:00:00.000Z',
                    MONTH_ENDS.toISOString(),
                ]);
            }
        });
    }
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('December costs 52 where a cancellation has landed as it is declared', () => {
    test('and no renewal had opened December', async (t) => {
        const tenant = await aTenantNotMoved(t, { isRenewed: false });

        await tenant.cancelsAt(AN_HOUR_LATER);
        await tenant.runsTheJobs();

        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });

    test('and the account fails at that moment: the next run charges it', async (t) => {
        const tenant = await aTenantNotMoved(t);
        const fails = t.mock.method(tenant.ports.charges, 'recordDueCharges', async () => {
            throw DOWN();
        });

        await tenant.cancelsAt(AN_HOUR_LATER);
        assert.ok(fails.mock.callCount() > 0, 'premise: the account was asked');
        fails.mock.restore();
        await tenant.runsTheJobs();

        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });

    for (const [what, options, does, lands] of [
        ['an add-on was booked', {}, (tenant) => tenant.booksPastWhatIsDue(SIGNING), AN_HOUR_LATER],
        [
            'an add-on was cancelled',
            { addOns: [WAREHOUSE] },
            (tenant) => tenant.endsAddOn(WAREHOUSE),
            MONTH_ENDS,
        ],
    ]) {
        test(`and ${what} since the month ended`, async (t) => {
            const tenant = await aTenantNotMoved(t, options);
            tenant.at(HALF_AN_HOUR_LATER);
            agreesToNoNotice(tenant);
            await does(tenant);

            await tenant.cancelsAt(AN_HOUR_LATER);
            await tenant.runsTheJobs();

            assert.deepEqual(endOf(tenant), lands);
            assert.deepEqual(actionsOf(tenant), [MOVED]);
            assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
        });
    }

    test('and a change to ECO was scheduled for that end, which it settles', async (t) => {
        const tenant = await aTenantNotMoved(t);
        tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: MONTH_ENDS });

        await tenant.cancelsAt(AN_HOUR_LATER);
        await tenant.runsTheJobs();

        assert.deepEqual(
            [endOf(tenant), tenant.account.subscription.plan],
            [MONTH_ENDS, 'STANDARD'],
        );
        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });

    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    test('and Planner was booked since a change to ECO, which it settles: no add-on ends', async (t) => {
        const tenant = await aTenantNotMoved(t, {
            replacement: 'pv-standard-5',
            addOns: [OFFICE],
            alsoSold: [OFFICE, PLANNER],
        });
        tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: MONTH_ENDS });
        tenant.at(HALF_AN_HOUR_LATER);
        await tenant.booksPastWhatIsDue(PLANNER);

        await tenant.cancelsAt(AN_HOUR_LATER);
        await tenant.runsTheJobs();

        const { plan, planVersion } = tenant.account.subscription;
        assert.deepEqual([endOf(tenant), plan], [MONTH_ENDS, 'STANDARD']);
        assert.equal(planVersion.id, 'pv-standard-5');
        assert.equal(tenant.bookingOn(OFFICE).canceledAt, null);
        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });

    test('and it is declared twice at once: one move, and one charge', async (t) => {
        const tenant = await aTenantNotMoved(t);
        tenant.at(AN_HOUR_LATER);
        agreesToNoNotice(tenant);

        await Promise.all([tenant.cancels(), tenant.cancels()]);
        await tenant.runsTheJobs();

        assert.deepEqual(endOf(tenant), MONTH_ENDS);
        assert.deepEqual(actionsOf(tenant), [MOVED]);
        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });

    for (const [which, order] of [
        ['the run first', (tenant) => [tenant.runsTheMoves(new Date()), tenant.cancels()]],
        ['the tenant first', (tenant) => [tenant.cancels(), tenant.runsTheMoves(new Date())]],
    ]) {
        test(`and the run of the moves comes at that moment, ${which}`, async (t) => {
            const tenant = await aTenantNotMoved(t);
            tenant.at(AN_HOUR_LATER);
            agreesToNoNotice(tenant);

            await Promise.all(order(tenant));
            await tenant.runsTheJobs();

            assert.deepEqual(endOf(tenant), MONTH_ENDS);
            assert.deepEqual(actionsOf(tenant), [MOVED]);
            assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
        });
    }

    test('and only the second declaration ends the contract: a run makes the move', async (t) => {
        const tenant = await aTenantNotMoved(t);
        Object.assign(tenant.account.subscription, {
            canceledAt: AN_HOUR_LATER,
            canceledEffectiveAt: MONTH_ENDS,
        });
        tenant.at(at('2027-01-01T15:01'));

        await tenant.cancels();
        await tenant.runsTheJobs();

        assert.deepEqual(actionsOf(tenant), [MOVED]);
        assert.equal(contractsOf(tenant).at(-1)[2], MONTH_ENDS.toISOString());
        assert.deepEqual(planChargedBy(tenant), [49, 52, null]);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a cancellation that has landed as it is declared', () => {
    // Declared as the month ends, it ends the subscription at once and leaves a
    // run no contract to succeed (`SC-CANC-045`).
    for (const { when, moment, moved, december } of [
        {
            when: 'an hour after the month ended: a run makes it later, and December costs 52',
            moment: AN_HOUR_LATER,
            moved: { moved: 1, failed: 0 },
            december: 52,
        },
        {
            when: 'as the month ends: no run can make it, and December costs what it did before',
            moment: MONTH_ENDS,
            moved: { moved: 0, failed: 1 },
            december: 49,
        },
    ]) {
        test(`is not held up by a move that cannot be made, ${when}`, async (t) => {
            const tenant = await aTenantNotMoved(t);
            tenant.beforeAMoveLocks(() => {
                throw DOWN();
            });

            await tenant.cancelsAt(moment);
            tenant.beforeAMoveLocks(null);

            assert.deepEqual(endOf(tenant), MONTH_ENDS);
            assert.deepEqual(actionsOf(tenant), [MOVE_FAILED]);
            assert.deepEqual(await tenant.runsTheJobs(), moved);
            assert.deepEqual(planChargedBy(tenant), [49, december, null]);
        });
    }

    test('makes no move told for the very end', async (t) => {
        const tenant = await aTenantNotMoved(t, { retiredFrom: MONTH_ENDS });

        await tenant.cancelsAt(AN_HOUR_LATER);

        assert.deepEqual(await tenant.runsTheJobs(), { moved: 0, failed: 0 });
        assert.deepEqual([endOf(tenant), actionsOf(tenant)], [MONTH_ENDS, []]);
        assert.deepEqual(planChargedBy(tenant), [49, 49, null]);
    });

    test('changes nothing where no version was retired', async (t) => {
        const tenant = await aTenantNotMoved(t, { retiredFrom: null });

        await tenant.cancelsAt(AN_HOUR_LATER);
        await tenant.runsTheJobs();

        assert.deepEqual([endOf(tenant), actionsOf(tenant)], [MONTH_ENDS, []]);
        assert.deepEqual(planChargedBy(tenant), [49, 49, null]);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
test('a move and a later change are both due as the tenant cancels: made by their dates, asked once', async (t) => {
    const tenant = await aTenantNotMoved(t, { retiredFrom: at('2026-11-15T14:00') });
    tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: RETIRED_FROM });

    await tenant.cancelsAt(AN_HOUR_LATER);

    const versions = contractsOf(tenant).map(([version]) => version);
    assert.deepEqual(versions, ['pv-standard', 'pv-standard-3', 'pv-eco']);
    assert.deepEqual(actionsOf(tenant)[0], MOVED);
    await tenant.runsTheJobs();
    // The change opens the month that runs, as a renewal does, and the
    // cancellation then ends that one, as the page named.
    assert.deepEqual([endOf(tenant), planChargedBy(tenant)], [NEXT_END, [49, 29, 29]]);
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a step due on an add-on where a cancellation has landed as it is declared', () => {
    for (const [step, makesItDue, price] of [
        [
            'its switch to 10',
            (tenant) =>
                Object.assign(tenant.bookingOn(DMS), {
                    pendingBundleVersionId: DMS_10.id,
                    pendingVersionEffectiveAt: RETIRED_FROM,
                    pendingAgreement: null,
                }),
            10,
        ],
        ['its move to 20', (tenant) => tenant.tellsOfTheAddOns(DMS, DMS_20, RETIRED_FROM), 20],
    ]) {
        test(`${step} is made first, and December costs ${49 + price}`, async (t) => {
            const tenant = await aTenantNotMoved(t, {
                retiredFrom: null,
                addOns: [DMS],
                alsoSold: [DMS_10, DMS_20],
                isRenewed: false,
            });
            await makesItDue(tenant);

            await tenant.cancelsAt(AN_HOUR_LATER);

            assert.equal(actionsOf(tenant).length, 1, 'premise: the cancellation made it');
            tenant.at(at('2027-01-05T00:15'));
            await tenant.account.renew(new Date());
            const months = byMonth(tenant, ['2026-11', '2026-12', '2027-01']);
            assert.deepEqual([endOf(tenant), months], [MONTH_ENDS, [64, 49 + price, 0]]);
        });
    }
});
