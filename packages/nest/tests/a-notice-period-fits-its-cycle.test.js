import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { decideCancellation, noticeDaysFor } from '../dist/billing/index.js';

// How long a customer waits after saying they want out.
//
// One number governed both rhythms until 2026-08-27, and it could not be right
// for both: a fortnight of notice on a yearly contract is unusual, three months
// on a monthly one is void against a consumer. Worse, a notice longer than the
// period made every declaration "late" — the deadline it computed had always
// passed — and the remedy it applied was one period, which is less notice than
// was promised.
//
// Measured before the change, monthly cycle, period ending 31 March, 60 days of
// notice: declaring on the 1st gave 60 days, on the 15th gave 46, on the 30th
// gave 31. The operator had promised 60 in all three.

const DAY = 86_400_000;
const at = (s) => new Date(`${s}T00:00:00.000Z`);

const decide = (declaredOn, noticePeriodDays, overrides = {}) =>
    decideCancellation({
        now: at(declaredOn),
        currentPeriodEnd: at('2026-03-31'),
        minimumTermUntil: null,
        billingCycle: 'MONTHLY',
        noticePeriodDays,
        timeZone: 'UTC',
        calendar: { timeZone: 'UTC', anchorDay: 31 },
        ...overrides,
    });

const daysBetween = (from, to) => Math.round((to.getTime() - at(from).getTime()) / DAY);

// @requirement SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice
describe('a notice longer than the period is served, not approximated', () => {
    // The three rows of the measurement, and the promise each has to keep.
    for (const declaredOn of ['2026-03-01', '2026-03-15', '2026-03-30']) {
        test(`declaring on ${declaredOn} still buys 60 days`, () => {
            const decision = decide(declaredOn, 60);
            assert.ok(
                daysBetween(declaredOn, decision.effectiveAt) >= 60,
                `only ${daysBetween(declaredOn, decision.effectiveAt)} days of notice were served`,
            );
        });
    }

    test('and it lands on a billing boundary, not sixty days from today', () => {
        // The notice is a floor, not the date itself: a subscription ends where
        // its periods end, so the customer is never billed for part of one.
        const decision = decide('2026-03-30', 60);
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-05-31');
    });

    test('the anchor survives the extra steps', () => {
        // Two steps across a short month. An anchor consumed on the way would
        // cut the customer short of a period they were charged for. Declared
        // on 29 January, the last day to cancel for the term ending 31 March.
        const decision = decide('2026-01-29', 60, {
            currentPeriodEnd: at('2026-01-31'),
            calendar: { timeZone: 'UTC', anchorDay: 31 },
        });
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-03-31');
    });
});

// @requirement SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice
describe('a port that does not store the billing day', () => {
    // `billingAnchorDay` is optional on the usage port, and a consumer's own
    // implementation may omit it. Without it every step reads its day from the
    // step before — which has already been clamped — so one February eats the
    // day and never returns it. Over one step that is invisible; over several
    // it compounds into a month the customer did not owe.

    const withoutAnchor = (declaredOn, noticePeriodDays, currentPeriodEnd) =>
        decideCancellation({
            now: at(declaredOn),
            currentPeriodEnd: at(currentPeriodEnd),
            minimumTermUntil: null,
            billingCycle: 'MONTHLY',
            noticePeriodDays,
            timeZone: 'UTC',
            calendar: { timeZone: 'UTC', anchorDay: null },
        });

    test('the fallback day is read once, not at every step', () => {
        // Term ends 31 January, 60 days of notice, declared on the 29th.
        // Re-reading gives 28 Feb → 28 Mar (still short: its last day to
        // cancel is 26 January) → 28 Apr. Keeping it gives 28 Feb → 31 Mar,
        // whose last day to cancel is the 29th.
        const decision = withoutAnchor('2026-01-29', 60, '2026-01-31');
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-03-31');
        assert.ok(daysBetween('2026-01-29', decision.effectiveAt) >= 60);
    });

    test('and a single step is unaffected, which is why this hid so long', () => {
        const decision = withoutAnchor('2026-01-30', 14, '2026-01-31');
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-02-28');
    });

    test('a stored anchor still wins over the fallback', () => {
        const decision = decideCancellation({
            now: at('2026-01-29'),
            currentPeriodEnd: at('2026-02-28'),
            minimumTermUntil: null,
            billingCycle: 'MONTHLY',
            noticePeriodDays: 60,
            timeZone: 'UTC',
            // The subscription is billed on the 31st; the period end was
            // clamped by February, and the stored anchor is what says so.
            calendar: { timeZone: 'UTC', anchorDay: 31 },
        });
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-03-31');
    });
});

// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
describe('a notice shorter than the period behaves as it always did', () => {
    test('declared in time, it ends with the period', () => {
        const decision = decide('2026-03-01', 14);
        assert.equal(decision.afterNoticeDeadline, false);
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-03-31');
    });

    test('declared too late, it ends one period on — which already serves it', () => {
        const decision = decide('2026-03-25', 14);
        assert.equal(decision.afterNoticeDeadline, true);
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-04-30');
        assert.ok(daysBetween('2026-03-25', decision.effectiveAt) >= 14);
    });

    test('the deadline is a real date, reachable by declaring earlier', () => {
        // With a notice longer than the period this was always in the past, so
        // "you missed the deadline" reached every customer, always — and a
        // warning that never stays silent is one nobody reads.
        const decision = decide('2026-03-01', 14);
        assert.ok(decision.noticeDeadline);
        assert.ok(decision.noticeDeadline > at('2026-03-01'));
    });

    test('no notice at all ends with the period, whenever it is declared', () => {
        for (const declaredOn of ['2026-03-01', '2026-03-30']) {
            const decision = decide(declaredOn, 0);
            assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-03-31');
            assert.equal(decision.afterNoticeDeadline, false);
            assert.equal(decision.noticeDeadline, null);
        }
    });

    test('a term already over ends now, not at a date in the past', () => {
        const decision = decide('2026-04-05', 14);
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2026-04-05');
    });
});

// @requirement SC-CANC-008 — No upper limit is placed on a notice period
describe('a year of notice on a yearly contract', () => {
    test('is served by one step, because a year of period covers it', () => {
        const decision = decideCancellation({
            now: at('2026-11-01'),
            currentPeriodEnd: at('2026-12-31'),
            minimumTermUntil: null,
            billingCycle: 'YEARLY',
            noticePeriodDays: 90,
            timeZone: 'UTC',
            calendar: { timeZone: 'UTC', anchorDay: 31 },
        });
        assert.equal(decision.effectiveAt.toISOString().slice(0, 10), '2027-12-31');
        assert.ok(daysBetween('2026-11-01', decision.effectiveAt) >= 90);
    });
});

// @requirement SC-CANC-006 — A notice period belongs to a rhythm, not to an installation
// @requirement SC-CANC-007 — The rhythm that decides the notice is the subscription's, not the plan's
describe('which of the two numbers applies', () => {
    // The rhythm of the contract decides, not of the plan somebody is looking
    // at: the same plan may be sold both ways.
    const periods = { monthly: 14, yearly: 90 };

    test('a monthly subscription is owed the monthly notice', () => {
        assert.equal(noticeDaysFor(periods, 'MONTHLY'), 14);
    });

    test('a yearly subscription is owed the yearly notice', () => {
        assert.equal(noticeDaysFor(periods, 'YEARLY'), 90);
    });

    // Two cases used to live here: a configuration naming only one rhythm,
    // and none at all. Both read as zero, and both are now unreachable —
    // `config/saas.yaml` requires `tenantBilling.cancellationNoticeDays` with
    // both members, so an application that leaves one out does not start. The
    // rule moved from "infer zero when reading" to "refuse when loading",
    // which is the stronger of the two, and it is checked where it now lives:
    // `plan-catalog-loader.test.js`, "a rhythm nobody named is refused".
    test('an explicit zero is a zero, not an absence', () => {
        assert.equal(noticeDaysFor({ monthly: 0, yearly: 90 }, 'MONTHLY'), 0);
        assert.equal(noticeDaysFor({ monthly: 0, yearly: 0 }, 'YEARLY'), 0);
    });
});
