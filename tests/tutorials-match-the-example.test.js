// A tutorial that is not tested is wrong in three months, and a wrong tutorial
// is worse than none — it is the first thing somebody reads.
//
// The four tutorials build `examples/notesapp`, so the code they print is not
// written twice: a block that claims to come from the example says so in an
// annotation right above it, and this file holds the two against each other. A
// change to the example that leaves the tutorial behind fails here, which is
// the direction the drift actually runs.
//
// The commands of the `saasicat` binary are held the same way, wherever this
// repository names one: in the documentation, the READMEs, the requirements,
// the changesets and the sources of the packages. Which commands there are is
// read from the binary's own dispatcher. Only the command and its sub-command
// are compared, never a flag, and outside the tutorials only a name in
// backticks or at the start of a line of a code block — prose about SaaSiCat
// names no command, and a file that puts one in quotes is not seen. Backticks
// may name a family (`saasicat schema`); a line of a code block is typed as it
// stands, so there the sub-command has to follow.
//
// What this does NOT do is run the tutorials in a throwaway directory against
// published packages. That layer — `files`, export maps, CJS stubs, the
// scaffolder's templates — is the pre-release smoke, and it is where the five
// defects before `1.0.0-rc.2` came from. Saying so here rather than implying
// coverage this file does not have.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-READ-001 — Someone deciding whether to depend on SaaSiCat can judge what is tested

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TUTORIALS = join(ROOT, 'docs/tutorial');
const DISPATCHER = 'packages/cli/bin/saasicat.js';

const ANNOTATION = '<!-- from: ';

/**
 * Blocks that claim a source file, as `{ file, source, code }`.
 *
 * The annotation sits immediately above the fence, where an author editing the
 * block can see it — not in a table inside this test, which is the same defect
 * one level up.
 */
export function claimedBlocks(text, file) {
    const lines = text.split('\n');
    const blocks = [];

    for (const [index, line] of lines.entries()) {
        if (!line.startsWith(ANNOTATION)) continue;
        const source = line.slice(ANNOTATION.length, line.indexOf(' -->')).trim();
        // Prettier puts a blank line between a comment and the fence below it.
        let fence = index + 1;
        while (lines[fence]?.trim() === '') fence += 1;
        assert.ok(
            lines[fence]?.startsWith('```'),
            `${file}:${index + 1}: annotation with no block under it`,
        );

        const close = lines.indexOf('```', fence + 1);
        assert.ok(close !== -1, `${file}:${fence + 1}: block never closes`);
        blocks.push({ file, source, code: lines.slice(fence + 1, close) });
    }
    return blocks;
}

const BINARY = 'saasicat';
const PACKAGE_RUNNER = 'pnpm exec ';

/** Every index at which `needle` starts in `text`. */
function occurrences(text, needle) {
    const found = [];
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
        found.push(at);
    }
    return found;
}

/**
 * The commands the binary answers to, each with its sub-commands, read from the
 * comparisons its dispatcher makes.
 *
 * A comparison written in a shape this cannot read fails here: skipped, it
 * would leave a command out and report every sentence that names it.
 */
function commandsOf(dispatcher) {
    const COMMAND = "cmd === '";
    const SUBCOMMAND = "' && sub === '";
    const literalAt = (start) => dispatcher.slice(start, dispatcher.indexOf("'", start));

    const commands = new Map();
    let subcommandsRead = 0;
    const compared = occurrences(dispatcher, COMMAND);
    for (const at of compared) {
        const command = literalAt(at + COMMAND.length);
        if (command.startsWith('-')) continue;
        if (!commands.has(command)) commands.set(command, new Set());
        const end = at + COMMAND.length + command.length;
        if (!dispatcher.startsWith(SUBCOMMAND, end)) continue;
        commands.get(command).add(literalAt(end + SUBCOMMAND.length));
        subcommandsRead += 1;
    }

    assert.equal(
        compared.length,
        occurrences(dispatcher, 'cmd ===').length,
        'the dispatcher compares `cmd` in a shape this test does not read',
    );
    assert.equal(
        subcommandsRead,
        occurrences(dispatcher, 'sub ===').length,
        'the dispatcher compares `sub` in a shape this test does not read',
    );
    return commands;
}

/**
 * Strips the markup around a word, by walking in from both ends.
 *
 * A pattern with a quantifier over a character class would backtrack on a long
 * run of them, and the repository forbids that on text it did not write.
 */
function trimPunctuation(word) {
    const MARKUP = '`\'".,;:()*_';
    let start = 0;
    let end = word.length;
    while (start < end && MARKUP.includes(word[start])) start += 1;
    while (end > start && MARKUP.includes(word[end - 1])) end -= 1;
    return word.slice(start, end);
}

