import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PlanVersionsService, PlansService } from '../dist/catalog/index.js';
import { FakePlanRepository, FakeSubscriptionRepository } from '../dist/testing/index.js';

// PlanVersionsService — PlanVersion lifecycle.
// Strict mode check is inactive in Pack 2a (`warnings` is always empty);
// comes with Pack 2c.

async function setupWithPlan(planKey = 'STARTER', subscriptions = null) {
    const repo = new FakePlanRepository();
    const stem = new PlansService(repo);
    const versions = new PlanVersionsService(
        repo,
        null,
        { strictModeCheckMode: 'warn-only' },
        subscriptions,
    );
    const plan = await stem.createPlan({
        planKey,
        label: planKey,
    });
    return { repo, stem, versions, plan, subscriptions };
}

// @requirement SC-PLAN-002 — A plan has at most one unpublished draft at a time
// @requirement SC-PLAN-003 — A plan has at most one live version at a time
// @requirement SC-PLAN-005 — A version somebody has already bought cannot be edited
describe('PlanVersionsService — Lifecycle', () => {
    test('createPlanDraft + listPlanVersions returns v1 with publishedAt=null', async () => {
        const { versions, plan } = await setupWithPlan();
        const result = await versions.createPlanDraft({
            planId: plan.id,
            features: ['MEMBER_MGMT'],
            quotas: { members: 100 },
            monthlyNet: '9.90',
            yearlyNet: '99.00',
            changeNote: 'Initial v1',
        });
        assert.equal(result.planVersion.version, 1);
        assert.equal(result.planVersion.publishedAt, null);
        assert.equal(result.planVersion.planId, 'STARTER');
        assert.deepEqual(result.warnings, []);

        const list = await versions.listPlanVersions(plan.id);
        assert.equal(list.length, 1);
        assert.equal(list[0].id, result.planVersion.id);
    });

    test('createPlanDraft for a retired plan is refused as a plan that is not there', async () => {
        const { versions, stem, plan } = await setupWithPlan();
        await stem.softDeletePlan(plan.id);

        await assert.rejects(
            () =>
                versions.createPlanDraft({
                    planId: plan.id,
                    features: ['A'],
                    quotas: {},
                    monthlyNet: '5.00',
                    yearlyNet: '50.00',
                }),
            (error) => error.getResponse().code === 'PLAN_NOT_FOUND',
        );
    });

    test('a draft left over from before its plan was retired is not published', async () => {
        const { versions, stem, plan } = await setupWithPlan();
        const { planVersion: draft } = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await stem.softDeletePlan(plan.id);

        await assert.rejects(
            () => versions.publishPlanVersion(draft.id, {}),
            (error) => error.getResponse().code === 'PLAN_NOT_FOUND',
        );
        assert.equal((await versions.getPlanVersion(draft.id)).publishedAt, null);
    });

    test('createPlanDraft: second draft → UnprocessableEntity (max 1 draft)', async () => {
        const { versions, plan } = await setupWithPlan();
        await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await assert.rejects(
            () =>
                versions.createPlanDraft({
                    planId: plan.id,
                    features: ['B'],
                    quotas: {},
                    monthlyNet: '6.00',
                    yearlyNet: '60.00',
                }),
            (err) => {
                assert.equal(err.status, 422);
                return true;
            },
        );
    });

    test('createPlanDraft: unknown plan → NotFound', async () => {
        const { versions } = await setupWithPlan();
        await assert.rejects(
            () =>
                versions.createPlanDraft({
                    planId: 'not-existing-uuid',
                    features: [],
                    quotas: {},
                    monthlyNet: '1.00',
                    yearlyNet: '10.00',
                }),
            (err) => {
                assert.equal(err.status, 404);
                return true;
            },
        );
    });

    test('updatePlanDraft: changes features + quotas', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { members: 50 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const updated = await versions.updatePlanDraft(draft.planVersion.id, {
            features: ['A', 'B'],
            quotas: { members: 100 },
            monthlyNet: '7.00',
        });
        assert.deepEqual(updated.planVersion.features, ['A', 'B']);
        assert.equal(updated.planVersion.quotas.members, 100);
        assert.equal(updated.planVersion.monthlyNet, '7.00');
    });

    test('createPlanDraft: bundles default to [] when not provided', async () => {
        const { versions, plan } = await setupWithPlan();
        const result = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        assert.deepEqual(result.planVersion.bundles, []);
    });

    test('createPlanDraft + updatePlanDraft: bundles are persisted', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            bundles: ['COMMUNICATION_PRO'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        assert.deepEqual(draft.planVersion.bundles, ['COMMUNICATION_PRO']);

        const updated = await versions.updatePlanDraft(draft.planVersion.id, {
            bundles: ['COMMUNICATION_PRO', 'FINANCE_PLUS'],
        });
        assert.deepEqual(updated.planVersion.bundles, ['COMMUNICATION_PRO', 'FINANCE_PLUS']);
        // features stay unchanged when only bundles are provided
        assert.deepEqual(updated.planVersion.features, ['A', 'B']);

        const list = await versions.listPlanVersions(plan.id);
        assert.deepEqual(list[0].bundles, ['COMMUNICATION_PRO', 'FINANCE_PLUS']);
    });

    test('updatePlanDraft: published version → UnprocessableEntity', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: [],
            quotas: {},
            monthlyNet: '1.00',
            yearlyNet: '10.00',
        });
        await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        await assert.rejects(
            () =>
                versions.updatePlanDraft(draft.planVersion.id, {
                    features: ['NEW'],
                }),
            (err) => {
                assert.equal(err.status, 422);
                return true;
            },
        );
    });

    test('publishPlanVersion: first version → publishedAt + nonRegressive=true', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const published = await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        assert.notEqual(published.planVersion.publishedAt, null);
        assert.equal(published.planVersion.nonRegressive, true);
        assert.equal(published.planVersion.validFrom?.slice(0, 10), '2026-01-01');
    });

    test('publishPlanVersion: price 0.00 → 422 PLAN_VERSION_ZERO_PRICE (seed placeholder protection)', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '0.00',
            yearlyNet: '0.00',
        });
        await assert.rejects(
            () =>
                versions.publishPlanVersion(draft.planVersion.id, {
                    publishedByUserId: null,
                    validFrom: '2026-01-01',
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_VERSION_ZERO_PRICE');
                return true;
            },
        );
        // allowZeroPrice allows the special case (e.g. ENTERPRISE):
        const published = await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
            allowZeroPrice: true,
        });
        assert.notEqual(published.planVersion.publishedAt, null);
    });

    test('publishPlanVersion: second version sets previous to supersededAt', async () => {
        const { versions, plan } = await setupWithPlan();
        // v1 → publish
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        // v2 (additive → nonRegressive)
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Add B',
        });
        const published2 = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-06-01',
        });
        assert.notEqual(published2.planVersion.publishedAt, null);

        const list = await versions.listPlanVersions(plan.id);
        const v1After = list.find((v) => v.id === v1.planVersion.id);
        assert.notEqual(v1After.supersededAt, null, 'v1 must be superseded');
        // Auto succession: validUntil(v1) = validFrom(v2) - 1 day = 2026-05-31.
        assert.equal(v1After.validUntil?.slice(0, 10), '2026-05-31');
        const v2After = list.find((v) => v.id === v2.planVersion.id);
        assert.equal(v2After.supersededAt, null, 'v2 must be live');
        assert.equal(v2After.validUntil, null, 'v2 is the latest version → unlimited');
    });

    test('publishPlanVersion: validFrom must be strictly after predecessor → 422', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-06-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Add B',
        });
        await assert.rejects(
            () =>
                versions.publishPlanVersion(v2.planVersion.id, {
                    publishedByUserId: null,
                    validFrom: '2026-06-01', // == predecessor, not strictly after
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS');
                return true;
            },
        );
    });

    test('publishPlanVersion: without validFrom → 422 PLAN_VERSION_VALID_FROM_REQUIRED', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await assert.rejects(
            () =>
                versions.publishPlanVersion(draft.planVersion.id, {
                    publishedByUserId: null,
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_VALID_FROM_REQUIRED');
                return true;
            },
        );
    });

    test('publishPlanVersion: regressive version (feature removed) → 422 without forceRegressive', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: { users: 10 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        // v2 without feature B → regressive
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { users: 10 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Remove B',
        });
        await assert.rejects(
            () =>
                versions.publishPlanVersion(v2.planVersion.id, {
                    publishedByUserId: null,
                    validFrom: '2026-06-01',
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_REGRESSION');
                return true;
            },
        );
    });

    test('publishPlanVersion: forceRegressive lets regressive version through', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Force-Remove B',
        });
        const published = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            forceRegressive: true,
            validFrom: '2026-06-01',
        });
        assert.notEqual(published.planVersion.publishedAt, null);
        // changes list contains the removed feature
        assert.ok(
            (published.planVersion.publishedChanges ?? []).length > 0,
            'publishedChanges should contain the diff',
        );
    });

    // @requirement SC-PLAN-025 — Every quota a version carries counts as a limit that can be lowered
    test("publishPlanVersion: lowering an installation's own quota → 422", async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 100 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 50 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Halve the note allowance',
        });
        await assert.rejects(
            () =>
                versions.publishPlanVersion(v2.planVersion.id, {
                    publishedByUserId: null,
                    validFrom: '2026-06-01',
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_REGRESSION');
                assert.deepEqual(
                    err.response?.changes?.map((c) => [c.field, c.direction]),
                    [['quotas.notesMax', 'REGRESSION']],
                );
                return true;
            },
        );
    });

    // @requirement SC-PLAN-025 — Every quota a version carries counts as a limit that can be lowered
    test("publishPlanVersion: raising an installation's own quota publishes", async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 100 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 200 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Double the note allowance',
        });
        const published = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-06-01',
        });
        assert.notEqual(published.planVersion.publishedAt, null);
        assert.equal(published.planVersion.nonRegressive, true);
    });

    // @requirement SC-PLAN-025 — Every quota a version carries counts as a limit that can be lowered
    test("publishPlanVersion: forceRegressive lets an own quota's cut through", async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 100 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { notesMax: 50 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
            changeNote: 'Halve it anyway',
        });
        const published = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            forceRegressive: true,
            validFrom: '2026-06-01',
        });
        assert.equal(published.planVersion.nonRegressive, false);
        assert.deepEqual(
            (published.planVersion.publishedChanges ?? []).map((c) => c.field),
            ['quotas.notesMax'],
        );
    });

    for (const [method, ask] of [
        ['discardPlanDraft', (versions) => versions.discardPlanDraft('v-gone')],
        ['getPlanVersion', (versions) => versions.getPlanVersion('v-gone')],
        ['updatePlanDraft', (versions) => versions.updatePlanDraft('v-gone', {})],
        ['publishPlanVersion', (versions) => versions.publishPlanVersion('v-gone')],
        [
            'terminatePlanVersion',
            (versions) =>
                versions.terminatePlanVersion('v-gone', new Date('2099-01-01T23:59:59.000Z')),
        ],
    ]) {
        test(`${method}: a version that is gone is refused in the words of its code`, async () => {
            const { versions } = await setupWithPlan();
            await assert.rejects(
                () => ask(versions),
                (error) => {
                    assert.equal(error.getStatus(), 404);
                    assert.deepEqual(error.getResponse(), {
                        code: 'PLAN_VERSION_NOT_FOUND',
                        message: 'Version “v-gone” of the plan was not found.',
                        params: { versionId: 'v-gone' },
                    });
                    return true;
                },
            );
        });
    }

    test('getPlanVersion: NotFound for unknown ID', async () => {
        const { versions } = await setupWithPlan();
        await assert.rejects(
            () => versions.getPlanVersion('not-existing'),
            (err) => {
                assert.equal(err.status, 404);
                return true;
            },
        );
    });

    test('discardPlanDraft: draft → removed, listPlanVersions returns empty list', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.discardPlanDraft(draft.planVersion.id);
        const list = await versions.listPlanVersions(plan.id);
        assert.equal(list.length, 0);
    });

    test('discardPlanDraft: published version → 422 PLAN_VERSION_ALREADY_PUBLISHED', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        await assert.rejects(
            () => versions.discardPlanDraft(draft.planVersion.id),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_VERSION_ALREADY_PUBLISHED');
                return true;
            },
        );
    });

    test('discardPlanDraft: NotFound for unknown ID', async () => {
        const { versions } = await setupWithPlan();
        await assert.rejects(
            () => versions.discardPlanDraft('00000000-0000-0000-0000-000000000000'),
            (err) => {
                assert.equal(err.status, 404);
                return true;
            },
        );
    });

    // ── — gapless succession ──
    test('publishPlanVersion: gapless when predecessor has validUntil — successor must start the next day', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
            validUntil: '2026-05-31',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        // 2026-06-15 leaves a 14-day gap — must be blocked.
        await assert.rejects(
            () =>
                versions.publishPlanVersion(v2.planVersion.id, {
                    publishedByUserId: null,
                    validFrom: '2026-06-15',
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_VERSION_VALID_FROM_NOT_GAPLESS');
                assert.equal(err.response.requiredValidFrom, '2026-06-01');
                return true;
            },
        );
        // 2026-06-01 is the correct seamless continuation.
        const published = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-06-01',
        });
        assert.equal(published.planVersion.validFrom?.slice(0, 10), '2026-06-01');
    });

    // ── terminate (end plan version with endsAt) ──
    test('terminatePlanVersion: live version gets endsAt set', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        const terminated = await versions.terminatePlanVersion(draft.planVersion.id, future);
        assert.equal(terminated.endsAt, future.toISOString());
        // supersededAt must NOT be set (no auto-succession path).
        assert.equal(terminated.supersededAt, null);
        assert.notEqual(terminated.publishedAt, null);
    });

    test('terminatePlanVersion: idempotent — second call overwrites', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const future1 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        const future2 = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
        await versions.terminatePlanVersion(draft.planVersion.id, future1);
        const second = await versions.terminatePlanVersion(draft.planVersion.id, future2);
        assert.equal(second.endsAt, future2.toISOString());
    });

    test('terminatePlanVersion: date in the past → 422 PLAN_TERMINATE_DATE_NOT_FUTURE', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const past = new Date(Date.now() - 60 * 1000);
        await assert.rejects(
            () => versions.terminatePlanVersion(draft.planVersion.id, past),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_TERMINATE_DATE_NOT_FUTURE');
                // The end the operator picked, as the day it is, said to be a day.
                assert.deepEqual(err.response.params, { endsAt: past.toISOString().slice(0, 10) });
                assert.deepEqual(err.response.dayParams, ['endsAt']);
                // The diagnostic names the moment refused: its day alone would not
                // say why an end earlier on the same day is refused.
                assert.equal(
                    err.response.message,
                    `endsAt (${past.toISOString()}) must lie strictly in the future.`,
                );
                return true;
            },
        );
    });

    test('terminatePlanVersion: draft (publishedAt=null) → 422 PLAN_VERSION_NOT_PUBLISHED', async () => {
        const { versions, plan } = await setupWithPlan();
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await assert.rejects(
            () => versions.terminatePlanVersion(draft.planVersion.id, future),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_VERSION_NOT_PUBLISHED');
                return true;
            },
        );
    });

    test('terminatePlanVersion: superseded version → 422 PLAN_VERSION_SUPERSEDED', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-06-01',
        });
        // v1 is now superseded.
        const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await assert.rejects(
            () => versions.terminatePlanVersion(v1.planVersion.id, future),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response.code, 'PLAN_VERSION_SUPERSEDED');
                return true;
            },
        );
    });

    test('terminatePlanVersion: NotFound for unknown ID', async () => {
        const { versions } = await setupWithPlan();
        const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await assert.rejects(
            () => versions.terminatePlanVersion('not-existing', future),
            (err) => {
                assert.equal(err.status, 404);
                return true;
            },
        );
    });

    test('publishPlanVersion: gapless check not active when predecessor has no validUntil (auto succession)', async () => {
        const { versions, plan } = await setupWithPlan();
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-01-01',
            // no validUntil → null
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        // Any gap is allowed; auto succession sets
        // v1.validUntil = v2.validFrom - 1 day.
        const published = await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: '2026-09-15',
        });
        assert.equal(published.planVersion.validFrom?.slice(0, 10), '2026-09-15');
    });
});

