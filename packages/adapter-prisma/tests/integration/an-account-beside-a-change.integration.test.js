// The account brought up to date beside a change of the plan that writes its
// contract at the same moment, and beside another run that finds the same
// contract missing — against PostgreSQL, through this adapter. The platform is
// composed over this adapter's bundle, as an application starts it.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import pg from 'pg';

import { prismaPersistence } from '../../dist/index.js';
import { emptied } from '../../../nest/tests/helpers/a-trial-in-the-database.js';
import {
    TAKEN_BESIDE_A_RUN,
    assertAChangeWaitsForTheRunsContract,
    assertAChangeWritesWhatIsMissingFirst,
    assertARunLeavesTheContractOfTheChange,
    assertTwoRunsWriteOneContract,
} from '../../../nest/tests/helpers/an-account-beside-a-change.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PrismaClient = generatedPrismaClient('an-account-beside-a-change');
const prisma = new PrismaClient();
const pool = new pg.Pool({ connectionString: testDatabaseUrl() });
await rebuildFromReferenceSchema(prisma);
after(() => Promise.all([prisma.$disconnect(), pool.end()]));

const installation = { persistence: prismaPersistence({ client: prisma }), pool };

// @requirement SC-PRIC-157 — The account writes a contract only for what is missing under the lock
describe('the contract the account finds missing, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('two runs at once: the second waits, and one contract is written', (t) =>
        assertTwoRunsWriteOneContract(t, installation));

    test('a run first: a change into the year waits, is refused once, and made again succeeds its contract', (t) =>
        assertAChangeWaitsForTheRunsContract(t, installation));

    test('no run came: a change writes it first and is refused once, without waiting for itself', (t) =>
        assertAChangeWritesWhatIsMissingFirst(t, installation));

    for (const way of TAKEN_BESIDE_A_RUN) {
        test(`${way} while a run reads the account: the contract of the change stands alone`, (t) =>
            assertARunLeavesTheContractOfTheChange(t, installation, way, 0));

        test(`${way} while a run of a moment later reads it: likewise`, (t) =>
            assertARunLeavesTheContractOfTheChange(t, installation, way, 5));
    }
});
