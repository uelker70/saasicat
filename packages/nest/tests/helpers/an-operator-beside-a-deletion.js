// The operator deletes a tenant with their own hand (`SC-ADM-020`) at the moment
// something else decides about it: the tenant comes back, the run begins the
// deletion as its day comes, a second operator confirms the same, or somebody
// suspends it. Whichever locks the reason the deletion begins on first acts, and
// the other waits, sees what was written and gives way. Run over the in-memory
// ports here and over both shipped adapters against PostgreSQL in theirs, since
// only a database proves the lock.
//
// The one that comes second has read everything before the first writes: it is
// stopped right at its transaction. So what it finds after it waited is what it
// read under the lock, and nothing it could have seen before.
//
// `installation` is the one of `./a-return-beside-a-deletion.js`.

import assert from 'node:assert/strict';

import {
    anEndedPilot,
    assertNothingCameBack,
    comingBack,
    withPort,
} from './a-return-beside-a-deletion.js';
import { suspendThrough } from './a-suspension-beside-a-deletion.js';
import { OPERATOR, confirming } from './operator-deletion.js';
import {
    DELETION_DAY,
    LAST_MOMENT,
    RETURN_AT,
    TENANT,
    WEEKS_AFTER_THE_DAY,
} from './subscription-return.js';
import { anOperatorOver, setUp } from './tenant-deletion.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const THE_TENANT = { id: TENANT, slug: 'weber', name: 'Fahrschule Weber' };

/** The subscription ended, and is no pilot any more: nothing the platform holds it for. */
async function anEndedTenant(installation) {
    await anEndedPilot(installation);
    await installation.takeTheMarkOff();
}

/** The moment the operator deletes the tenant at, and how the tenant stands by then. */
const BEFORE_ITS_DAY = { at: RETURN_AT, ends: anEndedTenant };
/** A pilot whose deletion the platform has held for six weeks. */
export const HELD_PAST_ITS_DAY = { at: WEEKS_AFTER_THE_DAY, ends: anEndedPilot };

/** An operator over `installation` who looked at the tenant at `at` and confirms it, followed. */
async function deletingByHand({ ports, subscribers }, { at = RETURN_AT, reason = 'Abuse' } = {}) {
    const { service } = anOperatorOver({ ...ports, subscribers, calls: [] });
    const preview = await service.preview(THE_TENANT, at);
    const given = { typedName: THE_TENANT.name, category: 'abuse', reason };
    return followed(service.confirm(THE_TENANT, confirming(preview, given), OPERATOR, at));
}

/**
 * Has `second` read all it reads before its transaction, then `first` stopped at
 * `method` of its port `name` while it has the lock, shows that `second` waits
 * for it, and lets both end. Each is called with the installation it acts on and
 * answers a call followed.
 */
async function atOneLock(installation, { first, name, method, second }, what) {
    const locking = stoppedBefore(installation.ports.transactions, 'run');
    const writing = stoppedBefore(
        name === 'writes' ? installation.writes : installation.ports[name],
        method,
    );
    const later = await second(withPort(installation, 'transactions', locking.port));
    await untilStopped(locking, later);
    const earlier = await first(
        name === 'writes'
            ? { ...installation, writes: writing.port }
            : withPort(installation, name, writing.port),
    );
    await untilStopped(writing, earlier);
    locking.goOn();
    // Let through either way, or its transaction would stay open.
    await assertWaits(later, what).finally(writing.goOn);
    return { first: await earlier.outcome, second: await later.outcome };
}

const codeOf = ({ error }) => error?.response?.code ?? String(error);
const BEGIN = { name: 'records', method: 'begin' };
const kindsOf = (holds) => holds.map((hold) => hold.kind).sort();

/** Asserts that one deletion of the tenant stands, begun by `by`. */
async function assertOneDeletion({ ports }, by) {
    const records = await ports.records.findForTenants([TENANT]);
    assert.deepEqual(
        records.map(({ byOperator }) => byOperator?.reason ?? null),
        [by],
    );
    assert.deepEqual(kindsOf(await ports.holds.listAllOf(TENANT)), ['deleting', 'ended']);
}

/** The tenant came back first: the operator waits, finds no end any more and begins nothing. */
export async function assertAReturnFirstLeavesNothingToDelete(
    installation,
    { at, ends } = BEFORE_ITS_DAY,
) {
    await ends(installation);
    const { first, second } = await atOneLock(
        installation,
        {
            first: async (over) => comingBack(over, at),
            name: 'writes',
            method: 'startAgain',
            second: (over) => deletingByHand(over, { at }),
        },
        'the operator',
    );
    assert.ifError(first.error);
    assert.equal(codeOf(second), 'TENANT_DELETION_NO_END');
    assert.deepEqual(await installation.ports.records.findForTenants([TENANT]), []);
    assert.deepEqual(await installation.ports.holds.listOpen(TENANT), []);
}

