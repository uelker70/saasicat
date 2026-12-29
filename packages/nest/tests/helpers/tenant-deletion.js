// The run that deletes a tenant on its day, over the in-memory ports the
// platform ships for tests. What a deletion writes in a transaction is kept
// here in one that takes it back where it fails, as a database does; a write
// made outside it stays.

import {
    InstallationMarkService,
    TenantDeletionReadingService,
    TenantDeletionService,
    TenantOperatorDeletionService,
} from '../../dist/billing/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriptionContractRepository,
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
    FakeTenantDeletionRepository,
} from '../../dist/testing/index.js';
import { partiesNamed } from './contract-parties.js';
import { THIS_INSTALLATION, aKeepReport } from './installation-mark.js';
import { noticeRecord } from './version-notices.js';

export const ZONE = { timeZone: 'Europe/Berlin' };
export const ENDED_AT = new Date('2026-10-31T12:00:00.000Z');
/** When the plan change of `leaveAChangeDue` was due: a month before the end. */
export const CHANGE_DUE_AT = new Date('2026-09-30T12:00:00.000Z');
/** From when the contract runs that ends with the subscription at `ENDED_AT`. */
const CONTRACTED_FROM = new Date('2025-11-01T00:00:00.000Z');
export const DELETES_ON = '2026-12-01';
/** The first second of 1 December in Berlin: the day `DELETES_ON` names. */
export const DAY = new Date('2026-11-30T23:00:00.000Z');
/** How the run that records ends is tagged. */
export const RUN = 'job:platform:subscription-ends';

/**
 * Keeps `rows` as they stand, to be put back where `tx` fails. The whole list
 * is put back, so a test whose transaction fails runs one instance only.
 */
function keepForUndo(tx, rows) {
    if (!tx) return;
    const before = structuredClone(rows);
    tx.undo.push(() => rows.splice(0, rows.length, ...before));
}

/**
 * Keeps `fields` of the rows among `rows` that `touches` picks, to be put back
 * where `tx` fails. Only what the write changes is put back, so a write made
 * beside the transaction stays, as it does in a database.
 */
function keepFieldsForUndo(tx, rows, touches, fields) {
    if (!tx) return;
    const before = rows
        .filter(touches)
        .map((row) => [row, Object.fromEntries(fields.map((field) => [field, row[field]]))]);
    tx.undo.push(() => {
        for (const [row, values] of before) Object.assign(row, values);
    });
}

/**
 * Reasons that a failed transaction takes back where they were written in it,
 * each write its own rows and columns: a reason written beside the
 * transaction stays written.
 */
class TransactionalHolds extends FakeTenantAccessHoldRepository {
    async record(hold, tx) {
        const recorded = await super.record(hold);
        if (tx && recorded) {
            tx.undo.push(() => {
                const at = this.holds.findIndex((row) => row.id === recorded.id);
                if (at >= 0) this.holds.splice(at, 1);
            });
        }
        return recorded;
    }

    async lift(id, liftedAt, liftedBy, tx) {
        keepFieldsForUndo(tx, this.holds, (row) => row.id === id, ['liftedAt', 'liftedBy']);
        return super.lift(id, liftedAt, liftedBy);
    }

    async replaceActors(replacements, tx) {
        const ids = new Set(replacements.map(({ id }) => id));
        keepFieldsForUndo(tx, this.holds, (row) => ids.has(row.id), ['recordedBy', 'liftedBy']);
        return super.replaceActors(replacements);
    }

    async forgetNotes(tenantId, tx) {
        keepFieldsForUndo(tx, this.holds, (row) => row.tenantId === tenantId, ['note']);
        return super.forgetNotes(tenantId);
    }
}

/**
 * Reasons whose `lockOpen` holds the reason until the transaction that took it
 * ends, as `FOR UPDATE` does: a second transaction asking for it waits, and
 * `waiting` counts the ones that do.
 */
export class LockingHolds extends TransactionalHolds {
    locks = new Map();
    waiting = 0;