/** The words of a command line, up to the `# comment` behind it. */
function wordsOf(invocation) {
    // A table cell escapes the bar and a template literal the closing backtick.
    const words = invocation.split('\\').join('').split(/\s+/).filter(Boolean);
    const comment = words.findIndex((word) => word.startsWith('#'));
    return words.slice(0, comment === -1 ? undefined : comment).map(trimPunctuation);
}

/** Neither a name nor a flag, but what stands in for one: `<command>`. */
function isPlaceholder(word) {
    return !/^[a-z-]/i.test(word);
}

/**
 * What is wrong with an invocation, or null.
 *
 * `text` is what follows `saasicat `. `allowsFamily` is said of prose, where a
 * command without its sub-command stands for all of them (`saasicat schema`);
 * `allowsPlaceholder` of prose that nobody types. `apply|check` names each.
 */
function unknownCommand(commands, { text, allowsFamily, allowsPlaceholder }) {
    const [command = '', subcommand = ''] = wordsOf(text);
    if (command === '' || command.startsWith('-')) return null;
    if (allowsPlaceholder && isPlaceholder(command)) return null;

    for (const name of command.split('|')) {
        const known = commands.get(name);
        if (!known) return `${BINARY} ${name}`;
        if (known.size === 0) continue;
        if (subcommand === '') {
            if (allowsFamily) continue;
            return `${BINARY} ${name} without a sub-command`;
        }
        if (allowsPlaceholder && isPlaceholder(subcommand)) continue;
        const unknown = subcommand.split('|').find((part) => !known.has(part));
        if (unknown !== undefined) return `${BINARY} ${name} ${unknown}`;
    }
    return null;
}

/** A line without its indentation and the comment or quote marker it continues with. */
function withoutLeader(line) {
    const trimmed = line.trim();
    const leader = ['//', '*', '>'].find((marker) => trimmed.startsWith(marker));
    return leader === undefined ? trimmed : trimmed.slice(leader.length).trim();
}

/** The text after the binary's name, or null where `text` does not start by calling it. */
function invocationIn(text) {
    const called = text.startsWith(PACKAGE_RUNNER) ? text.slice(PACKAGE_RUNNER.length) : text;
    return called.startsWith(`${BINARY} `) ? called.slice(BINARY.length + 1) : null;
}

/** The lines of a page or a doc comment, each with whether a code block holds it. */
function linesWithFences(text) {
    let inFence = false;
    return text
        .split('\n')
        .map(withoutLeader)
        .flatMap((line) => {
            if (!line.startsWith('```')) return [{ line, inFence }];
            inFence = !inFence;
            return [];
        });
}

/** Invocations in backticks. A span may wrap, within its paragraph and its comment. */
function invocationsInBackticks(text) {
    const found = [];
    for (const at of occurrences(text, '`')) {
        const start = at + 1;
        if (!text.startsWith(BINARY, start) && !text.startsWith('pnpm', start)) continue;
        const close = text.indexOf('`', start);
        const lines = text
            .slice(start, close === -1 ? undefined : close)
            .split('\n')
            .map(withoutLeader);
        const paragraphEnd = lines.indexOf('');
        const invocation = invocationIn(
            lines.slice(0, paragraphEnd === -1 ? undefined : paragraphEnd).join(' '),
        );
        if (invocation === null) continue;
        found.push({ text: invocation, allowsFamily: true, allowsPlaceholder: true });
    }
    return found;
}

/** Invocations that are a line of a code block. */
function invocationsInFences(text) {
    return linesWithFences(text)
        .filter(({ inFence }) => inFence)
        .map(({ line }) => invocationIn(line))
        .filter((invocation) => invocation !== null)
        .map((invocation) => ({
            text: invocation,
            allowsFamily: false,
            allowsPlaceholder: false,
        }));
}

function invocationsIn(text) {
    return [...invocationsInBackticks(text), ...invocationsInFences(text)];
}

/**
 * Every mention on every line, in backticks or not: a tutorial is typed off the
 * page. `create-saasicat` is another binary.
 *
 * Outside a code block the sub-command may be missing, because a sentence that
 * wraps carries it on the next line.
 */
function invocationsInTutorial(text) {
    return linesWithFences(text).flatMap(({ line, inFence }) =>
        occurrences(line, `${BINARY} `)
            .filter((at) => !line.endsWith('create-', at))
            .map((at) => ({
                text: upToClosingBacktick(line.slice(at + BINARY.length).trimStart()),
                allowsFamily: !inFence,
                allowsPlaceholder: false,
            })),
    );
}

/** `text` up to the backtick that ends a command; one that opens it is passed over. */
function upToClosingBacktick(text) {
    const [first = ''] = text.split(' ');
    const name = first.indexOf(trimPunctuation(first));
    const close = text.indexOf('`', name);
    return close === -1 ? text : text.slice(0, close);
}

