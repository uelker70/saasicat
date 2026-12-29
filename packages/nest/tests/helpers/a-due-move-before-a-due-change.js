// A retirement's move and, a day later, a scheduled change, neither of them
// made in time, by the platform an application starts: whoever comes first, the
// run of the changes, the tenant's cancellation or its return, makes the move
// and then the change. That both contracts stand, each with its charges, is read
// from the rows, so these run over both shipped adapters against PostgreSQL in
// theirs.
//
// The tenant pays 89 for BUSINESS from 16 November, whose version is replaced by
// one at 84 from 16 December, the end of the month paid, and chose STANDARD at
// 49 from the 17th. The other way round, where only the rhythm changes and that
// before the move, the move waits for the change.

import assert from 'node:assert/strict';

import {
    PendingPlanMaterializationService,
    RetirementMoveService,
    SubscriberChargeService,
    SubscriptionEndService,
    SubscriptionReturnService,
} from '../../dist/billing/index.js';
import { assertAccountHolds } from './a-plan-change-beside-another.js';
import { renewedAt } from './a-due-change-made-late.js';
import {
    TENANT,
    aTrialInTheDatabase,
    charged,
    contractsOf,
    day,
    planOnSale,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { refusedWith } from './covered-add-ons.js';
import { toldOfTheRetirement } from './an-early-switch-beside-another.js';
import { utc } from './charge-journal.js';

const { standard: STANDARD, business: BUSINESS } = PLANS;
const BUSINESS_2 = { ...BUSINESS, id: 'pv-business-2', version: 2, monthlyNet: 84, yearlyNet: 840 };
const RETIRED_FROM = '2026-12-16';
const CHANGES_ON = '2026-12-17';
const ITS_MONTH_ENDS = '2027-01-17';
const ACTOR = { userId: 'user-1', email: null, source: 'web', context: 'tenant-billing' };

const PAID_BEFORE = ['plan', 89, '2026-11-16', RETIRED_FROM];
const PAID_ON_THE_REPLACEMENT = ['plan', 84, RETIRED_FROM, '2027-01-16'];
/** The first month at 49, which the rest of the month paid at 84 covers. */
const COVERED_BY_IT = ['plan', 0, CHANGES_ON, ITS_MONTH_ENDS];

/**
 * A tenant on BUSINESS in `billingCycle` from 16 November, told that its version
 * is replaced from the day `retiredFrom`, who chose `pendingPlan` by the month
 * from the day `changesOn`; `at(moment)` sets the clock.
 */
async function aTenantWithBoth(
    t,
    installation,
    { billingCycle = 'MONTHLY', retiredFrom, changesOn, pendingPlan },
) {
    const started = await aTrialInTheDatabase(t, installation, {
        subscription: { plan: BUSINESS.key, planVersionId: BUSINESS.id, billingCycle },
        makesScheduledChanges: true,
        retiresVersions: true,
    });
    const charges = started.provided(SubscriberChargeService);
    const world = { ...started, charge: () => charges.recordDueCharges(TENANT) };
    await world.convert();
    await planOnSale(world.pool, BUSINESS_2, utc('2026-11-17'));
    await toldOfTheRetirement(world, {
        retired: BUSINESS,
        replacement: BUSINESS_2,
        on: utc(retiredFrom),
    });
    await world.pool.query(
        `UPDATE "subscriptions" SET "pendingPlan" = $2, "pendingBillingCycle" = 'MONTHLY',
         "pendingChangeVersionId" = $3, "pendingEffectiveAt" = $4 WHERE "tenantId" = $1`,
        [TENANT, pendingPlan.key, pendingPlan.id, utc(changesOn).toISOString()],
    );
    const at = (moment) => {
        t.mock.timers.setTime(utc(moment).getTime());
        return utc(moment);
    };
    const changes = world.provided(PendingPlanMaterializationService);
    const moves = world.provided(RetirementMoveService);
    return {
        ...world,
        at,
        makesTheChanges: (moment) => changes.materializeDuePlanChanges(at(moment)),
        makesTheMoves: (moment) => moves.moveDue(at(moment)),
    };
}

/** The tenant the file is about, with both due, its renewal run and nothing made. */
async function bothDue(t, installation) {
    const world = await aTenantWithBoth(t, installation, {
        retiredFrom: RETIRED_FROM,
        changesOn: CHANGES_ON,
        pendingPlan: STANDARD,
    });
    await renewedAt(world, world.at(CHANGES_ON));
    await assertAccountHolds(world, [PAID_BEFORE]);
    return world;
}

/**
 * That both are made: on STANDARD, the move on record once beside the failures
 * of `failed`, and nothing left to a later run.
 */
async function assertBothMade(world, failed = []) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual([subscription.planVersionId, subscription.pendingPlan], [STANDARD.id, null]);
    const audited = await world.rows('audit_logs', TENANT);
    assert.deepEqual(
        audited
            .map(({ action }) => action)
            .filter((action) => /RETIREMENT_MOVE|FAILED/.test(action))
            .sort(),
        ['PLAN_VERSION_RETIREMENT_MOVE', ...failed],
    );
    assert.deepEqual(await world.provided(RetirementMoveService).moveDue(new Date()), {
        moved: 0,
        failed: 0,
    });
}

