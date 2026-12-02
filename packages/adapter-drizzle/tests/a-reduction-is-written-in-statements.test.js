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
// changes something, that the candidates are asked for every contact field a
// reduction empties and leave out a subscriber joined into another, and that a
// close takes the subscriber's lock before the reduction's and deletes only
// what was at the customers confirmed gone.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/pg-proxy';

import { SHRUNK_CONTACT_FIELDS } from '@saasicat/core';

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
function recordingDb(script = [], notAdopted = []) {
    const statements = [];
    const db = drizzle(async (sql, params, method) => {
        statements.push({ sql, params, method });
        const answer = script.find(([pattern]) => pattern.test(sql));
        return { rows: answer ? answer[1] : [] };
    });
    db.transaction = async (work) => work(db);
    return { db, statements, repo: new DrizzleSubscriberShrinkRepository(db, notAdopted) };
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

    test('the subscribers whose reduction is under way are those with one not closed, a page after the last', async () => {
        const { repo, statements } = recordingDb([
            [/from "subscriber_shrinks"/i, [['subscriber-1'], ['subscriber-2']]],
        ]);

        const underWay = await repo.listUnderWay({ limit: 2, after: 'subscriber-0' });

        assert.deepEqual(underWay, ['subscriber-1', 'subscriber-2']);
        assert.equal(statements.length, 1);
        assert.match(
            statements[0].sql,
            /where \("subscriber_shrinks"\."closedAt" is null and "subscriber_shrinks"\."subscriberId" > \$1\) order by "subscriber_shrinks"\."subscriberId" asc limit \$2/,
        );
        assert.deepEqual(statements[0].params, ['subscriber-0', 2]);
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

describe('the candidates', () => {
    test('are asked for in one statement that names every contact field a reduction empties', async () => {
        const { repo, statements } = recordingDb([[/from "subscribers"/i, [['s-1'], ['s-2']]]]);

        const found = await repo.listCandidates({ limit: 50, after: 's-0' });

        assert.deepEqual(found, ['s-1', 's-2']);
        assert.equal(statements.length, 1);
        const [{ sql, params }] = statements;
        for (const field of SHRUNK_CONTACT_FIELDS) {
            assert.ok(
                sql.includes(`"subscribers"."${field}" is not null`),
                `${field} is not asked for`,
            );
        }
        assert.match(sql, /"subscribers"\."id" > \$1/);
        assert.match(
            sql,
            /not exists \(select "id" from "subscriber_tenants" where \("subscriber_tenants"\."subscriberId" = "subscribers"\."id" and "subscriber_tenants"\."unlinkedAt" is null\)\)/,
        );
        assert.match(
            sql,
            /not exists \(select "id" from "subscriber_joins" where "subscriber_joins"\."fromSubscriberId" = "subscribers"\."id"\)/,
        );
        assert.match(sql, /exists \(select "id" from "subscriber_payment_methods"/);
        assert.match(sql, /exists \(select "id" from "subscriber_payment_method_setups"/);
        assert.match(
            sql,
            /"subscription_notices"\."deliveredAt" is not null and "subscription_notices"\."recipientsForgottenAt" is null/,
        );
        assert.match(sql, /order by "subscribers"\."id" asc limit \$\d/);
        assert.deepEqual([params[0], params.at(-1)], ['s-0', 50]);
    });

    test('begin with the first where no page is named, and ask for no join where the schema keeps none', async () => {
        const { repo, statements } = recordingDb([], ['SubscriberJoin']);

        assert.deepEqual(await repo.listCandidates({ limit: 10 }), []);

        assert.equal(statements[0].params[0], '');
        assert.ok(!statements[0].sql.includes('subscriber_joins'), 'the joins are asked for');
    });
});

describe('whether a subscriber holds something to forget', () => {
    test('is asked of that subscriber alone, by the lines of the candidates and whether a tenant is linked or not', async () => {
        const { repo, statements } = recordingDb([[/from "subscribers"/i, [['s-1']]]]);

        assert.equal(await repo.holdsSomethingToForget('s-1'), true);

        const [{ sql, params }] = statements;
        assert.match(sql, /where \("subscribers"\."id" = \$1 and \(/);
        for (const field of SHRUNK_CONTACT_FIELDS) {
            assert.ok(
                sql.includes(`"subscribers"."${field}" is not null`),
                `${field} is not asked for`,
            );
        }
        assert.match(sql, /exists \(select "id" from "subscriber_payment_methods"/);
        assert.ok(!sql.includes('"unlinkedAt" is null'), 'a linked tenant is asked about');
        assert.equal(params[0], 's-1');
        assert.equal(await recordingDb().repo.holdsSomethingToForget('s-2'), false);
    });
});

describe('the gateway customers of a subscriber', () => {
    test('are read from its payment methods and setups', async () => {
        const { repo, statements } = recordingDb([
            [/from "subscriber_payment_methods"/i, [['stripe-main', 'cus_1', 'pm_1']]],
            [/from "subscriber_payment_method_setups"/i, [['stripe-main', 'cus_2']]],
        ]);

        const customers = await repo.gatewayCustomersOf('subscriber-1');

        assert.deepEqual(statements.map(kindOf), ['select', 'select']);
        assert.deepEqual(customers, [
            CUSTOMER,
            { ...CUSTOMER, customerRef: 'cus_2', paymentMethodRefs: [] },
        ]);
    });
});

describe('a close', () => {
    const CLOSED = new Date('2027-03-08T02:16:00.000Z');
    const GONE = { ...CUSTOMER, forgottenAt: FORGOTTEN.toISOString() };
    const found = [/^select "subscriberId" from "subscriber_shrinks"/i, [['subscriber-1']]];
    const held = (customers) => [
        /from "subscriber_shrinks" where .* for update/i,
        [row({ customers })],
    ];
    const closedRow = [
        /^update "subscriber_shrinks"/i,
        [row({ closedAt: '2027-03-08 02:16:00', outcome: 'shrunk', customers: [] })],
    ];
    const deleted = [
        [/^delete from "subscriber_payment_methods"/i, [['m-1'], ['m-2']]],
        [/^delete from "subscriber_payment_method_setups"/i, [['u-1']]],
    ];

    test('locks the subscriber, then the reduction, and shrinks: rows at the customers gone, then the record', async () => {
        const { db, repo, statements } = recordingDb([found, held([GONE]), ...deleted, closedRow]);

        const closed = await repo.close('shrink-1', { outcome: 'shrunk', notices: 4 }, CLOSED, db);

        assert.deepEqual(statements.map(kindOf), [
            'select',
            'select',
            'select',
            'select',
            'delete',
            'delete',
            'update',
        ]);
        assert.match(
            statements[1].sql,
            /from "subscribers" where "subscribers"\."id" = \$1 for update/i,
        );
        assert.match(
            statements[2].sql,
            /from "subscriber_shrinks" where "subscriber_shrinks"\."id" = \$1 for update/i,
        );
        assert.match(statements[3].sql, /"subscriber_tenants"\."unlinkedAt" is null/);
        for (const statement of [statements[4], statements[5]]) {
            assert.match(
                statement.sql,
                /"subscriberId" = \$1 and \(".*"\."gatewayAccount" = \$2 and ".*"\."customerRef" = \$3\)/,
            );
            assert.deepEqual(statement.params, ['subscriber-1', 'stripe-main', 'cus_1']);
        }
        const written = statements[6].params;
        assert.ok(
            written.includes(
                JSON.stringify({
                    contact: [],
                    paymentMethods: 2,
                    paymentMethodSetups: 1,
                    notices: 4,
                    gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
                }),
            ),
            'what was forgotten was not written',
        );
        assert.ok(written.includes('[]'), 'the customers were not emptied');
        assert.deepEqual([closed.outcome, closed.customers], ['shrunk', []]);
    });

    test('forgets nothing where a tenant is linked by then, and says so', async () => {
        const { db, repo, statements } = recordingDb([
            found,
            held([GONE]),
            [/from "subscriber_tenants"/i, [['link-1']]],
        ]);

        assert.equal(
            await repo.close('shrink-1', { outcome: 'shrunk', notices: 0 }, CLOSED, db),
            'tenant-linked',
        );
        assert.deepEqual(statements.map(kindOf), ['select', 'select', 'select', 'select']);
    });

    test('abandons without asking for a tenant, and deletes no row where no customer was confirmed gone', async () => {
        const { db, repo, statements } = recordingDb([found, held([CUSTOMER]), closedRow]);

        await repo.close('shrink-1', { outcome: 'abandoned', because: 'claim-arose' }, CLOSED, db);

        assert.deepEqual(statements.map(kindOf), ['select', 'select', 'select', 'update']);
        assert.ok(statements[3].params.includes('claim-arose'), 'the reason was not written');
    });

    for (const [what, script, kinds] of [
        ['there is no such reduction', [], ['select']],
        [
            'it is closed already',
            [
                found,
                [
                    /from "subscriber_shrinks" where .* for update/i,
                    [
                        row({
                            closedAt: '2027-03-08 02:16:00',
                            outcome: 'abandoned',
                            because: 'claim-arose',
                        }),
                    ],
                ],
            ],
            ['select', 'select', 'select'],
        ],
    ]) {
        test(`answers null and writes nothing where ${what}`, async () => {
            const { db, repo, statements } = recordingDb(script);

            assert.equal(
                await repo.close('shrink-1', { outcome: 'shrunk', notices: 0 }, CLOSED, db),
                null,
            );
            assert.deepEqual(statements.map(kindOf), kinds);
        });
    }
});
