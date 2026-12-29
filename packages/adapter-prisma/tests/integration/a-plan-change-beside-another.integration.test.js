// A plan changed at once, or by the early switch to a retired version's
// replacement, or moved onto it on its date, an add-on ended at once, and one
// moved so or to the version taken for the end of its term, beside another
// change, a booking, a run that charges the account, a late renewal, a promo
// code redeemed and the join of its subscriber, and one the database fails
// halfway through or as it commits — against PostgreSQL, through this adapter.
// The platform is composed over this adapter's bundle, as an application starts
// it.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import pg from 'pg';

import { prismaPersistence } from '../../dist/index.js';
import {
    assertABookingTheNewPlanIncludesIsRefused,
    assertABookingWaitsForTheChange,
    assertAChargeGoesOnBesideTheChange,
    assertACancellationSeesAMonthChargedMeanwhile,
    assertACancelledAddOnEndsWithTheMonthOpenedMeanwhile,
    assertAChangeChargesNothingPastAnEndDeclared,
    assertAChangeIntoAYearMovesItsAddOnsOn,
    assertACodeRedeemedBesideTheWriteIsNotNamed,
    assertACodeRedeemedMeanwhileRefusesTheChange,
    assertAFailedCommitLeavesThePlan,
    assertAFailedWriteLeavesThePlan,
    assertAJoinWaitsForTheChange,
    assertAnUpgradeChargesTheAddOnItEnds,
    assertARenewalMeanwhileRefusesAChangeIntoAYear,
    assertARenewalMeanwhileRefusesAnUpgrade,
    assertASecondChangeIsRefused,
    assertTheChangeFollowsAJoinMadeMeanwhile,
    assertTheChangeWaitsForABooking,
    assertTheChangeWaitsForACharge,
    assertTheChangeWaitsForAJoin,
} from '../../../nest/tests/helpers/a-plan-change-beside-another.js';
import {
    assertABookingWaitsForTheMove,
    assertACancellationBesideTheRunIsChargedOnce,
    assertADeletionChargesWhatWaited,
    assertAFailedMoveLeavesThePlan,
    assertAMoveAfterTheEndIsCharged,
    assertASecondRunMovesNothing,
    assertAnAddOnCostsTheReplacementsPrice,
    assertTheAccountBesideTheRunChargesOnce,
    assertTheMoveFollowsABooking,
} from '../../../nest/tests/helpers/a-retirements-move-beside-another.js';
import { IN_PLACE_OF_A_MOVE } from '../../../nest/tests/helpers/a-plan-change-in-place-of-a-move.js';
import { emptied } from '../../../nest/tests/helpers/a-trial-in-the-database.js';
import {
    WAYS as WAYS_OF_AN_ADD_ON_STEP,
    assertABookingWaitsForAnAddOnStep,
    assertAFailedAddOnStepLeavesTheVersion,
    assertAnAddOnStepFollowsABooking,
} from '../../../nest/tests/helpers/an-add-on-step-beside-another.js';
import {
    WAYS as WAYS_OF_AN_ADD_ON_SWITCH,
    assertABookingWaitsForAnAddOnSwitch,
    assertAFailedAddOnSwitchLeavesTheVersion,
    assertAnAddOnSwitchWaitsForABooking,
} from '../../../nest/tests/helpers/an-add-on-switch-beside-another.js';
import {
    assertABookingWaitsForTheSwitch,
    assertAChargeGoesOnBesideALateSwitch,
    assertAFailedSwitchLeavesThePlan,
    assertALateSwitchChargesTheAddOnItEnds,
    assertALateSwitchWaitsForACharge,
    assertARenewalMeanwhileRefusesALateSwitch,
    assertASecondSwitchIsRefused,
    assertASwitchHoldsThePriceOfEachAddOn,
    assertTheSwitchWaitsForABooking,
} from '../../../nest/tests/helpers/an-early-switch-beside-another.js';
import { CASES as MORE_BESIDE_AN_ADD_ON_STEP } from '../../../nest/tests/helpers/more-beside-an-add-on-step.js';
import {
    WRITES as WRITES_OF_THE_SUBSCRIPTIONS_END,
    assertABookingWaitsForTheEnd as assertABookingWaitsForTheEndOfTheSubscription,
    assertAFailedCommitLeavesTheSubscription,
    assertAFailedWriteLeavesTheSubscription,
    assertARunBesideTheEndChargesOnce,
    assertARunLeavesTheContractOfAReturn,
    assertASecondEndIsRefused as assertASecondEndOfTheSubscriptionIsRefused,
    assertTheEndWaitsForABooking as assertTheEndOfTheSubscriptionWaitsForABooking,
    assertTheRunEndsAContractLeftOpen,
} from '../../../nest/tests/helpers/a-subscription-end-at-once-beside-another.js';
import {
    WRITES as WRITES_OF_AN_END,
    assertABookingWaitsForTheEnd,
    assertAFailedCommitLeavesTheAddOn,
    assertAFailedWriteLeavesTheAddOn,
    assertARunWaitsForTheEnd,
    assertASecondEndIsRefused,
    assertTheEndWaitsForABooking,
} from '../../../nest/tests/helpers/an-end-at-once-beside-another.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PrismaClient = generatedPrismaClient('a-plan-change-beside-another');
const prisma = new PrismaClient();
const pool = new pg.Pool({ connectionString: testDatabaseUrl() });
await rebuildFromReferenceSchema(prisma);
after(() => Promise.all([prisma.$disconnect(), pool.end()]));

