// A cancellation and a run of the account at one moment, over the ports in
// memory (`SC-PRIC-136`): the run that credits an end at once, and the
// operator's cancellation of the month it ended in. Both adapters run the same
// against PostgreSQL, where the turn is a row's lock.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    assertACancellationWaitsForAReturn,
    assertACancellationWaitsForTheRun,
    assertAReturnWaitsForTheCancellation,
    assertARunWaitsForTheCancellation,
    assertWithoutTheTurnTheyPassEachOther,
    portsInMemory,
} from './helpers/a-cancellation-beside-a-run.js';
import { APRIL, APRILS_WINDOW, standard } from './helpers/an-invoiced-account.js';
import { aJournal, anAccount } from './helpers/charge-journal.js';

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
describe('a cancellation and a run of the account take turns', () => {
    test('the end’s run first: the cancellation waits, and takes back what it credited', () =>
        assertACancellationWaitsForTheRun(portsInMemory()));

    test('the cancellation first: the end’s run waits, and credits what the month still costs', () =>
        assertARunWaitsForTheCancellation(portsInMemory()));

    test('without the turn the two pass each other, and the credit stays', () =>
        assertWithoutTheTurnTheyPassEachOther(portsInMemory()));
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('a cancellation and a return take turns', () => {
    test('the return first: the cancellation waits, and takes back what the return set off', () =>
        assertACancellationWaitsForAReturn(portsInMemory()));

    test('the cancellation first: the return waits, and compares and charges what is due then', () =>
        assertAReturnWaitsForTheCancellation(portsInMemory()));
});

// @requirement SC-PRIC-053 — A charge is written once for its contract line and period, however often it is derived
test('a run where no transaction runner is bound charges without a turn', async () => {
    const held = [];
    const account = anAccount({
        subscription: APRILS_WINDOW,
        ledger: { ...aJournal(), holdAccount: async (id) => held.push(id) },
    });
    await account.contract({ effectiveFrom: APRIL, lineItems: [standard()] });

    const written = await account.charge(APRIL);

    assert.deepEqual(
        written.map((row) => row.amountNet),
        [49],
    );
    assert.deepEqual(held, []);
});
