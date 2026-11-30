// A step of whole calendar months in a time zone: the day of the month it
// lands on, clamped to shorter months; the time of day a clock in the zone
// shows, across both changes of daylight saving time, the hour that does not
// exist and the hour that exists twice; the milliseconds; and in UTC the very
// moments the arithmetic on UTC fields gives. Then the same step on the day of
// the month the starting moment falls on in the zone.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { calendarMonthsAfterInZone, dayOfMonthInZone, monthsAfterInZone } from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const step = (iso, months, day, zone) =>
    monthsAfterInZone(new Date(iso), months, day, zone).toISOString();

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a step of months lands on its day, or on the last day of a shorter month', () => {
    // Noon in Berlin: 11:00 UTC in winter, 10:00 UTC from 29 March 2026 and from 26 March 2028.
    for (const [from, months, day, to] of [
        ['2026-01-31T11:00:00.000Z', 1, 31, '2026-02-28T11:00:00.000Z'],
        ['2026-02-28T11:00:00.000Z', 1, 31, '2026-03-31T10:00:00.000Z'],
        ['2026-03-31T10:00:00.000Z', 1, 31, '2026-04-30T10:00:00.000Z'],
        ['2026-01-30T11:00:00.000Z', 1, 30, '2026-02-28T11:00:00.000Z'],
        ['2026-02-28T11:00:00.000Z', 1, 30, '2026-03-30T10:00:00.000Z'],
        ['2026-01-29T11:00:00.000Z', 1, 29, '2026-02-28T11:00:00.000Z'],
        ['2026-02-28T11:00:00.000Z', 1, 29, '2026-03-29T10:00:00.000Z'],
        ['2028-01-31T11:00:00.000Z', 1, 31, '2028-02-29T11:00:00.000Z'],
        ['2028-01-30T11:00:00.000Z', 1, 30, '2028-02-29T11:00:00.000Z'],
        ['2028-01-29T11:00:00.000Z', 1, 29, '2028-02-29T11:00:00.000Z'],
        // No step at all still lands on the day asked for.
        ['2026-01-31T11:00:00.000Z', 0, 15, '2026-01-15T11:00:00.000Z'],
    ]) {
        test(`${months} months from ${from} on day ${day} in Berlin is ${to}`, () => {
            assert.equal(step(from, months, day, BERLIN), to);
        });
    }

    for (const [from, months, day, to] of [
        ['2026-03-31T10:00:00.000Z', -1, 31, '2026-02-28T11:00:00.000Z'],
        ['2026-02-28T11:00:00.000Z', -1, 31, '2026-01-31T11:00:00.000Z'],
        ['2026-03-30T10:00:00.000Z', -1, 30, '2026-02-28T11:00:00.000Z'],
        ['2026-02-28T11:00:00.000Z', -1, 30, '2026-01-30T11:00:00.000Z'],
        ['2026-03-29T10:00:00.000Z', -1, 29, '2026-02-28T11:00:00.000Z'],
        ['2028-03-29T10:00:00.000Z', -1, 29, '2028-02-29T11:00:00.000Z'],
        ['2028-02-29T11:00:00.000Z', -1, 29, '2028-01-29T11:00:00.000Z'],
    ]) {
        test(`${months} months from ${from} on day ${day} in Berlin is ${to}`, () => {
            assert.equal(step(from, months, day, BERLIN), to);
        });
    }

    test('a leap day a year on is the last day of February, and comes back in the next leap year', () => {
        assert.equal(step('2028-02-29T11:00:00.000Z', 12, 29, BERLIN), '2029-02-28T11:00:00.000Z');
        assert.equal(step('2029-02-28T11:00:00.000Z', 12, 29, BERLIN), '2030-02-28T11:00:00.000Z');
        assert.equal(step('2028-02-29T11:00:00.000Z', 48, 29, BERLIN), '2032-02-29T11:00:00.000Z');
        assert.equal(step('2029-02-28T11:00:00.000Z', -12, 29, BERLIN), '2028-02-29T11:00:00.000Z');
    });

    test('a step crosses the turn of the year in either direction', () => {
        assert.equal(step('2026-12-31T11:00:00.000Z', 1, 31, BERLIN), '2027-01-31T11:00:00.000Z');
        assert.equal(step('2027-01-31T11:00:00.000Z', -1, 31, BERLIN), '2026-12-31T11:00:00.000Z');
        assert.equal(step('2026-11-30T11:00:00.000Z', 3, 30, BERLIN), '2027-02-28T11:00:00.000Z');
        assert.equal(step('2027-01-31T11:00:00.000Z', -13, 31, BERLIN), '2025-12-31T11:00:00.000Z');
        assert.equal(step('2026-12-15T11:00:00.000Z', 12, 15, BERLIN), '2027-12-15T11:00:00.000Z');
        assert.equal(step('2026-01-15T11:00:00.000Z', -12, 15, BERLIN), '2025-01-15T11:00:00.000Z');
    });
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a step of months keeps the time of day a clock in the zone shows', () => {
    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const distance = (from, to) => new Date(to).getTime() - new Date(from).getTime();

    test('ten in the morning stays ten across the change to summer time, an hour less apart', () => {
        const to = step('2026-03-15T09:00:00.000Z', 1, 15, BERLIN);
        assert.equal(to, '2026-04-15T08:00:00.000Z');
        assert.equal(distance('2026-03-15T09:00:00.000Z', to), 31 * DAY - HOUR);
        assert.equal(step(to, -1, 15, BERLIN), '2026-03-15T09:00:00.000Z');
    });

    test('ten in the morning stays ten across the change to winter time, an hour more apart', () => {
        const to = step('2026-10-15T08:00:00.000Z', 1, 15, BERLIN);
        assert.equal(to, '2026-11-15T09:00:00.000Z');
        assert.equal(distance('2026-10-15T08:00:00.000Z', to), 31 * DAY + HOUR);
        assert.equal(step(to, -1, 15, BERLIN), '2026-10-15T08:00:00.000Z');
    });

    test('half past midnight on the 31st is billed on the 31st, or the last day, at half past midnight', () => {
        // 00:30 in Berlin on 31 January is 30 January in UTC.
        const january = '2026-01-30T23:30:00.000Z';
        const february = step(january, 1, 31, BERLIN);
        assert.equal(february, '2026-02-27T23:30:00.000Z');
        assert.equal(step(february, 1, 31, BERLIN), '2026-03-30T22:30:00.000Z');
        assert.equal(step(january, 2, 31, BERLIN), '2026-03-30T22:30:00.000Z');
    });

    test('half past two on the day the clocks skip it is three, and a step from there stays at three', () => {
        // 02:30 on 28 February 2026 in Berlin; on 29 March the clocks jump from 02:00 to 03:00.
        const into = step('2026-02-28T01:30:00.000Z', 1, 29, BERLIN);
        assert.equal(into, '2026-03-29T01:00:00.000Z');
        assert.equal(step(into, 1, 29, BERLIN), '2026-04-29T01:00:00.000Z');
        assert.equal(step('2026-04-29T00:30:00.000Z', -1, 29, BERLIN), '2026-03-29T01:00:00.000Z');
    });

    test('half past two on the day the clocks show it twice is the first of the two', () => {
        // On 25 October 2026 Berlin shows 02:30 at 00:30 UTC and again at 01:30 UTC.
        const into = step('2026-09-25T00:30:00.000Z', 1, 25, BERLIN);
        assert.equal(into, '2026-10-25T00:30:00.000Z');
        assert.equal(step('2026-11-25T01:30:00.000Z', -1, 25, BERLIN), '2026-10-25T00:30:00.000Z');
        assert.equal(step(into, 1, 25, BERLIN), '2026-11-25T01:30:00.000Z');
    });

    test('a zone half an hour off the hour reads its own day', () => {
        // 00:15 on 31 January in Kolkata is 30 January in UTC.
        assert.equal(
            step('2026-01-30T18:45:00.000Z', 1, 31, 'Asia/Kolkata'),
            '2026-02-27T18:45:00.000Z',
        );
    });

    test('a zone in the south keeps its time as its summer ends in April and begins in October', () => {
        // 09:00 on 31 March 2026 in Sydney, still summer time (UTC+11), is 30 March in UTC.
        const from = '2026-03-30T22:00:00.000Z';
        assert.equal(step(from, 1, 31, 'Australia/Sydney'), '2026-04-29T23:00:00.000Z');
        assert.equal(step(from, 6, 31, 'Australia/Sydney'), '2026-09-29T23:00:00.000Z');
        assert.equal(step(from, 7, 31, 'Australia/Sydney'), '2026-10-30T22:00:00.000Z');
    });

    test('a zone fourteen hours ahead of UTC reads its own day', () => {
        // 08:00 on 31 January in Kiritimati is 30 January in UTC.
        assert.equal(
            step('2026-01-30T18:00:00.000Z', 1, 31, 'Pacific/Kiritimati'),
            '2026-02-27T18:00:00.000Z',
        );
    });
});

