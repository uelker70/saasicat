// The menu names a thing once — an add-on, a feature, the pricing page — and
// every sentence of the administration says that name. The names of the code
// (`bundle`, discovery, reconciliation) stay in the code: an operator who reads
// them beside the menu's cannot tell that both mean one thing.
//
// What is read is the catalog of every built-in language, the platform's own
// sentences for a refusal included. The word to say instead is not written here
// but read off the menu, so a page that is renamed changes the advice with it.
//
// A sentence that keeps an old word is named below with its reason. A reason
// ends with the sentence: an entry that covers nothing any more fails, so the
// list cannot outlive what it excuses.
//
// The second half asks a chapter of the catalog for the words of the trade that
// built it — draft, diff, seed, strict mode. A chapter is held to it from the
// moment it is named in `IN_PLAIN_WORDS`, a refusal once its code begins as
// `REFUSALS_IN_PLAIN_WORDS` says.
//
// Not read: text an application or a server hands in, and text written into a
// template or a script. The latter follows no language, which is wrong whatever
// word it says (`SC-LANG-005`).

// @requirement SC-READ-008 — There is one way to do each thing, not two right answers

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SA_LOCALES, SA_MESSAGES } from '../dist/index.js';

const CODE_NAME = 'names a type, a method or a parameter of the API, spelled as the code spells it';
const TENANT_READS = 'refuses or annotates a booking or a checkout; the tenant reads it';
const SNAPSHOT = 'names the discovery snapshot, as the API and its documentation do';
const SELLING_LINE =
    'a line an offer is advertised with: a quota or free text as often as a feature';
const VERB = 'the verb: to put several things together';

/** Entries of the exceptions: every key kept for one reason. */
const keptBecause = (reason, keys) => Object.fromEntries(keys.map((key) => [key, reason]));
const codes = (...names) => names.map((name) => `errors.codes.${name}`);

const REFUSALS_THAT_SAY_BUNDLE = {
    ...keptBecause(
        CODE_NAME,
        codes(
            'SUBSCRIPTION_BUNDLE_NOT_CANCELLED',
            'SUBSCRIPTION_BUNDLE_NOT_FOUND',
            'BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS',
        ),
    ),
    ...keptBecause(
        TENANT_READS,
        codes(
            'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            'BUNDLE_CYCLE_EXCEEDS_PLAN',
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
            'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN',
            'BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE',
            'SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE',
            'REDUNDANT_FEATURES',
            'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
            'CHECKOUT_OFFER_BUNDLE_LINE_ITEMS_REQUIRED',
            'CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE',
            'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED',
            'CHECKOUT_OFFER_BUNDLE_NOT_OFFERED',
        ),
    ),
};

const NAMES_THE_SNAPSHOT = keptBecause(
    SNAPSHOT,
    codes('QUOTA_NOT_IN_DISCOVERY_SNAPSHOT', 'DISCOVERY_NOT_INITIALIZED'),
);

/**
 * The retired names by language. `page` is the menu's entry whose name replaces
 * them. A spelling is lower-case with one space where the text has anything
 * between two words, and it is found inside a longer word too, so an inflection
 * and a compound are covered by their stem.
 */
