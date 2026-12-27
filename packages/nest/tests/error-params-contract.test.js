// @requirement SC-LANG-006 — Text a customer reads carries its values beside its code, not inside a sentence
// @requirement SC-LANG-008 — A refusal is identified by a stable code; only its wording may change

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ERROR_MESSAGES_EN } from '@saasicat/core';

import { codedErrorCalls, codedErrorCallsIn } from './helpers/coded-error-calls.js';

// A code is the i18n contract: a consumer resolves a template by code and fills
// its `{placeholders}` from the error body. That only works if every throw site
// carrying a code actually supplies the values its template names — and if all
// sites for one code agree on the key names. Neither is expressible in the type
// system, so it is checked here against the source.
//
// This is what catches a rename that updates one throw site and not its
// sibling: the review of #99 found five codes whose params keys differed by
// call site, which no unit test noticed.

const SRC = new URL('../src', import.meta.url).pathname;

function sourceFiles(dir) {
    return readdirSync(dir).flatMap((entry) => {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return path.endsWith('.ts') ? [path] : [];
    });
}

/** Reads the balanced `(`…`)` or `{`…`}` block starting at or after `from`. */
function block(text, from, open, close) {
    const start = text.indexOf(open, from);
    if (start === -1) return '';
    let depth = 1;
    let i = start + 1;
    while (i < text.length && depth > 0) {
        if (text[i] === open) depth += 1;
        else if (text[i] === close) depth -= 1;
        i += 1;
    }
    return text.slice(start, i);
}

/** Every refusal worded through `codedError(CODE, { … })`, with the keys it sends. */
function codedErrorSites() {
    return sourceFiles(SRC).flatMap((file) =>
        codedErrorCalls(file).map(({ code, params, line }) => ({
            code,
            keys: params,
            paramKeys: params,
            where: `${file.slice(SRC.length)}:${line}`,
        })),
    );
}

/** Every `new *Exception({ code, … })` in the sources, with the keys it sends. */
function throwSites() {
    const sites = [];
    for (const file of sourceFiles(SRC)) {
        const text = readFileSync(file, 'utf8');
        for (const match of text.matchAll(/new \w*Exception\(/g)) {
            const arg = block(text, match.index + 3, '(', ')');
            const code = arg.match(/code:\s*(?:\w+\.)?([A-Z][A-Z0-9_]*)/)?.[1];
            if (!code) continue;

            const keys = new Set();
            const paramsAt = arg.search(/params:\s*\{/);
            if (paramsAt !== -1) {
                for (const [, key] of block(arg, paramsAt, '{', '}').matchAll(
                    /(?<!\w)(\w+)\s*:/g,
                )) {
                    keys.add(key);
                }
                // shorthand `params: { received }` — the delimiter has to be a
                // lookahead, or a global match eats the comma between two
                // shorthand keys and only ever sees the first of them.
                for (const [, key] of block(arg, paramsAt, '{', '}').matchAll(
                    /[{,]\s*(\w+)\s*(?=[,}])/g,
                )) {
                    keys.add(key);
                }
            }
            const paramKeys = new Set(keys);
            // Top-level fields count for interpolation too: the resolver merges
            // them under params. They are per-site diagnostics though, so they
            // do not take part in the shape comparison below.
            for (const [, key] of arg.matchAll(/^[ \t]{12,}(\w+)[:,]/gm)) keys.add(key);

            const line = text.slice(0, match.index).split('\n').length;
            sites.push({ code, keys, paramKeys, where: `${file.slice(SRC.length)}:${line}` });
        }
    }
    return sites;
}

const WRITTEN_OUT = throwSites();
const THROUGH_CODED_ERROR = codedErrorSites();
const SITES = [...WRITTEN_OUT, ...THROUGH_CODED_ERROR];
const placeholders = (template) => [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

/**
 * Values that only some places refusing with a code know, for whoever reads the
 * answer: which tenant, since when, which contract. No sentence names them, or
 * the places without them would fail the check of the placeholders.
 */
const KNOWN_ONLY_IN_PLACES = {
    NO_SUBSCRIPTION: ['tenantId'],
    SUBSCRIPTION_ENDED: ['canceledEffectiveAt'],
    SUBSCRIPTION_CONTRACT_CHANGED: ['contractId', 'status'],
};

describe('error params contract', () => {
    test('the sources contain coded throw sites at all', () => {
        for (const [how, sites] of Object.entries({ WRITTEN_OUT, THROUGH_CODED_ERROR })) {
            assert.ok(sites.length > 50, `only found ${sites.length} ${how} — parser broken?`);
        }
    });

    test('a refusal worded through codedError is read with every value it carries', () => {
        const read = (source) =>
            codedErrorCallsIn(source).map(({ code, params }) => [code, [...params]]);

        assert.deepEqual(read('throw new X(codedError(C.OTP_INVALID));'), [['OTP_INVALID', []]]);
        assert.deepEqual(
            read("const p = { a }; f(codedError(late ? C.X : 'Y', { ...p, b: 1 }, ['b']));"),
            [
                ['X', ['a', 'b']],
                ['Y', ['a', 'b']],
            ],
        );
        assert.deepEqual(read('f(codedError(C.X, one ? { a, b } : { a, c }));'), [['X', ['a']]]);
        // Handed in by a caller: nothing in this file says what it carries.
        assert.deepEqual(read('function g(code, params) { f(codedError(code, params)); }'), []);
    });

    test('every throw site supplies the placeholders its message template names', () => {
        const gaps = [];
        for (const site of SITES) {
            const template = ERROR_MESSAGES_EN[site.code];
            if (!template) continue; // covered by the catalogue completeness test
            const missing = placeholders(template).filter((name) => !site.keys.has(name));
            if (missing.length)
                gaps.push(`${site.where} (${site.code}) misses ${missing.join(', ')}`);
        }
        assert.deepEqual(gaps, [], `\n  ${gaps.join('\n  ')}\n`);
    });

    // Compares `params` only. Top-level fields are per-site diagnostics and
    // legitimately differ — `validUntil` on one expiry branch, `offers` on the
    // upsell 403, `valid` where a guard mirrors a preview result. What must not
    // differ is the name a code gives the same value, because that is what a
    // consumer's translation interpolates.
    test('all throw sites for one code agree on their params key names', () => {
        const byCode = new Map();
        for (const site of SITES) {
            const extra = KNOWN_ONLY_IN_PLACES[site.code] ?? [];
            const shape = [...site.paramKeys]
                .filter((name) => !extra.includes(name))
                .sort()
                .join(',');
            if (!byCode.has(site.code)) byCode.set(site.code, new Map());
            byCode.get(site.code).set(shape, site.where);
        }
        const divergent = [...byCode]
            .filter(([, shapes]) => shapes.size > 1)
            .map(
                ([code, shapes]) =>
                    `${code}: ${[...shapes].map(([shape, where]) => `{${shape}} at ${where}`).join(' vs ')}`,
            );
        assert.deepEqual(divergent, [], `\n  ${divergent.join('\n  ')}\n`);
    });
});
