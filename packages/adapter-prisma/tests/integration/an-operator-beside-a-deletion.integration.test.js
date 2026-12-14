// The operator deletes a tenant with their own hand (`SC-ADM-020`) while it comes
// back, while the run begins the deletion, while a second operator confirms the
// same or somebody suspends it — against PostgreSQL, through this adapter. In
// memory a lock is whatever the fake says it is; that the second transaction
// waits for the first, and then reads what it committed, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    assertAReturnFirstLeavesNothingToDelete,
    assertASuspensionFirstShowsTheOperatorAnotherPreview,
    assertTheOperatorFirstLeavesTheRunNothingToBegin,
    assertTheOperatorFirstRefusesTheReturn,
    assertTheOperatorFirstRefusesTheSuspension,
    assertTheRunFirstLeavesNothingToBegin,
    assertTwoOperatorsBeginOneDeletion,
} from '../../../nest/tests/helpers/an-operator-beside-a-deletion.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('an-operator-beside-a-deletion');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the operator and whoever else decides about the tenant at that moment, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('the tenant came back first: the operator waits, and there is no end to delete it after', async () =>
        assertAReturnFirstLeavesNothingToDelete(await anInstallation(prisma)));

    test('the operator first: the return waits, and is refused as the tenant is being deleted', async () =>
        assertTheOperatorFirstRefusesTheReturn(await anInstallation(prisma)));

    test('the run first as the day comes: the operator waits, and is told it has begun', async () =>
        assertTheRunFirstLeavesNothingToBegin(await anInstallation(prisma)));

    test('the operator first as the day comes: the run waits, and begins no second deletion', async () =>
        assertTheOperatorFirstLeavesTheRunNothingToBegin(await anInstallation(prisma)));

    test('two operators: the second waits, and one deletion has begun, with the first’s reason', async () =>
        assertTwoOperatorsBeginOneDeletion(await anInstallation(prisma)));

    test('a suspension first: the operator waits, and is shown the preview that names it', async () =>
        assertASuspensionFirstShowsTheOperatorAnotherPreview(await anInstallation(prisma)));

    test('the operator first: the suspension waits, and is refused as the deletion has begun', async () =>
        assertTheOperatorFirstRefusesTheSuspension(await anInstallation(prisma)));
});
