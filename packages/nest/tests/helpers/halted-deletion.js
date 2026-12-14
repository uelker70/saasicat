// A tenant whose deletion a run halted, because part of its subscriber's
// commercial record was gone after a store erased, and the operator who resumes
// it (`TenantDeletionResumeService`), over the in-memory ports of a deletion
// (`./tenant-deletion.js`). The commercial record is the test's own to take
// parts from and put them back.

import assert from 'node:assert/strict';

import { InstallationMarkService, TenantDeletionResumeService } from '../../dist/billing/index.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import { OPERATOR, anAuditLog } from './operator-deletion.js';
import { DAY, ZONE, aQuietLogger, ended, recordOf, setUp } from './tenant-deletion.js';

/** The tenant whose deletion is halted: its id alone, since its row may be gone. */
export const T1 = 't1';
/** The store that erases first, and takes part of the commercial record along. */
export const DATA = 'data';
/** The store that erases after it. */
export const FILES = 'files';

/** The subscriber's commercial record before any store erased. */
export const WHOLE = Object.freeze({
    subscriber: 1,
    contracts: 2,
    charges: 15,
    invoices: 14,
    payments: 13,
    credits: 1,
});

/** The afternoon of 4 December in Berlin, three days after the deletion day. */
export const RESUMED_AT = new Date('2026-12-04T14:00:00.000Z');
export const REASON =
    'No backup of invoice 2026-0007 exists; agreed with the auditor on 3 December';

/** `counts` with `parts` taken from them. */
export function without(counts, parts) {
    const left = { ...counts };
    for (const [part, taken] of Object.entries(parts)) left[part] -= taken;
    return left;
}

/**
 * The operator who resumes the deletions over `run`'s ports. `ports` replaces
 * some of the run's, and what the service says in the log is in `said`.
 */
export function anOperatorResumingOver(run, { audit = null, rlsBypass = null, ports = {} } = {}) {
    const stores = { ...run, ...ports };
    const service = new TenantDeletionResumeService(
        stores.records,
        new InstallationMarkService(stores.marks, THIS_INSTALLATION, null),
        ZONE,
        rlsBypass,
        audit,
    );
    const logger = aQuietLogger();
    service.logger = logger;
    return { service, said: logger.said };
}

/**
 * An installation with `T1`, its subscription ended, whose stores erase `DATA`
 * first and then `FILES`, each taking the parts `takes` names of the commercial
 * record along. `counts` is that record as it stands, for a test to change.
 */
export async function anInstallationWhoseStoresTake(takes) {
    const audit = anAuditLog();
    const world = { counts: { ...WHOLE }, audit };
    const answers = Object.fromEntries(
        Object.entries(takes).map(([name, parts]) => [
            name,
            { erase: () => void (world.counts = without(world.counts, parts)) },
        ]),
    );
    const run = await setUp({ names: [DATA, FILES], answers, audit });
    run.records.commercialRecord = () => ({ ...world.counts });
    await ended(run, T1);
    const { service, said } = anOperatorResumingOver(run, { audit });
    return Object.assign(world, run, {
        run: run.service,
        operator: service,
        operatorSaid: said,
    });
}

/**
 * The deletion of `T1` halted on its day: `DATA` took one invoice along unless
 * `takes` says otherwise. What led there is cleared from the calls and the audit
 * log, so that both hold what comes after.
 */
export async function aHaltedDeletion(takes = { [DATA]: { invoices: 1 } }) {
    const world = await anInstallationWhoseStoresTake(takes);
    assert.deepEqual(await world.run.deleteDue(DAY), { deleted: 0, halted: 1, failed: 0 });
    world.calls.length = 0;
    world.audit.entries.length = 0;
    world.said.error.length = 0;
    return world;
}

/** What the run comes to as it goes on with the deletion, and what it asked of the stores. */
export async function nextRun(world, at = DAY) {
    world.calls.length = 0;
    return { run: await world.run.deleteDue(at), calls: [...world.calls] };
}

/** What the operator sends to accept the loss `preview` shows, with `given` in place of some of it. */
export const accepting = (preview, given = {}) => ({
    previewDigest: preview.digest,
    acceptLoss: true,
    reason: REASON,
    ...given,
});

/** Looks at the deletion of `T1` and resumes it with `given` beside the preview's digest. */
export async function resumeByHand(world, given = {}, at = RESUMED_AT) {
    const { digest } = await world.operator.preview(T1);
    return world.operator.resume(T1, { previewDigest: digest, ...given }, OPERATOR, at);
}

/** The record of `T1`'s deletion as it stands, not as it was read. */
export const theRecord = (world) => structuredClone(recordOf(world, T1));
