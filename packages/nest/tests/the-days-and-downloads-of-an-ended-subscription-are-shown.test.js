// What is shown of a subscription that ended: to every user of its tenant the
// last day it can still read and the day its data is deleted on, and to the
// operator on the tenant's page that day and every download of the tenant's
// export, each with its moment and who took it (`SC-CANC-037`, `SC-PRIV-020`).
//
// The ends and the downloads are read once per request, whatever the number of
// reasons, and only where an ended subscription is among them; the operator
// reads them past the tenants' policy, as every read of the administration is,
// and a tenant's own users within it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AdminResourcesService } from '../dist/admin/index.js';
import {
    TenantAccessStateController,
    TenantDataExportService,
    TenantInvoicesController,
} from '../dist/billing/index.js';
import { TenantAccessService } from '../dist/index.js';
import {
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
} from '../dist/testing/index.js';
import { SubscriptionsOfTheEnds, aChangeScheduledFor } from './helpers/tenant-deletion.js';

const ENDED = new Date('2026-11-30T23:00:00.000Z');
const FIRST = new Date('2026-12-02T08:00:00.000Z');
const SECOND = new Date('2026-12-09T08:00:00.000Z');
const ACME = { id: 't1', slug: 'acme', name: 'Acme', isActive: true };

/** Counts every read of the ends and of the downloads. */
function countedEnds() {
    const ends = new FakeSubscriptionEndRepository();
    const reads = { ends: 0, downloads: 0 };
    const listFor = ends.listFor.bind(ends);
    const listExportDownloadsFor = ends.listExportDownloadsFor.bind(ends);
    ends.listFor = async (ids) => {
        reads.ends += 1;
        return listFor(ids);
    };
    ends.listExportDownloadsFor = async (ids) => {
        reads.downloads += 1;
        return listExportDownloadsFor(ids);
    };
    return { ends, reads };
}

/**
 * `t1` held back for `kinds`, its subscription's end recorded where
 * `endRecorded`, and the export wired over the counted store.
 */
async function installation({
    kinds = ['ended'],
    endRecorded = true,
    deletesOn = '2026-12-31',
} = {}) {
    const holds = new FakeTenantAccessHoldRepository();
    for (const kind of kinds) {
        await holds.record({
            tenantId: ACME.id,
            kind,
            reference: kind === 'ended' ? 'sub-t1' : kind === 'overdue' ? 'inv-1' : null,
            note: kind === 'suspended' ? 'chargeback under review' : null,
            since: ENDED,
            recordedBy: 'job:platform:subscription-ends',
        });
    }
    const { ends, reads } = countedEnds();
    if (endRecorded) {
        await ends.record({
            tenantId: ACME.id,
            subscriptionId: 'sub-t1',
            endsAt: ENDED,
            deletesOn,
            recordedAt: ENDED,
            recordedBy: 'job:platform:subscription-ends',
        });
    }
    const lifted = { count: 0 };
    const bypass = {
        runWithBypass: async (work) => {
            lifted.count += 1;
            return work();
        },
    };
    const access = new TenantAccessService(holds, new Reflector());
    const subscriptions = new SubscriptionsOfTheEnds(ends);
    const exports = new TenantDataExportService(
        ends,
        { export: async () => ({ content: new Uint8Array(1), mediaType: 'x/y', fileName: 'f' }) },
        subscriptions,
        access,
        bypass,
        null,
    );
    exports.onModuleInit();
    const admin = new AdminResourcesService(
        {
            getTenantDetail: async (slug) =>
                slug === ACME.slug ? { ...ACME, subscription: null, users: [] } : null,
        },
        { log: async () => {} },
        access,
    );
    return { holds, ends, subscriptions, reads, lifted, access, admin };
}

/** A download of `tenantId`'s export for `subscriptionId` at `at`. */
const downloaded = (ends, at, tenantId = ACME.id, subscriptionId = 'sub-t1') =>
    ends.recordExportDownload({
        tenantId,
        subscriptionId,
        downloadedAt: at,
        downloadedBy: `web:admin@${tenantId}.example:s-1`,
        downloadedByUserId: `u-admin-${tenantId}`,
        size: 2048,
    });

