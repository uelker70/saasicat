// @requirement SC-CAT-019 — A command line or a job withdraws nothing from the catalogue

import 'reflect-metadata';

import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';

import { CatalogEntriesService, CatalogModule } from '../dist/catalog/index.js';
import {
    DefinesQuota,
    DiscoveryModule,
    DiscoveryScanner,
    ImplementsCapability,
    runHeadlessDiscoveryScan,
} from '../dist/discovery/index.js';

import { catalogEntryRepository } from './helpers/catalog-entry-repository.js';

/** A module whose one provider implements the capabilities and counts the quotas named. */
function moduleDeclaring({ capabilities = {}, quota } = {}) {
    class Declaring {}
    for (const [key, options] of Object.entries(capabilities)) {
        const method = { configurable: true, value() {} };
        ImplementsCapability(key, options)(Declaring.prototype, key, method);
        Object.defineProperty(Declaring.prototype, key, method);
    }
    if (quota) DefinesQuota(quota)(Declaring);
    Injectable()(Declaring);

    class DeclaringModule {}
    Module({ providers: [Declaring] })(DeclaringModule);
    return DeclaringModule;
}

const NOTES = moduleDeclaring({
    capabilities: { 'notes.create': { feature: 'NOTES', requires: ['BASE'] } },
});
const NOTES_EXPORT = moduleDeclaring({
    capabilities: {
        'notes.export': { feature: 'NOTES', requires: ['FILES'], replaces: ['MEMOS'] },
    },
});
const FILES = moduleDeclaring({
    capabilities: { 'files.upload': { feature: 'FILES' } },
    quota: { key: 'storageGb', label: 'Storage', unit: 'GB', policy: 'hardCap' },
});
/** What takes the place of `FILES` once the code no longer declares it. */
const DOCUMENTS = moduleDeclaring({
    capabilities: { 'documents.upload': { feature: 'DOCUMENTS', replaces: ['FILES'] } },
    quota: {
        key: 'documentGb',
        label: 'Documents',
        unit: 'GB',
        policy: 'hardCap',
        replaces: ['storageGb'],
    },
});

const WHOLE = [NOTES, NOTES_EXPORT, FILES, DOCUMENTS];

