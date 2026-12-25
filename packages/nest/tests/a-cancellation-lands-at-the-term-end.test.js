import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    advanceOneCycle,
    decideCancellation,
    decideCancellationFor,
} from '../dist/billing/index.js';

// Declaring a cancellation is never refused; the rules decide the date.
//
// Three facts feed that date: the minimum term committed to at activation, the
// notice period an installation may configure, and whether the declaration
// arrived before that window closed. The default notice period is zero, which
// makes the third fact impossible — most installations should leave it there.
//
// The case worth reading twice is the hard cut. A yearly term ending on
// 1 Jan 2027 with a fourteen-day window: a cancellation on 20 Dec 2026 lands on
// 1 Jan 2027, one on 24 Dec 2026 lands on 1 Jan 2028. Four days of difference,
// a year of consequence — which is why the page has to say which period it
// falls into before the customer confirms.

const YEAR_END = new Date('2027-01-01T00:00:00.000Z');

/** The calendar of a window counted in UTC, with no anchor recorded. */
const UTC = { timeZone: 'UTC', anchorDay: null };

const base = (overrides = {}) => ({
    now: new Date('2026-06-01T00:00:00.000Z'),
    currentPeriodEnd: YEAR_END,
    minimumTermUntil: YEAR_END,
    billingCycle: 'YEARLY',
    noticePeriodDays: 0,
    timeZone: 'UTC',
    calendar: UTC,
    ...overrides,
});

// @requirement SC-CANC-001 — A cancellation may always be declared
// @requirement SC-CANC-002 — A cancellation takes effect at the later of the period end and the commitment
// @requirement SC-CANC-005 — There is no notice period until an installation names one
describe('with no notice period, which is the default', () => {
    test('a cancellation lands at the end of the term', () => {
        const decision = decideCancellation(base());
        assert.deepEqual(decision.effectiveAt, YEAR_END);
        assert.equal(decision.afterNoticeDeadline, false);
        assert.equal(decision.noticeDeadline, null);
    });

    test('the last day of the term is still in time', () => {
        // The whole point of the default: there is no door to be shut out of.
        const decision = decideCancellation(base({ now: new Date('2026-12-31T23:00:00.000Z') }));
        assert.deepEqual(decision.effectiveAt, YEAR_END);
        assert.equal(decision.afterNoticeDeadline, false);
    });
});

// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
// @requirement SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice
describe('with a notice period configured', () => {
    const withNotice = (now) => decideCancellation(base({ now, noticePeriodDays: 14 }));

    test('before the window closes, nothing changes', () => {
        const decision = withNotice(new Date('2026-12-17T00:00:00.000Z'));
        assert.deepEqual(decision.effectiveAt, YEAR_END);
        assert.equal(decision.afterNoticeDeadline, false);
        assert.deepEqual(decision.noticeDeadline, new Date('2026-12-18T00:00:00.000Z'));
    });

    // @requirement SC-CANC-035 — The last day to cancel counts in full
    test('on the last day to cancel, to its last moment, still in time', () => {
        // A boundary decided deliberately rather than by whichever comparison
        // got written first: the term's last day is 31 December, fourteen
        // days before it is 17 December, and that day counts in full — the
        // deadline is the first moment that does not.
        const decision = withNotice(new Date('2026-12-17T23:59:59.999Z'));
        assert.deepEqual(decision.effectiveAt, YEAR_END);
        assert.equal(decision.afterNoticeDeadline, false);
    });

    // @requirement SC-CANC-035 — The last day to cancel counts in full
    test('from the first moment of the next day, a whole period later', () => {
        const decision = withNotice(new Date('2026-12-18T00:00:00.000Z'));
        assert.deepEqual(decision.effectiveAt, new Date('2028-01-01T00:00:00.000Z'));
        assert.equal(decision.afterNoticeDeadline, true);
    });

    test('a monthly term moves by a month, not by a year', () => {
        const monthEnd = new Date('2026-07-01T00:00:00.000Z');
        const decision = decideCancellation({
            now: new Date('2026-06-25T00:00:00.000Z'),
            currentPeriodEnd: monthEnd,
            minimumTermUntil: monthEnd,
            billingCycle: 'MONTHLY',
            noticePeriodDays: 14,
            timeZone: 'UTC',
            calendar: UTC,
        });
        assert.equal(decision.afterNoticeDeadline, true);
        assert.deepEqual(decision.effectiveAt, new Date('2026-08-01T00:00:00.000Z'));
    });
});

// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
// @requirement SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice
describe('too late for a term that ends beside a scheduled change', () => {
    const at = (day) => new Date(`${day}T00:00:00.000Z`);
    /** By the month, its term ending on 1 January, and a change to the year on `changesOn`. */
    const lands = (changesOn, { noticePeriodDays = 14 } = {}) =>
        decideCancellation({
            now: at('2026-12-25'),
            currentPeriodEnd: at('2027-01-01'),
            minimumTermUntil: at('2027-01-01'),
            billingCycle: 'MONTHLY',
            noticePeriodDays,
            timeZone: 'UTC',
            calendar: UTC,
            windowAChangeOpens: {
                at: at(changesOn),
                cycle: 'YEARLY',
                calendar: { timeZone: 'UTC', anchorDay: at(changesOn).getUTCDate() },
            },
        }).effectiveAt;

    for (const [what, changesOn, given, landsOn] of [
        ['a change overdue since before it: from the change', '2026-12-01', {}, '2027-12-01'],
        ['a change as the term ends: from there', '2027-01-01', {}, '2028-01-01'],
        ['a change after it, one month on: from the change', '2027-02-01', {}, '2027-02-01'],
        [
            'a notice longer than the year: the first year from the change that serves it',
            '2026-12-01',
            { noticePeriodDays: 400 },
            '2028-12-01',
        ],
        ['a change due this moment', '2026-12-25', {}, '2027-12-25'],
    ]) {
        test(what, () => {
            assert.deepEqual(lands(changesOn, given), at(landsOn));
        });
    }
});

// @requirement SC-CANC-002 — A cancellation takes effect at the later of the period end and the commitment
// @requirement SC-SUB-002 — The minimum term is the billing period that was chosen, and it starts at activation
describe('when the term and the period disagree', () => {
    test('the later of the two decides', () => {
        // They part company once a notice period has pushed a term past the
        // period it started in. Taking the period end alone would let a
        // customer out of a commitment they are still inside.
        const decision = decideCancellation(
            base({ currentPeriodEnd: new Date('2026-07-01T00:00:00.000Z') }),
        );
        assert.deepEqual(decision.termEndsAt, YEAR_END);
        assert.deepEqual(decision.effectiveAt, YEAR_END);
    });

    test('a subscription with no term at all falls back to the period', () => {
        const decision = decideCancellation(base({ minimumTermUntil: null }));
        assert.deepEqual(decision.effectiveAt, YEAR_END);
    });
});

// @requirement SC-CANC-042 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('when nothing is left to run', () => {
    test('a term already past lands the cancellation now', () => {
        // Deferring to a date in the past would report something the reader has
        // to reason about backwards.
        const now = new Date('2027-06-01T00:00:00.000Z');
        const decision = decideCancellation(base({ now }));
        assert.deepEqual(decision.effectiveAt, now);
        assert.equal(decision.afterNoticeDeadline, false);
    });

    test('no dates at all is the same answer', () => {
        const now = new Date('2026-06-01T00:00:00.000Z');
        const decision = decideCancellation(
            base({ now, currentPeriodEnd: null, minimumTermUntil: null }),
        );
        assert.deepEqual(decision.effectiveAt, now);
    });
});

