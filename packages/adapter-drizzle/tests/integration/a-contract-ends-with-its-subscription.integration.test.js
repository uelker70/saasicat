// A contract ends where its subscription ends, whichever way wrote the end last
// (`SC-CANC-018`) — against PostgreSQL, through this adapter. That a write of
// the subscription waits for the lock the end of its contract holds, and that
// the contract is ended on the transaction that holds it, only a database shows.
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
import { anInstallation, emptied } from './support/an-installation-with-an-ended-pilot.mjs';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

const aRunningInstallation = () => anInstallation(db, A_RUNNING_SUBSCRIPTION);

// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('a contract ends where its subscription does, whichever end is written last, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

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
