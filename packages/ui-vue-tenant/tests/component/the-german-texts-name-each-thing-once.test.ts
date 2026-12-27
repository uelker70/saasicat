import { describe, expect, test } from 'vitest';

import { retiredNameIn, sentencesOf } from '../../../ui-vue/tests/support/catalogue-sentences.mjs';
import { defaultTenantPlanSectionI18n } from '../../src/default-i18n';

// A customer who reads "Paket" on one card, "Plan" on the next and "Tarif" in
// the dialog asks which of the three was booked. The tenant's screens have one
// German word for each thing, and it is a word of the customer's, not one of the
// code: a "bundle" is a Zusatzpaket, a "feature" a Funktion.
//
// Read is the catalogue, without `issueMessages`: those are the platform's
// sentences for a refusal, most of them the operator's to read, who calls the
// thing a "Plan". The administration's test reads them,
// `the-administration-says-what-the-menu-says.test.js`. Nobody reads a text
// written into a template: it follows no language, which is wrong whatever word
// it says.
//
// There is no list of exceptions, because nothing needs one: a sentence this
// finds is reworded.

/** The names the tenant's screens have retired, each with the word that took their place. */
const RETIRED_NAMES = [
    { say: 'Zusatzpaket', spellings: ['bundle', 'add on', 'addon'] },
    { say: 'Funktion', spellings: ['feature'] },
    { say: 'Paket', spellings: ['tarif'], words: ['plan', 'pläne', 'plans', 'plänen'] },
    { say: 'Kontingent', spellings: ['quota'] },
    { say: 'abgeschlossenes Paket', spellings: ['snapshot'] },
    { say: 'Abonnement', spellings: ['subscription'] },
    { say: 'Entwurf', spellings: ['draft'] },
    { say: 'Abrechnungszeitraum', spellings: ['periode'] },
];

const ownTexts = { ...defaultTenantPlanSectionI18n('de'), issueMessages: {} };

function retiredNamesIn(catalogue: object): string[] {
    return sentencesOf(catalogue).flatMap(([key, sentence]) =>
        RETIRED_NAMES.flatMap((names) => {
            const said = retiredNameIn(sentence, names);
            return said ? [`${key} says "${said}": "${sentence}" — say: ${names.say}`] : [];
        }),
    );
}

describe('the German texts of the tenant’s screens', () => {
    test('have one name for each thing', () => {
        expect(retiredNamesIn(ownTexts)).toEqual([]);
    });

    test('are read, so a catalogue with nothing in it does not pass', () => {
        expect(sentencesOf(ownTexts).length).toBeGreaterThan(100);
    });

    for (const [name, sentence] of [
        ['Bundle', 'Dieses Bundle kündigen'],
        ['Add-on', 'Ihre Add-ons'],
        ['Feature', 'Neue Features'],
        ['Tarif', 'Ihr Tarifwechsel'],
        ['Plan', 'Ihr Plan im Vergleich'],
        ['Periode', 'zum Ende Ihrer laufenden Periode'],
        ['Subscription', 'Subscription-Status'],
    ] as const) {
        test(`find "${name}"`, () => {
            expect(retiredNamesIn({ sentence })).toHaveLength(1);
        });
    }

    for (const sentence of [
        'Ihr Paket {plan} enthält {feature}.',
        'Der Wechsel ist geplant.',
        'Zusatzpakete planen Sie mit Ihrem Anbieter.',
        'zum Ende Ihres laufenden Abrechnungszeitraums',
    ]) {
        test(`leave "${sentence}" alone`, () => {
            expect(retiredNamesIn({ sentence })).toEqual([]);
        });
    }
});