describe('a step of months keeps the milliseconds', () => {
    test('of a moment past its whole second', () => {
        assert.equal(step('2026-01-31T11:00:00.123Z', 1, 31, BERLIN), '2026-02-28T11:00:00.123Z');
        assert.equal(step('2026-03-31T10:00:00.123Z', -1, 31, BERLIN), '2026-02-28T11:00:00.123Z');
    });

    test('over three steps a moment before the end of its second stays there', () => {
        let at = '2026-01-15T10:29:59.999Z';
        for (const to of [
            '2026-02-15T10:29:59.999Z',
            '2026-03-15T10:29:59.999Z',
            '2026-04-15T09:29:59.999Z',
        ]) {
            at = step(at, 1, 15, BERLIN);
            assert.equal(at, to);
        }
    });

    test('of a moment before 1970', () => {
        assert.equal(step('1969-12-31T23:59:59.999Z', 1, 31, 'UTC'), '1970-01-31T23:59:59.999Z');
    });

    test('of the hour the clocks double, on the first of its two moments', () => {
        assert.equal(step('2026-09-25T00:30:00.750Z', 1, 25, BERLIN), '2026-10-25T00:30:00.750Z');
    });

    test('but not where the clocks skip the time: the moment they jump to has none', () => {
        const into = step('2026-02-28T01:30:00.250Z', 1, 29, BERLIN);
        assert.equal(into, '2026-03-29T01:00:00.000Z');
        assert.equal(step(into, 1, 29, BERLIN), '2026-04-29T01:00:00.000Z');
    });
});

