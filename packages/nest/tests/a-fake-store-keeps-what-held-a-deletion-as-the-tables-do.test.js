import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    FakeSubscriptionEndRepository,
    FakeTenantDeletionRepository,
} from '../dist/testing/index.js';

// The shipped fakes keep what held a deletion past its day as the persistence
// contract requires of a real store, and refuse what the checks of the tables
// refuse, so a test written against them meets the refusal a database gives.

const FOUND = new Date('2026-12-01T00:00:00.000Z');
const PILOT = { from: FOUND, by: ['pilot'] };
const LATER = { from: new Date('2026-12-02T00:00:00.000Z'), by: ['suspended'] };
const REFUSED = [
    ['a hold that names none', { from: FOUND, by: [] }],
    ["a hold that is not the platform's own", { from: FOUND, by: ['pilot', 'no-subscriber'] }],
];

async function anEnd() {
    const ends = new FakeSubscriptionEndRepository();
    const end = await ends.record({
        tenantId: 't-1',
        subscriptionId: 'sub-1',
        endsAt: new Date('2026-10-31T12:00:00.000Z'),
        deletesOn: '2026-12-01',
        recordedAt: new Date('2026-10-31T12:05:00.000Z'),
        recordedBy: 'job:platform:subscription-ends',
    });
    return { ends, end };
}

const beginning = (heldPastDay) => ({
    tenantId: 't-1',
    subscriberId: 'subscriber-1',
    subscriptionId: 'sub-1',
    subscriptionEndId: 'end-1',
    deletesOn: '2026-12-01',
    exportOfferedFrom: new Date('2026-10-31T12:05:00.000Z'),
    exportBlockedBySuspension: false,
    heldPastDay,
    keep: [],
    startedAt: LATER.from,
    stores: [{ store: 'data', position: 0 }],
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('the fake store of ends keeps what held a deletion', () => {
    test('once: the first finding stays', async () => {
        const { ends, end } = await anEnd();
        assert.equal(end.deletionHeld, null);

        assert.equal(await ends.recordDeletionHeld(end.id, PILOT), true);
        assert.equal(await ends.recordDeletionHeld(end.id, LATER), false);

        assert.deepEqual((await ends.listFor(['sub-1']))[0].deletionHeld, PILOT);
    });

    test('for no end nobody recorded, and none that is lifted', async () => {
        const { ends, end } = await anEnd();
        assert.equal(await ends.recordDeletionHeld('no-such-end', PILOT), false);
        await ends.lift('sub-1', LATER.from);
        assert.equal(await ends.recordDeletionHeld(end.id, PILOT), false);
    });

    for (const [what, held] of REFUSED) {
        test(`refuses ${what}`, async () => {
            const { ends, end } = await anEnd();
            await assert.rejects(ends.recordDeletionHeld(end.id, held), /subscription_ends/);
            assert.equal((await ends.listFor(['sub-1']))[0].deletionHeld, null);
        });
    }
});

// @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
describe('the fake store of deletions keeps what held one past its day', () => {
    test('as it was found, and nothing where nothing is given', async () => {
        for (const [given, kept] of [
            [PILOT, PILOT],
            [null, null],
            [undefined, null],
        ]) {
            const record = await new FakeTenantDeletionRepository().begin(beginning(given));
            assert.deepEqual(record.heldPastDay, kept);
        }
    });

    for (const [what, held] of REFUSED) {
        test(`refuses ${what}, and begins nothing`, async () => {
            const records = new FakeTenantDeletionRepository();
            await assert.rejects(records.begin(beginning(held)), /subscriber_tenant_deletions/);
            assert.deepEqual(await records.findForTenants(['t-1']), []);
        });
    }
});
