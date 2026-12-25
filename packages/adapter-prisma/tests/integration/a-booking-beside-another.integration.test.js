// Two requests of one tenant that each write the contract its concluded offer
// begins with, at one moment (`SC-BUN-098`) — against PostgreSQL, through this
// adapter. That the second waits for the lock on the subscription the first
// holds, and reads the contract and the bookings the first wrote, only a
// database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    ADD_ONS_ON_SALE,
    aTrial,
    assertABookingWaitsForTheConclusion,
    assertAConclusionWaitsForTheBooking,
    assertTwoBookingsAreBothNamed,
} from '../../../nest/tests/helpers/bookings-beside-a-contract-ahead.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-booking-beside-another');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

const emptied = () => rebuildFromReferenceSchema(prisma);

async function aTenantInItsTrial() {
    for (const { bundle, version } of ADD_ONS_ON_SALE) {
        await prisma.bundle.create({ data: bundle });
        await prisma.bundleVersion.create({ data: version });
    }
    return anInstallation(prisma, aTrial());
}

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a contract that begins later, written by two requests at once, against PostgreSQL', () => {
    beforeEach(emptied);

    test('two add-ons booked at once: the second waits, and the contract names both', async () =>
        assertTwoBookingsAreBothNamed(await aTenantInItsTrial()));

    test('an add-on booked while the offer is concluded: it waits, and that contract names it', async () =>
        assertABookingWaitsForTheConclusion(await aTenantInItsTrial()));

    test('an offer concluded while an add-on is booked: it waits, is refused as changed, and names it when concluded again', async () =>
        assertAConclusionWaitsForTheBooking(await aTenantInItsTrial()));
});