const installation = { persistence: prismaPersistence({ client: prisma }), pool };

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a plan change written whole or not at all, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('a contract the database refuses, the one before it superseded: nothing stands, and the next change is whole', (t) =>
        assertAFailedWriteLeavesThePlan(t, installation, 'contract_line_items'));

    test('a commit the database refuses, everything written: nothing stands, and the next change is whole', (t) =>
        assertAFailedCommitLeavesThePlan(t, installation));
});

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a plan change beside another request of its tenant, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('two at once: one is made and charged once, the other waits and is refused as changed', (t) =>
        assertASecondChangeIsRefused(t, installation));

    test('the change first: an add-on booked waits, and joins the contract of the new plan', (t) =>
        assertABookingWaitsForTheChange(t, installation));

    test('the change first: an add-on the new plan includes waits, and is refused as covered', (t) =>
        assertABookingTheNewPlanIncludesIsRefused(t, installation));

    test('an add-on booked first: the change waits, and is refused as changed with nothing written', (t) =>
        assertTheChangeWaitsForABooking(t, installation));
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('the early switch to a retired version’s replacement, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('a contract the database refuses: nothing stands, and the next switch is whole', (t) =>
        assertAFailedSwitchLeavesThePlan(t, installation, 'contract'));

    test('a commit the database refuses, everything written: nothing stands, and the next switch is whole', (t) =>
        assertAFailedSwitchLeavesThePlan(t, installation, 'commit'));

    test('two at once: one is made and charged once, the other waits and is refused as changed', (t) =>
        assertASecondSwitchIsRefused(t, installation));

    test('the switch first: an add-on booked waits, and joins the contract of the replacement', (t) =>
        assertABookingWaitsForTheSwitch(t, installation));

    test('an add-on booked first: the switch waits, is refused as changed, and made again names it', (t) =>
        assertTheSwitchWaitsForABooking(t, installation));

    // @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
    test('beside two add-ons that cost more there: each keeps its price until the date, and a second run writes nothing', (t) =>
        assertASwitchHoldsThePriceOfEachAddOn(t, installation));

    // @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
    // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
    describe('made before a late renewal, ending an add-on', () => {
        test('it charges that add-on first and credits its rest, and leaves the plan to the renewal', (t) =>
            assertALateSwitchChargesTheAddOnItEnds(t, installation));

        test('a run that charges first: the switch waits for the account, and nothing is charged twice', (t) =>
            assertALateSwitchWaitsForACharge(t, installation));

        test('the switch first: a run charges beside it, without waiting and nothing twice', (t) =>
            assertAChargeGoesOnBesideALateSwitch(t, installation));

        test('a renewal in between: refused as changed, the add-on charged once, and made then', (t) =>
            assertARenewalMeanwhileRefusesALateSwitch(t, installation));
    });
});

