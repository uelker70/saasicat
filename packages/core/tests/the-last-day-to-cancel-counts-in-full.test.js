// The last day a cancellation can be declared and still end a term on time is
// a day, and it counts in full: the term's last day less the days of notice,
// as calendar days in the installation's zone. One rule, which the decision
// and every day a tenant is shown ask alike.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { daysAround, lastDayToCancelFor, noticeClosesAt } from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);

// @requirement SC-CANC-035 — The last day to cancel counts in full
describe('the last day to cancel', () => {
    for (const [what, termEndsAt, days, zone, lastDay] of [
        // 14:00 on 1 November in Berlin: the term still runs on 1 November.
        [
            'a term ending at 14:00, thirty days',
            '2026-11-01T13:00:00.000Z',
            30,
            BERLIN,
            '2026-10-02',
        ],
        // Midnight before 1 November, after the clocks went back on 25 October.
        [
            'a term ending at midnight across autumn',
            '2026-10-31T23:00:00.000Z',
            30,
            BERLIN,
            '2026-10-01',
        ],
        // Midnight before 1 April, after the clocks went forward on 29 March.
        [
            'a term ending at midnight across spring',
            '2026-03-31T22:00:00.000Z',
            30,
            BERLIN,
            '2026-03-01',
        ],
        ['a millisecond before midnight', '2026-10-31T22:59:59.999Z', 30, BERLIN, '2026-10-01'],
        ['a millisecond after midnight', '2026-10-31T23:00:00.001Z', 30, BERLIN, '2026-10-02'],
        ['no notice, at 14:00', '2026-11-01T13:00:00.000Z', 0, BERLIN, '2026-11-01'],
        ['no notice, at midnight', '2026-10-31T23:00:00.000Z', 0, BERLIN, '2026-10-31'],
        ['a day of notice', '2026-10-31T23:00:00.000Z', 1, BERLIN, '2026-10-30'],
        ['into the year before', '2026-12-31T23:00:00.000Z', 14, BERLIN, '2026-12-17'],
        ['across the turn of the year', '2027-01-09T23:00:00.000Z', 14, BERLIN, '2026-12-26'],
        ['the day before a leap day', '2028-02-29T23:00:00.000Z', 1, BERLIN, '2028-02-28'],
        ['onto a leap day', '2028-03-29T22:00:00.000Z', 29, BERLIN, '2028-02-29'],
        ['in UTC', '2027-01-01T00:00:00.000Z', 14, 'UTC', '2026-12-17'],
        // A window billed in UTC ends at 01:00 in Berlin, on 1 January there.
        ['a UTC boundary read in Berlin', '2027-01-01T00:00:00.000Z', 14, BERLIN, '2026-12-18'],
    ]) {
        test(`${what}`, () => {
            const termEnd = at(termEndsAt);
            assert.equal(lastDayToCancelFor(termEnd, days, zone), lastDay);
            // The day the window closes after is the day the decision names.
            assert.equal(daysAround(noticeClosesAt(termEnd, days, zone), zone).until, lastDay);
        });
    }
});

// @requirement SC-CANC-035 — The last day to cancel counts in full
describe('the moment the notice window closes', () => {
    for (const [what, termEndsAt, days, zone, closesAt] of [
        [
            'at the start of the day after, in summer time',
            '2026-11-01T13:00:00.000Z',
            30,
            BERLIN,
            '2026-10-02T22:00:00.000Z',
        ],
        [
            'across autumn, still in summer time',
            '2026-10-31T23:00:00.000Z',
            30,
            BERLIN,
            '2026-10-01T22:00:00.000Z',
        ],
        [
            'across spring, in winter time',
            '2026-03-31T22:00:00.000Z',
            30,
            BERLIN,
            '2026-03-01T23:00:00.000Z',
        ],
        ['after a leap day', '2028-03-29T22:00:00.000Z', 29, BERLIN, '2028-02-29T23:00:00.000Z'],
        ['in UTC', '2027-01-01T00:00:00.000Z', 14, 'UTC', '2026-12-18T00:00:00.000Z'],
        [
            'a UTC boundary read in Berlin',
            '2027-01-01T00:00:00.000Z',
            14,
            BERLIN,
            '2026-12-18T23:00:00.000Z',
        ],
    ]) {
        test(`${what}`, () => {
            assert.equal(noticeClosesAt(at(termEndsAt), days, zone).toISOString(), closesAt);
        });
    }
});

describe('what has no last day', () => {
    const termEnd = at('2026-11-01T13:00:00.000Z');

    for (const [what, days] of [
        ['notice of fewer than no days', -1],
        ['notice of part of a day', 1.5],
    ]) {
        test(`${what}`, () => {
            assert.throws(() => lastDayToCancelFor(termEnd, days, BERLIN), RangeError);
            assert.throws(() => noticeClosesAt(termEnd, days, BERLIN), RangeError);
        });
    }

    test('a day counted in no zone', () => {
        assert.throws(() => lastDayToCancelFor(termEnd, 30, undefined), RangeError);
    });
});
