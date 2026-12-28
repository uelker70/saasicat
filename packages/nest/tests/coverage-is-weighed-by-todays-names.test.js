// Whether an add-on is held already is decided by `@saasicat/core`, which
// compares keys and knows of no feature that was replaced. So the platform asks
// it through `billing/coverage-by-todays-names.ts` alone, which hands it the
// names features go by today: a file that called the rule itself would sell an
// add-on the others end. What core exports, and what the sources import, is
// read from the sources, so a rule added to core is held here from the start.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const NEST = fileURLToPath(new URL('../src/', import.meta.url));
const CORE = fileURLToPath(new URL('../../core/src/', import.meta.url));

/** The files of core that compare what add-ons, plans and offers hold. */
const RULES = ['feature-requires.ts', 'add-ons-a-change-ends.ts'];
/** The one file that asks them. */
const ASKED_THROUGH = join('billing', 'coverage-by-todays-names.ts');
/** What compares nothing that is held, and why it may be called directly. */
const COMPARES_NO_COVERAGE = {
    buildFeatureRequiresIndex: 'indexes what each feature needs',
    collectUnsatisfiedRequires: 'is given what is granted, by its names of today',
    addsToAQuota: 'reads the quotas of an add-on, never its features',
    featuresHeldForOthers: 'picks which list of an add-on counts, and compares none',
};

const parsed = (name, text) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);

/** The names `file` exports that exist at run time. */
function exportedBy(file) {
    const isExported = (node) =>
        ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) ?? false;
    return parsed(file, readFileSync(join(CORE, file), 'utf8')).statements.flatMap((node) => {
        if (ts.isExportDeclaration(node)) {
            assert.fail(`${file} passes on what another file exports, which is not followed here`);
        }
        if (!ts.canHaveModifiers(node) || !isExported(node)) return [];
        if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) return [node.name.text];
        if (ts.isVariableStatement(node)) {
            return node.declarationList.declarations.map(({ name }) => name.text);
        }
        return [];
    });
}

const isCore = (specifier) => specifier?.text.startsWith('@saasicat/core') ?? false;

/** What the source `text` takes from core, by its name there; `*` where it takes all of it. */
function takenFromCore(text) {
    return parsed('source.ts', text).statements.flatMap((node) => {
        const passesOn = ts.isExportDeclaration(node);
        if (!passesOn && !ts.isImportDeclaration(node)) return [];
        if (!isCore(node.moduleSpecifier)) return [];
        const named = passesOn ? node.exportClause : node.importClause?.namedBindings;
        if (!named || !('elements' in named)) return ['*'];
        return named.elements.map((one) => (one.propertyName ?? one.name).text);
    });
}

const rules = RULES.flatMap(exportedBy);
const heldBack = new Set(['*', ...rules.filter((name) => !(name in COMPARES_NO_COVERAGE))]);
const askedDirectlyIn = (text) => takenFromCore(text).filter((name) => heldBack.has(name));

const sources = readdirSync(NEST, { recursive: true }).filter((name) => name.endsWith('.ts'));
const textOf = (name) => readFileSync(join(NEST, name), 'utf8');

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('the rule of what an add-on duplicates', () => {
    test('is asked by today’s names alone: no other file takes it from core', () => {
        const direct = sources
            .filter((name) => relative(ASKED_THROUGH, name) !== '')
            .flatMap((name) => askedDirectlyIn(textOf(name)).map((rule) => `${name}: ${rule}`));

        assert.deepEqual(direct, []);
    });

    test('is asked there, for each question the platform has', () => {
        const asked = askedDirectlyIn(textOf(ASKED_THROUGH));

        assert.ok(asked.includes('resolveBundleCoverage'));
        assert.ok(asked.includes('addOnsAChangeEnds'));
    });

    test('is found wherever a source takes it, under whatever name', () => {
        for (const [source, found] of [
            ["import { resolveBundleCoverage } from '@saasicat/core';", ['resolveBundleCoverage']],
            ["import { addOnsADateEnds as ends } from '@saasicat/core';", ['addOnsADateEnds']],
            ["import * as core from '@saasicat/core';", ['*']],
            ["export { isBundleRedundant } from '@saasicat/core';", ['isBundleRedundant']],
            ["export * from '@saasicat/core';", ['*']],
            ["import { addsToAQuota, toCents } from '@saasicat/core';", []],
            ["import { resolveBundleCoverage } from './coverage-by-todays-names.js';", []],
        ]) {
            assert.deepEqual(askedDirectlyIn(source), found, source);
        }
    });

    test('leaves out only what core still exports', () => {
        for (const name of Object.keys(COMPARES_NO_COVERAGE)) {
            assert.ok(rules.includes(name), `core exports no ${name}`);
        }
    });
});
