// A subscription of the notes app that is active without a contract: the
// operator is shown it, and once the application writes the contract as the
// guide says ("A subscription that runs without a contract"), it is charged and
// no longer shown.
//
// Over HTTP, through the application as it is served, behind the demo's guard,
// on the notes app's own database, built and seeded as its entrypoint does
// (`helpers/the-notes-apps-database.mjs`).
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract

import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { buildAndSeed, databaseUrl } from './helpers/the-notes-apps-database.mjs';
import { serveTheNotesApp } from './helpers/the-notes-apps-platform.mjs';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_START = new Date(Date.now() - 5 * DAY_MS);
const PERIOD_END = new Date(Date.now() + 25 * DAY_MS);

const AS_THE_OPERATOR = { 'x-demo-tenant': 'admin', 'x-demo-role': 'SUPER_ADMIN' };
const AS_THE_TENANT = { 'x-demo-tenant': 'tenant-b' };

/** The seeded tenants: three under the contract the seed wrote, and the two given one below. */
const TENANTS = ['tenant-a', 'acme', 'globex', 'tenant-b', 'initech'];

describe('the operator of the notes app sees who nobody charges, on PostgreSQL', () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    let app;

    before(async () => {
        await buildAndSeed(prisma);
        const starter = await prisma.planVersion.findUniqueOrThrow({
            where: { planId_version: { planId: 'STARTER', version: 1 } },
        });
        const subscription = {
            plan: 'STARTER',
            billingCycle: 'MONTHLY',
            planVersionId: starter.id,
        };
        // Set active by hand, and the contract left out.
        await prisma.subscription.create({
            data: {
                ...subscription,
                tenantId: 'tenant-b',
                status: 'ACTIVE',
                startedAt: PERIOD_START,
                currentPeriodStart: PERIOD_START,
                currentPeriodEnd: PERIOD_END,
            },
        });
        // In its trial, whose contract is written when it converts.
        await prisma.subscription.create({
            data: {
                ...subscription,
                tenantId: 'initech',
                status: 'TRIAL',
                startedAt: PERIOD_START,
                trialEndsAt: PERIOD_END,
            },
        });
        app = await serveTheNotesApp();
    });

    after(async () => {
        await app?.close();
        await prisma.$disconnect();
    });

    const request = (path, headers) => fetch(`${app.origin}/api/v1/admin/${path}`, { headers });
    const question = `subscriptions/without-contract?${new URLSearchParams(
        TENANTS.map((tenantId) => ['tenantId', tenantId]),
    )}`;

    /** Whom the operator is shown. */
    async function shown() {
        const answer = await request(question, AS_THE_OPERATOR);
        assert.equal(answer.status, 200);
        return (await answer.json()).tenantIds;
    }

    test('the manifest announces it, and the operator is shown the one without a contract', async () => {
        const manifest = await (await request('manifest', AS_THE_OPERATOR)).json();

        assert.equal(manifest.capabilities['subscriptions.withoutContract'], true);
        assert.deepEqual(await shown(), ['tenant-b']);
    });

    test('a tenant is refused, for its own subscription too', async () => {
        for (const path of [question, 'subscriptions/without-contract?tenantId=tenant-b']) {
            assert.equal((await request(path, AS_THE_TENANT)).status, 403);
        }
    });

    test('once the application writes the contract, it is charged and shown no longer', async () => {
        const {
            CONTRACT_FREEZE_PORT_TOKEN,
            SubscriberChargeService,
        } = require('@saasicat/nest/billing');
        const charges = () =>
            prisma.subscriberLedgerEntry.count({ where: { tenantId: 'tenant-b' } });
        await app.get(SubscriberChargeService).recordDueCharges('tenant-b');
        assert.equal(await charges(), 0, 'without a contract nothing is charged');

        await app
            .get(CONTRACT_FREEZE_PORT_TOKEN)
            .freezeOnPlanChange('tenant-b', 'STARTER', 'MONTHLY', PERIOD_START, null);
        await app.get(SubscriberChargeService).recordDueCharges('tenant-b');

        assert.equal(await charges(), 1, 'the period it is in is charged');
        assert.deepEqual(await shown(), []);
    });
});
