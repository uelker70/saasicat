// A suite measured in shards, each on a machine of its own, and counted as one run.
//
// The numbers of the shards cannot be added up: a line counts as covered when any
// of them ran it, and which functions and branches V8 reports at all depends on
// what a process ran. Node merges the raw data of every process of a run itself.
// So a shard keeps that data, and the join puts the data of all shards into one
// run of Node, which counts them as if the suite had run whole.
//
// A shard keeps the built files it measured as well: the join reads the lines in
// them, and needs neither a build nor an installed package of its own.
//
// `coverage-ratchet.mjs` runs both: `--shard=1/2` and `--join=<package>`.

import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** One directory a package, in it one a shard. Not committed. */
const SHARDS = join(dirname(fileURLToPath(import.meta.url)), '..', 'coverage-shards');

/** What a shard holds: what it ran, V8's data of each process, the files measured. */
const LAYOUT = { description: 'shard.json', raw: 'raw', sources: 'sources' };

/** `1/2` as `{ number: 1, of: 2 }`, or null where it names no shard of several. */
export function parseShard(text) {
    const [number, of, ...rest] = text.split('/').map(Number);
    const isShard = rest.length === 0 && Number.isInteger(of) && of > 1;
    return isShard && Number.isInteger(number) && number >= 1 && number <= of
        ? { number, of }
        : null;
}

/** The files this shard runs. Together the shards run each file once. */
export const shareOf = (files, { number, of }) => files.filter((_, at) => at % of === number - 1);

const nameOf = ({ number, of }) => `${number}-of-${of}`;
/** A package's directory as the URL its scripts begin with. */
const urlOf = (cwd) => pathToFileURL(join(cwd, '/')).href;
/** The file a script comes from: a module loaded a second time carries a query. */
const fileOf = ({ url }) => url.split('?')[0];

function copyTo(target, source) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
}

/** Forgets what an earlier run of this shard kept, so a failed one leaves nothing to join. */
export const dropShard = (pkg, shard) =>
    rmSync(join(SHARDS, pkg, nameOf(shard)), { recursive: true, force: true });

/**
 * Keeps what the processes of one shard wrote to `raw`: of each only the scripts
 * `isMeasured`, named from the package on, since the join lies elsewhere.
 * `about` says which files ran, and how many tests.
 */
export function keepShard({ pkg, cwd, shard, raw, isMeasured, about }) {
    const target = join(SHARDS, pkg, nameOf(shard));
    mkdirSync(join(target, LAYOUT.raw), { recursive: true });

    const sources = new Set();
    const processes = readdirSync(raw);
    for (const file of processes) {
        const { result } = JSON.parse(readFileSync(join(raw, file), 'utf8'));
        const own = result
            .filter(({ url }) => url.startsWith(urlOf(cwd)))
            .map((script) => ({ ...script, url: script.url.slice(urlOf(cwd).length) }))
            .filter((script) => isMeasured(fileOf(script)));
        for (const script of own) sources.add(fileOf(script));
        writeFileSync(join(target, LAYOUT.raw, file), JSON.stringify(own));
    }
    for (const source of sources) {
        copyTo(join(target, LAYOUT.sources, source), join(cwd, source));
    }
    // Last, so a shard that broke off before it is none.
    writeFileSync(
        join(target, LAYOUT.description),
        JSON.stringify({ ...about, sources: [...sources], processes: processes.length }),
    );
}

/** Every shard of `pkg` that was kept; refused where one is missing or of another total. */
function readShards(pkg) {
    const directory = join(SHARDS, pkg);
    const names = existsSync(directory) ? readdirSync(directory).sort() : [];
    const total = parseShard(names[0]?.replace('-of-', '/') ?? '')?.of ?? 0;
    const expected = Array.from({ length: total }, (_, at) =>
        nameOf({ number: at + 1, of: total }),
    );
    if (total === 0 || names.join() !== expected.sort().join()) {
        throw new Error(
            `${pkg}: the shards to join are ${names.join(' and ') || 'none'}` +
                `${total === 0 ? '' : `, not ${expected.join(' and ')}`}. ` +
                `A shard that failed leaves nothing to join.`,
        );
    }
    return names.map((name) => {
        const at = join(directory, name);
        const description = join(at, LAYOUT.description);
        const raw = join(at, LAYOUT.raw);
        const about = existsSync(description) ? JSON.parse(readFileSync(description, 'utf8')) : {};
        // The other shard may have run the same sources, so nothing else would
        // tell that the data of a process is missing here.
        if (!existsSync(raw) || about.processes !== readdirSync(raw).length) {
            throw new Error(`${pkg}: shard ${name} is not complete`);
        }
        return { name, at, ...about };
    });
}

/** Refuses shards that together ran something else than each file of `suite` once. */
function assertTheyAreTheSuite(pkg, shards, suite) {
    const ran = shards.flatMap(({ files }) => files);
    const wrong = [...new Set([...suite, ...ran])]
        .map((file) => ({ file, times: ran.filter((one) => one === file).length }))
        .filter(({ file, times }) => times !== 1 || !suite.includes(file))
        .map(({ file, times }) =>
            suite.includes(file) ? `${file} ran ${times} times` : `${file} is not in it`,
        );
    if (wrong.length > 0) {
        throw new Error(`${pkg}: the shards are not the suite: ${wrong.join(', ')}`);
    }
}

/**
 * The shards of `pkg` as one run: a directory with the files they measured under
 * `package/` and the raw data about those under `raw/`. The caller removes it.
 *
 * `suite` are the test files the package has. Refused is whatever would let the
 * join count something else than that suite against one build.
 */
export function gatherShards({ pkg, suite }) {
    const shards = readShards(pkg);
    assertTheyAreTheSuite(pkg, shards, suite);
    const sources = new Set(shards.flatMap((shard) => shard.sources));
    if (sources.size === 0) throw new Error(`${pkg}: the shards measured no source`);

    // The real path: Node reports the files under it, not under a link to it, and
    // the temporary directory of macOS is one.
    const directory = mkdtempSync(join(realpathSync(tmpdir()), 'saasicat-joined-'));
    const cwd = join(directory, 'package');
    const raw = join(directory, 'raw');
    mkdirSync(raw);
    try {
        for (const { name, at, sources: measured } of shards) {
            for (const source of measured) {
                const from = join(at, LAYOUT.sources, source);
                const to = join(cwd, source);
                if (!existsSync(to)) copyTo(to, from);
                else if (!readFileSync(to).equals(readFileSync(from))) {
                    throw new Error(`${pkg}: shard ${name} measured another build of ${source}`);
                }
            }
        }
        const files = shards.flatMap(({ at }) =>
            readdirSync(join(at, LAYOUT.raw)).map((file) => join(at, LAYOUT.raw, file)),
        );
        for (const [at, file] of files.entries()) {
            const result = JSON.parse(readFileSync(file, 'utf8')).map((script) => ({
                ...script,
                url: urlOf(cwd) + script.url,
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
        tests: shards.reduce((sum, { tests }) => sum + tests, 0),
    };
}
