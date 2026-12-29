// The page that says what is not tested names every adapter that no suite with a
// database reaches, and no other. A reader decides by that table whether to
// depend on an adapter.

// @requirement SC-READ-002 — A gap is named rather than papered over

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 'docs/explanation/test-coverage.md';
const HEADING = '### The adapters no contract reaches\n';

/** Every source below `directory`, as one text. */
function sourcesOf(directory, extension) {
    return readdirSync(join(ROOT, directory), { recursive: true })
        .filter((file) => file.endsWith(extension))
        .map((file) => readFileSync(join(ROOT, directory, file), 'utf8'))
        .join('\n');
}

/** The adapters that talk to a database: the class names carry the ORM. */
function adaptersOf(directory) {
    const classes = sourcesOf(`${directory}/src`, '.ts').matchAll(
        /^export class ((?:Prisma|Drizzle)\w+)/gm,
    );
    return [...classes].map(([, name]) => name);
}

/** The adapters the table names, which are the only code spans of its rows. */
function namedOnThePage() {
    const page = readFileSync(join(ROOT, PAGE), 'utf8');
    assert.ok(page.includes(HEADING), `${PAGE} has the section`);
    const section = page.split(HEADING)[1].split('\n#')[0];
    const rows = section.split('\n').filter((line) => line.startsWith('| `'));
    return rows.flatMap((row) => [...row.matchAll(/`(\w+)`/g)].map(([, name]) => name));
}

describe('the coverage page and the suites with a database', () => {
    test('the page names exactly the adapters none of them reaches', () => {
        const outside = ['packages/adapter-prisma', 'packages/adapter-drizzle'].flatMap((at) => {
            const adapters = adaptersOf(at);
            assert.ok(adapters.length > 0, `${at} exports adapters`);
            const words = new Set(sourcesOf(`${at}/tests/integration`, '.js').split(/\W+/));
            const reached = adapters.filter((name) => words.has(name));
            assert.ok(reached.length > 0, `the suites of ${at} name adapters`);
            return adapters.filter((name) => !words.has(name));
        });
        assert.deepEqual(namedOnThePage().sort(), outside.sort());
    });
});
