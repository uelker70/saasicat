// Whether a retirement reminds a subscription, and when: once, 14 days before
// it takes effect, where staying put costs it something in the rhythm it is
// billed in then.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    retirementCostsTheSubscription,
    retirementReminderDueAt,
    retirementReminderIsDue,
} from '../dist/index.js';

const RETIRED = { monthlyNet: 49, yearlyNet: 490 };
const FEATURE_REMOVED = {
    field: 'features.removed',
    oldValue: ['exports'],
    newValue: [],
    direction: 'REGRESSION',
};
const FEATURE_ADDED = {
    field: 'features.added',
    oldValue: [],
    newValue: ['exports'],
    direction: 'IMPROVEMENT',
};
const QUOTA_LOWER = {
    field: 'quotas.users',
    oldValue: 10,
    newValue: 5,
    direction: 'REGRESSION',
};

/** A retirement onto a replacement priced as `prices`, with `changes` beside the prices. */
function retiring(prices, changes = []) {
    return {
        retired: RETIRED,
        replacement: { ...RETIRED, ...prices },
        changes,
        lastDayToCancel: '2026-06-30',
    };
}

// @requirement SC-SUB-034 — Where staying put costs something, a subscription is reminded once
describe('whether staying put costs a subscription something', () => {
    for (const [what, prices, changes, rhythm, costs] of [
        ['dearer in the rhythm it is billed in', { monthlyNet: 52 }, [], 'MONTHLY', true],
        ['a cent dearer in its rhythm', { monthlyNet: 49.01 }, [], 'MONTHLY', true],
        ['as dear in its rhythm', {}, [], 'MONTHLY', false],
        ['a cent cheaper in its rhythm', { monthlyNet: 48.99 }, [], 'MONTHLY', false],
        ['dearer only in the other rhythm', { yearlyNet: 520 }, [], 'MONTHLY', false],
        ['dearer in its rhythm, the yearly one', { yearlyNet: 520 }, [], 'YEARLY', true],
        ['not sold in its rhythm', { monthlyNet: null }, [], 'MONTHLY', true],
        [
            'cheaper, with a feature taken away',
            { monthlyNet: 45 },
            [FEATURE_REMOVED],
            'MONTHLY',
            true,
        ],
        ['as dear, with a quota lower', {}, [QUOTA_LOWER], 'MONTHLY', true],
        ['cheaper, with a feature added', { monthlyNet: 45 }, [FEATURE_ADDED], 'MONTHLY', false],
    ]) {
        test(`${what}`, () => {
            assert.equal(retirementCostsTheSubscription(retiring(prices, changes), rhythm), costs);
        });
    }
});

// @requirement SC-SUB-034 — Where staying put costs something, a subscription is reminded once
describe('when the reminder is due', () => {
    test('at the start of the day 14 calendar days before the day of the date', () => {
        assert.equal(
            retirementReminderDueAt(
                { effectiveAt: '2026-07-01T00:00:00.000Z' },
                'UTC',
            ).toISOString(),
            '2026-06-17T00:00:00.000Z',
        );
        // Across a turn of the year, and at whatever hour a subscription was
        // booked: the day counts, not the time of day.
        assert.equal(
            retirementReminderDueAt(
                { effectiveAt: '2027-01-01T09:30:00.000Z' },
                'UTC',
            ).toISOString(),
            '2026-12-18T00:00:00.000Z',
        );
    });

    for (const [what, effectiveAt, dueAt] of [
        // 00:30 on 1 November in Berlin, after the clocks went back on
        // 25 October: due from midnight on 18 October, still summer time.
        [
            'across the autumn change of clocks',
            '2026-10-31T23:30:00.000Z',
            '2026-10-17T22:00:00.000Z',
        ],
        // 00:30 on 1 April, after the clocks went forward on 29 March: due
        // from midnight on 18 March, winter time — not at 23:30 on the 17th.
        [
            'across the spring change of clocks',
            '2026-03-31T22:30:00.000Z',
            '2026-03-17T23:00:00.000Z',
        ],
    ]) {
        test(`in the installation's zone, ${what}`, () => {
            const notice = { effectiveAt };
            assert.equal(retirementReminderDueAt(notice, 'Europe/Berlin').toISOString(), dueAt);
            const due = new Date(dueAt);
            assert.equal(
                retirementReminderIsDue(notice, new Date(due.getTime() - 1), 'Europe/Berlin'),
                false,
                'the evening before',
            );
            assert.equal(
                retirementReminderIsDue(notice, due, 'Europe/Berlin'),
                true,
                'at midnight',
            );
        });
    }

    test('from that moment until the date, and not a millisecond either side', () => {
        const notice = { effectiveAt: '2026-07-01T00:00:00.000Z' };
        const dueAt = (iso) => retirementReminderIsDue(notice, new Date(iso), 'UTC');

        assert.deepEqual(
            [
                dueAt('2026-06-16T23:59:59.999Z'),
                dueAt('2026-06-17T00:00:00.000Z'),
                dueAt('2026-06-30T23:59:59.999Z'),
                dueAt('2026-07-01T00:00:00.000Z'),
            ],
            [false, true, true, false],
        );
    });
});
