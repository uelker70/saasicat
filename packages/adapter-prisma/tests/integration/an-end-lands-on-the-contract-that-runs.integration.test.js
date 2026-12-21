// A subscription's end is written into the contract that runs when it is
// written, and into none another writer replaced meanwhile (`SC-CANC-041`) —
// against PostgreSQL, through this adapter. That the end waits for a successor
// whose transaction is still open, and that the statement ending the contract
// finds it replaced then, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import { A_RUNNING_SUBSCRIPTION } from '../../../nest/tests/helpers/a-contract-ends-with-its-subscription.js';
import {
    ENDS,
    SUCCESSORS,
    SUCCESSOR_BEGINS,
    assertASuccessorBegunAfterTheEndIsEnded,
    assertAnEndThatNeverHoldsStillIsRefused,
    assertNoSuccessorOutlivesTheEndBeforeIt,
    assertTheEndWaitsForTheSuccessorBeingWritten,
    assertTheSuccessorIsEndedInItsStead,
} from '../../../nest/tests/helpers/an-end-beside-a-successor.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('an-end-lands-on-the-contract-that-runs');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

const aRunningInstallation = () => anInstallation(prisma, A_RUNNING_SUBSCRIPTION);

// @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
describe('a contract ended while a successor takes its place, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    for (const [way, replaces] of Object.entries(SUCCESSORS)) {
        for (const [when, atOnce] of Object.entries(ENDS)) {
            test(`${way} between the read and the end ${when}: the successor is ended`, async () =>
                assertTheSuccessorIsEndedInItsStead(
                    await aRunningInstallation(),
                    replaces,
                    atOnce,
                ));

            test(`${way}, its transaction open when the contract is ended ${when}: the end waits, and the successor is ended`, async () =>
                assertTheEndWaitsForTheSuccessorBeingWritten(
                    await aRunningInstallation(),
                    replaces,
                    atOnce,
                ));

            test(`${way} over a contract ended ${when} since it was read: no successor outlives the end`, async () =>
                assertNoSuccessorOutlivesTheEndBeforeIt(
                    await aRunningInstallation(),
                    replaces,
                    atOnce,
                ));
        }

        for (const [moment, later] of Object.entries(SUCCESSOR_BEGINS)) {
            test(`${way} ${moment} an end at once, before its contract is read: the successor ends as it begins`, async () =>
                assertASuccessorBegunAfterTheEndIsEnded(
                    await aRunningInstallation(),
                    replaces,
                    later,
                ));
        }
    }

    test('a successor at every attempt refuses the end, and the contracts replaced keep theirs', async () =>
        assertAnEndThatNeverHoldsStillIsRefused(await aRunningInstallation()));
});