const GENERATED_OR_PUBLISHED = ['docs/requirements.md', 'CHANGELOG.md'];

/** The files under `directory`, as paths from the root; every one of them without `endings`. */
function filesUnder(directory, endings = ['']) {
    return readdirSync(join(ROOT, directory), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && endings.some((ending) => entry.name.endsWith(ending)))
        .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)))
        .filter((path) => !GENERATED_OR_PUBLISHED.some((ending) => path.endsWith(ending)));
}

/** Every place that names commands to somebody reading this repository, by kind. */
function placesThatNameCommands() {
    const members = (directory) =>
        readdirSync(join(ROOT, directory)).map((name) => `${directory}/${name}`);
    const present = (path) => existsSync(join(ROOT, path));
    return {
        documentation: filesUnder('docs', ['.md']),
        readmes: [
            'README.md',
            'CONTRIBUTING.md',
            ...[...members('packages'), ...members('examples')]
                .map((directory) => `${directory}/README.md`)
                .filter(present),
        ],
        sources: members('packages')
            .map((directory) => `${directory}/src`)
            .filter(present)
            .flatMap((directory) => filesUnder(directory)),
        requirements: filesUnder('requirements', ['.md']),
        changesets: filesUnder('.changeset', ['.md']),
    };
}

/** Every non-empty line, trimmed — indentation differs between a file and a snippet. */
function significantLines(code) {
    return code.map((line) => line.trim()).filter(Boolean);
}

function tutorials() {
    return readdirSync(TUTORIALS)
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map((name) => ({ name, text: readFileSync(join(TUTORIALS, name), 'utf8') }));
}

describe('the tutorials print what the example actually contains', () => {
    const pages = tutorials();
    const blocks = pages.flatMap(({ name, text }) => claimedBlocks(text, name));

    test('the sweep finds the tutorials and their claims', () => {
        // Vacuously true on an empty list, which is what a renamed directory
        // and a changed annotation both produce.
        assert.equal(pages.length, 4, `found ${pages.length} tutorials`);
        assert.ok(blocks.length >= 3, `only ${blocks.length} annotated blocks found`);
    });

    test('every annotated block appears in the file it names', () => {
        const offenders = [];
        for (const { file, source, code } of blocks) {
            let target;
            try {
                target = significantLines(readFileSync(join(ROOT, source), 'utf8').split('\n'));
            } catch {
                offenders.push(`${file}: ${source} does not exist`);
                continue;
            }

            const wanted = significantLines(code);
            const start = target.indexOf(wanted[0]);
            const found =
                start !== -1 && wanted.every((line, offset) => target[start + offset] === line);
            if (!found) {
                const firstMissing = wanted.find((line) => !target.includes(line)) ?? wanted[0];
                offenders.push(
                    `${file}: not in ${source} — first line that differs: ${firstMissing}`,
                );
            }
        }
        assert.deepEqual(
            offenders,
            [],
            `The tutorial and the example have drifted apart.\n${offenders.join('\n')}`,
        );
    });

    test('every saasicat command a tutorial gives exists', () => {
        const commands = commandsOf(readFileSync(join(ROOT, DISPATCHER), 'utf8'));
        const offenders = pages.flatMap(({ name, text }) =>
            invocationsInTutorial(text)
                .map((invocation) => unknownCommand(commands, invocation))
                .filter((unknown) => unknown !== null)
                .map((unknown) => `${name}: no such command "${unknown}"`),
        );
        assert.deepEqual(offenders, [], offenders.join('\n'));
    });
});

