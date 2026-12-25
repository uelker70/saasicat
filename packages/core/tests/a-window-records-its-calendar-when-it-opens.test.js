// What a write that opens a billing window records beside its period: the zone
// of the installation it was opened in, and the day of the month its start
// shows there, which it is billed on. One rule for every adapter
// (`columnsOfPeriodOpened`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { columnsOfPeriodOpened } from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
/** Half past midnight on 31 January in Berlin; still 30 January in UTC. */
const NIGHT = new Date('2026-01-30T23:30:00.000Z');
const ONE_MONTH_ON = new Date('2026-02-27T23:30:00.000Z');

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a window opened', () => {
    test('in Berlin at half past midnight is billed on the day it is there, and records Berlin', () => {
        assert.deepEqual(columnsOfPeriodOpened(NIGHT, ONE_MONTH_ON, BERLIN), {
            currentPeriodStart: NIGHT,
            currentPeriodEnd: ONE_MONTH_ON,
            billingAnchorDay: 31,
            billingTimeZone: BERLIN,
        });
    });

    test('in UTC at the same moment is billed on the day it is in UTC', () => {
        const columns = columnsOfPeriodOpened(NIGHT, ONE_MONTH_ON, 'UTC');
        assert.deepEqual([columns.billingAnchorDay, columns.billingTimeZone], [30, 'UTC']);
    });

    test('after the first of its periods is billed on the day they count from', () => {
        const columns = columnsOfPeriodOpened(
            ONE_MONTH_ON,
            new Date('2026-03-30T22:30:00.000Z'),
            BERLIN,
            NIGHT,
        );
        assert.deepEqual(
            [columns.currentPeriodStart, columns.billingAnchorDay],
            [ONE_MONTH_ON, 31],
        );
    });

    test('without a zone is refused rather than counted in UTC', () => {
        assert.throws(() => columnsOfPeriodOpened(NIGHT, ONE_MONTH_ON, ''), RangeError);
        assert.throws(() => columnsOfPeriodOpened(NIGHT, ONE_MONTH_ON, 'Mars/Olympus'), RangeError);
    });
});

// @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
describe('a write that opens no window', () => {
    test('records nothing, and the period, the day and the zone stay as they are', () => {
        assert.equal(columnsOfPeriodOpened(null, null, BERLIN), null);
        assert.equal(columnsOfPeriodOpened(NIGHT, null, BERLIN), null);
    });
});
