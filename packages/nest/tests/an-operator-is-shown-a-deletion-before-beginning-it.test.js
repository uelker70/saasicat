// What the operator is shown of a tenant before deleting it with their own hand
// (`SC-ADM-020`): the day its end announced, what holds the deletion, what the
// tenant keeps itself and whether it took its export, with a fingerprint the
// confirmation names — or why the tenant cannot be deleted by hand. Looking
// changes nothing, and nobody is named: whoever took the export is shown by
// role (`SC-PRIV-029`).

import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { KEEP_REPORT_READ_TIMEOUT_MS } from '../dist/billing/index.js';
import {
    KEPT,
    LAST_MOMENT,
    NOT_BY_HAND,
    OPERATOR_TAG,
    SUBSCRIPTION,
    TENANT,
    WEEKS_BEFORE,
    anInstallation,
    inState,
    refusalOf,
    stateOf,
} from './helpers/operator-deletion.js';
import { DAY, DELETES_ON, ENDED_AT, contracted } from './helpers/tenant-deletion.js';

const LEGAL_REASONS = ['abuse', 'authority-order', 'tenant-request', 'other-legal'];
const TENANT_USER = 'web:anna@example.com:session-9';

const suspend = (tenant, since = WEEKS_BEFORE) =>
    tenant.holds.record({
        tenantId: TENANT.id,
        kind: 'suspended',
        reference: null,
        note: 'Chargeback',
        since,
        recordedBy: OPERATOR_TAG,
    });

async function reactivate(tenant, at) {
    const open = await tenant.holds.listOpen(TENANT.id);
    const { id } = open.find((hold) => hold.kind === 'suspended');
    await tenant.holds.lift(id, at, OPERATOR_TAG);
}

const download = (tenant, downloadedAt, downloadedBy = TENANT_USER) =>
    tenant.ends.recordExportDownload({
        tenantId: TENANT.id,
        subscriptionId: SUBSCRIPTION,
        downloadedAt,
        downloadedBy,
        fileName: 'weber.zip',
        size: 2048,
    });

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what the operator is shown before the deletion day', () => {
    test('the tenant, its day, its export, what it keeps and the reasons that can be given', async () => {
        const tenant = await anInstallation();
        await download(tenant, new Date('2026-11-02T10:00:00.000Z'));
        await download(tenant, new Date('2026-11-01T10:00:00.000Z'), 'cli:ops');

        const { digest, ...shown } = await tenant.operator.preview(TENANT, WEEKS_BEFORE);

        assert.match(digest, /^[0-9a-f]{64}$/);
        assert.deepEqual(shown, {
            tenant: TENANT,
            deletesOn: DELETES_ON,
            dayHasCome: false,
            heldBy: [],
            exportOfferedFrom: ENDED_AT.toISOString(),
            exportBlockedBySuspension: false,
            downloads: [
                { at: '2026-11-01T10:00:00.000Z', size: 2048, by: 'operator' },
                { at: '2026-11-02T10:00:00.000Z', size: 2048, by: 'tenant-admin' },
            ],
            refusal: null,
            keep: KEPT,
            categories: LEGAL_REASONS,
        });
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('nobody who took the export is named', async () => {
        const tenant = await anInstallation();
        await download(tenant, WEEKS_BEFORE);
        const shown = JSON.stringify(await tenant.operator.preview(TENANT, WEEKS_BEFORE));
        assert.doesNotMatch(shown, /anna@example\.com/);
    });

    test('only downloads of the export offered for this end are shown', async () => {
        const tenant = await anInstallation();
        await download(tenant, new Date(ENDED_AT.getTime() - 1));
        await download(tenant, ENDED_AT);
        await tenant.ends.recordExportDownload({
            ...tenant.ends.downloads[1],
            tenantId: 't2',
            downloadedAt: WEEKS_BEFORE,
        });
        const { downloads } = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        assert.deepEqual(
            downloads.map(({ at }) => at),
            [ENDED_AT.toISOString()],
        );
    });

    test('looking writes nothing and asks no store', async () => {
        const tenant = await anInstallation();
        const before = await stateOf(tenant);
        await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        assert.deepEqual(await stateOf(tenant), before);
    });

    test('a field the application added to the tenant or to a line is not passed on', async () => {
        const tenant = await anInstallation();
        tenant.answer = async () => [{ ...KEPT[0], path: '/srv/weber/receipts' }];
        const shown = await tenant.operator.preview(
            { ...TENANT, adminEmail: 'anna@example.com' },
            WEEKS_BEFORE,
        );
        assert.deepEqual(shown.tenant, TENANT);
        assert.deepEqual(shown.keep, [KEPT[0]]);
    });

    test('a contract that ended with the subscription refuses nothing', async () => {
        const tenant = await anInstallation();
        await contracted(tenant, TENANT.id, new Date('2026-01-01T00:00:00.000Z'), ENDED_AT);
        assert.equal((await tenant.operator.preview(TENANT, WEEKS_BEFORE)).refusal, null);
    });

    test('it is all read inside the bypass', async () => {
        const tenant = await anInstallation();
        const inside = [];
        let depth = 0;
        tenant.operator.rlsBypass = {
            async runWithBypass(work) {
                depth += 1;
                try {
                    return await work();
                } finally {
                    depth -= 1;
                }
            },
        };
        const listAllOf = tenant.holds.listAllOf.bind(tenant.holds);
        tenant.holds.listAllOf = (id) => {
            inside.push(depth);
            return listAllOf(id);
        };
        tenant.answer = async () => {
            inside.push(depth);
            return [];
        };
        await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        assert.deepEqual(inside, [1, 1]);
    });
});

