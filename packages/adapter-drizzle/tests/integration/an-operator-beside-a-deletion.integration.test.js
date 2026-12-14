// The operator deletes a tenant with their own hand (`SC-ADM-020`) while it comes
// back, while the run begins the deletion, while a second operator confirms the
// same or somebody suspends it — against PostgreSQL, through this adapter. In
// memory a lock is whatever the fake says it is; that the second transaction
// waits for the first, and then reads what it committed, only a database shows.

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
import { anInstallation, emptied } from './support/an-installation-with-an-ended-pilot.mjs';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the operator and whoever else decides about the tenant at that moment, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('the tenant came back first: the operator waits, and there is no end to delete it after', async () =>
        assertAReturnFirstLeavesNothingToDelete(await anInstallation(db)));

    test('the operator first: the return waits, and is refused as the tenant is being deleted', async () =>
        assertTheOperatorFirstRefusesTheReturn(await anInstallation(db)));

    test('the run first as the day comes: the operator waits, and is told it has begun', async () =>
        assertTheRunFirstLeavesNothingToBegin(await anInstallation(db)));

    test('the operator first as the day comes: the run waits, and begins no second deletion', async () =>
        assertTheOperatorFirstLeavesTheRunNothingToBegin(await anInstallation(db)));

    test('two operators: the second waits, and one deletion has begun, with the first’s reason', async () =>
        assertTwoOperatorsBeginOneDeletion(await anInstallation(db)));

    test('a suspension first: the operator waits, and is shown the preview that names it', async () =>
        assertASuspensionFirstShowsTheOperatorAnotherPreview(await anInstallation(db)));

    test('the operator first: the suspension waits, and is refused as the deletion has begun', async () =>
        assertTheOperatorFirstRefusesTheSuspension(await anInstallation(db)));
});
