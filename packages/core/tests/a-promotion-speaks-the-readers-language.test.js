// One rule for the public catalogue, a checkout offer and the operator's preview:
// a text a language lacks is read in German, one text at a time.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { promotionTextsFor } from '../dist/index.js';

describe('the texts of a promotion', () => {
    const german = { badge: 'Aktion', fineprint: 'Nur für Neukunden' };

    for (const [what, i18n, texts] of [
        ['its own', { de: german, fr: { badge: 'Offre', fineprint: 'x' } }, ['Offre', 'x']],
        [
            'the German fine print beside its own badge',
            { de: german, fr: { badge: 'Offre' } },
            ['Offre', german.fineprint],
        ],
        ['the German ones where it has none', { de: german }, ['Aktion', german.fineprint]],
        [
            'the German ones for texts left empty',
            { de: german, fr: { badge: '' } },
            ['Aktion', german.fineprint],
        ],
        ['nothing where only another language has any', { en: german }, ['', '']],
        ['nothing where nothing is written', {}, ['', '']],
        ['nothing where the row carries no texts', undefined, ['', '']],
    ]) {
        test(`a French reader reads ${what}`, () => {
            const [badge, fineprint] = texts;
            assert.deepEqual(promotionTextsFor({ i18n }, 'fr'), { badge, fineprint });
        });
    }
});
