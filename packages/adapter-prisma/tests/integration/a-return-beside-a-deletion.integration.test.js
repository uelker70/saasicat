// A held pilot coming back at the moment its deletion could begin
// (`SC-CANC-039`), against PostgreSQL, through this adapter: the platform's own
// services over its repositories, the application's subscription row among
// them. In memory a lock is whatever the fake says it is, and a read on the
// transaction sees what every other read sees; that the row is held until the
// transaction ends, and that whoever waited then reads the pilot another
// connection changed meanwhile, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    assertADeletionFirstRefusesTheReturn,
    assertAMarkTakenOffMeanwhileRefusesTheReturn,
    assertAReturnFirstKeepsTheTenant,
} from '../../../nest/tests/helpers/a-return-beside-a-deletion.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-return-beside-a-deletion');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a held pilot coming back at the moment its deletion could begin, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('the deletion first: the return waits for it and is refused, as the tenant is being deleted', async () =>
        assertADeletionFirstRefusesTheReturn(await anInstallation(prisma)));

    test('the return first: the deletion waits for it and begins nothing, and the tenant is back', async () =>
        assertAReturnFirstKeepsTheTenant(await anInstallation(prisma)));

    test('the mark taken off while it waits: the return reads the pilot once it has the lock, and is refused', async () =>
        assertAMarkTakenOffMeanwhileRefusesTheReturn(await anInstallation(prisma)));
});
