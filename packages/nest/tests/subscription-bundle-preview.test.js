import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriptionBundlePreviewService } from '../dist/billing/index.js';
import { FakeBundleRepository, FakeSubscriptionBundleRepository } from '../dist/testing/index.js';
import { anAccount, line as journalLine } from './helpers/charge-journal.js';
import {
    anInvoicingInstallation,
    invoicingAdapter,
    line as invoicedLine,
} from './helpers/invoice-run.js';
import { unsupportedTaxCase } from './helpers/tax-adapter.js';

// SubscriptionBundlePreviewService (#37) — add/cancel preview with
// proration (shared computeProration helper), redundancy hint
// (sakarel AK-13), requires dependency check (#35) and self-service policy.

const SUB_A = 'sub-a';
const NOW = new Date('2026-05-17T00:00:00Z');

// May 2026: 31 period days, from 05-17 there are 15 days remaining.
const CTX = {
    subscriptionId: SUB_A,
    currentPlanKey: 'PRO',
    // What the version of PRO the subscription is bound to holds.
    planFeatures: ['CORE', 'WHATSAPP'],
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    startedAt: new Date('2026-01-01T00:00:00Z'),
    currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
    currentPeriodEnd: new Date('2026-06-01T00:00:00Z'),
    // Nothing ends this plan, so nothing caps a bundle booked on it.
    parentEndsAt: null,
    planCalendar: { timeZone: 'UTC', anchorDay: null },
    plansAhead: [],
};

let bundleRepo;
let subBundleRepo;

beforeEach(() => {
    bundleRepo = new FakeBundleRepository();
    subBundleRepo = new FakeSubscriptionBundleRepository();
});

function buildService({ catalogEntryRepo = null, blockedBundles = null, ...config } = {}) {
    return new SubscriptionBundlePreviewService(
        subBundleRepo,
        bundleRepo,
        catalogEntryRepo,
        blockedBundles,
        config,
    );
}

function catalogEntryRepoWith(requiresByFeature) {
    return {
        listFeatures: async () =>
            Object.entries(requiresByFeature).map(([featureKey, requires]) => ({
                featureKey,
                requires,
            })),
    };
}

async function createPublishedBundle({
    key,
    features = ['F'],
    monthlyNet = '31.00',
    yearlyNet = '310.00',
    pricingOverrides = [],
    planIds,
} = {}) {
    const bundle = await bundleRepo.create({ bundleKey: key, label: key });
    const draft = await bundleRepo.createDraft({
        bundleId: bundle.id,
        features,
        monthlyNet,
        yearlyNet,
        pricingOverrides,
        compatibility: planIds ? { planIds } : {},
    });
    return bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validUntil: null,
    });
}

