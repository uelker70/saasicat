import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEntitlementPlan } from '../dist/entitlement/index.js';

const NOW = new Date('2026-05-08T12:00:00Z');

// @requirement SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's
// @requirement SC-SPEC-006 — A pilot arrangement outranks every other way of resolving what a tenant may do
// @requirement SC-SPEC-009 — A subscription waiting on a negotiated contract falls back to a named interim plan
describe('resolveEntitlementPlan — Trial / Pilot / Pending', () => {
    test('Default: no override → subscription.plan', () => {
        const plan = resolveEntitlementPlan({ plan: 'STANDARD', status: 'ACTIVE' }, {}, NOW);
        assert.equal(plan, 'STANDARD');
    });

    test('Pilot: pilotEntitlementPlan overrides', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'STANDARD', status: 'ACTIVE', isPilot: true },
            { pilotEntitlementPlan: 'BUSINESS' },
            NOW,
        );
        assert.equal(plan, 'BUSINESS');
    });

    test('Pilot without config: falls back to subscription.plan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'STANDARD', status: 'ACTIVE', isPilot: true },
            {},
            NOW,
        );
        assert.equal(plan, 'STANDARD');
    });

    test('TRIAL: subscription.trialEntitlementPlan wins', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'BASIC', status: 'TRIAL', trialEntitlementPlan: 'PROFESSIONAL' },
            { defaultTrialEntitlementPlan: 'STANDARD' },
            NOW,
        );
        assert.equal(plan, 'PROFESSIONAL');
    });

    test('TRIAL without trialEntitlementPlan: falls back to defaultTrialEntitlementPlan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'BASIC', status: 'TRIAL', trialEntitlementPlan: null },
            { defaultTrialEntitlementPlan: 'PROFESSIONAL' },
            NOW,
        );
        assert.equal(plan, 'PROFESSIONAL');
    });

    test('TRIAL with no config at all: falls back to subscription.plan', () => {
        const plan = resolveEntitlementPlan({ plan: 'BASIC', status: 'TRIAL' }, {}, NOW);
        assert.equal(plan, 'BASIC');
    });

    test('PENDING_SALES: pendingSalesEntitlementPlan overrides', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'ENTERPRISE', status: 'PENDING_SALES' },
            { pendingSalesEntitlementPlan: 'PROFESSIONAL' },
            NOW,
        );
        assert.equal(plan, 'PROFESSIONAL');
    });

    test('Pending plan change: takes effect once pendingEffectiveAt is in the past', () => {
        const plan = resolveEntitlementPlan(
            {
                plan: 'PROFESSIONAL',
                status: 'ACTIVE',
                pendingPlan: 'STANDARD',
                pendingEffectiveAt: new Date('2026-05-07T00:00:00Z'),
            },
            {},
            NOW,
        );
        assert.equal(plan, 'STANDARD');
    });

    test('Pending plan change: does NOT take effect while pendingEffectiveAt is in the future', () => {
        const plan = resolveEntitlementPlan(
            {
                plan: 'PROFESSIONAL',
                status: 'ACTIVE',
                pendingPlan: 'STANDARD',
                pendingEffectiveAt: new Date('2026-06-01T00:00:00Z'),
            },
            {},
            NOW,
        );
        assert.equal(plan, 'PROFESSIONAL');
    });

    test('Pilot beats pending plan change: Pilot dominates', () => {
        const plan = resolveEntitlementPlan(
            {
                plan: 'STANDARD',
                status: 'ACTIVE',
                isPilot: true,
                pendingPlan: 'BASIC',
                pendingEffectiveAt: new Date('2026-05-07T00:00:00Z'),
            },
            { pilotEntitlementPlan: 'BUSINESS' },
            NOW,
        );
        assert.equal(plan, 'BUSINESS');
    });

    test('TRIAL beats pending plan change: Trial dominates', () => {
        const plan = resolveEntitlementPlan(
            {
                plan: 'BASIC',
                status: 'TRIAL',
                trialEntitlementPlan: 'PROFESSIONAL',
                pendingPlan: 'STANDARD',
                pendingEffectiveAt: new Date('2026-05-07T00:00:00Z'),
            },
            {},
            NOW,
        );
        assert.equal(plan, 'PROFESSIONAL');
    });
});

describe('resolveEntitlementPlan — the plan a contract records', () => {
    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('TRIAL: the plan booked, not the subscription’s trial plan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'BASIC', status: 'TRIAL', trialEntitlementPlan: 'PROFESSIONAL' },
            { defaultTrialEntitlementPlan: 'STANDARD' },
            NOW,
            { forContract: true },
        );
        assert.equal(plan, 'BASIC');
    });

    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('TRIAL: the plan booked, not the default trial plan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'BASIC', status: 'TRIAL', trialEntitlementPlan: null },
            { defaultTrialEntitlementPlan: 'PROFESSIONAL' },
            NOW,
            { forContract: true },
        );
        assert.equal(plan, 'BASIC');
    });

    // @requirement SC-SPEC-012 — A contract written during a pilot or while waiting on sales records the plan booked
    test('Pilot: the plan booked, not the pilot plan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'STANDARD', status: 'ACTIVE', isPilot: true },
            { pilotEntitlementPlan: 'BUSINESS' },
            NOW,
            { forContract: true },
        );
        assert.equal(plan, 'STANDARD');
    });

    // @requirement SC-SPEC-012 — A contract written during a pilot or while waiting on sales records the plan booked
    test('PENDING_SALES: the plan booked, not the interim plan', () => {
        const plan = resolveEntitlementPlan(
            { plan: 'ENTERPRISE', status: 'PENDING_SALES' },
            { pendingSalesEntitlementPlan: 'PROFESSIONAL' },
            NOW,
            { forContract: true },
        );
        assert.equal(plan, 'ENTERPRISE');
    });
});
