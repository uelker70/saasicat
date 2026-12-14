// The notes app's database for a test against PostgreSQL, built as its
// entrypoint builds a new one — the schema pushed, then the shipped migrations,
// then the constraints; the pass of the migrations before the push finds no
// table on an empty database — and filled by the notes app's own seed, which
// activates its subscriptions through the platform.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

export const NOTESAPP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SHIPPED_SQL = join(dirname(require.resolve('@saasicat/spec/package.json')), 'sql');
/** The two files of the directory that are no migration, as the entrypoint skips them. */
const NOT_A_MIGRATION = new Set(['reference-schema.postgres.sql', 'constraints.postgres.sql']);

export const databaseUrl = process.env.SAASICAT_TEST_DATABASE_URL;
if (!databaseUrl) {
    throw new Error(
        'SAASICAT_TEST_DATABASE_URL is required for this test — point it at a disposable ' +
            'PostgreSQL database. It drops the `public` schema.',
    );
}

/** What the notes app's start reads from its environment, here pointed at the test database. */
export const ENVIRONMENT = {
    DATABASE_URL: databaseUrl,
    SECRET_SEALER_KEY: 'ZGVtby1rZXktZm9yLXRoZS1ub3Rlc2FwcC1zdGFjayE=',
    SAASICAT_INSTALLATION: 'notesapp-integration-test',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
};

/**
 * Runs `command` with `args` in the notes app's directory, against the test
 * database, with `input` on its stdin; answers what it printed.
 */
function inTheNotesApp(command, args, input = '') {
    return execFileSync(command, args, {
        cwd: NOTESAPP_ROOT,
        env: { ...process.env, ...ENVIRONMENT },
        stdio: 'pipe',
        encoding: 'utf8',
        input,
    });
}

/** Every shipped migration in the order the entrypoint applies them, then the constraints. */
function shippedSql() {
    const migrations = readdirSync(SHIPPED_SQL)
        .filter((file) => file.endsWith('.sql') && !NOT_A_MIGRATION.has(file))
        .sort();
    return [...migrations, 'constraints.postgres.sql']
        .map((file) => readFileSync(join(SHIPPED_SQL, file), 'utf8'))
        .join('\n');
}

/**
 * Builds the database `prisma` is connected to from nothing and seeds it;
 * answers what the seed printed. The shipped files go to the Prisma CLI in one
 * call, where the entrypoint makes one for each: the statements and their order
 * are the same, and a process for each file is what takes the time.
 */
export async function buildAndSeed(prisma) {
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS public CASCADE`;
    await prisma.$executeRaw`CREATE SCHEMA public`;
    const schema = ['--schema', 'prisma/schema.prisma'];
    inTheNotesApp('pnpm', ['exec', 'prisma', 'db', 'push', '--skip-generate', ...schema]);
    inTheNotesApp('pnpm', ['exec', 'prisma', 'db', 'execute', '--stdin', ...schema], shippedSql());
    return inTheNotesApp('node', ['dist/seed.js']);
}
