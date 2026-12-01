// What `DrizzleSubscriberShrinkRepository` asks the database, statement by
// statement, through Drizzle's own query builder and a transport that records
// what it would send.
//
// Whether the statements hold under concurrency is the persistence contract's
// to prove against PostgreSQL. These cases pin what can be read off the
// statements without one: that a beginning locks the subscriber before it asks
// for a linked tenant and leaves a second reduction to the unique key, which
// state a claim, a release and a failure name, and that a customer is marked
// under the lock of the reduction's row and written only where the mark
// changes something.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/pg-proxy';

import { DrizzleSubscriberShrinkRepository } from '../dist/index.js';

const BEGUN = new Date('2027-03-08T02:15:00.000Z');
const CLAIMED = new Date('2027-03-08T02:15:01.000Z');
const STALE_BEFORE = new Date('2027-03-08T02:00:01.000Z');
const FORGOTTEN = new Date('2027-03-08T02:15:04.000Z');
const CUSTOMER = {
    gatewayAccount: 'stripe-main',
    customerRef: 'cus_1',
    paymentMethodRefs: ['pm_1'],
    forgottenAt: null,
};

/** A `subscriber_shrinks` row as the driver hands it over, in the order of its columns. */
const row = ({
    claimedAt = null,
    closedAt = null,
    outcome = null,
    because = null,
    customers = [CUSTOMER],
} = {}) => [
    'shrink-1',
    'subscriber-1',
    '2027-03-08 02:15:00',
    claimedAt,
    closedAt,
    outcome,
    because,
    customers,
    null,
    0,
    null,
    null,
];

/**
 * A database that records every statement and answers from `script`: the first
 * entry whose pattern the statement matches gives its rows. A transaction runs
 * on the same recorder — the statements are what is asked, not how it is
 * isolated.
 */
function recordingDb(script = []) {
    const statements = [];
    const db = drizzle(async (sql, params, method) => {
        statements.push({ sql, params, method });
        const answer = script.find(([pattern]) => pattern.test(sql));
        return { rows: answer ? answer[1] : [] };
    });
    db.transaction = async (work) => work(db);
    return { db, statements, repo: new DrizzleSubscriberShrinkRepository(db) };
}

const kindOf = ({ sql }) => sql.trim().split(/\s/, 1)[0].toLowerCase();

describe('a beginning', () => {
    const noLink = [/from "subscriber_tenants"/i, []];
    const inserted = [/^insert into "subscriber_shrinks"/i, [row()]];

    test('locks the subscriber, asks for a linked tenant, then writes past a reduction already open', async () => {
        const { db, repo, statements } = recordingDb([noLink, inserted]);

        const begun = await repo.begin('subscriber-1', [CUSTOMER], BEGUN, db);

        assert.deepEqual(statements.map(kindOf), ['select', 'select', 'insert']);
        assert.match(
            statements[0].sql,
            /from "subscribers" where "subscribers"\."id" = \$1 for update/i,
        );
        assert.match(statements[1].sql, /"subscriber_tenants"\."unlinkedAt" is null/);
        assert.match(statements[2].sql, /on conflict do nothing returning/i);
        assert.ok(
            statements[2].params.includes(JSON.stringify([CUSTOMER])),
            'the customers were not written',
        );
        assert.deepEqual(
            [begun.id, begun.startedAt, begun.customers],
            ['shrink-1', BEGUN, [CUSTOMER]],
        );
    });

    test('writes nothing where a tenant is linked', async () => {
        const { db, repo, statements } = recordingDb([
            [/from "subscriber_tenants"/i, [['link-1']]],
        ]);

        assert.equal(await repo.begin('subscriber-1', [], BEGUN, db), 'tenant-linked');
        assert.deepEqual(statements.map(kindOf), ['select', 'select']);
    });

    test('answers that one is under way where the unique key let no row through', async () => {
        const { db, repo } = recordingDb([noLink]);

        assert.equal(await repo.begin('subscriber-1', [], BEGUN, db), 'under-way');
    });
});