const asUser = (role) => ({
    method: 'GET',
    user: { tenantId: ACME.id, sub: 'u-1', role },
    headers: {},
});

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
describe('every user of the tenant reads the days its ended subscription leaves', () => {
    test('a user without any role reads the last readable day and the deletion day', async () => {
        const { access } = await installation();

        const view = await new TenantAccessStateController(null, null, access).state(
            asUser('USER'),
        );

        assert.deepEqual(
            view.reasons.map(({ kind, readOnlyUntil, deletesOn }) => [
                kind,
                readOnlyUntil,
                deletesOn,
            ]),
            [['ended', '2026-12-30', '2026-12-31']],
        );
        assert.equal(view.mayExport, false);
    });

    test('a user holding the billing permission reads them too, and the administrator is offered the export', async () => {
        const { access } = await installation();

        const view = await new TenantInvoicesController(null, null, null, null, access).accessState(
            asUser('TENANT_ADMIN'),
        );

        assert.equal(view.reasons[0].deletesOn, '2026-12-31');
        assert.equal(view.mayExport, true);
    });

    test('both reads say whether the deletion is due, by the moment they are asked at', async () => {
        // Days far from any moment the suite runs at, so the server's own
        // clock decides the same way whenever it runs.
        for (const [deletesOn, due] of [
            ['2000-01-01', true],
            ['2999-12-31', false],
        ]) {
            const { access } = await installation({ deletesOn });
            const reads = [
                await new TenantAccessStateController(null, null, access).state(asUser('USER')),
                await new TenantInvoicesController(null, null, null, null, access).accessState(
                    asUser('TENANT_ADMIN'),
                ),
            ];
            for (const view of reads) assert.equal(view.reasons[0].deletionDue, due, deletesOn);
        }
    });

    test('the ends are read once, whatever the number of reasons', async () => {
        const { access, reads } = await installation({ kinds: ['ended', 'overdue', 'suspended'] });

        await access.viewOf(ACME.id, {
            timeZone: 'UTC',
            holdsBillingPermission: false,
            mayPay: false,
            isTenantAdministrator: false,
        });

        assert.equal(reads.ends, 1);
    });

    test('and not at all where no subscription ended', async () => {
        const { access, reads } = await installation({ kinds: ['overdue'], endRecorded: false });

        await access.viewOf(ACME.id, {
            timeZone: 'UTC',
            holdsBillingPermission: true,
            mayPay: false,
            isTenantAdministrator: true,
        });

        assert.equal(reads.ends, 0);
    });

    test("a tenant's own users read the ends within its own scope", async () => {
        const { access, lifted } = await installation();

        await access.viewOf(ACME.id, {
            timeZone: 'UTC',
            holdsBillingPermission: false,
            mayPay: false,
            isTenantAdministrator: true,
        });

        assert.equal(lifted.count, 0);
    });
});

/** What the application answers where its database is away. */
const unreadable = async () => {
    throw Object.assign(new Error('for Anna Weber'), { code: 'ECONNRESET' });
};