describe('a start of the application without HTTP', () => {
    let repository;
    let directory;
    let snapshotPath;

    beforeEach(() => {
        repository = catalogEntryRepository();
        directory = mkdtempSync(join(tmpdir(), 'saasicat-start-'));
        snapshotPath = join(directory, 'discovery-snapshot.json');
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    /** The application, or the part of it these modules make up. */
    function applicationOf(
        modules,
        { autoSyncDiscoveryAtBoot, featureUiRegistry, writesTo = null } = {},
    ) {
        class Application {}
        Module({
            imports: [
                DiscoveryModule.forRoot({
                    app: { key: 'notes', version: '1.0.0' },
                    snapshotPath: writesTo,
                }),
                CatalogModule.forRoot({
                    bundleRepository: {},
                    catalogEntryRepository: repository,
                    autoSyncDiscoveryAtBoot,
                    featureUiRegistry,
                }),
                ...modules,
            ],
        })(Application);
        return Application;
    }

    async function startWithHttp(modules, options) {
        const app = await NestFactory.create(applicationOf(modules, options), { logger: false });
        await app.init();
        return app;
    }

    async function startWithoutHttp(modules, { logger = false, ...options } = {}) {
        return NestFactory.createApplicationContext(applicationOf(modules, options), { logger });
    }

    async function startAndStop(start, modules, options) {
        const app = await start(modules, options);
        await app.close();
    }

    /** The whole application started, and an operator approved everything it found. */
    async function anApprovedCatalogue(modules = WHOLE) {
        const app = await startWithHttp(modules);
        const service = app.get(CatalogEntriesService, { strict: false });
        for (const { featureKey } of await service.listFeatures()) {
            await service.reviewFeature(featureKey, { discoveryStatus: 'approved' }, 'operator');
        }
        for (const { quotaKey } of await service.listQuotas()) {
            await service.reviewQuota(quotaKey, { discoveryStatus: 'approved' }, 'operator');
        }
        await app.close();
        return catalogue();
    }

    function catalogue() {
        return structuredClone({
            capabilities: Object.fromEntries(repository._caps),
            features: Object.fromEntries(repository._feats),
            quotas: Object.fromEntries(repository._quotas),
        });
    }

    function statuses() {
        const { features, quotas } = catalogue();
        return Object.fromEntries(
            Object.entries({ ...features, ...quotas }).map(([key, row]) => [
                key,
                row.discoveryStatus,
            ]),
        );
    }

    /** A headless scan that reports a failure here instead of ending the test process. */
    function scan(modules, options) {
        return runHeadlessDiscoveryScan(applicationOf(modules, options), {
            logger: false,
            exit: (code) => assert.fail(`the scan ended with exit code ${code}`),
        });
    }

    describe('leaves what the catalogue holds as it is', () => {
        /** An approved catalogue, a start without HTTP that loads these modules, and no difference. */
        async function isUntouchedByLoading(modules) {
            const before = await anApprovedCatalogue();

            await startAndStop(startWithoutHttp, modules);

            assert.deepEqual(catalogue(), before);
        }

        test('a feature, a capability and a quota it did not load', async () => {
            await isUntouchedByLoading([NOTES, NOTES_EXPORT]);
        });

        test('an approved feature it loaded one of two capabilities of', async () => {
            await isUntouchedByLoading([NOTES]);
        });

        test('a feature and a quota whose replacement alone it loaded', async () => {
            await isUntouchedByLoading([DOCUMENTS]);
        });

        test('everything, where it loaded nothing', async () => {
            await isUntouchedByLoading([]);
        });

        test('entries another start wrote after it had read the catalogue', async () => {
            await anApprovedCatalogue();
            await repository.setFeatureBase('NOTES', { icon: 'chosen by the operator' });
            const before = catalogue();
            // What it read before the application wrote its entries.
            const readEmpty = async () => [];
            Object.assign(repository, {
                listCapabilities: readEmpty,
                listFeatures: readEmpty,
                listQuotas: readEmpty,
            });

            await startAndStop(startWithoutHttp, [NOTES, FILES], {
                featureUiRegistry: { NOTES: { label: 'Notes', icon: 'note' } },
            });

            assert.deepEqual(catalogue(), before);
        });

        test('in a testing module that is initialised without HTTP as well', async () => {
            const before = await anApprovedCatalogue();

            const app = await Test.createTestingModule({ imports: [applicationOf([NOTES])] })
                .setLogger(false)
                .compile();
            await app.init();
            await app.close();

            assert.deepEqual(catalogue(), before);
        });

        test('and the next start of the whole application finds everything approved', async () => {
            await anApprovedCatalogue();

            await startAndStop(startWithoutHttp, [NOTES]);
            await startAndStop(startWithHttp, WHOLE);

            assert.deepEqual(statuses(), {
                DOCUMENTS: 'approved',
                FILES: 'approved',
                NOTES: 'approved',
                documentGb: 'approved',
                storageGb: 'approved',
            });
        });
    });

    describe('adds what the catalogue does not know yet', () => {
        test('to an empty one, for review and with what each feature requires', async () => {
            await startAndStop(startWithoutHttp, [NOTES, NOTES_EXPORT, FILES]);

            const { capabilities, features, quotas } = catalogue();
            assert.deepEqual(Object.keys(capabilities).sort(), [
                'files.upload',
                'notes.create',
                'notes.export',
            ]);
            assert.equal(features.NOTES.discoveryStatus, 'pending');
            assert.deepEqual(features.NOTES.requires, ['BASE', 'FILES']);
            assert.deepEqual(features.NOTES.replaces, ['MEMOS']);
            assert.equal(quotas.storageGb.discoveryStatus, 'pending');
        });

        test('beside entries that are there, which it leaves alone', async () => {
            const before = await anApprovedCatalogue([NOTES, NOTES_EXPORT]);

            await startAndStop(startWithoutHttp, [NOTES, FILES]);

            const { capabilities, features, quotas } = catalogue();
            assert.equal(features.FILES.discoveryStatus, 'pending');
            assert.equal(capabilities['files.upload'].codeStatus, 'active');
            assert.equal(quotas.storageGb.discoveryStatus, 'pending');
            assert.deepEqual(features.NOTES, before.features.NOTES);
            assert.deepEqual(capabilities['notes.create'], before.capabilities['notes.create']);
        });

        test('and says in the log that it did only that', async () => {
            const lines = [];
            const write = (message) => lines.push(String(message));

            await startAndStop(startWithoutHttp, [FILES], {
                logger: { log: write, warn: write, error: write },
            });

            assert.deepEqual(
                lines.filter((line) => line.startsWith('Discovery-Auto-Sync')),
                [
                    'Discovery-Auto-Sync (notes): started without HTTP, so only new entries were ' +
                        'added — 1 features, 1 quotas, 1 capabilities',
                ],
            );
        });
    });

    describe('while the application, started with HTTP, takes over all of it', () => {
        test('withdraws what the code no longer declares and names its successor', async () => {
            await anApprovedCatalogue([NOTES, FILES]);

            await startAndStop(startWithHttp, [NOTES, DOCUMENTS]);

            const { capabilities, features, quotas } = catalogue();
            assert.equal(features.FILES.discoveryStatus, 'obsolete');
            assert.equal(features.FILES.successorKey, 'DOCUMENTS');
            assert.equal(quotas.storageGb.discoveryStatus, 'obsolete');
            assert.equal(quotas.storageGb.successorKey, 'documentGb');
            assert.equal(capabilities['files.upload'].codeStatus, 'retired');
        });

        test('sends an approved feature back for review once its code changed', async () => {
            await anApprovedCatalogue([NOTES]);

            await startAndStop(startWithHttp, [NOTES, NOTES_EXPORT]);

            assert.equal(statuses().NOTES, 'outdated');
        });
    });

    describe('and so does the headless scan, which is handed the whole application', () => {
        test('withdraws, sends back for review and writes the snapshot', async () => {
            await anApprovedCatalogue([NOTES, FILES]);

            const snapshot = await scan([NOTES, NOTES_EXPORT], { writesTo: snapshotPath });

            const now = statuses();
            assert.equal(now.FILES, 'obsolete');
            assert.equal(now.NOTES, 'outdated');
            assert.equal(JSON.parse(readFileSync(snapshotPath, 'utf-8')).hash, snapshot.hash);
        });

        test('writes the snapshot alone where the application keeps the catalogue by hand', async () => {
            const before = await anApprovedCatalogue([NOTES, FILES]);

            await scan([NOTES], { autoSyncDiscoveryAtBoot: false, writesTo: snapshotPath });

            assert.deepEqual(catalogue(), before);
            assert.ok(existsSync(snapshotPath));
        });
    });

    describe('and the discovery snapshot on disk', () => {
        test('stays as the application wrote it', async () => {
            writeFileSync(snapshotPath, 'what the application wrote');

            await startAndStop(startWithoutHttp, [NOTES], { writesTo: snapshotPath });

            assert.equal(readFileSync(snapshotPath, 'utf-8'), 'what the application wrote');
        });

        test('is written by the application, started with HTTP', async () => {
            await startAndStop(startWithHttp, [NOTES], { writesTo: snapshotPath });

            const { features } = JSON.parse(readFileSync(snapshotPath, 'utf-8'));
            assert.deepEqual(
                features.map((feature) => feature.featureKey),
                ['NOTES'],
            );
        });

        test('is replaced where the operator asks for a scan', async () => {
            writeFileSync(snapshotPath, 'what the application wrote');
            const app = await startWithoutHttp([NOTES], { writesTo: snapshotPath });

            const snapshot = app.get(DiscoveryScanner, { strict: false }).rebuildSnapshot();
            await app.close();

            assert.deepEqual(JSON.parse(readFileSync(snapshotPath, 'utf-8')), snapshot);
        });
    });
});
