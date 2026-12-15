// An operator of the notes app deletes a tenant before its day, and resumes a
// deletion that halted, with the commands the notes app ships: `notesapp
// tenants …`, its built command line run as a process against PostgreSQL. Each
// command starts the platform from the application's own options, finds the
// tenant in the application's table, checks the one-time code against the
// operator's sealed secret, and leaves what the next command, and the next run,
// finds. The next run is the platform's own, started as the notes app's seed
// starts it, and erases the tenant through the notes app's eraser well before
// the day its end names.
//
// The database is the notes app's own, built and seeded as its entrypoint does
// (`helpers/the-notes-apps-database.mjs`).
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

// @requirement SC-COMP-014 — The example application is kept in step with the platform

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

import { PrismaTenantDeletionRepository } from '@saasicat/adapter-prisma';

import {
    ENVIRONMENT,
    NOTESAPP_ROOT,
    buildAndSeed,
    databaseUrl,
} from './helpers/the-notes-apps-database.mjs';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
// The platform's own dependency, which an authenticator app stands in for.
const { generate } = createRequire(require.resolve('@saasicat/nest'))('otplib');

const execFileAsync = promisify(execFile);
const OPERATOR = 'admin@notesapp.example';
const DAY_MS = 24 * 60 * 60 * 1000;
const REASON = 'Order 14 Js 2210/26 of the public prosecutor';

/** The secret of the operator's second factor, from the URI the seed prints. */
function secretIn(printed) {
    const uri = printed.split(/\s/).find((word) => word.startsWith('otpauth://'));
    assert.ok(uri, `the seed printed no second factor:\n${printed}`);
    return new URL(uri).searchParams.get('secret');
}

/** Runs `notesapp …args` as the operator, who answers every question with `reply`. */
async function notesapp(args, { reply = 'never asked', ...environment } = {}) {
    const env = {
        ...process.env,
        ...ENVIRONMENT,
        NOTESAPP_ADMIN_EMAIL: OPERATOR,
        SAAS_PLATFORM_CLI_PROMPT_REPLY: reply,
        ...environment,
    };
    const run = execFileAsync(process.execPath, ['dist/cli/main.js', ...args], {
        cwd: NOTESAPP_ROOT,
        env,
        timeout: 120_000,
    });
    return run.then(
        (done) => ({ ...done, code: 0 }),
        ({ stdout, stderr, code }) => ({ stdout, stderr, code }),
    );
}

/** The digest in the call that `stdout` names to run next. */
const digestIn = (stdout) => stdout.split(' --preview ')[1].split(' ')[0];

/**
 * What the platform's deletion run comes to at `now`, as the notes app's
 * quarter-hourly job calls it: in a platform started from the application's own
 * options and environment, as its seed starts one.
 */
