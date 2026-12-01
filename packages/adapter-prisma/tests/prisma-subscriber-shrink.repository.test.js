// `PrismaSubscriberShrinkRepository` — what it asks the client for.
//
// The database semantics — one open reduction per subscriber however many runs
// begin it at once, one run holding a claim, two customers confirmed at once
// both recorded — are the contract's, and run against PostgreSQL in
// tests/integration/. What this holds is the translation: that a beginning
// takes the subscriber's lock before it asks for a linked tenant, on the
// caller's transaction, and leaves a second one to the unique key
// (`skipDuplicates`); that a claim, a release and a failure name in their
// `WHERE` the state they expect; and that a customer is marked under the lock
// of the reduction's row, and written only where the mark changes something.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PrismaSubscriberShrinkRepository } from '../dist/index.js';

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
const ROW = {
    id: 'shrink-1',
    subscriberId: 'subscriber-1',
    startedAt: BEGUN,
    claimedAt: null,
    closedAt: null,
    outcome: null,
    abandonedBecause: null,
    customers: [CUSTOMER],
    forgotten: null,
    attempts: 0,
    lastFailureCode: null,
    lastFailureAt: null,
};

/** A client recording every call; `$transaction` hands its callback a client of its own. */
function fakeClient({ linked = 0, inserted = [ROW], updated = 1, row = ROW } = {}, name = 'root') {
    const calls = [];
    const record = (call, answer) => async (args) => {
        calls.push([`${name}:${call}`, args]);
        return answer;
    };
    const client = {
        calls,
        subscriberShrink: {
            createManyAndReturn: record('shrink.createManyAndReturn', inserted),
            findFirst: record('shrink.findFirst', row),
            findMany: record('shrink.findMany', row ? [row] : []),
            findUnique: record('shrink.findUnique', row),
            updateMany: record('shrink.updateMany', { count: updated }),
        },
        subscriberTenant: { count: record('tenant.count', linked) },
        async $queryRaw(strings, ...values) {
            calls.push([`${name}:$queryRaw`, { sql: strings.join('?'), values }]);
            return [];
        },
    };
    if (name === 'root') {
        const own = fakeClient({ linked, inserted, updated, row }, 'own');
        client.own = own;
        client.$transaction = async (fn) => {
            calls.push(['root:$transaction']);
            return fn(own);
        };
    }
    return client;
}

const names = (client) => client.calls.map(([call]) => call);
const argsOf = (client, call) => client.calls.find(([name]) => name === call)?.[1];

describe('a beginning', () => {
    test('locks the subscriber, asks for a linked tenant, then writes — all on the caller’s transaction', async () => {
        const root = fakeClient();
        const tx = fakeClient({}, 'tx');

        const begun = await new PrismaSubscriberShrinkRepository(root).begin(
            'subscriber-1',
            [CUSTOMER],
            BEGUN,
            tx,
        );

        assert.deepEqual(root.calls, []);
        assert.deepEqual(names(tx), [
            'tx:$queryRaw',
            'tx:tenant.count',
            'tx:shrink.createManyAndReturn',
        ]);
        const lock = argsOf(tx, 'tx:$queryRaw');
        assert.match(lock.sql, /FROM "subscribers" WHERE "id" = \? FOR UPDATE/);
        assert.deepEqual(lock.values, ['subscriber-1']);
        assert.deepEqual(argsOf(tx, 'tx:tenant.count'), {
            where: { subscriberId: 'subscriber-1', unlinkedAt: null },
        });
        const written = argsOf(tx, 'tx:shrink.createManyAndReturn');
        assert.equal(written.skipDuplicates, true);
        assert.deepEqual(
            written.data.map(({ id, ...rest }) => [typeof id, rest]),
            [['string', { subscriberId: 'subscriber-1', startedAt: BEGUN, customers: [CUSTOMER] }]],
        );
        assert.deepEqual(begun.customers, [CUSTOMER]);
        assert.equal(begun.id, 'shrink-1');
    });

    test('writes nothing where a tenant is linked', async () => {
        const tx = fakeClient({ linked: 1 }, 'tx');

        const answer = await new PrismaSubscriberShrinkRepository(fakeClient()).begin(
            'subscriber-1',
            [],
            BEGUN,
            tx,
        );

        assert.equal(answer, 'tenant-linked');
        assert.deepEqual(names(tx), ['tx:$queryRaw', 'tx:tenant.count']);
    });

    test('answers that one is under way where the unique key let no row through', async () => {
        const tx = fakeClient({ inserted: [] }, 'tx');

        assert.equal(
            await new PrismaSubscriberShrinkRepository(fakeClient()).begin(
                'subscriber-1',
                [],
                BEGUN,
                tx,
            ),
            'under-way',
        );
    });
});