    // What was read stays as it was read, as a database's answer does: a reason
    // lifted after it is still open in it.
    async listOpen(tenantId, tx) {
        return (await super.listOpen(tenantId, tx)).map((hold) => ({ ...hold }));
    }

    async lockOpen(id, tx) {
        const before = this.locks.get(id) ?? Promise.resolve();
        let release;
        const mine = new Promise((resolve) => {
            release = resolve;
        });
        this.locks.set(
            id,
            before.then(() => mine),
        );
        tx.release.push(release);
        this.waiting += 1;
        await before;
        this.waiting -= 1;
        return super.lockOpen(id, tx);
    }
}

/**
 * Ends that a failed transaction takes back where they were lifted, what held
 * them was recorded, or their actors were replaced, in it.
 */
class TransactionalEnds extends FakeSubscriptionEndRepository {
    async lift(subscriptionId, liftedAt, tx) {
        const ofIt = (row) => row.subscriptionId === subscriptionId;
        keepFieldsForUndo(tx, this.ends, ofIt, ['liftedAt']);
        keepFieldsForUndo(tx, this.announcements, ofIt, ['liftedAt']);
        return super.lift(subscriptionId, liftedAt);
    }

    async recordDeletionHeld(endId, held, tx) {
        keepFieldsForUndo(tx, this.ends, (row) => row.id === endId, ['deletionHeld']);
        return super.recordDeletionHeld(endId, held);
    }

    async replaceActors(replacements, tx) {
        keepForUndo(tx, this.ends);
        keepForUndo(tx, this.announcements);
        keepForUndo(tx, this.downloads);
        return super.replaceActors(replacements);
    }
}

/** Deletions that a failed transaction takes back where they were begun, resumed or closed in it. */
class TransactionalDeletions extends FakeTenantDeletionRepository {
    async begin(record, tx) {
        keepForUndo(tx, this.deletions);
        return super.begin(record);
    }

    async resume(id, haltedAt, at, accepted, tx) {
        keepFieldsForUndo(tx, this.deletions, (row) => row.id === id, [
            'halt',
            'lastFailure',
            'claimedAt',
            'resumptions',
        ]);
        return super.resume(id, haltedAt, at, accepted);
    }

    async close(id, at, tx) {
        keepForUndo(tx, this.deletions);
        return super.close(id, at);
    }
}

/**
 * Notices that count their recipients as they are confirmed, as the stores do,
 * and whose recipients a failed transaction gives back where they were
 * forgotten in it.
 */
function transactionalNotices() {
    const notices = noticeRecord();
    const confirm = notices.confirm;
    notices.confirm = async (id, claimedAt, delivery, now) => {
        const confirmed = await confirm(id, claimedAt, delivery, now);
        const row = [...notices.rows.values()].find((candidate) => candidate.id === id);
        if (confirmed) row.recipientCount = delivery.recipients.length;
        return confirmed;
    };
    const forget = notices.forgetRecipients;
    notices.forgetRecipients = async (tenantId, at, tx) => {
        if (tx) {
            const before = structuredClone([...notices.rows.entries()]);
            tx.undo.push(() => {
                notices.rows.clear();
                for (const [key, row] of before) notices.rows.set(key, row);
            });
        }
        return forget(tenantId, at, tx);
    };
    return notices;
}

/**
 * A runner whose transaction takes back what was written in it where it fails;
 * `failNext` fails one. What the transaction locked is let go once it ends,
 * either way.
 */
function aTransactionRunner() {
    const runner = {
        failNext: false,
        async run(work) {
            const tx = { undo: [], release: [] };
            try {
                const result = await work(tx);
                if (runner.failNext) {
                    runner.failNext = false;
                    throw new Error('the transaction failed');
                }
                return result;
            } catch (error) {
                for (const undo of tx.undo.reverse()) undo();
                throw error;
            } finally {
                for (const release of tx.release) release();
            }
        },
    };
    return runner;
}

