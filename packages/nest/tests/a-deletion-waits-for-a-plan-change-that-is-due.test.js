// A tenant whose change of plan is due and could not be made is charged nothing
// from the date of the change on (`SC-PRIC-147`), and once it is deleted nothing
// can be charged any more. So its deletion waits until the change is made, and
// what waited with it is charged before the deletion begins (`SC-PRIV-033`).
//
// Which changes are waited for, and which never will be made and hold nothing,
// is asked here at each boundary; that the hold behaves on the tenant's day, past
// it and beside another as every hold of the platform does is asked in
// `a-pilot-or-a-suspended-tenant-is-held-on-its-day`.
//
// An account that cannot be read holds the deletion too, since nobody can tell
// what it would lose: a hold that may last, so the page names it and the
// operator may delete past it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { anAccount, line, utc } from './helpers/charge-journal.js';
import {
    CHANGE_DUE_AT,
    DAY,
    DELETES_ON,
    ENDED_AT,
    aReaderOf,
    anOperatorOver,
    contracted,
    ended,
    endedAt,
    leaveAChangeDue,
    makeTheChange,
    recordOf,
    setUp,
} from './helpers/tenant-deletion.js';

const TENANT = 't1';
const SUBSCRIPTION = `subscription-${TENANT}`;
const NEXT_RUN = new Date(DAY.getTime() + 15 * 60_000);

const HELD = { deleted: 0, halted: 1, failed: 0 };
const DELETED = { deleted: 1, halted: 0, failed: 0 };
const FAILED = { deleted: 0, halted: 0, failed: 1 };

/** The run with `TENANT` ended, its deletion day `DELETES_ON`. */
async function anEndedTenant(options) {
    const run = await setUp(options);
    await ended(run, TENANT);
    return run;
}

// @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
describe('a change of plan that is scheduled when the deletion day comes', () => {
    const A_MOMENT = 1;
    /** Exactly a year before the end, so its first year is over as the subscription ends. */
    const A_YEAR_BEFORE = new Date('2025-10-31T12:00:00.000Z');
    const TO_A_YEAR = { pendingBillingCycle: 'YEARLY' };

    for (const { what, at, given, expected, scheduledChanges } of [
        { what: 'was due a month before the end', at: CHANGE_DUE_AT, expected: HELD },
        {
            what: 'was due the moment before the end',
            at: new Date(ENDED_AT.getTime() - A_MOMENT),
            expected: HELD,
        },
        { what: 'was due exactly at the end, which settles it', at: ENDED_AT, expected: DELETED },
        {
            what: 'was due after the end and before the deletion day',
            at: new Date(ENDED_AT.getTime() + A_MOMENT),
            expected: DELETED,
        },
        {
            what: 'moves to a year the end lies within, so nobody bought it',
            at: new Date(A_YEAR_BEFORE.getTime() + A_MOMENT),
            given: TO_A_YEAR,
            expected: DELETED,
        },
        {
            what: 'moves to a year that is over at the end',
            at: A_YEAR_BEFORE,
            given: TO_A_YEAR,
            expected: HELD,
        },
        {
            what: 'belongs to a trial that ended, whose change the conversion makes',
            at: CHANGE_DUE_AT,
            given: { status: 'TRIAL' },
            expected: DELETED,
        },
        {
            what: 'is due where the installation has no run that makes one',
            at: CHANGE_DUE_AT,
            scheduledChanges: null,
            expected: DELETED,
        },
        {
            what: 'was made',
            at: null,
            given: { pendingPlan: null, pendingBillingCycle: null },
            expected: DELETED,
        },
    ]) {
        test(`and ${what}: ${expected === HELD ? 'held' : 'deleted'}`, async () => {
            const run = await anEndedTenant({ scheduledChanges });
            await leaveAChangeDue(run, TENANT, at, given);

            assert.deepEqual(await run.service.deleteDue(DAY), expected);
            assert.equal(recordOf(run, TENANT) === undefined, expected === HELD);
        });
    }

    test('the log says since when, that the deletion would lose what is owed, and where to read why it fails', async () => {
        const run = await anEndedTenant();
        await leaveAChangeDue(run, TENANT);

        await run.service.deleteDue(DAY);

        const [message, ...more] = run.said.error;
        assert.deepEqual(more, []);
        assert.ok(message.includes(CHANGE_DUE_AT.toISOString()), message);
        assert.match(message, /nothing is charged from that date on/);
        assert.match(message, /the audit log says why .*SCHEDULED_PLAN_CHANGE_FAILED/);
        assert.match(message, /no such entry the `pendingPlanQueryPort` does not name the change/);
    });

    test('and the tenant never had a contract: nothing was ever charged, so it is deleted', async () => {
        const run = await anEndedTenant();
        await leaveAChangeDue(run, TENANT, undefined, {}, { underAContract: false });

        assert.deepEqual(await run.service.deleteDue(DAY), DELETED);
        assert.deepEqual([...run.said.warn, ...run.said.error], []);
    });

    test('and its only contract was ended before the date of the change: it was charged once, so it is held', async () => {
        const run = await anEndedTenant();
        await leaveAChangeDue(run, TENANT, undefined, {}, { underAContract: false });
        const until = new Date('2026-08-01T00:00:00.000Z');
        await contracted(run, TENANT, new Date('2026-01-01T00:00:00.000Z'), until, 'terminated');

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
    });

    test('and another tenant’s is due: only that tenant is held', async () => {
        const run = await anEndedTenant();
        await ended(run, 't2');
        await leaveAChangeDue(run, 't2');

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 1, failed: 0 });
        assert.ok(recordOf(run, TENANT).closedAt);
        assert.equal(recordOf(run, 't2'), undefined);
    });

    test('and the tenant is a pilot: both are said in one line and kept, the pilot first', async () => {
        const run = await anEndedTenant();
        await leaveAChangeDue(run, TENANT);
        run.subscriptions.pilots.add(SUBSCRIPTION);

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.equal(run.said.error.length, 1, run.said.error.join('\n'));
        assert.match(run.said.error[0], /its subscription is a pilot.* and while the change/);
        assert.deepEqual(run.said.warn, []);
        assert.deepEqual(run.ends.ends[0].deletionHeld, {
            from: DAY,
            by: ['pilot', 'plan-change-due'],
        });
    });

    test('and a contract runs past the end: both are said, and what is kept is the change', async () => {
        const run = await anEndedTenant();
        await leaveAChangeDue(run, TENANT);
        const contract = await contracted(run, TENANT, new Date('2026-11-15T09:00:00.000Z'));

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.ok(run.said.error[0].includes(`contract ${contract.id} runs`), run.said.error[0]);
        assert.deepEqual(run.ends.ends[0].deletionHeld, { from: DAY, by: ['plan-change-due'] });
    });
});

