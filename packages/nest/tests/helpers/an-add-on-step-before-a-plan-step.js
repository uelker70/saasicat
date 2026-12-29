// A step of an add-on and, a month later, one of the plan that includes it,
// neither of them made in time, by the platform an application starts: the run
// of the plan, the first to come, makes the add-on's step before its own, and a
// run of the add-ons beside it makes none a second time. That each contract
// stands once, with its charges, and who waits for whom, is read from the rows,
// so these run over both shipped adapters against PostgreSQL in theirs, on the
// tenant of `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD and 10 for the calendar from 16 November. The
// calendar runs on version 2 at 12 from 16 December, and the plan at 99 from
// 16 January, version 2 of BUSINESS, holds it. The jobs come on 20 January.

import assert from 'node:assert/strict';

import {
    PendingPlanMaterializationService,
    RetirementMoveService,
} from '../../dist/billing/index.js';
import { renewedAt } from './a-due-change-made-late.js';
import { aPaidMonth, assertAccountHolds, monthOf } from './a-plan-change-beside-another.js';
import {
    CALENDAR_2,
    TENANT,
    bookingOf,
    contractsOf,
    day,
    planOnSale,
    secondWaitsForFirst,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { WAYS as ADD_ON_STEPS, nextMonthOf, recorded } from './an-add-on-step-beside-another.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { toldOfTheRetirement } from './an-early-switch-beside-another.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const BUSINESS_2 = {
    ...BUSINESS,
    id: 'pv-business-2',
    version: 2,
    features: [...BUSINESS.features, 'CALENDAR'],
    monthlyNet: 99,
    yearlyNet: 990,
};
const ON_BUSINESS_FROM = '2027-01-16';
const MADE_ON = utc('2027-01-20');

/** The step of the plan: what has it due on 16 January, its run, what that counts, and what it leaves in the audit log, where a change made is no entry. */
const PLAN_STEPS = {
    change: {
        options: { makesScheduledChanges: true },
        due: ({ pool }) =>
            pool.query(
                `UPDATE "subscriptions" SET "pendingPlan" = $2, "pendingBillingCycle" = 'MONTHLY',
                 "pendingChangeVersionId" = $3, "pendingEffectiveAt" = $4 WHERE "tenantId" = $1`,
                [TENANT, BUSINESS_2.key, BUSINESS_2.id, utc(ON_BUSINESS_FROM).toISOString()],
            ),
        run: (world) =>
            world.provided(PendingPlanMaterializationService).materializeDuePlanChanges(new Date()),
        made: { applied: 1 },
        audited: [],
    },
    move: {
        options: {},
        due: (world) =>
            toldOfTheRetirement(world, {
                retired: STANDARD,
                replacement: BUSINESS_2,
                on: utc(ON_BUSINESS_FROM),
            }),
        run: (world) => world.provided(RetirementMoveService).moveDue(new Date()),
        made: { moved: 1, failed: 0 },
        audited: ['PLAN_VERSION_RETIREMENT_MOVE'],
    },
};

/** The tenant with both due: `planStep` of `PLAN_STEPS`, and `addOnStep`, a way of `an-add-on-step-beside-another.js`. */
async function bothDue(t, installation, { planStep, addOnStep }) {
    const { options, due, run } = PLAN_STEPS[planStep];
    const world = await aPaidMonth(t, installation, [CALENDAR], {
        retiresVersions: true,
        ...options,
    });
    await planOnSale(world.pool, BUSINESS_2);
    await ADD_ON_STEPS[addOnStep].due(world);
    await due(world);
    t.mock.timers.setTime(MADE_ON.getTime());
    return {
        ...world,
        makesThePlans: () => run(world),
        makesTheAddOns: () => ADD_ON_STEPS[addOnStep].run(world),
        aSecondLater: () => t.mock.timers.setTime(MADE_ON.getTime() + 1_000),
    };
}

/** That each step was made once and in the order of its date: December's calendar at 12, and 99 from January. */
async function assertEachMadeOnce(world, { planStep, addOnStep }) {
    const [{ planVersionId, pendingPlan }] = await world.rows('subscriptions', TENANT);
    assert.deepEqual([planVersionId, pendingPlan], [BUSINESS_2.id, null]);
    const [booking] = await world.rows('subscription_bundles', TENANT);
    assert.deepEqual(
        [booking.id, booking.bundleVersionId, booking.pendingBundleVersionId],
        [bookingOf(CALENDAR), CALENDAR_2.id, null],
    );
    assert.equal(day(booking.canceledEffectiveAt), ON_BUSINESS_FROM);

    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ names }) => names.filter(([id]) => id !== null)),
        [[[BUSINESS_2.id, 99]]],
    );
    assert.deepEqual(await recorded(world, addOnStep), [[ADD_ON_STEPS[addOnStep].action, null]]);
    const audited = (await world.rows('audit_logs', TENANT)).map(({ action }) => action);
    assert.deepEqual(
        audited.filter((action) => /^(PLAN_VERSION_RETIREMENT|SCHEDULED_PLAN)/.test(action)),
        PLAN_STEPS[planStep].audited,
    );

    await renewedAt(world, new Date());
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', CALENDAR_2),
        ['plan', 99, ON_BUSINESS_FROM, '2027-02-16'],
    ]);
}

/** The run of the plan comes first, makes both, and leaves the run of the add-ons nothing. */
export async function assertThePlansRunMakesTheAddOnsStepFirst(t, installation, steps) {
    const world = await bothDue(t, installation, steps);

    assert.deepEqual(await world.makesThePlans(), PLAN_STEPS[steps.planStep].made);
    world.aSecondLater();
    const left = Object.values(await world.makesTheAddOns());

    assert.deepEqual(left, [0, 0]);
    await assertEachMadeOnce(world, steps);
}

/**
 * Both runs at one moment, `first` stopped at the contract it writes for the
 * add-on's step while the other waits for the subscription: the one that waited
 * finds that step made, and the plan's is made by its own run.
 */
export async function assertTwoRunsMakeEachStepOnce(t, installation, { first, ...steps }) {
    const world = await bothDue(t, installation, steps);
    const runs = { plan: world.makesThePlans, addOns: world.makesTheAddOns };
    const { [first]: comesFirst, ...others } = runs;
    const [comesSecond] = Object.values(others);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        comesFirst,
        comesSecond,
    );
    await Promise.all([valueOf(earlier), valueOf(later)]);
    world.aSecondLater();
    // What waited for a step of the other run is made by the next one.
    await world.makesThePlans();
    await world.makesTheAddOns();

    await assertEachMadeOnce(world, steps);
}
