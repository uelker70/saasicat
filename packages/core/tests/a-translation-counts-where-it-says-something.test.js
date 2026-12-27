// One rule for what an add-on, a feature and a quota are called in a language:
// the public catalogue and the admin ask it of the same stored map.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { translatedText } from '../dist/index.js';

describe('the translation of a catalogue entry', () => {
    test('is the text as it was written, one field at a time', () => {
        const i18n = { en: { label: ' Campaigns', unit: 'pcs' } };
        assert.equal(translatedText(i18n, 'en', 'label'), ' Campaigns');
        assert.equal(translatedText(i18n, 'en', 'unit'), 'pcs');
        assert.equal(translatedText(i18n, 'en', 'description'), undefined);
    });

    for (const [what, i18n] of [
        ['the entry carries no translations', undefined],
        ['the stored map is null', null],
        ['nothing is translated', {}],
        ['only another language is', { tr: { label: 'Kampanyalar' } }],
        ['the language holds nothing', { en: null }],
        ['the text is empty', { en: { label: '' } }],
        ['the text is blank', { en: { label: ' \n\t' } }],
        ['the text is null', { en: { label: null } }],
        ['what is stored is no text', { en: { label: { de: 'x' } } }],
        ['the language is stored as a text', { en: 'Campaigns' }],
    ]) {
        test(`is none where ${what}`, () => {
            assert.equal(translatedText(i18n, 'en', 'label'), undefined);
        });
    }
});
