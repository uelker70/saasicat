// Two requests of one tenant that each write the contract its concluded offer
// begins with, at one moment (`SC-BUN-098`) — against PostgreSQL, through this
// adapter. That the second waits for the lock on the subscription the first
// holds, and reads the contract and the bookings the first wrote, only a
// database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import { saasicatSchema } from '../../dist/index.js';
import {
    ADD_ONS_ON_SALE,
    aTrial,
    assertABookingWaitsForTheConclusion,
    assertAConclusionWaitsForTheBooking,
    assertTwoBookingsAreBothNamed,
} from '../../../nest/tests/helpers/bookings-beside-a-contract-ahead.js';
import {
    anInstallation,
    emptied as emptiedInstallation,
} from './support/an-installation-with-an-ended-pilot.mjs';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

async function emptied() {
    await emptiedInstallation(pool);
    await pool.query('TRUNCATE bundles CASCADE');
}

async function aTenantInItsTrial() {
    const updatedAt = new Date();
    for (const { bundle, version } of ADD_ONS_ON_SALE) {
        await db.insert(saasicatSchema.bundles).values({ ...bundle, updatedAt });
        await db.insert(saasicatSchema.bundleVersions).values({ ...version, updatedAt });
    }
    return anInstallation(db, aTrial());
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