for (const way of Object.keys(WAYS_OF_AN_ADD_ON_SWITCH)) {
    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}, for an add-on, against PostgreSQL`, () => {
        beforeEach(() => emptied(pool));

        test('a contract the database refuses: nothing stands, and the next switch is whole', (t) =>
            assertAFailedAddOnSwitchLeavesTheVersion(t, installation, way));

        test('an add-on booked first: the switch waits, is refused as changed, and made again names it', (t) =>
            assertAnAddOnSwitchWaitsForABooking(t, installation, way));

        test('the switch first: an add-on booked waits, and joins the contract of the new version', (t) =>
            assertABookingWaitsForAnAddOnSwitch(t, installation, way));
    });
}

for (const way of Object.keys(WAYS_OF_AN_ADD_ON_STEP)) {
    // @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
    // @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
    describe(`an add-on’s move on its date to ${way}, against PostgreSQL`, () => {
        beforeEach(() => emptied(pool));

        test('a contract the database refuses: nothing stands, and the next run writes the move whole', (t) =>
            assertAFailedAddOnStepLeavesTheVersion(t, installation, way));

        test('an add-on booked just before the date: the run waits, decides again, and its contract names it', (t) =>
            assertAnAddOnStepFollowsABooking(t, installation, way));

        test('the move first: an add-on booked waits, is asked again, and joins the contract of the new version', (t) =>
            assertABookingWaitsForAnAddOnStep(t, installation, way));
    });
}

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('what else meets an add-on’s move on its date, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    for (const [what, assertion] of MORE_BESIDE_AN_ADD_ON_STEP) {
        test(`beside another step of its tenant: ${what}`, (t) => assertion(t, installation));
    }
});

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once under a withdrawal, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    for (const [what, table] of Object.entries(WRITES_OF_AN_END)) {
        test(`${what} refused by the database: nothing stands, and the next end is whole`, (t) =>
            assertAFailedWriteLeavesTheAddOn(t, installation, table));
    }

    test('a commit the database refuses, everything written: nothing stands, and the next end is whole', (t) =>
        assertAFailedCommitLeavesTheAddOn(t, installation));

    test('two at once: one ends it and is credited once, the other waits and is refused as changed', (t) =>
        assertASecondEndIsRefused(t, installation));

    test('an add-on booked first: the end waits, is refused as changed, and made again leaves it in the contract', (t) =>
        assertTheEndWaitsForABooking(t, installation));

    test('the end first: an add-on booked waits, and joins the contract without the one ended', (t) =>
        assertABookingWaitsForTheEnd(t, installation));

    test('the end first: a run that charges the account waits, and the month is charged and its rest credited once', (t) =>
        assertARunWaitsForTheEnd(t, installation));
});

describe('a subscription ended at once under a withdrawal, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    // @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
    describe('its end and the record of it are one', () => {
        for (const [what, table] of Object.entries(WRITES_OF_THE_SUBSCRIPTIONS_END)) {
            test(`${what} refused by the database: nothing stands, and the next end is whole`, (t) =>
                assertAFailedWriteLeavesTheSubscription(t, installation, table));
        }

        test('a commit the database refuses, everything written: nothing stands, and the next end is whole', (t) =>
            assertAFailedCommitLeavesTheSubscription(t, installation));

        test('two at once: one ends it and is credited once, the other waits and is refused as changed', (t) =>
            assertASecondEndOfTheSubscriptionIsRefused(t, installation));

        test('an add-on booked first: the end waits, is refused as changed, and made again credits it as well', (t) =>
            assertTheEndOfTheSubscriptionWaitsForABooking(t, installation));

        test('the end first: an add-on booked waits, and is refused', (t) =>
            assertABookingWaitsForTheEndOfTheSubscription(t, installation));

        test('a run that charges the account beside it: the month is charged and its rest credited once', (t) =>
            assertARunBesideTheEndChargesOnce(t, installation));
    });

    // @requirement SC-CANC-046 — A contract left open when its subscription ended is ended by the next run
    describe('the run that records it ends a contract left open', () => {
        test('its contract the database refuses to end: the end stands, and the run that can end it records it', (t) =>
            assertTheRunEndsAContractLeftOpen(t, installation));

        test('the tenant comes back while the run records it: the run waits, and the contract of the return stays in force', (t) =>
            assertARunLeavesTheContractOfAReturn(t, installation));
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('a retirement’s move on its date, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('a contract the database refuses: nothing stands, and the next run writes the move whole', (t) =>
        assertAFailedMoveLeavesThePlan(t, installation));

    test('two runs at once: one moves and charges once, the other waits and finds nothing due', (t) =>
        assertASecondRunMovesNothing(t, installation));

    test('an add-on booked just before the date: the run waits, decides again, and its contract names it', (t) =>
        assertTheMoveFollowsABooking(t, installation));

    test('the move first: an add-on booked waits, is asked again, and joins the contract of the replacement', (t) =>
        assertABookingWaitsForTheMove(t, installation));

    // @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
    test('a run after the subscription ended: the last month is charged at the replacement, once', (t) =>
        assertAMoveAfterTheEndIsCharged(t, installation));

    // @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
    test('two renewals before the run: an add-on costs what it costs beside the replacement', (t) =>
        assertAnAddOnCostsTheReplacementsPrice(t, installation));

    // @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
    test('the account charged at the moment of the run: each month once, and at that price', (t) =>
        assertTheAccountBesideTheRunChargesOnce(t, installation));

    // @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
    test('a deletion while the move is due: each month since costs the lower price, of the plan and the add-on', (t) =>
        assertADeletionChargesWhatWaited(t, installation));

    for (const order of ['the tenant first', 'the run first']) {
        // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
        // @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
        test(`a cancellation on the last day beside the run, ${order}: one move, the last month charged once`, (t) =>
            assertACancellationBesideTheRunIsChargedOnce(t, installation, order));
    }
});

// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('a plan taken in place of a retirement’s move that was due, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    for (const [what, assertion] of IN_PLACE_OF_A_MOVE) {
        test(what, (t) => assertion(t, installation));
    }
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a plan change beside a code redeemed, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('a code redeemed once the contract is composed: the change is refused, and made again names it', (t) =>
        assertACodeRedeemedMeanwhileRefusesTheChange(t, installation));

    test('a code redeemed while the change is written: neither waits, and the contract does not name it', (t) =>
        assertACodeRedeemedBesideTheWriteIsNotNamed(t, installation));
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a plan change beside what writes the account and the subscriber, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('a run charging the account first: the change waits, and both are charged once', (t) =>
        assertTheChangeWaitsForACharge(t, installation));

    test('the change first: a run charges the account beside it, and both are charged once', (t) =>
        assertAChargeGoesOnBesideTheChange(t, installation));

    test('a late renewal once the contract into a year is composed: the change is refused, the month charged once', (t) =>
        assertARenewalMeanwhileRefusesAChangeIntoAYear(t, installation));

    // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
    test('a change into a year before a late renewal: the month charged, and the add-on moved on to it', (t) =>
        assertAChangeIntoAYearMovesItsAddOnsOn(t, installation));

    // @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
    test('an upgrade before a late renewal: the add-on it ends is charged first and credited its rest', (t) =>
        assertAnUpgradeChargesTheAddOnItEnds(t, installation));

    test('a late renewal once an upgrade charged the add-on it ends: refused, and the month charged once', (t) =>
        assertARenewalMeanwhileRefusesAnUpgrade(t, installation));

    // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
    test('a month charged once a cancellation is decided: the tenant leaves with that month', (t) =>
        assertACancellationSeesAMonthChargedMeanwhile(t, installation));

    // @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
    test('a late renewal once the cancellation of an add-on is decided: refused, and asked again it ends with the month opened', (t) =>
        assertACancelledAddOnEndsWithTheMonthOpenedMeanwhile(t, installation));

    test('a cancellation first: the change waits for the account, and charges nothing past the end', (t) =>
        assertAChangeChargesNothingPastAnEndDeclared(t, installation));

    test('the change first: a join waits for its contract, and moves it', (t) =>
        assertAJoinWaitsForTheChange(t, installation));

    test('a join first: the change waits, is not written, and made again lands at the earlier subscriber', (t) =>
        assertTheChangeWaitsForAJoin(t, installation));

    test('a join made once the contract is composed: the change is written at the earlier subscriber', (t) =>
        assertTheChangeFollowsAJoinMadeMeanwhile(t, installation));
});
