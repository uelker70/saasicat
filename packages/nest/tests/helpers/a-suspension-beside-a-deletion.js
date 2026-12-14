// The operator suspends a tenant at the moment the run begins its deletion
// (`SC-PRIV-030`), in either order: whichever of the two locks the reason the
// deletion begins on second waits for the first, and gives way to it. Run over
// the in-memory ports here and over both shipped adapters against PostgreSQL in
// theirs, since only a database proves the lock.

import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { Reflector } from '@nestjs/core';

import { TenantAccessService } from '../../dist/index.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import { DAY, ENDED_AT, ended, setUp } from './tenant-deletion.js';

const TENANT = 't1';
const OPERATOR = 'web:ops@example.com:s1';
/** How long the second is given to go on if nothing holds it up. */
const UNTIL_IT_WOULD_HAVE_GONE_ON_MS = 300;

/**
 * `port`, with a call of `method` stopped before it is made: `reached` settles
 * once it was called, and `goOn` lets it through.
 */
function stoppedBefore(port, method) {
    const reached = Promise.withResolvers();
    const released = Promise.withResolvers();
    const stopped = async (...args) => {
        reached.resolve();
        await released.promise;
        return port[method](...args);
    };
    return {
        port: new Proxy(port, {
            get(target, name) {
                if (name === method) return stopped;
                const value = target[name];
                return typeof value === 'function' ? value.bind(target) : value;
            },
        }),
        reached: reached.promise,
        goOn: released.resolve,
    };
}

/** Follows `promise`: how it ended, and whether it has. */
function followed(promise) {
    const state = { settled: false };
    state.outcome = promise.then(
        (value) => {
            state.settled = true;
            return { value };
        },
        (error) => {
            state.settled = true;
            return { error };
        },
    );
    return state;
}

/** Fails if `second` went on although the first has not ended. */
async function assertWaits(second, what) {
    await pause(UNTIL_IT_WOULD_HAVE_GONE_ON_MS);
    assert.equal(second.settled, false, `${what} did not wait for the other`);
}

/** Marks the database as this installation's and ends `TENANT`'s subscription in it. */
async function anEndedTenant(ports) {
    await ports.marks.markIfUnmarked({
        identifier: THIS_INSTALLATION,
        markedAt: ENDED_AT,
        markedBy: 'cli:ops',
    });
    await ended(ports, TENANT);
}

const suspendThrough = (holds, ports) =>
    new TenantAccessServiceOver(holds, ports).suspend(TENANT, 'Chargeback', OPERATOR, DAY);

/** The access service over `holds`, told of the ends as the platform tells it. */
class TenantAccessServiceOver extends TenantAccessService {
    constructor(holds, { ends, transactions }) {
        super(holds, new Reflector(), null, transactions);
        this.answerEndsFrom({
            exportDeliveredBy: 'platform',
            endsOf: async (tenantId, ids) =>
                (await ends.listFor(ids)).filter((end) => end.tenantId === tenantId),
            endsWithDownloadsOf: async () => [],
            pilotsOf: async () => new Map(),
        });
    }
}

const kindsOf = (holds) => holds.map((hold) => hold.kind).sort();

/** The suspension has the reason first: the run waits for it, finds it and begins nothing. */
export async function assertASuspensionFirstHoldsTheDeletion({ ports, subscribers }) {
    await anEndedTenant(ports);
    const run = await setUp({ shared: ports, subscribers });
    const recording = stoppedBefore(ports.holds, 'record');

    const suspending = followed(suspendThrough(recording.port, ports));
    await recording.reached;
    const deleting = followed(run.service.deleteDue(DAY));
    // Let through either way, or its transaction would stay open.
    await assertWaits(deleting, 'the deletion').finally(recording.goOn);

    const { value: suspension, error } = await suspending.outcome;
    assert.ifError(error);
    assert.equal(suspension?.kind, 'suspended');
    assert.deepEqual(await deleting.outcome, { value: { deleted: 0, halted: 1, failed: 0 } });
    assert.deepEqual(await ports.records.findForTenants([TENANT]), []);
    assert.deepEqual(kindsOf(await ports.holds.listOpen(TENANT)), ['ended', 'suspended']);
    const [end] = await ports.ends.listFor([`subscription-${TENANT}`]);
    assert.deepEqual(end.deletionHeld, { from: DAY, by: ['suspended'] });
    assert.deepEqual(run.calls, [], 'no store was asked about the tenant');
}

/** The deletion has the reason first: the suspension waits for it and is refused, never recorded. */
export async function assertADeletionFirstRefusesTheSuspension({ ports, subscribers }) {
    await anEndedTenant(ports);
    const beginning = stoppedBefore(ports.records, 'begin');
    const run = await setUp({ shared: { ...ports, records: beginning.port }, subscribers });

    const deleting = followed(run.service.deleteDue(DAY));
    await beginning.reached;
    const suspending = followed(suspendThrough(ports.holds, ports));
    // Let through either way, or its transaction would stay open.
    await assertWaits(suspending, 'the suspension').finally(beginning.goOn);

    const { error } = await suspending.outcome;
    assert.equal(error?.response?.code, 'TENANT_DELETION_BEGUN', String(error));
    assert.deepEqual(await deleting.outcome, { value: { deleted: 1, halted: 0, failed: 0 } });
    assert.deepEqual(kindsOf(await ports.holds.listAllOf(TENANT)), ['deleting', 'ended']);
}
