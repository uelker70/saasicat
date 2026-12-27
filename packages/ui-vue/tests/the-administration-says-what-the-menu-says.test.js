// The menu names a thing once — an add-on, a feature, the pricing page — and
// every sentence of the administration says that name. The names of the code
// (`bundle`, discovery, reconciliation) stay in the code: an operator who reads
// them beside the menu's cannot tell that both mean one thing. The words of the
// trade that built it — draft, diff, seed, strict mode — stay there as well.
//
// What is read is the catalog of every built-in language, the platform's own
// sentences for a refusal included. Where the menu has a word for the thing, it
// is not written here but read off the menu (`page`), so a page that is renamed
// changes the advice with it; for everything else the entry names it (`say`).
//
// A sentence that keeps an old word is named below with its reason. A reason
// ends with the sentence: an entry that covers nothing any more fails, so the
// list cannot outlive what it excuses. A sentence that says an old word without
// such a reason is reworded, not listed.
//
// Not read: text an application or a server hands in, and text written into a
// template or a script. The latter follows no language, which is wrong whatever
// word it says (`SC-LANG-005`).

// @requirement SC-READ-008 — There is one way to do each thing, not two right answers

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SA_LOCALES, SA_MESSAGES } from '../dist/index.js';
import { retiredNameIn, sentencesOf } from './support/catalogue-sentences.mjs';

const CODE_NAME = 'names a type, a method or a parameter of the API, spelled as the code spells it';
const COMMAND = 'names a command of the command line, spelled as it is typed';
const ROLE_NAME = 'names the role as the server and the account carry it';
const VERB = 'the verb: to put several things together';
const RUNNING_TENANT = 'a tenant that has not been deleted, not a version on sale';
const REAL_OPERATION = 'the operation that serves customers, not a version on sale';
const LIVES_IN = 'the verb: where something is kept';
const READ_ONLY = 'the state itself: it can be read and not changed';

/** Entries of the exceptions: every key kept for one reason. */
const keptBecause = (reason, keys) => Object.fromEntries(keys.map((key) => [key, reason]));
const codes = (...names) => names.map((name) => `errors.codes.${name}`);

const NAMES_BOTH_PARAMETERS = keptBecause(CODE_NAME, codes('BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS'));
const NAMES_THE_ROLE = keptBecause(ROLE_NAME, [
    'shell.header.roleBadge',
    'shell.setup.errorEmailExists',
]);

/**
 * The retired names by language. `page` is the menu's entry whose name replaces
 * them, `say` the word that does where the menu has none. `spellings` and
 * `words` are what `retiredNameIn` reads.
 */
