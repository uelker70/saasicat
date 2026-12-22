// The platform as the notes app composes it, for a test against its database:
// started from the options the seed starts it with (`SeedModule`), without HTTP
// and without the scheduler, so the test decides each moment itself. Run after
// `pnpm --filter notesapp-example build`.

import { createRequire } from 'node:module';

import { ENVIRONMENT, NOTESAPP_ROOT } from './the-notes-apps-database.mjs';

const require = createRequire(import.meta.url);

/** Sets `ENVIRONMENT`; answers how to put back what was set before. */
function inItsEnvironment() {
    const outside = Object.keys(ENVIRONMENT).map((key) => [key, process.env[key]]);
    Object.assign(process.env, ENVIRONMENT);
    return () => {
        for (const [key, value] of outside) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    };
}

/**
 * The platform started, with `get` for a service of it and `close` to stop it.
 * The app is compiled to CommonJS, so its services are the classes `require`
 * loads; the ES module of the same entry is another class.
 */
export async function startThePlatform() {
    const { NestFactory } = require('@nestjs/core');
    const putBack = inItsEnvironment();
    const startedIn = process.cwd();
    // Loading the module reads the options from the environment and
    // `config/saas.yaml` relative to the directory the application starts in.
    process.chdir(NOTESAPP_ROOT);
    let app;
    try {
        const { SeedModule } = require('../../../dist/seed.module.js');
        app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error'] });
    } catch (error) {
        putBack();
        throw error;
    } finally {
        process.chdir(startedIn);
    }
    return {
        get: (type) => app.get(type, { strict: false }),
        close: async () => {
            await app.close();
            putBack();
        },
    };
}
