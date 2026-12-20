// A tenant's cancellation beside a renewal, a conclusion, a change or a second
// cancellation made while it is decided. In memory here; against PostgreSQL
// through both shipped adapters in theirs, where the lock is real.

import { describe, test } from 'node:test';

import {
    MOVED_MEANWHILE,
    anInstallationInMemory,
    assertACancellationLandsByWhatMoved,
    assertACancellationLandsInThePeriodTheRenewalOpened,
    assertAPageThatShowedTheOldPeriodIsAskedAgain,
    assertARenewalWaitsForTheCancellation,
    assertASubscriptionThatNeverHoldsStillIsNotCancelled,
    assertAnEndAtTheMomentOfTheRenewalLandsInTheNextPeriod,
    assertTheNoticeOfAContractConcludedMeanwhileCounts,
    assertTheSecondOfTwoCancellationsAnswersTheFirst,
} from './helpers/a-cancellation-beside-a-renewal.js';

// @requirement SC-CANC-040 — A cancellation lands by the subscription it finds when it is written
describe('a cancellation lands by what it finds when it is written', () => {
    test('a renewal in between, the old end on the page: the tenant is asked again with the end of the period it was charged for', async () =>
        assertAPageThatShowedTheOldPeriodIsAskedAgain(anInstallationInMemory()));

    test('a renewal in between, no date shown: the cancellation lands at the end of the last period charged', async () =>
        assertACancellationLandsInThePeriodTheRenewalOpened(anInstallationInMemory()));

    test('declared at the very moment the period ends, a renewal in between: nothing ends on the spot', async () =>
        assertAnEndAtTheMomentOfTheRenewalLandsInTheNextPeriod(anInstallationInMemory()));

    test('the cancellation first: the renewal waits, and charges nothing from the day it lands', async () =>
        assertARenewalWaitsForTheCancellation(anInstallationInMemory()));

    test('an offer concluded in between: the notice of its contract is the one owed', async () =>
        assertTheNoticeOfAContractConcludedMeanwhileCounts(anInstallationInMemory()));

    for (const moved of MOVED_MEANWHILE) {
        test(`${moved.what} in between decides where it lands`, async () =>
            assertACancellationLandsByWhatMoved(anInstallationInMemory(), moved));
    }

    test('a subscription that moves at every decision is not cancelled, and the tenant is told that it changed', async () =>
        assertASubscriptionThatNeverHoldsStillIsNotCancelled(anInstallationInMemory()));

    // @requirement SC-CANC-013 — Two cancellations arriving at once produce one
    test('two cancellations at once: the second waits, and answers what the first recorded', async () =>
        assertTheSecondOfTwoCancellationsAnswersTheFirst(anInstallationInMemory()));
});
