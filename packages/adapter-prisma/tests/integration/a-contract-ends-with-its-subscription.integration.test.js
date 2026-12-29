// A contract ends where its subscription ends, whichever way wrote the end last
// (`SC-CANC-018`) — against PostgreSQL, through this adapter. That a write of
// the subscription waits for the lock the end of its contract holds, and that
// the contract is ended on the transaction that holds it, only a database shows.
// So is that the end waits for a first contract being written, and that one whose
// write fails leaves nothing (`SC-SUB-063`).
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    A_RUNNING_SUBSCRIPTION,
    assertACancellationEndsItsContractWhereItLands,
    assertAnEndAnOperatorMovedLaterStands,
    assertAnEndAtOnceWhileTheCancellationEndsTheContract,
    assertTheCancellationWhileAnEndAtOnceEndsTheContract,
    assertTheContractIsReadAndEndedOnTheLocksTransaction,
} from '../../../nest/tests/helpers/a-contract-ends-with-its-subscription.js';
import {
    ENDS_BY_ITS_START,
    assertAFailedEndLeavesNoContract,
    assertAnEndWaitsForTheFirstContract,
    assertItEndsOnTheDayACancellationLands,
    assertItEndsWithAnEndAtOnce,
    assertNoneBesideTheContractOfAReturn,
    assertNoneForASubscriptionThatIsOver,
    assertTheSecondOfTwoSucceedsTheFirst,
} from '../../../nest/tests/helpers/a-first-contract-beside-an-end.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-contract-ends-with-its-subscription');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

const aRunningInstallation = () => anInstallation(prisma, A_RUNNING_SUBSCRIPTION);

// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('a contract ends where its subscription does, whichever end is written last, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('a cancellation ends its contract on the day it lands, and not before', async () =>
        assertACancellationEndsItsContractWhereItLands(await aRunningInstallation()));

    test('an end at once while the cancellation ends the contract waits for the lock, and the contract follows it', async () =>
        assertAnEndAtOnceWhileTheCancellationEndsTheContract(await aRunningInstallation()));

    test('the cancellation while an end at once ends the contract waits for the lock, and leaves the contract there', async () =>
        assertTheCancellationWhileAnEndAtOnceEndsTheContract(await aRunningInstallation()));

    test('an end an operator moved later through terminate stands when the cancellation ends the contract after it', async () =>
        assertAnEndAnOperatorMovedLaterStands(await aRunningInstallation()));

    // @requirement SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open
    test('the contract is read and ended on the transaction that holds the lock, and beside it nowhere', async () =>
        assertTheContractIsReadAndEndedOnTheLocksTransaction(await aRunningInstallation()));
});

// @requirement SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over
describe('a first contract and an end at the same moment, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    for (const [when, earlier] of Object.entries(ENDS_BY_ITS_START)) {
        test(`the subscription ended ${when} its start, once it was composed: none is written`, async () =>
            assertNoneForASubscriptionThatIsOver(await aRunningInstallation(), earlier));
    }

    test('the subscription ended a moment after its start: it is written with that end', async () =>
        assertItEndsWithAnEndAtOnce(await aRunningInstallation()));

    test('the subscription was cancelled for a later day once it was composed: it ends on that day', async () =>
        assertItEndsOnTheDayACancellationLands(await aRunningInstallation()));

    test('it has the lock first: the end waits, and ends it', async () =>
        assertAnEndWaitsForTheFirstContract(await aRunningInstallation()));

    test('two at once: the second waits and succeeds the first, and one runs', async () =>
        assertTheSecondOfTwoSucceedsTheFirst(await aRunningInstallation()));

    test('the tenant came back meanwhile: none is written beside the contract of the return', async () =>
        assertNoneBesideTheContractOfAReturn(await aRunningInstallation()));

    test('its end cannot be written: no contract stays', async () =>
        assertAFailedEndLeavesNoContract(await aRunningInstallation()));
});
