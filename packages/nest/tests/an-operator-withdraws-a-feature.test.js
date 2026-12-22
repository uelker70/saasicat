import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { withdrawnFeaturesOf } from '@saasicat/core';

import {
    ACTOR,
    NOW,
    addOnVersion,
    bookingOf,
    codesOf,
    contractOf,
    planLine,
    planVersion,
    refusalOf,
    subscriptionOf,
    withdrawalRecord,
    withdrawalStore,
    withdrawing,
} from './helpers/feature-withdrawal-fixtures.js';
import { noticeRecord, sendingPort } from './helpers/version-notices.js';
import { PublicCatalogController, givenPlanCatalogSource } from '../dist/billing/index.js';

const ms = (date, delta) => new Date(date.getTime() + delta);
const DATE = new Date('2026-07-01T00:00:00.000Z');

/** What the operator announces for EXPORT from 1 July, after the preview of `service`. */
async function announcement(service, overrides = {}) {
    const preview = await service.preview('EXPORT', DATE, NOW);
    return {
        featureKey: 'EXPORT',
        reason: 'The export service has been switched off.',
        effectiveFrom: DATE,
        reductions: [{ kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 5 }],
        subscriptionIds: preview.reached.map((row) => row.subscriptionId),
        ...overrides,
    };
}

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('the preview of a withdrawal', () => {
    test('refuses a feature the catalogue does not know, before anything is read', async () => {
        const { service } = withdrawing({
            usage: {
                listBoundToVersion: async () => {
                    throw new Error('read');
                },
            },
        });
        const refusal = await refusalOf(service.preview('NO_SUCH_FEATURE', null, NOW));
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_FEATURE_UNKNOWN');
        assert.deepEqual(refusal.params, { featureKey: 'NO_SUCH_FEATURE' });
    });

    test('refuses a date before now, and takes now and a date ahead', async () => {
        const { service } = withdrawing();
        const refusal = await refusalOf(service.preview('EXPORT', ms(NOW, -1), NOW));
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_DATE_IN_PAST');
        assert.equal((await service.preview('EXPORT', NOW, NOW)).effectiveFrom, NOW.toISOString());
        assert.equal(
            (await service.preview('EXPORT', null, NOW)).effectiveFrom,
            NOW.toISOString(),
            'no date is now',
        );
        assert.equal(
            (await service.preview('EXPORT', DATE, NOW)).effectiveFrom,
            DATE.toISOString(),
        );
    });

    test('reaches a subscription on a plan version that grants the feature, with its line', async () => {
        const { service } = withdrawing({
            subscriptions: [
                subscriptionOf('t1'),
                subscriptionOf('t2', {
                    planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
                }),
            ],
            planVersions: [
                planVersion('pv-pro-1'),
                planVersion('pv-basic-1', { planId: 'BASIC', features: ['REPORTS'] }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(preview.feature, { key: 'EXPORT', label: 'Data export' });
        assert.deepEqual(preview.reached, [
            {
                tenantId: 't1',
                subscriptionId: 'sub-t1',
                status: 'ACTIVE',
                lines: [
                    {
                        line: 'plan',
                        key: 'PRO',
                        label: 'Pro',
                        subscriptionBundleId: null,
                        billingCycle: 'MONTHLY',
                        priceNet: 49,
                    },
                ],
                specialTerms: false,
            },
        ]);
        assert.deepEqual(
            preview.skipped,
            [],
            'Basic does not grant it, so it is not a subscription the withdrawal concerns',
        );
    });

    test('reaches through an old key a replaces chain carries to the feature', async () => {
        const { service } = withdrawing({
            planVersions: [planVersion('pv-pro-1', { features: ['OLD_EXPORT'] })],
            replaces: { OLD_EXPORT: 'EXPORT' },
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => row.subscriptionId),
            ['sub-t1'],
        );
    });

    test('does not count a draft that grants the feature', async () => {
        const { service } = withdrawing({
            planVersions: [planVersion('pv-pro-1', { publishedAt: null })],
        });
        assert.deepEqual((await service.preview('EXPORT', DATE, NOW)).reached, []);
    });

    test('reaches each booking of an add-on version that grants it, in its rhythm and price', async () => {
        const { service } = withdrawing({
            subscriptions: [
                subscriptionOf('t1', {
                    plan: 'BASIC',
                    planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
                }),
                subscriptionOf('t2', {
                    plan: 'BASIC',
                    planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
                }),
            ],
            planVersions: [planVersion('pv-basic-1', { planId: 'BASIC', features: ['REPORTS'] })],
            addOnVersions: [
                addOnVersion('bv-export-1', {
                    pricingOverrides: [{ planId: 'BASIC', monthlyNet: '8.00' }],
                }),
            ],
            bookings: [bookingOf('t1'), bookingOf('t2', { billingCycle: 'YEARLY' })],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => row.lines),
            [
                [
                    {
                        line: 'bundle',
                        key: 'EXPORT_PLUS',
                        label: 'Export plus',
                        subscriptionBundleId: 'sb-t1',
                        billingCycle: 'MONTHLY',
                        priceNet: 8,
                    },
                ],
                [
                    {
                        line: 'bundle',
                        key: 'EXPORT_PLUS',
                        label: 'Export plus',
                        subscriptionBundleId: 'sb-t2',
                        billingCycle: 'YEARLY',
                        priceNet: 100,
                    },
                ],
            ],
        );
    });

    test('leaves out a booking that ends by the date, and skips a subscription that does', async () => {
        const { service } = withdrawing({
            subscriptions: [
                subscriptionOf('t1'),
                subscriptionOf('t2', {
                    canceledAt: new Date('2026-05-01'),
                    canceledEffectiveAt: DATE,
                }),
                subscriptionOf('t3', {
                    canceledAt: new Date('2026-05-01'),
                    canceledEffectiveAt: ms(DATE, 1),
                }),
            ],
            bookings: [
                bookingOf('t1', { canceledAt: new Date('2026-05-01'), canceledEffectiveAt: DATE }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => [row.subscriptionId, row.lines.map((line) => line.line)]),
            [
                ['sub-t1', ['plan']],
                ['sub-t3', ['plan']],
            ],
            'the booking ending on the date is no line; a subscription ending a moment after is reached',
        );
        assert.deepEqual(preview.skipped, [
            { tenantId: 't2', subscriptionId: 'sub-t2', reason: 'ends-before' },
        ]);
    });

    test('reads the plan line from the contract in force, which is what is granted', async () => {
        const { service } = withdrawing({
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2')],
            contracts: [
                contractOf('t1', {
                    lineItems: [planLine({ featuresSnapshot: ['REPORTS'] })],
                    features: ['REPORTS'],
                }),
                contractOf('t2', {
                    lineItems: [planLine({ priceNet: 45, titleSnapshot: 'Pro (2025)' })],
                    features: ['EXPORT', 'REPORTS'],
                }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => [row.subscriptionId, row.lines]),
            [
                [
                    'sub-t2',
                    [
                        {
                            line: 'plan',
                            key: 'PRO',
                            label: 'Pro (2025)',
                            subscriptionBundleId: null,
                            billingCycle: 'MONTHLY',
                            priceNet: 45,
                        },
                    ],
                ],
            ],
            "a contract frozen without the feature does not hold it, whatever the version's row says",
        );
    });

    test('reaches special terms a contract in force records where no line grants the feature', async () => {
        const { service } = withdrawing({
            subscriptions: [
                subscriptionOf('t1', {
                    planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
                }),
            ],
            planVersions: [planVersion('pv-basic-1', { planId: 'BASIC', features: ['REPORTS'] })],
            contracts: [
                contractOf('t1', {
                    lineItems: [planLine({ sourceKey: 'BASIC', featuresSnapshot: ['REPORTS'] })],
                    features: ['REPORTS', 'EXPORT'],
                }),
            ],
        });
        const [row] = (await service.preview('EXPORT', DATE, NOW)).reached;
        assert.deepEqual(row, {
            tenantId: 't1',
            subscriptionId: 'sub-t1',
            status: 'ACTIVE',
            lines: [],
            specialTerms: true,
        });
    });

    test('names each plan and add-on in a rhythm it reaches, with how many and the lowest price', async () => {
        const { service } = withdrawing({
            subscriptions: [
                subscriptionOf('t1'),
                subscriptionOf('t2', {
                    planVersion: { id: 'pv-pro-2', planId: 'PRO', version: 2 },
                }),
                subscriptionOf('t3', { billingCycle: 'YEARLY' }),
            ],
            planVersions: [
                planVersion('pv-pro-1'),
                planVersion('pv-pro-2', { monthlyNet: '39.00' }),
            ],
            bookings: [bookingOf('t1')],
        });
        assert.deepEqual((await service.preview('EXPORT', DATE, NOW)).targets, [
            {
                kind: 'bundle',
                key: 'EXPORT_PLUS',
                label: 'Export plus',
                billingCycle: 'MONTHLY',
                lines: 1,
                lowestPriceNet: 10,
            },
            {
                kind: 'plan',
                key: 'PRO',
                label: 'Pro',
                billingCycle: 'MONTHLY',
                lines: 2,
                lowestPriceNet: 39,
            },
            {
                kind: 'plan',
                key: 'PRO',
                label: 'Pro',
                billingCycle: 'YEARLY',
                lines: 1,
                lowestPriceNet: 490,
            },
        ]);
    });

    test('is blocked while a withdrawal of the feature is not lifted, or lifted only after the date', async () => {
        const blockedBy = async (existing, date = DATE) =>
            codesOf(
                await withdrawing({ withdrawals: withdrawalStore(existing) }).service.preview(
                    'EXPORT',
                    date,
                    NOW,
                ),
            );
        assert.deepEqual(await blockedBy([withdrawalRecord()]), ['FEATURE_WITHDRAWAL_OPEN']);
        assert.deepEqual(await blockedBy([withdrawalRecord({ liftedFrom: ms(DATE, 1) })]), [
            'FEATURE_WITHDRAWAL_OVERLAPS',
        ]);
        assert.deepEqual(
            await blockedBy([withdrawalRecord({ liftedFrom: DATE })]),
            [],
            'lifted on the date',
        );
        assert.deepEqual(
            await blockedBy([
                withdrawalRecord({
                    effectiveFrom: new Date('2026-09-01'),
                    liftedFrom: new Date('2026-08-01'),
                }),
            ]),
            [],
            'one lifted before its own date never takes the feature away',
        );
        assert.deepEqual(await blockedBy([withdrawalRecord({ featureKey: 'REPORTS' })]), []);
        const overlap = (
            await withdrawing({
                withdrawals: withdrawalStore([
                    withdrawalRecord({ liftedFrom: new Date('2026-08-01') }),
                ]),
            }).service.preview('EXPORT', DATE, NOW)
        ).blockers[0];
        assert.deepEqual(overlap.params, { featureKey: 'EXPORT', date: '2026-08-01' });
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the day an earlier withdrawal is lifted from as the installation’s day', async () => {
        const { service } = withdrawing({
            withdrawals: withdrawalStore([withdrawalRecord({ liftedFrom: ms(DATE, 1) })]),
            // A millisecond past midnight UTC on 1 July is still 30 June in New York.
            settings: { timeZone: 'America/New_York' },
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        const [blocker] = preview.blockers;
        assert.equal(blocker.code, 'FEATURE_WITHDRAWAL_OVERLAPS');
        assert.equal(blocker.params.date, '2026-06-30');
        assert.deepEqual(blocker.dayParams, ['date']);
    });
});

// @requirement SC-SUB-043 — A withdrawal reaches the line a change scheduled before it brings a subscription to
describe('the preview of a withdrawal, where a change is scheduled', () => {
    const BASIC = { plan: 'BASIC', planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 } };
    const VERSIONS = [
        planVersion('pv-pro-1'),
        planVersion('pv-basic-1', {
            planId: 'BASIC',
            features: ['REPORTS'],
            monthlyNet: '19.00',
            yearlyNet: '190.00',
        }),
    ];
    const proLine = (billingCycle, priceNet) => ({
        line: 'plan',
        key: 'PRO',
        label: 'Pro',
        subscriptionBundleId: null,
        billingCycle,
        priceNet,
    });
    const linesOf = async (subscription, extra = {}) => {
        const { service } = withdrawing({
            subscriptions: [subscription],
            planVersions: VERSIONS,
            ...extra,
        });
        return (await service.preview('EXPORT', DATE, NOW)).reached.map((row) => row.lines);
    };

    test('reaches a subscription the change brings onto a version that grants the feature, with that line', async () => {
        const scheduled = subscriptionOf('t1', {
            ...BASIC,
            pendingPlan: 'PRO',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: DATE,
            pendingChangeVersionId: 'pv-pro-1',
        });
        assert.deepEqual(await linesOf(scheduled), [[proLine('MONTHLY', 49)]]);
    });

    test('reaches the plan in the rhythm the change brings it to, beside the one it holds', async () => {
        const scheduled = subscriptionOf('t1', {
            pendingPlan: 'PRO',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: new Date('2026-08-01T00:00:00.000Z'),
        });
        assert.deepEqual(await linesOf(scheduled), [
            [proLine('MONTHLY', 49), proLine('YEARLY', 490)],
        ]);
    });

    test('still tells a subscription the change takes away from the feature, with the line it holds', async () => {
        const scheduled = subscriptionOf('t1', {
            pendingPlan: 'BASIC',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: DATE,
            pendingChangeVersionId: 'pv-basic-1',
        });
        assert.deepEqual(await linesOf(scheduled), [[proLine('MONTHLY', 49)]]);
    });

    test('takes the newest version of another plan where the change names none', async () => {
        const scheduled = subscriptionOf('t1', {
            ...BASIC,
            pendingPlan: 'PRO',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: DATE,
        });
        assert.deepEqual(
            await linesOf(scheduled, {
                planVersions: [
                    ...VERSIONS.map((version) =>
                        version.id === 'pv-pro-1' ? { ...version, features: ['REPORTS'] } : version,
                    ),
                    planVersion('pv-pro-2', { version: 2, monthlyNet: '52.00' }),
                ],
            }),
            [[proLine('MONTHLY', 52)]],
        );
    });

    test('takes the lower price where a version change keeps plan and rhythm', async () => {
        const scheduled = subscriptionOf('t1', {
            pendingPlan: 'PRO',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: DATE,
            pendingChangeVersionId: 'pv-pro-2',
        });
        const { service } = withdrawing({
            subscriptions: [scheduled],
            planVersions: [
                ...VERSIONS,
                planVersion('pv-pro-2', { version: 2, monthlyNet: '39.00' }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => row.lines),
            [[proLine('MONTHLY', 39)]],
        );
        assert.equal(
            preview.targets.find((target) => target.key === 'PRO').lowestPriceNet,
            39,
            'and no reduction above what the line will cost',
        );
    });

    test('takes the lower price of a booking whose move keeps the feature', async () => {
        const { service } = withdrawing({
            subscriptions: [subscriptionOf('t1', BASIC)],
            planVersions: VERSIONS,
            addOnVersions: [
                addOnVersion('bv-export-1'),
                addOnVersion('bv-export-2', { version: 2, monthlyNet: '6.00' }),
            ],
            bookings: [
                bookingOf('t1', {
                    pendingBundleVersionId: 'bv-export-2',
                    pendingVersionEffectiveAt: DATE,
                }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => row.lines.map((line) => line.priceNet)),
            [[6]],
        );
    });

    test('reaches a booking the move brings onto an add-on version that grants the feature', async () => {
        const { service } = withdrawing({
            subscriptions: [subscriptionOf('t1', BASIC)],
            planVersions: VERSIONS,
            addOnVersions: [
                addOnVersion('bv-export-1', { features: [] }),
                addOnVersion('bv-export-2', { version: 2, monthlyNet: '12.00' }),
            ],
            bookings: [
                bookingOf('t1', {
                    pendingBundleVersionId: 'bv-export-2',
                    pendingVersionEffectiveAt: DATE,
                }),
            ],
        });
        const preview = await service.preview('EXPORT', DATE, NOW);
        assert.deepEqual(
            preview.reached.map((row) => row.lines),
            [
                [
                    {
                        line: 'bundle',
                        key: 'EXPORT_PLUS',
                        label: 'Export plus',
                        subscriptionBundleId: 'sb-t1',
                        billingCycle: 'MONTHLY',
                        priceNet: 12,
                    },
                ],
            ],
        );
    });
});

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('where withdrawing a feature is offered', () => {
    test('only where everybody a withdrawal reaches can be found', () => {
        assert.equal(withdrawing().service.available, true);
        assert.equal(
            withdrawing({ withBookings: false }).service.available,
            true,
            'nothing books add-ons',
        );
        assert.equal(
            withdrawing({ usage: { listBoundToVersion: undefined } }).service.available,
            false,
        );
        assert.equal(withdrawing({ usage: { listByIds: undefined } }).service.available, false);
        assert.equal(
            withdrawing({ bookingStore: { listOfVersion: undefined } }).service.available,
            false,
        );
    });

    test('and is refused by the routes elsewhere, before anything is read', async () => {
        const { service } = withdrawing({ usage: { listByIds: undefined } });
        assert.equal(
            (await refusalOf(service.preview('EXPORT', DATE, NOW))).code,
            'FEATURE_WITHDRAWAL_UNAVAILABLE',
        );
        assert.equal(
            (await refusalOf(service.lift('fw-1', null, ACTOR, NOW))).code,
            'FEATURE_WITHDRAWAL_UNAVAILABLE',
        );
    });
});

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('announcing a withdrawal', () => {
    test('records it, then a notice for each subscription with the mark that they were told, then tells each', async () => {
        const harness = withdrawing({
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2')],
            bookings: [bookingOf('t2')],
        });
        const { withdrawal, told, failed } = await harness.service.announce(
            await announcement(harness.service, {
                reductions: [
                    { kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 5 },
                    { kind: 'bundle', key: 'EXPORT_PLUS', billingCycle: 'MONTHLY', amountNet: 2.5 },
                ],
            }),
            ACTOR,
            NOW,
        );
        assert.equal(withdrawal.featureKey, 'EXPORT');
        assert.equal(
            withdrawal.effectiveFrom,
            DATE.toISOString(),
            'dated as the response carries it',
        );
        assert.equal(withdrawal.announcedBy, 'web:ops@example.com:admin');
        assert.deepEqual(harness.withdrawals.createdIn, [undefined], 'recorded on its own');
        assert.deepEqual(harness.withdrawals.markedIn, [harness.tx]);
        assert.deepEqual(
            harness.notices.recordedIn,
            [harness.tx],
            'notices on the transaction that marks them told',
        );
        assert.equal(withdrawal.toldAt, NOW.toISOString());
        assert.deepEqual([told, failed], [2, 0]);
        assert.equal(harness.invalidations, 1, 'every cached grant is read again');
        const sent = harness.port.sent.find((notice) => notice.subscriptionId === 'sub-t2');
        assert.deepEqual(sent, {
            kind: 'feature-withdrawn',
            tenantId: 't2',
            subscriptionId: 'sub-t2',
            withdrawalId: withdrawal.id,
            featureKey: 'EXPORT',
            featureLabel: 'Data export',
            reason: 'The export service has been switched off.',
            effectiveFrom: DATE.toISOString(),
            lines: [
                {
                    line: 'plan',
                    key: 'PRO',
                    label: 'Pro',
                    subscriptionBundleId: null,
                    billingCycle: 'MONTHLY',
                    reductionNet: 5,
                },
                {
                    line: 'bundle',
                    key: 'EXPORT_PLUS',
                    label: 'Export plus',
                    subscriptionBundleId: 'sb-t2',
                    billingCycle: 'MONTHLY',
                    reductionNet: 2.5,
                },
            ],
            specialTerms: false,
        });
        assert.deepEqual(
            harness.audited.map((entry) => [
                entry.action,
                entry.entityId,
                entry.changes.subscriptions,
            ]),
            [['FEATURE_WITHDRAW', withdrawal.id, 2]],
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('reaches a subscription that changed onto the feature while it was being announced', async () => {
        const subscriptions = [
            subscriptionOf('t1'),
            subscriptionOf('t2', {
                plan: 'BASIC',
                planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
            }),
        ];
        const harness = withdrawing({
            subscriptions,
            planVersions: [
                planVersion('pv-pro-1'),
                planVersion('pv-basic-1', { planId: 'BASIC', features: ['REPORTS'] }),
            ],
        });
        const shown = await announcement(harness.service);
        assert.deepEqual(shown.subscriptionIds, ['sub-t1']);
        // t2 moves onto Pro in the moment between the check and the record.
        const create = harness.withdrawals.create;
        harness.withdrawals.create = async (data, tx) => {
            subscriptions[1] = subscriptionOf('t2');
            return create(data, tx);
        };

        await harness.service.announce(shown, ACTOR, NOW);

        assert.deepEqual(harness.port.sent.map((notice) => notice.subscriptionId).sort(), [
            'sub-t1',
            'sub-t2',
        ]);
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('leaves who it reaches to the next run where recording them fails, which tells them', async () => {
        const harness = withdrawing();
        const record = harness.notices.record;
        harness.notices.record = async () => {
            throw new Error('the database went away');
        };
        const { withdrawal, told } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        assert.equal(withdrawal.toldAt, null, 'announced, nobody told yet');
        assert.equal(told, 0);
        assert.deepEqual(harness.port.sent, []);
        harness.notices.record = record;

        const run = await harness.service.sendUndelivered(ms(NOW, 60_000));

        assert.equal(run.told, 1);
        assert.deepEqual(
            harness.port.sent.map((notice) => [notice.kind, notice.subscriptionId]),
            [['feature-withdrawn', 'sub-t1']],
        );
        assert.ok((await harness.withdrawals.findById(withdrawal.id)).toldAt);
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('tells them once, where the run and the announcement tell them at the same moment', async () => {
        const harness = withdrawing({
            withdrawals: withdrawalStore([withdrawalRecord({ toldAt: null })]),
        });
        await Promise.all([
            harness.service.sendUndelivered(NOW),
            harness.service.sendUndelivered(NOW),
        ]);
        assert.deepEqual(
            harness.port.sent.map((notice) => [notice.kind, notice.subscriptionId]),
            [['feature-withdrawn', 'sub-t1']],
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('reaches nobody through a second telling that read it before the first was done', async () => {
        const subscriptions = [
            subscriptionOf('t1'),
            subscriptionOf('t2', {
                plan: 'BASIC',
                planVersion: { id: 'pv-basic-1', planId: 'BASIC', version: 1 },
            }),
        ];
        const harness = withdrawing({
            subscriptions,
            planVersions: [
                planVersion('pv-pro-1'),
                planVersion('pv-basic-1', { planId: 'BASIC', features: ['REPORTS'] }),
            ],
            withdrawals: withdrawalStore([withdrawalRecord({ toldAt: null })]),
        });
        await harness.service.sendUndelivered(NOW);
        // t2 moves onto Pro once its tenant could see the withdrawal, and a
        // second run that read the withdrawal before the first had told
        // anybody tells it again.
        subscriptions[1] = subscriptionOf('t2');
        harness.withdrawals.list = async () => [withdrawalRecord({ toldAt: null })];
        await harness.service.sendUndelivered(ms(NOW, 1000));

        assert.deepEqual(
            harness.port.sent.map((notice) => notice.subscriptionId),
            ['sub-t1'],
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('reports what was told where a run told them before the announcement could', async () => {
        const harness = withdrawing();
        const create = harness.withdrawals.create;
        harness.withdrawals.create = async (data, tx) => {
            const created = await create(data, tx);
            // The quarter-hourly run fires between the record and the telling.
            await harness.service.sendUndelivered(NOW);
            return created;
        };
        const { withdrawal, told } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        assert.equal(told, 1);
        assert.ok(withdrawal.toldAt);
        assert.deepEqual(
            harness.audited.map((entry) => [entry.action, entry.changes.subscriptions]),
            [['FEATURE_WITHDRAW', 1]],
        );
        assert.deepEqual(
            harness.port.sent.map((notice) => notice.subscriptionId),
            ['sub-t1'],
            'told once',
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('stands, audited, where reading who it reaches fails once it is recorded, and the run tells them', async () => {
        const subscriptions = [subscriptionOf('t1')];
        let reading = true;
        const harness = withdrawing({
            subscriptions,
            usage: {
                async listBoundToVersion(versionId) {
                    if (!reading) throw new Error('the database went away');
                    return subscriptions.filter(
                        (row) => row.subscription.planVersion.id === versionId,
                    );
                },
            },
        });
        const create = harness.withdrawals.create;
        harness.withdrawals.create = async (data, tx) => {
            const created = await create(data, tx);
            reading = false;
            return created;
        };

        const { withdrawal, told } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );

        assert.equal(withdrawal.toldAt, null, 'announced, nobody told yet');
        assert.equal(told, 0);
        assert.deepEqual(
            harness.audited.map((entry) => [entry.action, entry.changes.subscriptions]),
            [['FEATURE_WITHDRAW', null]],
            'and audited all the same',
        );
        reading = true;
        assert.equal((await harness.service.sendUndelivered(ms(NOW, 60_000))).told, 1);
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('leaves the run sending what is recorded where telling a withdrawal fails', async () => {
        const told = withdrawalRecord({ id: 'fw-told', featureKey: 'REPORTS' });
        const harness = withdrawing({
            withdrawals: withdrawalStore([withdrawalRecord({ toldAt: null }), told]),
            usage: {
                async listBoundToVersion() {
                    throw new Error('the database went away');
                },
            },
        });
        await harness.notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'feature-withdrawal-lifted',
                    subject: 'fw-told',
                    content: { kind: 'feature-withdrawal-lifted', subscriptionId: 'sub-t1' },
                },
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'feature-withdrawn',
                    subject: 'fw-told',
                    content: { kind: 'feature-withdrawn', subscriptionId: 'sub-t1' },
                },
            ],
            NOW,
        );

        const run = await harness.service.sendUndelivered(ms(NOW, 60 * 60_000));

        assert.equal(run.told, 2, 'the withdrawal told elsewhere, and its lift after it');
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('stands, audited, where reading it back after telling fails', async () => {
        const harness = withdrawing();
        harness.withdrawals.findById = async () => {
            throw new Error('the database went away');
        };
        const { told } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        assert.equal(told, 1);
        assert.deepEqual(
            harness.audited.map((entry) => [entry.action, entry.changes.subscriptions]),
            [['FEATURE_WITHDRAW', 1]],
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('leaves the run sending what is recorded where the withdrawals cannot be read', async () => {
        const harness = withdrawing();
        await harness.notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'feature-withdrawn',
                    subject: 'fw-existing',
                    content: { kind: 'feature-withdrawn', subscriptionId: 'sub-t1' },
                },
            ],
            NOW,
        );
        harness.withdrawals.list = async () => {
            throw new Error('the database went away');
        };
        assert.equal((await harness.service.sendUndelivered(ms(NOW, 60 * 60_000))).told, 1);
    });

    test('writes the reductions into the contract of each subscription with a line reduced', async () => {
        const written = [];
        const harness = withdrawing({
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2', { billingCycle: 'YEARLY' })],
            contractReductions: {
                recordReductions: async (tenantId, at) => {
                    written.push([tenantId, at.toISOString()]);
                    return 'written';
                },
            },
        });
        await harness.service.announce(await announcement(harness.service), ACTOR, NOW);
        assert.deepEqual(written, [['t1', NOW.toISOString()]], 'no reduction was named for yearly');
    });

    test('stands where writing a contract fails, which the journal does before it charges', async () => {
        const harness = withdrawing({
            contractReductions: {
                recordReductions: async () => {
                    throw new Error('database gone');
                },
            },
        });
        const { withdrawal, told } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        assert.equal(withdrawal.featureKey, 'EXPORT');
        assert.equal(told, 1, 'and the subscriber is told');
    });

    test('tells a line no reduction was named for that none applies', async () => {
        const harness = withdrawing({
            subscriptions: [subscriptionOf('t1', { billingCycle: 'YEARLY' })],
        });
        await harness.service.announce(
            await announcement(harness.service, { reductions: [] }),
            ACTOR,
            NOW,
        );
        assert.equal(harness.port.sent[0].lines[0].reductionNet, null);
    });

    test('refuses what is blocked, and keeps nothing', async () => {
        const harness = withdrawing({ withdrawals: withdrawalStore([withdrawalRecord()]) });
        const refusal = await refusalOf(
            harness.service.announce(await announcement(harness.service), ACTOR, NOW),
        );
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_OPEN');
        assert.equal(harness.withdrawals.rows.length, 1);
        assert.equal(harness.notices.rows.size, 0);
    });

    test('refuses a reduction for nothing it reaches, one named twice, or one above the lowest price', async () => {
        const refusedWith = async (reductions) => {
            const harness = withdrawing();
            const refusal = await refusalOf(
                harness.service.announce(
                    await announcement(harness.service, { reductions }),
                    ACTOR,
                    NOW,
                ),
            );
            assert.equal(harness.withdrawals.rows.length, 0, 'nothing is kept');
            return [refusal.code, refusal.params];
        };
        const plan = (fields) => ({
            kind: 'plan',
            key: 'PRO',
            billingCycle: 'MONTHLY',
            amountNet: 5,
            ...fields,
        });
        assert.deepEqual(await refusedWith([plan({ billingCycle: 'YEARLY' })]), [
            'FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED',
            { kind: 'plan', key: 'PRO', billingCycle: 'YEARLY' },
        ]);
        assert.deepEqual(
            (await refusedWith([plan({ kind: 'bundle' })]))[0],
            'FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED',
        );
        assert.deepEqual(
            (await refusedWith([plan(), plan({ amountNet: 4 })]))[0],
            'FEATURE_WITHDRAWAL_REDUCTION_NAMED_TWICE',
        );
        assert.deepEqual(await refusedWith([plan({ amountNet: 49.01 })]), [
            'FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE',
            { key: 'PRO', billingCycle: 'MONTHLY', price: 49, currency: 'EUR' },
        ]);
    });

    // @requirement SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money
    test('names the lowest price a reduction exceeds as an amount of the installation’s currency', async () => {
        const harness = withdrawing();
        const reductions = [
            { kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 49.01 },
        ];
        const refusal = await refusalOf(
            harness.service.announce(
                await announcement(harness.service, { reductions }),
                ACTOR,
                NOW,
            ),
        );
        assert.deepEqual(refusal.moneyParams, ['price']);
        assert.ok(
            refusal.message.endsWith('the lowest price it reduces, 49.00 EUR.'),
            refusal.message,
        );
    });

    test('takes a reduction of the whole lowest price', async () => {
        const harness = withdrawing();
        const { withdrawal } = await harness.service.announce(
            await announcement(harness.service, {
                reductions: [{ kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 49 }],
            }),
            ACTOR,
            NOW,
        );
        assert.deepEqual(withdrawal.reductions, [
            { kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 49 },
        ]);
    });

    test('refuses when the subscriptions it reaches are not the ones shown', async () => {
        const harness = withdrawing({
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2')],
        });
        const refusal = await refusalOf(
            harness.service.announce(
                await announcement(harness.service, { subscriptionIds: ['sub-t1'] }),
                ACTOR,
                NOW,
            ),
        );
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_PREVIEW_CHANGED');
        assert.deepEqual(
            refusal.preview.reached.map((row) => row.subscriptionId),
            ['sub-t1', 'sub-t2'],
        );
        assert.equal(harness.withdrawals.rows.length, 0);
    });

    test('lands once where another announcement got there first, and keeps nothing of its own', async () => {
        const withdrawals = withdrawalStore();
        const harness = withdrawing({ withdrawals });
        const input = await announcement(harness.service);
        // Another operator's withdrawal landed between this one's read and its
        // write: the database answers this one's insert with no row.
        withdrawals.create = async () => null;
        const refusal = await refusalOf(harness.service.announce(input, ACTOR, NOW));
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_OPEN');
        assert.equal(harness.notices.rows.size, 0, 'no notice of the one that did not land');
        assert.deepEqual(harness.port.sent, [], 'and nobody told');
        assert.equal(harness.invalidations, 0);
    });

    test('leaves a notice it could not send for the next run', async () => {
        const harness = withdrawing({
            port: sendingPort(() => {
                throw new Error('mail server down');
            }),
        });
        const { told, failed } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        assert.deepEqual([told, failed], [0, 1]);
        const retried = withdrawing({ notices: harness.notices, withdrawals: harness.withdrawals });
        assert.deepEqual(await retried.service.sendUndelivered(ms(NOW, 60 * 60_000)), {
            told: 1,
            failed: 0,
        });
        assert.equal(retried.port.sent[0].kind, 'feature-withdrawn');
    });
});

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('lifting a withdrawal', () => {
    async function announced(options = {}) {
        const harness = withdrawing(options);
        const { withdrawal } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        harness.port.sent.length = 0;
        harness.audited.length = 0;
        // Assigned, not spread: a spread would copy the count as it stands now.
        return Object.assign(harness, { withdrawal });
    }

    test('records the date, tells every subscription it reached that still runs', async () => {
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const harness = await announced({ subscriptions });
        // t2 ended at once meanwhile.
        subscriptions[1].subscription.canceledAt = NOW;
        subscriptions[1].subscription.canceledEffectiveAt = NOW;
        const later = ms(NOW, 60_000);

        const { withdrawal, told } = await harness.service.lift(
            harness.withdrawal.id,
            new Date('2026-08-01T00:00:00.000Z'),
            ACTOR,
            later,
        );

        assert.equal(withdrawal.liftedFrom, '2026-08-01T00:00:00.000Z');
        assert.equal(withdrawal.liftedAt, later.toISOString());
        assert.equal(withdrawal.liftedBy, 'web:ops@example.com:admin');
        assert.equal(told, 1);
        assert.deepEqual(harness.port.sent, [
            {
                kind: 'feature-withdrawal-lifted',
                tenantId: 't1',
                subscriptionId: 'sub-t1',
                withdrawalId: harness.withdrawal.id,
                featureKey: 'EXPORT',
                featureLabel: 'Data export',
                liftedFrom: '2026-08-01T00:00:00.000Z',
            },
        ]);
        assert.deepEqual(
            harness.audited.map((entry) => entry.action),
            ['FEATURE_WITHDRAWAL_LIFT'],
        );
        assert.equal(harness.invalidations, 2);
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('tells a withdrawal nobody was told of yet before it tells them it is lifted', async () => {
        const harness = withdrawing({
            withdrawals: withdrawalStore([
                withdrawalRecord({
                    effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
                    toldAt: null,
                }),
            ]),
        });
        await harness.service.lift('fw-existing', null, ACTOR, NOW);
        assert.deepEqual(
            harness.port.sent.map((notice) => [notice.kind, notice.subscriptionId]),
            [
                ['feature-withdrawn', 'sub-t1'],
                ['feature-withdrawal-lifted', 'sub-t1'],
            ],
        );
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('refuses to lift a withdrawal nobody could be told of yet, and lifts nothing', async () => {
        const harness = withdrawing({
            withdrawals: withdrawalStore([
                withdrawalRecord({
                    effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
                    toldAt: null,
                }),
            ]),
        });
        harness.notices.record = async () => {
            throw new Error('the database went away');
        };
        const refusal = await refusalOf(harness.service.lift('fw-existing', null, ACTOR, NOW));
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_NOT_TOLD_YET');
        assert.equal((await harness.withdrawals.findById('fw-existing')).liftedFrom, null);
        assert.deepEqual(harness.port.sent, []);
    });

    // @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
    test('tells a lift only to whom the withdrawal itself reached, and the rest after it', async () => {
        let down = true;
        const harness = withdrawing({
            port: sendingPort((notice) => {
                if (down && notice.kind === 'feature-withdrawn')
                    throw new Error('mail server down');
                return { recipients: ['admin@example.com'], channel: 'email' };
            }),
        });
        const kinds = () => harness.port.sent.map((notice) => notice.kind);
        const { withdrawal } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        await harness.service.lift(withdrawal.id, null, ACTOR, ms(NOW, 1000));
        await harness.service.sendUndelivered(ms(NOW, 60 * 60_000));
        assert.ok(
            !kinds().includes('feature-withdrawal-lifted'),
            'nothing of the lift while the withdrawal has not reached them',
        );

        down = false;
        await harness.service.sendUndelivered(ms(NOW, 2 * 60 * 60_000));
        assert.deepEqual(kinds().slice(-2), ['feature-withdrawn', 'feature-withdrawal-lifted']);
    });

    test('from now where no date is given; never from a date already past', async () => {
        const harness = await announced();
        const refusal = await refusalOf(
            harness.service.lift(harness.withdrawal.id, ms(NOW, -1), ACTOR, NOW),
        );
        assert.equal(refusal.code, 'FEATURE_WITHDRAWAL_LIFT_IN_PAST');
        const { withdrawal } = await harness.service.lift(harness.withdrawal.id, null, ACTOR, NOW);
        assert.equal(withdrawal.liftedFrom, NOW.toISOString());
    });

    test('refuses an unknown withdrawal, and one lifted already, naming its date', async () => {
        const harness = await announced();
        assert.equal(
            (await refusalOf(harness.service.lift('fw-none', null, ACTOR, NOW))).code,
            'FEATURE_WITHDRAWAL_NOT_FOUND',
        );
        await harness.service.lift(harness.withdrawal.id, DATE, ACTOR, NOW);
        const again = await refusalOf(
            harness.service.lift(harness.withdrawal.id, null, ACTOR, NOW),
        );
        assert.deepEqual(
            [again.code, again.params],
            ['FEATURE_WITHDRAWAL_ALREADY_LIFTED', { date: '2026-07-01' }],
        );
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the day it was lifted from as the installation’s day, and says it is a day', async () => {
        // Midnight UTC on 1 July is still 30 June in New York.
        const harness = await announced({ settings: { timeZone: 'America/New_York' } });
        await harness.service.lift(harness.withdrawal.id, DATE, ACTOR, NOW);
        const again = await refusalOf(
            harness.service.lift(harness.withdrawal.id, null, ACTOR, NOW),
        );
        assert.deepEqual(again.params, { date: '2026-06-30' });
        assert.deepEqual(again.dayParams, ['date']);
    });

    test('lifted meanwhile by another operator, keeps what they recorded', async () => {
        const harness = await announced();
        const lift = harness.withdrawals.lift;
        harness.withdrawals.lift = async (id, data, tx) => {
            await lift.call(harness.withdrawals, id, { ...data, liftedFrom: DATE });
            return lift.call(harness.withdrawals, id, data, tx);
        };
        const refusal = await refusalOf(
            harness.service.lift(harness.withdrawal.id, null, ACTOR, NOW),
        );
        assert.deepEqual(
            [refusal.code, refusal.params],
            ['FEATURE_WITHDRAWAL_ALREADY_LIFTED', { date: '2026-07-01' }],
        );
        assert.equal(
            [...harness.notices.rows.values()].filter(
                (row) => row.kind === 'feature-withdrawal-lifted',
            ).length,
            0,
            'and tells nobody',
        );
    });
});

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('the list of withdrawals', () => {
    test('says how many it reached, how many were told, and how many ended at once', async () => {
        const notices = noticeRecord();
        const endedAt = ms(NOW, 60_000);
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const harness = withdrawing({
            subscriptions,
            notices,
            port: sendingPort((notice) =>
                notice.subscriptionId === 'sub-t1'
                    ? { recipients: ['admin@t1.example'], channel: 'email' }
                    : { recipients: [], channel: 'email' },
            ),
        });
        const { withdrawal } = await harness.service.announce(
            await announcement(harness.service),
            ACTOR,
            NOW,
        );
        // t1 ended at once after it was told; t2's attempt left its record and ended nothing.
        Object.assign(subscriptions[0].subscription, {
            canceledAt: endedAt,
            canceledEffectiveAt: endedAt,
        });
        await notices.record(
            [endedAtOnce('t1', withdrawal.id, endedAt), endedAtOnce('t2', withdrawal.id, endedAt)],
            endedAt,
        );
        const [listed] = await harness.service.list();
        assert.equal(listed.id, withdrawal.id);
        assert.equal(listed.featureLabel, 'Data export');
        assert.deepEqual(
            listed.progress,
            { reached: 2, told: 1, endedAtOnce: 1 },
            'the end t2 recorded did not happen, and is not counted',
        );
    });
});

/** The record an attempt to end the subscription of `tenantId` at `at` leaves, ended or not. */
function endedAtOnce(tenantId, withdrawalId, at, subscriptionBundleId = null) {
    return {
        tenantId,
        subscriptionId: `sub-${tenantId}`,
        kind: 'ended-at-once',
        subject: `${subscriptionBundleId ?? `sub-${tenantId}`}@${at.toISOString()}`,
        content: {
            kind: 'ended-at-once',
            tenantId,
            subscriptionId: `sub-${tenantId}`,
            subscriptionBundleId,
            withdrawalId,
            featureKey: 'EXPORT',
            featureLabel: 'Data export',
            endedAt: at.toISOString(),
        },
    };
}

describe('an end at once, sent by the run', () => {
    // @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
    test('is told where the subscription or the booking ended at its moment, and never where the end failed', async () => {
        const notices = noticeRecord();
        const port = sendingPort();
        const ended = ms(NOW, 60_000);
        const failed = ms(NOW, 30_000);
        const harness = withdrawing({
            subscriptions: [
                subscriptionOf('t1', { canceledAt: ended, canceledEffectiveAt: ended }),
                subscriptionOf('t2'),
            ],
            notices,
            port,
            bookingStore: {
                async findById(id) {
                    return id === 'sb-t1'
                        ? bookingOf('t1', { canceledAt: ended, canceledEffectiveAt: ended })
                        : bookingOf('t2');
                },
            },
        });
        await notices.record(
            [
                // An attempt that failed before the one that ended it.
                endedAtOnce('t1', 'fw-1', failed),
                endedAtOnce('t1', 'fw-1', ended),
                endedAtOnce('t1', 'fw-1', ended, 'sb-t1'),
                // A booking whose end failed, and nothing ended since.
                endedAtOnce('t2', 'fw-1', ended, 'sb-t2'),
            ],
            NOW,
        );

        const run = await harness.service.sendUndelivered(ms(NOW, 3_600_000));

        assert.deepEqual(
            port.sent.map((notice) => [notice.subscriptionBundleId, notice.endedAt]),
            [
                [null, ended.toISOString()],
                ['sb-t1', ended.toISOString()],
            ],
        );
        assert.deepEqual(run, { told: 2, failed: 0 });
        assert.equal(
            (await harness.service.sendUndelivered(ms(NOW, 7_200_000))).told,
            0,
            'and the failed ones are not tried again as if they were due',
        );
    });

    // @requirement SC-CANC-029 — A tenant that ends its subscription at once is told the deletion day first
    test('hands the application the deletion day a notice names, and one recorded before notices named it as it was recorded', async () => {
        const notices = noticeRecord();
        const port = sendingPort();
        const ended = ms(NOW, 60_000);
        const harness = withdrawing({
            subscriptions: [
                subscriptionOf('t1', { canceledAt: ended, canceledEffectiveAt: ended }),
                subscriptionOf('t2', { canceledAt: ended, canceledEffectiveAt: ended }),
            ],
            notices,
            port,
        });
        const deletion = { readOnlyDays: 30, readOnlyUntil: '2026-07-14', deletesOn: '2026-07-15' };
        const naming = endedAtOnce('t1', 'fw-1', ended);
        await notices.record(
            [
                { ...naming, content: { ...naming.content, deletion } },
                endedAtOnce('t2', 'fw-1', ended),
            ],
            NOW,
        );

        await harness.service.sendUndelivered(ms(NOW, 3_600_000));

        assert.deepEqual(
            port.sent.map((notice) => [notice.tenantId, notice.deletion]),
            [
                ['t1', deletion],
                ['t2', undefined],
            ],
        );
    });
});

// @requirement SC-CAT-017 — A withdrawn feature is marked wherever a plan or an add-on is shown with what it includes
describe('the features a catalogue marks as withdrawn', () => {
    test('are those withdrawn now or from a date ahead, until they are lifted', () => {
        const marked = withdrawnFeaturesOf(
            [
                withdrawalRecord({ id: 'open', featureKey: 'A' }),
                withdrawalRecord({ id: 'ahead', featureKey: 'B', effectiveFrom: DATE }),
                withdrawalRecord({ id: 'lifting', featureKey: 'C', liftedFrom: ms(NOW, 1) }),
                withdrawalRecord({ id: 'lifted', featureKey: 'D', liftedFrom: NOW }),
                withdrawalRecord({
                    id: 'never',
                    featureKey: 'E',
                    effectiveFrom: DATE,
                    liftedFrom: ms(NOW, 1),
                }),
            ],
            NOW,
        );
        assert.deepEqual(marked.map((feature) => feature.featureKey).sort(), ['A', 'B', 'C']);
        assert.deepEqual(
            marked.find((feature) => feature.featureKey === 'C'),
            {
                featureKey: 'C',
                reason: 'The export service has been switched off.',
                effectiveFrom: '2026-06-01T00:00:00.000Z',
                liftedFrom: ms(NOW, 1).toISOString(),
            },
        );
    });
});

// @requirement SC-CAT-017 — A withdrawn feature is marked wherever a plan or an add-on is shown with what it includes
describe('the public feature registry', () => {
    const REGISTRY = {
        EXPORT: { label: 'Data export', description: '', icon: 'download' },
        REPORTS: { label: 'Reports', description: '', icon: 'bar_chart' },
    };
    const registryOver = (withdrawals, settings = null) =>
        new PublicCatalogController(
            givenPlanCatalogSource({
                schemaVersion: 1,
                app: { name: 'Demo' },
                currency: 'EUR',
                vatRate: 19,
                plans: [],
            }),
            REGISTRY,
            null,
            null,
            null,
            withdrawals,
            settings,
        );

    test('marks a feature withdrawn now or ahead with why and from when', async () => {
        const registry = await registryOver({
            list: async () => [
                withdrawalRecord({ liftedFrom: new Date('2099-01-01T00:00:00.000Z') }),
            ],
        }).listFeatureRegistry();
        assert.deepEqual(registry.EXPORT, {
            ...REGISTRY.EXPORT,
            withdrawn: [
                {
                    reason: 'The export service has been switched off.',
                    effectiveFrom: '2026-06-01T00:00:00.000Z',
                    liftedFrom: '2099-01-01T00:00:00.000Z',
                    effectiveFromDays: { until: '2026-05-31', from: '2026-06-01' },
                    liftedFromDays: { until: '2098-12-31', from: '2099-01-01' },
                },
            ],
        });
        assert.deepEqual(registry.REPORTS, REGISTRY.REPORTS, 'and leaves the rest as it is');
    });

    test('marks both withdrawals of a feature withdrawn again from the day it returns, the earlier first', async () => {
        // Newest announcement first, as the stores list them.
        const registry = await registryOver({
            list: async () => [
                withdrawalRecord({
                    id: 'again',
                    reason: 'A law ends it.',
                    effectiveFrom: new Date('2099-01-01T00:00:00.000Z'),
                }),
                withdrawalRecord({ liftedFrom: new Date('2099-01-01T00:00:00.000Z') }),
            ],
        }).listFeatureRegistry();
        assert.deepEqual(registry.EXPORT.withdrawn, [
            {
                reason: 'The export service has been switched off.',
                effectiveFrom: '2026-06-01T00:00:00.000Z',
                liftedFrom: '2099-01-01T00:00:00.000Z',
                effectiveFromDays: { until: '2026-05-31', from: '2026-06-01' },
                liftedFromDays: { until: '2098-12-31', from: '2099-01-01' },
            },
            {
                reason: 'A law ends it.',
                effectiveFrom: '2099-01-01T00:00:00.000Z',
                liftedFrom: null,
                effectiveFromDays: { until: '2098-12-31', from: '2099-01-01' },
                liftedFromDays: null,
            },
        ]);
    });

    test('marks nothing once the withdrawal is lifted, or where none is kept', async () => {
        const lifted = await registryOver({
            list: async () => [
                withdrawalRecord({ liftedFrom: new Date('2026-06-02T00:00:00.000Z') }),
            ],
        }).listFeatureRegistry();
        assert.equal(lifted.EXPORT.withdrawn, undefined);
        assert.deepEqual(await registryOver(null).listFeatureRegistry(), REGISTRY);
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the days of each mark in the zone the settings name', async () => {
        // Midnight before 1 July in Berlin, still 30 June in UTC; and before 1 September.
        const registry = await registryOver(
            {
                list: async () => [
                    withdrawalRecord({
                        effectiveFrom: new Date('2099-06-30T22:00:00.000Z'),
                        liftedFrom: new Date('2099-08-31T22:00:00.000Z'),
                    }),
                ],
            },
            { timeZone: 'Europe/Berlin' },
        ).listFeatureRegistry();
        const [mark] = registry.EXPORT.withdrawn;
        assert.deepEqual(mark.effectiveFromDays, { until: '2099-06-30', from: '2099-07-01' });
        assert.deepEqual(mark.liftedFromDays, { until: '2099-08-31', from: '2099-09-01' });
    });

    test('fails rather than show a withdrawn feature as available', async () => {
        const failing = registryOver({
            list: async () => {
                throw new Error('database gone');
            },
        });
        await assert.rejects(failing.listFeatureRegistry(), /database gone/);
    });
});
