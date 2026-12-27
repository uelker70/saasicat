// Headless discovery scan (#23) — shared runner for the consumer
// scan entrypoints (migrate container/CI, before the seed).
//
// Boots a Nest ApplicationContext WITHOUT an HTTP listener: this runs the
// bootstrap hooks — the DiscoveryScanner writes the snapshot to the path
// configured via `DiscoveryModule.forRoot({ snapshotPath })` and the
// catalog auto-sync (idempotent) mirrors it into the catalog entries.
//
// A start without HTTP counts as part of the application: it writes no
// snapshot and withdraws nothing from the catalogue. The scan is handed the
// whole application and has to do both, so it declares itself as such.
//
// IMPORTANT: consumers pass their **full AppModule** — only it contains
// all @ImplementsCapability/@DefinesQuota annotations. A partial-module scan
// would wrongly sync missing features as obsolete.
//
// Consumer entry (e.g. `src/discovery-scan.main.ts`) stays a shim:
//
//   import { runHeadlessDiscoveryScan } from '@saasicat/nest';
//   import { AppModule } from './app.module';
//   void runHeadlessDiscoveryScan(AppModule);

import type { DynamicModule, INestApplicationContext, LogLevel, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { DiscoveryScanner } from './discovery.scanner.js';
import { DISCOVERY_SNAPSHOT_TOKEN, WHOLE_APPLICATION_START_TOKEN } from './discovery.tokens.js';
import type { DiscoverySnapshot } from './discovery.types.js';

export interface HeadlessScanOptions {
    /** Log level of the boot context. Default `['error', 'warn', 'log']`. */
    logger?: LogLevel[] | false;
    /**
     * Exit function on errors — default `process.exit(4)` (analogous to
     * Seed-Gate/Preflight). Injectable in tests.
     */
    exit?: (code: number) => never;
}

class HeadlessScanRoot {}

/** The application, in a start that says it holds all of it. */
function declaredWhole(appModule: Type): DynamicModule {
    return {
        module: HeadlessScanRoot,
        // Global, because the classes that ask sit in modules the application composes.
        global: true,
        imports: [appModule],
        providers: [{ provide: WHOLE_APPLICATION_START_TOKEN, useValue: true }],
        exports: [WHOLE_APPLICATION_START_TOKEN],
    };
}

/**
 * Runs the headless scan and returns the snapshot. On boot/scan
 * errors the error is logged and the process exits with code 4 —
 * the staged rollout (non-fatal) is controlled by the consumer's
 * migrate path (`… || echo WARN`), not by this runner.
 */
export async function runHeadlessDiscoveryScan(
    appModule: Type,
    options: HeadlessScanOptions = {},
): Promise<DiscoverySnapshot> {
    const exit = options.exit ?? ((code: number): never => process.exit(code));
    try {
        const app = await NestFactory.createApplicationContext(declaredWhole(appModule), {
            logger: options.logger ?? ['error', 'warn', 'log'],
        });
        try {
            return resolveSnapshotFromContext(app);
        } finally {
            await app.close();
        }
    } catch (err) {
        console.error('[discovery-scan] ERROR:', err instanceof Error ? err.message : err);
        return exit(4);
    }
}

/**
 * Two-stage resolution (#25 trap): consumers usually import the
 * DiscoveryModule via the `/discovery` subpath entry — the
 * `DiscoveryScanner` class of this root entry is then a different
 * object and unusable as a DI token. `DISCOVERY_SNAPSHOT_TOKEN` is
 * stable across bundles via `Symbol.for` and takes precedence; the class
 * remains as a same-bundle fallback.
 */
function resolveSnapshotFromContext(app: INestApplicationContext): DiscoverySnapshot {
    try {
        return app.get<DiscoverySnapshot>(DISCOVERY_SNAPSHOT_TOKEN, { strict: false });
    } catch {
        return app.get(DiscoveryScanner, { strict: false }).getSnapshot();
    }
}
