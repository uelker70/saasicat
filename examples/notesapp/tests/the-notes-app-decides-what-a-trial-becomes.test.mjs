// The notes app's rule for a trial that ran out: a tenant with a payment method
// goes on as a paying customer, and one without has its subscription ended.
// What either takes is the platform's, so the services are stood in for by
// ones that note whom they were called for. DB-free.

// @requirement SC-COMP-014 — The example application is kept in step with the platform

import 'reflect-metadata';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { NotesTrialEndJob } from '../dist/saas/notes-trial-end.job.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);

const trialOf = (tenantId, trialEndsAt, overrides = {}) => ({
    tenantId,
    status: 'TRIAL',
    trialEndsAt,
    canceledAt: null,
    canceledEffectiveAt: null,
    ...overrides,
});

/** Whether `row` is one a `where` of the client asks for. */
const matches = (row, where) =>
    Object.entries(where).every(([column, asked]) =>
        asked?.lte ? row[column] !== null && row[column] <= asked.lte : row[column] === asked,
    );

/** A run over `subscriptions`: whom it converted, whom it ended and what it logged. */
async function runOver(subscriptions, { paying = [], refused = [], locked = false } = {}) {
    const converted = [];
    const ended = [];
    const logged = [];
    const job = new NotesTrialEndJob(
        {
            subscription: {
                findMany: async ({ where }) => subscriptions.filter((row) => matches(row, where)),
            },
        },
        { current: async (tenantId) => (paying.includes(tenantId) ? { id: 'card' } : null) },
        {
            convert: async (tenantId) => {
                if (refused.includes(tenantId)) throw new Error('No subscriber');
                converted.push(tenantId);
            },
        },
        { endRanOut: async (tenantId) => void ended.push(tenantId) },
        { isLocked: async () => locked },
    );
    job.logger = { error: (line) => logged.push(line) };
    await job.run();
    return { converted, ended, logged };
}

describe('a trial of the notes app that ran out', () => {
    test('is converted for a tenant with a payment method, and ended for one without', async () => {
        const trials = [trialOf('t-paying', daysAgo(1)), trialOf('t-without', daysAgo(1))];
        const { converted, ended } = await runOver(trials, { paying: ['t-paying'] });
        assert.deepEqual([converted, ended], [['t-paying'], ['t-without']]);
    });

    const leftAlone = [
        ['that still runs', trialOf('t1', daysAgo(-1))],
        [
            'its tenant cancelled',
            trialOf('t1', daysAgo(1), { canceledAt: daysAgo(3), canceledEffectiveAt: daysAgo(1) }),
        ],
        ['converted before', trialOf('t1', daysAgo(40), { status: 'ACTIVE' })],
        ['without an end', trialOf('t1', null)],
    ];
    for (const [what, trial] of leftAlone) {
        test(`one ${what} is neither converted nor ended`, async () => {
            for (const paying of [['t1'], []]) {
                const { converted, ended } = await runOver([trial], { paying });
                assert.deepEqual([converted, ended], [[], []]);
            }
        });
    }

    test('one that cannot be converted is logged with its tenant, and holds up no other', async () => {
        const trials = [trialOf('t-refused', daysAgo(1)), trialOf('t-paying', daysAgo(1))];
        const { converted, ended, logged } = await runOver(trials, {
            paying: ['t-refused', 't-paying'],
            refused: ['t-refused'],
        });
        assert.deepEqual([converted, ended], [['t-paying'], []]);
        assert.equal(logged.length, 1);
        assert.match(logged[0], /t-refused.*No subscriber/);
    });

    test('waits while the application is locked for maintenance', async () => {
        const trials = [trialOf('t-paying', daysAgo(1)), trialOf('t-without', daysAgo(1))];
        const { converted, ended } = await runOver(trials, { paying: ['t-paying'], locked: true });
        assert.deepEqual([converted, ended], [[], []]);
    });
});

test('the application runs the job every hour, over the services of the platform', async () => {
    // What the platform does not start without, from `.env.example`. Each test
    // file runs in a process of its own, so nothing is put back.
    process.env.SECRET_SEALER_KEY = 'ZGVtby1rZXktZm9yLXRoZS1ub3Rlc2FwcC1zdGFjayE=';
    process.env.SAASICAT_INSTALLATION = 'notesapp-test';
    const { Test } = await import('@nestjs/testing');
    const { AppModule } = await import('../dist/app.module.js');
    // The app is compiled to CommonJS, so the services are the classes its
    // `require` loads; the ES modules of the same entries are other classes.
    const require = createRequire(import.meta.url);
    const { TrialConversionService, TrialEndService } = require('@saasicat/nest/billing');
    const { SubscriberPaymentMethodService } = require('@saasicat/nest/payments');

    // Compiling builds every provider, connects to nothing and starts no job.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    try {
        const job = moduleRef.get(NotesTrialEndJob, { strict: false });
        assert.ok(job.conversions instanceof TrialConversionService);
        assert.ok(job.ends instanceof TrialEndService);
        assert.ok(job.paymentMethods instanceof SubscriberPaymentMethodService);
        assert.deepEqual(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', job.run), {
            cronTime: '0 0-23/1 * * *',
        });
    } finally {
        await moduleRef.close();
    }
});