/**
 * Stores named `names` that note each call in `calls`. Each counts 12 notes
 * until it erased, and nothing after; `answers` replaces a store's `count` or
 * `erase` with its own.
 */
export function storesNoting(calls, names, answers = {}) {
    return names.map((name) => {
        let erased = false;
        return {
            name,
            async count(tenantId) {
                calls.push(`${name}.count:${tenantId}`);
                if (answers[name]?.count) return answers[name].count();
                return erased ? [] : [{ category: 'notes', count: 12 }];
            },
            async erase(tenantId) {
                calls.push(`${name}.erase:${tenantId}`);
                erased = true;
                if (answers[name]?.erase) await answers[name].erase();
            },
        };
    });
}

/** A logger that keeps what it is told, by level. */
export function aQuietLogger() {
    const said = { log: [], warn: [], error: [] };
    return {
        said,
        log: (message) => said.log.push(message),
        warn: (message) => said.warn.push(message),
        error: (message) => said.error.push(message),
    };
}

/** When every subscriber of `aSubscriberForEveryTenant` was linked to its tenant. */
const LINKED_AT = new Date('2026-01-01T00:00:00.000Z');

/**
 * A subscriber for every tenant, `subscriber-<tenant>`, its link open until a
 * deletion closes it; a failed transaction opens it again. `unlinked` names
 * each tenant whose link is closed, with when.
 */
export function aSubscriberForEveryTenant() {
    const unlinked = new Map();
    const prefix = 'subscriber-';
    return {
        unlinked,
        findById: async (subscriberId) =>
            subscriberId.startsWith(prefix) ? { id: subscriberId } : null,
        async findByTenantId(tenantId) {
            return unlinked.has(tenantId) ? null : { id: `${prefix}${tenantId}` };
        },
        async listTenantLinks(subscriberId) {
            if (!subscriberId.startsWith(prefix)) return [];
            const tenantId = subscriberId.slice(prefix.length);
            return [{ tenantId, linkedAt: LINKED_AT, unlinkedAt: unlinked.get(tenantId) ?? null }];
        },
        async unlinkTenant(tenantId, unlinkedAt, tx) {
            if (unlinked.has(tenantId)) return false;
            unlinked.set(tenantId, unlinkedAt);
            tx?.undo.push(() => unlinked.delete(tenantId));
            return true;
        },
    };
}

/**
 * An application's port that lists the changes subscribers scheduled, as an
 * installation binds it whose run makes them. A deletion asks only whether it
 * is there.
 */
export const CHANGES_ARE_MADE_BY_A_RUN = Object.freeze({
    findDuePendingPlanChanges: async () => [],
});

/** What `SubscriberChargeService.workOutDueCharges` answers, nothing being open unless `given`. */
export const workedOut = (given = {}) => ({
    charges: [],
    awaitingRenewal: [],
    changeDueSince: null,
    ...given,
});

/**
 * The subscribers' accounts, of which nobody owes anything more. `break` has
 * every read of them fail with `error`, as a row this version cannot read does
 * on each run, and answers how to have them readable again.
 */
export function accountsOwingNothing() {
    const readable = {
        writeTheContractDue: async () => false,
        recordChargesBeforeErasing: async () => [],
        workOutDueCharges: async () => workedOut(),
    };
    const accounts = {
        ...readable,
        break(error = Object.assign(new Error('for Anna Weber'), { code: 'ROW_UNKNOWN' })) {
            const fail = async () => {
                throw error;
            };
            Object.assign(accounts, { recordChargesBeforeErasing: fail, workOutDueCharges: fail });
        },
        mend: () => void Object.assign(accounts, readable),
    };
    return accounts;
}

/**
 * The application's subscriptions as the platform reads them by id: one for
 * every end `ends` keeps, of the tenant the end names and cancelled to it, a
 * pilot where `pilots` names it, and with the fields `changes` has for it: a
 * change of its plan that is scheduled, or whatever else a test sets. `reads`
 * keeps the ids of each read.
 */