const RETIRED_NAMES = {
    de: [
        { page: 'bundles', spellings: ['bundle'], kept: REFUSALS_THAT_SAY_BUNDLE },
        {
            page: 'bundles',
            spellings: ['add on', 'addon'],
            kept: keptBecause(
                TENANT_READS,
                codes(
                    'BUNDLE_VERSION_NOT_PUBLISHED',
                    'BUNDLE_VERSION_SUPERSEDED',
                    'BUNDLE_VERSION_NOT_YET_ON_SALE',
                    'BUNDLE_DELETED',
                    'BUNDLE_ALREADY_SUBSCRIBED',
                    'BUNDLE_NOT_SELF_SERVICE',
                    'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED',
                    'BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED',
                    'FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN',
                    'ADD_ON_ENDS_WITH_CHANGE',
                    'ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT',
                    'ONBOARDING_ADD_ON_RUNS_ON',
                    'ONBOARDING_ADD_ONS_NOT_AVAILABLE',
                    'ONBOARDING_ADD_ON_MOVED_MEANWHILE',
                    'CHECKOUT_OFFER_CONTRACT_IN_FORCE',
                    'CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION',
                ),
            ),
        },
        {
            page: 'discovery',
            spellings: ['feature'],
            kept: {
                ...keptBecause(
                    TENANT_READS,
                    codes('CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED', 'FEATURE_NOT_LICENSED'),
                ),
                ...keptBecause(SELLING_LINE, [
                    'marketing.topFeatures',
                    'marketing.preview.noTopFeatures',
                    'marketing.admin.expandTitle',
                    'marketing.admin.topFeaturesEmpty',
                    'marketing.admin.addSuggestionTitle',
                ]),
                'marketing.admin.featured': 'the badge of a plan the pricing page puts forward',
            },
        },
        { page: 'discovery', spellings: ['discovery'], kept: NAMES_THE_SNAPSHOT },
        {
            page: 'marketingCatalog',
            spellings: [
                'marketing catalog',
                'marketing katalog',
                'marketingkatalog',
                'public catalog',
                'public katalog',
            ],
            kept: {},
        },
        { page: 'reconciliation', spellings: ['abgleich', 'abgeglichen'], kept: {} },
        {
            page: 'audit',
            spellings: ['audit log', 'auditlog', 'audit trail', 'audittrail'],
            kept: {},
        },
    ],
    en: [
        {
            page: 'bundles',
            spellings: ['bundle'],
            kept: {
                ...REFUSALS_THAT_SAY_BUNDLE,
                ...keptBecause(
                    TENANT_READS,
                    codes(
                        'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED',
                        'SUBSCRIPTION_BUNDLE_VERSION_MOVED',
                    ),
                ),
                ...keptBecause(VERB, ['plans.page.subtitle']),
            },
        },
        { page: 'discovery', spellings: ['discovery'], kept: NAMES_THE_SNAPSHOT },
        {
            page: 'marketingCatalog',
            spellings: ['marketing catalog', 'public catalog'],
            kept: {},
        },
        {
            page: 'reconciliation',
            spellings: ['reconciliation', 'reconcile', 'reconciling'],
            kept: {},
        },
        { page: 'audit', spellings: ['audit trail'], kept: {} },
    ],
};

/**
 * Every sentence of a catalog as `[key, text]`. A leaf of any other kind fails:
 * skipped, a sentence built by a function would leave the check unnoticed.
 */
function sentencesOf(tree, prefix = '') {
    return Object.entries(tree).flatMap(([name, value]) => {
        const key = `${prefix}${name}`;
        if (typeof value === 'string') return [[key, value]];
        assert.ok(
            typeof value === 'object' && value !== null,
            `${key} is a ${typeof value}, which this check cannot read as a sentence`,
        );
        return sentencesOf(value, `${key}.`);
    });
}

/** The words of a sentence, one space between them, without its placeholders. */
function wordsOf(sentence) {
    return sentence
        .replace(/\{\w+\}/g, ' ')
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .join(' ');
}

/** What `catalog` still calls by a retired name, and the exceptions nothing needs. */
function check(catalog, retiredNames) {
    const sentences = sentencesOf(catalog);
    const wrong = [];
    const unneeded = [];
    for (const { page, spellings, kept } of retiredNames) {
        const hits = sentences.flatMap(([key, sentence]) => {
            const said = spellings.find((spelling) => wordsOf(sentence).includes(spelling));
            return said ? [[key, sentence, said]] : [];
        });
        const hitKeys = new Set(hits.map(([key]) => key));
        for (const [key, sentence, said] of hits) {
            if (Object.hasOwn(kept, key)) continue;
            wrong.push(
                `${key} says “${said}”: “${sentence}” — the menu calls it ` +
                    `“${catalog.nav.pages[page]}”`,
            );
        }
        for (const [key, reason] of Object.entries(kept)) {
            if (!hitKeys.has(key)) unneeded.push(`${key}, kept for “${spellings[0]}”: ${reason}`);
        }
    }
    return { wrong, unneeded };
}

/** The chapters of the catalog that say what they mean without the builders' words. */
const IN_PLAIN_WORDS = [
    'bundles',
    'plans',
    'planDetail',
    'planEditor',
    'planVersions',
    'versionDraft',
];

/**
 * The refusals of a plan or an add-on, which the platform words in the core.
 * The rest of its sentences belong to pages that are not held to this yet.
 */
