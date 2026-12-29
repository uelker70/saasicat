// The contract an activation still owes, written while two come for it at the
// same moment — against PostgreSQL, through this adapter. The platform is
// composed over this adapter's bundle, as an application starts it.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import pg from 'pg';

import { prismaPersistence } from '../../dist/index.js';
import { emptied } from '../../../nest/tests/helpers/a-trial-in-the-database.js';
import {
    AN_ACTIVATION_FAILS_AS,
    assertABookingFollowsTheContractOfARun,
    assertACancellationEndsTheContractOfARun,
    assertARunFollowsTheEndOfTheOneBefore,
    assertARunLeavesTheContractOfABooking,
    assertItTakesThePlaceOfOneEndedSince,
    assertNeitherStandsWithoutTheOther,
    assertTheActivationReplacesTheContractOfARun,
    assertTwoRunsWriteItOnce,
} from '../../../nest/tests/helpers/an-activations-contract-beside-another.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PrismaClient = generatedPrismaClient('an-activations-contract-beside-another');
const prisma = new PrismaClient();
const pool = new pg.Pool({ connectionString: testDatabaseUrl() });
await rebuildFromReferenceSchema(prisma);
after(() => Promise.all([prisma.$disconnect(), pool.end()]));

const installation = { persistence: prismaPersistence({ client: prisma }), pool };

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('the contract an activation still owes, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('two runs at once: the second waits, and one contract is written, from the activation', (t) =>
        assertTwoRunsWriteItOnce(t, installation));

    test('a run beside a booking: the booking waits, and its contract follows', (t) =>
        assertABookingFollowsTheContractOfARun(t, installation));

    test('a booking beside a run: refused once, and the run writes no second contract', (t) =>
        assertARunLeavesTheContractOfABooking(t, installation));

    test('a run beside a cancellation: the cancellation waits, and ends the contract', (t) =>
        assertACancellationEndsTheContractOfARun(t, installation));

    test('the contract before it ended with the subscription: the one due takes its place from its own day', (t) =>
        assertItTakesThePlaceOfOneEndedSince(t, installation));

    test('a run beside that end: the run waits, and takes the place of the one that ended', (t) =>
        assertARunFollowsTheEndOfTheOneBefore(t, installation));

    test('a run before the add-on of the activation: its own contract takes the place of that one', (t) =>
        assertTheActivationReplacesTheContractOfARun(t, installation));

    for (const how of AN_ACTIVATION_FAILS_AS) {
        test(`an activation leaves no record of a contract where ${how}`, (t) =>
            assertNeitherStandsWithoutTheOther(t, installation, how));
    }
});
