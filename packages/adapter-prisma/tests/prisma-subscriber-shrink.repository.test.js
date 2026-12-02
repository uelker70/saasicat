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
// of the reduction's row, and written only where the mark changes something;
// that the candidates are asked for every contact field a reduction empties and
// never include a subscriber joined into another; and that a close takes the
// subscriber's lock before the reduction's, deletes only what was at the
// customers confirmed gone, and empties the contact only where it shrinks.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SHRUNK_CONTACT_FIELDS } from '@saasicat/core';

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

/** The contact of the subscriber as its row holds it: an address without a second line. */
const CONTACT = {
    addressLine1: 'Hauptstraße 1',
    addressLine2: null,
    postalCode: '10115',
    city: 'Berlin',
    invoiceEmail: 'billing@example.com',
};

/**
 * A client recording every call; `$transaction` hands its callback a client of
 * its own. `raw` are the answers of its raw queries, in turn; `joined` the
 * subscribers a join names as joined; `contact` the subscriber's contact row.
 */
function fakeClient(
    {
        linked = 0,
        inserted = [ROW],
        updated = 1,
        row = ROW,
        raw = [],
        joined = [],
        contact = CONTACT,
        methods = [],
        setups = [],
    } = {},
    name = 'root',
) {
    const calls = [];
    const answers = [...raw];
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
            async update(args) {
                calls.push([`${name}:shrink.update`, args]);
                return { ...row, ...args.data };
            },
        },
        subscriber: {
            findUnique: record('subscriber.findUnique', contact),
            updateMany: record('subscriber.updateMany', { count: 1 }),
        },
        subscriberTenant: { count: record('tenant.count', linked) },
        subscriberPaymentMethod: {
            findMany: record('method.findMany', methods),
            deleteMany: record('method.deleteMany', { count: 2 }),
        },
        subscriberPaymentMethodSetup: {
            findMany: record('setup.findMany', setups),
            deleteMany: record('setup.deleteMany', { count: 1 }),
        },
        subscriberJoin: {
            findMany: record(
                'join.findMany',
                joined.map((fromSubscriberId) => ({ fromSubscriberId })),
            ),
        },
        async $queryRaw(strings, ...values) {
            calls.push([`${name}:$queryRaw`, { sql: strings.join('?'), values }]);
            return answers.shift() ?? [];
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
const allArgsOf = (client, call) =>
    client.calls.filter(([name]) => name === call).map(([, args]) => args);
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

    test('the subscribers whose reduction is under way are the ones with one not closed, a page after the last', async () => {
        const client = fakeClient();

        const underWay = await new PrismaSubscriberShrinkRepository(client).listUnderWay({
            limit: 2,
            after: 'subscriber-0',
        });

        assert.deepEqual(underWay, [ROW.subscriberId]);
        const asked = argsOf(client, 'root:shrink.findMany');
        assert.deepEqual(
            [asked.where, asked.orderBy, asked.take],
            [{ closedAt: null, subscriberId: { gt: 'subscriber-0' } }, { subscriberId: 'asc' }, 2],
        );
        const first = fakeClient();
        await new PrismaSubscriberShrinkRepository(first).listUnderWay({ limit: 2 });
        assert.deepEqual(argsOf(first, 'root:shrink.findMany').where.subscriberId, { gt: '' });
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

describe('the candidates', () => {
    const ids = (...list) => list.map((id) => ({ id }));

    test('are asked for in one statement that names every contact field a reduction empties', async () => {
        const client = fakeClient({ raw: [ids('s-1')] });

        const found = await new PrismaSubscriberShrinkRepository(client).listCandidates({
            limit: 50,
            after: 's-0',
        });

        assert.deepEqual(found, ['s-1']);
        const [asked] = allArgsOf(client, 'root:$queryRaw');
        assert.deepEqual(asked.values, ['s-0', null, null, 50]);
        for (const field of SHRUNK_CONTACT_FIELDS) {
            assert.ok(asked.sql.includes(`s."${field}" IS NOT NULL`), `${field} is not asked for`);
        }
        assert.match(
            asked.sql,
            /\?::text IS NULL AND NOT EXISTS \(\s+SELECT 1 FROM "subscriber_tenants" live/,
        );
        assert.match(asked.sql, /live\."unlinkedAt" IS NULL/);
        assert.match(asked.sql, /FROM "subscriber_payment_methods" method/);
        assert.match(asked.sql, /FROM "subscriber_payment_method_setups" setup/);
        assert.match(asked.sql, /notice\."deliveredAt" IS NOT NULL/);
        assert.match(asked.sql, /notice\."recipientsForgottenAt" IS NULL/);
        assert.match(asked.sql, /ORDER BY s\."id"\s+LIMIT \?/);
    });

    test('begin with the first where no page is named', async () => {
        const client = fakeClient();

        await new PrismaSubscriberShrinkRepository(client).listCandidates({ limit: 10 });

        assert.deepEqual(allArgsOf(client, 'root:$queryRaw')[0].values, ['', null, null, 10]);
    });

    test('leave out a subscriber joined into another, and fill the page from what follows', async () => {
        const client = fakeClient({ raw: [ids('s-1', 's-2'), ids('s-3')], joined: ['s-1'] });

        const found = await new PrismaSubscriberShrinkRepository(client).listCandidates({
            limit: 2,
        });

        assert.deepEqual(found, ['s-2', 's-3']);
        assert.deepEqual(
            allArgsOf(client, 'root:$queryRaw').map((asked) => asked.values),
            [
                ['', null, null, 2],
                ['s-2', null, null, 2],
            ],
        );
        assert.deepEqual(allArgsOf(client, 'root:join.findMany')[0].where, {
            fromSubscriberId: { in: ['s-1', 's-2'] },
        });
    });

    test('are a full page at most, and what a later page would hold is left to it', async () => {
        const client = fakeClient({ raw: [ids('s-1', 's-2'), ids('s-3', 's-4')], joined: ['s-1'] });

        assert.deepEqual(
            await new PrismaSubscriberShrinkRepository(client).listCandidates({ limit: 2 }),
            ['s-2', 's-3'],
        );
    });

    test('ask for no join where the schema keeps none', async () => {
        const client = fakeClient({ raw: [ids('s-1')] });

        const found = await new PrismaSubscriberShrinkRepository(client, [
            'SubscriberJoin',
        ]).listCandidates({ limit: 2 });

        assert.deepEqual(found, ['s-1']);
        assert.deepEqual(allArgsOf(client, 'root:join.findMany'), []);
    });
});

describe('whether a subscriber holds something to forget', () => {
    test('is asked with the statement of the candidates, of that subscriber alone and whether a tenant is linked or not', async () => {
        const root = fakeClient();
        const tx = fakeClient({ raw: [[{ id: 's-1' }]] }, 'tx');
        const repo = new PrismaSubscriberShrinkRepository(root);

        assert.equal(await repo.holdsSomethingToForget('s-1', tx), true);

        assert.deepEqual(root.calls, []);
        const [asked] = allArgsOf(tx, 'tx:$queryRaw');
        assert.deepEqual(asked.values, ['', 's-1', 's-1', 1]);
        assert.match(asked.sql, /s\."id" = \?\s+OR \(\?::text IS NULL AND NOT EXISTS/);
        assert.equal(await repo.holdsSomethingToForget('s-2', fakeClient({}, 'tx')), false);
    });
});

describe('the gateway customers of a subscriber', () => {
    test('are read from its payment methods and setups on the transaction given', async () => {
        const root = fakeClient();
        const tx = fakeClient(
            {
                methods: [{ ...CUSTOMER, paymentMethodRef: 'pm_1' }],
                setups: [{ gatewayAccount: 'stripe-main', customerRef: 'cus_2' }],
            },
            'tx',
        );

        const customers = await new PrismaSubscriberShrinkRepository(root).gatewayCustomersOf(
            'subscriber-1',
            tx,
        );

        assert.deepEqual(root.calls, []);
        assert.deepEqual(names(tx), ['tx:method.findMany', 'tx:setup.findMany']);
        assert.deepEqual(customers, [
            CUSTOMER,
            { ...CUSTOMER, customerRef: 'cus_2', paymentMethodRefs: [] },
        ]);
    });
});

describe('a close', () => {
    const CLOSED = new Date('2027-03-08T02:16:00.000Z');
    const GONE = { ...CUSTOMER, forgottenAt: FORGOTTEN.toISOString() };
    const close = (tx, how = { outcome: 'shrunk', notices: 4 }) =>
        new PrismaSubscriberShrinkRepository(fakeClient()).close('shrink-1', how, CLOSED, tx);

    test('locks the subscriber, then the reduction, and shrinks: rows at the customers gone, the contact, the record', async () => {
        const tx = fakeClient({ row: { ...ROW, customers: [GONE] } }, 'tx');

        const closed = await close(tx);

        assert.deepEqual(names(tx), [
            'tx:shrink.findUnique',
            'tx:$queryRaw',
            'tx:$queryRaw',
            'tx:shrink.findUnique',
            'tx:tenant.count',
            'tx:method.deleteMany',
            'tx:setup.deleteMany',
            'tx:subscriber.findUnique',
            'tx:subscriber.updateMany',
            'tx:shrink.update',
        ]);
        const [subscriberLock, rowLock] = allArgsOf(tx, 'tx:$queryRaw');
        assert.match(subscriberLock.sql, /FROM "subscribers" WHERE "id" = \? FOR UPDATE/);
        assert.deepEqual(subscriberLock.values, ['subscriber-1']);
        assert.match(rowLock.sql, /FROM "subscriber_shrinks" WHERE "id" = \? FOR UPDATE/);
        const theirs = {
            where: {
                subscriberId: 'subscriber-1',
                OR: [{ gatewayAccount: 'stripe-main', customerRef: 'cus_1' }],
            },
        };
        assert.deepEqual(argsOf(tx, 'tx:method.deleteMany'), theirs);
        assert.deepEqual(argsOf(tx, 'tx:setup.deleteMany'), theirs);
        assert.deepEqual(argsOf(tx, 'tx:subscriber.updateMany'), {
            where: { id: 'subscriber-1' },
            data: Object.fromEntries(SHRUNK_CONTACT_FIELDS.map((field) => [field, null])),
        });
        assert.deepEqual(argsOf(tx, 'tx:shrink.update').data, {
            closedAt: CLOSED,
            claimedAt: null,
            outcome: 'shrunk',
            abandonedBecause: null,
            customers: [],
            forgotten: {
                contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
                paymentMethods: 2,
                paymentMethodSetups: 1,
                notices: 4,
                gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
            },
        });
        assert.deepEqual(
            [closed.outcome, closed.closedAt, closed.customers],
            ['shrunk', CLOSED, []],
        );
    });

    test('forgets nothing where a tenant is linked by then, and says so', async () => {
        const tx = fakeClient({ row: { ...ROW, customers: [GONE] }, linked: 1 }, 'tx');

        assert.equal(await close(tx), 'tenant-linked');
        assert.equal(names(tx).at(-1), 'tx:tenant.count');
    });

    test('abandons without asking for a tenant or touching the contact', async () => {
        const tx = fakeClient({ row: { ...ROW, customers: [GONE] } }, 'tx');

        await close(tx, { outcome: 'abandoned', because: 'claim-arose' });

        assert.deepEqual(names(tx).slice(4), [
            'tx:method.deleteMany',
            'tx:setup.deleteMany',
            'tx:shrink.update',
        ]);
        const { data } = argsOf(tx, 'tx:shrink.update');
        assert.deepEqual(
            [data.outcome, data.abandonedBecause, data.forgotten.contact, data.forgotten.notices],
            ['abandoned', 'claim-arose', [], 0],
        );
    });

    test('deletes no row where no customer was confirmed gone, and writes no contact that is empty already', async () => {
        const empty = Object.fromEntries(SHRUNK_CONTACT_FIELDS.map((field) => [field, null]));
        const tx = fakeClient({ contact: empty }, 'tx');

        await close(tx, { outcome: 'shrunk', notices: 0 });

        assert.deepEqual(names(tx).slice(4), [
            'tx:tenant.count',
            'tx:subscriber.findUnique',
            'tx:shrink.update',
        ]);
        assert.deepEqual(argsOf(tx, 'tx:shrink.update').data.forgotten, {
            contact: [],
            paymentMethods: 0,
            paymentMethodSetups: 0,
            notices: 0,
            gatewayCustomers: [],
        });
    });

    for (const [what, options, calls] of [
        ['there is no such reduction', { row: null }, ['tx:shrink.findUnique']],
        [
            'it is closed already',
            {
                row: {
                    ...ROW,
                    closedAt: CLOSED,
                    outcome: 'abandoned',
                    abandonedBecause: 'claim-arose',
                    forgotten: null,
                },
            },
            ['tx:shrink.findUnique', 'tx:$queryRaw', 'tx:$queryRaw', 'tx:shrink.findUnique'],
        ],
    ]) {
        test(`answers null and writes nothing where ${what}`, async () => {
            const tx = fakeClient(options, 'tx');

            assert.equal(await close(tx), null);
            assert.deepEqual(names(tx), calls);
        });
    }
});