const REFUSALS_IN_PLAIN_WORDS = ['PLAN_', 'BUNDLE_', 'STRICT_MODE_VIOLATIONS'];

/** The refusals of a catalog whose code starts with one of `prefixes`. */
const refusalsOf = (catalog, prefixes) =>
    Object.fromEntries(
        Object.entries(catalog.errors.codes).filter(([code]) =>
            prefixes.some((prefix) => code.startsWith(prefix)),
        ),
    );

/** Every sentence held to plain words: the chapters, and the refusals beside them. */
const heldToPlainWords = (catalog) => [
    ...IN_PLAIN_WORDS.flatMap((chapter) => sentencesOf(catalog[chapter], `${chapter}.`)),
    ...sentencesOf(refusalsOf(catalog, REFUSALS_IN_PLAIN_WORDS), 'errors.codes.'),
];

/**
 * The builders' words by language, each with what to say instead. A spelling is
 * written as `wordsOf` leaves it and found only as a whole word, so “Keyboard”
 * holds no key; an inflection is spelled out.
 */
const BUILDERS_WORDS = {
    de: [
        { say: 'veröffentlichen', spellings: ['publish', 'publishen', 'published', 'gepublisht'] },
        { say: 'Entwurf', spellings: ['draft', 'drafts'] },
        { say: 'Änderungsnotiz', spellings: ['change note', 'changenote'] },
        { say: 'Preise', spellings: ['pricing'] },
        { say: 'Kontingent', spellings: ['quota', 'quotas'] },
        { say: 'Bezeichnung', spellings: ['label', 'labels'] },
        { say: 'Schlüssel', spellings: ['key', 'keys', 'bundlekey'] },
        { say: 'im Verkauf', spellings: ['live'] },
        { say: 'Gültig ab, Gültig bis', spellings: ['validfrom', 'validuntil'] },
        { say: 'endet, sobald die nächste Version gilt', spellings: ['sukzession'] },
        { say: 'Änderungen', spellings: ['diff'] },
        {
            say: 'nimmt etwas weg oder wird teurer',
            spellings: ['regressiv', 'regressive', 'regressiven'],
        },
        { say: 'Hinweis der Prüfung', spellings: ['strict mode'] },
        { say: 'abgelöst', spellings: ['superseded'] },
        { say: 'Mandant', spellings: ['tenant', 'tenants'] },
        { say: 'löschen, und was bleibt', spellings: ['soft löschen', 'soft delete'] },
        { say: 'was gilt und warum', spellings: ['seed', 'spec', 'backend', 'read only'] },
        // The administration says “Sie”. A capital form is the same word at the head of a sentence.
        {
            say: 'Sie, Ihnen, Ihr',
            spellings: (
                'du dich dir dein deine deinem deinen deiner deines euch euer eure ' +
                'kannst willst musst hast bist beende wähle lege trage prüfe speichere verwirf'
            ).split(' '),
        },
    ],
    en: [
        { say: '“Valid from”, “Valid until”', spellings: ['validfrom', 'validuntil'] },
        { say: 'it ends once the next version applies', spellings: ['succession'] },
        { say: 'it takes something away or costs more', spellings: ['regressive'] },
        { say: 'a hint from the check', spellings: ['strict mode'] },
        { say: 'delete, and what remains', spellings: ['soft delete', 'soft deleted'] },
        { say: 'on sale', spellings: ['live'] },
        { say: 'what applies and why', spellings: ['seed', 'spec', 'backend', 'read only'] },
    ],
};

/** Sentences that need a builder's word: `chapter.key` with the reason, per language. */
const KEPT_WORDS = { de: {}, en: {} };

/** The builders' words in sentences held to plain ones, and the exceptions nothing needs. */
function buildersWordsIn(sentences, vocabulary, kept) {
    const wrong = [];
    const needed = new Set();
    for (const [key, sentence] of sentences) {
        const words = ` ${wordsOf(sentence).trim()} `;
        for (const { say, spellings } of vocabulary) {
            const said = spellings.find((spelling) => words.includes(` ${spelling} `));
            if (!said) continue;
            if (Object.hasOwn(kept, key)) needed.add(key);
            else wrong.push(`${key} says “${said}”: “${sentence}” — say: ${say}`);
        }
    }
    return { wrong, unneeded: Object.keys(kept).filter((key) => !needed.has(key)) };
}