export class SubscriptionsOfTheEnds {
    pilots = new Set();
    changes = new Map();
    reads = [];

    constructor(ends) {
        this.ends = ends;
    }

    async listByIds(subscriptionIds) {
        this.reads.push([...subscriptionIds]);
        const asked = new Set(subscriptionIds);
        const ended = new Map(
            this.ends.ends
                .filter((end) => asked.has(end.subscriptionId))
                .map((end) => [end.subscriptionId, end]),
        );
        return [...ended].map(([id, { tenantId, endsAt }]) => ({
            tenantId,
            subscription: {
                id,
                isPilot: this.pilots.has(id),
                status: 'ACTIVE',
                billingCycle: 'MONTHLY',
                trialEndsAt: null,
                canceledAt: endsAt,
                canceledEffectiveAt: endsAt,
                pendingPlan: null,
                pendingBillingCycle: null,
                pendingEffectiveAt: null,
                ...this.changes.get(id),
            },
        }));
    }
}

/** In-memory ports for one database, marked as no installation yet. */
export function aDatabase() {
    const ends = new TransactionalEnds();
    return {
        holds: new TransactionalHolds(),
        ends,
        subscriptions: new SubscriptionsOfTheEnds(ends),
        records: new TransactionalDeletions(),
        notices: transactionalNotices(),
        marks: new FakeInstallationMarkRepository(),
        contracts: new FakeSubscriptionContractRepository(),
        transactions: aTransactionRunner(),
    };
}

/**
 * The run over in-memory ports, the database marked as this installation's
 * unless `marked` says otherwise, every tenant with a subscriber unless
 * `subscribers` says otherwise. `shared` hands it another run's ports, as a
 * second instance over the same database; `audit` is the audit log it writes
 * to, none unless given. `scheduledChanges: null` is an installation without a
 * run that makes scheduled changes, and `charges` keeps the subscribers'
 * accounts, of which nothing is owed unless given.
 */
export async function setUp({
    erasers,
    names = ['files', 'data'],
    answers,
    marked = THIS_INSTALLATION,
    keep = aKeepReport(),
    subscribers = aSubscriberForEveryTenant(),
    audit = null,
    scheduledChanges = CHANGES_ARE_MADE_BY_A_RUN,
    charges = accountsOwingNothing(),
    shared,
} = {}) {
    const calls = [];
    const ports = shared ?? aDatabase();
    if (!shared && marked) {
        await ports.marks.markIfUnmarked({
            identifier: marked,
            markedAt: ENDED_AT,
            markedBy: 'cli:ops',
        });
    }
    const service = new TenantDeletionService(
        erasers ?? storesNoting(calls, names, answers),
        keep,
        ports.records,
        subscribers,
        ports.transactions,
        ports.ends,
        ports.notices,
        new InstallationMarkService(ports.marks, THIS_INSTALLATION, null),
        ZONE,
        ports.subscriptions,
        ports.holds,
        null,
        audit,
        ports.contracts,
        scheduledChanges,
        charges,
    );
    const logger = aQuietLogger();
    service.logger = logger;
    service.onModuleInit();
    return {
        ...ports,
        ports,
        subscribers,
        scheduledChanges,
        charges,
        service,
        calls,
        said: logger.said,
    };
}

/**
 * What the operator reads of the deletions over `run`'s ports, the database
 * marked as the run finds it; `subscribers` replaces the run's, and `zone` the
 * installation's.
 */
export function aReaderOf(run, subscribers = run.subscribers, zone = ZONE) {
    return new TenantDeletionReadingService(
        run.records,
        subscribers,
        run.ends,
        run.notices,
        new InstallationMarkService(run.marks, THIS_INSTALLATION, null),
        zone,
        run.subscriptions,
        run.holds,
        run.contracts,
        run.scheduledChanges,
        run.charges,
    );
}

/**
 * The operator's own deletion over `run`'s ports: the application answers `keep`
 * for what a tenant keeps, and what is begun is written to `audit`, none unless
 * given. `ports` replaces some of the run's, and what it says in the log is in
 * `said`.
 */