describe('a claim', () => {
    test('is one update naming an open reduction no run holds freshly', async () => {
        const { repo, statements } = recordingDb([
            [/^update "subscriber_shrinks"/i, [row({ claimedAt: '2027-03-08 02:15:01' })]],
        ]);

        const claimed = await repo.claim('shrink-1', CLAIMED, STALE_BEFORE);

        assert.equal(statements.length, 1);
        assert.match(statements[0].sql, /"closedAt" is null/);
        assert.match(
            statements[0].sql,
            /\("subscriber_shrinks"\."claimedAt" is null or "subscriber_shrinks"\."claimedAt" < \$\d\)/,
        );
        assert.deepEqual(claimed.claimedAt, CLAIMED);
    });

    test('that changed nothing answers null', async () => {
        const { repo } = recordingDb();

        assert.equal(await repo.claim('shrink-1', CLAIMED, STALE_BEFORE), null);
    });

    test('is let go only where it is still the one taken', async () => {
        const { repo, statements } = recordingDb();

        await repo.release('shrink-1', CLAIMED);

        assert.equal(statements.length, 1);
        assert.match(statements[0].sql, /set "claimedAt" = \$1/);
        assert.match(
            statements[0].sql,
            /"closedAt" is null and "subscriber_shrinks"\."claimedAt" = \$\d/,
        );
        assert.equal(statements[0].params[0], null);
    });
});

describe('a customer the gateway confirmed gone', () => {
    const mark = (repo, customerRef = 'cus_1') =>
        repo.markCustomerForgotten('shrink-1', 'stripe-main', customerRef, FORGOTTEN);

    test('is marked under the lock of the reduction’s row', async () => {
        const { repo, statements } = recordingDb([[/for update/i, [row()]]]);

        await mark(repo);

        assert.deepEqual(statements.map(kindOf), ['select', 'update']);
        assert.match(
            statements[0].sql,
            /from "subscriber_shrinks" where "subscriber_shrinks"\."id" = \$1 for update/i,
        );
        assert.ok(
            statements[1].params.includes(
                JSON.stringify([{ ...CUSTOMER, forgottenAt: FORGOTTEN.toISOString() }]),
            ),
            'the moment was not written',
        );
    });

    for (const [what, found, customerRef] of [
        ['the reduction names no such customer', [row()], 'cus_9'],
        [
            'it was confirmed before',
            [row({ customers: [{ ...CUSTOMER, forgottenAt: '2027-03-08T02:15:02.000Z' }] })],
            'cus_1',
        ],
        [
            'the reduction is closed',
            [
                row({
                    closedAt: '2027-03-08 02:16:00',
                    outcome: 'abandoned',
                    because: 'claim-arose',
                }),
            ],
            'cus_1',
        ],
        ['there is no such reduction', [], 'cus_1'],
    ]) {
        test(`is not written where ${what}`, async () => {
            const { repo, statements } = recordingDb([[/for update/i, found]]);

            await mark(repo, customerRef);

            assert.deepEqual(statements.map(kindOf), ['select']);
        });
    }
});

describe('what a run met and what is read', () => {
    test('a failure is one update of an open reduction that counts the attempt', async () => {
        const { repo, statements } = recordingDb();

        await repo.recordFailure('shrink-1', { code: 'gateway-unreachable', at: FORGOTTEN });

        assert.equal(statements.length, 1);
        assert.match(statements[0].sql, /"attempts" = "subscriber_shrinks"\."attempts" \+ 1/);
        assert.match(statements[0].sql, /"subscriber_shrinks"\."closedAt" is null/);
        assert.ok(statements[0].params.includes('gateway-unreachable'));
    });

    test('the open reduction is the one not closed, or none', async () => {
        const found = recordingDb([[/from "subscriber_shrinks"/i, [row()]]]);
        assert.equal((await found.repo.findOpen('subscriber-1')).id, 'shrink-1');
        assert.match(
            found.statements[0].sql,
            /"subscriberId" = \$1 and "subscriber_shrinks"\."closedAt" is null/,
        );

        assert.equal(await recordingDb().repo.findOpen('subscriber-1'), null);
    });

    test('a subscriber’s reductions are listed the latest begun first', async () => {
        const { repo, statements } = recordingDb([[/from "subscriber_shrinks"/i, [row()]]]);

        const listed = await repo.listFor('subscriber-1');

        assert.deepEqual(
            listed.map((each) => each.id),
            ['shrink-1'],
        );
        assert.match(
            statements[0].sql,
            /order by "subscriber_shrinks"\."startedAt" desc, "subscriber_shrinks"\."id" desc/,
        );
    });
});