/** The operator was first: the return waits, and is refused as the tenant is being deleted. */
export async function assertTheOperatorFirstRefusesTheReturn(
    installation,
    { at, ends } = BEFORE_ITS_DAY,
) {
    await ends(installation);
    const { first, second } = await atOneLock(
        installation,
        {
            first: (over) => deletingByHand(over, { at }),
            ...BEGIN,
            second: async (over) => comingBack(over, at),
        },
        'the return',
    );
    assert.ifError(first.error);
    assert.equal(codeOf(second), 'TENANT_BEING_DELETED');
    await assertOneDeletion(installation, 'Abuse');
    await assertNothingCameBack(installation);
}

/** The run over `installation` at `at`, the first moment of the deletion day unless given, followed. */
async function running({ ports, subscribers }, at = DELETION_DAY) {
    const { service } = await setUp({ shared: ports, subscribers });
    return followed(service.deleteDue(at));
}

/** The operator confirming in the last moment before the day, followed. */
const atTheLastMoment = (over) => deletingByHand(over, { at: LAST_MOMENT });

/** The run was first as the day came: the operator waits, and is told the deletion has begun. */
export async function assertTheRunFirstLeavesNothingToBegin(installation) {
    await anEndedTenant(installation);
    const { first, second } = await atOneLock(
        installation,
        { first: running, ...BEGIN, second: atTheLastMoment },
        'the operator',
    );
    assert.deepEqual(first, { value: { deleted: 1, halted: 0, failed: 0 } });
    assert.equal(codeOf(second), 'TENANT_DELETION_BEGUN');
    await assertOneDeletion(installation, null);
}

/**
 * The hold fell after the operator's last look, and the run was first: the
 * operator waits, and is told the deletion has begun — the run's, which the
 * record names no operator for.
 */
export async function assertTheRunFirstTakesATenantNothingHoldsAnyMore(installation) {
    const { at, ends } = HELD_PAST_ITS_DAY;
    await ends(installation);
    const { first, second } = await atOneLock(
        installation,
        {
            first: async (over) => {
                await installation.takeTheMarkOff();
                return running(over, at);
            },
            ...BEGIN,
            second: (over) => deletingByHand(over, { at }),
        },
        'the operator',
    );
    assert.deepEqual(first, { value: { deleted: 1, halted: 0, failed: 0 } });
    assert.equal(codeOf(second), 'TENANT_DELETION_BEGUN');
    await assertOneDeletion(installation, null);
}

/** The operator was first as the day came: the run waits, and begins no second deletion. */
export async function assertTheOperatorFirstLeavesTheRunNothingToBegin(installation) {
    await anEndedTenant(installation);
    const { first, second } = await atOneLock(
        installation,
        { first: atTheLastMoment, ...BEGIN, second: running },
        'the run',
    );
    assert.ifError(first.error);
    assert.deepEqual(second, { value: { deleted: 0, halted: 0, failed: 0 } });
    await assertOneDeletion(installation, 'Abuse');
}

/** Two operators confirm what they were both shown: one deletion, of the first. */
export async function assertTwoOperatorsBeginOneDeletion(
    installation,
    { at, ends } = BEFORE_ITS_DAY,
) {
    await ends(installation);
    const { first, second } = await atOneLock(
        installation,
        {
            first: (over) => deletingByHand(over, { at, reason: 'The first' }),
            ...BEGIN,
            second: (over) => deletingByHand(over, { at, reason: 'The second' }),
        },
        'the second operator',
    );
    assert.ifError(first.error);
    assert.equal(codeOf(second), 'TENANT_DELETION_BEGUN');
    await assertOneDeletion(installation, 'The first');
}

const suspending = async ({ ports }) =>
    followed(suspendThrough(ports.holds, ports, TENANT, RETURN_AT));

/** The suspension was first: the operator waits, and is shown the preview that names it. */
export async function assertASuspensionFirstShowsTheOperatorAnotherPreview(installation) {
    await anEndedTenant(installation);
    const { first, second } = await atOneLock(
        installation,
        {
            first: suspending,
            name: 'holds',
            method: 'record',
            second: (over) => deletingByHand(over),
        },
        'the operator',
    );
    assert.ifError(first.error);
    assert.equal(codeOf(second), 'TENANT_DELETION_PREVIEW_CHANGED');
    assert.deepEqual(second.error.response.preview.heldBy, [{ reason: 'suspended' }]);
    assert.deepEqual(await installation.ports.records.findForTenants([TENANT]), []);
    assert.deepEqual(kindsOf(await installation.ports.holds.listOpen(TENANT)), [
        'ended',
        'suspended',
    ]);
}

/** The operator was first: the suspension waits, and is refused as the deletion has begun. */
export async function assertTheOperatorFirstRefusesTheSuspension(installation) {
    await anEndedTenant(installation);
    const { first, second } = await atOneLock(
        installation,
        { first: (over) => deletingByHand(over), ...BEGIN, second: suspending },
        'the suspension',
    );
    assert.ifError(first.error);
    assert.equal(codeOf(second), 'TENANT_DELETION_BEGUN');
    await assertOneDeletion(installation, 'Abuse');
}
