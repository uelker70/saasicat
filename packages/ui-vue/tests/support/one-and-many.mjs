// Whether a sentence that names a number reads right for one as well as for
// many: “1 dieser Abonnements werden …” does not.
//
// Read are the words behind the number, up to where the phrase ends. A sentence
// passes that puts its number last (“Subscriptions reached: {count}”), or before
// nothing but words that are the same for one and for many (“{count} not due
// yet”). Those words are listed below, so a new one is a decision somebody
// takes; where a word changes, the sentence is turned round, or gets a second
// one for a single thing: a key ending in `One` beside the one for several,
// `noticeMany` or `trial`, which the page picks between.
//
// Every placeholder is read as a number unless `NEVER_A_COUNT` names it, so a
// sentence with a new one fails until it reads right with 1, or until somebody
// says what else the name stands for.
//
// What it does not see:
//
// - a number the page puts before a text of its own. The text names no
//   placeholder, so nothing in the catalogue tells that a number stands before
//   it: `summaryFeatureMany`, `summaryQuotaMany` and `summaryPlanCompat` of the
//   dialog that creates an add-on, `overlapMany` of its editor, `capabilityMany`
//   of a feature, `bundlePreviewMinimumTermMonths` of a booking. Such a text
//   gets one for a single thing beside it too, and only a mounted page shows
//   that it picks the right one.
// - the unit beside an input field (“Tage”, “months free”): it says what the
//   field is filled with, whatever stands in it.
// - a word in front of the number that only fits several (“there are {count}”).

/**
 * The placeholders that stand before a word and are filled with a name, a day, an
 * amount, a version — never with a count of things or of days.
 */
export const NEVER_A_COUNT = new Set(
    (
        'adapter addOn addOns amount asOf at attemptKey availableFrom billingCycle bookedVersion brand ' +
        'bundle bundleKey bundleName caseId closedAt closedOn code concluded contractId coveredBy ' +
        'creditId currency customerNumber cycle date day deadline deletesOn delta detail ' +
        'dimension email end envVar feature featureKey featureKeys field from given gross held id ' +
        'invoiceId issued key kind lastDay latest legalName marked moment monthly name net number ' +
        'offeredVersion on open opened owed paidOn paymentMethodId plan planId planKey planName ' +
        'position price promoCode readOnlyUntil rendered replacementVersion requested ' +
        'reversalRef service since slug standing standsAt status subscriberId tax taxRate ' +
        'tenantId through title to unit until validFrom version who withdrawalId yearly'
    ).split(' '),
);

/** Words that say something about the things counted and hold for one and for many: read on behind them. */
const SAME_FOR_ONE = {
    de: new Set(
        (
            'abgekündigt angeben anzeigen ausgewählt beendet erinnert erledigt erneut fällig gekündigt ' +
            'insgesamt neu nicht noch reserviert schon überfällig umgezogen zugestellt'
        ).split(' '),
    ),
    en: new Set(
        (
            'already cancelled deprecated done due ended held moved moving new not overdue reminded retired ' +
            'selected switching told yet'
        ).split(' '),
    ),
};

/**
 * Words that settle it: a preposition or a relative word begins a phrase that
 * does not ask how many there are, and a unit or a verb has one form for both.
 */
const SETTLES_IT = {
    de: new Set('bis durch für im mit ohne zu Mo Zeichen'.split(' ')),
    en: new Set('after by exceeds for in mo on to whose with without'.split(' ')),
};

/** The word a sentence puts between two numbers, “3 of 12”: right where a second one follows. */
const BETWEEN_TWO = { de: 'von', en: 'of' };

/** The word that fits only several behind a number, or `null` where the phrase holds for one as well. */
function wordForSeveral(rest, locale) {
    if (rest.startsWith(` ${BETWEEN_TWO[locale]} {`)) return null;
    let behind = rest;
    for (;;) {
        const [written, word] = /^[ \u00a0](\p{L}+)/u.exec(behind) ?? [];
        if (word === undefined || SETTLES_IT[locale].has(word)) return null;
        if (!SAME_FOR_ONE[locale].has(word)) return word;
        behind = behind.slice(written.length);
    }
}

/** The numbers a sentence puts before a word that fits only several, each as `[name, word]`. */
export function numbersThatNeedSeveral(sentence, locale, neverACount = NEVER_A_COUNT) {
    return [...sentence.matchAll(/\{(\w+)\}/g)].flatMap((placeholder) => {
        const [written, name] = placeholder;
        if (neverACount.has(name)) return [];
        const word = wordForSeveral(sentence.slice(placeholder.index + written.length), locale);
        return word === null ? [] : [[name, word]];
    });
}

/** The key of the sentence for a single thing beside the one for several, `null` where there is none. */
function sentenceForOne(key, keys) {
    const one = key.endsWith('Many') ? key.replace(/Many$/, 'One') : `${key}One`;
    return keys.has(one) ? one : null;
}

/**
 * The sentences of a catalogue that read wrong for one, and the exceptions
 * nothing needs any more. `sentences` are `[key, text]`; `kept` names a key with
 * the reason its number is never one.
 */
export function readsWrongForOne(sentences, locale, kept = {}) {
    const keys = new Set(sentences.map(([key]) => key));
    const forOneThing = new Set([...keys].map((key) => sentenceForOne(key, keys)));
    const wrong = [];
    const needed = new Set();
    for (const [key, sentence] of sentences) {
        const numbers = numbersThatNeedSeveral(sentence, locale);
        if (numbers.length === 0) continue;
        if (forOneThing.has(key) || sentenceForOne(key, keys) !== null) continue;
        if (Object.hasOwn(kept, key)) {
            needed.add(key);
            continue;
        }
        const forOne = numbers.reduce(
            (text, [name]) => text.replaceAll(`{${name}}`, '1'),
            sentence,
        );
        wrong.push(`${locale} ${key}: “${forOne}”`);
    }
    return { wrong, unneeded: Object.keys(kept).filter((key) => !needed.has(key)) };
}
