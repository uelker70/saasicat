import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { lastDayOfSale, predecessorOf } from '../dist/client/index.js';

const published = (version) => ({ version, publishedAt: '2026-01-01T00:00:00.000Z' });
const draft = (version) => ({ version, publishedAt: null });

/** The number of the version `version` follows, among `held`. */
const before = (held, version) => predecessorOf(held, { version })?.version ?? null;

describe('the version another one follows', () => {
    const cases = [
        ['nothing is held', [], 1, null],
        ['only the version itself is', [published(1)], 1, null],
        ['only drafts are', [draft(1), draft(2)], 3, null],
        ['one is published', [published(1), draft(2)], 2, 1],
        ['several are, in any order', [published(1), published(3), published(2)], 4, 3],
        ['a published one is asked about', [published(2), published(1)], 2, 1],
        ['a newer one is published', [published(1), published(3)], 2, 1],
        ['the one right before is a draft', [published(1), draft(2)], 3, 1],
    ];
    for (const [when, held, version, expected] of cases) {
        test(`${when}: v${version} follows ${expected === null ? 'none' : `v${expected}`}`, () => {
            assert.equal(before(held, version), expected);
        });
    }
});

describe('the last day the version before is sold', () => {
    const cases = [
        ['none is before', null, '2027-01-01', null],
        ['no first day is given', {}, null, null],
        ['the first day is still being typed', {}, '2027-01', null],
        ['nothing else ends it', {}, '2027-01-01', '2026-12-31'],
        ['the day is stored as a moment', {}, '2027-03-01T00:00:00.000Z', '2027-02-28'],
        [
            'its own end is later',
            { endsAt: '2027-01-01T23:59:59.000Z' },
            '2027-01-01',
            '2026-12-31',
        ],
        [
            'its own end is that day',
            { endsAt: '2026-12-31T23:59:59.000Z' },
            '2027-01-01',
            '2026-12-31',
        ],
        [
            'its own end is a day earlier',
            { endsAt: '2026-12-30T23:59:59.000Z' },
            '2027-01-01',
            null,
        ],
        ['it has ended long ago', { endsAt: '2025-01-31T23:59:59.000Z' }, '2027-01-01', null],
    ];
    for (const [when, predecessor, validFrom, expected] of cases) {
        test(`${when}: ${expected ?? 'this ends no sale'}`, () => {
            assert.equal(lastDayOfSale(predecessor, validFrom), expected);
        });
    }
});
