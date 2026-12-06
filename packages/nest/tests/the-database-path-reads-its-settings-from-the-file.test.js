// On the database path the settings come from `config/saas.yaml` — by
// construction now, rather than by everybody agreeing to forward them.
//
// `dbCatalog` used to take `app`, `currency`, `vatRate` and `tenantBilling` as
// values, and both real consumers copied them out of the file they had loaded
// for their own purposes. Nothing stopped an application typing a notice
// period straight into that block, and the record of the applied settings had
// no file to name. `dbCatalog` names the file now, the platform reads it, and
// an application still passing the values is told rather than obeyed. These
// boot real applications against a fake sink for the plans.

// @requirement SC-CFG-037 — An installation whose plans live in the database reads its settings from the file

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { CATALOGUE_KEYS, settingsSubtreeOf } from '@saasicat/core';
import { planCatalogSchema } from '@saasicat/spec';

import { SaaSiCatModule } from '../dist/platform/index.js';
import {
    PLAN_CATALOG_SETTINGS_TOKEN,
    PLAN_CATALOG_SOURCE_TOKEN,
    loadPlanCatalogFromFile,
} from '../dist/billing/index.js';
import { SETTINGS_SOURCE_TOKEN, storeSecretsInPlainText } from '../dist/index.js';
import { FakeAppliedSettingsPort } from './helpers/applied-settings-port.js';
import { TERMS_PDF, aTermsArchive } from './helpers/terms.js';

// Every settings block the schema declares but `tax`, which excludes `vatRate`
// and has a file of its own below together with `invoicing`, which needs it, so
// that a block the chain dropped shows up as missing rather than never being
// compared. `plans` is here on purpose: it
// is what a database-path file keeps as the seed for `saasicat catalog
// import`, and it must not become the catalogue.
const LINES = [
    'schemaVersion: 1',
    'app: { name: FromFile, version: 1.2.3 }',
    'currency: EUR',
    'vatRate: ${VAT}',
    'timeZone: Europe/Berlin',
    'tenantBilling:',
    '  cancellationNoticeDays: { monthly: 14, yearly: 90 }',
    '  selfServiceBlockedPlans: { asTarget: [ENTERPRISE], asSource: [] }',
    '  orderlyRetirement: { termsConfirmed: false }',
    '  endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] }',
    'marketing: { availableLocales: [en, de] }',
    'notifications: { settingsChanged: [ops@example.com] }',
    'issuer: { legalName: Example Software GmbH, country: DE, vatId: DE123456789 }',
    'subscribers: { customerNumberPrefix: K- }',
    // Beside the file, as an operator puts it: the start reads it from there.
    'terms: { version: 2026-10, file: agb-2026-10.pdf }',
    'payments:',
    '  newPaymentMethods: main',
    "  returnUrlOrigins: ['https://app.example.com']",
    '  reversalDays: { card: 120 }',
    '  accounts: { main: { provider: stripe, methods: [card] } }',
    'plans:',
    '  - { id: SEED, name: Seed, monthlyNet: 1, yearlyNet: 10, features: [], quotas: { users: 1 } }',
];
const ENV = { VAT: '19' };

class FakeJwtGuard {
    canActivate() {
        return true;
    }
}

/** What the database holds: one plan, which the file does not know. */
const fakeSink = () => ({
    loadSnapshot: async () => ({
        plans: [{ planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1, deletedAt: null }],
        versionsOnSale: [
            {
                planId: 'PRO',
                marketed: true,
                monthlyNet: '9',
                yearlyNet: '90',
                features: [],
                quotas: {},
            },
        ],
        featureEntries: [],
    }),
});

const spec = {};
const persistenceWith = (appliedSettings) => ({
    capabilities: {
        transactions: true,
        pessimisticLocking: true,
        rowLevelSecurity: false,
        advisoryLocks: false,
    },
    core: {
        mfa: spec,
        audit: spec,
        rlsBypass: spec,
        transactionRunner: spec,
        appliedSettings,
        termsArchive: aTermsArchive(),
    },
});