// @requirement SC-BUN-074 — A tenant reads what a booking commits to before confirming it
// @requirement SC-BUN-100 — An add-on that needs a feature the tenant would not have is refused as its preview says
// @requirement SC-BUN-026 — An add-on that is not sold self-service says so and says who to ask
// @requirement SC-PRIC-002 — A part-period is charged by days
describe('SubscriptionBundlePreviewService — previewAdd', () => {
    test('proration: prorated amount until period end + next-period price', async () => {
        const bv = await createPublishedBundle({ key: 'B1', monthlyNet: '31.00' });
        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);

        assert.equal(dto.action, 'add');
        assert.equal(dto.nextPeriodPriceNet, 31);
        assert.equal(dto.proration.daysInPeriod, 31);
        assert.equal(dto.proration.daysRemainingInPeriod, 15);
        assert.equal(dto.proration.currentPriceNet, 0);
        assert.equal(dto.proration.targetPriceNet, 31);
        assert.equal(dto.proration.prorataDeltaNet, 15);
        assert.deepEqual(dto.blockers, []);
    });

    test('YEARLY cycle uses yearlyNet, plan-specific pricing override wins', async () => {
        const bv = await createPublishedBundle({
            key: 'B1',
            yearlyNet: '310.00',
            pricingOverrides: [{ planId: 'PRO', yearlyNet: '250.00' }],
        });
        const dto = await buildService().previewAdd(
            { ...CTX, billingCycle: 'YEARLY' },
            { bundleVersionId: bv.id },
            NOW,
        );
        assert.equal(dto.nextPeriodPriceNet, 250);
        assert.equal(dto.proration.targetPriceNet, 250);
    });

    test('TRIAL: no proration (no paid period yet)', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const dto = await buildService().previewAdd(
            { ...CTX, status: 'TRIAL' },
            { bundleVersionId: bv.id },
            NOW,
        );
        assert.equal(dto.proration, null);
        assert.equal(dto.nextPeriodPriceNet, 31);
    });

    test('the preview quotes no commitment, because a booking makes none', async () => {
        // What the tenant is shown before agreeing has to be what the booking
        // writes — `bundle-price.ts` demands that of prices and it holds for
        // terms too. A preview naming a commitment the booking does not create
        // describes a different contract from the one signed.
        const bv = await createPublishedBundle({ key: 'B1' });
        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);
        assert.equal(dto.minimumTermMonths, 0);
        assert.equal(dto.minimumTermEndsAt, null);
    });

    test('the preview quotes a commitment an operator configured', async () => {
        const bv = await createPublishedBundle({ key: 'B1c' });
        const dto = await buildService({ defaultMinimumTermMonths: 12 }).previewAdd(
            CTX,
            { bundleVersionId: bv.id },
            NOW,
        );
        assert.equal(dto.minimumTermMonths, 12);
        assert.equal(dto.minimumTermEndsAt.toISOString(), '2027-05-17T00:00:00.000Z');
    });

    // @requirement SC-SUB-053 — Calendar months are counted in the installation's time zone
    test('the preview quotes a commitment ending on its day in the installation’s zone', async () => {
        // At 00:30 on 31 May in Berlin, 30 May in UTC: one month ends at
        // 00:30 on 30 June there.
        const bv = await createPublishedBundle({ key: 'B1z' });
        const inBerlin = new SubscriptionBundlePreviewService(
            subBundleRepo,
            bundleRepo,
            null,
            null,
            { defaultMinimumTermMonths: 1 },
            { timeZone: 'Europe/Berlin' },
        );
        const dto = await inBerlin.previewAdd(
            CTX,
            { bundleVersionId: bv.id },
            new Date('2026-05-30T22:30:00Z'),
        );
        assert.equal(dto.minimumTermEndsAt.toISOString(), '2026-06-29T22:30:00.000Z');
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('redundancy (AK-13): feature already in plan → hint + warning', async () => {
        const bv = await createPublishedBundle({ key: 'B1', features: ['WHATSAPP', 'NEU'] });
        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);

        assert.deepEqual(dto.redundantFeatures, [
            { featureKey: 'WHATSAPP', coveredBy: 'PLAN', coveredByKey: 'PRO' },
        ]);
        assert.ok(dto.warnings.some((w) => w.code === 'REDUNDANT_FEATURES'));
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('redundancy: feature already in another active bundle → hint with bundleKey + warning', async () => {
        const existing = await createPublishedBundle({ key: 'ALT', features: ['CAMPAIGNS'] });
        await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: existing.id,
            startedAt: new Date('2026-02-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });
        // NEWSLETTER is new: an overlap in part, which warns. One covered
        // whole is refused, and has its own suite.
        const bv = await createPublishedBundle({
            key: 'NEU',
            features: ['CAMPAIGNS', 'NEWSLETTER'],
        });

        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);
        assert.deepEqual(dto.redundantFeatures, [
            { featureKey: 'CAMPAIGNS', coveredBy: 'BUNDLE', coveredByKey: 'ALT' },
        ]);
        assert.deepEqual(dto.blockers, []);
        assert.ok(dto.warnings.some((w) => w.code === 'REDUNDANT_FEATURES'));
    });

    test('requires (#35): uncovered dependency → missingRequires + blocker', async () => {
        const bv = await createPublishedBundle({
            key: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
        });
        const dto = await buildService({
            catalogEntryRepo: catalogEntryRepoWith({
                TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'],
            }),
        }).previewAdd(CTX, { bundleVersionId: bv.id }, NOW);

        assert.deepEqual(dto.missingRequires, ['RESOURCE_MANAGEMENT']);
        assert.ok(dto.blockers.some((b) => b.code === 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED'));
    });

    test('requires: coverage by plan or active bundle → no blocker', async () => {
        const planCovered = await createPublishedBundle({ key: 'P', features: ['X'] });
        const svc = buildService({
            catalogEntryRepo: catalogEntryRepoWith({ X: ['WHATSAPP'] }),
        });
        const viaPlan = await svc.previewAdd(CTX, { bundleVersionId: planCovered.id }, NOW);
        assert.deepEqual(viaPlan.missingRequires, []);

        const ressourcen = await createPublishedBundle({
            key: 'RESSOURCEN',
            features: ['RESOURCE_MANAGEMENT'],
        });
        await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: ressourcen.id,
            startedAt: new Date('2026-02-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });
        const turniere = await createPublishedBundle({
            key: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
        });
        const viaBundle = await buildService({
            catalogEntryRepo: catalogEntryRepoWith({
                TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'],
            }),
        }).previewAdd(CTX, { bundleVersionId: turniere.id }, NOW);
        assert.deepEqual(viaBundle.missingRequires, []);
    });

    test('requires: without CatalogEntryRepository no check (graceful)', async () => {
        const bv = await createPublishedBundle({
            key: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
        });
        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);
        assert.deepEqual(dto.missingRequires, []);
    });

    test('self-service policy: sales-only bundle → blocker BUNDLE_NOT_SELF_SERVICE', async () => {
        const bv = await createPublishedBundle({ key: 'ENTERPRISE_PACK' });
        const dto = await buildService({
            blockedBundles: { bundleKeys: ['ENTERPRISE_PACK'] },
        }).previewAdd(CTX, { bundleVersionId: bv.id }, NOW);
        assert.ok(dto.blockers.some((b) => b.code === 'BUNDLE_NOT_SELF_SERVICE'));
    });

    test('blocker: plan-incompatible + already booked', async () => {
        const incompatible = await createPublishedBundle({ key: 'B1', planIds: ['STARTER'] });
        const svc = buildService();
        const dto = await svc.previewAdd(CTX, { bundleVersionId: incompatible.id }, NOW);
        assert.ok(dto.blockers.some((b) => b.code === 'BUNDLE_INCOMPATIBLE_WITH_PLAN'));

        const booked = await createPublishedBundle({ key: 'B2' });
        await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: booked.id,
            startedAt: new Date('2026-02-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });
        const again = await svc.previewAdd(CTX, { bundleVersionId: booked.id }, NOW);
        assert.ok(again.blockers.some((b) => b.code === 'BUNDLE_ALREADY_SUBSCRIBED'));
    });

    test('unknown bundle version → NotFound', async () => {
        await assert.rejects(
            () => buildService().previewAdd(CTX, { bundleVersionId: 'nope' }, NOW),
            /not found/,
        );
    });
});

// @requirement SC-BUN-073 — An add-on can be cancelled at any time and ends with the period it is in
// @requirement SC-BUN-028 — A cancelled booking can be reinstated only before its cancellation takes effect
describe('SubscriptionBundlePreviewService — previewCancel', () => {
    test('effectiveAt = period end when minimum term expired', async () => {
        const bv = await createPublishedBundle({ key: 'B1', monthlyNet: '31.00' });
        const booking = await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2025-01-01T00:00:00Z'),
            minimumTermEndsAt: new Date('2026-01-01T00:00:00Z'),
        });

        const dto = await buildService().previewCancel(
            CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.equal(dto.action, 'cancel');
        assert.equal(dto.effectiveAt.toISOString(), '2026-06-01T00:00:00.000Z');
        assert.equal(dto.nextPeriodSavingsNet, 31);
        assert.deepEqual(dto.blockers, []);
        assert.deepEqual(dto.warnings, []);
    });

    /** A booking whose minimum term runs to 1 March 2027, past the period end. */
    async function bookedWithATerm() {
        const bv = await createPublishedBundle({ key: 'B1' });
        return subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2026-03-01T00:00:00Z'),
            minimumTermEndsAt: new Date('2027-03-01T00:00:00Z'),
        });
    }

    test('minimum term binds beyond period end → effectiveAt + warning', async () => {
        const booking = await bookedWithATerm();

        const dto = await buildService().previewCancel(
            CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.equal(dto.effectiveAt.toISOString(), '2027-03-01T00:00:00.000Z');
        assert.ok(dto.warnings.some((w) => w.code === 'MINIMUM_TERM_BINDS'));
    });

    // @requirement SC-BUN-045 — A retirement lets a booking be cancelled without its minimum term until it takes effect
    test('a retirement told for the booking lets it go at the period end, with no term to warn of', async () => {
        const booking = await bookedWithATerm();

        const dto = await buildService().previewCancel(
            CTX,
            { subscriptionBundleId: booking.id, minimumTermLapses: true },
            NOW,
        );
        assert.equal(dto.effectiveAt.toISOString(), '2026-06-01T00:00:00.000Z');
        assert.deepEqual(dto.warnings, []);
    });

    test('already canceled → blocker', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const booking = await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2026-01-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });
        await subBundleRepo.cancel(booking.id, {
            canceledAt: NOW,
            canceledEffectiveAt: CTX.currentPeriodEnd,
        });

        const dto = await buildService().previewCancel(
            CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.ok(dto.blockers.some((b) => b.code === 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED'));
    });

    test('foreign subscription → NotFound (no cross-tenant leak)', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const booking = await subBundleRepo.add({
            subscriptionId: 'sub-other',
            bundleVersionId: bv.id,
            startedAt: new Date('2026-01-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });
        await assert.rejects(
            () => buildService().previewCancel(CTX, { subscriptionBundleId: booking.id }, NOW),
            /not found/,
        );
    });
});

// @requirement SC-BUN-005 — A tenant on a yearly plan chooses the rhythm each add-on is billed in
// @requirement SC-BUN-010 — The period an add-on ends at is its own, not the plan's
describe('a bundle billed in its own rhythm', () => {
    // The booking route has taken a `billingCycle` since bundles gained a
    // rhythm of their own; the preview did not, and quoted the plan's. A tenant
    // asking for a monthly bundle beside a yearly plan was shown the yearly
    // price, prorated across the plan's year, and then charged the monthly one.
    // A preview that describes a different contract from the one written is the
    // one thing a preview may never do.

    const YEARLY_CTX = {
        ...CTX,
        billingCycle: 'YEARLY',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
        planCalendar: { timeZone: 'UTC', anchorDay: 1 },
    };

    test('a monthly bundle on a yearly plan is quoted monthly, over its own month', async () => {
        const bv = await createPublishedBundle({
            key: 'B-CYCLE',
            monthlyNet: '31.00',
            yearlyNet: '310.00',
        });
        const dto = await buildService().previewAdd(
            YEARLY_CTX,
            { bundleVersionId: bv.id, billingCycle: 'MONTHLY' },
            NOW,
        );

        assert.equal(dto.billingCycle, 'MONTHLY');
        assert.equal(dto.nextPeriodPriceNet, 31);
        // May, not the plan's year: 31 days, 15 of them still to come.
        assert.equal(dto.proration.daysInPeriod, 31);
        assert.equal(dto.proration.daysRemainingInPeriod, 15);
        assert.equal(dto.proration.targetPriceNet, 31);
        assert.equal(dto.firstPeriodEnd.toISOString().slice(0, 10), '2026-06-01');
    });

    test('without a cycle it still quotes the plan’s', async () => {
        const bv = await createPublishedBundle({
            key: 'B-DEFAULT',
            monthlyNet: '31.00',
            yearlyNet: '310.00',
        });
        const dto = await buildService().previewAdd(YEARLY_CTX, { bundleVersionId: bv.id }, NOW);

        assert.equal(dto.billingCycle, 'YEARLY');
        assert.equal(dto.nextPeriodPriceNet, 310);
        assert.equal(dto.proration.daysInPeriod, 365);
        assert.equal(dto.firstPeriodEnd.toISOString().slice(0, 10), '2027-01-01');
    });

    test('a yearly bundle beside a monthly plan is refused, not quoted', async () => {
        const bv = await createPublishedBundle({ key: 'B-TOOLONG', yearlyNet: '310.00' });
        const dto = await buildService().previewAdd(
            CTX,
            { bundleVersionId: bv.id, billingCycle: 'YEARLY' },
            NOW,
        );

        assert.ok(
            dto.blockers.some((b) => b.code === 'BUNDLE_CYCLE_EXCEEDS_PLAN'),
            `expected a cycle blocker, got ${JSON.stringify(dto.blockers)}`,
        );
    });

    test('a bundle with no price in the asked rhythm is refused, not given away', async () => {
        // Published with a yearly price only — legitimate, and the publish gate
        // passes it. What it cannot do is answer a monthly request.
        const bv = await createPublishedBundle({
            key: 'B-YEARLY-ONLY',
            monthlyNet: null,
            yearlyNet: '310.00',
        });
        const dto = await buildService().previewAdd(
            YEARLY_CTX,
            { bundleVersionId: bv.id, billingCycle: 'MONTHLY' },
            NOW,
        );

        assert.equal(dto.nextPeriodPriceNet, null);
        assert.equal(dto.proration, null);
        assert.ok(
            dto.blockers.some((b) => b.code === 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN'),
            `expected a pricing blocker, got ${JSON.stringify(dto.blockers)}`,
        );
    });

    test('the preview names the day the plan takes the bundle down with it', async () => {
        const bv = await createPublishedBundle({ key: 'B-ENDING', monthlyNet: '31.00' });
        const endsAt = new Date('2026-08-01T00:00:00Z');
        const dto = await buildService().previewAdd(
            { ...CTX, parentEndsAt: endsAt },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.equal(dto.endsWithPlanAt.toISOString(), endsAt.toISOString());
        // And the term it commits to cannot outlive that day.
        assert.ok(dto.minimumTermEndsAt <= endsAt);
    });

    test('a plan that runs on names no end at all', async () => {
        const bv = await createPublishedBundle({ key: 'B-OPEN', monthlyNet: '31.00' });
        const dto = await buildService().previewAdd(CTX, { bundleVersionId: bv.id }, NOW);

        assert.equal(dto.endsWithPlanAt, null);
    });
});

describe('where the plan’s billing day is read from', () => {
    // The anchor decides which day the bundle's periods land on, so a preview
    // reading it from the wrong place quotes a different first period from the
    // one the booking writes. Three sources, in order of authority.

    test('the stored anchor wins over the window it would be guessed from', async () => {
        const bv = await createPublishedBundle({ key: 'B-ANCHOR', monthlyNet: '31.00' });
        const dto = await buildService().previewAdd(
            {
                ...CTX,
                // The window says the 1st; the subscription is billed on the
                // 31st and February shortened its last boundary.
                currentPeriodStart: new Date('2026-04-30T00:00:00Z'),
                currentPeriodEnd: new Date('2026-05-31T00:00:00Z'),
                planCalendar: { timeZone: 'UTC', anchorDay: 31 },
            },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.equal(dto.firstPeriodEnd.toISOString().slice(0, 10), '2026-05-31');
    });

    test('without one it is read from the window start, not the window end', async () => {
        // The two only differ once a short month has clamped the end, so the
        // fixture is a window that has been through one: 31 January to 28
        // February. Reading the end gives an anchor of 28 and a 31-day cycle to
        // prorate against; reading the start gives 31 and the 28 days the
        // period actually has. The end date is the same either way — which is
        // why asserting on that alone proves nothing.
        const bv = await createPublishedBundle({ key: 'B-FROM-START', monthlyNet: '28.00' });
        const dto = await buildService().previewAdd(
            {
                ...CTX,
                currentPeriodStart: new Date('2026-01-31T00:00:00Z'),
                currentPeriodEnd: new Date('2026-02-28T00:00:00Z'),
                planCalendar: { timeZone: 'UTC', anchorDay: null },
            },
            { bundleVersionId: bv.id },
            new Date('2026-02-17T00:00:00Z'),
        );

        assert.equal(dto.firstPeriodEnd.toISOString().slice(0, 10), '2026-02-28');
        assert.equal(dto.proration.daysInPeriod, 28);
        assert.equal(dto.proration.daysRemainingInPeriod, 11);
    });

    test('a plan with no paid window is quoted no period, rather than a projected one', async () => {
        // A trial, or a subscription awaiting sales. Projecting a boundary from
        // `startedAt` named a commitment the booking does not write — it passes
        // the same null through and stores no window — on a date the eventual
        // paid window need not land on.
        const bv = await createPublishedBundle({ key: 'B-NO-WINDOW', monthlyNet: '31.00' });
        const dto = await buildService().previewAdd(
            {
                ...CTX,
                startedAt: new Date('2026-01-09T00:00:00Z'),
                currentPeriodStart: null,
                currentPeriodEnd: null,
                planCalendar: { timeZone: 'UTC', anchorDay: null },
            },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.equal(dto.firstPeriodEnd, null);
        // …and nothing is prorated against a period that does not exist.
        assert.equal(dto.proration, null);
        // The price it will cost once a window opens is still worth stating.
        assert.equal(dto.nextPeriodPriceNet, 31);
    });
});

describe('what a cancellation preview quotes', () => {
    // It has to name the date the mutation will write. For a monthly bundle
    // beside a yearly plan the plan's boundary is up to eleven months past the
    // bundle's own, and quoting it told the tenant their booking would run — and
    // be billed — for most of a year they had just cancelled.

    const YEARLY_CTX = {
        ...CTX,
        billingCycle: 'YEARLY',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
        planCalendar: { timeZone: 'UTC', anchorDay: 1 },
    };

    test('a monthly booking is quoted its own month end', async () => {
        const bv = await createPublishedBundle({ key: 'B-CANCEL-M', monthlyNet: '31.00' });
        const booking = await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2026-04-01T00:00:00Z'),
            minimumTermEndsAt: null,
            billingCycle: 'MONTHLY',
            currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
            currentPeriodEnd: new Date('2026-06-01T00:00:00Z'),
        });

        const dto = await buildService().previewCancel(
            YEARLY_CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.equal(dto.effectiveAt.toISOString(), '2026-06-01T00:00:00.000Z');
        // …and the saving is a month of it, not a year.
        assert.equal(dto.nextPeriodSavingsNet, 31);
    });

    test('a booking from before the columns existed is quoted the plan’s', async () => {
        const bv = await createPublishedBundle({ key: 'B-CANCEL-LEGACY', yearlyNet: '310.00' });
        const booking = await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2026-01-01T00:00:00Z'),
            minimumTermEndsAt: null,
        });

        const dto = await buildService().previewCancel(
            YEARLY_CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.equal(dto.effectiveAt.toISOString(), '2027-01-01T00:00:00.000Z');
        assert.equal(dto.nextPeriodSavingsNet, 310);
    });

    test('a minimum term running past the booking’s period still binds it', async () => {
        const bv = await createPublishedBundle({ key: 'B-CANCEL-TERM', monthlyNet: '31.00' });
        const booking = await subBundleRepo.add({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            startedAt: new Date('2026-04-01T00:00:00Z'),
            minimumTermEndsAt: new Date('2026-09-01T00:00:00Z'),
            billingCycle: 'MONTHLY',
            currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
            currentPeriodEnd: new Date('2026-06-01T00:00:00Z'),
        });

        const dto = await buildService().previewCancel(
            YEARLY_CTX,
            { subscriptionBundleId: booking.id },
            NOW,
        );
        assert.equal(dto.effectiveAt.toISOString(), '2026-09-01T00:00:00.000Z');
        assert.ok(
            dto.warnings.some((w) => w.code === 'MINIMUM_TERM_BINDS'),
            `expected the term warning, got ${JSON.stringify(dto.warnings)}`,
        );
    });

    // The plan moved from the 1st to the 16th while the booking's month was running.
    // @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
    describe('where the plan moved to another day', () => {
        const MOVED = {
            ...CTX,
            billingCycle: 'YEARLY',
            currentPeriodStart: new Date('2026-05-16T00:00:00Z'),
            currentPeriodEnd: new Date('2027-05-16T00:00:00Z'),
            planCalendar: { timeZone: 'UTC', anchorDay: 16 },
        };
        // The short period is 15 of the 31 days since 16 May.
        // [what, the running period, the minimum term, when it ends, what the period from then would cost]
        for (const [what, [from, until], minimumTermEndsAt, effectiveAt, savedNet] of [
            ['the first period saved is the short one', ['05-01', '06-01'], null, '06-01', 7.26],
            ['the first after the short one is whole', ['06-01', '06-16'], null, '06-16', 15],
            ['the rest of the short one, after a term', ['05-01', '06-01'], '06-10', '06-10', 2.9],
        ]) {
            test(`${what}: ${savedNet}`, async () => {
                const on = (day) => new Date(`2026-${day}T00:00:00Z`);
                const bv = await createPublishedBundle({ key: 'B-MOVED', monthlyNet: '15.00' });
                const booking = await subBundleRepo.add({
                    subscriptionId: SUB_A,
                    bundleVersionId: bv.id,
                    startedAt: on('04-01'),
                    minimumTermEndsAt: minimumTermEndsAt && on(minimumTermEndsAt),
                    billingCycle: 'MONTHLY',
                    currentPeriodStart: on(from),
                    currentPeriodEnd: on(until),
                });
                const dto = await buildService().previewCancel(
                    MOVED,
                    { subscriptionBundleId: booking.id },
                    NOW,
                );
                assert.deepEqual(dto.effectiveAt, on(effectiveAt));
                assert.equal(dto.nextPeriodSavingsNet, savedNet);
            });
        }
    });
});

/**
 * The preview over the subscribers of an installation that invoices, with the
 * subscriber of `tenant-a` of `details`, and `addOns` as what a booking does
 * to the add-ons running beside it; `installation` where the test invoices
 * what the booking charges.
 */
async function previewStatingTax({
    details = {},
    adapter = invoicingAdapter(),
    addOns,
    installation = anInvoicingInstallation({ adapter }),
} = {}) {
    await installation.aSubscriber('tenant-a', details);
    return new SubscriptionBundlePreviewService(
        subBundleRepo,
        bundleRepo,
        null,
        null,
        {},
        { timeZone: 'Europe/Berlin' },
        null,
        addOns ? { ofBooking: async () => addOns } : null,
        installation.subscribers,
    );
}

/** What a booking does where it ends DMS and credits 4.00 of it. */
const ENDS_DMS = {
    addOnsEnding: [
        {
            subscriptionBundleId: 'sb-dms',
            bundleName: 'DMS',
            coveredBy: 'B1',
            creditNet: 4,
            endsAt: NOW,
        },
    ],
    addOnsOverlapping: [],
    addOnsKeptForTheirQuota: [],
    creditCurrency: 'EUR',
    dueNet: 11,
    creditToAccountNet: 0,
    warnings: [],
};

describe('a booking states the tax it is charged at', () => {
    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('the rate decided for the subscriber, and the gross of the one invoice of its first charge', async () => {
        const bv = await createPublishedBundle({ key: 'B1', monthlyNet: '31.00' });
        const preview = await previewStatingTax();

        const dto = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a' },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.deepEqual(dto.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.deepEqual([dto.dueNet, dto.dueGross], [15, 17.85]);
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('the gross it states is the gross of the invoice its first charge is on: 15.00 at 19 % is 17.85', async () => {
        const bv = await createPublishedBundle({ key: 'B1', monthlyNet: '31.00' });
        const installation = anInvoicingInstallation({ adapter: invoicingAdapter() });
        const preview = await previewStatingTax({ installation });

        const dto = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a' },
            { bundleVersionId: bv.id },
            NOW,
        );
        // The booking as the journal charges it: from the day it is booked to
        // the end of the plan's period, under the contract that names it.
        const account = anAccount({
            subscription: {
                currentPeriodStart: CTX.currentPeriodStart,
                currentPeriodEnd: CTX.currentPeriodEnd,
            },
        });
        await account.contract({
            effectiveFrom: NOW,
            lineItems: [
                journalLine('plan', 'STANDARD', 49),
                journalLine('bundle', 'B1', 31, { sourceVersionId: bv.id }),
            ],
        });
        account.book({
            bundleVersionId: bv.id,
            startedAt: NOW,
            currentPeriodStart: NOW,
            currentPeriodEnd: CTX.currentPeriodEnd,
            createdAt: NOW,
        });
        await account.charge(NOW);
        const booked = account.ledger.rows.filter((row) => row.origin === 'bundleBooking');
        assert.equal(booked.length, 1, 'the booking was charged once');
        const [charge] = booked;
        const subscriber = await installation.subscriberRepository.findByTenantId('tenant-a');
        const contract = await installation.aContract(subscriber, {
            lineItems: [invoicedLine('bundle', 'B1', 31)],
        });
        installation.charge(contract, 'bundle', {
            origin: charge.origin,
            periodStart: charge.periodStart,
            periodEnd: charge.periodEnd,
            amountNet: charge.amountNet,
            bookedAt: charge.bookedAt,
            createdAt: charge.bookedAt,
        });
        assert.deepEqual(await installation.run(new Date('2026-05-17T09:00:00.000Z')), {
            issued: 1,
            held: 0,
            failed: 0,
        });
        const [invoice] = installation.store.invoices;

        assert.deepEqual([dto.dueNet, dto.dueGross], [15, 17.85]);
        assert.deepEqual([invoice.totalNet, invoice.totalGross], [dto.dueNet, dto.dueGross]);
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('where it credits an add-on it ends, the rate and no gross', async () => {
        const bv = await createPublishedBundle({ key: 'B1', monthlyNet: '31.00' });
        const preview = await previewStatingTax({ addOns: ENDS_DMS });

        const dto = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a' },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.equal(dto.addOnsEnding.length, 1);
        assert.equal(dto.tax.rate, 19);
        assert.equal(dto.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('a subscriber the adapter cannot treat: the refusal its contract would meet is a blocker', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const preview = await previewStatingTax({ details: { country: 'FR' } });

        const dto = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a' },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.equal(dto.tax.refusal, 'A consumer outside Germany is not supported.');
        assert.deepEqual(dto.blockers, [unsupportedTaxCase().getResponse()]);
        assert.equal(dto.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('in a trial, or wherever the booking writes no contract, the refusal blocks nothing', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const preview = await previewStatingTax({ details: { country: 'FR' } });

        const inTrial = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a', status: 'TRIAL', trialEndsAt: CTX.currentPeriodEnd },
            { bundleVersionId: bv.id },
            NOW,
        );
        const noContract = await preview.previewAdd(
            { ...CTX, tenantId: 'tenant-a', writesAContract: false },
            { bundleVersionId: bv.id },
            NOW,
        );

        assert.deepEqual(inTrial.blockers, []);
        assert.equal(inTrial.dueGross, null);
        assert.deepEqual(noContract.blockers, []);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('without the tenant, or without subscribers, it states neither', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const preview = await previewStatingTax();

        const noTenant = await preview.previewAdd(CTX, { bundleVersionId: bv.id }, NOW);
        const noSubscribers = await buildService().previewAdd(
            { ...CTX, tenantId: 'tenant-a' },
            { bundleVersionId: bv.id },
            NOW,
        );

        for (const dto of [noTenant, noSubscribers]) {
            assert.equal('tax' in dto, false);
            assert.equal('dueGross' in dto, false);
        }
    });
});