// @requirement SC-PLAN-006 — Where it cannot be established that nobody is on a version, it stays frozen
// @requirement SC-PLAN-016 — A version can be given an end date, and it lies in the future
describe('PlanVersionsService — published-but-future editing (Pack 2c)', () => {
    // Day in the far future so tests always land in the "validFrom > now"
    // range regardless of the real date.
    const FUTURE = '2099-01-01';
    const FUTURE_NEXT = '2099-06-01';

    test('updatePlanDraft allows published-but-future version (latest, 0 subs)', async () => {
        const subs = new FakeSubscriptionRepository();
        const { versions, plan } = await setupWithPlan('STARTER', subs);
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: { users: 10 },
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const published = await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE,
        });
        // 0 subs → editable despite publishedAt != null
        const updated = await versions.updatePlanDraft(published.planVersion.id, {
            monthlyNet: '6.00',
        });
        assert.equal(updated.planVersion.monthlyNet, '6.00');
        assert.notEqual(updated.planVersion.publishedAt, null, 'published status is preserved');
    });

    test('updatePlanDraft blocks published-but-future version with subscription', async () => {
        const subs = new FakeSubscriptionRepository();
        const { versions, plan } = await setupWithPlan('STARTER', subs);
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const published = await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE,
        });
        subs.setPlanVersionCount(published.planVersion.id, 1);
        await assert.rejects(
            () => versions.updatePlanDraft(published.planVersion.id, { monthlyNet: '7.00' }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_NOT_EDITABLE');
                return true;
            },
        );
    });

    test('updatePlanDraft blocks published version that is not latest-in-chain', async () => {
        const subs = new FakeSubscriptionRepository();
        const { versions, plan } = await setupWithPlan('STARTER', subs);
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const v1Published = await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE,
        });
        const v2 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A', 'B'],
            quotas: {},
            // price and features additive → nonRegressive, no
            // forceRegressive needed (Pack 2c contract diff).
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        await versions.publishPlanVersion(v2.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE_NEXT,
        });
        // v1 is published-future-active but NOT latest-in-chain
        // (v2 is on top) → must stay frozen, otherwise v2 +
        // its diff against v1 become inconsistent.
        await assert.rejects(
            () => versions.updatePlanDraft(v1Published.planVersion.id, { monthlyNet: '8.00' }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_NOT_EDITABLE');
                return true;
            },
        );
    });

    // @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
    describe('the window of a version that is published and not on sale yet', () => {
        const entries = { features: ['A'], quotas: {}, monthlyNet: '5.00', yearlyNet: '50.00' };
        const window = ({ validFrom, validUntil }) => [validFrom, validUntil].map(dayOf);
        const dayOf = (moment) => moment && String(moment).slice(0, 10);

        /** v1 on sale, and v2 published to follow it on 1 June 2099. */
        async function followed() {
            const { versions, plan, repo } = await setupWithPlan(
                'STARTER',
                new FakeSubscriptionRepository(),
            );
            const publish = async (validFrom) => {
                const { planVersion } = await versions.createPlanDraft({
                    planId: plan.id,
                    ...entries,
                });
                const published = await versions.publishPlanVersion(planVersion.id, {
                    publishedByUserId: null,
                    validFrom,
                });
                return published.planVersion.id;
            };
            const v1 = await publish(FUTURE);
            const v2 = await publish(FUTURE_NEXT);
            return { versions, repo, v1, v2 };
        }

        for (const [what, sent, code] of [
            ['a day later', { validFrom: '2099-06-02' }, 'PLAN_VERSION_VALID_FROM_NOT_GAPLESS'],
            ['a day earlier', { validFrom: '2099-05-31' }, 'PLAN_VERSION_VALID_FROM_NOT_GAPLESS'],
            [
                'onto the first day of the version before',
                { validFrom: FUTURE },
                'PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS',
            ],
            ['to no first day', { validFrom: null }, 'PLAN_VERSION_VALID_FROM_REQUIRED'],
            [
                'to an end on its first day',
                { validUntil: FUTURE_NEXT },
                'PLAN_VERSION_VALID_UNTIL_BEFORE_FROM',
            ],
        ]) {
            test(`is not moved ${what}, and nothing is stored`, async () => {
                const { versions, v2 } = await followed();
                await assert.rejects(
                    () => versions.updatePlanDraft(v2, { monthlyNet: '7.00', ...sent }),
                    (error) => error.getResponse().code === code,
                );
                const stored = await versions.getPlanVersion(v2);
                assert.equal(stored.monthlyNet, '5.00');
                assert.deepEqual(window(stored), [FUTURE_NEXT, null]);
            });
        }

        test('takes an end after its first day', async () => {
            const { versions, v2 } = await followed();
            await versions.updatePlanDraft(v2, { validUntil: '2099-06-02' });
            assert.deepEqual(window(await versions.getPlanVersion(v2)), [
                FUTURE_NEXT,
                '2099-06-02',
            ]);
        });

        test('is sent back as it stands with another price', async () => {
            const { versions, v2 } = await followed();
            const { planVersion } = await versions.updatePlanDraft(v2, {
                monthlyNet: '7.00',
                validFrom: FUTURE_NEXT,
                validUntil: null,
            });
            assert.equal(planVersion.monthlyNet, '7.00');
        });

        test('that an earlier write left with a gap keeps neither a price nor the right day from being stored', async () => {
            const { versions, repo, v2 } = await followed();
            await repo.updatePlanVersionDraft(v2, { validFrom: '2099-07-01' });

            const priced = await versions.updatePlanDraft(v2, {
                monthlyNet: '7.00',
                validFrom: '2099-07-01',
            });
            assert.equal(priced.planVersion.monthlyNet, '7.00');
            await versions.updatePlanDraft(v2, { validFrom: FUTURE_NEXT });
            assert.deepEqual(window(await versions.getPlanVersion(v2)), [FUTURE_NEXT, null]);
        });

        test('that an earlier write left with a gap takes an end, and is not asked about its start', async () => {
            const { versions, repo, v2 } = await followed();
            await repo.updatePlanVersionDraft(v2, { validFrom: '2099-07-01' });

            await versions.updatePlanDraft(v2, { validUntil: '2099-12-31' });
            assert.deepEqual(window(await versions.getPlanVersion(v2)), [
                '2099-07-01',
                '2099-12-31',
            ]);
        });

        describe('of a first version', () => {
            const dayFromToday = (days) =>
                new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

            async function first() {
                const { versions, plan } = await setupWithPlan(
                    'STARTER',
                    new FakeSubscriptionRepository(),
                );
                const { planVersion } = await versions.createPlanDraft({
                    planId: plan.id,
                    ...entries,
                });
                await versions.publishPlanVersion(planVersion.id, {
                    publishedByUserId: null,
                    validFrom: FUTURE,
                });
                return { versions, v1: planVersion.id };
            }

            for (const [when, days] of [
                ['tomorrow', 1],
                ['a year from now', 365],
            ]) {
                test(`moves to ${when}, since nothing ends the day before it`, async () => {
                    const { versions, v1 } = await first();
                    const day = dayFromToday(days);
                    await versions.updatePlanDraft(v1, { validFrom: day });
                    assert.deepEqual(window(await versions.getPlanVersion(v1)), [day, null]);
                });
            }

            for (const [when, days] of [
                ['today', 0],
                ['yesterday', -1],
            ]) {
                test(`does not move to ${when}: nobody confirmed that sale`, async () => {
                    const { versions, v1 } = await first();
                    await assert.rejects(
                        () => versions.updatePlanDraft(v1, { validFrom: dayFromToday(days) }),
                        (error) =>
                            error.getResponse().code === 'PLAN_VERSION_VALID_FROM_NOT_FUTURE',
                    );
                    assert.deepEqual(window(await versions.getPlanVersion(v1)), [FUTURE, null]);
                });
            }
        });

        test('of a draft is judged when it is published, not before', async () => {
            const { versions, plan } = await setupWithPlan();
            const { planVersion } = await versions.createPlanDraft({
                planId: plan.id,
                ...entries,
            });
            const updated = await versions.updatePlanDraft(planVersion.id, { validFrom: null });
            assert.equal(updated.planVersion.validFrom, null);
        });
    });

    test('listPlanVersions annotates isLatestInChain + subscriptionCount on the latest version', async () => {
        const subs = new FakeSubscriptionRepository();
        const { versions, plan } = await setupWithPlan('STARTER', subs);
        const v1 = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const v1Published = await versions.publishPlanVersion(v1.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE,
        });
        subs.setPlanVersionCount(v1Published.planVersion.id, 3);

        const list = await versions.listPlanVersions(plan.id);
        const v1Row = list.find((v) => v.id === v1Published.planVersion.id);
        assert.equal(v1Row.isLatestInChain, true);
        assert.equal(v1Row.subscriptionCount, 3);
    });

    test('updatePlanDraft fail-closed without SubscriptionRepository', async () => {
        // Without a registered SubscriptionRepository the service must NOT
        // make a published-but-future version editable — otherwise a
        // production configuration sneaks past.
        const { versions, plan } = await setupWithPlan('STARTER');
        const draft = await versions.createPlanDraft({
            planId: plan.id,
            features: ['A'],
            quotas: {},
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        });
        const published = await versions.publishPlanVersion(draft.planVersion.id, {
            publishedByUserId: null,
            validFrom: FUTURE,
        });
        await assert.rejects(
            () => versions.updatePlanDraft(published.planVersion.id, { monthlyNet: '6.00' }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'PLAN_VERSION_NOT_EDITABLE');
                return true;
            },
        );
    });
});

describe('a plan repository that cannot say which version is on sale', () => {
    test('stops the plan editor at the start', () => {
        const repo = new FakePlanRepository();
        repo.findActivePlanVersion = undefined;
        assert.throws(
            () => new PlanVersionsService(repo, null, { strictModeCheckMode: 'warn-only' }, null),
            /PlanRepository\.findActivePlanVersion is missing/,
        );
    });
});