/** The run of the changes makes the move first: December is charged at 84, and 49 from January. */
export async function assertTheRunMakesTheMoveFirst(t, installation) {
    const world = await bothDue(t, installation);

    assert.deepEqual(await world.makesTheChanges(CHANGES_ON), { applied: 1 });
    await renewedAt(world, world.at(ITS_MONTH_ENDS));

    await assertBothMade(world);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ names }) => names),
        [[[STANDARD.id, 49]]],
    );
    await assertAccountHolds(world, [
        PAID_BEFORE,
        PAID_ON_THE_REPLACEMENT,
        COVERED_BY_IT,
        ['plan', 49, ITS_MONTH_ENDS, '2027-02-17'],
    ]);
}

/** The tenant cancels three days on: both are made, and it lands on the month of the change. */
export async function assertACancellationMakesBoth(t, installation) {
    const world = await bothDue(t, installation);

    await world.cancel(world.at('2026-12-20'));

    await assertBothMade(world);
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.equal(day(subscription.canceledEffectiveAt), ITS_MONTH_ENDS);
    // Both contracts were written within one moment of the clock that stands
    // still here, the second a millisecond on; the next run is later than either.
    world.at('2026-12-21');
    await world.charge();
    await assertAccountHolds(world, [PAID_BEFORE, PAID_ON_THE_REPLACEMENT, COVERED_BY_IT]);
}

/**
 * The database refuses every contract while the tenant cancels, which goes
 * through all the same. Coming back after the end makes both first, so the time
 * before it is charged as after runs on time.
 */
export async function assertAReturnMakesBoth(t, installation) {
    const world = await bothDue(t, installation);
    await withEveryRowRefused(world, 'contract_line_items', () =>
        world.cancel(world.at('2026-12-20')),
    );
    const [cancelled] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(
        [cancelled.planVersionId, day(cancelled.canceledEffectiveAt)],
        [BUSINESS.id, ITS_MONTH_ENDS],
    );
    const now = world.at('2027-01-20');
    await world.provided(SubscriptionEndService).recordEnded(now);

    await world
        .provided(SubscriptionReturnService)
        .takeOut(
            TENANT,
            { plan: STANDARD.key, billingCycle: 'MONTHLY', planVersionId: STANDARD.id },
            ACTOR,
            now,
        );

    await assertBothMade(world, [
        'PLAN_VERSION_RETIREMENT_MOVE_FAILED',
        'SCHEDULED_PLAN_CHANGE_FAILED',
    ]);
    await assertAccountHolds(world, [
        PAID_BEFORE,
        PAID_ON_THE_REPLACEMENT,
        COVERED_BY_IT,
        ['plan', 49, '2027-01-20', '2027-02-20'],
    ]);
}