describe('a claim', () => {
    test('is one update naming an open reduction no run holds freshly, then reads it', async () => {
        const client = fakeClient({ row: { ...ROW, claimedAt: CLAIMED } });

        const claimed = await new PrismaSubscriberShrinkRepository(client).claim(
            'shrink-1',
            CLAIMED,
            STALE_BEFORE,
        );

        assert.deepEqual(names(client), ['root:shrink.updateMany', 'root:shrink.findUnique']);
        assert.deepEqual(argsOf(client, 'root:shrink.updateMany'), {
            where: {
                id: 'shrink-1',
                closedAt: null,
                OR: [{ claimedAt: null }, { claimedAt: { lt: STALE_BEFORE } }],
            },
            data: { claimedAt: CLAIMED },
        });
        assert.deepEqual(claimed.claimedAt, CLAIMED);
    });

    test('that changed nothing answers null, and reads nothing', async () => {
        const client = fakeClient({ updated: 0 });

        assert.equal(
            await new PrismaSubscriberShrinkRepository(client).claim(
                'shrink-1',
                CLAIMED,
                STALE_BEFORE,
            ),
            null,
        );
        assert.deepEqual(names(client), ['root:shrink.updateMany']);
    });

    test('is let go only where it is still the one taken', async () => {
        const client = fakeClient();

        await new PrismaSubscriberShrinkRepository(client).release('shrink-1', CLAIMED);

        assert.deepEqual(client.calls, [
            [
                'root:shrink.updateMany',
                {
                    where: { id: 'shrink-1', closedAt: null, claimedAt: CLAIMED },
                    data: { claimedAt: null },
                },
            ],
        ]);
    });
});

describe('a customer the gateway confirmed gone', () => {
    const mark = (client, customerRef = 'cus_1') =>
        new PrismaSubscriberShrinkRepository(client).markCustomerForgotten(
            'shrink-1',
            'stripe-main',
            customerRef,
            FORGOTTEN,
        );

    test('is marked under the lock of the reduction’s row, in one transaction', async () => {
        const client = fakeClient();

        await mark(client);

        assert.deepEqual(names(client), ['root:$transaction']);
        assert.deepEqual(names(client.own), [
            'own:$queryRaw',
            'own:shrink.findUnique',
            'own:shrink.updateMany',
        ]);
        assert.match(
            argsOf(client.own, 'own:$queryRaw').sql,
            /FROM "subscriber_shrinks" WHERE "id" = \? FOR UPDATE/,
        );
        assert.deepEqual(argsOf(client.own, 'own:shrink.updateMany'), {
            where: { id: 'shrink-1' },
            data: { customers: [{ ...CUSTOMER, forgottenAt: FORGOTTEN.toISOString() }] },
        });
    });

    for (const [what, options, customerRef] of [
        ['the reduction names no such customer', {}, 'cus_9'],
        [
            'it was confirmed before',
            {
                row: {
                    ...ROW,
                    customers: [{ ...CUSTOMER, forgottenAt: '2027-03-08T02:15:02.000Z' }],
                },
            },
            'cus_1',
        ],
        [
            'the reduction is closed',
            {
                row: {
                    ...ROW,
                    closedAt: FORGOTTEN,
                    outcome: 'abandoned',
                    abandonedBecause: 'claim-arose',
                },
            },
            'cus_1',
        ],
        ['there is no such reduction', { row: null }, 'cus_1'],
    ]) {
        test(`is not written where ${what}`, async () => {
            const client = fakeClient(options);

            await mark(client, customerRef);

            assert.deepEqual(names(client.own), ['own:$queryRaw', 'own:shrink.findUnique']);
        });
    }
});

describe('what a run met and what is read', () => {
    test('a failure is one update of an open reduction that counts the attempt', async () => {
        const client = fakeClient();

        await new PrismaSubscriberShrinkRepository(client).recordFailure('shrink-1', {
            code: 'gateway-unreachable',
            at: FORGOTTEN,
        });

        assert.deepEqual(client.calls, [
            [
                'root:shrink.updateMany',
                {
                    where: { id: 'shrink-1', closedAt: null },
                    data: {
                        lastFailureCode: 'gateway-unreachable',
                        lastFailureAt: FORGOTTEN,
                        attempts: { increment: 1 },
                    },
                },
            ],
        ]);
    });

    test('the open reduction is read on the transaction it is given', async () => {
        const root = fakeClient();
        const tx = fakeClient({}, 'tx');
        const repo = new PrismaSubscriberShrinkRepository(root);

        assert.equal((await repo.findOpen('subscriber-1', tx)).id, 'shrink-1');
        assert.deepEqual(root.calls, []);
        assert.deepEqual(argsOf(tx, 'tx:shrink.findFirst').where, {
            subscriberId: 'subscriber-1',
            closedAt: null,
        });
        assert.equal(
            await new PrismaSubscriberShrinkRepository(fakeClient({ row: null })).findOpen(
                'subscriber-1',
            ),
            null,
        );
    });

    test('a subscriber’s reductions are listed the latest begun first', async () => {
        const client = fakeClient();

        const listed = await new PrismaSubscriberShrinkRepository(client).listFor('subscriber-1');

        assert.deepEqual(
            listed.map((each) => each.id),
            ['shrink-1'],
        );
        const asked = argsOf(client, 'root:shrink.findMany');
        assert.deepEqual(
            [asked.where, asked.orderBy],
            [{ subscriberId: 'subscriber-1' }, [{ startedAt: 'desc' }, { id: 'desc' }]],
        );
    });
});