// @requirement SC-SUB-004 — A short month does not move the billing day
describe('a period boundary on a month end stays on a month end', () => {
    // `setUTCMonth` does not clamp, it overflows: 31 January plus one month is
    // 3 March. Pre-existing, and invisible while the result was only a period
    // boundary — a cancellation now reports it to a customer as the day their
    // contract ends, and "3 March" for a contract that started on 31 January
    // is the kind of date somebody disputes.
    const advance = (iso, cycle) =>
        advanceOneCycle(new Date(iso), cycle, UTC).toISOString().slice(0, 10);

    test('31 January plus a month is the end of February', () => {
        assert.equal(advance('2026-01-31T00:00:00.000Z', 'MONTHLY'), '2026-02-28');
    });

    test('and in a leap year, the 29th', () => {
        assert.equal(advance('2028-01-31T00:00:00.000Z', 'MONTHLY'), '2028-02-29');
    });

    test('31 March plus a month is 30 April', () => {
        assert.equal(advance('2026-03-31T00:00:00.000Z', 'MONTHLY'), '2026-04-30');
    });

    test('29 February plus a year is 28 February', () => {
        assert.equal(advance('2028-02-29T00:00:00.000Z', 'YEARLY'), '2029-02-28');
    });

    test('a day that exists in both months is untouched', () => {
        // The clamp must not move a date that needed no moving.
        assert.equal(advance('2026-01-15T00:00:00.000Z', 'MONTHLY'), '2026-02-15');
    });

    test('December rolls into the next year', () => {
        // The month arithmetic crosses the year boundary; `Date.UTC` with month
        // 12 is January of the next year, which is what makes the day count
        // right rather than accidentally right.
        assert.equal(advance('2026-12-31T00:00:00.000Z', 'MONTHLY'), '2027-01-31');
    });
});

// @requirement SC-SPEC-002 — Cancelling during a trial ends the trial, and no sooner
// @requirement SC-SPEC-003 — A notice period never applies to a trial
describe('a trial has an end, not a term', () => {
    // A trial has a period end like every other subscription — the visual
    // fixture in this repository sets one — and reading it as a term makes the
    // two rules a customer meets disagree with each other: a plan change during
    // a trial takes effect at once because there is nothing to protect, while a
    // cancellation was measured against a commitment that does not exist.
    const DAY = 86_400_000;
    const trialEnds = new Date('2026-06-06T00:00:00.000Z');
    const trial = (overrides = {}) => ({
        status: 'TRIAL',
        billingCycle: 'YEARLY',
        currentPeriodEnd: trialEnds,
        minimumTermUntil: null,
        trialEndsAt: trialEnds,
        ...overrides,
    });
    const now = new Date(trialEnds.getTime() - 5 * DAY);

    test('the cancellation lands when the trial does', () => {
        const decision = decideCancellationFor(trial(), now, 0);
        assert.deepEqual(decision.effectiveAt, trialEnds);
    });

    test('a notice period does not buy a billing cycle', () => {
        // Five days from the end with a fortnight's notice: for a term this is
        // past the deadline and lands a period later. A customer ending a
        // yearly-cycle trial would have bought a year by cancelling it.
        const decision = decideCancellationFor(trial(), now, 14);
        assert.deepEqual(decision.effectiveAt, trialEnds);
        assert.equal(decision.afterNoticeDeadline, false);
        assert.equal(decision.noticeDeadline, null);
    });

    test('and a paid term five days out still does', () => {
        // The premise: the exemption is the trial, not the arithmetic.
        const decision = decideCancellationFor(trial({ status: 'ACTIVE' }), now, 14, 'UTC');
        assert.deepEqual(decision.effectiveAt, advanceOneCycle(trialEnds, 'YEARLY', UTC));
        assert.equal(decision.afterNoticeDeadline, true);
    });

    test('a trial with no dates at all still lands now', () => {
        const decision = decideCancellationFor(
            trial({ currentPeriodEnd: null, trialEndsAt: null }),
            now,
            14,
        );
        assert.deepEqual(decision.effectiveAt, now);
    });
});
