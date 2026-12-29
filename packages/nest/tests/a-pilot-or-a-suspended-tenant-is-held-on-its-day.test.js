// A pilot, a suspended tenant (`SC-PRIV-030`) and one whose change of plan is due
// and not made (`SC-PRIV-034`) are not deleted on their day, nor after it while
// that holds: the run begins nothing, says so once a day,
// and keeps with the end from when it first found the hold and by what. Once
// nothing holds any more, the next run deletes the tenant and its record says
// what had held it (`SC-PRIV-029`).
//
// A deletion cannot be taken back, so whatever the run cannot tell holds it
// too: a pilot it could not read, a subscription it did not find, a hold that
// came in while the application was still answering what the tenant keeps.
//
// The stores are in memory: that a suspension committed before the reasons are
// locked is read by the transaction that locked them is the database's doing,
// and proved over one in the contract of the stores (`lockAllOf`). An operator
// who suspends the tenant at that very moment is asked in
// `an-operator-suspends-a-tenant-whose-deletion-comes`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    DAY,
    DELETES_ON,
    ENDED_AT,
    aSubscriberForEveryTenant,
    contracted,
    ended,
    leaveAChangeDue,
    makeTheChange,
    recordOf,
    setUp,
} from './helpers/tenant-deletion.js';

const TENANT = 't1';
const OPERATOR = 'web:ops@example.com:s1';
const NOTE = 'Asked for by Anna Weber';
/** The last moment of 30 November in Berlin: the day before the deletion day. */
const EVE = new Date(DAY.getTime() - 1);
const QUARTER_HOUR = 15 * 60_000;
const LATER_THAT_DAY = new Date(DAY.getTime() + QUARTER_HOUR);
/** The first moment of 2 December in Berlin. */
const NEXT_DAY = new Date('2026-12-01T23:00:00.000Z');

const HELD = { deleted: 0, halted: 1, failed: 0 };
const DELETED = { deleted: 1, halted: 0, failed: 0 };
const NOTHING_DUE = { deleted: 0, halted: 0, failed: 0 };

/** The operator's own way to delete a tenant the platform holds, as the log names it. */
const DELETE_NOW = '`<app> tenants delete-now <slug>`';

const subscriptionOf = (tenantId) => `subscription-${tenantId}`;

/** Suspends `tenantId` as the operator does. */
const suspend = (run, tenantId = TENANT, at = ENDED_AT) =>
    run.holds.record({
        tenantId,
        kind: 'suspended',
        reference: null,
        note: NOTE,
        since: at,
        recordedBy: OPERATOR,
    });

/** Lifts the suspension of `tenantId`. */
async function reactivate(run, at, tenantId = TENANT) {
    const open = await run.holds.listOpen(tenantId);
    await run.holds.lift(open.find((hold) => hold.kind === 'suspended').id, at, OPERATOR);
}

const markPilot = (run, tenantId = TENANT) =>
    run.subscriptions.pilots.add(subscriptionOf(tenantId));
const unmarkPilot = (run, tenantId = TENANT) =>
    run.subscriptions.pilots.delete(subscriptionOf(tenantId));

/**
 * What the platform holds a deletion for: how it is set, how it is taken off,
 * what the log says, and on which level: an error where somebody has to act.
 */
const HOLDS = [
    {
        what: 'a pilot',
        by: 'pilot',
        set: markPilot,
        takeOff: async (run) => unmarkPilot(run),
        said: /its subscription is a pilot/,
        level: 'warn',
    },
    {
        what: 'a suspended tenant',
        by: 'suspended',
        set: suspend,
        takeOff: reactivate,
        said: /the operator has suspended it/,
        level: 'warn',
    },
    {
        what: 'a tenant whose change of plan is due and not made',
        by: 'plan-change-due',
        set: (run) => leaveAChangeDue(run, TENANT),
        takeOff: async (run) => void makeTheChange(run, TENANT),
        said: /the change of its plan scheduled for 2026-09-30T12:00:00\.000Z is due and not made/,
        level: 'error',
    },
];
const [A_PILOT, A_SUSPENDED_TENANT] = HOLDS;