const scratch = [];
const apps = [];
afterEach(async () => {
    for (const app of apps.splice(0)) await app.close();
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratchDir() {
    const dir = mkdtempSync(join(tmpdir(), 'saasicat-db-path-'));
    scratch.push(dir);
    return dir;
}

function fileWith(lines = LINES) {
    const dir = scratchDir();
    const path = join(dir, 'saas.yaml');
    writeFileSync(path, lines.join('\n'));
    copyFileSync(TERMS_PDF, join(dir, 'agb-2026-10.pdf'));
    return path;
}

/** The same file naming a tax adapter where the other names `vatRate`, and invoicing beside it. */
const TAX_LINES = LINES.flatMap((line) =>
    line === 'vatRate: ${VAT}'
        ? [
              'tax: { adapter: test-tax, options: { flat: true } }',
              'invoicing: { numberPrefix: EX, paymentTermDays: 14 }',
          ]
        : [line],
);

/** A tax adapter that charges 19 % to everybody, bound under the name the file gives. */
const testTaxFactory = {
    adapterName: 'test-tax',
    create: () => ({
        name: 'test-tax',
        version: '1.0.0',
        decide: () => ({
            supported: true,
            treatment: {
                kind: 'standard',
                rate: 19,
                note: null,
                adapter: { name: 'test-tax', version: '1.0.0' },
            },
        }),
        checkVatId: async () => ({ completed: false, reason: 'not asked' }),
    }),
};

/** Composed the way a consumer on the database path composes it. */
function forRootWith(dbCatalog, port = new FakeAppliedSettingsPort(), extra = {}) {
    return SaaSiCatModule.forRoot({
        dbCatalog,
        controller: { guards: [FakeJwtGuard] },
        discoverySnapshotPath: null,
        persistence: persistenceWith(port),
        adapters: { secretSealer: storeSecretsInPlainText(), planCatalogReadSink: fakeSink() },
        defaultPlanId: 'PRO',
        ...extra,
    });
}

async function boot(dbCatalog, port, extra) {
    const app = await Test.createTestingModule({
        imports: [forRootWith(dbCatalog, port, extra)],
    }).compile();
    await app.init();
    apps.push(app);
    return app;
}

describe('the settings an installation with a database catalogue runs on', () => {
    // `vatRate` and `tax` exclude each other, and `invoicing` needs `tax`, so
    // the two files between them carry every settings block the schema
    // declares.
    const declaredBut = (...left) =>
        Object.keys(planCatalogSchema.properties)
            .filter((key) => !CATALOGUE_KEYS.has(key) && !left.includes(key))
            .sort();
    const NOT_ASKED =
        'a settings block the schema declares is not in the fixture, or did not reach the ' +
        'running catalogue — either way this test no longer asks its question';

    test('are the ones in the file dbCatalog names, every block the schema declares', async () => {
        const path = fileWith();
        const app = await boot({ path, env: ENV });
        const running = settingsSubtreeOf(app.get(PLAN_CATALOG_SETTINGS_TOKEN));

        assert.deepEqual(running, settingsSubtreeOf(loadPlanCatalogFromFile({ path, env: ENV })));
        assert.deepEqual(Object.keys(running).sort(), declaredBut('tax', 'invoicing'), NOT_ASKED);
    });

    test('are the ones in the file dbCatalog names where it names a tax adapter instead of a rate', async () => {
        const path = fileWith(TAX_LINES);
        const app = await boot({ path, env: ENV }, undefined, { tax: { adapter: testTaxFactory } });
        const running = settingsSubtreeOf(app.get(PLAN_CATALOG_SETTINGS_TOKEN));

        assert.deepEqual(running, settingsSubtreeOf(loadPlanCatalogFromFile({ path, env: ENV })));
        assert.deepEqual(Object.keys(running).sort(), declaredBut('vatRate'), NOT_ASKED);
        assert.deepEqual(running.tax, { adapter: 'test-tax', options: { flat: true } });
    });

    test('a variable the file names resolves through the environment dbCatalog is given', async () => {
        const app = await boot({ path: fileWith(), env: { VAT: '7' } });
        assert.equal(app.get(PLAN_CATALOG_SETTINGS_TOKEN).vatRate, 7);
    });

    test('the plans come from the database; a plans block in the file is the seed, not the catalogue', async () => {
        const app = await boot({ path: fileWith(), env: ENV });
        const catalog = await app.get(PLAN_CATALOG_SOURCE_TOKEN).current();
        assert.deepEqual(
            catalog.plans.map((plan) => plan.id),
            ['PRO'],
        );
    });
});

// @requirement SC-CFG-027 — The record says where the values came from
describe('where the record says the values came from, on the database path', () => {
    test('the absolute path of the file dbCatalog names', async () => {
        const port = new FakeAppliedSettingsPort();
        const path = fileWith();
        const app = await boot({ path, env: ENV }, port);
        assert.equal(port.applied.source, path);
        assert.equal(app.get(SETTINGS_SOURCE_TOKEN), path);
    });
});

// @requirement SC-CFG-016 — A setting that moved out of code is removed, not deprecated
describe('a dbCatalog that still carries the values', () => {
    const VALUES = {
        app: { name: 'Typed' },
        currency: 'EUR',
        vatRate: 19,
        tenantBilling: {
            cancellationNoticeDays: { monthly: 0, yearly: 0 },
            selfServiceBlockedPlans: { asTarget: [], asSource: [] },
            orderlyRetirement: { termsConfirmed: false },
            endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] },
        },
    };

    test('refuses the boot, naming what the option takes now', () => {
        assert.throws(
            () => forRootWith(VALUES),
            (error) => {
                assert.match(error.message, /catalog\.db-catalog-names-the-file/);
                assert.match(error.message, /dbCatalog: \{ path: 'config\/saas\.yaml' \}/);
                assert.match(error.message, /upgrade-to-1\.0/);
                return true;
            },
        );
    });

    test('is one finding, not two: the name it also carries is not reported on top', () => {
        assert.throws(() => forRootWith(VALUES), /1 configuration problem/);
    });

    test('and a blank path is the same omission', () => {
        assert.throws(() => forRootWith({ path: '   ' }), /catalog\.db-catalog-names-the-file/);
    });

    // An upgrade that stopped halfway: the path is there and a value beside
    // it. Accepting the path and ignoring the value would leave an operator
    // believing the value runs — the outcome the refusal exists to prevent.
    test('a value left beside the path is refused too, and named', () => {
        assert.throws(
            () =>
                forRootWith({ path: fileWith(), vatRate: 7, tenantBilling: VALUES.tenantBilling }),
            (error) => {
                assert.match(error.message, /catalog\.db-catalog-names-the-file/);
                assert.match(error.message, /still carries vatRate, tenantBilling/);
                assert.match(error.message, /1 configuration problem/);
                return true;
            },
        );
    });

    test('a key left beside the path with nothing in it has passed nothing', async () => {
        const app = await boot({ path: fileWith(), env: ENV, vatRate: undefined });
        assert.equal(app.get(PLAN_CATALOG_SETTINGS_TOKEN).vatRate, 19);
    });
});