async function theDeletionRunAt(now) {
    const outside = Object.fromEntries(
        Object.keys(ENVIRONMENT).map((key) => [key, process.env[key]]),
    );
    Object.assign(process.env, ENVIRONMENT);
    const { NestFactory } = require('@nestjs/core');
    const startedIn = process.cwd();
    // The options read `config/saas.yaml` relative to the directory the
    // application starts in.
    process.chdir(NOTESAPP_ROOT);
    const platform = await NestFactory.createApplicationContext(
        require('../../dist/seed.module.js').SeedModule,
        { logger: ['error'] },
    ).finally(() => process.chdir(startedIn));
    try {
        // The app is compiled to CommonJS: the run is the class its `require` loads.
        const { TenantDeletionService } = require('@saasicat/nest/billing');
        return await platform.get(TenantDeletionService, { strict: false }).deleteDue(now);
    } finally {
        await platform.close();
        for (const [key, value] of Object.entries(outside)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

describe('the operator of the notes app at its command line, on PostgreSQL', () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const TENANT = 'tenant-b';
    let secret;
    const deletions = () =>
        prisma.subscriberTenantDeletion.findMany({
            where: { tenantId: TENANT },
            include: { resumptions: true },
        });
    const code = () => generate({ secret });

    /**
     * Leaves the deletion `id` as a run does that found one invoice less after a
     * store erased; answers how many the subscriber has.
     */
    async function haltedOverAnInvoice(id, subscriberId) {
        const records = new PrismaTenantDeletionRepository(prisma);
        const now = await records.countCommercialRecord(subscriberId);
        await records.recordCommercial(id, 'before', { ...now, invoices: now.invoices + 1 });
        await records.recordCommercial(id, 'after', now);
        const halt = 'commercial-record-lost';
        const failure = { step: 'guard', store: 'notes', code: halt, at: new Date() };
        await records.recordFailure(id, failure, halt);
        return now.invoices;
    }

    before(async () => {
        secret = secretIn(await buildAndSeed(prisma));

        // Its trial ran out unbought yesterday, and its data is deleted in two
        // weeks: what the platform's run leaves of an end.
        const endsAt = new Date(Date.now() - DAY_MS);
        const starter = await prisma.planVersion.findUniqueOrThrow({
            where: { planId_version: { planId: 'STARTER', version: 1 } },
        });
        const { id: subscriptionId } = await prisma.subscription.create({
            data: {
                tenantId: TENANT,
                plan: 'STARTER',
                billingCycle: 'MONTHLY',
                status: 'CANCELED',
                planVersionId: starter.id,
                startedAt: new Date(endsAt.getTime() - 14 * DAY_MS),
                trialEndsAt: endsAt,
                canceledEffectiveAt: endsAt,
            },
        });
        const recordedBy = 'job:platform:subscription-ends';
        await prisma.tenantAccessHold.create({
            data: {
                tenantId: TENANT,
                kind: 'ended',
                reference: subscriptionId,
                since: endsAt,
                recordedBy,
            },
        });
        await prisma.subscriptionEnd.create({
            data: {
                tenantId: TENANT,
                subscriptionId,
                endsAt,
                deletesOn: new Date(Date.now() + 14 * DAY_MS),
                recordedAt: endsAt,
                recordedBy,
            },
        });
    });

    after(() => prisma.$disconnect());

    // @requirement SC-ADM-061 — The operator deletes a tenant held past its day with the safeguards of an early deletion
    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('deletes a tenant before its day: shown first, then with the code, and never without it', async () => {
        const unmarked = await notesapp(['tenants', 'delete-now', TENANT]);
        assert.equal(unmarked.code, 6, unmarked.stderr);
        assert.match(unmarked.stderr, /not marked as an installation/);

        const marked = await notesapp(['installation', 'mark', ENVIRONMENT.SAASICAT_INSTALLATION], {
            reply: await code(),
        });
        assert.equal(marked.code, 0, marked.stderr);

        const looked = await notesapp(['tenants', 'delete-now', TENANT]);
        assert.equal(looked.code, 0, looked.stderr);
        assert.match(looked.stdout, /Tenant B \(Starter\)/);
        const typed = [
            'tenants',
            'delete-now',
            TENANT,
            '--apply',
            '--preview',
            digestIn(looked.stdout),
            '--name',
            'Tenant B (Starter)',
            '--category',
            'authority-order',
            '--reason',
            REASON,
        ];

        const withoutCode = await notesapp(typed, { reply: '000000' });
        const unconfirmed = await notesapp(typed, {
            reply: await code(),
            NOTESAPP_ENV: 'production',
        });
        assert.deepEqual([withoutCode.code, unconfirmed.code], [3, 1], unconfirmed.stderr);
        assert.deepEqual(await deletions(), []);

        const done = await notesapp([...typed, '--yes'], {
            reply: await code(),
            NOTESAPP_ENV: 'production',
        });

        assert.equal(done.code, 0, done.stderr);
        const [begun, ...more] = await deletions();
        assert.deepEqual(more, []);
        assert.deepEqual(
            [begun.operatorCategory, begun.operatorReason, begun.closedAt],
            ['authority-order', REASON, null],
        );
        const audited = await prisma.auditLog.findMany({
            where: { tenantId: TENANT, entity: 'TenantDeletion' },
        });
        assert.equal(audited.length, 1);
        assert.equal(audited[0].action, 'TENANT_DELETION_BROUGHT_FORWARD');
        assert.ok(audited[0].actorTag.startsWith(`cli:${OPERATOR}:`), audited[0].actorTag);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('resumes it where a run halted it over a lost invoice: shown first, then with the loss accepted', async () => {
        const [{ id, subscriberId }] = await deletions();
        const invoices = await haltedOverAnInvoice(id, subscriberId);

        const looked = await notesapp(['tenants', 'resume-deletion', TENANT]);
        assert.equal(looked.code, 0, looked.stderr);
        assert.ok(
            looked.stdout.includes(`invoices: ${invoices + 1} before, ${invoices} now (1 missing)`),
            looked.stdout,
        );
        const typed = [
            'tenants',
            'resume-deletion',
            TENANT,
            '--apply',
            '--preview',
            digestIn(looked.stdout),
            '--accept-loss',
            '--reason',
            REASON,
        ];

        const withoutCode = await notesapp(typed, { reply: '000000' });
        assert.equal(withoutCode.code, 3, withoutCode.stderr);
        assert.deepEqual((await deletions())[0].resumptions, []);

        const done = await notesapp(typed, { reply: await code() });

        assert.equal(done.code, 0, done.stderr);
        const [resumed] = await deletions();
        assert.equal(resumed.halt, null);
        assert.equal(resumed.resumptions.length, 1);
        assert.equal(resumed.resumptions[0].lossAcceptedReason, REASON);
    });

    test('the next run erases the tenant the operator deleted, though its day is two weeks off', async () => {
        const now = new Date();
        const { deletesOn } = await prisma.subscriptionEnd.findFirstOrThrow({
            where: { tenantId: TENANT },
        });
        assert.ok(deletesOn.getTime() > now.getTime() + 13 * DAY_MS, String(deletesOn));
        const users = () => prisma.user.count({ where: { tenantId: TENANT } });
        assert.ok((await users()) > 0);

        const run = await theDeletionRunAt(now);

        assert.deepEqual([run.deleted, run.halted, run.failed], [1, 0, 0]);
        const [closed] = await deletions();
        assert.notEqual(closed.closedAt, null);
        assert.equal(closed.operatorCategory, 'authority-order');
        assert.equal(await prisma.tenant.findUnique({ where: { id: TENANT } }), null);
        assert.equal(await users(), 0);
        assert.notEqual(await prisma.tenant.findUnique({ where: { id: 'tenant-a' } }), null);
    });
});