const RETIRED_NAMES = {
    de: [
        { page: 'bundles', spellings: ['bundle'], kept: NAMES_BOTH_PARAMETERS },
        { page: 'bundles', spellings: ['add on', 'addon'] },
        { page: 'discovery', spellings: ['feature', 'discovery'] },
        {
            page: 'marketingCatalog',
            spellings: [
                'marketing catalog',
                'marketing katalog',
                'marketingkatalog',
                'public catalog',
                'public katalog',
            ],
        },
        { page: 'reconciliation', spellings: ['abgleich', 'abgeglichen'] },
        { page: 'audit', spellings: ['audit log', 'auditlog', 'audit trail', 'audittrail'] },
        { say: 'Kontingent', spellings: ['quota', 'quote'] },
        { say: 'veröffentlichen', spellings: ['publish'] },
        { say: 'Entwurf', spellings: ['draft'] },
        { say: 'Änderungsnotiz', spellings: ['change note', 'changenote'] },
        { say: 'Preise', spellings: ['pricing'] },
        { say: 'Bezeichnung', words: ['label', 'labels'] },
        { say: 'Schlüssel', words: ['key', 'keys', 'bundlekey'] },
        { say: 'im Verkauf', words: ['live'] },
        { say: 'Gültig ab, Gültig bis', spellings: ['validfrom', 'validuntil'] },
        { say: 'endet, sobald die nächste Version gilt', spellings: ['sukzession'] },
        { say: 'Änderungen, Vergleich', words: ['diff'] },
        { say: 'nimmt etwas weg oder wird teurer', spellings: ['regressiv'] },
        { say: 'Hinweis der Prüfung', spellings: ['strict mode'] },
        { say: 'abgelöst', spellings: ['superseded'] },
        {
            say: 'löschen, und was bleibt',
            spellings: ['soft delete', 'soft lösch', 'soft gelösch'],
        },
        {
            say: 'Mandant',
            words: ['tenant', 'tenants'],
            kept: keptBecause(COMMAND, [
                'tenants.detail.deletion.reasons.commercial-record-lost',
                'tenants.detail.deletion.commercialRecordLostNoStore',
            ]),
        },
        {
            say: 'was gilt und warum',
            spellings: ['backend', 'snapshot', 'deploy'],
            words: ['seed', 'spec', 'read only'],
        },
        {
            say: 'Abonnement, Einlösung',
            spellings: ['subscription', 'redemption'],
            kept: {
                ...NAMES_BOTH_PARAMETERS,
                ...keptBecause(CODE_NAME, codes('SUBSCRIPTION_PK_MISSING')),
            },
        },
        { say: 'Abrechnungszeitraum', spellings: ['periode'] },
        { say: 'Zahlungsanbieter', spellings: ['gateway', 'zahlungsdienst'] },
        {
            say: 'Code aus der Authenticator-App, zweiter Faktor',
            spellings: ['totp'],
            words: ['mfa'],
        },
        {
            say: 'Administrator der Plattform',
            spellings: ['superadmin', 'super admin'],
            kept: NAMES_THE_ROLE,
        },
        { say: 'Benutzer', words: ['user', 'users'] },
        { say: 'Anmeldung', words: ['login', 'logins'] },
        { say: 'Konto', words: ['account', 'accounts'] },
        { say: 'Testphase', words: ['trial', 'trials'] },
        { say: 'Baustein', spellings: ['capabilit', 'orphan'] },
        { say: 'Kurzname', words: ['slug', 'slugs'] },
        // The administration says “Sie”. A capital form is the same word at the head of a sentence.
        {
            say: 'Sie, Ihnen, Ihr',
            words: (
                'du dich dir dein deine deinem deinen deiner deines euch euer eure ' +
                'kannst willst musst hast bist beende wähle lege trage prüfe speichere verwirf'
            ).split(' '),
        },
    ],
    en: [
        {
            page: 'bundles',
            spellings: ['bundle'],
            kept: { ...NAMES_BOTH_PARAMETERS, ...keptBecause(VERB, ['plans.page.subtitle']) },
        },
        { page: 'discovery', spellings: ['discovery'] },
        { page: 'marketingCatalog', spellings: ['marketing catalog', 'public catalog'] },
        { page: 'reconciliation', spellings: ['reconciliation', 'reconcile', 'reconciling'] },
        { page: 'audit', spellings: ['audit trail'] },
        { say: '“Valid from”, “Valid until”', spellings: ['validfrom', 'validuntil'] },
        { say: 'it ends once the next version applies', words: ['succession'] },
        { say: 'it takes something away or costs more', spellings: ['regressive'] },
        { say: 'a hint from the check', spellings: ['strict mode'] },
        { say: 'delete, and what remains', spellings: ['soft delete'] },
        {
            say: 'on sale',
            words: ['live'],
            kept: {
                ...keptBecause(RUNNING_TENANT, [
                    ...codes(
                        'SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE',
                        'SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE',
                        'SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT',
                        'SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT',
                    ),
                    'subscribers.join.searchHint',
                    'subscribers.join.noCandidates',
                ]),
                ...keptBecause(REAL_OPERATION, ['shell.header.productionWarning']),
                ...keptBecause(LIVES_IN, ['settings.applied.readOnly']),
            },
        },
        {
            say: 'what applies and why',
            spellings: ['backend', 'snapshot'],
            words: ['seed', 'spec'],
        },
        {
            say: 'what cannot be changed and why',
            words: ['read only'],
            kept: keptBecause(READ_ONLY, ['tenants.list.readOnly', 'settings.applied.readOnly']),
        },
        {
            say: 'code from the authenticator app, second factor',
            spellings: ['totp'],
            words: ['mfa'],
        },
        {
            say: 'platform administrator',
            spellings: ['superadmin', 'super admin'],
            kept: NAMES_THE_ROLE,
        },
    ],
};

/** What to say instead of an entry's names; an entry that leaves it open, or says it twice, fails. */
function adviceOf({ page, say, spellings = [], words = [] }, catalog) {
    const names = [...spellings, ...words].join(', ');
    assert.ok(
        (page === undefined) !== (say === undefined),
        `the entry for “${names}” needs either a page of the menu or a word to say`,
    );
    const word = page === undefined ? say : catalog.nav.pages[page];
    assert.ok(word, `the menu has no page “${page}” to name instead of “${names}”`);
    return page === undefined ? `say: ${word}` : `the menu calls it “${word}”`;
}

/** What `catalog` still calls by a retired name, and the exceptions nothing needs. */
function check(catalog, retiredNames) {
    const sentences = sentencesOf(catalog);
    const wrong = [];
    const unneeded = [];
    for (const entry of retiredNames) {
        const { kept = {} } = entry;
        const advice = adviceOf(entry, catalog);
        const needed = new Set();
        for (const [key, sentence] of sentences) {
            const said = retiredNameIn(sentence, entry);
            if (said === undefined) continue;
            if (Object.hasOwn(kept, key)) needed.add(key);
            else wrong.push(`${key} says “${said}”: “${sentence}” — ${advice}`);
        }
        for (const [key, reason] of Object.entries(kept)) {
            if (!needed.has(key)) unneeded.push(`${key}, kept where ${advice}: ${reason}`);
        }
    }
    return { wrong, unneeded };
}