// @requirement SC-CFG-006 — A misconfigured installation is told everything that is wrong at once
describe('a file that does not load', () => {
    test("stops the boot with the loader's error, naming the path", () => {
        const missing = join(scratchDir(), 'missing.yaml');
        assert.throws(
            () => forRootWith({ path: missing }),
            (error) => {
                assert.match(error.message, /missing\.yaml/);
                return true;
            },
        );
    });

    test('and names the option that named it, which the loader cannot', () => {
        // The platform is the caller here, so the stack points into the
        // platform: the raw ENOENT names an absolute path and nothing about
        // which option produced it, or that a relative one was resolved
        // against the directory the process was started in.
        assert.throws(
            () => forRootWith({ path: join(scratchDir(), 'missing.yaml') }),
            (error) => {
                assert.match(error.message, /catalog\.db-catalog-file-loads/);
                assert.match(error.message, /`dbCatalog` names/);
                assert.match(error.message, /started in/);
                return true;
            },
        );
    });

    test('is one finding beside the others, not a throw ahead of them', () => {
        // Without this the load ends the boot before the rule table runs, and
        // an integrator who both started in the wrong directory and has not
        // bound the sink yet learns one of the two per restart.
        assert.throws(
            () =>
                SaaSiCatModule.forRoot({
                    adapters: { secretSealer: storeSecretsInPlainText() },
                    dbCatalog: { path: join(scratchDir(), 'missing.yaml') },
                    controller: { guards: [FakeJwtGuard] },
                    discoverySnapshotPath: null,
                    persistence: persistenceWith(new FakeAppliedSettingsPort()),
                }),
            (error) => {
                assert.match(error.message, /2 configuration problems/);
                assert.match(error.message, /catalog\.identity-or-sink/);
                assert.match(error.message, /catalog\.db-catalog-file-loads/);
                return true;
            },
        );
    });

    test('or the field it is missing, rather than a TypeError further down', () => {
        const withoutTheSection = LINES.filter(
            (line) =>
                !/tenantBilling|cancellationNoticeDays|selfServiceBlockedPlans|orderlyRetirement|endOfSubscription/.test(
                    line,
                ),
        );
        assert.throws(
            () => forRootWith({ path: fileWith(withoutTheSection), env: ENV }),
            (error) => {
                assert.match(error.message, /tenantBilling/);
                assert.doesNotMatch(error.message, /Cannot read properties/);
                return true;
            },
        );
    });
});
