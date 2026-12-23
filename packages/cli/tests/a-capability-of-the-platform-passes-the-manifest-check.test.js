// An application announces the platform's capabilities in its manifest under the
// keys `@saasicat/core` exports, and `manifest check` judges those keys. A form
// the check refuses would be an error about a key the application never chose.

// @requirement SC-ADM-070 — The manifest check accepts every capability the platform names

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '@saasicat/core';
import { DEFAULT_MANIFEST_CHECKS } from '../dist/index.js';

/** Every capability the platform names, as its exports name it. */
const PLATFORM_CAPABILITIES = Object.entries(core).filter(([name]) => name.endsWith('_CAPABILITY'));

function check(id) {
    const found = DEFAULT_MANIFEST_CHECKS.find((candidate) => candidate.id === id);
    assert.ok(found, `the manifest check ${id} exists`);
    return found;
}

/** The two checks that judge a key by the same form, each on a manifest naming only that key. */
const JUDGED_ALIKE = [
    [
        'a capability',
        (key) => check('manifest.capabilities-pattern').run({ capabilities: { [key]: true } }),
    ],
    [
        'the key of a tenant action',
        (key) =>
            check('manifest.tenant-action-keys').run({
                tenants: { actions: [{ actionKey: key }] },
            }),
    ],
];

const ACCEPTED = [
    ['two words', 'tenants.read'],
    ['three words', 'mosque.zakat.read'],
    ['camel case', 'planVersions.forceRetire'],
    ['an underscore', 'tax_office.read'],
    ['a hyphen in the last word', 'invoices.write-off'],
    ['a hyphen in the first word', 'write-offs.read'],
    ['several hyphens in one word', 'invoices.pay-by-link'],
];

const REFUSED = [
    ['a word that begins with a hyphen', 'invoices.-off'],
    ['a word that ends with a hyphen', 'invoices.write-'],
    ['a hyphen before the dot', 'invoices-.read'],
    ['two hyphens in a row', 'invoices.write--off'],
    ['a capital at the beginning', 'Invoices.read'],
    ['a capital at the beginning of the second word', 'invoices.Read'],
    ['no dot', 'write-off'],
    ['a dot at the end', 'invoices.'],
    ['two dots in a row', 'invoices..read'],
    ['a colon', 'invoices:read'],
    ['nothing', ''],
];

test('the platform exports capabilities to hold against the check', () => {
    assert.notEqual(PLATFORM_CAPABILITIES.length, 0);
});

for (const [name, key] of PLATFORM_CAPABILITIES) {
    test(`${name} passes the manifest check`, () => {
        const result = check('manifest.capabilities-pattern').run({
            capabilities: { [key]: true },
        });
        assert.equal(result.severity, 'ok', `${key}: ${result.message}`);
    });
}

for (const [what, judge] of JUDGED_ALIKE) {
    describe(`the form of ${what}`, () => {
        for (const [why, key] of ACCEPTED) {
            test(`accepts ${why}`, () => assert.equal(judge(key).severity, 'ok', key));
        }
        for (const [why, key] of REFUSED) {
            test(`refuses ${why}, and names it`, () => {
                const result = judge(key);
                assert.equal(result.severity, 'error', key);
                assert.deepEqual(result.paths, [key]);
            });
        }
    });
}

// A form that could split one key in more than one way would need hours for
// these; one that cannot answers in milliseconds, so the bound is generous.
test('a key of any length is judged in time that grows with its length', () => {
    const LENGTH = 200_000;
    const started = performance.now();
    for (const part of ['a', 'a-', 'a.', '_', 'a-a.']) {
        const key = `a${part.repeat(LENGTH)}!`;
        const result = check('manifest.capabilities-pattern').run({
            capabilities: { [key]: true },
        });
        assert.equal(result.severity, 'error', `a${part}…!`);
    }
    assert.ok(performance.now() - started < 5_000);
});