export function anOperatorOver(run, { keep = aKeepReport(), audit = null, ports = {} } = {}) {
    const { subscribers, ...stores } = { ...run, ...ports };
    const service = new TenantOperatorDeletionService(
        storesNoting(run.calls, ['files', 'data']),
        keep,
        stores.records,
        subscribers,
        stores.transactions,
        stores.ends,
        new InstallationMarkService(stores.marks, THIS_INSTALLATION, null),
        ZONE,
        stores.subscriptions,
        stores.holds,
        null,
        audit,
        stores.contracts,
        stores.scheduledChanges,
        stores.charges,
    );
    const logger = aQuietLogger();
    service.logger = logger;
    return { service, said: logger.said };
}

/** Ends the subscription of `tenantId` with its deletion day, holding the tenant to reading. */
export function ended(run, tenantId, deletesOn = DELETES_ON, recordedBy = RUN) {
    return endedAt(run, tenantId, {
        subscriptionId: `subscription-${tenantId}`,
        endsAt: ENDED_AT,
        deletesOn,
        recordedBy,
    });
}

/**
 * Ends `subscriptionId` of `tenantId` at `endsAt`, recorded then, with its
 * deletion day: the reason holding the tenant to reading first, then the end,
 * as the run that records the ends keeps both.
 */
export async function endedAt(
    run,
    tenantId,
    { subscriptionId, endsAt, deletesOn, recordedBy = RUN },
) {
    await run.holds.record({
        tenantId,
        kind: 'ended',
        reference: subscriptionId,
        note: null,
        since: endsAt,
        recordedBy: RUN,
    });
    return run.ends.record({
        tenantId,
        subscriptionId,
        endsAt,
        deletesOn,
        recordedAt: endsAt,
        recordedBy,
    });
}

/** What a subscription carries of a change to a smaller plan in the same rhythm, scheduled for `at`. */
export const aChangeScheduledFor = (at) => ({
    pendingPlan: 'STARTER',
    pendingBillingCycle: 'MONTHLY',
    pendingEffectiveAt: at,
});

/**
 * Schedules a change of the plan of `tenantId`'s subscription for `at`, by
 * default a month before `ENDED_AT`, with `given` in place of some of it, and
 * leaves it unmade, as a run leaves one it cannot make. The tenant is under a
 * contract that ended with its subscription, unless `underAContract` is false.
 */
export async function leaveAChangeDue(
    run,
    tenantId,
    at = CHANGE_DUE_AT,
    given = {},
    { underAContract = true } = {},
) {
    run.subscriptions.changes.set(`subscription-${tenantId}`, {
        ...aChangeScheduledFor(at),
        ...given,
    });
    if (underAContract) await contracted(run, tenantId, CONTRACTED_FROM, ENDED_AT);
}

/** What a run leaves of `tenantId`'s scheduled change once it has made it: nothing. */
export const makeTheChange = (run, tenantId) =>
    run.subscriptions.changes.delete(`subscription-${tenantId}`);

/** The deletion record of `tenantId`, as the store keeps it. */
export const recordOf = (run, tenantId) =>
    run.records.deletions.find((deletion) => deletion.tenantId === tenantId);

/**
 * Concludes a contract for `tenantId` in `run.contracts`, in force from
 * `effectiveFrom`, until `effectiveUntil` where given, with `status`.
 */
export function contracted(run, tenantId, effectiveFrom, effectiveUntil = null, status = 'active') {
    return run.contracts.create({
        tenantId,
        status,
        effectiveFrom,
        effectiveUntil,
        priceSnapshot: {
            currency: 'EUR',
            billingCycle: 'monthly',
            subtotalNet: 49,
            discountNet: 0,
            totalNet: 49,
            vatRate: 19,
            totalGross: 58.31,
        },
        entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: [] },
        lineItems: [],
        parties: partiesNamed('Tenant One GmbH'),
    });
}
