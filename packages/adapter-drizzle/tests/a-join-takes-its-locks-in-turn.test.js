// `DrizzleSubscriberJoinRepository.hold` — the locks it asks for, statement by
// statement, through Drizzle's own query builder and a transport that records
// what it would send.
//
// Whether the order holds against the other writers under concurrency is the
// races' to prove against PostgreSQL. What this holds is the translation: both
// subscribers `for no key update` first, then the chains of the invoices of
// the subscriber joined and of the earlier subscriber's invoices with
// something written off, its credits and its contracts, and last both
// subscribers `for update` — every lock before anything is read — and a schema
// that leaves a table out is asked for no lock on it and no write-off.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/pg-proxy';

import { DrizzleSubscriberJoinRepository } from '../dist/index.js';

/**
 * A `subscribers` row as the driver hands it over, in the order of the columns
 * the schema declares: Muster GmbH, nothing but its name and number known.
 */
const subscriberRow = (id) => [
    id,
    1,
    'K-',
    'Muster GmbH',
    ...Array.from({ length: 9 }, () => null),
    null,
    null,
    false,
    '2027-03-02 10:00:00',
    '2027-03-02 10:00:00',
];

/**
 * A database that records every statement and answers nothing, but the two
 * subscribers a join reads, which are there.
 */
function recordingDb(notAdopted = []) {
    const statements = [];
    const db = drizzle(async (sql, params, method) => {
        statements.push({ sql, params, method });
        const isSubscriberRead =
            sql.startsWith('select ') &&
            sql.includes('from "subscribers" where "subscribers"."id" = $1') &&
            !sql.includes(' for ');
        return { rows: isSubscriberRead ? [subscriberRow(params[0])] : [] };
    });
    return { db, statements, repo: new DrizzleSubscriberJoinRepository(db, notAdopted) };
}

/** What `hold` asked, its locks apart: every statement up to the first that locks nothing. */
async function locksOf(notAdopted = []) {
    const { db, statements, repo } = recordingDb(notAdopted);

    const state = await repo.hold('sub-new', 'sub-old', db);

    const firstRead = statements.findIndex(({ sql }) => !sql.trimEnd().endsWith('update'));
    return {
        state,
        locks: statements.slice(0, firstRead),
        rest: statements.slice(firstRead),
    };
}

/** A lock as `<table> <clause>`, the table the one its outermost `from` names. */
const lockOf = ({ sql }) => {
    const table = sql.split(' from "')[1]?.split('"')[0];
    const clause = sql.trimEnd().endsWith('for no key update') ? 'no key update' : 'update';
    return `${table} ${clause}`;
};

describe('a join holds', () => {
    test('both subscribers, the chains, the credits and the contracts, then both subscribers again, before it reads', async () => {
        const { locks } = await locksOf();

        assert.deepEqual(locks.map(lockOf), [
            'subscribers no key update',
            'subscription_invoices update',
            'subscriber_credits no key update',
            'subscription_contracts no key update',
            'subscribers update',
        ]);
        for (const at of [0, 4]) {
            assert.ok(
                locks[at].sql.includes('order by "subscribers"."id"'),
                'the subscribers are not locked by id',
            );
            assert.deepEqual(locks[at].params, ['sub-new', 'sub-old']);
        }
        assert.ok(locks[1].sql.includes('order by "subscription_invoices"."id" for update'));
        assert.ok(
            locks[1].sql.includes('"subscription_invoice_write_offs"'),
            'the chains of what is written off of the earlier subscriber are not locked',
        );
        assert.deepEqual(locks[1].params, ['sub-new', 'sub-old']);
        assert.deepEqual(
            [locks[2].params, locks[3].params],
            [['sub-new'], ['sub-new']],
            'the credits or the contracts locked are not those of the subscriber joined',
        );
    });

    test('no chain of a written-off invoice and no write-off where the schema keeps none', async () => {
        const { locks, rest, state } = await locksOf(['SubscriptionInvoiceWriteOff']);

        assert.equal(locks.map(lockOf)[1], 'subscription_invoices update');
        assert.ok(!locks[1].sql.includes('write_offs'), 'a chain of a write-off is locked');
        assert.deepEqual(locks[1].params, ['sub-new']);
        assert.ok(
            !rest.some(({ sql }) => sql.includes('"subscription_invoice_write_offs"')),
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

        assert.deepEqual(locks.map(lockOf), ['subscribers no key update', 'subscribers update']);
    });

    test('reads the write-offs of the invoices of both subscribers', async () => {
        const { rest, state } = await locksOf();

        const read = rest.find(({ sql }) =>
            sql.startsWith('select "subscription_invoice_write_offs"."id"'),
        );
        assert.ok(read, 'the entries were not read');
        assert.deepEqual(read.params, ['sub-new', 'sub-old']);
        assert.deepEqual([state.writtenOff, state.writtenOffMoving], [[], []]);
    });
});
