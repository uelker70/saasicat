// The database an integration suite runs against: a Prisma client generated
// from the composed prisma-fragments, and tables built from the normative
// reference DDL. The suites share one client, under `.integration-tmp`, which
// every tool that leaves generated code alone skips.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const specRoot = dirname(require.resolve('@saasicat/spec/package.json'));

/** `SAASICAT_TEST_DATABASE_URL`, which every integration suite requires. */
export function testDatabaseUrl() {
    const url = process.env.SAASICAT_TEST_DATABASE_URL;
    if (!url) {
        throw new Error(
            'SAASICAT_TEST_DATABASE_URL is required for the integration tests — point it at a ' +
                'disposable PostgreSQL database (see the header of persistence-contract.integration.test.js).',
        );
    }
    return url;
}

function composeSchema() {
    const fragmentsDir = join(specRoot, 'prisma-fragments');
    const fragments = readdirSync(fragmentsDir)
        .filter((file) => file.endsWith('.prisma'))
        .sort()
        .map((file) => readFileSync(join(fragmentsDir, file), 'utf8'));
    const header = [
        '// Composed from @saasicat/spec prisma-fragments — generated for the',
        '// integration tests, do not edit.',
        'datasource db {',
        '    provider = "postgresql"',
        '    url      = env("SAASICAT_TEST_DATABASE_URL")',
        '}',
        'generator client {',
        '    provider = "prisma-client-js"',
        '    output   = "./generated-client"',
        '}',
        '',
    ].join('\n');
    return `${header}\n${fragments.join('\n')}`;
}

/**
 * The directory of the client Prisma generates from the composed fragments,
 * generated where it is not there yet. Generating takes seconds and needs no
 * database, and every suite needs the same client. The directory is named by
 * what the client comes from, so another fragment or Prisma has its own.
 */
export function generatePrismaClient() {
    const schema = composeSchema();
    const { version } = require('prisma/package.json');
    const origin = createHash('sha256').update(`${version}\n${schema}`).digest('hex').slice(0, 16);
    const clients = join(packageRoot, '.integration-tmp');
    const directory = join(clients, origin);
    if (!existsSync(directory)) {
        mkdirSync(clients, { recursive: true });
        // Beside it and then moved in one step: a suite that runs at the same
        // time finds the whole client or none.
        const own = mkdtempSync(join(clients, `${origin}-`));
        const schemaPath = join(own, 'schema.prisma');
        writeFileSync(schemaPath, schema);
        execFileSync('pnpm', ['exec', 'prisma', 'generate', `--schema=${schemaPath}`], {
            cwd: packageRoot,
            env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
            stdio: 'inherit',
        });
        try {
            renameSync(own, directory);
        } catch (error) {
            // The other suite was first, with the same client.
            if (!existsSync(directory)) throw error;
            rmSync(own, { recursive: true, force: true });
        }
    }
    return join(directory, 'generated-client');
}

/** The `PrismaClient` class of that client. */
export function generatedPrismaClient() {
    return require(generatePrismaClient()).PrismaClient;
}

function sqlStatements(file) {
    return readFileSync(file, 'utf8')
        .split(';')
        .map((statement) =>
            statement
                .split('\n')
                .filter((line) => !line.trim().startsWith('--'))
                .join('\n')
                .trim(),
        )
        .filter(Boolean);
}

/**
 * Drops the `public` schema `prisma` reaches and builds it again from the
 * reference DDL.
 *
 * Its connections are closed with it: each keeps the statements it prepared,
 * and one that binds an enum by its type fails on the type dropped, wherever
 * the pool hands a test a connection that did not do the rebuilding.
 */
export async function rebuildFromReferenceSchema(prisma) {
    await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
    await prisma.$executeRawUnsafe('CREATE SCHEMA public');
    for (const statement of sqlStatements(join(specRoot, 'sql', 'reference-schema.postgres.sql'))) {
        await prisma.$executeRawUnsafe(statement);
    }
    await prisma.$disconnect();
}