describe('in UTC a step of months is the arithmetic on UTC fields', () => {
    // The arithmetic periods were stepped with in UTC: one month or one year on
    // or back, the day clamped to the month, `setUTCFullYear` for the rest.
    const daysInMonth = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const onwards = (d, yearly, anchorDay) => {
        const year = d.getUTCFullYear() + (yearly ? 1 : 0);
        const month = d.getUTCMonth() + (yearly ? 0 : 1);
        const day = Math.min(anchorDay, daysInMonth(year, month));
        const out = new Date(d);
        out.setUTCFullYear(year, month, day);
        return out;
    };
    const backwards = (d, yearly, anchorDay) => {
        const year = d.getUTCFullYear() - (yearly ? 1 : 0);
        const month = d.getUTCMonth() - (yearly ? 0 : 1);
        const normalisedYear = year + Math.floor(month / 12);
        const normalisedMonth = ((month % 12) + 12) % 12;
        const day = Math.min(anchorDay, daysInMonth(normalisedYear, normalisedMonth));
        const out = new Date(d);
        out.setUTCFullYear(normalisedYear, normalisedMonth, day);
        return out;
    };
    const steps = [
        [1, (d, anchor) => onwards(d, false, anchor)],
        [12, (d, anchor) => onwards(d, true, anchor)],
        [-1, (d, anchor) => backwards(d, false, anchor)],
        [-12, (d, anchor) => backwards(d, true, anchor)],
    ];
    // The first day and the month ends of every month of a common year and a leap year.
    const starts = [];
    for (const year of [2027, 2028]) {
        for (let month = 0; month < 12; month += 1) {
            for (const date of [1, 28, 29, 30, 31]) {
                if (date > daysInMonth(year, month)) continue;
                starts.push(new Date(Date.UTC(year, month, date, 11, 22, 33, 456)));
            }
        }
    }

    for (const [months, reference] of steps) {
        test(`${months} months on every day from 1 to 31 is the same moment, to the millisecond`, () => {
            const differing = [];
            for (const start of starts) {
                for (let anchor = 1; anchor <= 31; anchor += 1) {
                    const expected = reference(start, anchor).toISOString();
                    const actual = monthsAfterInZone(start, months, anchor, 'UTC').toISOString();
                    if (actual !== expected) {
                        differing.push(`${start.toISOString()} day ${anchor}: ${actual}`);
                    }
                }
            }
            assert.deepEqual(differing, []);
            assert.ok(starts.length > 100, 'the comparison runs over the starts it names');
        });
    }
});