/**
 * An ended tenant whose account is kept: STANDARD at 49 for September, a change
 * to STARTER at 9 that was due on 1 October and is still to be made, and the end
 * a month later. The run and the account read the same subscription.
 */
async function anAccountThatWaits() {
    const account = anAccount({
        subscription: {
            id: SUBSCRIPTION,
            startedAt: utc('2026-09-01'),
            currentPeriodStart: utc('2026-09-01'),
            currentPeriodEnd: utc('2026-10-01'),
            canceledAt: utc('2026-09-20'),
            canceledEffectiveAt: utc('2026-11-01'),
            pendingPlan: 'STARTER',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: utc('2026-10-01'),
        },
    });
    await account.contract({
        effectiveFrom: utc('2026-09-01'),
        lineItems: [line('plan', 'STANDARD', 49)],
    });
    await account.charge(utc('2026-09-02'));
    const run = await setUp({ charges: account.service });
    await endedAt(run, TENANT, {
        subscriptionId: SUBSCRIPTION,
        endsAt: utc('2026-11-01'),
        deletesOn: DELETES_ON,
    });
    await contracted(run, TENANT, utc('2026-09-01'), utc('2026-11-01'));
    run.subscriptions.changes.set(SUBSCRIPTION, account.subscription);
    return { run, account };
}

/** Makes the change `anAccountThatWaits` waits for, and charges nothing, as a run does whose charge failed. */
async function theChangeIsMade(account) {
    Object.assign(account.subscription, {
        plan: 'STARTER',
        currentPeriodStart: utc('2026-10-01'),
        currentPeriodEnd: utc('2026-11-01'),
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
    });
    await account.supersede(utc('2026-10-01'));
    await account.contract({
        effectiveFrom: utc('2026-10-01'),
        until: utc('2026-11-01'),
        lineItems: [line('plan', 'STARTER', 9)],
    });
}

const amountsOf = (account) =>
    account.ledger.rows.map((row) => [row.source, row.amountNet, row.periodStart]);