describe('the chapters in plain words', () => {
    test('every built-in language has its builders’ words, and every chapter is there', () => {
        assert.deepEqual(Object.keys(BUILDERS_WORDS).sort(), [...SA_LOCALES].sort());
        for (const locale of SA_LOCALES) {
            for (const chapter of IN_PLAIN_WORDS) {
                assert.ok(SA_MESSAGES[locale][chapter], `${locale} has no chapter ${chapter}`);
            }
            for (const prefix of REFUSALS_IN_PLAIN_WORDS) {
                const refusals = refusalsOf(SA_MESSAGES[locale], [prefix]);
                assert.ok(Object.keys(refusals).length > 0, `${locale} has no refusal ${prefix}`);
            }
        }
    });

    for (const [locale, vocabulary] of Object.entries(BUILDERS_WORDS)) {
        test(`${locale}: none says a builder’s word`, () => {
            const { wrong, unneeded } = buildersWordsIn(
                heldToPlainWords(SA_MESSAGES[locale]),
                vocabulary,
                KEPT_WORDS[locale],
            );
            assert.equal(wrong.length, 0, `\n${wrong.join('\n')}\n`);
            assert.deepEqual(unneeded, [], 'exceptions no sentence needs any more');
        });
    }

    const found = (text, kept = {}) =>
        buildersWordsIn([['page.text', text]], BUILDERS_WORDS.de, kept);

    for (const text of [
        'Draft-Version',
        'Diesen Draft verwerfen',
        'Strict-Mode-Check',
        'validFrom',
        'Ankündigen kannst du trotzdem.',
        'Beende zuerst den Verkauf.',
        'Deine Änderungen',
    ]) {
        test(`finds “${text}”`, () => assert.equal(found(text).wrong.length > 0, true));
    }

    for (const text of [
        'Der Entwurf',
        'Das Kontingent {quota}',
        'Lebendig',
        'Keyboard',
        'Beenden Sie zuerst den Verkauf.',
    ]) {
        test(`leaves “${text}”`, () => assert.deepEqual(found(text).wrong, []));
    }

    test('an exception is kept while its sentence needs it, and reported afterwards', () => {
        const kept = { 'page.text': 'an example' };
        assert.deepEqual(found('Der Draft', kept), { wrong: [], unneeded: [] });
        assert.deepEqual(found('Der Entwurf', kept).unneeded, ['page.text']);
    });
});

describe('the sentences of the administration', () => {
    test('every built-in language has its retired names', () => {
        assert.deepEqual(Object.keys(RETIRED_NAMES).sort(), [...SA_LOCALES].sort());
    });

    for (const [locale, retiredNames] of Object.entries(RETIRED_NAMES)) {
        test(`${locale}: no sentence says a name the menu has retired`, () => {
            const { wrong } = check(SA_MESSAGES[locale], retiredNames);
            assert.equal(wrong.length, 0, `\n${wrong.join('\n')}\n`);
        });

        test(`${locale}: every exception still covers a sentence`, () => {
            const { unneeded } = check(SA_MESSAGES[locale], retiredNames);
            assert.equal(unneeded.length, 0, `take these out:\n${unneeded.join('\n')}\n`);
        });
    }
});

describe('what the check finds', () => {
    const nav = { pages: { audit: 'Audit log', bundles: 'Add-ons' } };
    const retired = [
        { page: 'bundles', spellings: ['bundle'], kept: {} },
        { page: 'audit', spellings: ['audit trail'], kept: {} },
    ];
    const wrongIn = (text) => check({ nav, page: { text } }, retired).wrong;

    for (const text of ['Bundles', 'New bundle-version', 'BundleVersion', 'The Audit-Trail']) {
        test(`“${text}”`, () => assert.equal(wrongIn(text).length, 1));
    }

    for (const text of ['Add-on {bundleKey}', 'Audit log', 'An audit. Its trail', '']) {
        test(`not “${text}”`, () => assert.deepEqual(wrongIn(text), []));
    }

    test('it names the key, the sentence and the menu’s word', () => {
        assert.deepEqual(wrongIn('Delete bundle?'), [
            'page.text says “bundle”: “Delete bundle?” — the menu calls it “Add-ons”',
        ]);
    });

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
