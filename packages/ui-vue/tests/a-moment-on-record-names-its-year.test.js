// A moment written into a record that is read long after it happened — the
// course of a tenant's deletion, years later, without the system — names its
// year, in the reader's zone; a moment a page shows while it is current does
// not. The process reads in Berlin, so the last minute of 2026 in UTC is
// already the first of 2027 there.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { formatMoment, formatMomentOnRecord } from '../dist/client/index.js';

const processZone = process.env.TZ;
before(() => {
    process.env.TZ = 'Europe/Berlin';
});
after(() => {
    process.env.TZ = processZone;
});

/** The last minute of 2026 in Berlin, and the first of 2027 there. */
const LAST_MINUTE_OF_2026 = '2026-12-31T22:59:00.000Z';
const FIRST_MINUTE_OF_2027 = '2026-12-31T23:00:00.000Z';

describe('a moment on record, read long after it happened', () => {
    test('names the year it falls in, in the reader’s zone: either side of the turn of the year', () => {
        const lastOf2026 = formatMomentOnRecord(LAST_MINUTE_OF_2026, 'en-US');
        const firstOf2027 = formatMomentOnRecord(FIRST_MINUTE_OF_2027, 'en-US');

        assert.match(lastOf2026, /\b2026\b/);
        assert.doesNotMatch(lastOf2026, /\b2027\b/);
        assert.match(firstOf2027, /\b2027\b/);
        assert.doesNotMatch(firstOf2027, /\b2026\b/);
    });

    test('names its zone, in English and in German', () => {
        assert.match(formatMomentOnRecord(FIRST_MINUTE_OF_2027, 'en-US'), /\bGMT\+1$/);
        assert.match(formatMomentOnRecord(FIRST_MINUTE_OF_2027, 'de-DE'), /\b2027\b.*\bMEZ$/);
    });

    test('is the same moment a page shows, with its year beside it', () => {
        const shown = formatMoment(FIRST_MINUTE_OF_2027, 'en-US');
        const onRecord = formatMomentOnRecord(FIRST_MINUTE_OF_2027, 'en-US');

        assert.doesNotMatch(shown, /\b2027\b/, 'a page that shows a current moment keeps its form');
        assert.equal(onRecord.replace(/ 2027,/, ''), shown);
    });

    test('a dash for none', () => {
        for (const none of [null, '']) {
            assert.equal(formatMomentOnRecord(none, 'en-US'), '—');
        }
    });
});
