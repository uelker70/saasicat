// A tenant's cancellation lands by the subscription it finds when it is written
// (`SC-CANC-040`) — against PostgreSQL, through this adapter. That a renewal
// waits for the cancellation, that the cancellation is written on the
// transaction that holds the lock, and that the record the lock compares
// carries what the date is decided from, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    MOVED_MEANWHILE,
    IN_ITS_MAY_PERIOD,
    assertACancellationLandsByWhatMoved,
    assertACancellationLandsInThePeriodTheRenewalOpened,
    assertAPageThatShowedTheOldPeriodIsAskedAgain,
    assertARenewalWaitsForTheCancellation,
    assertASubscriptionThatNeverHoldsStillIsNotCancelled,
    assertAnEndAtTheMomentOfTheRenewalLandsInTheNextPeriod,
    assertTheNoticeOfAContractConcludedMeanwhileCounts,
    assertTheSecondOfTwoCancellationsAnswersTheFirst,
} from '../../../nest/tests/helpers/a-cancellation-beside-a-renewal.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-cancellation-lands-in-the-period-it-finds');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

const anInstallationInMay = () => anInstallation(prisma, IN_ITS_MAY_PERIOD);

// @requirement SC-CANC-040 — A cancellation lands by the subscription it finds when it is written
describe('a cancellation lands by what it finds when it is written, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('a renewal in between, the old end on the page: the tenant is asked again with the end of the period it was charged for', async () =>
        assertAPageThatShowedTheOldPeriodIsAskedAgain(await anInstallationInMay()));

    test('a renewal in between, no date shown: the cancellation lands at the end of the last period charged', async () =>
        assertACancellationLandsInThePeriodTheRenewalOpened(await anInstallationInMay()));

    test('declared at the very moment the period ends, a renewal in between: nothing ends on the spot', async () =>
        assertAnEndAtTheMomentOfTheRenewalLandsInTheNextPeriod(await anInstallationInMay()));

    test('the cancellation first: the renewal waits, and charges nothing from the day it lands', async () =>
        assertARenewalWaitsForTheCancellation(await anInstallationInMay()));

    test('an offer concluded in between: the notice of its contract is the one owed', async () =>
        assertTheNoticeOfAContractConcludedMeanwhileCounts(await anInstallationInMay()));

    for (const moved of MOVED_MEANWHILE) {
        test(`${moved.what} in between decides where it lands`, async () =>
            assertACancellationLandsByWhatMoved(await anInstallationInMay(), moved));
    }

    test('a subscription that moves at every decision is not cancelled, and the tenant is told that it changed', async () =>
        assertASubscriptionThatNeverHoldsStillIsNotCancelled(await anInstallationInMay()));

    // @requirement SC-CANC-013 — Two cancellations arriving at once produce one
    test('two cancellations at once: the second waits, and answers what the first recorded', async () =>
        assertTheSecondOfTwoCancellationsAnswersTheFirst(await anInstallationInMay()));
});