const SEPTEMBER = ['plan', 49, utc('2026-09-01')];
const OCTOBER = ['plan', 9, utc('2026-10-01')];

// @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
describe('what a tenant still owes when its deletion begins', () => {
    test('is charged first, once, and stays charged after the deletion', async () => {
        const { run, account } = await anAccountThatWaits();
        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.deepEqual(amountsOf(account), [SEPTEMBER], 'nothing goes past the change');
        await theChangeIsMade(account);
        const record = account.ledger.recordCharges;
        const seen = [];
        account.ledger.recordCharges = async (charges) => {
            seen.push({ begun: recordOf(run, TENANT) !== undefined, erased: [...run.calls] });
            return record(charges);
        };

        assert.deepEqual(await run.service.deleteDue(NEXT_RUN), DELETED);

        assert.deepEqual(amountsOf(account), [SEPTEMBER, OCTOBER]);
        assert.deepEqual(seen, [{ begun: false, erased: [] }]);
        assert.deepEqual(recordOf(run, TENANT).heldPastDay, { from: DAY, by: ['plan-change-due'] });
    });

    test('and cannot be charged this once: nothing begins, the log says why, and the next run charges and deletes', async () => {
        const { run, account } = await anAccountThatWaits();
        await theChangeIsMade(account);
        const record = account.ledger.recordCharges;
        account.ledger.recordCharges = async () => {
            throw Object.assign(new Error('for Anna Weber'), { code: 'ECONNRESET' });
        };

        assert.deepEqual(await run.service.deleteDue(DAY), FAILED);

        assert.equal(recordOf(run, TENANT), undefined);
        assert.deepEqual(run.calls, [], 'no store was asked anything');
        assert.deepEqual(
            (await run.holds.listOpen(TENANT)).map(({ kind }) => kind),
            ['ended'],
        );
        assert.equal(run.said.error.length, 1, run.said.error.join('\n'));
        assert.match(run.said.error[0], /tenant t1 still owes could not be charged \(ECONNRESET\)/);
        assert.doesNotMatch(run.said.error[0], /Weber/);

        account.ledger.recordCharges = record;
        assert.deepEqual(await run.service.deleteDue(NEXT_RUN), DELETED);
        assert.deepEqual(amountsOf(account), [SEPTEMBER, OCTOBER]);
    });

    test('of one tenant, not charged, holds up no other', async () => {
        const run = await anEndedTenant();
        run.charges.recordDueCharges = async (tenantId) => {
            if (tenantId === TENANT) throw new Error('the journal is away');
            return [];
        };
        await ended(run, 't2');

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 0, failed: 1 });
        assert.ok(recordOf(run, 't2').closedAt);
    });

    test('is asked for only of a tenant nothing holds, and only when its deletion begins', async () => {
        const asked = [];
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
        run.charges.recordDueCharges = async (tenantId, now) => void asked.push([tenantId, now]);
        await leaveAChangeDue(run, TENANT);
        await run.service.deleteDue(DAY);
        assert.deepEqual(asked, [], 'held');

        makeTheChange(run, TENANT);
        assert.deepEqual(await run.service.deleteDue(NEXT_RUN), FAILED);
        assert.deepEqual(asked, [[TENANT, NEXT_RUN]]);

        // The deletion has begun, and part of the subscription may be erased.
        broken = false;
        assert.deepEqual(await run.service.deleteDue(new Date(NEXT_RUN.getTime() + 1)), DELETED);
        assert.equal(asked.length, 1);
    });

    for (const { what, prepare } of [
        { what: 'is nothing: every period is charged', prepare: theChangeIsMadeAndCharged },
        { what: 'is nothing, with no contract at all', prepare: withoutAContract },
        {
            what: 'cannot be asked, the application having no subscription of it any more',
            prepare: async ({ account }) => account.deleteTenant(),
        },
        {
            what: 'is nothing, its subscription being without a subscriber’s account',
            prepare: async (world) => {
                world.account = anAccount({ subscriber: null });
            },
        },
    ]) {
        test(`${what}: the deletion begins as on any day, and nothing is charged for it`, async () => {
            const world = await anAccountThatWaits();
            await theChangeIsMade(world.account);
            await prepare(world);
            const before = amountsOf(world.account);
            const { ports, subscribers } = world.run;
            const run = await setUp({
                shared: ports,
                subscribers,
                charges: world.account.service,
            });

            assert.deepEqual(await run.service.deleteDue(DAY), DELETED);
            assert.deepEqual(amountsOf(world.account), before);
            assert.deepEqual(run.said.error, []);
        });
    }

    async function theChangeIsMadeAndCharged({ account }) {
        await account.charge(utc('2026-11-02'));
        assert.deepEqual(amountsOf(account), [SEPTEMBER, OCTOBER]);
    }

    async function withoutAContract(world) {
        world.account = anAccount({ subscription: { ...world.account.subscription } });
    }
});

