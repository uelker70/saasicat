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
            'BUNDLE_VERSION_DISCARD_NOT_IMPLEMENTED',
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

const NAMES_THE_SNAPSHOT = keptBecause(SNAPSHOT, [
    ...codes(
        'STRICT_MODE_VIOLATIONS',
        'QUOTA_NOT_IN_DISCOVERY_SNAPSHOT',
        'DISCOVERY_NOT_INITIALIZED',
    ),
    'plans.page.errorStrictModeFallback',
]);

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
                ...keptBecause(VERB, ['plans.page.subtitle', 'bundles.create.subtitle']),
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