describe('the sentences of the administration', () => {
    test('every built-in language has its retired names', () => {
        assert.deepEqual(Object.keys(RETIRED_NAMES).sort(), [...SA_LOCALES].sort());
    });

    for (const [locale, retiredNames] of Object.entries(RETIRED_NAMES)) {
        test(`${locale}: no sentence says a retired name`, () => {
            const { wrong } = check(SA_MESSAGES[locale], retiredNames);
            assert.equal(wrong.length, 0, `\n${wrong.join('\n')}\n`);
        });

        test(`${locale}: every exception still covers a sentence`, () => {
            const { unneeded } = check(SA_MESSAGES[locale], retiredNames);
            assert.equal(unneeded.length, 0, `take these out:\n${unneeded.join('\n')}\n`);
        });
    }

    for (const text of [
        'Draft-Version',
        'Diesen Draft verwerfen',
        'Strict-Mode-Check',
        'validFrom',
        'Ankündigen kannst du trotzdem.',
        'Beende zuerst den Verkauf.',
        'Deine Änderungen',
        'Den MFA-Code eingeben',
        'Der SUPER_ADMIN meldet sich an',
        'Die laufende Periode',
        'Soft-gelöschte Zusatzpakete anzeigen',
        'Eine Version soft löschen',
    ]) {
        test(`German finds “${text}”`, () => {
            const catalog = { nav: SA_MESSAGES.de.nav, page: { text } };
            assert.notDeepEqual(check(catalog, RETIRED_NAMES.de).wrong, []);
        });
    }

    for (const text of [
        'Der Entwurf',
        'Das Kontingent {quota}',
        'Lebendig',
        'Die Differenz im Vergleich',
        'Special, Keycloak, Keyboard',
        'Beenden Sie zuerst den Verkauf.',
    ]) {
        test(`German leaves “${text}”`, () => {
            const catalog = { nav: SA_MESSAGES.de.nav, page: { text } };
            assert.deepEqual(check(catalog, RETIRED_NAMES.de).wrong, []);
        });
    }
});

describe('what the check finds', () => {
    const nav = { pages: { audit: 'Audit log', bundles: 'Add-ons' } };
    const retired = [
        { page: 'bundles', spellings: ['bundle'] },
        { page: 'audit', spellings: ['audit trail'] },
        { say: 'comparison', words: ['diff', 'side by side'] },
    ];
    const wrongIn = (text, names = retired) => check({ nav, page: { text } }, names).wrong;

    for (const text of [
        'Bundles',
        'New bundle-version',
        'BundleVersion',
        'The Audit-Trail',
        'Diff',
        'Show the diff.',
        'Side-by-side view',
    ]) {
        test(`“${text}”`, () => assert.equal(wrongIn(text).length, 1));
    }

    for (const text of [
        'Add-on {bundleKey}',
        'Audit log',
        'An audit. Its trail',
        'The difference',
        '{diff}',
        'Outside by sideways',
        '',
    ]) {
        test(`not “${text}”`, () => assert.deepEqual(wrongIn(text), []));
    }

    test('it names the key, the sentence and the menu’s word', () => {
        assert.deepEqual(wrongIn('Delete bundle?'), [
            'page.text says “bundle”: “Delete bundle?” — the menu calls it “Add-ons”',
        ]);
    });

    test('it names the word to say where the menu has none', () => {
        assert.deepEqual(wrongIn('Diff'), ['page.text says “diff”: “Diff” — say: comparison']);
    });

    for (const [what, entry] of [
        ['neither a page nor a word to say', { spellings: ['bundle'] }],
        ['both a page and a word to say', { page: 'bundles', say: 'Add-ons', words: ['bundle'] }],
        ['a page the menu does not have', { page: 'gone', spellings: ['bundle'] }],
    ]) {
        test(`an entry with ${what} fails`, () => {
            assert.throws(() => wrongIn('Add-ons', [entry]), /“bundle”/);
        });
    }

    test('an exception holds for its own word only', () => {
        const kept = [{ ...retired[0], kept: { 'page.text': VERB } }, retired[1]];
        const { wrong, unneeded } = check({ nav, page: { text: 'Bundle the audit trail' } }, kept);
        assert.equal(wrong.length, 1);
        assert.match(wrong[0], /says “audit trail”/);
        assert.deepEqual(unneeded, []);
    });

    test('an exception without its word is reported', () => {
        const kept = [{ ...retired[0], kept: { 'page.text': VERB, 'page.gone': VERB } }];
        assert.equal(check({ nav, page: { text: 'Add-ons' } }, kept).unneeded.length, 2);
    });

    test('a leaf that is not text fails instead of being passed over', () => {
        assert.throws(() => check({ nav, page: { text: () => 'Bundles' } }, retired), /page\.text/);
    });
});
