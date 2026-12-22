// `PrismaSubscriberJoinRepository.hold` — the locks it asks for, in the order
// it asks for them, and what it reads of what stands written off where the
// schema keeps it.
//
// Whether the order holds against the other writers under concurrency is the
// races' to prove against PostgreSQL. What this holds is the translation: both
// subscribers `FOR NO KEY UPDATE` first, then the chains of the invoices of
// the subscriber joined and of the earlier subscriber's invoices with
// something written off, its credits and its contracts, and last both
// subscribers `FOR UPDATE` — every lock before anything is read — and a schema
// that leaves a table out is asked for no lock on it and no write-off.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PrismaSubscriberJoinRepository } from '../dist/index.js';

const AT = new Date('2027-03-02T10:00:00.000Z');

const subscriberRow = (id) => ({
    id,
    customerSequence: 1,
    customerNumberPrefix: 'K-',
    legalName: 'Muster GmbH',
    addressLine1: null,
    addressLine2: null,
    postalCode: null,
    city: null,
    country: null,
    vatId: null,
    taxNumber: null,
    invoiceEmail: null,
    business: null,
    migrated: false,
    createdAt: AT,
    updatedAt: AT,
    currentVatIdCheckId: null,
    vatIdSince: null,
    tenants: [],
});

/**
 * A client recording every raw query and every delegate call in one list: a
 * raw query as its text, a delegate call as `delegate.method`. Every read
 * answers nothing, but the subscriber, which is there.
 */
function recordingClient() {
    const calls = [];
    const delegate = (name) =>
        new Proxy(
            {},
            {
                get: (_, method) => async (args) => {
                    calls.push({ call: `${name}.${String(method)}`, args });
                    if (name === 'subscriber' && method === 'findUnique') {
                        return subscriberRow(args.where.id);
                    }
                    if (method === 'count') return 0;
                    if (method === 'findMany') return [];
                    return null;
                },
            },
        );
    const client = new Proxy(
        {
            async $queryRaw(strings, ...values) {
                calls.push({ call: 'raw', sql: strings.join('?').replace(/\s+/g, ' '), values });
                return [];
            },
        },
        { get: (target, name) => (name in target ? target[name] : delegate(String(name))) },
    );
    return { client, calls };
}

/** What `hold` asked, each raw query as its locking clause and table, until its first read. */
async function locksOf(notAdopted = []) {
    const { client, calls } = recordingClient();
    const repo = new PrismaSubscriberJoinRepository(client, notAdopted);

    const state = await repo.hold('sub-new', 'sub-old', client);

    const firstRead = calls.findIndex(({ call }) => call !== 'raw');
    return { calls, state, locks: calls.slice(0, firstRead), rest: calls.slice(firstRead) };
}

/** A lock as `FROM "<table>" … <clause>`, the clause being the one that ends the query. */
const lockOf = ({ sql }) => {
    const table = sql.split('FROM "')[1]?.split('"')[0];
    const clause = sql.trimEnd().endsWith('FOR NO KEY UPDATE') ? 'NO KEY UPDATE' : 'UPDATE';
    return `${table} ${clause}`;
};

describe('a join holds', () => {
    test('both subscribers, the chains, the credits and the contracts, then both subscribers again, before it reads', async () => {
        const { locks } = await locksOf();

        assert.deepEqual(locks.map(lockOf), [
            'subscribers NO KEY UPDATE',
            'subscription_invoices UPDATE',
            'subscriber_credits NO KEY UPDATE',
            'subscription_contracts NO KEY UPDATE',
            'subscribers UPDATE',
        ]);
        for (const at of [0, 4]) {
            assert.match(
                locks[at].sql,
                /ORDER BY "id" FOR/,
                'the subscribers are not locked by id',
            );
            assert.deepEqual(locks[at].values, ['sub-new', 'sub-old']);
        }
        assert.match(locks[1].sql, /ORDER BY "id" FOR UPDATE$/);
        assert.ok(
            locks[1].sql.includes('"subscription_invoice_write_offs"'),
            'the chains of what is written off of the earlier subscriber are not locked',
        );
        assert.deepEqual(locks[1].values, ['sub-new', 'sub-old']);
        assert.deepEqual(
            [locks[2].values, locks[3].values],
            [['sub-new'], ['sub-new']],
            'the credits or the contracts locked are not those of the subscriber joined',
        );
    });

    test('no chain of a written-off invoice and no write-off where the schema keeps none', async () => {
        const { locks, rest, state } = await locksOf(['SubscriptionInvoiceWriteOff']);

        assert.equal(locks.map(lockOf)[1], 'subscription_invoices UPDATE');
        assert.ok(!locks[1].sql.includes('write_offs'), 'a chain of a write-off is locked');
        assert.deepEqual(locks[1].values, ['sub-new']);
        assert.ok(
            !rest.some(({ call }) => call.startsWith('subscriptionInvoiceWriteOff.')),
            'the entries were read',
        );
        assert.deepEqual([state.writtenOff, state.writtenOffMoving], [[], []]);
    });

    test('no lock on a table the schema leaves out', async () => {
        const { locks } = await locksOf([
            'SubscriptionInvoice',
            'SubscriberCredit',
            'SubscriptionContract',
        ]);

        assert.deepEqual(locks.map(lockOf), ['subscribers NO KEY UPDATE', 'subscribers UPDATE']);
    });

    test('reads the earlier subscriber’s write-offs and those the subscriber joined brings', async () => {
        const { rest, state } = await locksOf();

        const read = rest.find(({ call }) => call === 'subscriptionInvoiceWriteOff.findMany');
        assert.deepEqual(read?.args.where, {
            invoice: { subscriberId: { in: ['sub-new', 'sub-old'] } },
        });
        assert.deepEqual([state.writtenOff, state.writtenOffMoving], [[], []]);
    });
});
