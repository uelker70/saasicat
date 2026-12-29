// `PrismaSubscriptionBundleRepository.endNow`, `moveToVersion`,
// `scheduleVersion`, `unscheduleVersion`, `openFirstPeriod` and
// `openNextPeriod` answer the booking as the write left it, read on the client
// it was written on.
//
// An application that serves its tenants under row-level security overrides
// `findById` for its own requests: the override reads through a frame of its
// own, beside any transaction, and so sees a row as it was committed. A row
// written on the platform's transaction is not committed yet when it is read
// back; read through that override, it would answer the booking as it stood
// before the write. The database semantics of the writes themselves are the
// contract's, against PostgreSQL in tests/integration/.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PrismaSubscriptionBundleRepository } from '../dist/index.js';

const DECLARED = new Date('2026-12-01T00:00:00.000Z');
const NOW = new Date('2026-11-16T00:00:00.000Z');

const BOOKING = {
    id: 'sb-1',
    subscriptionId: 'sub-1',
    bundleVersionId: 'bv-dms',
    startedAt: new Date('2026-11-01T00:00:00.000Z'),
    minimumTermEndsAt: null,
    billingCycle: 'MONTHLY',
    currentPeriodStart: new Date('2026-11-01T00:00:00.000Z'),
    currentPeriodEnd: DECLARED,
    canceledAt: new Date('2026-11-10T00:00:00.000Z'),
    canceledEffectiveAt: DECLARED,
    pendingBundleVersionId: null,
    pendingVersionEffectiveAt: null,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
};

/** A client holding `row`, whose writes change it in place, as a transaction sees its own writes. */
function clientOver(row) {
    return {
        subscriptionBundle: {
            async updateMany({ where, data }) {
                if (where.id !== row.id) return { count: 0 };
                Object.assign(row, data);
                return { count: 1 };
            },
            findUnique: async ({ where }) => (where.id === row.id ? { ...row } : null),
        },
    };
}

/**
 * The store of an application that reads `findById` beside any transaction,
 * on the committed row, as a store under row-level security does for its own
 * requests.
 */
class ReadsBesideTheTransaction extends PrismaSubscriptionBundleRepository {
    constructor(root, committed) {
        super(root);
        this.committed = committed;
    }

    async findById() {
        return { ...this.committed };
    }
}

test('an end at once on a transaction answers the booking as the end left it, whatever `findById` answers', async () => {
    const committed = { ...BOOKING };
    const onTheTransaction = { ...BOOKING };
    const store = new ReadsBesideTheTransaction(clientOver(committed), committed);

    const ended = await store.endNow(
        BOOKING.id,
        { at: NOW, expectedCanceledEffectiveAt: DECLARED },
        clientOver(onTheTransaction),
    );

    assert.deepEqual(
        [ended.canceledAt, ended.canceledEffectiveAt],
        [NOW, NOW],
        'the answer is the booking as it stood before the end',
    );
    assert.equal(
        committed.canceledEffectiveAt,
        DECLARED,
        'the end was written beside its transaction',
    );
});

const SWITCHED = 'bv-dms-2';
const SCHEDULED = { pendingBundleVersionId: SWITCHED, pendingVersionEffectiveAt: DECLARED };
for (const [what, before, write, written] of [
    [
        'a move to another version',
        {},
        (store, tx) =>
            store.moveToVersion(BOOKING.id, BOOKING.bundleVersionId, SWITCHED, undefined, tx),
        { bundleVersionId: SWITCHED },
    ],
    [
        'the scheduling of a switch',
        {},
        (store, tx) =>
            store.scheduleVersion(
                BOOKING.id,
                {
                    from: BOOKING.bundleVersionId,
                    to: SWITCHED,
                    effectiveAt: DECLARED,
                    agreement: { termsVersion: null, cancellationNoticeDays: 14, agreedAt: NOW },
                },
                tx,
            ),
        SCHEDULED,
    ],
    [
        'the clearing of a switch',
        SCHEDULED,
        (store, tx) => store.unscheduleVersion(BOOKING.id, SWITCHED, tx),
        { pendingBundleVersionId: null, pendingVersionEffectiveAt: null },
    ],
]) {
    test(`${what} on a transaction answers the booking as it left it, whatever \`findById\` answers`, async () => {
        const read = { ...BOOKING, ...before };
        const committed = { ...read };
        const store = new ReadsBesideTheTransaction(clientOver(committed), committed);

        const answered = await write(store, clientOver({ ...read }));

        for (const [field, value] of Object.entries(written)) {
            assert.deepEqual(answered[field], value, `${field} as it stood before the write`);
        }
        assert.deepEqual(committed, read, 'it was written beside its transaction');
    });
}

const FIRST = { currentPeriodStart: null, currentPeriodEnd: null };
const OVER = {
    currentPeriodStart: new Date('2026-10-16T00:00:00.000Z'),
    currentPeriodEnd: NOW,
};
for (const [what, before, open] of [
    ['a first period', FIRST, (store, input, tx) => store.openFirstPeriod(BOOKING.id, input, tx)],
    [
        'the next period',
        OVER,
        (store, input, tx) =>
            store.openNextPeriod(BOOKING.id, { ...input, expectedPeriodEnd: NOW }, tx),
    ],
]) {
    test(`${what} opened on a transaction answers the booking with it, whatever \`findById\` answers`, async () => {
        const read = { ...BOOKING, ...before, canceledAt: null, canceledEffectiveAt: null };
        const committed = { ...read };
        const store = new ReadsBesideTheTransaction(clientOver(committed), committed);

        const opened = await open(
            store,
            {
                subscriptionId: BOOKING.subscriptionId,
                whileCancellation: read,
                periodStart: NOW,
                periodEnd: DECLARED,
            },
            clientOver({ ...read }),
        );

        assert.deepEqual(
            [opened.currentPeriodStart, opened.currentPeriodEnd],
            [NOW, DECLARED],
            'the answer is the booking as it stood before the write',
        );
        assert.deepEqual(committed, read, 'the period was written beside its transaction');
    });
}
