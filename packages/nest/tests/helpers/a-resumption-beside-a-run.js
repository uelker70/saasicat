// The operator resumes a halted deletion (`SC-PRIV-031`) at the moment somebody
// else comes to it: a second operator who was shown the same, or a run that had
// read the deletion before it was halted. The first has written the resumption
// and not committed it. A second operator waits for that and then finds nothing
// halted; a run still reads the halt and leaves the deletion to the next one. Run
// over both shipped adapters against PostgreSQL, since only a database keeps what
// is not committed from others.
//
// `installation` is the one of `./a-return-beside-a-deletion.js`. The
// subscriber's commercial record is the test's to count, so that a store can
// take part of it along; everything else is the database's.

import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

import { anEndedPilot, withPort } from './a-return-beside-a-deletion.js';
import {
    DATA,
    FILES,
    RESUMED_AT,
    WHOLE,
    accepting,
    anOperatorResumingOver,
    without,
} from './halted-deletion.js';
import { OPERATOR } from './operator-deletion.js';
import { DELETION_DAY, TENANT } from './subscription-return.js';
import { setUp } from './tenant-deletion.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const ONE_INVOICE_LOST = without(WHOLE, { invoices: 1 });

/** How long a run that nothing holds up is given to come to its end. */
const LONGER_THAN_A_RUN_MS = 10_000;

/** `port` with `method` answered by `answer`, which is handed what it was called with. */
const answering = (port, method, answer) =>
    new Proxy(port, {
        get(target, name) {
            if (name === method) return answer;
            const value = target[name];
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });

/** The run over `installation` on the deletion day, its stores answering `answers`, followed. */
async function running({ ports, subscribers }, answers = {}) {
    const { service } = await setUp({
        shared: ports,
        subscribers,
        names: [DATA, FILES],
        answers,
    });
    return followed(service.deleteDue(DELETION_DAY));
}

/**
 * A deletion a run halted because `DATA` took an invoice along.
 * `readBeforeTheHalt` is called with the installation once the deletion has begun
 * and before it is halted, as another instance reads it then, and what it answers
 * is `meanwhile`.
 */
async function aHaltedDeletion(installation, readBeforeTheHalt = async () => {}) {
    let counts = WHOLE;
    const counted = withPort(
        installation,
        'records',
        answering(installation.ports.records, 'countCommercialRecord', async () => counts),
    );
    await anEndedPilot(installation);
    await installation.takeTheMarkOff();
    const unreachable = { [DATA]: { count: () => Promise.reject(new Error('unreachable')) } };
    const begun = await running(counted, unreachable);
    assert.deepEqual(await begun.outcome, { value: { deleted: 0, halted: 0, failed: 1 } });
    const meanwhile = await readBeforeTheHalt(counted);
    const taking = { [DATA]: { erase: () => void (counts = ONE_INVOICE_LOST) } };
    const halted = await running(counted, taking);
    assert.deepEqual(await halted.outcome, { value: { deleted: 0, halted: 1, failed: 0 } });
    return { counted, meanwhile };
}

/**
 * The operator over `installation` accepting the loss for `reason`, followed, its
 * transaction stopped once the resumption is written; `goOn` lets it commit.
 */
async function resumingUncommitted(installation, reason) {
    const { records, transactions } = installation.ports;
    const written = Promise.withResolvers();
    const released = Promise.withResolvers();
    const resume = (id, haltedAt, at, accepted) =>
        transactions.run(async (tx) => {
            const resumed = await records.resume(id, haltedAt, at, accepted, tx);
            written.resolve();
            await released.promise;
            return resumed;
        });
    const over = withPort(installation, 'records', answering(records, 'resume', resume));
    const call = await accepted(over, reason);
    await untilStopped({ reached: written.promise }, call);
    return { call, goOn: released.resolve };
}

/** The operator over `installation` who looked at the deletion and accepts the loss for `reason`, followed. */
async function accepted({ ports }, reason) {
    const { service } = anOperatorResumingOver(ports);
    const preview = await service.preview(TENANT);
    const given = accepting(preview, { reason });
    return followed(service.resume(TENANT, given, OPERATOR, RESUMED_AT));
}

const theDeletion = async ({ ports }) => (await ports.records.findForTenants([TENANT]))[0];

const resumedOnceFor = (reason) => [
    { at: RESUMED_AT, lossAccepted: { reason, counts: ONE_INVOICE_LOST } },
];

/** Two operators accept the loss they were both shown: the second waits, and one resumption stands. */
export async function assertTwoOperatorsResumeOnce(installation) {
    const { counted } = await aHaltedDeletion(installation);
    const { records } = counted.ports;
    const writing = stoppedBefore(records, 'resume');
    const second = await accepted(withPort(counted, 'records', writing.port), 'The second');
    await untilStopped(writing, second);
    const first = await resumingUncommitted(counted, 'The first');
    writing.goOn();
    await assertWaits(second, 'the second operator').finally(first.goOn);

    assert.ifError((await first.call.outcome).error);
    const { error } = await second.outcome;
    assert.equal(error?.response?.code, 'TENANT_DELETION_NOT_HALTED', String(error));
    const { halt, resumptions } = await theDeletion(installation);
    assert.deepEqual([halt, resumptions], [null, resumedOnceFor('The first')]);
}

/** A run over `installation` that has read the deletion as due and not claimed it yet, followed; `goOn` lets it. */
async function aRunAboutToClaim(installation) {
    const claiming = stoppedBefore(installation.ports.records, 'claim');
    const run = await running(withPort(installation, 'records', claiming.port));
    await untilStopped(claiming, run);
    return { run, goOn: claiming.goOn };
}

/**
 * Two runs had read the deletion before it was halted. The one that comes to it
 * before the operator's resumption is committed finds it halted and leaves it
 * alone; the one that comes after counts against the loss they accepted, and
 * closes it.
 */
export async function assertARunGoesByTheLossAccepted(installation) {
    const { counted, meanwhile } = await aHaltedDeletion(installation, async (begun) => [
        await aRunAboutToClaim(begun),
        await aRunAboutToClaim(begun),
    ]);
    const [before, after] = meanwhile;
    const operator = await resumingUncommitted(counted, 'Accepted');
    before.goOn();
    const early = await Promise.race([
        before.run.outcome,
        pause(LONGER_THAN_A_RUN_MS, 'waits for the operator', { ref: false }),
    ]).finally(operator.goOn);
    assert.deepEqual(early, { value: { deleted: 0, halted: 0, failed: 0 } });

    assert.ifError((await operator.call.outcome).error);
    after.goOn();
    assert.deepEqual(await after.run.outcome, { value: { deleted: 1, halted: 0, failed: 0 } });
    const { closedAt, resumptions, commercialBefore, commercialAfter } =
        await theDeletion(installation);
    assert.ok(closedAt);
    assert.deepEqual(resumptions, resumedOnceFor('Accepted'));
    assert.deepEqual([commercialBefore, commercialAfter], [WHOLE, ONE_INVOICE_LOST]);
}
