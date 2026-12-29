// An operator retires a plan version for the subscriptions on it: what the
// preview shows, what refuses the announcement, what the announcement writes
// and whom it tells — once, and again by the next run where telling failed.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import {
    ConflictException,
    Logger,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';

import {
    AddOnsBesideAChangeService,
    VersionNoticeCron,
    VersionRetirementService,
} from '../dist/billing/index.js';
import { NOW, version } from './helpers/version-offers.js';
import { usageRecord } from './helpers/subscription-fixtures.js';
import { contractOf, contractsUnderRetirement } from './helpers/contracts-under-retirement.js';
import {
    NAMES_AS_WRITTEN,
    namesUntilReplaced,
    namesWhere,
} from './helpers/features-of-the-code.js';
import { shortenTheWait } from './helpers/shorten-the-wait.js';
import { noticeRecord, sendingPort } from './helpers/version-notices.js';

const DAY = 24 * 60 * 60 * 1000;
const ACTOR = { userId: 'op-1', email: 'operator@example.com', source: 'web', context: 'admin' };

/** Standard v1, whose sale ended on 30 September. */
const RETIRED = version({ validUntil: '2026-09-30T00:00:00.000Z' });
/** Standard v2, on sale. */
const REPLACEMENT = version({ id: 'pv-2', version: 2, monthlyNet: '59.00' });

/** The two versions as the subscriber compares them. */
const RETIRED_SIDE = {
    planKey: 'STANDARD',
    planVersionId: 'pv-1',
    version: 1,
    features: ['DASHBOARD', 'EXPORT'],
    quotas: { users: 5, vehicles: 100 },
    monthlyNet: 49,
    yearlyNet: 490,
    validUntil: '2026-09-30T00:00:00.000Z',
    endsAt: null,
};
const REPLACEMENT_SIDE = {
    ...RETIRED_SIDE,
    planVersionId: 'pv-2',
    version: 2,
    monthlyNet: 59,
    validUntil: null,
};
/** Dearer by ten a month: a price increase, which is what the subscribers are told. */
const PRICE_CHANGES = [
    { field: 'monthlyNet', oldValue: '49.00', newValue: '59.00', direction: 'REGRESSION' },
];

/** A monthly subscription of `tenantId` on version 1, its period ending on 1 November. */
function boundTo(tenantId, overrides = {}) {
    return {
        tenantId,
        subscription: usageRecord({
            id: `sub-${tenantId}`,
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
            currentPeriodStart: new Date('2026-10-01T00:00:00.000Z'),
            currentPeriodEnd: new Date('2026-11-01T00:00:00.000Z'),
            planVersion: { id: RETIRED.id, planId: 'STANDARD', version: 1 },
            ...overrides,
        }),
    };
}

/** An announcement store kept in memory. */
function retirementStore() {
    const rows = [];
    return {
        rows,
        createdIn: [],
        async create(data, tx) {
            this.createdIn.push(tx);
            const row = { id: `ret-${rows.length + 1}`, ...data };
            rows.push(row);
            return row;
        },
        async list() {
            return [...rows].reverse();
        },
        async findById(id) {
            return rows.find((row) => row.id === id) ?? null;
        },
    };
}

/** A bypass port that records whether the work it is handed ran inside it. */
function recordingBypass() {
    let depth = 0;
    return {
        inside: () => depth > 0,
        async runWithBypass(work) {
            depth += 1;
            try {
                return await work();
            } finally {
                depth -= 1;
            }
        },
    };
}

/** The service over `bound`, with every part kept in memory; `names` is what features go by today. */
function retiring({
    bound = [boundTo('t1'), boundTo('t2')],
    rows = [RETIRED, REPLACEMENT],
    termsConfirmed = true,
    notices = noticeRecord(),
    port = sendingPort(),
    bypass = null,
    bookings = null,
    addOns = null,
    addOnsAhead = null,
    beside = null,
    underContract = null,
    timeZone,
    names = NAMES_AS_WRITTEN,
} = {}) {
    const retirements = retirementStore();
    const audited = [];
    const tx = { transaction: 'tx-1' };
    const reads = [];
    const usage = {
        async listBoundToVersion(planVersionId) {
            reads.push(bypass?.inside() ?? null);
            return bound.filter(
                ({ subscription }) => subscription.planVersion?.id === planVersionId,
            );
        },
    };
    const plans = { findVersionById: async (id) => rows.find((row) => row.id === id) ?? null };
    const rolledBack = [];
    const transactions = {
        async run(work) {
            try {
                return await work(tx);
            } catch (error) {
                rolledBack.push(error);
                throw error;
            }
        },
    };
    const settings = { timeZone, tenantBilling: { orderlyRetirement: { termsConfirmed } } };
    const audit = { log: async (entry) => audited.push(entry) };
    const service = new VersionRetirementService(
        plans,
        usage,
        notices,
        port,
        retirements,
        transactions,
        settings,
        bypass,
        audit,
        bookings,
        addOns,
        addOnsAhead,
        beside,
        underContract,
        names,
    );
    return { service, notices, port, retirements, audited, tx, reads, rolledBack };
}

/** Add-on bookings kept in memory, each running until its cancellation lands. */
function bookingsOf(...rows) {
    return {
        async listActiveBySubscription(subscriptionId, asOf) {
            return rows.filter(
                (row) =>
                    row.subscriptionId === subscriptionId &&
                    (row.canceledEffectiveAt === null || row.canceledEffectiveAt > asOf),
            );
        },
    };
}

/** A monthly booking of `bundleVersionId` on `subscriptionId`, ending where `canceledEffectiveAt` says. */
const bookingOf = (subscriptionId, bundleVersionId, canceledEffectiveAt = null) => ({
    subscriptionId,
    bundleVersionId,
    billingCycle: 'MONTHLY',
    canceledEffectiveAt,
});

/** Two add-ons: one any plan may book, one sold for Standard only. */
const ADD_ONS = {
    async findVersionById(id) {
        const planIds = id === 'bv-standard-only' ? ['STANDARD'] : [];
        return {
            id,
            label: id,
            compatibility: { planIds },
            pricingOverrides: [],
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        };
    },
};

const codesOf = (preview) => preview.blockers.map((blocker) => blocker.code);
const idsOf = (rows) => rows.map((row) => row.subscriptionId);

async function rejection(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    assert.fail('expected a refusal');
}