/** What the platform holds a deletion for, and how each comes about. */
const PLATFORM_HOLDS = [
    { what: 'a pilot', hold: ({ subscriptions }) => subscriptions.pilots.add('sub-t1') },
    {
        what: 'suspended',
        hold: ({ holds }) =>
            holds.record({
                tenantId: ACME.id,
                kind: 'suspended',
                reference: null,
                note: 'chargeback under review',
                since: ENDED,
                recordedBy: 'web:ops@example.com:s1',
            }),
    },
    {
        what: 'one whose subscription cannot be read',
        hold: ({ subscriptions }) => {
            subscriptions.listByIds = unreadable;
        },
    },
    {
        what: 'one whose subscription is not found',
        hold: ({ subscriptions }) => {
            subscriptions.listByIds = async () => [];
        },
    },
    {
        what: 'one whose subscription is answered as another tenant’s',
        hold: ({ subscriptions }) => {
            subscriptions.listByIds = async (ids) =>
                ids.map((id) => ({ tenantId: 't2', subscription: { id, isPilot: false } }));
        },
    },
];

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('while the platform holds the deletion', () => {
    /** The two reads a user of the tenant has of its state. */
    const readsOf = (access) => [
        () => new TenantAccessStateController(null, null, access).state(asUser('USER')),
        () =>
            new TenantInvoicesController(null, null, null, null, access).accessState(
                asUser('TENANT_ADMIN'),
            ),
    ];
    const toldOf = (view) => {
        const ended = view.reasons.find((reason) => reason.kind === 'ended');
        return [ended.readOnlyUntil, ended.deletesOn, ended.deletionDue, ended.deletionHeld];
    };

    for (const { what, hold } of PLATFORM_HOLDS) {
        test(`of ${what}: no user is told a day, on either read, and the operator still reads it`, async (t) => {
            // The log says what cannot be read; what it says is asked below.
            t.mock.method(Logger.prototype, 'error', () => {});
            const setup = await installation();
            await hold(setup);

            for (const read of readsOf(setup.access)) {
                assert.deepEqual(toldOf(await read()), [null, null, null, true]);
            }
            const reasons = (await setup.admin.getTenantDetail('acme')).accessReasons;
            assert.equal(reasons.find(({ kind }) => kind === 'ended').deletesOn, '2026-12-31');
        });
    }

    test('of none of them: the days, and that nothing holds it', async () => {
        const { access } = await installation({ deletesOn: '2999-12-31' });
        for (const read of readsOf(access)) {
            assert.deepEqual(toldOf(await read()), ['2999-12-30', '2999-12-31', false, false]);
        }
    });

    // @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
    test('for a change of plan that is due and not made: the days all the same, since a run makes it and the tenant is deleted then', async () => {
        const { access, subscriptions } = await installation({ deletesOn: '2999-12-31' });
        const before = new Date(ENDED.getTime() - 1);
        subscriptions.changes.set('sub-t1', aChangeScheduledFor(before));
        for (const read of readsOf(access)) {
            assert.deepEqual(toldOf(await read()), ['2999-12-30', '2999-12-31', false, false]);
        }
    });

    test('that its subscription cannot be read is said once a day, with the code and not the message', async (t) => {
        const said = [];
        t.mock.method(Logger.prototype, 'error', (message) => said.push(message));
        const { access, subscriptions } = await installation();
        subscriptions.listByIds = unreadable;
        const [read] = readsOf(access);

        await read();
        await read();

        assert.equal(said.length, 1, said.join('\n'));
        assert.match(said[0], /tenant t1 .*cannot be read \(ECONNRESET/);
        assert.doesNotMatch(said[0], /Weber/);
    });

    test('the subscription is read once, and not at all where none ended', async () => {
        const endedOnce = await installation({ kinds: ['ended', 'overdue'] });
        await readsOf(endedOnce.access)[0]();
        assert.deepEqual(endedOnce.subscriptions.reads, [['sub-t1']]);

        const none = await installation({ kinds: ['overdue'], endRecorded: false });
        await readsOf(none.access)[0]();
        assert.deepEqual(none.subscriptions.reads, []);
    });
});

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
describe("the operator's page names the day and every download of the export", () => {
    // @requirement SC-PRIV-020 — A tenant's administrator takes its full export, from the platform or the application
    test('the deletion day, and every download with its moment and who took it, the oldest first', async () => {
        const { admin, ends } = await installation();
        await downloaded(ends, SECOND);
        await downloaded(ends, FIRST);

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.equal(reason.kind, 'ended');
        assert.equal(reason.deletesOn, '2026-12-31');
        const taken = { by: 'web:admin@t1.example:s-1', userId: 'u-admin-t1', size: 2048 };
        assert.deepEqual(reason.exportDownloads, [
            { at: FIRST.toISOString(), ...taken },
            { at: SECOND.toISOString(), ...taken },
        ]);
    });

    test('none taken yet is an empty list, not an absent one', async () => {
        const { admin } = await installation();

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.deepEqual(reason.exportDownloads, []);
    });

    test('every other reason carries neither a day nor downloads', async () => {
        const { admin } = await installation({ kinds: ['ended', 'overdue', 'suspended'] });

        const reasons = (await admin.getTenantDetail('acme')).accessReasons;

        assert.deepEqual(
            reasons.map(({ kind, deletesOn, exportDownloads }) => [
                kind,
                deletesOn,
                exportDownloads,
            ]),
            [
                ['ended', '2026-12-31', []],
                ['overdue', null, null],
                ['suspended', null, null],
            ],
        );
    });

    test('an ended subscription whose end is not recorded yet carries no day and no downloads', async () => {
        const { admin } = await installation({ endRecorded: false });

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.deepEqual([reason.deletesOn, reason.exportDownloads], [null, []]);
    });

    // @requirement SC-PRIV-024 — A tenant is deleted only after its full export was offered in the read-only period
    test('a tenant that came back and ended again is listed the downloads of this end alone', async () => {
        const { admin, ends } = await installation();
        await downloaded(ends, FIRST);
        assert.equal(await ends.lift('sub-t1', new Date('2026-12-05T10:00:00.000Z')), true);
        const endedAgain = new Date('2027-03-31T22:00:00.000Z');
        await ends.record({
            tenantId: ACME.id,
            subscriptionId: 'sub-t1',
            endsAt: endedAgain,
            deletesOn: '2027-05-01',
            recordedAt: new Date('2027-03-31T22:05:00.000Z'),
            recordedBy: 'job:platform:subscription-ends',
        });
        const afterTheSecondEnd = new Date('2027-04-02T09:00:00.000Z');
        await downloaded(ends, afterTheSecondEnd);

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.equal(reason.deletesOn, '2027-05-01');
        assert.deepEqual(
            reason.exportDownloads.map((download) => download.at),
            [afterTheSecondEnd.toISOString()],
        );
    });

    test("another tenant's downloads under the same subscription are not listed", async () => {
        const { admin, ends } = await installation();
        await downloaded(ends, FIRST, 't2', 'sub-t1');

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.deepEqual(reason.exportDownloads, []);
    });

    test('the ends and the downloads are read once each, past the tenants’ policy', async () => {
        const { admin, reads, lifted } = await installation({
            kinds: ['ended', 'overdue', 'suspended'],
        });

        await admin.getTenantDetail('acme');

        assert.deepEqual(reads, { ends: 1, downloads: 1 });
        assert.equal(lifted.count, 1);
    });

    test('and not at all where no subscription ended', async () => {
        const { admin, reads, lifted } = await installation({
            kinds: ['overdue'],
            endRecorded: false,
        });

        await admin.getTenantDetail('acme');

        assert.deepEqual(reads, { ends: 0, downloads: 0 });
        assert.equal(lifted.count, 0);
    });

    test('where nothing answers for the ends, the reason stays without a day', async () => {
        const holds = new FakeTenantAccessHoldRepository();
        await holds.record({
            tenantId: ACME.id,
            kind: 'ended',
            reference: 'sub-t1',
            note: null,
            since: ENDED,
            recordedBy: 'job:platform:subscription-ends',
        });
        const admin = new AdminResourcesService(
            { getTenantDetail: async () => ({ ...ACME, subscription: null, users: [] }) },
            { log: async () => {} },
            new TenantAccessService(holds, new Reflector()),
        );

        const [reason] = (await admin.getTenantDetail('acme')).accessReasons;

        assert.deepEqual(
            [reason.kind, reason.deletesOn, reason.exportDownloads],
            ['ended', null, []],
        );
    });
});