/** What the platform holds a deletion for, and what cannot be told: none of it refuses the operator. */
const HELD_BY_THE_PLATFORM = [
    {
        what: 'a pilot',
        prepare: (tenant) => tenant.subscriptions.pilots.add(SUBSCRIPTION),
        heldBy: [{ reason: 'pilot' }],
    },
    { what: 'a suspended tenant', prepare: suspend, heldBy: [{ reason: 'suspended' }] },
    {
        what: 'a suspended pilot',
        prepare: async (tenant) => {
            tenant.subscriptions.pilots.add(SUBSCRIPTION);
            await suspend(tenant);
        },
        heldBy: [{ reason: 'pilot' }, { reason: 'suspended' }],
    },
    {
        what: 'a tenant whose subscription cannot be read',
        prepare: (tenant) => {
            tenant.subscriptions.listByIds = async () => {
                throw new Error('the subscriptions are unreachable');
            };
        },
        heldBy: [{ reason: 'pilot-unknown' }],
    },
    {
        what: 'a tenant whose subscription is gone',
        prepare: (tenant) => {
            tenant.subscriptions.listByIds = async () => [];
        },
        heldBy: [{ reason: 'pilot-unknown' }],
    },
];

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('what the platform holds is shown and refuses nothing', () => {
    for (const { what, prepare, heldBy } of HELD_BY_THE_PLATFORM) {
        test(`${what} can be deleted, and is shown as held`, async () => {
            const tenant = await anInstallation();
            await prepare(tenant);
            const shown = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
            assert.equal(shown.refusal, null);
            assert.deepEqual(shown.heldBy, heldBy);
            assert.ok(shown.digest);
        });
    }
});

