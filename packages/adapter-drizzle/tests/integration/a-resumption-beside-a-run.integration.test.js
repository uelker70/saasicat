// The operator resumes a halted deletion (`SC-PRIV-031`) while a second operator
// does the same, and while a run that had read the deletion before it was halted
// comes to it — against PostgreSQL, through this adapter. What the one who comes
// second reads while the resumption is not committed, and whether they wait for
// it, only a database shows.

import { after, beforeEach, describe, test } from 'node:test';

import {
    assertARunGoesByTheLossAccepted,
    assertTwoOperatorsResumeOnce,
} from '../../../nest/tests/helpers/a-resumption-beside-a-run.js';
import { anInstallation, emptied } from './support/an-installation-with-an-ended-pilot.mjs';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a halted deletion resumed while somebody else comes to it, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('two operators: the second waits, is told nothing is halted, and the first’s resumption stands', async () =>
        assertTwoOperatorsResumeOnce(await anInstallation(db)));

    test('runs that had read it before the halt: one leaves it until the resumption is committed, one after counts against the loss accepted', async () =>
        assertARunGoesByTheLossAccepted(await anInstallation(db)));
});
