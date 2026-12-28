// A promise nothing names is a claim, not a guarantee.
//
// The catalogue said 399 things and, when it was written, no test anywhere
// named one of them. Backfilling that would be a week of work for a number
// nobody would trust afterwards, so nothing is backfilled: the debt is frozen
// and may only shrink. A new promise brings its test, or pays for itself by
// proving one that was already owed.
//
// The counting is where this could quietly stop working. A ratchet that counts
// the wrong population is worse than none — it reads as a measurement, it
// appears in CI, and it asks for tests of things that are not true.

import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { catalogueOf } from '../scripts/requirements/parse.mjs';
import {
    annotationsIn,
    casesIn,
    isTestPath,
    unproven,
    withTitles,
} from '../scripts/requirements/proof.mjs';
import {
    ROOT,
    checkAnnotations,
    coverage,
    listing,
    problemsIn,
} from '../scripts/requirements/index.mjs';
import { readCatalogue } from '../scripts/requirements/parse.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanTests } from '../scripts/requirements/proof.mjs';
import { provedAt, ratchet } from '../scripts/requirements/guard.mjs';
import { execFileSync } from 'node:child_process';

const scratch = mkdtempSync(join(tmpdir(), 'a-promise-is-proved-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const head = () => '---\ntitle: Title\n---\n\nIntro.\n';
// Every entry opens with its state, so a fixture that does not name one is
// given the ordinary one — the same rule the catalogue is held to.
const opened = (text) => (/^[🟢🟡⚪🔵🔴]/u.test(text) ? text : `🟢 ${text}`);
const entry = (id, text) => `### ${id} — Title\n\n${opened(text)}\n\n_Source:_ #1`;
const entries = (...written) =>
    catalogueOf([['01_a', `${head()}\n${written.join('\n\n')}`]]).entries;

describe('a test says which promise it proves', () => {
    test('the tag is found wherever it sits', () => {
        assert.deepEqual(annotationsIn('/** @requirement SC-A-001 */'), ['SC-A-001']);
        assert.deepEqual(annotationsIn('// @requirement  SC-A-002\n'), ['SC-A-002']);
    });

    test('several in one file each count', () => {
        assert.deepEqual(annotationsIn('// @requirement SC-A-001\n// @requirement SC-A-002'), [
            'SC-A-001',
            'SC-A-002',
        ]);
    });

    test('an identifier mentioned in passing is not a claim', () => {
        // Fixtures and comments name identifiers constantly — this repository's
        // own guard tests are full of them. Counting those would report a
        // coverage that no test performs.
        assert.deepEqual(annotationsIn('see SC-A-001, and the SC-A-002 case'), []);
    });

    test('an identifier ends where it ends', () => {
        // `SC-PLAN-0049` and `SC-PLAN-004-extra` both used to read as
        // `SC-PLAN-004`, so a mistyped identifier settled a debt owed by a
        // promise nobody had named — and the ratchet reported progress that had
        // not happened.
        assert.deepEqual(annotationsIn('// @requirement SC-A-0019'), []);
        assert.deepEqual(annotationsIn('// @requirement SC-A-001-extra'), []);
        assert.deepEqual(annotationsIn('// @requirement SC-A-001x'), []);
        assert.deepEqual(annotationsIn('// @requirement SC-A-001_extra'), []);
    });

    test('punctuation after an identifier still ends it', () => {
        // The counter-proof: the rule must not reject the ordinary forms.
        assert.deepEqual(annotationsIn('/** @requirement SC-A-001 */'), ['SC-A-001']);
        assert.deepEqual(annotationsIn('// @requirement SC-A-001.'), ['SC-A-001']);
    });

    test('the tag inside a sentence is not a claim either', () => {
        // The case that was wrong, and the file that documents the mechanism is
        // the one most likely to contain it. This sentence used to prove
        // SC-PLAN-004.
        assert.deepEqual(annotationsIn('// the `@requirement SC-A-001` tag names it'), []);
        assert.deepEqual(annotationsIn('// as @requirement SC-A-001 shows'), []);
    });
});

describe('an annotation covers what it opens', () => {
    // Naming the file answered "is this proved" and not "by what", and "by
    // what" is the question somebody asks when a requirement changes and they
    // have to find the cases that go with it.
    const file = [
        '// @requirement SC-A-001',
        '',
        "import { describe, test } from 'node:test';",
        '',
        "describe('a block nobody annotated', () => {",
        "    test('one', () => {});",
        '});',
        '',
        '// @requirement SC-A-002',
        "describe('an annotated block', () => {",
        "    test('two', () => {});",
        "    test('three', () => {});",
        '});',
        '',
        '// @requirement SC-A-003',
        "test('a case of its own', () => {});",
    ].join('\n');

    test('above the imports it speaks for every case in the file', () => {
        const named = casesIn(file).filter((c) => c.id === 'SC-A-001');
        assert.deepEqual(
            named.map((c) => c.case),
            [
                'a block nobody annotated › one',
                'an annotated block › two',
                'an annotated block › three',
                'a case of its own',
            ],
        );
    });

    test('above a block it speaks for that block, with the block in the name', () => {
        assert.deepEqual(
            casesIn(file)
                .filter((c) => c.id === 'SC-A-002')
                .map((c) => c.case),
            ['an annotated block › two', 'an annotated block › three'],
        );
    });

    test('above one case it speaks for that one', () => {
        assert.deepEqual(
            casesIn(file)
                .filter((c) => c.id === 'SC-A-003')
                .map((c) => c.case),
            ['a case of its own'],
        );
    });

    test('code between an annotation and a block ends the claim', () => {
        // Otherwise an annotation drifts onto a block it was never written for,
        // and the listing names cases that answer for something else.
        const drifted = [
            "import { describe, test } from 'node:test';",
            '// @requirement SC-A-004',
            'const fixture = 1;',
            "describe('a block further down', () => {",
            "    test('one', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(casesIn(drifted), []);
    });
});

describe('coverage counts what is owed a proof', () => {
    // A measurement, not a target. What keeps it from falling is the ratchet;
    // a percentage nobody can fail is a percentage nobody reads.
    const rows = (...proofs) => proofs.map((proof, i) => ({ id: `SC-A-00${i}`, proof }));

    test('only promises owed a proof are counted', () => {
        // Counting drafts, retired entries and things not built yet would move
        // the number when nothing had been proved.
        const seen = coverage(rows('proved', 'owed', 'not owed', 'not owed'));
        assert.deepEqual(
            { proved: seen.proved, owed: seen.owed, exempt: seen.exempt, percent: seen.percent },
            { proved: 1, owed: 2, exempt: 2, percent: 50 },
        );
    });

    test('nothing owed is not nothing proved', () => {
        // A catalogue of drafts would otherwise read as zero per cent covered,
        // which says something false about work nobody owes.
        assert.equal(coverage(rows('not owed', 'not owed')).owed, 0);
        assert.equal(coverage(rows('not owed', 'not owed')).percent, 0);
    });

    test('the real catalogue reports a number that moves', () => {
        const seen = coverage(listing(ROOT));
        assert.ok(seen.owed > 300, `only ${seen.owed} promises owed a proof`);
        assert.ok(seen.proved > 0, 'nothing is proved, so the number cannot be read');
    });
});

describe('a case that does not run proves nothing', () => {
    // The one thing a coverage number must never say. A suite whose cases are
    // all skipped mentions the requirement and proves nothing about it, and
    // counting the mention would report coverage that no test performs.

    test('a skipped case is not a case', () => {
        const src = [
            '// @requirement SC-A-001',
            "describe('a block', () => {",
            "    test.skip('a skipped one', () => {});",
            "    test('a real one', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a block › a real one'],
        );
    });

    test('a case inside a skipped suite is not a case', () => {
        // A suite is skipped by its own line, not by its cases'. Reading only
        // `test.skip` let a `describe.skip` hold a dozen ordinary cases and
        // report every one of them as proof.
        const src = [
            '// @requirement SC-A-001',
            "describe.skip('a skipped block', () => {",
            "    test('looks ordinary', () => {});",
            "    describe('nested', () => {",
            "        test('also looks ordinary', () => {});",
            '    });',
            '});',
            "describe('a live block', () => {",
            "    test('a real one', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a live block › a real one'],
        );
    });

    test('a skipped suite named directly proves nothing', () => {
        const src = [
            "describe.skip('a skipped block', () => {",
            '    // @requirement SC-A-001',
            "    describe('inner', () => {",
            "        test('looks ordinary', () => {});",
            '    });',
            '});',
        ].join('\n');
        assert.deepEqual(casesIn(src), []);
    });

    test('a block with nothing live under it stands in for nothing', () => {
        // The block title used to be pushed as a case of its own where no case
        // was found, so annotating a suite of skipped tests read as covered.
        const src = [
            '// @requirement SC-A-001',
            "describe('a block of skipped cases', () => {",
            "    test.skip('one', () => {});",
            "    test.skip('two', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(casesIn(src), []);
    });

    test('and the requirement is owed a proof again', () => {
        // The counter-proof at the level that matters: what the ratchet counts.
        const entries = [{ id: 'SC-A-001', status: 'current', delivered: true }];
        assert.deepEqual(unproven(entries, new Map()), ['SC-A-001']);
    });
});

describe('a parameterised case is a case', () => {
    // `test.each([…])('name', …)` runs once per row and Prettier puts the table
    // on its own lines, so the name is not on the line that opens the call.
    // Reading only the opening line left every parameterised case in the
    // repository invisible to the trace while running perfectly well.

    test('the name is read from the line that closes the table', () => {
        const src = [
            "describe('a block', () => {",
            '    // @requirement SC-A-001',
            '    test.each([',
            "        ['one', 1],",
            "        ['two', 2],",
            "    ])('handles %s', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a block › handles %s'],
        );
    });

    test('a block named above one is read with the block', () => {
        const src = [
            '// @requirement SC-A-001',
            '',
            "describe('a block', () => {",
            '    test.each([',
            "        ['one', 1],",
            "    ])('handles %s', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a block › handles %s'],
        );
    });

    test('a table written on one line reads the same', () => {
        const src = ['// @requirement SC-A-001', "test.each([1, 2])('handles %i', () => {});"].join(
            '\n',
        );
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['handles %i'],
        );
    });

    test('a table that states its type reads the same', () => {
        const typed = [
            "] as const)('handles %s', () => {});",
            "] satisfies Array<[string, number]>)('handles %s', () => {});",
        ];
        for (const end of typed) {
            for (const src of [
                ['// @requirement SC-A-001', 'test.each([', "    ['one', 1],", end],
                ['// @requirement SC-A-001', `test.each([['one', 1]${end}`],
            ]) {
                assert.deepEqual(
                    casesIn(src.join('\n')).map((c) => c.case),
                    ['handles %s'],
                    src.join('\n'),
                );
            }
        }
    });

    test('a name after a table is not cut short at a quote inside it', () => {
        const src = [
            '// @requirement SC-A-001',
            `test.each([1])('in %s reads "%s", in full', () => {});`,
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['in %s reads "%s", in full'],
        );
    });

    test('a call inside a table is not its end', () => {
        const src = [
            '// @requirement SC-A-001',
            'test.each([',
            "    ['one', later(1)('row')],",
            "    [LIST[0], later(1)('row')],",
            "] as const)('handles %s', () => {});",
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['handles %s'],
        );
    });

    test('a parameterised case inside a skipped suite still proves nothing', () => {
        const src = [
            '// @requirement SC-A-001',
            "describe.skip('a skipped block', () => {",
            "    test.each([1])('handles %i', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(casesIn(src), []);
    });
});

describe('the command refuses an annotation that names nothing standing', () => {
    // `test:repo` has always checked this. The command a contributor actually
    // runs did not: it answered an unknown tag by quietly stripping the title
    // off it and reporting success, so the mistake surfaced a suite later, in
    // a file the contributor was not looking at.
    const tree = (annotation) => {
        const root = mkdtempSync(join(scratch, 'annotations-'));
        mkdirSync(join(root, 'tests'), { recursive: true });
        writeFileSync(
            join(root, 'tests', 'one.test.js'),
            [`// @requirement ${annotation}`, "test('runs', () => {});"].join('\n'),
        );
        return root;
    };
    const catalogue = catalogueOf([
        [
            '01_a',
            '---\ntitle: Title\n---\n\nIntro.\n\n' +
                '### SC-A-001 — Title\n\n' +
                '🔵 _(Superseded on 2026-01-01 by `SC-A-002`.)_ Prose.\n\n_Source:_ #1\n\n' +
                '### SC-A-002 — Title\n\n🟢 Prose.\n\n_Source:_ #1',
        ],
    ]);

    test('an identifier no requirement carries is refused', () => {
        const problems = checkAnnotations(catalogue, tree('SC-A-404'));
        assert.deepEqual(problems, ["tests/one.test.js: 'SC-A-404' names no requirement"]);
    });

    test('a retired identifier is refused, because it proves nothing owed', () => {
        const problems = checkAnnotations(catalogue, tree('SC-A-001'));
        assert.ok(problems[0]?.includes('is superseded'), JSON.stringify(problems));
    });

    test('the command asks, not only the suite', () => {
        // What the finding was: the check existed and the command did not run
        // it, so `requirements:update` stripped the title off an unknown tag
        // and reported success.
        const problems = problemsIn(catalogue, tree('SC-A-404'));
        assert.ok(
            problems.some((problem) => problem.includes('names no requirement')),
            JSON.stringify(problems),
        );
    });

    test('a standing identifier is accepted', () => {
        // The counter-check: a rule that refused everything would pass both
        // assertions above and fail every run.
        assert.deepEqual(checkAnnotations(catalogue, tree('SC-A-002')), []);
    });
});

describe('a case is named by its path, not by its leaf', () => {
    // A trace whose one job is to say which case to open listed
    // "the endpoint is required" five times under SC-UI-003, because five
    // suites in one file each hold a case by that name.

    test('the same leaf in two suites reads as two cases', () => {
        const src = [
            '// @requirement SC-A-001',
            '',
            "describe('the plan composable', () => {",
            "    test('the endpoint is required', () => {});",
            '});',
            "describe('the bundle composable', () => {",
            "    test('the endpoint is required', () => {});",
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            [
                'the plan composable › the endpoint is required',
                'the bundle composable › the endpoint is required',
            ],
        );
    });

    test('a nested suite keeps every level, not one', () => {
        // An annotation on a nested block named a single level of it, so the
        // path stopped where the annotation happened to sit rather than where
        // the case does.
        const src = [
            "describe('outer', () => {",
            "    describe('middle', () => {",
            '        // @requirement SC-A-001',
            "        describe('inner', () => {",
            "            test('a case', () => {});",
            '        });',
            '    });',
            '});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['outer › middle › inner › a case'],
        );
    });

    test('a case outside any suite is named by itself', () => {
        // The counter-check: a path that always prefixed something would put a
        // separator in front of a top-level case.
        const src = ['// @requirement SC-A-001', "test('on its own', () => {});"].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['on its own'],
        );
    });
});

describe('a case is named as its line names it', () => {
    // The pattern that read the name stopped at the first quote character
    // inside it, so a name mentioning `error` or "undefined" was recorded
    // truncated — dozens of them across the catalogue, each one reading like a
    // sentence that trails off.

    test('a name is not cut short at a quote inside it', () => {
        const src = [
            '// @requirement SC-A-001',
            'test("a load lands on `error`, not on a rejection", () => {});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a load lands on `error`, not on a rejection'],
        );
    });

    test('a name computed at run time is recorded as the expression', () => {
        // It cannot be named statically, and dropping it made eight real cases
        // invisible. The expression is what a reader searches the file for.
        const src = [
            '// @requirement SC-A-001',
            'for (const input of INPUTS) {',
            '    test(JSON.stringify(input), async () => {});',
            '}',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['JSON.stringify(input)'],
        );
    });

    test('a template literal is recorded as written, not expanded', () => {
        const src = [
            '// @requirement SC-A-001',
            'test(`${testCase.op} sends the same request`, async () => {});',
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['${testCase.op} sends the same request'],
        );
    });

    test('a line that opens no case names none', () => {
        // The counter-check: a scanner that answered for any line would report
        // the assertions in a file as cases of their own.
        const src = [
            '// @requirement SC-A-001',
            'assert.ok(submit(form), "posted");',
            "test('a real one', () => {});",
        ].join('\n');
        assert.deepEqual(
            casesIn(src).map((c) => c.case),
            ['a real one'],
        );
    });
});

describe('an annotation is read whatever it turned out to cover', () => {
    // Coverage is strict on purpose, but the checks that reject an unknown or a
    // retired identifier, and the rewriter that keeps the titles current, have
    // to see *every* annotation — otherwise they read past exactly the ones
    // that went wrong. A mistyped identifier over a skipped case was invisible
    // to the check written to catch it.
    const root = mkdtempSync(join(scratch, 'annotations-'));
    mkdirSync(join(root, 'tests'), { recursive: true });
    writeFileSync(
        join(root, 'tests', 'skipped.test.js'),
        [
            '// @requirement SC-A-001',
            "describe.skip('a skipped block', () => {",
            "    test('looks ordinary', () => {});",
            '});',
        ].join('\n'),
    );
    const scanned = scanTests(root, ['tests']);

    test('the annotation is found', () => {
        assert.deepEqual([...scanned.annotated.keys()], ['SC-A-001']);
    });

    test('and it proves nothing', () => {
        assert.deepEqual([...scanned.proved.keys()], []);
        assert.deepEqual([...scanned.cases.keys()], []);
    });
});

describe('a revision is read for the cases that run, not the mentions', () => {
    // The gate's whole promise is that a new requirement arrives with a test.
    // Reading a revision through `git grep` alone could only count mentions, so
    // a comment over a skipped suite cleared the debt without one — the strict
    // listing left it unproved and the ratchet let it through anyway.
    const root = mkdtempSync(join(scratch, 'proved-at-'));
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    mkdirSync(join(root, 'tests'), { recursive: true });
    const write = (name, lines) => writeFileSync(join(root, 'tests', name), lines.join('\n'));

    // First by name, so a reader that counted characters where git counts
    // bytes would misplace every record after it.
    write('a-umlaut.test.js', [
        '// Grüße, größer, überprüft — three characters, six bytes.',
        '// @requirement SC-A-001',
        "test('runs', () => {});",
    ]);
    write('live.test.js', ['// @requirement SC-A-002', "test('runs', () => {});"]);
    write('skipped.test.js', [
        '// @requirement SC-A-003',
        "describe.skip('a skipped block', () => {",
        "    test('looks ordinary', () => {});",
        '});',
    ]);
    git('init', '-q');
    git('config', 'user.email', 'nobody@example.invalid');
    git('config', 'user.name', 'nobody');
    git('config', 'commit.gpgsign', 'false');
    git('add', '-A');
    git('commit', '-q', '-m', 'the tree');
    const named = provedAt(root, git('rev-parse', 'HEAD'));

    test('a case that runs is proof', () => {
        assert.ok(named.has('SC-A-002'));
    });

    test('an annotation over a skipped suite is not', () => {
        assert.ok(!named.has('SC-A-003'), 'a comment cleared the debt without a test');
    });

    test('a file of multi-byte characters is read whole, and so is the next', () => {
        assert.deepEqual([...named].sort(), ['SC-A-001', 'SC-A-002']);
    });

    test('a revision with nothing annotated reads empty rather than failing', () => {
        const bare = mkdtempSync(join(scratch, 'proved-at-bare-'));
        const there = (...args) =>
            execFileSync('git', args, { cwd: bare, encoding: 'utf8' }).trim();
        writeFileSync(join(bare, 'README.md'), 'nothing here\n');
        there('init', '-q');
        there('config', 'user.email', 'nobody@example.invalid');
        there('config', 'user.name', 'nobody');
        there('config', 'commit.gpgsign', 'false');
        there('add', '-A');
        there('commit', '-q', '-m', 'the tree');
        assert.deepEqual([...provedAt(bare, there('rev-parse', 'HEAD'))], []);
    });
});

describe('an annotation carries the title of what it names', () => {
    // So a reader of the test learns what it answers for without opening the
    // catalogue. Written by `requirements:update` and checked here, never
    // typed: a title copied by hand into hundreds of files goes stale the first
    // time somebody rewords a requirement, and then it misleads exactly the
    // reader it was added for.
    const catalogue = readCatalogue(ROOT);
    const titleOf = (id) => catalogue.entries.find((entry) => entry.id === id)?.title;

    test('every annotation in the tree says what its requirement says', () => {
        const stale = [];
        for (const [, files] of scanTests(ROOT).annotated) {
            for (const where of new Set(files)) {
                const text = readFileSync(join(ROOT, where), 'utf8');
                if (withTitles(text, titleOf) !== text) stale.push(where);
            }
        }
        assert.deepEqual([...new Set(stale)], [], 'run: pnpm run requirements:update');
    });

    test('a one-line block comment keeps its terminator', () => {
        // The form the documentation shows first. Replacing everything after
        // the identifier takes `*/` with it and comments out the rest of the
        // file — the tool that maintains the tests would break them.
        assert.equal(
            withTitles('/** @requirement SC-A-001 */', () => 'what it says'),
            '/** @requirement SC-A-001 — what it says */',
        );
        assert.equal(
            withTitles('/** @requirement SC-A-001 — old */', () => 'new'),
            '/** @requirement SC-A-001 — new */',
        );
        assert.equal(
            withTitles('/** @requirement SC-A-404 */', () => undefined),
            '/** @requirement SC-A-404 */',
        );
    });

    test('a line that does not close a comment gains no terminator', () => {
        assert.equal(
            withTitles(' * @requirement SC-A-001', () => 'what it says'),
            ' * @requirement SC-A-001 — what it says',
        );
    });

    test('a stale title is rewritten rather than left', () => {
        const line = '// @requirement SC-A-001 — what it used to say';
        assert.equal(
            withTitles(line, () => 'what it says now'),
            '// @requirement SC-A-001 — what it says now',
        );
    });

    test('an identifier nobody knows is left bare', () => {
        // The check that it exists is a separate one, and inventing a title for
        // it here would hide that.
        assert.equal(
            withTitles('// @requirement SC-A-404 — invented', () => undefined),
            '// @requirement SC-A-404',
        );
    });
});

describe('an annotation names a promise that is there to prove', () => {
    // The link runs both ways, so it can rot from either end. A test naming an
    // identifier that never existed proves nothing and says it does; one naming
    // an identifier that has since been retired proves something nobody is owed
    // any more, and quietly stops counting where the debt is measured.
    //
    // A typo is the ordinary case rather than the exotic one — the whole point
    // of annotating is that somebody types an identifier by hand — which is why
    // this runs over the tree rather than over a diff.
    const catalogue = readCatalogue(ROOT);
    const byId = new Map(catalogue.entries.map((entry) => [entry.id, entry]));
    const named = scanTests(ROOT).annotated;

    test('every annotated identifier exists', () => {
        const missing = [...named].filter(([id]) => !byId.has(id));
        assert.deepEqual(
            missing.map(([id, files]) => `${id} (${files.join(', ')})`),
            [],
        );
    });

    test('every annotated requirement still stands', () => {
        const retired = [...named]
            .filter(([id]) => byId.get(id) && byId.get(id).status !== 'current')
            .map(([id, files]) => `${id} is ${byId.get(id).status} (${files.join(', ')})`);
        assert.deepEqual(retired, []);
    });

    test('the scan is looking at the annotations, not at nothing', () => {
        // Vacuously true on an empty map, which is what a moved directory or a
        // broken pattern produces — and both assertions above would hold.
        assert.ok(
            named.size > 0,
            'no test names a requirement; the two assertions above prove nothing',
        );
    });
});

describe('every requirement can be seen with its state', () => {
    // An ordinary entry carries no marker, which is right for a document and
    // wrong for the question "show me all of them" — that then has to be
    // answered by reading absence, and reading absence is how a marker wrapped
    // across a line went unnoticed for a day.
    const rows = listing(ROOT);

    test('every requirement is listed, not only the exceptions', () => {
        assert.ok(rows.length >= 300, `only ${rows.length} rows`);
        assert.ok(rows.every((row) => row.id && row.state && row.proof));
    });

    test('proof has three answers, not two', () => {
        // A promise nothing names is owed one. A draft, a retired entry and one
        // not yet delivered are owed nothing, which is a different thing from
        // having been proved — and collapsing the two would report coverage
        // that nobody has.
        const owed = rows.filter((row) => row.proof === 'owed');
        assert.ok(owed.length > 0, 'nothing is owed a proof, which cannot be right yet');

        // Whether a proof is owed is settled first. The old assertion here was
        // `(proof === 'proved') === tests.length > 0`, which is the bug written
        // down: a requirement decided but not yet delivered, with a test
        // written ahead of it, read as proved.
        const early = rows.filter((row) => row.state !== 'current' && row.proof !== 'not owed');
        assert.deepEqual(
            early.map((row) => `${row.id} is ${row.state} but reads ${row.proof}`),
            [],
        );

        const standing = rows.filter((row) => row.state === 'current');
        assert.ok(standing.every((row) => (row.proof === 'proved') === row.tests.length > 0));
    });

    test('the denominator is the promises that stand, and only those', () => {
        // `coverage` counts everything that is not `not owed`, so a row let
        // through above lands in the denominator that `unproven` leaves it out
        // of — and the percentage then describes a population nobody named.
        assert.equal(coverage(rows).owed, rows.filter((row) => row.state === 'current').length);
    });

    test('a promise owed nothing counts in neither half', () => {
        const at = coverage([
            { proof: 'proved', risk: undefined },
            { proof: 'owed', risk: undefined },
            { proof: 'not owed', risk: undefined },
        ]);
        assert.deepEqual(
            { proved: at.proved, owed: at.owed, exempt: at.exempt },
            { proved: 1, owed: 2, exempt: 1 },
        );
    });
});

describe('both revisions count the same places', () => {
    // The ratchet measures two revisions, and they cannot walk the same way:
    // one has a working tree, the other has a revision and is read with
    // `git grep`. When they did not share this predicate, the older side
    // searched every file in the repository and found the example
    // `@requirement SC-PLAN-004` in a comment, while the newer side searched
    // the tests and did not. The debt read one lower on the side it was
    // compared against, and the ratchet reported a rise nobody had caused.

    test('a test file counts, wherever it sits', () => {
        assert.ok(isTestPath('tests/a-thing.test.js'));
        assert.ok(isTestPath('packages/nest/src/thing.spec.ts'));
    });

    test('a helper beside the tests counts', () => {
        // A helper asserting a rule proves it as much as the case calling it.
        assert.ok(isTestPath('packages/nest/tests/fixtures/tenant.ts'));
    });

    test('a comment in the tooling does not', () => {
        // The file that documents the annotation names one, and it is not a
        // proof of anything. This is the case that was wrong.
        assert.ok(!isTestPath('scripts/requirements/proof.mjs'));
        assert.ok(!isTestPath('docs/explanation/requirements-as-sources.md'));
        assert.ok(!isTestPath('CONTRIBUTING.md'));
    });

    test('production source does not', () => {
        assert.ok(!isTestPath('packages/nest/src/thing.ts'));
    });

    test('an installed dependency does not', () => {
        assert.ok(!isTestPath('packages/nest/node_modules/x/tests/y.test.js'));
    });
});

describe('only a promise that stands is owed a proof', () => {
    const named = new Set(['SC-A-002']);

    test('a standing promise nothing names is owed', () => {
        assert.deepEqual(unproven(entries(entry('SC-A-001', 'Prose.')), named), ['SC-A-001']);
    });

    test('a standing promise a test names is not', () => {
        assert.deepEqual(unproven(entries(entry('SC-A-002', 'Prose.')), named), []);
    });

    test('a draft is not owed a proof', () => {
        // It is not a promise yet. Asking for a test would ask for a test of
        // something nobody has decided to do.
        const draft = entries(entry('SC-A-001', '⚪ _(Draft since 2026-09-01.)_ Proposed.'));
        assert.deepEqual(unproven(draft, named), []);
    });

    test('a promise decided but not delivered is not owed one', () => {
        const later = entries(entry('SC-A-001', 'Prose. 🟡 _(Decided, not yet delivered.)_'));
        assert.deepEqual(unproven(later, named), []);
    });

    test('a retired promise is not owed one', () => {
        const retired = entries(entry('SC-A-001', '🔴 _(Withdrawn on 2026-09-01.)_ Prose.'));
        assert.deepEqual(unproven(retired, named), []);
    });
});

describe('coverage moves one way', () => {
    const at = (debt, standing = debt) => ({ debt, standing });

    test('an unchanged debt passes', () => {
        assert.deepEqual(ratchet(at(['SC-A-001']), at(['SC-A-001'])), []);
    });

    test('a debt settled by a test passes', () => {
        // SC-A-002 is still a promise and is no longer owed: something named it.
        const before = at(['SC-A-001', 'SC-A-002']);
        const after = { debt: ['SC-A-001'], standing: ['SC-A-001', 'SC-A-002'] };
        assert.deepEqual(ratchet(before, after), []);
    });

    test('a new promise with nothing proving it is refused', () => {
        const after = at(['SC-A-001', 'SC-A-002']);
        const [problem] = ratchet(at(['SC-A-001']), after);
        assert.match(problem, /1 promise\(s\) arrived with nothing proving them/);
        assert.match(problem, /@requirement SC-A-002/);
    });

    test('a new promise paid for by proving one already owed passes', () => {
        // What makes the rule liveable: a promise with no test worth writing
        // can still be added by settling a debt, rather than through an
        // exemption somebody has to judge.
        const before = at(['SC-A-001', 'SC-A-002']);
        const after = {
            debt: ['SC-A-001', 'SC-A-003'],
            standing: ['SC-A-001', 'SC-A-002', 'SC-A-003'],
        };
        assert.deepEqual(ratchet(before, after), []);
    });

    test('retiring an unproven promise does not pay for a new one', () => {
        // A hole this file once recorded as intended behaviour. Superseding an
        // unproven promise drops it out of the count while its untested
        // successor arrives; both sides totalled the same, and a new promise
        // passed having proved nothing. Retiring proves nothing about it.
        const [problem] = ratchet(at(['SC-A-001']), at(['SC-A-002']));
        assert.match(problem, /0 already owed a proof gained one/);
    });

    test('retiring an unproven promise on its own passes', () => {
        // Nothing arrived, so nothing is owed. Withdrawing makes the debt
        // smaller; it just does not buy anything.
        assert.deepEqual(ratchet(at(['SC-A-001']), at([])), []);
    });

    test('a promise that had a proof and lost it is refused', () => {
        // Net-zero bookkeeping would accept this: one debt settled, one added.
        // But nothing arrived to pay for — a proof was moved from one standing
        // promise to another, and coverage did not improve.
        const before = { debt: ['SC-A-001'], standing: ['SC-A-001', 'SC-A-002'] };
        const after = { debt: ['SC-A-002'], standing: ['SC-A-001', 'SC-A-002'] };
        const [problem] = ratchet(before, after);
        assert.match(problem, /had a proof and no longer do: SC-A-002/);
    });

    test('a proof lost by retiring the promise is not a loss', () => {
        // The counter-proof: a promise that leaves the catalogue cannot be
        // owed anything, so retiring a proved one must stay silent.
        const before = { debt: [], standing: ['SC-A-001'] };
        assert.deepEqual(ratchet(before, { debt: [], standing: [] }), []);
    });
});