/**
 * The database refuses the contract of the replacement as the tenant chooses
 * BUSINESS again: the change to STANDARD waits for that move, so the choice is
 * refused with nothing written. Asked again, both are made and charged first, as
 * after runs on time, and BUSINESS begins at once.
 */
export async function assertAChoiceIsRefusedWithTheMove(t, installation) {
    const world = await bothDue(t, installation);
    const stands = async () => [
        await world.rows('subscriptions', TENANT),
        await contractsOf(world),
        await charged(world),
    ];
    const chooses = () => {
        world.at('2026-12-20');
        return world.routes('TenantBillingController').changePlan(world.request, {
            plan: BUSINESS.key,
            billingCycle: 'MONTHLY',
            planVersionId: BUSINESS_2.id,
        });
    };
    const before = await stands();

    await withEveryRowRefused(world, 'contract_line_items', () =>
        assert.rejects(chooses(), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN')),
    );
    assert.deepEqual(await stands(), before);

    await assert.rejects(chooses(), refusedWith('SUBSCRIPTION_CHANGED'));
    await assertBothMade(world, [
        'PLAN_VERSION_RETIREMENT_MOVE_FAILED',
        'SCHEDULED_PLAN_CHANGE_FAILED',
    ]);
    await assertAccountHolds(world, [PAID_BEFORE, PAID_ON_THE_REPLACEMENT, COVERED_BY_IT]);
    assert.equal((await chooses()).immediate, true);
}

/**
 * BUSINESS paid by the year, chosen by the month from the end of that year, and
 * replaced on that very day, while the database refuses the contract of the
 * replacement: the run makes the change without the move. Made five days later,
 * the move prices the month from the same date.
 */
export async function assertAMoveThatFailsOnTheDayHoldsNoChangeUp(t, installation) {
    const yearEnds = '2027-11-16';
    const world = await aTenantWithBoth(t, installation, {
        billingCycle: 'YEARLY',
        retiredFrom: yearEnds,
        changesOn: yearEnds,
        pendingPlan: BUSINESS,
    });

    const made = await withEveryRowRefused(
        world,
        'contract_line_items',
        () => world.makesTheChanges(yearEnds),
        `"sourceVersionId" IS DISTINCT FROM '${BUSINESS_2.id}'`,
    );
    assert.deepEqual(made, { applied: 1 });
    const [{ planVersionId, billingCycle }] = await world.rows('subscriptions', TENANT);
    assert.deepEqual([planVersionId, billingCycle], [BUSINESS.id, 'MONTHLY']);

    assert.deepEqual(await world.makesTheMoves('2027-11-21'), { moved: 1, failed: 0 });
    await assertAccountHolds(world, [
        ['plan', BUSINESS.yearlyNet, '2026-11-16', yearEnds],
        ['plan', 84, yearEnds, '2027-12-16'],
    ]);
}

/**
 * BUSINESS paid by the year, chosen by the month from the end of that year, and
 * replaced a month later: the run of the moves, the first to come, leaves the
 * move until the change is made. The month in between costs 89, and 84 from the
 * date of the move.
 */
export async function assertTheMoveWaitsForAnEarlierChange(t, installation) {
    const [yearEnds, retiredFrom] = ['2027-11-16', '2027-12-16'];
    const world = await aTenantWithBoth(t, installation, {
        billingCycle: 'YEARLY',
        retiredFrom,
        changesOn: yearEnds,
        pendingPlan: BUSINESS,
    });

    assert.deepEqual(await world.makesTheMoves('2027-12-20'), { moved: 0, failed: 0 });
    assert.deepEqual(await world.makesTheChanges('2027-12-21'), { applied: 1 });
    assert.deepEqual(await world.makesTheMoves('2027-12-22'), { moved: 1, failed: 0 });

    await renewedAt(world, world.at('2027-12-23'));
    await assertAccountHolds(world, [
        ['plan', BUSINESS.yearlyNet, '2026-11-16', yearEnds],
        ['plan', 89, yearEnds, retiredFrom],
        ['plan', 84, retiredFrom, '2028-01-16'],
    ]);
}
