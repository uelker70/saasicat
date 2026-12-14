// A tenant whose subscription ended and whose deletion the operator begins with
// their own hand (`TenantOperatorDeletionService`), over the in-memory ports of
// a deletion (`./tenant-deletion.js`): what the application says of the tenant,
// the states in which it cannot be deleted by hand, and everything a refusal
// must leave as it was.

import assert from 'node:assert/strict';

import { THIS_INSTALLATION } from './installation-mark.js';
import {
    DAY,
    DELETES_ON,
    aSubscriberForEveryTenant,
    anOperatorOver,
    contracted,
    ended,
    setUp,
} from './tenant-deletion.js';

/** The tenant as the application names it. */
export const TENANT = Object.freeze({ id: 't1', slug: 'weber', name: 'Fahrschule Weber' });
export const SUBSCRIPTION = `subscription-${TENANT.id}`;
/** The morning of 10 November in Berlin, three weeks before the deletion day. */
export const WEEKS_BEFORE = new Date('2026-11-10T08:00:00.000Z');
/** The last moment of 30 November in Berlin: the day before the deletion day. */
export const LAST_MOMENT = new Date(DAY.getTime() - 1);
/** The morning of 15 December in Berlin, two weeks after the deletion day. */
export const WEEKS_AFTER = new Date('2026-12-15T08:00:00.000Z');

/** The operator as a page names who acts, and the tag the platform would write of them. */
export const OPERATOR = {
    userId: 'user-ops',
    email: 'ops@example.com',
    source: 'web',
    context: 'session-1',
};
export const OPERATOR_TAG = 'web:ops@example.com:session-1';
export const REASON = 'Order 14 Js 2210/26 of the public prosecutor, received on 9 November';

/** What the application says the tenant keeps itself, unless a test says otherwise. */
export const KEPT = [
    { category: 'receipts', count: 412, labels: { de: 'Belege', en: 'Receipts' } },
    { category: 'contracts', count: 3, labels: { de: 'Verträge', en: 'Contracts' } },
];

/** An audit log that keeps what it is told in `entries`. */
export function anAuditLog() {
    const entries = [];
    return { entries, log: async (entry) => void entries.push(entry) };
}

/**
 * The run over one database with `TENANT`, its subscription ended unless
 * `hasEnded` says otherwise, and the operator over the same one. The
 * application's report answers `run.answer()`, which a test replaces, and
 * `run.askedToKeep` counts how often it was asked.
 */
export async function anInstallation({ hasEnded = true, ports = {}, ...options } = {}) {
    const run = await setUp(options);
    if (hasEnded) await ended(run, TENANT.id);
    const audit = anAuditLog();
    const tenant = {
        ...run,
        audit,
        askedToKeep: 0,
        answer: async () => structuredClone(KEPT),
    };
    const keep = {
        keep: () => {
            tenant.askedToKeep += 1;
            return tenant.answer();
        },
    };
    const { service, said } = anOperatorOver(run, { keep, audit, ports });
    return Object.assign(tenant, { run: run.service, operator: service, operatorSaid: said });
}

/** Suspends the tenant from `since` on, as the operator does. */
export const suspend = (tenant, since = WEEKS_BEFORE) =>
    tenant.holds.record({
        tenantId: TENANT.id,
        kind: 'suspended',
        reference: null,
        note: 'Chargeback',
        since,
        recordedBy: OPERATOR_TAG,
    });

/** Lifts the tenant's suspension at `at`. */
export async function reactivate(tenant, at) {
    const open = await tenant.holds.listOpen(TENANT.id);
    const { id } = open.find((hold) => hold.kind === 'suspended');
    await tenant.holds.lift(id, at, OPERATOR_TAG);
}

/** What the operator sends to confirm `preview`, with `given` in place of some of it. */
export const confirming = (preview, given = {}) => ({
    previewDigest: preview.digest,
    typedName: TENANT.name,
    category: 'authority-order',
    reason: REASON,
    ...given,
});

/** Everything kept of the tenants, for a refusal to leave as it is. */
export async function stateOf(tenant) {
    return structuredClone({
        holds: tenant.holds.holds,
        ends: tenant.ends.ends,
        downloads: tenant.ends.downloads,
        deletions: tenant.records.deletions,
        contracts: (await tenant.contracts.list({})).map(
            ({ id, status, effectiveFrom, effectiveUntil }) => ({
                id,
                status,
                effectiveFrom,
                effectiveUntil,
            }),
        ),
        audited: tenant.audit.entries,
        storesAsked: tenant.calls,
    });
}

/** The answer `call` is refused with; fails where it is not refused, or with nothing to answer. */
export async function refusalOf(call) {
    const { error, value } = await call.then(
        (answered) => ({ value: answered }),
        (thrown) => ({ error: thrown }),
    );
    assert.ok(error, `was not refused but answered ${JSON.stringify(value)}`);
    assert.ok(error.response?.code, `was refused with no code: ${error.stack}`);
    return { status: error.getStatus(), body: error.response };
}

