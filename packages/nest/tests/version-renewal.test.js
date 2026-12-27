import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeNextPeriod } from '../dist/billing/index.js';

const NOW = new Date('2026-05-08T12:00:00Z');
const justBefore = (day, month = 3) => new Date(Date.UTC(2026, month - 1, day) - 1);

// @requirement SC-SUB-005 — The billing day is fixed when a period opens and is never rewritten by a renewal
// @requirement SC-SUB-003 — A term renews by itself unless it was cancelled first
describe('computeNextPeriod', () => {
    // A declared cancellation used to stop the renewal, and that was right while
    // `canceledAt` doubled as the effective date. It no longer does: a
    // subscription cancelled in month three of a year still runs, is still
    // billed and still entitled until the term ends. Stopping its renewal would
    // end it nine months early — for the customer who said so politely in time.
    test('a declared cancellation does not stop the period from rolling', () => {
        const next = computeNextPeriod(
            {
                currentPeriodEnd: new Date('2026-04-01'),
                billingCycle: 'MONTHLY',
                canceledAt: new Date('2026-03-15'),
                canceledEffectiveAt: new Date('2026-06-01'),
            },
            NOW,
        );
        // On 8 May the period that runs is May's; the cancellation lands in June.
        assert.deepEqual(next.currentPeriodStart, new Date('2026-05-01'));
        assert.deepEqual(next.currentPeriodEnd, new Date('2026-06-01'));
    });

    test('a landed cancellation does', () => {
        assert.equal(
            computeNextPeriod(
                {
                    currentPeriodEnd: new Date('2026-04-01'),
                    billingCycle: 'MONTHLY',
                    canceledAt: new Date('2026-03-15'),
                    canceledEffectiveAt: new Date('2026-04-01'),
                },
                NOW,
            ),
            null,
        );
    });

    describe('a cancellation that landed while the window stands before it', () => {
        const left = {
            currentPeriodEnd: new Date('2026-03-16'),
            billingCycle: 'MONTHLY',
            billingAnchorDay: 16,
            billingTimeZone: null,
            canceledAt: new Date('2026-03-01'),
            canceledEffectiveAt: new Date('2026-04-26'),
            pendingEffectiveAt: null,
        };
        const roll = (overrides) => computeNextPeriod({ ...left, ...overrides }, NOW);
        const DUE = new Date('2026-04-16');
        const A_YEAR_BEFORE = new Date('2025-04-26');

        test('rolls to the period its last moment lies in, whole, and once', () => {
            const last = roll({});
            assert.deepEqual(last.currentPeriodStart, new Date('2026-04-16'));
            assert.deepEqual(last.currentPeriodEnd, new Date('2026-05-16'));
            assert.equal(roll(last), null);
        });

        test('on a boundary, to the period that ends there, and once', () => {
            const onTheDay = { canceledEffectiveAt: new Date('2026-04-16') };
            const last = roll(onTheDay);
            assert.deepEqual(last.currentPeriodStart, new Date('2026-03-16'));
            assert.deepEqual(last.currentPeriodEnd, new Date('2026-04-16'));
            assert.equal(roll({ ...onTheDay, ...last }), null);
        });

        for (const [what, overrides, moves] of [
            ['declared just before the window ended', { canceledAt: justBefore(16) }, true],
            ['declared as the window ended', { canceledAt: new Date('2026-03-16') }, true],
            ['declared just before it landed', { canceledAt: justBefore(26, 4) }, true],
            ['declared as it landed, at once', { canceledAt: new Date('2026-04-26') }, false],
            ['with no declaration on the row', { canceledAt: null }, false],
            [
                'on a row that holds the end as the declaration',
                { canceledAt: new Date('2026-04-26'), canceledEffectiveAt: null },
                false,
            ],
            [
                'beside a plan change due just before it',
                { pendingEffectiveAt: justBefore(26, 4) },
                false,
            ],
            [
                'beside a plan change due at it',
                { pendingEffectiveAt: new Date('2026-04-26') },
                true,
            ],
            [
                'where the row does not say whether a plan change is scheduled',
                { pendingEffectiveAt: undefined },
                false,
            ],
            [
                'beside a change into the year this end settles, which no run makes',
                { pendingEffectiveAt: DUE, pendingBillingCycle: 'YEARLY' },
                true,
            ],
            [
                'beside a change in the same rhythm, which a run still makes',
                { pendingEffectiveAt: DUE, pendingBillingCycle: 'MONTHLY' },
                false,
            ],
            [
                'beside a change that names no rhythm, which is one into the month',
                { pendingEffectiveAt: DUE, pendingBillingCycle: null },
                false,
            ],
            [
                'beside a change into the year whose first year is over as the end lands',
                { pendingEffectiveAt: A_YEAR_BEFORE, pendingBillingCycle: 'YEARLY' },
                false,
            ],
            [
                'beside one whose first year would end a millisecond after it',
                {
                    pendingEffectiveAt: new Date(A_YEAR_BEFORE.getTime() + 1),
                    pendingBillingCycle: 'YEARLY',
                },
                true,
            ],
        ]) {
            test(`${what}: ${moves ? 'rolls' : 'stays'}`, () => {
                assert.equal(roll(overrides) !== null, moves);
            });
        }
    });

    test('the renewed period is also the renewed commitment', () => {
        // The minimum term IS the billing period, and it renews with it. Read
        // back from the roll rather than reconstructed later from a start date
        // and a cycle, which is where the two would drift.
        const next = computeNextPeriod(
            {
                currentPeriodEnd: new Date('2026-04-01'),
                billingCycle: 'MONTHLY',
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            NOW,
        );
        assert.deepEqual(next.minimumTermUntil, next.currentPeriodEnd);
    });

    // @requirement SC-SUB-007 — A subscription with no period does not renew
    test('null when currentPeriodEnd null (Trial)', () => {
        assert.equal(
            computeNextPeriod(
                {
                    currentPeriodEnd: null,
                    billingCycle: 'YEARLY',
                    canceledAt: null,
                    canceledEffectiveAt: null,
                },
                NOW,
            ),
            null,
        );
    });

    test('null when currentPeriodEnd is in the future', () => {
        assert.equal(
            computeNextPeriod(
                {
                    currentPeriodEnd: new Date('2026-06-01'),
                    billingCycle: 'MONTHLY',
                    canceledAt: null,
                    canceledEffectiveAt: null,
                },
                NOW,
            ),
            null,
        );
    });

    test('rolls MONTHLY period +1 month (daily cron, periodEnd 1 day before now)', () => {
        // periodEndAfter iterates until the result is > `now`. With a
        // daily cron, periodEnd is typically 1 day before now → next
        // period = oldEnd + 1 cycle.
        const result = computeNextPeriod(
            {
                currentPeriodEnd: new Date('2026-05-07T12:00:00Z'),
                billingCycle: 'MONTHLY',
                canceledAt: null,
            },
            NOW,
        );
        assert.notEqual(result, null);
        assert.equal(result.currentPeriodStart.toISOString(), '2026-05-07T12:00:00.000Z');
        assert.equal(result.currentPeriodEnd.toISOString(), '2026-06-07T12:00:00.000Z');
    });

    test('rolls YEARLY period +1 year', () => {
        const result = computeNextPeriod(
            {
                currentPeriodEnd: new Date('2026-05-07T12:00:00Z'),
                billingCycle: 'YEARLY',
                canceledAt: null,
            },
            NOW,
        );
        assert.notEqual(result, null);
        assert.equal(result.currentPeriodEnd.toISOString(), '2027-05-07T12:00:00.000Z');
    });

    test('cron lag: with several missed periods, jumps to the period that runs now', () => {
        // If the cron was down for a while and periodEnd is already 2
        // months old, the function should jump directly to the period
        // that holds now. Otherwise the next cron run on the following day
        // would roll again. The window is one period and not the whole gap:
        // the account charges a window once.
        const result = computeNextPeriod(
            {
                currentPeriodEnd: new Date('2026-03-01T00:00:00Z'),
                billingCycle: 'MONTHLY',
                canceledAt: null,
            },
            NOW,
        );
        assert.deepEqual(result, {
            currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
            currentPeriodEnd: new Date('2026-06-01T00:00:00Z'),
            minimumTermUntil: new Date('2026-06-01T00:00:00Z'),
        });
    });
});
