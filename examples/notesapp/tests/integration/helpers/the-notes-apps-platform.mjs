// The notes app started for a test against its database: the platform as it
// composes it, or the whole application over HTTP. Run after
// `pnpm --filter notesapp-example build`.

import { createRequire } from 'node:module';
import { inspect } from 'node:util';

import { ENVIRONMENT, NOTESAPP_ROOT } from './the-notes-apps-database.mjs';

const require = createRequire(import.meta.url);

/** Sets `environment`; answers how to put back what was set before. */
function inEnvironment(environment) {
    const outside = Object.keys(environment).map((key) => [key, process.env[key]]);
    Object.assign(process.env, environment);
    return () => {
        for (const [key, value] of outside) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    };
}

/**
 * What `start` started in the notes app's directory and `environment`, with
 * `get` for a service of it and `close` to stop it. The app is compiled to
 * CommonJS, so its services are the classes `require` loads; the ES module of
 * the same entry is another class.
 */
async function startedWith(environment, start) {
    const putBack = inEnvironment(environment);
    const startedIn = process.cwd();
    // Loading the module reads the options from the environment and
    // `config/saas.yaml` relative to the directory the application starts in.
    process.chdir(NOTESAPP_ROOT);
    let app;
    try {
        app = await start();
    } catch (error) {
        putBack();
        throw error;
    } finally {
        process.chdir(startedIn);
    }
    return {
        app,
        get: (type) => app.get(type, { strict: false }),
        close: async () => {
            await app.close();
            putBack();
        },
    };
}

/** What a console offers to write a line with. */
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir'];

/** `part` as text with everything it holds, however deep: a log keeps an object's fields too. */
const inFull = (part) =>
    typeof part === 'string'
        ? part
        : inspect(part, { depth: null, maxArrayLength: null, maxStringLength: null });

/** Hands what is written to `console` to `line` as well; answers how to put the console back. */
function overhearingTheConsole(line) {
    const outside = CONSOLE_METHODS.map((method) => [method, console[method]]);
    for (const [method, write] of outside) {
        console[method] = (...parts) => {
            line(...parts);
            write.apply(console, parts);
        };
    }
    return () => Object.assign(console, Object.fromEntries(outside));
}

/**
 * The platform started from the options the seed starts it with
 * (`SeedModule`), without HTTP and without the scheduler, so the test decides
 * each moment itself.
 */
export function startThePlatform() {
    const { NestFactory } = require('@nestjs/core');
    return startedWith(ENVIRONMENT, () => {
        const { SeedModule } = require('../../../dist/seed.module.js');
        return NestFactory.createApplicationContext(SeedModule, { logger: ['error'] });
    });
}

/**
 * The application as `main.ts` serves it, on a free port of `origin`, its
 * scheduled runs stopped so the test decides each moment itself. `environment`
 * is what it reads beside the test database's; `logged` holds every line it
 * writes to its log or to the console, each object in it written out in full.
 */
export async function serveTheNotesApp(environment = {}) {
    const { Logger } = require('@nestjs/common');
    const { SchedulerRegistry } = require('@nestjs/schedule');
    const logged = [];
    const line = (...parts) => logged.push(parts.map(inFull).join(' '));
    Logger.overrideLogger({
        log: line,
        warn: line,
        error: line,
        debug: line,
        verbose: line,
        fatal: line,
    });
    const putTheConsoleBack = overhearingTheConsole(line);
    let started;
    try {
        started = await startedWith({ ...ENVIRONMENT, ...environment }, async () => {
            const { createApp } = require('../../../dist/create-app.js');
            const app = await createApp();
            await app.listen(0);
            return app;
        });
    } catch (error) {
        putTheConsoleBack();
        throw error;
    }
    for (const job of started.get(SchedulerRegistry).getCronJobs().values()) job.stop();
    const { port } = started.app.getHttpServer().address();
    return {
        ...started,
        origin: `http://127.0.0.1:${port}`,
        logged,
        close: async () => {
            await started.close();
            putTheConsoleBack();
        },
    };
}
