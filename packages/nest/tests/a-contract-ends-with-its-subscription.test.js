// A contract ends where its subscription ends, whichever way wrote the end
// last: the tenant's cancellation, an end at once that brings it forward, or an
// operator of the application who moves it later. In memory here; against
// PostgreSQL through both shipped adapters in theirs, where the lock is real.

import { describe, test } from 'node:test';

import {
    anInstallationInMemory,
    assertACancellationEndsItsContractWhereItLands,
    assertAnEndAnOperatorMovedLaterStands,
    assertAnEndAtOnceWhileTheCancellationEndsTheContract,
    assertTheCancellationWhileAnEndAtOnceEndsTheContract,
    assertTheContractIsReadAndEndedOnTheLocksTransaction,
} from './helpers/a-contract-ends-with-its-subscription.js';

// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('a contract ends where its subscription does, whichever end is written last', () => {
    test('a cancellation ends its contract on the day it lands, and not before', async () =>
        assertACancellationEndsItsContractWhereItLands(anInstallationInMemory()));

    test('an end at once while the cancellation ends the contract waits for it, and the contract follows the end at once', async () =>
        assertAnEndAtOnceWhileTheCancellationEndsTheContract(anInstallationInMemory()));

    test('the cancellation while an end at once ends the contract waits for it, and leaves the contract where the end at once put it', async () =>
        assertTheCancellationWhileAnEndAtOnceEndsTheContract(anInstallationInMemory()));

    test('an end an operator moved later through terminate stands when the cancellation ends the contract after it', async () =>
        assertAnEndAnOperatorMovedLaterStands(anInstallationInMemory()));

    // @requirement SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open
    test('the contract is read and ended on the transaction that holds the lock, and beside it nowhere', async () =>
        assertTheContractIsReadAndEndedOnTheLocksTransaction(anInstallationInMemory()));
});