describe('a step of months is refused', () => {
    const at = new Date('2026-01-15T11:00:00.000Z');

    test('without a zone, as the day is read in a named one', () => {
        assert.throws(() => monthsAfterInZone(at, 1, 15, ''), RangeError);
        assert.throws(() => monthsAfterInZone(at, 1, 15, undefined), RangeError);
    });

    test('in a zone the runtime does not know, on every attempt', () => {
        assert.throws(() => monthsAfterInZone(at, 1, 15, 'Mars/Olympus'), RangeError);
        assert.throws(() => monthsAfterInZone(at, 1, 15, 'Mars/Olympus'), RangeError);
    });

    for (const day of [0, 32, 1.5, -1, Number.NaN]) {
        test(`on day ${day}, which no month has`, () => {
            assert.throws(() => monthsAfterInZone(at, 1, day, BERLIN), {
                name: 'RangeError',
                message: `${day} is no day of a month.`,
            });
        });
    }

    test('for part of a month', () => {
        assert.throws(() => monthsAfterInZone(at, 1.5, 15, BERLIN), {
            name: 'RangeError',
            message: 'Months are counted in whole months.',
        });
    });

    test('on day 1 and day 31 it is not', () => {
        assert.equal(step('2026-01-15T11:00:00.000Z', 1, 1, BERLIN), '2026-02-01T11:00:00.000Z');
        assert.equal(step('2026-01-15T11:00:00.000Z', 2, 31, BERLIN), '2026-03-31T10:00:00.000Z');
    });
});