/** Looks and confirms at `at`, with `given` in place of some of what is sent. */
export async function deleteByHand(tenant, { given, at = WEEKS_BEFORE } = {}) {
    const preview = await tenant.operator.preview(TENANT, at);
    return tenant.operator.confirm(TENANT, confirming(preview, given), OPERATOR, at);
}

/** Asserts that `call` is refused with `status` and `code`, and that it wrote nothing; answers the body. */
export async function assertRefused(tenant, call, status, code) {
    const before = await stateOf(tenant);
    const refused = await refusalOf(call());
    assert.deepEqual([refused.status, refused.body.code], [status, code]);
    assert.deepEqual(await stateOf(tenant), before, 'a refusal writes nothing');
    return refused.body;
}

/** Links the subscriber of `TENANT` to it no longer. */
const unlinked = (tenant) => tenant.subscribers.unlinkTenant(TENANT.id, WEEKS_BEFORE);

/**
 * Every state in which the operator cannot delete the tenant by hand at `at`,
 * `WEEKS_BEFORE` unless it says otherwise: how it comes about, and the body of
 * the refusal without its sentence.
 */
export const NOT_BY_HAND = [
    {
        what: 'no end is recorded',
        options: { hasEnded: false },
        body: { code: 'TENANT_DELETION_NO_END' },
    },
    {
        what: 'a reason names an end that nobody recorded',
        options: { hasEnded: false },
        prepare: ({ holds }) =>
            holds.record({
                tenantId: TENANT.id,
                kind: 'ended',
                reference: SUBSCRIPTION,
                note: null,
                since: WEEKS_BEFORE,
                recordedBy: 'job:platform:subscription-ends',
            }),
        body: { code: 'TENANT_DELETION_NO_END' },
    },
    {
        what: 'the tenant came back',
        prepare: async ({ holds, ends }) => {
            const [reason] = await holds.listOpen(TENANT.id);
            await holds.lift(reason.id, WEEKS_BEFORE, 'web:anna@example.com:tenant-billing');
            await ends.lift(SUBSCRIPTION, WEEKS_BEFORE);
        },
        body: { code: 'TENANT_DELETION_NO_END' },
    },
    {
        what: 'only another tenant ended',
        options: { hasEnded: false },
        prepare: (tenant) => ended(tenant, 't2'),
        body: { code: 'TENANT_DELETION_NO_END' },
    },
    {
        what: 'the operator has begun its deletion',
        prepare: async ({ operator }) => {
            const preview = await operator.preview(TENANT, WEEKS_BEFORE);
            await operator.confirm(TENANT, confirming(preview), OPERATOR, WEEKS_BEFORE);
        },
        body: { code: 'TENANT_DELETION_BEGUN', params: { tenantId: TENANT.id } },
    },
    {
        what: 'the run has deleted it',
        prepare: async ({ run }) =>
            assert.deepEqual(await run.deleteDue(DAY), { deleted: 1, halted: 0, failed: 0 }),
        at: DAY,
        body: { code: 'TENANT_DELETION_BEGUN', params: { tenantId: TENANT.id } },
    },
    {
        what: 'the database is marked as no installation',
        options: { marked: null },
        body: {
            code: 'TENANT_DELETION_INSTALLATION_UNMARKED',
            params: { expected: THIS_INSTALLATION },
        },
    },
    {
        what: 'the database is marked as another installation',
        options: { marked: 'production' },
        body: {
            code: 'TENANT_DELETION_INSTALLATION_DIFFERS',
            params: { expected: THIS_INSTALLATION, marked: 'production' },
        },
    },
    {
        what: 'it has no subscriber',
        prepare: unlinked,
        body: { code: 'TENANT_DELETION_NO_SUBSCRIBER' },
    },
    {
        what: 'a contract runs past the end',
        prepare: (tenant) => contracted(tenant, TENANT.id, new Date('2026-01-01T00:00:00.000Z')),
        body: {
            code: 'TENANT_DELETION_CONTRACT_STILL_RUNNING',
            params: { contractId: 'contract-1' },
        },
    },
    {
        what: 'its day has come and nothing holds it',
        at: DAY,
        body: {
            code: 'TENANT_DELETION_LEFT_TO_THE_RUN',
            params: { deletesOn: DELETES_ON },
            dayParams: ['deletesOn'],
        },
    },
];

/** `TENANT` in `state`, one of `NOT_BY_HAND`, with nothing the state itself wrote counted. */
export async function inState({ options, prepare, at = WEEKS_BEFORE }) {
    const tenant = await anInstallation({ ...options, subscribers: aSubscriberForEveryTenant() });
    await prepare?.(tenant);
    tenant.askedToKeep = 0;
    return { tenant, at };
}