/**
 * `anAccountThatWaits` once its change is made and a row of its account holds
 * something this version does not know: every read of it fails until `mend`.
 */
async function anAccountNobodyCanRead() {
    const world = await anAccountThatWaits();
    const { account } = world;
    await theChangeIsMade(account);
    const read = account.ledger.listBySubscription;
    account.ledger.listBySubscription = async () => {
        throw Object.assign(new Error('for Anna Weber'), { code: 'ROW_UNKNOWN' });
    };
    return {
        ...world,
        mend: () => void Object.assign(account.ledger, { listBySubscription: read }),
    };
}

// @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
describe('an account that cannot be read when the deletion day comes', () => {
    const WEEKS_LATER = new Date(DAY.getTime() + 30 * 24 * 60 * 60_000);
    const HELD_BY = [{ reason: 'account-unreadable' }];

    test('holds the deletion for as long as that lasts, said once a day with the way past it, and is kept nowhere', async () => {
        const { run } = await anAccountNobodyCanRead();

        assert.deepEqual(await run.service.deleteDue(DAY), HELD);
        assert.deepEqual(await run.service.deleteDue(NEXT_RUN), HELD);
        assert.equal(run.said.error.length, 1, run.said.error.join('\n'));
        const [message] = run.said.error;
        assert.match(message, /what it still owes cannot be worked out \(ROW_UNKNOWN\)/);
        assert.match(message, /<app> tenants delete-now <slug>/);
        assert.doesNotMatch(message, /Weber/);

        assert.deepEqual(await run.service.deleteDue(WEEKS_LATER), HELD);
        assert.equal(run.said.error.length, 2);
        assert.equal(recordOf(run, TENANT), undefined);
        assert.equal(run.ends.ends[0].deletionHeld, null, 'nothing was found out');
    });

    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    test('is what the page names, and the operator may delete the tenant past it', async () => {
        const { run, account } = await anAccountNobodyCanRead();
        await run.service.deleteDue(DAY);

        const { status } = await aReaderOf(run).ofTenant(TENANT, WEEKS_LATER);
        assert.deepEqual(status, { kind: 'halted', deletesOn: DELETES_ON, heldBy: HELD_BY });

        const { service: operator } = anOperatorOver(run);
        const tenant = { id: TENANT, slug: 'weber', name: 'Fahrschule Weber' };
        const preview = await operator.preview(tenant, WEEKS_LATER);
        assert.deepEqual([preview.refusal, preview.heldBy], [null, HELD_BY]);
        const confirmation = {
            previewDigest: preview.digest,
            typedName: tenant.name,
            category: 'due',
            reason: 'The account cannot be repaired',
        };
        const actor = { userId: 'u1', email: 'ops@example.com', source: 'cli', context: 's1' };
        await operator.confirm(tenant, confirmation, actor, WEEKS_LATER);

        assert.equal(recordOf(run, TENANT).byOperator.category, 'due');
        assert.equal(recordOf(run, TENANT).heldPastDay, null);
        assert.deepEqual(await run.service.deleteDue(WEEKS_LATER), DELETED);
        assert.deepEqual(amountsOf(account), [SEPTEMBER], 'what was owed is given up');
    });

    test('is charged and the tenant deleted by the next run that can read it', async () => {
        const { run, account, mend } = await anAccountNobodyCanRead();
        await run.service.deleteDue(DAY);
        mend();

        assert.equal((await aReaderOf(run).ofTenant(TENANT, NEXT_RUN)).status.kind, 'due');
        assert.deepEqual(await run.service.deleteDue(NEXT_RUN), DELETED);
        assert.deepEqual(amountsOf(account), [SEPTEMBER, OCTOBER]);
    });

    test('is asked by the page without charging anything', async () => {
        const { run, account } = await anAccountThatWaits();
        await theChangeIsMade(account);

        assert.equal((await aReaderOf(run).ofTenant(TENANT, DAY)).status.kind, 'due');
        assert.deepEqual(amountsOf(account), [SEPTEMBER]);
    });
});
