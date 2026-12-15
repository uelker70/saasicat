// The operator resumes a halted deletion (`SC-PRIV-031`) while a second operator
// does the same, and while a run that had read the deletion before it was halted
// comes to it — against PostgreSQL, through this adapter. What the one who comes
// second reads while the resumption is not committed, and whether they wait for
// it, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    assertARunGoesByTheLossAccepted,
    assertTwoOperatorsResumeOnce,
} from '../../../nest/tests/helpers/a-resumption-beside-a-run.js';
import { anInstallation } from './an-installation-with-an-ended-pilot.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-resumption-beside-a-run');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a halted deletion resumed while somebody else comes to it, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('two operators: the second waits, is told nothing is halted, and the first’s resumption stands', async () =>
        assertTwoOperatorsResumeOnce(await anInstallation(prisma)));

    test('runs that had read it before the halt: one leaves it until the resumption is committed, one after counts against the loss accepted', async () =>
        assertARunGoesByTheLossAccepted(await anInstallation(prisma)));
});
