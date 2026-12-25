// The notes app names the scheduled plan changes that are due, and asks the
// platform every hour to make them. DB-free: the client answers from rows kept
// here, and the platform's run is stood in for where only the call matters.

// @requirement SC-COMP-014 — The example application is kept in step with the platform

import 'reflect-metadata';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { NotesDuePlanChanges } from '../dist/saas/notes-due-plan-changes.js';
import { NotesPlanChangeJob } from '../dist/saas/notes-plan-change.job.js';

const NOW = new Date('2026-12-01T00:00:00.000Z');
const CHANGE = {
    tenantId: 't1',
    pendingPlan: 'STARTER',
    pendingBillingCycle: 'MONTHLY',
    pendingChangeVersionId: 'pv-starter-1',
    pendingEffectiveAt: NOW,
    canceledAt: null,
    canceledEffectiveAt: null,
};

/** Whether `row` is one a `where` of the client asks for. */
const matches = (row, where) =>
    Object.entries(where).every(([column, asked]) =>
        'not' in asked
            ? row[column] !== asked.not
            : row[column] !== null && row[column] <= asked.lte,
    );

/** What the notes app names due at `NOW`, of one subscription with `fields`. */
function dueOf(fields) {
    const row = { id: 'sub-1', status: 'ACTIVE', ...CHANGE, ...fields };
    const findMany = async ({ where, select }) =>
        [row]
            .filter((one) => matches(one, where))
            .map((one) => Object.fromEntries(Object.keys(select).map((key) => [key, one[key]])));
    return new NotesDuePlanChanges({ subscription: { findMany } }).findDuePendingPlanChanges(NOW);
}

describe('the plan changes the notes app names due', () => {
    test('one is due from its very moment, with the version and the moment it was shown at', async () => {
        assert.deepEqual(await dueOf({}), [CHANGE]);
    });

    test('one of a cancelled subscription is named with the cancellation, which the platform weighs', async () => {
        const cancelled = {
            canceledAt: new Date('2026-11-20T00:00:00.000Z'),
            canceledEffectiveAt: NOW,
        };
        assert.deepEqual(await dueOf(cancelled), [{ ...CHANGE, ...cancelled }]);
    });

    for (const [what, fields] of [
        ['a millisecond before its date', { pendingEffectiveAt: new Date(NOW.getTime() + 1) }],
        ['in a trial, whose conversion makes it', { status: 'TRIAL' }],
        ['where none is scheduled', { pendingPlan: null, pendingEffectiveAt: null }],
    ]) {
        test(`none is due ${what}`, async () => {
            assert.deepEqual(await dueOf(fields), []);
        });
    }
});

describe('the job of the notes app that has them made', () => {
    /** How often a run asked the platform. */
    async function asksWhile(locked) {
        let asked = 0;
        await new NotesPlanChangeJob(
            { materializeDuePlanChanges: async () => ({ applied: (asked += 1) }) },
            { isLocked: async () => locked },
        ).run();
        return asked;
    }

    test('asks the platform, and waits while the application is locked for maintenance', async () => {
        assert.deepEqual([await asksWhile(false), await asksWhile(true)], [1, 0]);
    });

    test('runs every hour, over the platform’s run and the changes the notes app names', async () => {
        // What the platform does not start without, from `.env.example`. Each
        // test file runs in a process of its own, so nothing is put back.
        process.env.SECRET_SEALER_KEY = 'ZGVtby1rZXktZm9yLXRoZS1ub3Rlc2FwcC1zdGFjayE=';
        process.env.SAASICAT_INSTALLATION = 'notesapp-test';
        const { Test } = await import('@nestjs/testing');
        const { AppModule } = await import('../dist/app.module.js');
        // The app is compiled to CommonJS, so the classes and the tokens are
        // those its `require` loads.
        const { PENDING_PLAN_QUERY_PORT_TOKEN, PendingPlanMaterializationService } = createRequire(
            import.meta.url,
        )('@saasicat/nest/billing');

        // Compiling builds every provider, connects to nothing and starts no job.
        const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
        try {
            const job = moduleRef.get(NotesPlanChangeJob, { strict: false });
            assert.ok(job.planChanges instanceof PendingPlanMaterializationService);
            const port = moduleRef.get(PENDING_PLAN_QUERY_PORT_TOKEN, { strict: false });
            assert.ok(port instanceof NotesDuePlanChanges);
            assert.deepEqual(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', job.run), {
                cronTime: '0 0-23/1 * * *',
            });
        } finally {
            await moduleRef.close();
        }
    });
});
