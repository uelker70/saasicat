// A subscription's end is written into the contract that runs when it is
// written, and into none another writer replaced meanwhile. In memory; the same
// cases run against PostgreSQL through both adapters.

import { describe, test } from 'node:test';

import { anInstallationInMemory } from './helpers/a-contract-ends-with-its-subscription.js';
import {
    ENDS,
    SUCCESSORS,
    SUCCESSOR_BEGINS,
    assertAContractAheadIsLeft,
    assertASuccessorBegunAfterTheEndIsEnded,
    assertAnEndThatNeverHoldsStillIsRefused,
    assertNoSuccessorOutlivesTheEndBeforeIt,
    assertTheSuccessorIsEndedInItsStead,
} from './helpers/an-end-beside-a-successor.js';

// @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
describe('a contract ended while a successor takes its place', () => {
    for (const [way, replaces] of Object.entries(SUCCESSORS)) {
        for (const [when, atOnce] of Object.entries(ENDS)) {
            test(`${way} between the read and the end ${when}: the successor is ended`, () =>
                assertTheSuccessorIsEndedInItsStead(anInstallationInMemory(), replaces, atOnce));

            test(`${way} without a transaction runner, between the read and the end ${when}: the successor is ended`, () =>
                assertTheSuccessorIsEndedInItsStead(
                    anInstallationInMemory(),
                    replaces,
                    atOnce,
                    null,
                ));

            test(`${way} over a contract ended ${when} since it was read: no successor outlives the end`, () =>
                assertNoSuccessorOutlivesTheEndBeforeIt(
                    anInstallationInMemory(),
                    replaces,
                    atOnce,
                ));
        }

        for (const [moment, later] of Object.entries(SUCCESSOR_BEGINS)) {
            test(`${way} ${moment} an end at once, before its contract is read: the successor ends as it begins`, () =>
                assertASuccessorBegunAfterTheEndIsEnded(anInstallationInMemory(), replaces, later));
        }
    }

    test('a contract that begins after the end, and replaced none, is left as it is', () =>
        assertAContractAheadIsLeft(anInstallationInMemory()));

    test('a successor at every attempt refuses the end, and the contracts replaced keep theirs', () =>
        assertAnEndThatNeverHoldsStillIsRefused(anInstallationInMemory()));
});
