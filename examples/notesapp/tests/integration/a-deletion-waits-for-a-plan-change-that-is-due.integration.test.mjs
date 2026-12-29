// A tenant of the notes app whose plan change is due and cannot be made is not
// deleted on its deletion day: what it used since the date of the change is
// charged only by the run that makes it, and the deletion would take the
// subscription that run reads. Played on PostgreSQL through the application the
// notes app serves, each moment set by the test: the change waits because the
// add-on booked has no price beside the new plan, and once it has one, the
// change is made, the month is charged and the next run deletes the tenant.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

// @requirement SC-COMP-014 — The example application is kept in step with the platform

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
    MOMENTS,
    TENANT,
    aTenantWhosePlanChangeWaits,
    chargedFrom,
    platformOf,
    priceTheAddOnBesideStarter,
} from './helpers/a-tenant-whose-plan-change-waits.mjs';
import { buildAndSeed, databaseUrl } from './helpers/the-notes-apps-database.mjs';
import { serveTheNotesApp } from './helpers/the-notes-apps-platform.mjs';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const DELETION_DAY = '2026-12-27';
const FIRST_RUN = new Date('2026-12-27T00:05:00+01:00');
const SECOND_RUN = new Date('2026-12-27T00:20:00+01:00');
const CHANGE_RUN = new Date('2026-12-27T01:00:00+01:00');
const LAST_RUN = new Date('2026-12-27T01:15:00+01:00');
const HELD_BY = ['plan-change-due'];

describe('a tenant of the notes app whose plan change waits is due for deletion, on PostgreSQL', () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    let app;
    let platform;
    let waiting;

    const subscription = () => prisma.subscription.findUnique({ where: { tenantId: TENANT } });
    const end = () => prisma.subscriptionEnd.findFirstOrThrow({ where: { tenantId: TENANT } });
    const deletion = () =>
        prisma.subscriberTenantDeletion.findUnique({ where: { tenantId: TENANT } });

    before(async () => {
        await buildAndSeed(prisma);
        app = await serveTheNotesApp();
        platform = platformOf(app);
        waiting = await aTenantWhosePlanChangeWaits(prisma, platform);
    });

    after(async () => {
        await app?.close();
        await prisma.$disconnect();
    });

    test('its change is refused, its account waits and its deletion day is set', async () => {
        const row = await subscription();
        assert.equal(row.plan, 'PRO');
        assert.equal(row.pendingPlan, 'STARTER');
        assert.equal(row.canceledEffectiveAt.toISOString(), MOMENTS.ended.toISOString());
        assert.equal((await end()).deletesOn.toISOString().slice(0, 10), DELETION_DAY);

        const refused = await prisma.auditLog.findFirstOrThrow({
            where: { tenantId: TENANT, action: 'SCHEDULED_PLAN_CHANGE_FAILED' },
        });
        assert.equal(refused.changes.reason, 'contract-refused');
        assert.equal(refused.changes.code, 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN');

        const month = {
            from: MOMENTS.started.toISOString(),
            until: MOMENTS.changeDue.toISOString(),
        };
        assert.deepEqual(await chargedFrom(prisma, MOMENTS.started), [
            { source: 'bundle', net: '6.00', ...month },
            { source: 'plan', net: '29.00', ...month },
        ]);
    });

    // @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
    test('the operator is shown that change with the reason the contract was refused for', async () => {
        const { label } = await prisma.bundle.findFirstOrThrow({
            where: { versions: { some: { id: waiting.bundleVersionId } } },
        });
        const [change, ...more] = await platform.notMade.ofTenant(TENANT, FIRST_RUN);

        assert.deepEqual(more, []);
        assert.deepEqual(
            [change.kind, change.since, change.charging],
            ['scheduled-change', MOMENTS.changeDue.toISOString(), 'nothing'],
        );
        assert.deepEqual(
            change.reasons.map(({ reason, code, params }) => [
                reason,
                code,
                params.bundleName,
                params.planKey,
            ]),
            [['contract-refused', 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN', label, 'STARTER']],
        );
    });

    // @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
    test('on its day the run keeps it, says why, and keeps the hold it found first', async () => {
        const first = await platform.deletions.deleteDue(FIRST_RUN);
        const second = await platform.deletions.deleteDue(SECOND_RUN);

        assert.deepEqual([first.deleted, first.halted, first.failed], [0, 1, 0]);
        assert.deepEqual([second.deleted, second.halted, second.failed], [0, 1, 0]);
        assert.notEqual(await subscription(), null);
        assert.equal(await deletion(), null);

        const kept = await end();
        assert.equal(kept.deletionHeldFrom.toISOString(), FIRST_RUN.toISOString());
        assert.deepEqual(kept.deletionHeldBy, HELD_BY);

        const shown = await platform.reading.ofTenant(TENANT, FIRST_RUN);
        assert.equal(shown.status.kind, 'halted');
        assert.equal(shown.status.deletesOn, DELETION_DAY);
        assert.deepEqual(
            shown.status.heldBy.map(({ reason }) => reason),
            HELD_BY,
        );

        const said = app.logged.filter((line) =>
            line.includes(`Tenant ${TENANT} is due for deletion and is not deleted`),
        );
        assert.equal(said.length, 1, 'once a day, not once a run');
        assert.ok(said[0].includes('SCHEDULED_PLAN_CHANGE_FAILED'), said[0]);
    });

    // @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
    // @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
    // @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
    test('once the add-on has a price, the month is charged and the next run deletes it', async () => {
        await priceTheAddOnBesideStarter(prisma, waiting.bundleVersionId);

        assert.deepEqual(await platform.changes.materializeDuePlanChanges(CHANGE_RUN), {
            applied: 1,
        });

        const row = await subscription();
        assert.deepEqual([row.plan, row.pendingPlan], ['STARTER', null]);
        assert.deepEqual(
            await platform.notMade.ofTenant(TENANT, CHANGE_RUN),
            [],
            'and the operator is shown nothing more, though the audit log keeps the refusal',
        );
        const contracts = await prisma.subscriptionContract.findMany({
            where: { tenantId: TENANT },
            orderBy: { effectiveFrom: 'asc' },
        });
        assert.equal(contracts[0].status, 'superseded');
        assert.deepEqual(
            contracts.map((one) => [one.effectiveFrom, one.effectiveUntil]),
            [
                [MOMENTS.started, MOMENTS.changeDue],
                [MOMENTS.changeDue, MOMENTS.ended],
            ],
            'one contract for each month',
        );
        const month = { from: MOMENTS.changeDue.toISOString(), until: MOMENTS.ended.toISOString() };
        const charged = [
            { source: 'bundle', net: '8.00', ...month },
            { source: 'plan', net: '9.00', ...month },
        ];
        assert.deepEqual(await chargedFrom(prisma, MOMENTS.changeDue), charged);

        const run = await platform.deletions.deleteDue(LAST_RUN);

        assert.deepEqual([run.deleted, run.halted, run.failed], [1, 0, 0]);
        assert.equal(await prisma.tenant.findUnique({ where: { id: TENANT } }), null);
        const record = await deletion();
        assert.notEqual(record.closedAt, null);
        assert.equal(record.heldFrom.toISOString(), FIRST_RUN.toISOString());
        assert.deepEqual(record.heldBy, HELD_BY);
        assert.deepEqual(
            await chargedFrom(prisma, MOMENTS.changeDue),
            charged,
            'the account stays',
        );
    });
});