/** Every line the run said that somebody is to read. */
const saidOf = ({ said }) => [...said.warn, ...said.error];

const endOf = (run, tenantId = TENANT) => run.ends.ends.find((end) => end.tenantId === tenantId);
const heldPastDayOf = (run, tenantId = TENANT) => endOf(run, tenantId).deletionHeld;
const openKinds = async (run, tenantId = TENANT) =>
    (await run.holds.listOpen(tenantId)).map((hold) => hold.kind).sort();

/** Asserts that nothing of `tenantId`'s deletion began: no record, no `deleting` reason, no store asked. */
async function assertNothingBegan(run, tenantId = TENANT) {
    assert.equal(recordOf(run, tenantId), undefined);
    assert.ok(!(await openKinds(run, tenantId)).includes('deleting'));
    assert.deepEqual(
        run.calls.filter((call) => call.endsWith(`:${tenantId}`)),
        [],
    );
}

/** A report of what a tenant keeps that does `meanwhile` as it answers, and counts how often it is asked. */
function aKeepReportThat(meanwhile = async () => {}) {
    const report = {
        asked: 0,
        async keep(tenantId) {
            report.asked += 1;
            await meanwhile(tenantId);
            return [];
        },
    };
    return report;
}

/** The run with `TENANT` ended, its deletion day `DELETES_ON`. */
async function anEndedTenant(options) {
    const run = await setUp(options);
    await ended(run, TENANT);
    return run;
}