// @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
// @requirement SC-SUB-053 — Calendar months are counted in the installation's time zone
describe('calendar months on the day of the month the zone shows', () => {
    const months = (iso, count, zone) =>
        calendarMonthsAfterInZone(new Date(iso), count, zone).toISOString();

    test('half past midnight on 1 March in Berlin is three months on 1 June, not 28 May', () => {
        // 00:30 on 1 March 2026 in Berlin is 28 February in UTC.
        assert.equal(months('2026-02-28T23:30:00.000Z', 3, BERLIN), '2026-05-31T22:30:00.000Z');
    });

    test('end on the last day of a month that has no such day', () => {
        assert.equal(months('2026-11-30T11:00:00.000Z', 3, BERLIN), '2027-02-28T11:00:00.000Z');
        assert.equal(months('2027-11-30T11:00:00.000Z', 3, BERLIN), '2028-02-29T11:00:00.000Z');
    });

    test('keep the time of day across both changes of daylight saving time', () => {
        assert.equal(months('2026-03-15T09:00:00.000Z', 3, BERLIN), '2026-06-15T08:00:00.000Z');
        assert.equal(months('2026-10-15T08:00:00.000Z', 3, BERLIN), '2027-01-15T09:00:00.000Z');
    });

    test('twelve months back land on the same day, or the last day of February', () => {
        assert.equal(months('2026-02-28T23:30:00.000Z', -12, BERLIN), '2025-02-28T23:30:00.000Z');
        assert.equal(months('2028-02-29T11:00:00.000Z', -12, BERLIN), '2027-02-28T11:00:00.000Z');
    });

    test('twelve months back keep the time of day in a year whose clocks changed a day later', () => {
        // 13:00 on 25 October 2026 in Berlin is winter time, 13:00 on
        // 25 October 2025 was still summer time.
        assert.equal(months('2026-10-25T12:00:00.000Z', -12, BERLIN), '2025-10-25T11:00:00.000Z');
    });

    test('in UTC are the moments the arithmetic on UTC fields gives, to the millisecond', () => {
        // The arithmetic calendar months were counted with in UTC: the day of
        // the month clamped to the target month, `setUTCFullYear` for the rest.
        const reference = (from, count) => {
            const year = from.getUTCFullYear();
            const month = from.getUTCMonth() + count;
            const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            const out = new Date(from);
            out.setUTCFullYear(year, month, Math.min(from.getUTCDate(), lastDay));
            return out;
        };
        const differing = [];
        let compared = 0;
        for (const year of [2027, 2028]) {
            for (let month = 0; month < 12; month += 1) {
                for (const date of [1, 15, 28, 29, 30, 31]) {
                    const from = new Date(Date.UTC(year, month, date, 11, 22, 33, 456));
                    if (from.getUTCDate() !== date) continue;
                    for (const count of [-13, -12, -1, 0, 1, 3, 12, 13]) {
                        compared += 1;
                        const expected = reference(from, count).toISOString();
                        const actual = calendarMonthsAfterInZone(from, count, 'UTC').toISOString();
                        if (actual !== expected)
                            differing.push(`${from.toISOString()} ${count}: ${actual}`);
                    }
                }
            }
        }
        assert.deepEqual(differing, []);
        assert.ok(compared > 1000, 'the comparison runs over the starts it names');
    });

    test('are refused without a zone, and for part of a month', () => {
        const at = new Date('2026-01-15T11:00:00.000Z');
        assert.throws(() => calendarMonthsAfterInZone(at, 3, ''), RangeError);
        assert.throws(() => calendarMonthsAfterInZone(at, 3, 'Mars/Olympus'), RangeError);
        assert.throws(() => calendarMonthsAfterInZone(at, 1.5, BERLIN), {
            name: 'RangeError',
            message: 'Months are counted in whole months.',
        });
    });
});

describe('the day of the month a clock in the zone shows', () => {
    test('is read in the zone, not in UTC', () => {
        // Half past midnight on 1 March in Berlin is still 28 February in UTC.
        const at = new Date('2026-02-28T23:30:00.000Z');
        assert.equal(dayOfMonthInZone(at, BERLIN), 1);
        assert.equal(dayOfMonthInZone(at, 'UTC'), 28);
    });

    test('is the last day of a month as well as the first', () => {
        assert.equal(dayOfMonthInZone(new Date('2026-01-30T23:30:00.000Z'), BERLIN), 31);
        assert.equal(dayOfMonthInZone(new Date('2026-07-31T21:59:59.999Z'), BERLIN), 31);
        assert.equal(dayOfMonthInZone(new Date('2026-07-31T22:00:00.000Z'), BERLIN), 1);
    });

    test('in UTC is the UTC day', () => {
        for (const iso of ['2024-02-29T00:00:00.000Z', '2026-12-31T23:59:59.999Z']) {
            const at = new Date(iso);
            assert.equal(dayOfMonthInZone(at, 'UTC'), at.getUTCDate());
        }
    });

    test('is refused without a zone, and in one the runtime does not know', () => {
        const at = new Date('2026-01-15T11:00:00.000Z');
        assert.throws(() => dayOfMonthInZone(at, ''), RangeError);
        assert.throws(() => dayOfMonthInZone(at, 'Mars/Olympus'), RangeError);
    });
});