describe('a saasicat command this repository names exists', () => {
    const commands = commandsOf(readFileSync(join(ROOT, DISPATCHER), 'utf8'));
    const unknownIn = (text, invocations = invocationsIn) =>
        invocations(text)
            .map((invocation) => unknownCommand(commands, invocation))
            .filter((unknown) => unknown !== null);

    const places = placesThatNameCommands();

    test('the sweep reads the commands and finds the places that name them', () => {
        assert.ok(commands.size > 0, 'no command read from the dispatcher');
        // The changesets are left out: a stable release consumes every one of them.
        for (const kind of ['documentation', 'readmes', 'sources', 'requirements']) {
            const named = places[kind].flatMap((path) =>
                invocationsIn(readFileSync(join(ROOT, path), 'utf8')),
            );
            assert.ok(named.length > 0, `no command found in the ${kind}`);
        }
        // A stylesheet explains itself in comments as a module does.
        assert.ok(
            places.sources.some((path) => path.endsWith('.css')),
            'the sources are read without their stylesheets',
        );
    });

    test('every command named in a page, a README, a changeset or a source exists', () => {
        const offenders = Object.values(places)
            .flat()
            .flatMap((path) =>
                unknownIn(readFileSync(join(ROOT, path), 'utf8')).map(
                    (unknown) => `${path}: no such command "${unknown}"`,
                ),
            );
        assert.deepEqual(
            offenders,
            [],
            `The binary does not have these commands; a command of the application is written ` +
                `\`<app> …\`.\n${offenders.join('\n')}`,
        );
    });

    test('a dispatcher in a shape the test cannot read fails instead of losing a command', () => {
        assert.throws(() => commandsOf('if (cmd === name) return run();'), /compares `cmd`/);
        assert.throws(
            () => commandsOf("if (cmd === 'schema' && (sub === 'apply')) return run();"),
            /compares `sub`/,
        );
    });

    test('a command that does not exist is found, however it is written', () => {
        const refused = [
            ['a file kept for `saasicat catalog import`.', 'saasicat catalog'],
            ['the start asks this, `saasicat doctor` asks it', 'saasicat doctor'],
            ['`saasicat manifest check` names it', 'saasicat manifest'],
            ['run `pnpm exec saasicat doctor` first', 'saasicat doctor'],
            ['the seed for `saasicat catalog\nimport`, not read', 'saasicat catalog'],
            [' * the seed for `saasicat\n * catalog import`', 'saasicat catalog'],
            ['// the seed for `pnpm exec\n// saasicat catalog import`', 'saasicat catalog'],
            ['// run `saasicat schema\n// aply` first', 'saasicat schema aply'],
            ['`saasicat schema apply|chek`', 'saasicat schema chek'],
            ['`saasicat schema --all`', 'saasicat schema --all'],
            ['\\`saasicat schema aply\\`', 'saasicat schema aply'],
            ['```bash\npnpm exec saasicat invent --all\n```', 'saasicat invent'],
            ['```bash\nsaasicat codemod v2 --dir=.\n```', 'saasicat codemod v2'],
            [' * ```bash\n * saasicat invent\n * ```', 'saasicat invent'],
            ['```bash\npnpm exec saasicat codemod\n```', 'saasicat codemod without a sub-command'],
            [
                '```bash\nsaasicat schema   # exit 1 on drift\n```',
                'saasicat schema without a sub-command',
            ],
        ];
        for (const [text, unknown] of refused) {
            assert.deepEqual(unknownIn(text), [unknown], text);
        }

        const refusedInTutorial = [
            ['Run saasicat doctor first', 'saasicat doctor'],
            ['Run `saasicat doctor` first', 'saasicat doctor'],
            ['The saasicat `doctor` command checks this', 'saasicat doctor'],
            ['The saasicat  `doctor` command checks this', 'saasicat doctor'],
            ['The saasicat **doctor** command checks this', 'saasicat doctor'],
            ["The saasicat 'doctor' command checks this", 'saasicat doctor'],
            ['Run `saasicat <x>` first', 'saasicat <x>'],
            [
                '```bash\ncd api && pnpm exec saasicat schema\n```',
                'saasicat schema without a sub-command',
            ],
        ];
        for (const [text, unknown] of refusedInTutorial) {
            assert.deepEqual(unknownIn(text, invocationsInTutorial), [unknown], text);
        }
    });

    test('a command that exists, and a name that is no command, are left alone', () => {
        const accepted = [
            '`saasicat schema check --serves-tenants`',
            '`saasicat schema apply|check|migrate` and `saasicat init`',
            '| `saasicat schema apply\\|check` | both |',
            '`saasicat init --app-key=X --quota=notes:Note`',
            'cannot rule it out, `saasicat schema\ncheck` reports it',
            ' * spellings of `./pages/`. `saasicat codemod\n * v1-imports` rewrites both',
            '\\`saasicat schema apply\\`',
            'the `saasicat schema` family',
            '```bash\npnpm exec saasicat schema check   # exit 1 on drift\n```',
            'Use `pnpm exec saasicat ...`, or `saasicat <command>`, or `saasicat --help`',
            '| `saasicat: command not found` | not installed |',
            '# saasicat\n\nis the name of the binary',
            'the `saasicat` binary ships with saasicat\nand is one file',
            '```bash\nnpx create-saasicat-admin catalog\n```',
        ];
        for (const text of accepted) assert.deepEqual(unknownIn(text), [], text);

        const acceptedInTutorial = [
            'Run `saasicat init` first, or the saasicat `init` command',
            'the `saasicat schema` family',
            'Run `saasicat schema\ncheck` afterwards',
            'Use `pnpm exec saasicat ...` or `saasicat --help`',
            '```bash\nnpx create-saasicat catalog\npnpm exec saasicat schema check\n```',
        ];
        for (const text of acceptedInTutorial) {
            assert.deepEqual(unknownIn(text, invocationsInTutorial), [], text);
        }
    });
});
