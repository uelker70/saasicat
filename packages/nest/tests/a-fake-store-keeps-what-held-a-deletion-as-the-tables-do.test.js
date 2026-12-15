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

describe('the fake store of deletions keeps what the operator did', () => {
    const BY_OPERATOR = { category: 'due', reason: 'The pilot is over', confirmedAt: FOUND };
    const COUNTS = {
        subscriber: 1,
        contracts: 1,
        charges: 1,
        invoices: 0,
        payments: 1,
        credits: 0,
    };
    const LOST = {
        step: 'guard',
        store: 'data',
        code: 'commercial-record-lost',
        at: LATER.from,
    };
    const at = new Date('2026-12-03T09:00:00.000Z');
    const REASONS = [
        ['empty', ''],
        ['one letter too long', 'a'.repeat(501)],
        ['one emoji too long', '\u{1F5D1}'.repeat(501)],
    ];

    async function aHaltedDeletion() {
        const records = new FakeTenantDeletionRepository();
        const { id } = await records.begin(beginning(null));
        await records.claim(id, LATER.from, FOUND);
        await records.recordFailure(id, LOST, 'commercial-record-lost');
        return { records, id, read: async () => (await records.findForTenants(['t-1']))[0] };
    }

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('their own deletion as they confirmed it, and nothing where a run began it', async () => {
        for (const [given, kept] of [
            [BY_OPERATOR, BY_OPERATOR],
            [undefined, null],
        ]) {
            const records = new FakeTenantDeletionRepository();
            const record = await records.begin({ ...beginning(null), byOperator: given });
            assert.deepEqual(record.byOperator, kept);
        }
    });

    for (const [what, change] of [
        ['a kind of reason there is none of', { category: 'cleanup' }],
        ['no moment', { confirmedAt: null }],
        ...REASONS.map(([how, reason]) => [`a reason ${how}`, { reason }]),
    ]) {
        test(`refuses a deletion of theirs with ${what}, and begins nothing`, async () => {
            const records = new FakeTenantDeletionRepository();
            const byOperator = { ...BY_OPERATOR, ...change };
            await assert.rejects(
                records.begin({ ...beginning(null), byOperator }),
                /subscriber_tenant_deletions/,
            );
            assert.deepEqual(await records.findForTenants(['t-1']), []);
        });
    }

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a halted deletion is claimed by no run until they resume it, once', async () => {
        const { records, id, read } = await aHaltedDeletion();
        assert.equal(await records.claim(id, at, at), null);
        await records.recordFailure(id, { ...LOST, code: 'timeout' }, null);
        assert.equal((await read()).halt, 'commercial-record-lost');

        const accepted = { reason: 'Agreed with the auditor', counts: COUNTS };
        assert.equal(await records.resume(id, LOST.at, at, accepted), true);
        assert.equal(await records.resume(id, LOST.at, at, null), false);

        const { halt, lastFailure, claimedAt, resumptions, attempts } = await read();
        assert.deepEqual([halt, lastFailure, claimedAt, attempts], [null, null, null, 2]);
        assert.deepEqual(resumptions, [{ at, lossAccepted: accepted }]);
        assert.ok(await records.claim(id, at, FOUND));
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a deletion halted twice keeps both resumptions, the oldest first', async () => {
        const { records, id, read } = await aHaltedDeletion();
        const first = { reason: 'Agreed with the auditor', counts: COUNTS };
        await records.resume(id, LOST.at, LATER.from, first);
        await records.recordFailure(id, LOST, 'commercial-record-lost');
        await records.resume(id, LOST.at, at, null);
        assert.deepEqual((await read()).resumptions, [
            { at: LATER.from, lossAccepted: first },
            { at, lossAccepted: null },
        ]);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a deletion closed, not halted or not there is not resumed', async () => {
        const running = new FakeTenantDeletionRepository();
        const { id } = await running.begin(beginning(null));
        assert.equal(await running.resume(id, LOST.at, at, null), false);
        assert.equal(await running.resume('no-such-deletion', LOST.at, at, null), false);
        const halted = await aHaltedDeletion();
        await halted.records.close(halted.id, at);
        assert.equal(await halted.records.resume(halted.id, LOST.at, at, null), false);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a deletion resumed and halted again is resumed only from the halt it stands in', async () => {
        const { records, id, read } = await aHaltedDeletion();
        await records.resume(id, LOST.at, LATER.from, null);
        const again = { ...LOST, at };
        await records.recordFailure(id, again, 'commercial-record-lost');
        const standing = await read();

        assert.equal(await records.resume(id, LOST.at, at, null), false);
        assert.deepEqual(await read(), standing);
        assert.equal(await records.resume(id, again.at, at, null), true);
    });

    for (const [how, reason] of REASONS) {
        // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
        test(`a loss accepted with a reason ${how} is refused, and the deletion stays halted`, async () => {
            const { records, id, read } = await aHaltedDeletion();
            await assert.rejects(
                records.resume(id, LOST.at, at, { reason, counts: COUNTS }),
                /subscriber_tenant_deletions/,
            );
            assert.equal((await read()).halt, 'commercial-record-lost');
        });
    }
});
