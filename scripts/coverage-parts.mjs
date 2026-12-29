// A suite measured in parts, each on a machine of its own, and counted as one run.
//
// The numbers of the parts cannot be added up: a line counts as covered when any
// part ran it, and which functions and branches V8 reports at all depends on what
// a process ran. Node merges the raw data of every process of a run itself. So a
// part keeps that data, and the join puts the data of all parts into one run of
// Node, which counts them as if the suite had run whole.
//
// A part keeps the built files it measured as well: the join reads the lines in
// them, and needs neither a build nor an installed package of its own.
//
// `coverage-ratchet.mjs` runs both: `--part=1/2` and `--join=<package>`.

import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** One directory a package, in it one a part. Not committed. */
const PARTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'coverage-parts');

/** What a part holds: what it ran, V8's data of each process, the files measured. */
const LAYOUT = { description: 'part.json', raw: 'raw', sources: 'sources' };

/** `1/2` as `{ number: 1, of: 2 }`, or null where it names no part of several. */
export function parsePart(text) {
    const [number, of, ...rest] = text.split('/').map(Number);
    const isPart = rest.length === 0 && Number.isInteger(of) && of > 1;
    return isPart && Number.isInteger(number) && number >= 1 && number <= of
        ? { number, of }
        : null;
}

/** The files this part runs. Together the parts run each file once. */
export const shareOf = (files, { number, of }) => files.filter((_, at) => at % of === number - 1);

const nameOf = ({ number, of }) => `${number}-of-${of}`;

/** Forgets what an earlier run of this part kept, so a failed one leaves nothing to join. */
export const dropPart = (pkg, part) =>
    rmSync(join(PARTS, pkg, nameOf(part)), { recursive: true, force: true });

function copyTo(target, source) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
}

/**
 * Keeps what the processes of one part wrote to `raw`: of each only the scripts
 * `isMeasured`, named from the package on, since the join lies elsewhere.
 * `about` says which files ran, and how many tests.
 */
export function keepPart({ pkg, cwd, part, raw, isMeasured, about }) {
    const target = join(PARTS, pkg, nameOf(part));
    mkdirSync(join(target, LAYOUT.raw), { recursive: true });

    const sources = new Set();
    for (const file of readdirSync(raw)) {
        const { result } = JSON.parse(readFileSync(join(raw, file), 'utf8'));
        const own = result
            .filter(({ url }) => url.startsWith('file:'))
            .map((script) => ({ ...script, url: relative(cwd, fileURLToPath(script.url)) }))
            .filter(({ url }) => isMeasured(url));
        for (const { url } of own) sources.add(url);
        writeFileSync(join(target, LAYOUT.raw, file), JSON.stringify(own));
    }
    for (const source of sources) {
        copyTo(join(target, LAYOUT.sources, source), join(cwd, source));
    }
    // Last, so a part that broke off before it is none.
    writeFileSync(
        join(target, LAYOUT.description),
        JSON.stringify({ ...about, sources: [...sources] }),
    );
}

/** Every part of `pkg` that was kept; refused where one is missing or of another total. */
function readParts(pkg) {
    const directory = join(PARTS, pkg);
    const names = existsSync(directory) ? readdirSync(directory).sort() : [];
    const total = parsePart(names[0]?.replace('-of-', '/') ?? '')?.of ?? 0;
    const expected = Array.from({ length: total }, (_, at) =>
        nameOf({ number: at + 1, of: total }),
    );
    if (total === 0 || names.join() !== expected.sort().join()) {
        throw new Error(
            `${pkg}: the parts to join are ${names.join(' and ') || 'none'}` +
                `${total === 0 ? '' : `, not ${expected.join(' and ')}`}. ` +
                `A part that failed leaves nothing to join.`,
        );
    }
    return names.map((name) => {
        const at = join(directory, name);
        const description = join(at, LAYOUT.description);
        if (!existsSync(description)) throw new Error(`${pkg}: part ${name} is not complete`);
        return { name, at, ...JSON.parse(readFileSync(description, 'utf8')) };
    });
}

/** Refuses parts that together ran something else than each file of `suite` once. */
function assertTheyAreTheSuite(pkg, parts, suite) {
    const ran = parts.flatMap(({ files }) => files);
    const wrong = [...new Set([...suite, ...ran])]
        .map((file) => ({ file, times: ran.filter((one) => one === file).length }))
        .filter(({ file, times }) => times !== 1 || !suite.includes(file))
        .map(({ file, times }) =>
            suite.includes(file) ? `${file} ran ${times} times` : `${file} is not in it`,
        );
    if (wrong.length > 0)
        throw new Error(`${pkg}: the parts are not the suite: ${wrong.join(', ')}`);
}

/**
 * The parts of `pkg` as one run: a directory with the files they measured under
 * `package/` and the raw data about those under `raw/`. The caller removes it.
 *
 * `suite` are the test files the package has. Refused is whatever would let the
 * join count something else than that suite against one build.
 */
export function gatherParts({ pkg, suite }) {
    const parts = readParts(pkg);
    assertTheyAreTheSuite(pkg, parts, suite);
    const sources = new Set(parts.flatMap((part) => part.sources));
    if (sources.size === 0) throw new Error(`${pkg}: the parts measured no source`);

    const directory = mkdtempSync(join(tmpdir(), 'saasicat-joined-'));
    const cwd = join(directory, 'package');
    const raw = join(directory, 'raw');
    mkdirSync(raw);
    try {
        for (const { name, at, sources: measured } of parts) {
            for (const source of measured) {
                const from = join(at, LAYOUT.sources, source);
                const to = join(cwd, source);
                if (!existsSync(to)) copyTo(to, from);
                else if (!readFileSync(to).equals(readFileSync(from))) {
                    throw new Error(`${pkg}: part ${name} measured another build of ${source}`);
                }
            }
        }
        const files = parts.flatMap(({ at }) =>
            readdirSync(join(at, LAYOUT.raw)).map((file) => join(at, LAYOUT.raw, file)),
        );
        for (const [at, file] of files.entries()) {
            const result = JSON.parse(readFileSync(file, 'utf8')).map((script) => ({
                ...script,
                url: pathToFileURL(join(cwd, script.url)).href,
            }));
            // The name Node's test runner looks for. Numbered anew: two machines
            // may have written the same one, and one would replace the other.
            writeFileSync(
                join(raw, `coverage-${at + 1}-${'0'.repeat(13)}-0.json`),
                JSON.stringify({ result }),
            );
        }
    } catch (err) {
        rmSync(directory, { recursive: true, force: true });
        throw err;
    }
    return {
        directory,
        cwd,
        raw,
        sources: [...sources],
        tests: parts.reduce((sum, { tests }) => sum + tests, 0),
    };
}