describe('the preview of a retirement', () => {
    // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
    test('shows each running subscription on the version with its effective date', async () => {
        const { service } = retiring();

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(preview.retired, RETIRED_SIDE);
        assert.deepEqual(preview.replacement, REPLACEMENT_SIDE);
        assert.deepEqual(preview.changes, PRICE_CHANGES);
        assert.equal(preview.asOf, NOW.toISOString());
        assert.deepEqual(preview.blockers, []);
        assert.deepEqual(preview.warnings, []);
        assert.deepEqual(preview.reached[0], {
            tenantId: 't1',
            subscriptionId: 'sub-t1',
            status: 'ACTIVE',
            billingCycle: 'MONTHLY',
            // 15 October + three months is 15 January; the next period end is 1 February.
            effectiveAt: '2027-02-01T00:00:00.000Z',
            lastDayToCancel: '2027-01-31',
            reachedRecently: false,
            addOnsEnding: [],
            addOnsOverlapping: [],
            addOnsRepriced: [],
        });
        assert.deepEqual(idsOf(preview.reached), ['sub-t1', 'sub-t2']);
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('names the last day to cancel in the installation’s zone', async () => {
        // 1 February at midnight UTC is 19:00 on 31 January in New York.
        const { service } = retiring({ timeZone: 'America/New_York' });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.equal(preview.reached[0].effectiveAt, '2027-02-01T00:00:00.000Z');
        assert.equal(preview.reached[0].lastDayToCancel, '2027-01-30');
    });

    // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
    test('lists the subscriptions it does not reach, with the reason', async () => {
        const { service } = retiring({
            bound: [
                boundTo('t1'),
                boundTo('t2', { status: 'CANCELED' }),
                boundTo('t3', {
                    canceledAt: new Date('2026-10-02T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
                }),
                boundTo('t4', {
                    pendingPlan: 'PRO',
                    pendingEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
                }),
            ],
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(idsOf(preview.reached), ['sub-t1']);
        assert.deepEqual(
            preview.skipped.map((row) => [row.subscriptionId, row.reason]),
            [
                ['sub-t2', 'ended'],
                ['sub-t3', 'cancelled-before'],
                ['sub-t4', 'changes-before'],
            ],
        );
        assert.deepEqual(preview.blockers, []);
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('of a version whose replacement renames a feature names the price alone, to the operator and to the subscriber', async () => {
        const retired = { ...RETIRED, features: ['DASHBOARD', 'OLD'] };
        const replacement = { ...REPLACEMENT, features: ['DASHBOARD', 'NEW'] };
        const { service, port } = retiring({
            bound: [boundTo('t1')],
            rows: [retired, replacement],
            names: namesWhere({ NEW: 'OLD' }),
        });

        const preview = await service.preview(retired.id, replacement.id, NOW);
        await service.announce(retired.id, replacement.id, ['sub-t1'], ACTOR, NOW);

        const [notice] = port.sent;
        for (const said of [preview, notice]) {
            assert.deepEqual(said.changes, PRICE_CHANGES);
            assert.deepEqual(said.retired.features, ['DASHBOARD', 'NEW']);
            assert.deepEqual(said.replacement.features, ['DASHBOARD', 'NEW']);
        }
    });

    // @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
    test('may name a version of another plan as the replacement', async () => {
        const pro = version({ id: 'pv-pro', planId: 'PRO', monthlyNet: '99.00' });
        const { service } = retiring({ rows: [RETIRED, REPLACEMENT, pro] });

        const preview = await service.preview(RETIRED.id, pro.id, NOW);

        assert.deepEqual(preview.blockers, []);
        assert.equal(preview.replacement.planKey, 'PRO');
    });

    // @requirement SC-SUB-037 — A retirement cannot move a subscription onto a plan its add-ons cannot run on
    describe('a replacement on another plan, and the add-ons the subscriptions hold', () => {
        const pro = version({ id: 'pv-pro', planId: 'PRO', monthlyNet: '99.00' });
        const retiringWith = (...bookings) =>
            retiring({
                rows: [RETIRED, REPLACEMENT, pro],
                bookings: bookingsOf(...bookings),
                addOns: ADD_ONS,
            });
        /** t1's add-on, told it continues from 1 March 2027 on a version sold beside Standard only. */
        const continuesOnStandardOnly = {
            subscriptionBundleId: 'sb-1',
            retiredBundleVersionId: 'bv-any',
            replacementBundleVersionId: 'bv-standard-only',
            effectiveAt: '2027-03-01T00:00:00.000Z',
        };
        /** `bound`, with t1's add-on told as `continuesOnStandardOnly` says. */
        const retiringTold = (bound) =>
            retiring({
                bound,
                rows: [RETIRED, REPLACEMENT, pro],
                bookings: bookingsOf({ ...bookingOf('sub-t1', 'bv-any'), id: 'sb-1' }),
                addOns: ADD_ONS,
                addOnsAhead: {
                    of: async (id) => (id === 'sub-t1' ? [continuesOnStandardOnly] : []),
                },
            });

        test('is refused where an add-on still booked at the date cannot run on its plan', async () => {
            const { service } = retiringWith(bookingOf('sub-t1', 'bv-standard-only'));

            const preview = await service.preview(RETIRED.id, pro.id, NOW);

            assert.deepEqual(codesOf(preview), ['RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES']);
            assert.deepEqual(preview.blockers[0].params, {
                count: 1,
                planKey: 'PRO',
                version: 1,
            });
        });

        test('and the announcement refuses it as well', async () => {
            const { service } = retiringWith(bookingOf('sub-t1', 'bv-standard-only'));

            const error = await rejection(
                service.announce(RETIRED.id, pro.id, ['sub-t1', 'sub-t2'], ACTOR, NOW),
            );

            assert.ok(error instanceof UnprocessableEntityException);
            assert.equal(error.getResponse().code, 'RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES');
        });

        test('takes no notice of an add-on the plan can carry', async () => {
            const { service } = retiringWith(bookingOf('sub-t1', 'bv-any'));

            assert.deepEqual(codesOf(await service.preview(RETIRED.id, pro.id, NOW)), []);
        });

        /**
         * Whether t1 and t2 were told, where their notices waited for a recipient
         * and t1's add-on was told meanwhile that it continues on a version Pro
         * cannot carry.
         */
        async function toldAfterWaiting(bound) {
            let answer = { recipients: [], channel: 'email' };
            let ahead = [];
            const notices = noticeRecord();
            const { service } = retiring({
                bound,
                rows: [RETIRED, REPLACEMENT, pro],
                bookings: bookingsOf({ ...bookingOf('sub-t1', 'bv-any'), id: 'sb-1' }),
                addOns: ADD_ONS,
                notices,
                port: sendingPort(() => answer),
                addOnsAhead: { of: async (id) => (id === 'sub-t1' ? ahead : []) },
            });
            await service.announce(RETIRED.id, pro.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
            ahead = [continuesOnStandardOnly];
            answer = { recipients: ['admin@example.com'], channel: 'email' };

            await service.sendUndelivered(new Date('2026-10-20T09:00:00.000Z'));

            const toldOfThis = (subscriptionId) =>
                [...notices.rows.values()].some(
                    (row) =>
                        row.subscriptionId === subscriptionId &&
                        row.kind === 'version-retired' &&
                        row.deliveredAt !== null,
                );
            return [toldOfThis('sub-t1'), toldOfThis('sub-t2')];
        }

        // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
        test('a notice that waited is not sent while its plan cannot carry what is held by then', async () => {
            assert.deepEqual(await toldAfterWaiting(), [false, true]);
        });

        // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
        test('but is sent where the subscription ends by the date the add-on continues from', async () => {
            const t1Ending = (endsAt) => [
                boundTo('t1', {
                    canceledAt: new Date('2026-10-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date(endsAt),
                }),
                boundTo('t2'),
            ];

            assert.deepEqual(await toldAfterWaiting(t1Ending('2027-03-01T00:00:00.000Z')), [
                true,
                true,
            ]);
            assert.deepEqual(await toldAfterWaiting(t1Ending('2027-04-01T00:00:00.000Z')), [
                false,
                true,
            ]);
        });

        // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
        test('asks too about the version an add-on was told it continues on', async () => {
            const { service } = retiringTold();

            assert.deepEqual(codesOf(await service.preview(RETIRED.id, pro.id, NOW)), [
                'RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES',
            ]);
        });

        // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
        test('but not where the subscription ends by the date the add-on continues from', async () => {
            const subscriptionEnding = (endsAt) =>
                retiringTold([
                    boundTo('t1', {
                        canceledAt: new Date('2026-10-01T00:00:00.000Z'),
                        canceledEffectiveAt: new Date(endsAt),
                    }),
                    boundTo('t2'),
                ]).service.preview(RETIRED.id, pro.id, NOW);

            assert.deepEqual(codesOf(await subscriptionEnding('2027-03-01T00:00:00.000Z')), []);
            assert.deepEqual(codesOf(await subscriptionEnding('2027-04-01T00:00:00.000Z')), [
                'RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES',
            ]);
        });

        test('nor of a booking that has ended on the date itself', async () => {
            // The date of both subscriptions is 1 February 2027.
            const { service } = retiringWith(
                bookingOf('sub-t1', 'bv-standard-only', new Date('2027-02-01T00:00:00.000Z')),
            );

            assert.deepEqual(codesOf(await service.preview(RETIRED.id, pro.id, NOW)), []);
        });

        test('but of one that ends a day after it', async () => {
            const { service } = retiringWith(
                bookingOf('sub-t1', 'bv-standard-only', new Date('2027-02-02T00:00:00.000Z')),
            );

            assert.deepEqual(codesOf(await service.preview(RETIRED.id, pro.id, NOW)), [
                'RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES',
            ]);
        });

        test('a replacement on the same plan carries what that plan carries', async () => {
            const { service } = retiringWith(bookingOf('sub-t1', 'bv-standard-only'));

            assert.deepEqual(codesOf(await service.preview(RETIRED.id, REPLACEMENT.id, NOW)), []);
        });

        test('asks in the rhythm billed at the date, where a switch of rhythm lands before it', async () => {
            // Yearly today, monthly from 1 January: at the date of 1 February a
            // yearly add-on would sit beside a monthly plan.
            const yearlyUntilJanuary = (pending) =>
                boundTo('t1', {
                    billingCycle: 'YEARLY',
                    currentPeriodStart: new Date('2026-01-01T00:00:00.000Z'),
                    currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
                    ...pending,
                });
            const holdingAYearlyAddOn = (subscription) =>
                retiring({
                    bound: [subscription],
                    bookings: bookingsOf({
                        ...bookingOf('sub-t1', 'bv-any'),
                        billingCycle: 'YEARLY',
                    }),
                    addOns: ADD_ONS,
                }).service.preview(RETIRED.id, REPLACEMENT.id, NOW);

            const switching = await holdingAYearlyAddOn(
                yearlyUntilJanuary({
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: new Date('2027-01-01T00:00:00.000Z'),
                }),
            );
            const staying = await holdingAYearlyAddOn(yearlyUntilJanuary({}));

            assert.deepEqual(codesOf(switching), ['RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES']);
            assert.deepEqual(codesOf(staying), []);
        });
    });

    // @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
    describe('reports what would refuse the announcement, all of it at once', () => {
        test('a version still on sale, on its last day too', async () => {
            const lastDay = version({ validUntil: '2026-10-15T00:00:00.000Z' });
            const { service } = retiring({ rows: [lastDay, REPLACEMENT] });

            const preview = await service.preview(lastDay.id, REPLACEMENT.id, NOW);

            assert.deepEqual(codesOf(preview), ['RETIREMENT_VERSION_ON_SALE']);
            assert.deepEqual(preview.blockers[0].params, { planKey: 'STANDARD', version: 1 });
        });

        test('but not one whose last day was yesterday', async () => {
            const yesterday = version({ validUntil: '2026-10-14T00:00:00.000Z' });
            const { service } = retiring({ rows: [yesterday, REPLACEMENT] });

            const preview = await service.preview(yesterday.id, REPLACEMENT.id, NOW);

            assert.deepEqual(codesOf(preview), []);
        });

        test('a version only scheduled for sale is not off sale either', async () => {
            const scheduled = version({ validFrom: '2026-11-01T00:00:00.000Z' });
            const { service } = retiring({ rows: [scheduled, REPLACEMENT] });

            const preview = await service.preview(scheduled.id, REPLACEMENT.id, NOW);

            assert.deepEqual(codesOf(preview), ['RETIREMENT_VERSION_ON_SALE']);
        });

        test('a replacement that is not on sale: a draft, or one whose sale has ended', async () => {
            const draft = version({ id: 'pv-3', version: 3, publishedAt: null });
            const ended = version({
                id: 'pv-4',
                version: 4,
                validUntil: '2026-10-01T00:00:00.000Z',
            });
            const { service } = retiring({ rows: [RETIRED, draft, ended] });

            for (const replacement of [draft, ended]) {
                const preview = await service.preview(RETIRED.id, replacement.id, NOW);
                assert.deepEqual(codesOf(preview), ['RETIREMENT_REPLACEMENT_NOT_ON_SALE']);
                assert.equal(preview.blockers[0].params.version, replacement.version);
            }
        });

        test('a replacement with no price in the rhythm a subscription is billed in', async () => {
            const monthlyOnly = version({ id: 'pv-2', version: 2, yearlyNet: null });
            const { service } = retiring({
                rows: [RETIRED, monthlyOnly],
                bound: [boundTo('t1'), boundTo('t2', { billingCycle: 'YEARLY' })],
            });

            const preview = await service.preview(RETIRED.id, monthlyOnly.id, NOW);

            assert.deepEqual(codesOf(preview), ['RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM']);
            assert.deepEqual(preview.blockers[0].params, {
                count: 1,
                planKey: 'STANDARD',
                version: 2,
            });
        });

        test('a replacement with no price in the rhythm a subscription will be billed in by then', async () => {
            const monthlyOnly = version({ id: 'pv-2', version: 2, yearlyNet: null });
            const { service } = retiring({
                rows: [RETIRED, monthlyOnly],
                bound: [
                    boundTo('t1', {
                        pendingPlan: 'STANDARD',
                        pendingBillingCycle: 'YEARLY',
                        pendingEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
                    }),
                ],
            });

            const preview = await service.preview(RETIRED.id, monthlyOnly.id, NOW);

            assert.equal(preview.reached[0].billingCycle, 'YEARLY');
            assert.deepEqual(codesOf(preview), ['RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM']);
        });

        test('but not one whose subscriptions are all billed in a rhythm it is sold in', async () => {
            const monthlyOnly = version({ id: 'pv-2', version: 2, yearlyNet: null });
            const { service } = retiring({ rows: [RETIRED, monthlyOnly] });

            const preview = await service.preview(RETIRED.id, monthlyOnly.id, NOW);

            assert.deepEqual(codesOf(preview), []);
        });

        test('nobody on the version to tell', async () => {
            const { service } = retiring({ bound: [boundTo('t1', { status: 'CANCELED' })] });

            const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

            assert.deepEqual(codesOf(preview), ['RETIREMENT_NOTHING_AFFECTED']);
        });

        test('several at once', async () => {
            const onSale = version({ validUntil: '2026-12-31T00:00:00.000Z' });
            const { service } = retiring({ rows: [onSale, REPLACEMENT], bound: [] });

            const preview = await service.preview(onSale.id, REPLACEMENT.id, NOW);

            assert.deepEqual(codesOf(preview), [
                'RETIREMENT_VERSION_ON_SALE',
                'RETIREMENT_NOTHING_AFFECTED',
            ]);
        });
    });

    // @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
    test('is refused where the terms are not confirmed, before anything is read', async () => {
        const { service, reads } = retiring({ termsConfirmed: false });

        const error = await rejection(service.preview(RETIRED.id, REPLACEMENT.id, NOW));

        assert.ok(error instanceof UnprocessableEntityException);
        assert.equal(error.getResponse().code, 'RETIREMENT_TERMS_NOT_CONFIRMED');
        assert.deepEqual(reads, []);
    });

    test('refuses a version named as its own replacement', async () => {
        const { service } = retiring();

        const error = await rejection(service.preview(RETIRED.id, RETIRED.id, NOW));

        assert.ok(error instanceof UnprocessableEntityException);
        assert.equal(error.getResponse().code, 'RETIREMENT_REPLACEMENT_IS_RETIRED');
    });

    test('refuses a version that does not exist', async () => {
        const { service } = retiring();

        const error = await rejection(service.preview('pv-missing', REPLACEMENT.id, NOW));

        assert.ok(error instanceof NotFoundException);
        assert.equal(error.getResponse().params.versionId, 'pv-missing');
    });

    test('reads every tenant inside the bypass', async () => {
        const bypass = recordingBypass();
        const { service, reads } = retiring({ bypass });

        await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(reads, [true]);
    });
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
describe('the subscriptions that run without a contract', () => {
    const reasonsOf = (preview) => preview.skipped.map((row) => [row.subscriptionId, row.reason]);

    test('are not reached, and the operator is shown them with the reason', async () => {
        const { service: underContract, reads } = contractsUnderRetirement([
            contractOf('t1'),
            contractOf('t3', { status: 'terminated', effectiveUntil: NOW }),
            // Ends at the very moment the preview is made, and a moment later.
            contractOf('t4', { effectiveUntil: NOW }),
            contractOf('t5', { effectiveUntil: new Date(NOW.getTime() + 1) }),
            contractOf('t6', {
                status: 'scheduled',
                effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
            }),
        ]);
        const { service } = retiring({
            bound: ['t1', 't2', 't3', 't4', 't5', 't6'].map((tenantId) => boundTo(tenantId)),
            underContract,
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(idsOf(preview.reached), ['sub-t1', 'sub-t5', 'sub-t6']);
        assert.deepEqual(reasonsOf(preview), [
            ['sub-t2', 'no-contract'],
            ['sub-t3', 'no-contract'],
            ['sub-t4', 'no-contract'],
        ]);
        assert.deepEqual(
            reads,
            [{ runningFrom: NOW, tenantIds: ['t1', 't2', 't3', 't4', 't5', 't6'] }],
            'one read, of the contracts of the tenants on the version alone',
        );
    });

    test('are not looked for where no subscription is on the version', async () => {
        const { service: underContract, reads } = contractsUnderRetirement([contractOf('t1')]);
        const { service } = retiring({ bound: [], underContract });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_NOTHING_AFFECTED']);
        assert.deepEqual(reads, [], 'the contracts were read for no tenant');
    });

    test('are named with what keeps them from the date first, where something else does', async () => {
        const { service: underContract } = contractsUnderRetirement([contractOf('t1')]);
        const { service } = retiring({
            bound: [boundTo('t1'), boundTo('t2', { status: 'CANCELED' })],
            underContract,
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(reasonsOf(preview), [['sub-t2', 'ended']]);
    });

    test('are reached in a trial, whose contract is written when it converts', async () => {
        const { service: underContract } = contractsUnderRetirement([]);
        const { service } = retiring({
            bound: [
                boundTo('t1', {
                    status: 'TRIAL',
                    trialEndsAt: new Date('2026-11-01T00:00:00.000Z'),
                }),
            ],
            underContract,
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(idsOf(preview.reached), ['sub-t1']);
    });

    test('are all reached where the platform writes no contracts', async () => {
        const { service: underContract } = contractsUnderRetirement([], { frozen: false });
        const { service } = retiring({ underContract });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(idsOf(preview.reached), ['sub-t1', 'sub-t2']);
    });

    test('leave an announcement nobody to tell where every subscription is one', async () => {
        const { service: underContract } = contractsUnderRetirement([]);
        const { service } = retiring({ underContract });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_NOTHING_AFFECTED']);
    });

    test('hear nothing of the announcement', async () => {
        const { service: underContract } = contractsUnderRetirement([contractOf('t1')]);
        const { service, notices, port } = retiring({ underContract });

        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1'], ACTOR, NOW);

        assert.deepEqual(idsOf(port.sent), ['sub-t1']);
        assert.deepEqual(await notices.listForSubscription('sub-t2'), []);
    });
});

describe('the add-ons the replacement includes whole', () => {
    /** Version 2 with DMS: an add-on of DMS ends with the move. */
    const WITH_DMS = version({
        id: 'pv-2',
        version: 2,
        monthlyNet: '59.00',
        features: ['DASHBOARD', 'EXPORT', 'DMS'],
    });
    /** The add-on versions, each with the features and quotas it grants. */
    const VERSIONS = {
        'bv-dms': { label: 'DMS', features: ['DMS'], quotas: {} },
        'bv-archive': { label: 'Archive', features: ['DMS', 'ARCHIVE'], quotas: {} },
        'bv-dms-plus': { label: 'DMS plus', features: ['DMS'], quotas: { storageGb: 10 } },
    };
    const addOnVersions = {
        async findVersionById(id) {
            const granted = VERSIONS[id];
            if (!granted) return null;
            return {
                id,
                ...granted,
                compatibility: { planIds: [] },
                pricingOverrides: [],
                monthlyNet: '15.00',
                yearlyNet: '150.00',
            };
        },
    };
    /** The bookings, as the store keeps them; `endNow` where the store can bring an end forward. */
    function storeOf(rows, { endNow = true, fails = null } = {}) {
        const store = {
            async listActiveBySubscription(subscriptionId, asOf) {
                if (fails?.(subscriptionId)) throw new Error('database gone');
                return rows.filter(
                    (row) =>
                        row.subscriptionId === subscriptionId &&
                        (row.canceledEffectiveAt === null || row.canceledEffectiveAt > asOf),
                );
            },
        };
        if (endNow) store.endNow = async () => null;
        return store;
    }
    const booked = (subscriptionId, bundleVersionId, cancelled = null) => ({
        id: `sb-${subscriptionId}-${bundleVersionId}`,
        subscriptionId,
        bundleVersionId,
        billingCycle: 'MONTHLY',
        startedAt: new Date('2026-08-01T00:00:00.000Z'),
        canceledAt: cancelled ? new Date('2026-09-01T00:00:00.000Z') : null,
        canceledEffectiveAt: cancelled,
    });
    /** Every subscription on version 1 holding what `rows` books, version 2 with DMS as the replacement. */
    function retiringWith(rows, { bound, port, store: storeOptions } = {}) {
        const store = storeOf(rows, storeOptions);
        return retiring({
            bound,
            port,
            rows: [RETIRED, WITH_DMS],
            bookings: store,
            addOns: addOnVersions,
            beside: new AddOnsBesideAChangeService(store, addOnVersions),
        });
    }
    const THREE = [boundTo('t1'), boundTo('t2'), boundTo('t3')];
    const dmsOf = (subscriptionId) => ({
        subscriptionBundleId: `sb-${subscriptionId}-bv-dms`,
        bundleName: 'DMS',
        coveredBy: 'STANDARD',
    });
    const endingIn = (rows) => rows.map((row) => [row.subscriptionId, row.addOnsEnding]);

    test('are counted as a warning, not a blocker, and each subscription names its add-on', async () => {
        const { service } = retiringWith(
            ['sub-t1', 'sub-t2', 'sub-t3'].map((id) => booked(id, 'bv-dms')),
            { bound: THREE },
        );

        const preview = await service.preview(RETIRED.id, WITH_DMS.id, NOW);

        assert.deepEqual(preview.blockers, []);
        assert.deepEqual(preview.warnings, [
            {
                code: 'RETIREMENT_REPLACEMENT_ENDS_ADD_ONS',
                message:
                    'Subscriptions with an add-on that version 2 of STANDARD includes whole: 3. ' +
                    'Such an add-on ends on the day of the move.',
                params: { count: 3, planKey: 'STANDARD', version: 2 },
            },
        ]);
        assert.deepEqual(endingIn(preview.reached), [
            ['sub-t1', [dmsOf('sub-t1')]],
            ['sub-t2', [dmsOf('sub-t2')]],
            ['sub-t3', [dmsOf('sub-t3')]],
        ]);
    });

    test('warn of nothing where no add-on ends: one held in part, one kept for its quota, one ending by the date', async () => {
        const { service } = retiringWith(
            [
                booked('sub-t1', 'bv-archive'),
                booked('sub-t2', 'bv-dms-plus'),
                booked('sub-t3', 'bv-dms', new Date('2027-02-01T00:00:00.000Z')),
            ],
            { bound: THREE },
        );

        const preview = await service.preview(RETIRED.id, WITH_DMS.id, NOW);

        assert.deepEqual(preview.warnings, []);
        assert.deepEqual(endingIn(preview.reached), [
            ['sub-t1', []],
            ['sub-t2', []],
            ['sub-t3', []],
        ]);
    });

    test('name one cancelled for after the date that the store cannot end sooner, with its last day, and count it not', async () => {
        const { service } = retiringWith(
            [booked('sub-t1', 'bv-dms', new Date('2027-03-01T00:00:00.000Z'))],
            { bound: [boundTo('t1')], store: { endNow: false } },
        );

        const preview = await service.preview(RETIRED.id, WITH_DMS.id, NOW);

        assert.deepEqual(preview.warnings, []);
        assert.deepEqual(preview.reached[0].addOnsOverlapping, [
            { ...dmsOf('sub-t1'), lastDay: '2027-02-28' },
        ]);
    });

    test('hold the announcement back for nothing, and the notice tells each subscription its add-on ends', async () => {
        const { service, port } = retiringWith(
            ['sub-t1', 'sub-t2'].map((id) => booked(id, 'bv-dms')),
        );

        const result = await service.announce(
            RETIRED.id,
            WITH_DMS.id,
            ['sub-t1', 'sub-t2'],
            ACTOR,
            NOW,
        );

        assert.equal(result.told, 2);
        assert.deepEqual(
            port.sent.map((notice) => [notice.subscriptionId, notice.addOnsEnding]),
            [
                ['sub-t1', [dmsOf('sub-t1')]],
                ['sub-t2', [dmsOf('sub-t2')]],
            ],
        );
    });

    test('a notice that waited names the add-ons as they stand when it is sent', async () => {
        let sending = false;
        const port = sendingPort((notice) => {
            if (!sending) throw new Error('mail server down');
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const rows = ['sub-t1', 'sub-t2'].map((id) => booked(id, 'bv-dms'));
        const { service, notices } = retiringWith(rows, { port });
        await service.announce(RETIRED.id, WITH_DMS.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        port.sent.length = 0;
        // t2 cancelled DMS for the end of the year meanwhile: it is gone by the date.
        Object.assign(rows[1], {
            canceledAt: NOW,
            canceledEffectiveAt: new Date('2027-01-01T00:00:00.000Z'),
        });
        sending = true;

        await service.sendUndelivered(new Date(NOW.getTime() + 60 * 60 * 1000));

        assert.deepEqual(
            port.sent.map((notice) => [notice.subscriptionId, notice.addOnsEnding]),
            [
                ['sub-t1', [dmsOf('sub-t1')]],
                ['sub-t2', []],
            ],
        );
        const [kept] = await notices.listForSubscription('sub-t1');
        assert.deepEqual(kept.content.addOnsEnding, [dmsOf('sub-t1')], 'kept as it was told');
    });

    test('a notice whose add-ons cannot be read waits for the next run, and the others go out', async () => {
        let sending = false;
        let failing = false;
        const port = sendingPort((notice) => {
            if (!sending) throw new Error('mail server down');
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const { service, notices } = retiringWith(
            ['sub-t1', 'sub-t2'].map((id) => booked(id, 'bv-dms')),
            { port, store: { fails: (id) => failing && id === 'sub-t1' } },
        );
        await service.announce(RETIRED.id, WITH_DMS.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        port.sent.length = 0;
        sending = true;
        failing = true;

        const run = await service.sendUndelivered(new Date(NOW.getTime() + 60 * 60 * 1000));

        assert.deepEqual(run, { told: 1, failed: 1 });
        assert.deepEqual(idsOf(port.sent), ['sub-t2']);
        const [waiting] = await notices.listForSubscription('sub-t1');
        assert.equal(waiting.deliveredAt ?? null, null, 'sent though its add-ons were not read');
    });

    test('are no reason a waiting notice waits', async () => {
        const port = sendingPort(() => {
            throw new Error('mail server down');
        });
        const { service } = retiringWith(
            ['sub-t1', 'sub-t2'].map((id) => booked(id, 'bv-dms')),
            { port },
        );
        await service.announce(RETIRED.id, WITH_DMS.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);

        const [listed] = await service.list(NOW);

        assert.deepEqual(listed.progress.notToldReasons, {
            doesNotFit: 0,
            covered: 0,
            twelveMonths: 0,
            noLongerReached: 0,
            nobodyYet: 2,
        });
    });
});

// @requirement SC-SUB-062 — A retirement names what each add-on costs from its date
describe('the add-ons that cost another amount beside the replacement', () => {
    /** Another plan: an add-on may cost something else beside it. */
    const PLUS = version({
        id: 'pv-9',
        planId: 'PLUS',
        version: 3,
        monthlyNet: '59.00',
        features: ['DASHBOARD', 'EXPORT', 'DMS'],
    });
    const DATE = new Date('2027-02-01T00:00:00.000Z');
    const beside = (plus) => (plus ? [{ planId: 'PLUS', ...plus }] : []);
    /** 5 a month and 50 a year beside Standard; beside Plus what `plus` says. */
    const addOnAt = (label, plus, features = [label.toUpperCase()]) => ({
        label,
        features,
        quotas: {},
        compatibility: { planIds: [] },
        monthlyNet: '5.00',
        yearlyNet: '50.00',
        pricingOverrides: beside(plus),
    });
    const VERSIONS = {
        'bv-warehouse': addOnAt('Warehouse', { monthlyNet: '3.00', yearlyNet: '30.00' }),
        'bv-warehouse-2': addOnAt('Warehouse', { monthlyNet: '9.00' }),
        'bv-signing': addOnAt('Signing', { monthlyNet: '12.00' }),
        'bv-archive': addOnAt('Archive', null),
        'bv-dms': addOnAt('DMS', { monthlyNet: '1.00' }),
    };
    const addOnVersions = {
        findVersionById: async (id) => (VERSIONS[id] ? { id, ...VERSIONS[id] } : null),
    };
    const booked = (bundleVersionId, overrides = {}) => ({
        id: `sb-${bundleVersionId}`,
        subscriptionId: 'sub-t1',
        bundleVersionId,
        billingCycle: 'MONTHLY',
        startedAt: new Date('2026-08-01T00:00:00.000Z'),
        currentPeriodStart: new Date('2026-10-01T00:00:00.000Z'),
        currentPeriodEnd: new Date('2026-11-01T00:00:00.000Z'),
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingBundleVersionId: null,
        pendingVersionEffectiveAt: null,
        ...overrides,
    });
    const cancelledFor = (day) => ({ canceledAt: NOW, canceledEffectiveAt: new Date(day) });
    /** `t1` on version 1 of Standard holding `rows`, retired for `replacement`. */
    function holding(rows, { sub = {}, replacement = PLUS, ...rest } = {}) {
        const store = bookingsOf(...rows);
        const parts = retiring({
            bound: [boundTo('t1', sub)],
            rows: [RETIRED, replacement],
            bookings: store,
            addOns: addOnVersions,
            beside: new AddOnsBesideAChangeService(store, addOnVersions),
            ...rest,
        });
        return {
            ...parts,
            /** What the operator is shown of `t1`. */
            async repriced() {
                const preview = await parts.service.preview(RETIRED.id, replacement.id, NOW);
                return preview.reached[0].addOnsRepriced;
            },
            announce: () =>
                parts.service.announce(RETIRED.id, replacement.id, ['sub-t1'], ACTOR, NOW),
        };
    }
    const named = (repriced) =>
        repriced.map(({ bundleName, heldNet, priceNet, fromDay }) => [
            bundleName,
            heldNet,
            priceNet,
            fromDay,
        ]);

    test('are named to the operator and to the subscriber, dearer and cheaper alike, with both prices, the rhythm and the day', async () => {
        const { announce, repriced, port } = holding([
            booked('bv-warehouse'),
            booked('bv-signing'),
            booked('bv-archive'),
        ]);
        const told = [
            {
                subscriptionBundleId: 'sb-bv-warehouse',
                bundleName: 'Warehouse',
                billingCycle: 'MONTHLY',
                heldNet: 5,
                priceNet: 3,
                fromDay: '2027-02-01',
            },
            {
                subscriptionBundleId: 'sb-bv-signing',
                bundleName: 'Signing',
                billingCycle: 'MONTHLY',
                heldNet: 5,
                priceNet: 12,
                fromDay: '2027-02-01',
            },
        ];

        assert.deepEqual(await repriced(), told, 'Archive costs the same, and is not named');
        await announce();

        assert.deepEqual(port.sent[0].addOnsRepriced, told);
    });

    test('are priced in the rhythm of the booking, not in the plan’s', async () => {
        const yearly = {
            billingCycle: 'YEARLY',
            currentPeriodStart: new Date('2026-02-01T00:00:00.000Z'),
            currentPeriodEnd: DATE,
        };
        const beside = await holding(
            [booked('bv-warehouse'), booked('bv-signing', { ...yearly, id: 'sb-yearly' })],
            { sub: yearly },
        ).repriced();
        const itsOwn = await holding([booked('bv-warehouse', yearly)], { sub: yearly }).repriced();

        // Signing states no yearly price of its own beside Plus: the base price stands.
        assert.deepEqual(named(beside), [['Warehouse', 5, 3, '2027-02-01']]);
        assert.deepEqual(named(itsOwn), [['Warehouse', 50, 30, '2027-02-01']]);
        assert.equal(itsOwn[0].billingCycle, 'YEARLY');
    });

    test('name the first day of the add-on’s own period, where that begins after the date', async () => {
        // Paid to the 16th: the plan's day moved to the 1st while it ran.
        const { repriced } = holding([
            booked('bv-warehouse', { currentPeriodEnd: new Date('2027-02-16T00:00:00.000Z') }),
        ]);

        assert.deepEqual(named(await repriced()), [['Warehouse', 5, 3, '2027-02-16']]);
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('name that day in the installation’s zone', async () => {
        const { repriced } = holding([booked('bv-warehouse')], { timeZone: 'America/New_York' });

        assert.deepEqual(named(await repriced()), [['Warehouse', 5, 3, '2027-01-31']]);
    });

    test('are not named where they end with the move, or before a period of theirs begins at the new price', async () => {
        const endsWithTheMove = holding([booked('bv-dms')]);
        const endsBefore = holding([booked('bv-warehouse', cancelledFor('2027-01-01'))]);
        const endsOnTheDate = holding([booked('bv-warehouse', cancelledFor('2027-02-01'))]);
        const endsLater = holding([booked('bv-warehouse', cancelledFor('2027-03-01'))]);
        const paidPastItsEnd = holding([
            booked('bv-warehouse', {
                ...cancelledFor('2027-02-16'),
                currentPeriodEnd: new Date('2027-02-16T00:00:00.000Z'),
            }),
        ]);

        assert.deepEqual(await endsWithTheMove.repriced(), []);
        assert.deepEqual(await endsBefore.repriced(), []);
        assert.deepEqual(await endsOnTheDate.repriced(), []);
        assert.deepEqual(named(await endsLater.repriced()), [['Warehouse', 5, 3, '2027-02-01']]);
        assert.deepEqual(await paidPastItsEnd.repriced(), []);
    });

    test('are not named beside a newer version of the same plan, which prices no add-on otherwise', async () => {
        const { repriced } = holding(
            [
                booked('bv-signing', {
                    pendingBundleVersionId: 'bv-warehouse-2',
                    pendingVersionEffectiveAt: DATE,
                }),
            ],
            { replacement: REPLACEMENT },
        );

        assert.deepEqual(await repriced(), []);
    });

    test('are priced on the version each runs on by then, and one that cannot be read is left out', async () => {
        const { repriced } = holding([
            booked('bv-warehouse', {
                pendingBundleVersionId: 'bv-warehouse-2',
                pendingVersionEffectiveAt: DATE,
            }),
            booked('bv-gone'),
        ]);

        assert.deepEqual(named(await repriced()), [['Warehouse', 5, 9, '2027-02-01']]);
    });

    test('are told as they stand when a notice that waited is sent', async () => {
        let sending = false;
        const port = sendingPort((notice) => {
            if (!sending) throw new Error('mail server down');
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const rows = [booked('bv-warehouse'), booked('bv-signing')];
        const { service, announce } = holding(rows, { port });
        await announce();
        port.sent.length = 0;
        Object.assign(rows[0], cancelledFor('2027-01-01'));
        sending = true;

        await service.sendUndelivered(new Date(NOW.getTime() + 60 * 60 * 1000));

        assert.deepEqual(named(port.sent[0].addOnsRepriced), [['Signing', 5, 12, '2027-02-01']]);
    });
});

// @requirement SC-SUB-028 — A subscription is reached by a retirement at most once in twelve months
describe('a subscription is reached at most once in twelve months', () => {
    /** Marks every notice in `notices` as delivered to somebody at `at`. */
    function deliveredAt(notices, at) {
        for (const row of notices.rows.values()) {
            Object.assign(row, {
                deliveredAt: at,
                delivery: { recipients: ['admin@example.com'], channel: 'email' },
            });
        }
    }

    /** A notice of `kind` recorded for `sub-t1` at `at`, and told to somebody then unless `told` is false. */
    async function reachedAt(notices, at, { kind = 'version-retired', told = true } = {}) {
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind,
                    subject: 'ret-earlier',
                    content: { kind },
                },
            ],
            at,
        );
        if (told) deliveredAt(notices, at);
    }

    test('one reached eleven months ago holds the announcement back, counted', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2025-11-15T09:00:00.000Z'));
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_WITHIN_TWELVE_MONTHS']);
        assert.deepEqual(preview.blockers[0].params, { count: 1 });
        assert.deepEqual(
            preview.reached.map((row) => [row.subscriptionId, row.reachedRecently]),
            [
                ['sub-t1', true],
                ['sub-t2', false],
            ],
        );
    });

    test('one reached exactly twelve months ago still does', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2025-10-15T09:00:00.000Z'));
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_WITHIN_TWELVE_MONTHS']);
    });

    test('one reached a moment longer ago does not', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2025-10-15T08:59:59.999Z'));
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), []);
    });

    test('one whose notice reached somebody counts from then, though recorded long before', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2025-08-15T09:00:00.000Z'));
        deliveredAt(notices, new Date('2026-09-15T09:00:00.000Z'));
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_WITHIN_TWELVE_MONTHS']);
    });

    // @requirement SC-BUN-041 — Retirements of plan and add-on reach a subscription at most once in twelve months
    test('an add-on retirement it was told of counts as well', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2026-06-15T09:00:00.000Z'), {
            kind: 'bundle-version-retired',
        });
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), ['RETIREMENT_WITHIN_TWELVE_MONTHS']);
        assert.deepEqual(preview.blockers[0].params, { count: 1 });
    });

    // @requirement SC-BUN-041 — Retirements of plan and add-on reach a subscription at most once in twelve months
    test('a notice still waiting for somebody to tell holds nothing back', async () => {
        const notices = noticeRecord();
        await reachedAt(notices, new Date('2026-09-15T09:00:00.000Z'), { told: false });
        const { service } = retiring({ notices });

        assert.deepEqual(codesOf(await service.preview(RETIRED.id, REPLACEMENT.id, NOW)), []);
    });

    // @requirement SC-BUN-041 — Retirements of plan and add-on reach a subscription at most once in twelve months
    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('a waiting notice goes out only twelve months after the subscription was told of another', async () => {
        let answer = { recipients: [], channel: 'email' };
        const notices = noticeRecord();
        const { service } = retiring({ notices, port: sendingPort(() => answer) });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        // Meanwhile sub-t1 is told of the retirement of an add-on it holds.
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'bundle-version-retired',
                    subject: 'bv-other',
                    content: { kind: 'bundle-version-retired' },
                },
            ],
            NOW,
        );
        const addOn = [...notices.rows.values()].find((row) => row.subject === 'bv-other');
        Object.assign(addOn, {
            deliveredAt: NOW,
            delivery: { recipients: ['admin@example.com'], channel: 'email' },
        });
        answer = { recipients: ['admin@example.com'], channel: 'email' };
        const toldOfThis = (subscriptionId) =>
            [...notices.rows.values()].some(
                (row) =>
                    row.subscriptionId === subscriptionId &&
                    row.kind === 'version-retired' &&
                    row.deliveredAt !== null,
            );

        await service.sendUndelivered(new Date('2026-10-20T09:00:00.000Z'));
        assert.deepEqual([toldOfThis('sub-t1'), toldOfThis('sub-t2')], [false, true]);

        await service.sendUndelivered(new Date('2027-10-16T09:00:00.000Z'));
        assert.equal(toldOfThis('sub-t1'), true);
    });

    // On 25 October 2026 Berlin's clocks have gone back, on 25 October 2025
    // they had not: 13:00 there is 12:00 UTC now and was 11:00 UTC a year before.
    const CLOCKS_BACK = new Date('2026-10-25T12:00:00.000Z');
    const AN_HOUR_APART = new Date('2025-10-25T11:30:00.000Z');

    // @requirement SC-SUB-053 — Calendar months are counted in the installation's time zone
    test('counted in the installation’s zone', async () => {
        for (const [timeZone, codes] of [
            ['Europe/Berlin', ['RETIREMENT_WITHIN_TWELVE_MONTHS']],
            ['UTC', []],
        ]) {
            const notices = noticeRecord();
            await reachedAt(notices, AN_HOUR_APART);
            const { service } = retiring({ notices, timeZone });
            const preview = await service.preview(RETIRED.id, REPLACEMENT.id, CLOCKS_BACK);
            assert.deepEqual(codesOf(preview), codes, timeZone);
        }
    });

    // @requirement SC-SUB-053 — Calendar months are counted in the installation's time zone
    test('a waiting notice counts them in the installation’s zone too', async () => {
        for (const [timeZone, sent] of [
            ['Europe/Berlin', false],
            ['UTC', true],
        ]) {
            let answer = { recipients: [], channel: 'email' };
            const notices = noticeRecord();
            const { service } = retiring({ notices, port: sendingPort(() => answer), timeZone });
            await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
            await notices.record(
                [
                    {
                        tenantId: 't1',
                        subscriptionId: 'sub-t1',
                        kind: 'bundle-version-retired',
                        subject: 'bv-other',
                        content: { kind: 'bundle-version-retired' },
                    },
                ],
                AN_HOUR_APART,
            );
            Object.assign(
                [...notices.rows.values()].find((row) => row.subject === 'bv-other'),
                {
                    deliveredAt: AN_HOUR_APART,
                    delivery: { recipients: ['admin@example.com'], channel: 'email' },
                },
            );
            answer = { recipients: ['admin@example.com'], channel: 'email' };

            await service.sendUndelivered(CLOCKS_BACK);
            const told = [...notices.rows.values()].some(
                (row) =>
                    row.subscriptionId === 'sub-t1' &&
                    row.kind === 'version-retired' &&
                    row.deliveredAt !== null,
            );
            assert.equal(told, sent, timeZone);
        }
    });

    test('a notice of another kind does not count', async () => {
        const notices = noticeRecord();
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'version-offered',
                    subject: 'pv-2',
                    content: { kind: 'version-offered' },
                },
            ],
            new Date(NOW.getTime() - DAY),
        );
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(codesOf(preview), []);
    });
});

describe('announcing a retirement', () => {
    const shown = ['sub-t1', 'sub-t2'];

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('keeps the announcement, records a notice per subscription and tells each', async () => {
        const { service, retirements, notices, port, audited } = retiring();

        const result = await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.equal(result.told, 2);
        assert.equal(result.failed, 0);
        assert.deepEqual(retirements.rows, [
            {
                id: 'ret-1',
                retired: { planVersionId: 'pv-1', planKey: 'STANDARD', version: 1 },
                replacement: { planVersionId: 'pv-2', planKey: 'STANDARD', version: 2 },
                announcedAt: NOW,
                announcedBy: 'web:operator@example.com:admin',
            },
        ]);
        assert.deepEqual(port.sent[0], {
            kind: 'version-retired',
            tenantId: 't1',
            subscriptionId: 'sub-t1',
            retirementId: 'ret-1',
            retired: RETIRED_SIDE,
            replacement: REPLACEMENT_SIDE,
            changes: PRICE_CHANGES,
            billingCycle: 'MONTHLY',
            effectiveAt: '2027-02-01T00:00:00.000Z',
            lastDayToCancel: '2027-01-31',
            addOnsEnding: [],
            addOnsOverlapping: [],
            addOnsRepriced: [],
        });
        assert.deepEqual(idsOf(port.sent), shown);
        const [kept] = await notices.listForSubscription('sub-t2');
        assert.equal(kept.subject, 'pv-1', 'kept once per subscription and retired version');
        assert.ok(kept.deliveredAt, 'recorded as sent');
        assert.deepEqual(kept.content, port.sent[1], 'recorded as it was told, prices included');
        assert.deepEqual(audited, [
            {
                actor: ACTOR,
                entity: 'PlanVersion',
                entityId: 'pv-1',
                action: 'PLAN_VERSION_RETIRE',
                changes: {
                    retirementId: 'ret-1',
                    replacementPlanVersionId: 'pv-2',
                    subscriptions: 2,
                },
            },
        ]);
    });

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('writes the announcement and its notices in one transaction', async () => {
        const { service, retirements, notices, tx } = retiring();

        await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.deepEqual(retirements.createdIn, [tx]);
        assert.deepEqual(notices.recordedIn, [tx]);
    });

    // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
    test('accepts the subscriptions shown in any order', async () => {
        const { service } = retiring();

        const result = await service.announce(
            RETIRED.id,
            REPLACEMENT.id,
            ['sub-t2', 'sub-t1'],
            ACTOR,
            NOW,
        );

        assert.equal(result.told, 2);
    });

    for (const [name, ids] of [
        ['one more than it reaches', ['sub-t1', 'sub-t2', 'sub-t3']],
        ['one fewer', ['sub-t1']],
        ['the same number, one of them another', ['sub-t1', 'sub-t3']],
        ['a repeated one in place of a missing one', ['sub-t1', 'sub-t1']],
    ]) {
        // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
        test(`refuses when the subscriptions shown are ${name}, and writes nothing`, async () => {
            const { service, retirements, notices, port } = retiring();

            const error = await rejection(
                service.announce(RETIRED.id, REPLACEMENT.id, ids, ACTOR, NOW),
            );

            assert.ok(error instanceof ConflictException);
            const body = error.getResponse();
            assert.equal(body.code, 'RETIREMENT_PREVIEW_CHANGED');
            assert.deepEqual(idsOf(body.preview.reached), shown, 'with the preview as it stands');
            assert.equal(retirements.rows.length, 0);
            assert.equal(notices.rows.size, 0);
            assert.equal(port.sent.length, 0);
        });
    }

    // @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
    test('refuses what the preview reports, with every blocker, and writes nothing', async () => {
        const onSale = version({ validUntil: '2026-12-31T00:00:00.000Z' });
        const draft = version({ id: 'pv-3', version: 3, publishedAt: null });
        const { service, retirements, notices } = retiring({ rows: [onSale, draft] });

        const error = await rejection(service.announce(onSale.id, draft.id, shown, ACTOR, NOW));

        assert.ok(error instanceof UnprocessableEntityException);
        const body = error.getResponse();
        assert.equal(body.code, 'RETIREMENT_VERSION_ON_SALE');
        assert.deepEqual(
            body.blockers.map((blocker) => blocker.code),
            ['RETIREMENT_VERSION_ON_SALE', 'RETIREMENT_REPLACEMENT_NOT_ON_SALE'],
        );
        assert.equal(retirements.rows.length, 0);
        assert.equal(notices.rows.size, 0);
    });

    // @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
    test('refuses where the terms are not confirmed, and writes nothing', async () => {
        const { service, retirements, notices, port } = retiring({ termsConfirmed: false });

        const error = await rejection(
            service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW),
        );

        assert.equal(error.getResponse().code, 'RETIREMENT_TERMS_NOT_CONFIRMED');
        assert.equal(retirements.rows.length, 0);
        assert.equal(notices.rows.size, 0);
        assert.deepEqual(port.sent, []);
    });

    // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
    test('a second announcement of the version leaves the subscriptions it told alone', async () => {
        const v3 = version({ id: 'pv-3', version: 3, monthlyNet: '69.00' });
        const { service, port, notices } = retiring({ rows: [RETIRED, REPLACEMENT, v3] });
        await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        const preview = await service.preview(RETIRED.id, v3.id, new Date(NOW.getTime() + DAY));

        assert.deepEqual(
            preview.skipped.map((row) => [row.subscriptionId, row.reason]),
            [
                ['sub-t1', 'already-told'],
                ['sub-t2', 'already-told'],
            ],
        );
        assert.deepEqual(codesOf(preview), ['RETIREMENT_NOTHING_AFFECTED']);
        const error = await rejection(
            service.announce(RETIRED.id, v3.id, [], ACTOR, new Date(NOW.getTime() + DAY)),
        );
        assert.equal(error.getResponse().code, 'RETIREMENT_NOTHING_AFFECTED');
        assert.equal(port.sent.length, 2, 'told once, by the first');
        assert.equal(notices.rows.size, 2);
    });

    // @requirement SC-SUB-026 — A retirement is announced for exactly the subscriptions the operator was shown
    test('one told of it more than a year ago is still left alone', async () => {
        const notices = noticeRecord();
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'version-retired',
                    subject: RETIRED.id,
                    content: { kind: 'version-retired' },
                },
            ],
            new Date('2025-01-01T00:00:00.000Z'),
        );
        const { service } = retiring({ notices });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.deepEqual(idsOf(preview.reached), ['sub-t2']);
        assert.deepEqual(preview.skipped, [
            { tenantId: 't1', subscriptionId: 'sub-t1', reason: 'already-told' },
        ]);
        assert.deepEqual(codesOf(preview), []);
    });

    test('a second announcement of the version, run beside the first, is undone and tells nobody', async () => {
        const notices = noticeRecord();
        const first = retiring({ notices });
        await first.service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);
        // The second read the notices before the first had written any, so its
        // twelve-month check found nothing.
        const second = retiring({ notices });
        notices.listOfKindSince = async () => [];

        const error = await rejection(
            second.service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW),
        );

        assert.ok(error instanceof ConflictException);
        assert.equal(error.getResponse().code, 'RETIREMENT_WITHIN_TWELVE_MONTHS');
        assert.deepEqual(error.getResponse().params, { count: 2 });
        assert.deepEqual(second.rolledBack, [error], 'refused inside its transaction');
        assert.deepEqual(second.port.sent, []);
        assert.deepEqual(second.audited, []);
        assert.equal(notices.rows.size, 2, 'the first announcement’s notices, and no others');
    });

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('a notice that cannot be taken on is left for the next run, and the others are told', async () => {
        const notices = noticeRecord();
        const claim = notices.claim;
        notices.claim = async (key, ...rest) => {
            if (key.subscriptionId === 'sub-t1') throw new Error('connection reset');
            return claim(key, ...rest);
        };
        const { service } = retiring({ notices });

        const result = await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.deepEqual([result.told, result.failed], [1, 1]);
        notices.claim = claim;
        assert.deepEqual(await service.sendUndelivered(new Date(NOW.getTime() + 60_000)), {
            told: 1,
            failed: 0,
        });
    });

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('a notice whose sending and letting go both fail is counted as failed, not thrown', async () => {
        const notices = noticeRecord();
        notices.release = async () => Promise.reject(new Error('database blip'));
        const port = sendingPort(() => {
            throw new Error('mail relay down');
        });
        const { service, retirements } = retiring({ notices, port });

        const result = await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.deepEqual([result.told, result.failed], [0, 2]);
        assert.equal(retirements.rows.length, 1);
    });

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('an audit entry that cannot be written does not make the announcement read as failed', async () => {
        const { service, retirements, port } = retiring();
        service.audit = { log: async () => Promise.reject(new Error('audit down')) };

        const result = await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.equal(result.told, 2);
        assert.equal(retirements.rows.length, 1);
        assert.equal(port.sent.length, 2);
    });

    test('runs inside the bypass, from the first read to the last notice', async () => {
        const bypass = recordingBypass();
        const insideAtSend = [];
        const port = sendingPort((notice) => {
            insideAtSend.push(bypass.inside());
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const { service, reads } = retiring({ bypass, port });

        await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);

        assert.deepEqual(reads, [true]);
        assert.deepEqual(insideAtSend, [true, true]);
    });

    // @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
    test('a notice the application cannot send now stays recorded and goes out with the next run', async () => {
        let failing = true;
        const port = sendingPort(() => {
            if (failing) throw new Error('mail server down');
            return { recipients: ['admin@example.com'], channel: 'email' };
        });
        const { service, notices } = retiring({ port });

        const result = await service.announce(RETIRED.id, REPLACEMENT.id, shown, ACTOR, NOW);
        assert.deepEqual([result.told, result.failed], [0, 2]);
        const [held] = await notices.listForSubscription('sub-t1');
        assert.equal(held.deliveredAt, null, 'recorded, not sent');

        failing = false;
        assert.deepEqual(await service.sendUndelivered(new Date(NOW.getTime() + 60_000)), {
            told: 2,
            failed: 0,
        });
        assert.deepEqual(await service.sendUndelivered(new Date(NOW.getTime() + 120_000)), {
            told: 0,
            failed: 0,
        });
        assert.equal(port.sent.length, 4, 'two attempts that failed, two that went out');
    });
});

// @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
describe('the run that sends what an announcement could not', () => {
    /** An announcement at NOW whose notices the application could not send; `sends` turns it on. */
    async function unsent({ bound, timeZone, underContract } = {}) {
        let sending = false;
        const port = sendingPort((notice) => {
            if (!sending) throw new Error('mail server down');
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const retired = retiring({ port, timeZone, bound, underContract });
        await retired.service.announce(
            RETIRED.id,
            REPLACEMENT.id,
            ['sub-t1', 'sub-t2'],
            ACTOR,
            NOW,
        );
        port.sent.length = 0;
        return { ...retired, sends: () => (sending = true) };
    }

    test('sends only retirement notices, and leaves one another run holds', async () => {
        const { service, notices, port, sends } = await unsent();
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-b',
                    kind: 'version-offered',
                    subject: 'pv-2',
                    content: { kind: 'version-offered' },
                },
            ],
            NOW,
        );
        // Another run took t2's a minute ago; its claim holds for a quarter of an hour.
        const [t2] = await notices.listForSubscription('sub-t2');
        const taken = new Date(NOW.getTime() + 60_000);
        await notices.claim(
            {
                tenantId: 't2',
                subscriptionId: 'sub-t2',
                kind: 'version-retired',
                subject: t2.subject,
            },
            t2.content,
            taken,
            new Date(taken.getTime() - 15 * 60_000),
        );
        sends();

        assert.deepEqual(await service.sendUndelivered(new Date(taken.getTime() + 60_000)), {
            told: 1,
            failed: 0,
        });
        assert.deepEqual(idsOf(port.sent), ['sub-t1']);
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('a notice sent late names the date counted from its sending, and the day before it', async () => {
        const { service, notices, port, sends } = await unsent();
        sends();
        // Two months late: three calendar months from now end on 15 March, and
        // the first term end after it is 1 April — not 1 February.
        const late = new Date('2026-12-15T09:00:00.000Z');

        await service.sendUndelivered(late);

        assert.deepEqual(
            port.sent.map((notice) => [
                notice.subscriptionId,
                notice.effectiveAt,
                notice.lastDayToCancel,
            ]),
            [
                ['sub-t1', '2027-04-01T00:00:00.000Z', '2027-03-31'],
                ['sub-t2', '2027-04-01T00:00:00.000Z', '2027-03-31'],
            ],
        );
        const [kept] = await notices.listForSubscription('sub-t1');
        assert.deepEqual(kept.content, port.sent[0], 'recorded as it was told, with the new date');
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('a notice sent late names the day before its date in the installation’s zone', async () => {
        const { service, port, sends } = await unsent({ timeZone: 'America/New_York' });
        sends();

        await service.sendUndelivered(new Date('2026-12-15T09:00:00.000Z'));

        assert.deepEqual(
            port.sent.map((notice) => notice.lastDayToCancel),
            ['2027-03-30', '2027-03-30'],
            '1 April at midnight UTC is 20:00 on 31 March in New York',
        );
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('a notice sent after the ones before it counts from its own sending, not from the start of the run', async () => {
        // The run starts 200 ms before midnight on 30 November: three calendar
        // months on is 28 February, 23:59:59.800, so 1 March may be named. The
        // first answer takes half a second, so the second notice is sent after
        // midnight, where 1 March is less than three months away: it names 1 April.
        let sending = false;
        let first = true;
        const port = sendingPort(async (notice) => {
            if (!sending) throw new Error('mail server down');
            if (first) {
                first = false;
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
            return { recipients: [`${notice.tenantId}@example.com`], channel: 'email' };
        });
        const { service } = retiring({ port });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        port.sent.length = 0;
        sending = true;

        await service.sendUndelivered(new Date('2026-11-30T23:59:59.800Z'));

        assert.deepEqual(
            port.sent.map((notice) => [notice.subscriptionId, notice.effectiveAt]),
            [
                ['sub-t1', '2027-03-01T00:00:00.000Z'],
                ['sub-t2', '2027-04-01T00:00:00.000Z'],
            ],
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('a notice answered too late with nobody to tell is tried again, not recorded as told', async () => {
        let delayMs = 60;
        let recipients = [];
        const port = sendingPort(async () => {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            return { recipients, channel: 'email' };
        });
        const { service, notices } = retiring({ port });
        // The answers come after the attempt has counted as failed.
        shortenTheWait(service, 'deliveryTimeoutMs', 20);
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        await new Promise((resolve) => setTimeout(resolve, 150));
        const [{ deliveredAt: afterTheLateAnswer }] = await notices.listForSubscription('sub-t1');
        delayMs = 0;
        recipients = ['admin@example.com'];

        const run = await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.equal(afterTheLateAnswer, null, 'nobody, however late, is not a delivery');
        assert.deepEqual(run, { told: 2, failed: 0 });
    });

    // @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
    test('a notice sent a minute late keeps the date it was announced with', async () => {
        const { service, port, sends } = await unsent();
        sends();

        await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.deepEqual(
            port.sent.map((notice) => notice.effectiveAt),
            ['2027-02-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'],
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('a notice the application tells nobody of is tried again until somebody is told', async () => {
        let recipients = [];
        const port = sendingPort(() => ({ recipients, channel: 'email' }));
        const { service, notices } = retiring({ port });

        const announced = await service.announce(
            RETIRED.id,
            REPLACEMENT.id,
            ['sub-t1', 'sub-t2'],
            ACTOR,
            NOW,
        );
        // The record hands out its rows themselves, so the moment is read now.
        const [{ deliveredAt: deliveredToNobody }] = await notices.listForSubscription('sub-t1');
        recipients = ['admin@example.com'];
        const run = await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.deepEqual([announced.told, announced.failed], [0, 2], 'not told, to try again');
        assert.equal(deliveredToNobody, null, 'nobody is not a delivery');
        assert.deepEqual(run, { told: 2, failed: 0 });
        const [kept] = await notices.listForSubscription('sub-t1');
        assert.deepEqual(kept.delivery, { recipients: ['admin@example.com'], channel: 'email' });
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('says once a day, not on every run, that a notice still reaches nobody', async () => {
        const port = sendingPort(() => ({ recipients: [], channel: 'email' }));
        const { service } = retiring({ port });
        const warned = [];
        const original = Logger.prototype.warn;
        Logger.prototype.warn = function (message) {
            warned.push(String(message));
        };
        try {
            await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
            await service.sendUndelivered(new Date(NOW.getTime() + 60_000));
            await service.sendUndelivered(new Date(NOW.getTime() + 120_000));
        } finally {
            Logger.prototype.warn = original;
        }

        assert.equal(port.sent.length, 6, 'tried by the announcement and by both runs');
        assert.equal(
            warned.filter((line) => line.includes('tried again until somebody is told')).length,
            2,
            'once for each notice',
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('tells nobody who has left the version, and still tells the others', async () => {
        const bound = [boundTo('t1'), boundTo('t2')];
        const { service, notices, port, sends } = await unsent({ bound });
        // t1 took the newer version before its notice could go out.
        bound[0].subscription.planVersion = { id: 'pv-2', planId: 'STANDARD', version: 2 };
        sends();

        const run = await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.deepEqual(run, { told: 1, failed: 0 });
        assert.deepEqual(idsOf(port.sent), ['sub-t2']);
        const [kept] = await notices.listForSubscription('sub-t1');
        assert.equal(kept.deliveredAt, null, "t1's notice stays on record, unsent");
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('tells nobody whom the retirement no longer reaches, and still tells the others', async () => {
        const bound = [boundTo('t1'), boundTo('t2')];
        const { service, notices, port, sends } = await unsent({ bound });
        // t2 is cancelled for a day before any date a notice could name now.
        Object.assign(bound[1].subscription, {
            canceledAt: new Date('2026-11-20T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
        });
        sends();

        const run = await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.deepEqual(run, { told: 1, failed: 0 });
        assert.deepEqual(idsOf(port.sent), ['sub-t1']);
        const [kept] = await notices.listForSubscription('sub-t2');
        assert.equal(kept.deliveredAt, null, "t2's notice stays on record, unsent");
    });

    // @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
    test('tells nobody whose contract has ended meanwhile, says so to the operator, and tells them once they have one', async () => {
        const contracts = [contractOf('t1'), contractOf('t2')];
        const { service: underContract } = contractsUnderRetirement(contracts);
        const { service, port, sends } = await unsent({ underContract });
        const minutesLater = (minutes) => new Date(NOW.getTime() + minutes * 60_000);
        contracts[1].effectiveUntil = NOW;
        sends();

        assert.deepEqual(await service.sendUndelivered(minutesLater(1)), { told: 1, failed: 0 });

        assert.deepEqual(idsOf(port.sent), ['sub-t1']);
        const [{ progress }] = await service.list(minutesLater(2));
        assert.deepEqual([progress.notTold, progress.notToldReasons.noLongerReached], [1, 1]);

        contracts.push(contractOf('t2', { effectiveFrom: minutesLater(3) }));
        await service.sendUndelivered(minutesLater(20));
        assert.deepEqual(idsOf(port.sent), ['sub-t1', 'sub-t2']);
    });

    test('runs inside the bypass', async () => {
        const bypass = recordingBypass();
        const notices = noticeRecord();
        const inside = [];
        const original = notices.listUndelivered;
        notices.listUndelivered = async (...args) => {
            inside.push(bypass.inside());
            return original(...args);
        };
        const { service } = retiring({ notices, bypass });

        await service.sendUndelivered(NOW);

        assert.deepEqual(inside, [true]);
    });
});

// @requirement SC-SUB-029 — Every subscription a retirement reaches is told, and what it was told is kept
describe('the run every quarter of an hour', () => {
    function recording() {
        const calls = [];
        return {
            calls,
            offers: {
                sendDue: async (now) => (calls.push(['offers', now]), { told: 0, failed: 0 }),
            },
            retirements: {
                sendUndelivered: async (now) => (
                    calls.push(['retirements', now]),
                    { told: 1, failed: 0 }
                ),
            },
        };
    }

    test('sends what an announcement could not after the offers, reading the clock as it starts', async () => {
        const { calls, offers, retirements } = recording();

        await new VersionNoticeCron(offers, null, retirements).sendDueNotices();

        assert.deepEqual(
            calls.map(([what]) => what),
            ['offers', 'retirements'],
        );
        // Its own moment, not the offers': a retirement's notice counts from
        // when it is sent, which slow offers may have pushed back.
        assert.notEqual(calls[1][1], calls[0][1]);
        assert.ok(calls[1][1] >= calls[0][1]);
    });

    test('sends neither while the application is locked for maintenance', async () => {
        const { calls, offers, retirements } = recording();

        await new VersionNoticeCron(
            offers,
            { isLocked: async () => true },
            retirements,
        ).sendDueNotices();

        assert.deepEqual(calls, []);
    });
});

// @requirement SC-CANC-023 — A plan retirement lets a subscription cancel without notice until it takes effect
describe('the retirement that reaches a subscription', () => {
    const onRetired = { id: 'sub-t1', planVersion: { id: 'pv-1' } };

    test('is what the subscriber was told, until it takes effect', async () => {
        const { service, port } = retiring();
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        const effectiveAt = new Date('2027-02-01T00:00:00.000Z');

        assert.deepEqual(await service.pendingFor(onRetired, NOW), port.sent[0]);
        assert.deepEqual(
            await service.pendingFor(onRetired, new Date(effectiveAt.getTime() - 1)),
            port.sent[0],
        );
        assert.equal(await service.pendingFor(onRetired, effectiveAt), null);
    });

    test('is none once the subscription has left the retired version', async () => {
        const { service } = retiring();
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);

        assert.equal(
            await service.pendingFor({ id: 'sub-t1', planVersion: { id: 'pv-2' } }, NOW),
            null,
        );
        assert.equal(await service.pendingFor({ id: 'sub-t1', planVersion: null }, NOW), null);
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('is none while its notice has reached nobody, and the notice once it has', async () => {
        let sending = false;
        const port = sendingPort(() => {
            if (!sending) throw new Error('mail server down');
            return { recipients: ['admin@example.com'], channel: 'email' };
        });
        const { service } = retiring({ port });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        const before = await service.pendingFor(onRetired, NOW);
        sending = true;
        await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.equal(before, null);
        assert.deepEqual(
            await service.pendingFor(onRetired, NOW),
            port.sent.find((notice) => notice.subscriptionId === 'sub-t1'),
        );
    });

    test('is none for a subscription told only of an offer', async () => {
        const notices = noticeRecord();
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: 'sub-t1',
                    kind: 'version-offered',
                    subject: 'pv-2',
                    content: { kind: 'version-offered' },
                },
            ],
            NOW,
        );
        const { service } = retiring({ notices });

        assert.equal(await service.pendingFor(onRetired, NOW), null);
    });
});

// @requirement SC-BUN-037 — An add-on cannot be booked where it cannot run on a plan the subscription moves to
describe('the retirements a subscription was told of', () => {
    const onRetired = { id: 'sub-t1', planVersion: { id: 'pv-1' } };

    test('stay past their date, for as long as the subscription is on the version', async (t) => {
        const { service, port } = retiring();
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        // The date has come and the move has not run yet — on the clock too, so
        // nothing that reads the time of day can tell this from a later run.
        const afterTheDate = new Date('2027-02-02T00:00:00.000Z');
        t.mock.timers.enable({ apis: ['Date'], now: afterTheDate });

        assert.equal(await service.pendingFor(onRetired, afterTheDate), null);
        assert.deepEqual(await service.toldRetirementsOf(onRetired), [port.sent[0]]);
        assert.deepEqual(
            await service.toldRetirementsOf({ id: 'sub-t1', planVersion: { id: 'pv-2' } }),
            [],
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('are none while the notice has reached nobody', async () => {
        const port = sendingPort(() => {
            throw new Error('mail server down');
        });
        const { service } = retiring({ port });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);

        assert.deepEqual(await service.toldRetirementsOf(onRetired), []);
    });
});

describe('an installation that cannot find whom a retirement reaches', () => {
    const blindWith = (termsConfirmed) =>
        new VersionRetirementService(
            { findVersionById: async () => null },
            {},
            noticeRecord(),
            sendingPort(),
            retirementStore(),
            { run: async (work) => work() },
            { tenantBilling: { orderlyRetirement: { termsConfirmed } } },
        );

    test('is refused at start once its terms allow retiring', () => {
        assert.doesNotThrow(() => retiring().service.onModuleInit());
        assert.throws(() => blindWith(true).onModuleInit(), /listBoundToVersion/);
    });

    test('starts while they do not, since it never retires', () => {
        assert.doesNotThrow(() => blindWith(false).onModuleInit());
    });
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('a retirement announced before one of its features was replaced', () => {
    const OF_BEFORE = { ...RETIRED, features: ['OLD'] };
    const RENAMING = { ...REPLACEMENT, features: ['NEW'] };
    /** What `notice` names as changing, and the features of both versions. */
    const readOf = ({ changes, retired, replacement }) => [
        changes.map(({ field }) => field),
        retired.features,
        replacement.features,
    ];
    const THE_PRICE_ALONE = [['monthlyNet'], ['NEW'], ['NEW']];

    test('reads on the tenant’s page as changing the price alone, and stays on record as told', async () => {
        const names = namesUntilReplaced();
        const { service, notices, port } = retiring({ rows: [OF_BEFORE, RENAMING], names });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        const [told] = port.sent;
        assert.deepEqual(readOf(told)[1], ['OLD'], 'premise: told by the key of then');
        const { subscription } = boundTo('t1');
        assert.deepEqual(await service.pendingFor(subscription, NOW), told);
        names.replace({ NEW: 'OLD' });

        const pending = await service.pendingFor(subscription, NOW);

        assert.deepEqual(readOf(pending), THE_PRICE_ALONE);
        const [record] = await notices.listForSubscription('sub-t1');
        assert.deepEqual(record.content, told);
    });

    test('goes out late by the names of the day it is sent', async () => {
        const names = namesUntilReplaced();
        let recipients = [];
        const port = sendingPort(() => ({ recipients, channel: 'email' }));
        const { service } = retiring({ rows: [OF_BEFORE, RENAMING], names, port });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sub-t1', 'sub-t2'], ACTOR, NOW);
        names.replace({ NEW: 'OLD' });
        recipients = ['admin@example.com'];
        port.sent.length = 0;

        await service.sendUndelivered(new Date(NOW.getTime() + 60_000));

        assert.deepEqual(port.sent.map(readOf), [THE_PRICE_ALONE, THE_PRICE_ALONE]);
    });
});
