// A scheduled plan change made after its date — against PostgreSQL, through this
// adapter: the renewal ran first, the database refused the change at the first
// run, the tenant cancelled before any run came, or a retirement's move or a step of
// an add-on was due before it. The platform is composed over this adapter's bundle, as an
// application starts it.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import pg from 'pg';

import { prismaPersistence } from '../../dist/index.js';
import {
    assertAChoiceIsRefusedWithTheChange,
    assertACancellationMakesTheDueChangeFirst,
    assertARunThatFailedIsMadeUpFor,
    assertAnAddOnBookedSinceCountsFromItsBooking,
    assertTheRenewalMayComeFirst,
} from '../../../nest/tests/helpers/a-due-change-made-late.js';
import {
    assertACancellationMakesBoth,
    assertAChoiceIsRefusedWithTheMove,
    assertAMoveThatFailsOnTheDayHoldsNoChangeUp,
    assertAReturnMakesBoth,
    assertTheMoveWaitsForAnEarlierChange,
    assertTheRunMakesTheMoveFirst,
} from '../../../nest/tests/helpers/a-due-move-before-a-due-change.js';
import {
    assertThePlansRunMakesTheAddOnsStepFirst,
    assertTwoRunsMakeEachStepOnce,
} from '../../../nest/tests/helpers/an-add-on-step-before-a-plan-step.js';
import { emptied } from '../../../nest/tests/helpers/a-trial-in-the-database.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PrismaClient = generatedPrismaClient('a-due-change-made-late');
const prisma = new PrismaClient();
const pool = new pg.Pool({ connectionString: testDatabaseUrl() });
await rebuildFromReferenceSchema(prisma);
after(() => Promise.all([prisma.$disconnect(), pool.end()]));

const installation = { persistence: prismaPersistence({ client: prisma }), pool };

describe('a scheduled plan change made after its date, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    // @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
    test('the renewal first: the account waits, and the run charges the month at the price shown', (t) =>
        assertTheRenewalMayComeFirst(t, installation));

    // @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
    test('a run the database refused, and the next five weeks late: every month since is charged at the price shown', (t) =>
        assertARunThatFailedIsMadeUpFor(t, installation));

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    test('no run yet, and the tenant cancels: the change is made first, and the end is that of its month', (t) =>
        assertACancellationMakesTheDueChangeFirst(t, installation));

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    test('the database refuses the change as the tenant chooses another plan: refused with nothing written, and made when asked again', (t) =>
        assertAChoiceIsRefusedWithTheChange(t, installation));

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test('no run yet, and the tenant books an add-on that holds theirs: the change is made first, and theirs is credited once', (t) =>
        assertAnAddOnBookedSinceCountsFromItsBooking(t, installation));

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('a retirement’s move that was due the day before: the run makes both, and each is charged from its date', (t) =>
        assertTheRunMakesTheMoveFirst(t, installation));

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('both due, and the tenant cancels: both are made first, and the end is that of the change’s month', (t) =>
        assertACancellationMakesBoth(t, installation));

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    test('both due, and the database refuses the move as the tenant chooses a plan: refused with nothing written, and both are made when asked again', (t) =>
        assertAChoiceIsRefusedWithTheMove(t, installation));

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('both due past the end, and the tenant comes back: both are made and charged before the new subscription', (t) =>
        assertAReturnMakesBoth(t, installation));

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('a retirement’s move due after it, and its run the first to come: the move waits, and each is charged from its date', (t) =>
        assertTheMoveWaitsForAnEarlierChange(t, installation));

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('a retirement’s move due on its day that the database refuses: the change is made without it, and the month costs the replacement', (t) =>
        assertAMoveThatFailsOnTheDayHoldsNoChangeUp(t, installation));

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('the switch of an add-on due a month before the change that includes it: the run of the change makes both, each charged from its date', (t) =>
        assertThePlansRunMakesTheAddOnsStepFirst(t, installation, {
            planStep: 'change',
            addOnStep: 'the version taken for the end of the term',
        }));

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('the move of an add-on due a month before that of the plan: the run of the plans makes both, each charged from its date', (t) =>
        assertThePlansRunMakesTheAddOnsStepFirst(t, installation, {
            planStep: 'move',
            addOnStep: 'the replacement of a retired version',
        }));

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('the run of the add-ons beside that of the change: it waits, and finds its step made', (t) =>
        assertTwoRunsMakeEachStepOnce(t, installation, {
            first: 'plan',
            planStep: 'change',
            addOnStep: 'the version taken for the end of the term',
        }));

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('the run of the plans beside that of the add-ons: it waits, and each step is made once', (t) =>
        assertTwoRunsMakeEachStepOnce(t, installation, {
            first: 'addOns',
            planStep: 'move',
            addOnStep: 'the replacement of a retired version',
        }));
});
