// A write under the lock on a subscription that takes the lock again waits for
// the row it holds itself, and the database reports no deadlock: it sees one
// transaction wait and another do nothing. So the lock refuses at once, whoever
// asks for it, from whichever of its entries — and only there: what is decided
// before the lock may take it, and another request is not held up.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { anInstallationInMemory } from './helpers/a-contract-ends-with-its-subscription.js';
import { firstContractsOver } from './helpers/a-first-contract-beside-an-end.js';
import { aLockOver, race, rowLocks, untilSettled } from './helpers/row-locks.js';
import { TENANT } from './helpers/subscription-return.js';

const AT = new Date('2026-11-16T00:00:00.000Z');
const TAKEN_INSIDE = {
    name: 'Error',
    message:
        'The lock on a subscription is taken inside itself; the inner write would wait for its ' +
        'own transaction.',
};
const DECIDED = async () => 'decided';
const WRITTEN = async () => 'written';

/** Every entry of the lock: `take(lock, tenantId, write, decide)`. */
const ENTRIES = {
    book: (lock, tenantId, write = WRITTEN, decide = DECIDED) => lock.book(tenantId, decide, write),
    decideUntilItHolds: (lock, tenantId, write = WRITTEN, decide = DECIDED) =>
        lock.decideUntilItHolds(tenantId, AT, decide, write),
    writeAsDecided: (lock, tenantId, write = WRITTEN, decide = DECIDED) =>
        lock.writeAsDecided(tenantId, AT, decide, write),
    writeAsItStands: (lock, tenantId, write = WRITTEN) => lock.writeAsItStands(tenantId, write),
};
const THAT_DECIDE = Object.entries(ENTRIES).filter(([name]) => name !== 'writeAsItStands');

function twoTenants() {
    const locks = rowLocks();
    const rows = {
        t1: { id: 'sub-1', status: 'ACTIVE' },
        t2: { id: 'sub-2', status: 'ACTIVE' },
    };
    return { locks, lockOf: (who) => aLockOver(locks, rows, who) };
}

/** What `promise` is refused with, told apart from one that waits for ever. */
async function settled(promise) {
    const pending = Symbol('waits for ever');
    await untilSettled(promise);
    const answer = await Promise.race([
        promise.then(
            (value) => ({ value }),
            (error) => ({ error }),
        ),
        new Promise((resolve) => setImmediate(resolve, pending)),
    ]);
    assert.notEqual(answer, pending, 'it waits for its own transaction');
    return answer;
}

describe('the lock on a subscription, taken inside a write under it', () => {
    for (const [outer, takeOuter] of Object.entries(ENTRIES)) {
        for (const [inner, takeInner] of Object.entries(ENTRIES)) {
            test(`${inner} inside ${outer}: refused at once, before it reads or decides anything`, async () => {
                const { locks, lockOf } = twoTenants();
                let isDecidedInside = false;

                const { error } = await settled(
                    takeOuter(lockOf('outer'), 't1', () =>
                        takeInner(lockOf('inner'), 't1', WRITTEN, async () => {
                            isDecidedInside = true;
                        }),
                    ),
                );

                assert.deepEqual({ name: error?.name, message: error?.message }, TAKEN_INSIDE);
                assert.equal(isDecidedInside, false);
                assert.deepEqual(
                    locks.events.map(([what, who]) => [what, who]),
                    [
                        ['asks', 'outer'],
                        ['holds', 'outer'],
                        ['lets go', 'outer'],
                    ],
                );
            });
        }
    }

    test('for another tenant: refused the same, since two such writes could wait for each other', async () => {
        const { lockOf } = twoTenants();

        const { error } = await settled(
            lockOf('outer').book('t1', DECIDED, () => lockOf('inner').book('t2', DECIDED, WRITTEN)),
        );

        assert.equal(error?.message, TAKEN_INSIDE.message);
    });

    test('is free again once the write was refused', async () => {
        const { lockOf } = twoTenants();
        const lock = lockOf('outer');
        await settled(lock.book('t1', DECIDED, () => lock.book('t1', DECIDED, WRITTEN)));

        assert.equal((await lock.book('t1', DECIDED, WRITTEN)).written, 'written');
    });
});

describe('a first contract asked for inside a write under the lock', () => {
    const FROM = new Date('2026-11-16T00:00:00.000Z');
    const asksForOne = (installation) =>
        firstContractsOver(installation).freezeOnPlanChange(TENANT, 'STANDARD', 'MONTHLY', FROM);

    test('of the same tenant, or of another: refused at once, and none is written', async () => {
        for (const holder of ['t1', 't2']) {
            const { lockOf } = twoTenants();
            const installation = anInstallationInMemory();

            const { error } = await settled(
                lockOf('outer').writeAsItStands(holder, () => asksForOne(installation)),
            );

            assert.equal(error?.message, TAKEN_INSIDE.message);
            assert.deepEqual(await installation.ports.contracts.list({ tenantId: TENANT }), []);
        }
    });

    test('beside a write of another tenant that holds its own: it does not wait', async () => {
        const { locks, lockOf } = twoTenants();
        const installation = anInstallationInMemory();

        const [held, asked] = await race(
            locks,
            { who: 'other', run: () => lockOf('other').writeAsItStands('t2', WRITTEN) },
            { who: 'none', run: () => asksForOne(installation) },
        );

        assert.equal(held.value, 'written');
        assert.equal(asked.status, 'fulfilled', String(asked.reason));
        assert.equal((await installation.ports.contracts.list({ tenantId: TENANT })).length, 1);
    });
});

describe('the lock on a subscription, taken where nothing holds it', () => {
    for (const [name, take] of THAT_DECIDE) {
        test(`by what ${name} decides, as an account or a run does that is brought up to date first`, async () => {
            const { lockOf } = twoTenants();
            const decided = [];

            const { value } = await settled(
                take(lockOf('outer'), 't1', WRITTEN, async () => {
                    for (const [inner, takeInner] of Object.entries(ENTRIES)) {
                        await takeInner(lockOf('inner'), 't1');
                        decided.push(inner);
                    }
                    return 'decided';
                }),
            );

            assert.equal(value.written, 'written');
            assert.deepEqual(decided, Object.keys(ENTRIES));
        });
    }

    test('by what follows a write that is committed', async () => {
        const { lockOf } = twoTenants();
        const lock = lockOf('outer');

        const answers = [];
        for (const take of Object.values(ENTRIES)) answers.push(await settled(take(lock, 't1')));

        assert.deepEqual(
            answers.map(({ error }) => error),
            [undefined, undefined, undefined, undefined],
        );
    });

    test('by another request while one holds it: of the same tenant it waits, of another it does not', async () => {
        const { locks, lockOf } = twoTenants();

        const [first, second] = await race(
            locks,
            { who: 'first', run: () => lockOf('first').book('t1', DECIDED, WRITTEN) },
            {
                who: 'second',
                run: async () => {
                    await lockOf('of another tenant').book('t2', DECIDED, WRITTEN);
                    return lockOf('second').book('t1', DECIDED, WRITTEN);
                },
            },
        );

        assert.equal(first.value?.written, 'written');
        assert.equal(second.value?.written, 'written');
    });
});