// @requirement SC-PRIV-024 — A tenant is deleted only after its full export was offered in the read-only period
describe('whether a suspension kept the export from being taken', () => {
    test('one that stands, and one that was lifted after the end', async () => {
        const tenant = await anInstallation();
        await suspend(tenant);
        const at = new Date(WEEKS_BEFORE.getTime() + 60_000);
        assert.equal((await tenant.operator.preview(TENANT, at)).exportBlockedBySuspension, true);

        await reactivate(tenant, at);
        const later = new Date(at.getTime() + 60_000);
        const shown = await tenant.operator.preview(TENANT, later);
        assert.deepEqual([shown.heldBy, shown.exportBlockedBySuspension], [[], true]);
    });

    test('not one lifted before the subscription ended', async () => {
        const tenant = await anInstallation();
        await suspend(tenant, new Date('2026-10-01T08:00:00.000Z'));
        await reactivate(tenant, ENDED_AT);
        const shown = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        assert.equal(shown.exportBlockedBySuspension, false);
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('why a tenant cannot be deleted by hand', () => {
    for (const state of NOT_BY_HAND) {
        test(`${state.what}: ${state.body.code}, with no fingerprint to confirm`, async () => {
            const { tenant, at } = await inState(state);
            const before = await stateOf(tenant);

            const { refusal, ...shown } = await tenant.operator.preview(TENANT, at);

            const { message, ...body } = refusal;
            assert.deepEqual(body, state.body);
            assert.ok(message, 'it carries a sentence');
            assert.doesNotMatch(message, /\{/, 'every value is filled in');
            assert.equal('digest' in shown, false);
            assert.equal('keep' in shown, false);
            assert.deepEqual(shown.tenant, TENANT);
            assert.equal(tenant.askedToKeep, 0, 'the application is asked nothing');
            assert.deepEqual(await stateOf(tenant), before);
        });
    }

    test('until the last moment before the day, in the installation’s zone, it can', async () => {
        const tenant = await anInstallation();
        const shown = await tenant.operator.preview(TENANT, LAST_MOMENT);
        assert.deepEqual([shown.refusal, shown.dayHasCome], [null, false]);
        assert.equal((await tenant.operator.preview(TENANT, DAY)).dayHasCome, true);
    });
});

const ticks = async () => {
    for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

// @requirement SC-PRIV-022 — A tenant is erased by the application's stores, after it was told what to keep
describe('where the application does not say what the tenant keeps', () => {
    const NOT_ANSWERED = [
        {
            what: 'it fails',
            answer: async () => {
                throw new Error('receipts of Anna Weber are locked');
            },
            logged: /\(failed\)/,
        },
        {
            what: 'it answers no list',
            answer: async () => ({ receipts: 'Anna Weber' }),
            logged: /\(not-a-list\)/,
        },
        {
            what: 'it answers a count that is none',
            answer: async () => [{ category: 'receipts', count: -1, labels: KEPT[0].labels }],
            logged: /\(count\)/,
        },
    ];
    for (const { what, answer, logged } of NOT_ANSWERED) {
        test(`${what}: no preview, and the log names no data of the tenant`, async () => {
            const tenant = await anInstallation();
            tenant.answer = answer;
            const { status, body } = await refusalOf(tenant.operator.preview(TENANT, WEEKS_BEFORE));
            assert.equal(status, 503);
            assert.equal(body.code, 'TENANT_DELETION_KEEP_NOT_ANSWERED');
            const said = tenant.operatorSaid.error.join('\n');
            assert.match(said, logged);
            assert.doesNotMatch(said, /Weber/);
        });
    }

    test('it is waited for as long as allowed, and no longer', async (t) => {
        mock.timers.enable({ apis: ['setTimeout'] });
        t.after(() => mock.timers.reset());
        const tenant = await anInstallation();
        const asked = () => {
            const answer = Promise.withResolvers();
            tenant.answer = () => answer.promise;
            return answer;
        };

        const inTime = asked();
        const shown = tenant.operator.preview(TENANT, WEEKS_BEFORE);
        await ticks();
        mock.timers.tick(KEEP_REPORT_READ_TIMEOUT_MS - 1);
        inTime.resolve(KEPT);
        assert.deepEqual((await shown).keep, KEPT);

        asked();
        const refused = refusalOf(tenant.operator.preview(TENANT, WEEKS_BEFORE));
        await ticks();
        mock.timers.tick(KEEP_REPORT_READ_TIMEOUT_MS);
        assert.equal((await refused).body.code, 'TENANT_DELETION_KEEP_NOT_ANSWERED');
        assert.match(tenant.operatorSaid.error.join('\n'), /\(timeout\)/);
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what nobody can be shown', () => {
    for (const id of ['', ' ', 't1 ', undefined]) {
        test(`the tenant ${JSON.stringify(id)}: refused before anything is read`, async () => {
            const tenant = await anInstallation();
            const read = [];
            tenant.holds.listAllOf = async (asked) => void read.push(asked);
            await assert.rejects(tenant.operator.preview({ ...TENANT, id }, WEEKS_BEFORE));
            assert.deepEqual(read, []);
        });
    }

    test('where nothing keeps the reasons: a sentence, never that no end is recorded', async () => {
        const tenant = await anInstallation({ ports: { holds: null } });
        await assert.rejects(tenant.operator.preview(TENANT, WEEKS_BEFORE), /SaaSiCatModule/);
    });
});
