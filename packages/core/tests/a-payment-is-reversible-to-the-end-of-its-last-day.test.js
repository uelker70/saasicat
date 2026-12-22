// How long a payment can be reversed, as the installation's calendar counts it:
// the day it was recorded on in the installation's zone, then the number of
// calendar days its payment method allows, and the last of those days counts
// whole. The decision and the page read the same two answers — the day a page
// names and the first moment after it — so a page never names a day the
// decision has already left behind.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    LONGEST_KNOWN_REVERSAL_DAYS,
    dayInZone,
    installationZoneOf,
    reversalDaysOf,
    reversalPeriodOf,
} from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the end of a payment’s reversal period', () => {
    for (const [what, recordedAt, days, zone, lastDay, reversibleUntil] of [
        // Half past midnight on 2 July in Berlin, still 1 July in UTC.
        [
            'counts from the day it was recorded on there',
            '2026-07-01T22:30:00.000Z',
            120,
            BERLIN,
            '2026-10-30',
            '2026-10-30T23:00:00.000Z',
        ],
        [
            'counts the same moment from another day in UTC',
            '2026-07-01T22:30:00.000Z',
            120,
            'UTC',
            '2026-10-29',
            '2026-10-30T00:00:00.000Z',
        ],
        [
            'runs a direct debit of 3 November into December of the next year',
            '2026-11-03T10:00:00.000Z',
            397,
            BERLIN,
            '2027-12-05',
            '2027-12-05T23:00:00.000Z',
        ],
        // Summer time begins on 29 March 2026: midnight moves from 23:00 to 22:00 UTC.
        [
            'ends at midnight across the change to summer time',
            '2026-03-20T12:00:00.000Z',
            10,
            BERLIN,
            '2026-03-30',
            '2026-03-30T22:00:00.000Z',
        ],
        [
            'counts the day of twenty-three hours whole',
            '2026-03-28T12:00:00.000Z',
            1,
            BERLIN,
            '2026-03-29',
            '2026-03-29T22:00:00.000Z',
        ],
        // Summer time ends on 25 October 2026: midnight moves back to 23:00 UTC.
        [
            'counts the day of twenty-five hours whole',
            '2026-10-20T12:00:00.000Z',
            5,
            BERLIN,
            '2026-10-25',
            '2026-10-25T23:00:00.000Z',
        ],
        [
            'reaches a leap day',
            '2028-02-28T12:00:00.000Z',
            1,
            'UTC',
            '2028-02-29',
            '2028-03-01T00:00:00.000Z',
        ],
        [
            'steps over a leap day',
            '2028-02-28T12:00:00.000Z',
            2,
            'UTC',
            '2028-03-01',
            '2028-03-02T00:00:00.000Z',
        ],
        [
            'steps into March where February has no 29th',
            '2027-02-28T12:00:00.000Z',
            1,
            'UTC',
            '2027-03-01',
            '2027-03-02T00:00:00.000Z',
        ],
        [
            'of no days is the day it was recorded on',
            '2026-07-01T10:00:00.000Z',
            0,
            BERLIN,
            '2026-07-01',
            '2026-07-01T22:00:00.000Z',
        ],
        // Midnight before 1 July in Berlin is 22:00 UTC on 30 June.
        [
            'counts from the new day for a payment recorded at midnight',
            '2026-06-30T22:00:00.000Z',
            1,
            BERLIN,
            '2026-07-02',
            '2026-07-02T22:00:00.000Z',
        ],
        [
            'counts from the old day a millisecond before midnight',
            '2026-06-30T21:59:59.999Z',
            1,
            BERLIN,
            '2026-07-01',
            '2026-07-01T22:00:00.000Z',
        ],
    ]) {
        test(`${what}: last day ${lastDay}`, () => {
            const period = reversalPeriodOf(at(recordedAt), days, zone);
            assert.deepEqual(period, { lastDay, reversibleUntil: at(reversibleUntil) });
        });
    }

    test('ends with the last moment of the day it names, in the zone', () => {
        const { lastDay, reversibleUntil } = reversalPeriodOf(
            at('2026-07-01T22:30:00.000Z'),
            120,
            BERLIN,
        );
        assert.equal(dayInZone(new Date(reversibleUntil.getTime() - 1), BERLIN), lastDay);
        assert.notEqual(dayInZone(reversibleUntil, BERLIN), lastDay);
    });

    test('is counted in UTC by an installation whose file names no zone', () => {
        const period = reversalPeriodOf(
            at('2026-07-01T22:30:00.000Z'),
            120,
            installationZoneOf({}),
        );
        assert.deepEqual(period, {
            lastDay: '2026-10-29',
            reversibleUntil: at('2026-10-30T00:00:00.000Z'),
        });
    });

    for (const [what, days, zone] of [
        ['fewer than no days', -1, BERLIN],
        ['part of a day', 1.5, BERLIN],
        ['no number of days', Number.NaN, BERLIN],
        ['a zone the runtime does not know', 120, 'Mars/Olympus'],
        ['no zone', 120, ''],
    ]) {
        test(`is refused for ${what}`, () => {
            assert.throws(
                () => reversalPeriodOf(at('2026-07-01T10:00:00.000Z'), days, zone),
                RangeError,
            );
        });
    }
});

// @requirement SC-CFG-039 — A start is refused while a payment method it takes has no reversal period
describe('the days a payment by one payment method can be reversed', () => {
    test('are those the installation names for its payment method', () => {
        assert.deepEqual(reversalDaysOf('card', { card: 120, sepa_debit: 397 }), {
            days: 120,
            source: 'configured',
        });
        assert.deepEqual(reversalDaysOf('sepa_debit', { card: 120, sepa_debit: 397 }), {
            days: 397,
            source: 'configured',
        });
    });

    test('are the longest it names where its payment method has none, never fewer', () => {
        assert.deepEqual(reversalDaysOf('sepa_debit', { card: 120 }), {
            days: 120,
            source: 'longest-configured',
        });
        assert.deepEqual(reversalDaysOf('card', { sepa_debit: 397 }), {
            days: 397,
            source: 'longest-configured',
        });
    });

    test('are the longest of several it names, for a catalogue handed over in code that names more', () => {
        assert.deepEqual(reversalDaysOf('card', { sepa_debit: 60, wallet: 90, transfer: 30 }), {
            days: 90,
            source: 'longest-configured',
        });
    });

    test('are the longest it names for a payment by a method SaaSiCat does not know', () => {
        assert.deepEqual(reversalDaysOf(null, { card: 120, sepa_debit: 397 }), {
            days: 397,
            source: 'longest-configured',
        });
    });

    test('are the longest known where the installation names none at all', () => {
        assert.equal(LONGEST_KNOWN_REVERSAL_DAYS, 397);
        for (const named of [{}, undefined]) {
            assert.deepEqual(reversalDaysOf('card', named), {
                days: LONGEST_KNOWN_REVERSAL_DAYS,
                source: 'longest-known',
            });
        }
    });
});