for (const { what, by, set, takeOff, said, level } of HOLDS) {
    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    // @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
    describe(`${what} whose deletion day comes`, () => {
        test('is not looked at before its day, and held from the first moment of it', async () => {
            const keep = aKeepReportThat();
            const run = await anEndedTenant({ keep });
            await set(run);

            assert.deepEqual(await run.service.deleteDue(EVE), NOTHING_DUE);
            assert.equal(heldPastDayOf(run), null, 'nothing is kept before the day');
            assert.deepEqual(saidOf(run), []);

            assert.deepEqual(await run.service.deleteDue(DAY), HELD);
            await assertNothingBegan(run);
            assert.equal(keep.asked, 0, 'the application is not asked what the tenant keeps');
            assert.deepEqual(heldPastDayOf(run), { from: DAY, by: [by] });
        });

        test('is said once a day, naming the tenant and nobody, and the first finding stays', async () => {
            const run = await anEndedTenant();
            await set(run);

            await run.service.deleteDue(DAY);
            await run.service.deleteDue(LATER_THAT_DAY);
            assert.equal(saidOf(run).length, 1, saidOf(run).join('\n'));
            const [message] = run.said[level];
            assert.match(message, said);
            assert.match(message, /Tenant t1 is due for deletion and is not deleted/);
            assert.ok(message.includes(DELETE_NOW), message);
            assert.doesNotMatch(message, /Weber|ops@example/);

            await run.service.deleteDue(NEXT_DAY);
            assert.equal(run.said[level].length, 2);
            assert.equal(saidOf(run).length, 2, saidOf(run).join('\n'));
            assert.deepEqual(heldPastDayOf(run), { from: DAY, by: [by] });
        });

        test('no longer held on its day, is deleted on it, and nothing says it was held', async () => {
            const run = await anEndedTenant();
            await set(run);
            await run.service.deleteDue(EVE);
            await takeOff(run, EVE);

            assert.deepEqual(await run.service.deleteDue(DAY), DELETED);
            assert.equal(recordOf(run, TENANT).heldPastDay, null);
            assert.equal(heldPastDayOf(run), null);
        });

        // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
        test('no longer held after it, is deleted by the next run, and its record says what had held it since when', async () => {
            const run = await anEndedTenant();
            await set(run);
            await run.service.deleteDue(DAY);
            await run.service.deleteDue(LATER_THAT_DAY);
            await takeOff(run, LATER_THAT_DAY);

            assert.deepEqual(await run.service.deleteDue(NEXT_DAY), DELETED);
            const record = recordOf(run, TENANT);
            assert.ok(record.closedAt);
            assert.equal(record.deletesOn, DELETES_ON);
            assert.deepEqual(record.startedAt, NEXT_DAY);
            assert.deepEqual(record.heldPastDay, { from: DAY, by: [by] });
        });

        test('only from after its deletion began, has it go on and close', async () => {
            let broken = true;
            const run = await anEndedTenant({
                answers: {
                    files: {
                        erase: () => {
                            if (broken) throw new Error('the store is away');
                        },
                    },
                },
            });
            assert.deepEqual(await run.service.deleteDue(DAY), { ...NOTHING_DUE, failed: 1 });
            broken = false;
            await set(run);

            assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), DELETED);
            assert.equal(recordOf(run, TENANT).heldPastDay, null);
            assert.deepEqual(await openKinds(run), ['deleting']);
        });
    });
}

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a deletion the platform holds for more than one reason', () => {
    test('a suspended pilot is one line and one finding, naming both', async () => {
        const run = await anEndedTenant();
        markPilot(run);
        await suspend(run);

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.equal(run.said.warn.length, 1, run.said.warn.join('\n'));
        for (const { said } of [A_PILOT, A_SUSPENDED_TENANT]) {
            assert.match(run.said.warn[0], said);
        }
        assert.equal(run.said.warn[0].split(DELETE_NOW).length, 2, 'the command is named once');
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['pilot', 'suspended'] });
    });

    test('a second hold is said at once; the finding stays the first', async () => {
        const run = await anEndedTenant();
        markPilot(run);
        await run.service.deleteDue(DAY);
        await suspend(run, TENANT, LATER_THAT_DAY);

        assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), HELD);
        assert.equal(run.said.warn.length, 2, run.said.warn.join('\n'));
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['pilot'] });

        // One of them gone, the other still holds it.
        unmarkPilot(run);
        assert.deepEqual(await run.service.deleteDue(NEXT_DAY), HELD);
        await assertNothingBegan(run);
    });

    test('a contract holds a pilot as well: both are said, and what is kept is the pilot', async () => {
        const run = await anEndedTenant();
        markPilot(run);
        const contract = await contracted(run, TENANT, new Date('2026-11-15T09:00:00.000Z'));

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.match(run.said.warn[0], /its subscription is a pilot/);
        assert.ok(run.said.warn[0].includes(`contract ${contract.id} runs`), run.said.warn[0]);
        assert.ok(!run.said.warn[0].includes(DELETE_NOW), 'the command would be refused');
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['pilot'] });
    });

    test('a suspended tenant without a subscriber is said as an error, and what is kept is the suspension', async () => {
        const subscribers = aSubscriberForEveryTenant();
        subscribers.unlinked.set(TENANT, ENDED_AT);
        const run = await anEndedTenant({ subscribers });
        await suspend(run);

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.match(run.said.error[0], /no subscriber/);
        assert.match(run.said.error[0], /the operator has suspended it/);
        assert.ok(!run.said.error[0].includes(DELETE_NOW), 'the command would be refused');
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['suspended'] });
    });

    test('a contract alone is no hold of the platform’s: nothing is kept with the end', async () => {
        const run = await anEndedTenant();
        await contracted(run, TENANT, new Date('2026-11-15T09:00:00.000Z'));

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.equal(heldPastDayOf(run), null);
    });

    test('over a database that is not the installation’s, the run reaches no tenant and writes nothing', async () => {
        const run = await anEndedTenant({ marked: 'staging' });
        markPilot(run);
        await suspend(run);

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.equal(run.said.warn.length, 1, run.said.warn.join('\n'));
        assert.doesNotMatch(run.said.warn[0], /pilot|suspended/);
        assert.ok(!run.said.warn[0].includes(DELETE_NOW), 'the command would be refused');
        assert.equal(heldPastDayOf(run), null);
        assert.deepEqual(run.subscriptions.reads, []);
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
describe('a hold that comes in while the run is at the tenant', () => {
    for (const { what, by, set } of HOLDS) {
        test(`${what} from while the application answers what it keeps: nothing begins, and it is kept and said`, async () => {
            let run;
            const keep = aKeepReportThat(() => set(run));
            run = await anEndedTenant({ keep });

            assert.deepEqual(await run.service.deleteDue(DAY), HELD);
            assert.equal(keep.asked, 1);
            await assertNothingBegan(run);
            assert.deepEqual(heldPastDayOf(run), { from: DAY, by: [by] });
            assert.equal(saidOf(run).length, 1, saidOf(run).join('\n'));
        });

        // A suspension is read under the lock alone, after the account is charged.
        if (by === 'suspended') continue;
        test(`${what} from while the application answers what it keeps: its account is not charged`, async () => {
            let run;
            const keep = aKeepReportThat(() => set(run));
            run = await anEndedTenant({ keep });
            const charged = [];
            run.charges.recordDueCharges = async (tenantId) => void charged.push(tenantId);

            assert.deepEqual(await run.service.deleteDue(DAY), HELD);
            assert.deepEqual(charged, []);
        });
    }

    test('a suspension recorded as the transaction that would begin it opens is read in it', async () => {
        const run = await anEndedTenant();
        const lockOpen = run.holds.lockOpen.bind(run.holds);
        run.holds.lockOpen = async (id, tx) => {
            const locked = await lockOpen(id, tx);
            await suspend(run, TENANT, DAY);
            return locked;
        };

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        await assertNothingBegan(run);
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['suspended'] });
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('a finding another instance kept meanwhile is the one the record carries', async () => {
        const found = { from: new Date(DAY.getTime() + 60_000), by: ['pilot'] };
        let run;
        const keep = aKeepReportThat(() => run.ends.recordDeletionHeld(endOf(run).id, found));
        run = await anEndedTenant({ keep });

        assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), DELETED);
        assert.deepEqual(recordOf(run, TENANT).heldPastDay, found);
    });

    test('an end lifted meanwhile begins nothing', async () => {
        const run = await anEndedTenant();
        const lockAllOf = run.holds.lockAllOf.bind(run.holds);
        run.holds.lockAllOf = async (tenantId, tx) => {
            await run.ends.lift(subscriptionOf(tenantId), DAY);
            return lockAllOf(tenantId, tx);
        };

        assert.deepEqual(await run.service.deleteDue(DAY), NOTHING_DUE);
        await assertNothingBegan(run);
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a pilot the run cannot read', () => {
    /** Has the application's port throw for a read that asks for one of `tenantIds`, or for any. */
    function unreadable(run, ...tenantIds) {
        const read = run.subscriptions.listByIds.bind(run.subscriptions);
        run.subscriptions.listByIds = async (ids) => {
            if (
                tenantIds.length === 0 ||
                tenantIds.some((id) => ids.includes(subscriptionOf(id)))
            ) {
                throw Object.assign(new Error('for Anna Weber'), { code: 'ECONNRESET' });
            }
            return read(ids);
        };
        return () => {
            run.subscriptions.listByIds = read;
        };
    }

    test('holds every tenant due, said once a day each, and the next run that can read deletes them', async () => {
        const run = await anEndedTenant();
        await ended(run, 't2');
        const readableAgain = unreadable(run);

        assert.deepEqual(await run.service.deleteDue(DAY), { ...HELD, halted: 2 });
        assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), { ...HELD, halted: 2 });
        for (const tenantId of [TENANT, 't2']) {
            await assertNothingBegan(run, tenantId);
            assert.equal(heldPastDayOf(run, tenantId), null, 'no hold was found, so none is kept');
            const lines = run.said.error.filter((line) => line.includes(`Tenant ${tenantId} `));
            assert.equal(lines.length, 1, run.said.error.join('\n'));
            assert.match(
                lines[0],
                /whether its subscription is a pilot cannot be read \(ECONNRESET/,
            );
            assert.ok(lines[0].includes(DELETE_NOW), lines[0]);
        }
        const ofTheRead = run.said.error.filter((line) => line.includes('2 tenant(s)'));
        assert.equal(ofTheRead.length, 2, 'each run that meets the failure says it');
        assert.doesNotMatch(run.said.error.join('\n'), /Weber/);

        readableAgain();
        assert.deepEqual(await run.service.deleteDue(NEXT_DAY), { ...DELETED, deleted: 2 });
    });

    test('for one tenant, holds that one and no other', async () => {
        const run = await anEndedTenant();
        await ended(run, 't2');
        await ended(run, 't3');
        markPilot(run, 't3');
        unreadable(run, TENANT);

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 2, failed: 0 });
        await assertNothingBegan(run);
        assert.ok(recordOf(run, 't2').closedAt);
        assert.deepEqual(heldPastDayOf(run, 't3'), { from: DAY, by: ['pilot'] });
    });

    test('for a suspended tenant, keeps the suspension that was found', async () => {
        const run = await anEndedTenant();
        await suspend(run);
        unreadable(run);

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.deepEqual(heldPastDayOf(run), { from: DAY, by: ['suspended'] });
    });

    test('only once the application answered what it keeps, holds it all the same', async () => {
        let run;
        const keep = aKeepReportThat(async () => void unreadable(run));
        run = await anEndedTenant({ keep });

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.equal(keep.asked, 1);
        await assertNothingBegan(run);
    });

    for (const [what, answer] of [
        ['is not found', []],
        [
            'is another tenant’s',
            [{ tenantId: 't9', subscription: { id: subscriptionOf(TENANT), isPilot: false } }],
        ],
    ]) {
        test(`where its subscription ${what}, holds the tenant and says which subscription`, async () => {
            const run = await anEndedTenant();
            run.subscriptions.listByIds = async () => answer;

            assert.deepEqual(await run.service.deleteDue(DAY), HELD);
            await assertNothingBegan(run);
            assert.equal(run.said.error.length, 1, run.said.error.join('\n'));
            assert.match(run.said.error[0], /subscription subscription-t1 is not found/);
        });
    }

    test('does not stop a deletion that has begun', async () => {
        let broken = true;
        const run = await anEndedTenant({
            answers: {
                files: {
                    erase: () => {
                        if (broken) throw new Error('the store is away');
                    },
                },
            },
        });
        await run.service.deleteDue(DAY);
        broken = false;
        unreadable(run);

        assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), DELETED);
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a run over many tenants', () => {
    test('a hold that cannot be kept leaves that tenant to the next run, and holds up no other', async () => {
        const run = await anEndedTenant();
        await ended(run, 't2');
        await ended(run, 't3');
        markPilot(run);
        await suspend(run, 't3');
        const recordDeletionHeld = run.ends.recordDeletionHeld.bind(run.ends);
        run.ends.recordDeletionHeld = async (endId, held, tx) => {
            if (endId === endOf(run).id) {
                throw Object.assign(new Error('gone'), { code: 'ECONNRESET' });
            }
            return recordDeletionHeld(endId, held, tx);
        };

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 1, failed: 1 });
        await assertNothingBegan(run);
        assert.ok(recordOf(run, 't2').closedAt);
        assert.deepEqual(heldPastDayOf(run, 't3'), { from: DAY, by: ['suspended'] });
        assert.equal(run.said.error.length, 1, run.said.error.join('\n'));
        assert.match(run.said.error[0], /tenant t1 could not be kept with its end \(ECONNRESET\)/);

        run.ends.recordDeletionHeld = recordDeletionHeld;
        assert.deepEqual(await run.service.deleteDue(LATER_THAT_DAY), { ...HELD, halted: 2 });
        assert.deepEqual(heldPastDayOf(run), { from: LATER_THAT_DAY, by: ['pilot'] });
    });

    test('reads the pilots among them together, a thousand at a time, not one read for each', async () => {
        const run = await setUp();
        for (let index = 0; index <= 1000; index += 1) {
            await ended(run, `t${index}`);
            markPilot(run, `t${index}`);
        }

        assert.deepEqual(await run.service.deleteDue(DAY), { ...HELD, halted: 1001 });
        assert.deepEqual(
            run.subscriptions.reads.map((ids) => ids.length),
            [1000, 1],
        );
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('an application whose port cannot read a subscription by its id', () => {
    test('is refused at its start, with what to add', async () => {
        const run = await setUp();
        run.subscriptions.listByIds = undefined;

        assert.throws(
            () => run.service.onModuleInit(),
            (error) => {
                assert.match(error.message, /SubscriptionUsagePort has no `listByIds`/);
                assert.match(error.message, /a port of your own adds it/);
                return true;
            },
        );
    });
});
