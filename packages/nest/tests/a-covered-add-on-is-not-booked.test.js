// An add-on every feature of which the tenant already holds — through the plan
// version its subscription is bound to, through another add-on still running,
// or through the two together — buys nothing: booked, it would be paid for
// twice. It is refused on the server, on a booking and on undoing a
// cancellation, and the preview shows the same refusal before anybody
// confirms. An add-on that overlaps only in part is sold, with a warning.
//
// The tenant is on Pro, whose bound version holds CORE, DMS and CALENDAR. A
// refusal names the plan as the catalogue does, "Pro", not by its key "PRO".

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    resolveErrorMessage,
    selectChargeableBundles,
} from '@saasicat/core';
import {
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { FakeBundleRepository, FakeSubscriptionBundleRepository } from '../dist/testing/index.js';
import { NAMES_AS_WRITTEN, namesWhere } from './helpers/features-of-the-code.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

const at = (day) => new Date(`${day}T00:00:00.000Z`);
const NOW = at('2026-05-15');
const MOVE = at('2026-07-01');
const SUB = 'sub-1';

/** What the version of Pro the subscription is bound to holds. */
const PRO_FEATURES = ['CORE', 'DMS', 'CALENDAR'];

function addOn(id, label, features, fields = {}) {
    return {
        id,
        bundleId: `b-${id}`,
        bundleKey: id.toUpperCase(),
        label,
        version: 1,
        baseVersionId: null,
        features,
        quotas: {},
        compatibility: {},
        pricingOverrides: [],
        monthlyNet: '9.90',
        yearlyNet: '99.00',
        marketed: true,
        publishedAt: '2026-01-01T00:00:00.000Z',
        supersededAt: null,
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: null,
        publishedChanges: [],
        changeNote: '',
        nonRegressive: true,
        createdByUserId: null,
        publishedByUserId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...fields,
    };
}

/** Everything in it Pro holds. */
const PREMIUM = addOn('premium', 'Premium Allround', ['DMS', 'CALENDAR']);
/** Everything in it but signatures Pro holds. */
const MOSTLY = addOn('mostly', 'Mostly Pro', ['DMS', 'CALENDAR', 'SIGN']);
/** Nothing in it Pro holds. */
const ARCHIVE = addOn('archive', 'Archive', ['ARCHIVE']);
/** Another add-on with Archive's one feature. */
const ARCHIVE_LITE = addOn('archive-lite', 'Archive Lite', ['ARCHIVE']);
/** Half Pro's, half Archive's. */
const DMS_ARCHIVE = addOn('dms-archive', 'DMS Archive', ['DMS', 'ARCHIVE']);
/** Five more users, and no feature. */
const SEATS = addOn('seats', 'Seats', [], { quotas: { users: 5 } });
/** A second version of Premium. */
const PREMIUM_V2 = addOn('premium-v2', 'Premium Allround', ['DMS', 'CALENDAR', 'SIGN'], {
    bundleId: PREMIUM.bundleId,
    bundleKey: PREMIUM.bundleKey,
    version: 2,
});
/** Sold for Pro only, and covered by Pro. */
const PRO_ONLY = addOn('pro-only', 'Pro Only', ['DMS'], {
    compatibility: { planIds: ['PRO'] },
});

const ADD_ONS = [PREMIUM, MOSTLY, ARCHIVE, ARCHIVE_LITE, DMS_ARCHIVE, SEATS, PREMIUM_V2, PRO_ONLY];

/** `versions` in the catalogue, each first version with its add-on. */
function catalogue(versions = ADD_ONS) {
    const bundles = new FakeBundleRepository();
    for (const version of versions) {
        if (version.version === 1) {
            bundles.seedBundle({
                id: version.bundleId,
                bundleKey: version.bundleKey,
                label: version.label,
                description: null,
                icon: null,
                sortOrder: 0,
                i18n: {},
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                deletedAt: null,
            });
        }
        bundles.seedVersion(version);
    }
    return bundles;
}

/** A catalogue of `plans`: what names a plan to the tenant. */
const catalogueOf = (plans) =>
    givenPlanCatalogSource({
        schemaVersion: 1,
        app: { name: 'Test App' },
        currency: 'EUR',
        vatRate: 19,
        plans,
    });
const plan = (id, name) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: {},
    features: PRO_FEATURES,
});
/** Pro, by the name the tenant knows it by. */
const NAMING_PRO = catalogueOf([plan('PRO', 'Pro')]);

/** A plan the subscription is set to move to on 1 July. */
const ahead = (planKey, features, fields = {}) => ({
    planKey,
    billingCycle: 'MONTHLY',
    features,
    from: MOVE,
    by: 'change',
    ...fields,
});

/**
 * Pro, monthly, with the bookings of `running` on it: each a version id, or
 * `{ id, endsAt }` for one cancelled to end then. Booking, reinstating and the
 * preview all read the same stores, and name the plan from `catalogue`.
 */
async function tenantOnPro(running = [], { catalogue: plans = NAMING_PRO } = {}) {
    const bookings = new FakeSubscriptionBundleRepository();
    const bundles = catalogue();
    for (const entry of running) {
        const { id, endsAt = null } = typeof entry === 'string' ? { id: entry } : entry;
        const { id: bookingId } = await bookings.add({
            subscriptionId: SUB,
            bundleVersionId: id,
            startedAt: at('2026-02-01'),
            minimumTermEndsAt: null,
        });
        if (endsAt)
            await bookings.cancel(bookingId, {
                canceledAt: at('2026-02-02'),
                canceledEffectiveAt: endsAt,
            });
    }
    const service = new SubscriptionBundlesService(
        bookings,
        bundles,
        { defaultMinimumTermMonths: 0 },
        null,
        null,
        plans,
    );
    const preview = new SubscriptionBundlePreviewService(
        bookings,
        bundles,
        null,
        null,
        {},
        null,
        plans,
    );
    const context = ({ planFeatures = PRO_FEATURES, plansAhead = [], parentEndsAt = null }) => ({
        currentPlanKey: 'PRO',
        planFeatures,
        plansAhead,
        parentEndsAt,
    });
    return {
        bookings,
        book: (bundleVersionId, given = {}) =>
            service.addBundleToSubscription({
                subscriptionId: SUB,
                bundleVersionId,
                startedAt: NOW,
                planCycle: 'MONTHLY',
                planPeriodStart: at('2026-05-01'),
                planPeriodEnd: at('2026-06-01'),
                planCalendar: { timeZone: 'UTC', anchorDay: 1 },
                ...context(given),
            }),
        preview: (bundleVersionId, given = {}) => {
            const { currentPlanKey, planFeatures, plansAhead, parentEndsAt } = context(given);
            return preview.previewAdd(
                {
                    subscriptionId: SUB,
                    currentPlanKey,
                    planFeatures,
                    billingCycle: 'MONTHLY',
                    status: 'ACTIVE',
                    startedAt: at('2026-01-01'),
                    currentPeriodStart: at('2026-05-01'),
                    currentPeriodEnd: at('2026-06-01'),
                    parentEndsAt,
                    planCalendar: { timeZone: 'UTC', anchorDay: 1 },
                    plansAhead,
                },
                { bundleVersionId },
                NOW,
            );
        },
        /** What the tenant's store is told of the versions `ids`, beside Pro holding `planFeatures`. */
        toldOf: (ids, planFeatures = PRO_FEATURES) =>
            service.resolvePricesFor({ planKey: 'PRO', features: planFeatures }, SUB, ids),
        reinstate: (subscriptionBundleId, given = {}) =>
            service.reactivateBundle({
                subscriptionId: SUB,
                subscriptionBundleId,
                planCycle: 'MONTHLY',
                ...context(given),
            }),
        /** The versions booked, in alphabetical order. */
        booked: async () =>
            (await bookings.listBySubscription(SUB))
                .map((booking) => booking.bundleVersionId)
                .sort(),
    };
}

/** The response of a refused booking, or a failure where it went through. */
async function refusalOf(attempt) {
    return attempt.then(
        () => assert.fail('it was not refused'),
        (error) => {
            assert.equal(error.getStatus?.(), 422, String(error));
            return error.getResponse();
        },
    );
}

/** Refused as covered, naming the add-on and what covers it. */
const covered = (bundleName, coveredBy) => ({
    code: 'BUNDLE_ALREADY_COVERED',
    message:
        `Every feature of ${bundleName} is already included in ${coveredBy}. ` +
        'Booking it would mean paying for them twice.',
    params: { bundleName, coveredBy },
});

/** The warning onboarding answers for `version`, not booked for `refusal`. */
const warnedOf = (version, refusal) => ({
    ...refusal,
    params: { ...refusal.params, bundleVersionId: version.id, bundleName: version.label },
});

const codes = (dto) => dto.blockers.map((blocker) => blocker.code);
const warnings = (dto) => dto.warnings.map((warning) => warning.code);

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on the tenant already holds', () => {
    test('is refused where the plan holds every feature of it, naming the plan', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(
            await refusalOf(tenant.book(PREMIUM.id)),
            covered('Premium Allround', 'Pro'),
        );
        assert.deepEqual(await tenant.booked(), []);
    });

    test('is refused where another add-on running holds it, naming that add-on', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        assert.deepEqual(
            await refusalOf(tenant.book(ARCHIVE_LITE.id)),
            covered('Archive Lite', 'Archive'),
        );
        assert.deepEqual(await tenant.booked(), [ARCHIVE.id]);
    });

    test('is refused where the plan and another add-on hold it together, naming both, the plan first', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        assert.deepEqual(
            await refusalOf(tenant.book(DMS_ARCHIVE.id)),
            covered('DMS Archive', 'Pro, Archive'),
        );
    });

    test('is refused where the add-on holding it is cancelled and still running', async () => {
        const tenant = await tenantOnPro([{ id: ARCHIVE.id, endsAt: at('2099-01-01') }]);
        assert.deepEqual(
            await refusalOf(tenant.book(ARCHIVE_LITE.id)),
            covered('Archive Lite', 'Archive'),
        );
    });

    test('is booked where the add-on that held it has ended', async () => {
        const tenant = await tenantOnPro([{ id: ARCHIVE.id, endsAt: at('2026-03-01') }]);
        await tenant.book(ARCHIVE_LITE.id);
        assert.deepEqual(await tenant.booked(), [ARCHIVE.id, ARCHIVE_LITE.id]);
    });

    test('is measured against the plan it is booked beside, not one it is handed', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(PREMIUM.id, { planFeatures: ['CORE'] });
        assert.deepEqual(await tenant.booked(), [PREMIUM.id]);
    });

    test('a second version of an add-on running is refused as booked, not as covered by itself', async () => {
        const tenant = await tenantOnPro([PREMIUM.id]);
        const refusal = await refusalOf(tenant.book(PREMIUM_V2.id, { planFeatures: ['CORE'] }));
        assert.equal(refusal.code, 'BUNDLE_ALREADY_SUBSCRIBED');
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on that overlaps the tenant’s in part', () => {
    test('is booked where one feature of it is new: the last one decides', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(MOSTLY.id);
        assert.deepEqual(await tenant.booked(), [MOSTLY.id]);
    });

    test('is booked where nothing of it overlaps', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(ARCHIVE.id);
        assert.deepEqual(await tenant.booked(), [ARCHIVE.id]);
    });

    test('of quotas alone is never covered, whatever the plan holds', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(SEATS.id);
        assert.deepEqual(await tenant.booked(), [SEATS.id]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('what the store is told of an add-on', () => {
    /** What `tenant`'s store is told of `version`: how much of it is held already. */
    const standingOf = async (tenant, version, planFeatures) =>
        (await tenant.toldOf([version], planFeatures))[version].standing;

    test('covered by the plan, it names the plan', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(await standingOf(tenant, PREMIUM.id), {
            state: 'covered',
            coveredBy: 'Pro',
        });
    });

    test('covered by another add-on running, it names that add-on', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        assert.deepEqual(await standingOf(tenant, ARCHIVE_LITE.id), {
            state: 'covered',
            coveredBy: 'Archive',
        });
    });

    test('covered by the two together, it names both, the plan first', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        assert.deepEqual(await standingOf(tenant, DMS_ARCHIVE.id), {
            state: 'covered',
            coveredBy: 'Pro, Archive',
        });
    });

    test('overlapping in part, it is sold, and the features paid for twice are named', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(await standingOf(tenant, MOSTLY.id), {
            state: 'overlaps',
            coveredBy: 'Pro',
            features: ['DMS', 'CALENDAR'],
        });
    });

    test('with nothing held, it is bookable', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(await standingOf(tenant, ARCHIVE.id), { state: 'bookable' });
    });

    test('of quotas alone, it is bookable', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(await standingOf(tenant, SEATS.id), { state: 'bookable' });
    });

    test('an add-on cancelled and still running covers it; one that has ended does not', async () => {
        const running = await tenantOnPro([{ id: ARCHIVE.id, endsAt: at('2099-01-01') }]);
        const ended = await tenantOnPro([{ id: ARCHIVE.id, endsAt: at('2026-03-01') }]);
        assert.equal((await standingOf(running, ARCHIVE_LITE.id)).state, 'covered');
        assert.deepEqual(await standingOf(ended, ARCHIVE_LITE.id), { state: 'bookable' });
    });

    test('a version of the same add-on running does not cover the next one', async () => {
        const tenant = await tenantOnPro([PREMIUM.id]);
        assert.deepEqual(await standingOf(tenant, PREMIUM_V2.id, ['CORE']), {
            state: 'bookable',
        });
    });

    test('where nothing names the plan, it names the plan by its key, as the booking does', async () => {
        for (const [name, catalogue] of [
            ['no catalogue', null],
            ['a catalogue without the plan', catalogueOf([plan('BUSINESS', 'Business')])],
            ['a plan without a name', catalogueOf([plan('PRO', undefined)])],
        ]) {
            const tenant = await tenantOnPro([], { catalogue });
            assert.deepEqual(
                await standingOf(tenant, PREMIUM.id),
                { state: 'covered', coveredBy: 'PRO' },
                name,
            );
            assert.deepEqual(
                await refusalOf(tenant.book(PREMIUM.id)),
                covered('Premium Allround', 'PRO'),
                name,
            );
        }
    });

    test('asked about nothing, it says nothing', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(await tenant.toldOf([]), {});
    });

    test('is covered exactly where the booking is refused as covered, naming the same', async () => {
        for (const [running, version] of [
            [[], PREMIUM],
            [[ARCHIVE.id], ARCHIVE_LITE],
            [[ARCHIVE.id], DMS_ARCHIVE],
            [[], MOSTLY],
            [[], ARCHIVE],
            [[], SEATS],
        ]) {
            const tenant = await tenantOnPro(running);
            const standing = await standingOf(tenant, version.id);
            const refusal = await tenant.book(version.id).then(
                () => null,
                (error) => error.getResponse(),
            );
            assert.equal(standing.state === 'covered', refusal !== null, version.label);
            if (refusal) assert.equal(refusal.params.coveredBy, standing.coveredBy, version.label);
        }
    });
});

describe('its preview', () => {
    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('blocks a covered add-on with the refusal the booking gives, and names what holds each feature', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        const dto = await tenant.preview(DMS_ARCHIVE.id);
        assert.deepEqual(dto.blockers, [covered('DMS Archive', 'Pro, Archive')]);
        assert.deepEqual(dto.redundantFeatures, [
            { featureKey: 'DMS', coveredBy: 'PLAN', coveredByKey: 'PRO' },
            { featureKey: 'ARCHIVE', coveredBy: 'BUNDLE', coveredByKey: 'ARCHIVE' },
        ]);
        assert.deepEqual(warnings(dto), [], 'a refusal, not a warning');
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('warns of an add-on that overlaps in part, and lets it be booked', async () => {
        const tenant = await tenantOnPro();
        const dto = await tenant.preview(MOSTLY.id);
        assert.deepEqual(dto.blockers, []);
        assert.deepEqual(warnings(dto), ['REDUNDANT_FEATURES']);
        assert.deepEqual(
            dto.redundantFeatures.map((hint) => hint.featureKey),
            ['DMS', 'CALENDAR'],
        );
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('says nothing of an add-on of quotas alone', async () => {
        const tenant = await tenantOnPro();
        const dto = await tenant.preview(SEATS.id);
        assert.deepEqual(dto.blockers, []);
        assert.deepEqual(dto.warnings, []);
        assert.deepEqual(dto.redundantFeatures, []);
    });

    /** Each booking and its preview, on a fresh tenant each. */
    const CASES = [
        ['the plan covers it', [], PREMIUM.id, {}],
        ['another add-on covers it', [ARCHIVE.id], ARCHIVE_LITE.id, {}],
        ['the two together cover it', [ARCHIVE.id], DMS_ARCHIVE.id, {}],
        [
            'a cancelled add-on still running covers it',
            [{ id: ARCHIVE.id, endsAt: at('2099-01-01') }],
            ARCHIVE_LITE.id,
            {},
        ],
        [
            'an ended add-on covered it',
            [{ id: ARCHIVE.id, endsAt: at('2026-03-01') }],
            ARCHIVE_LITE.id,
            {},
        ],
        ['all but one feature are held', [], MOSTLY.id, {}],
        ['it holds quotas alone', [], SEATS.id, {}],
        [
            'the plan moved to covers it',
            [],
            ARCHIVE.id,
            { plansAhead: [ahead('BUSINESS', ['ARCHIVE'])] },
        ],
        [
            'the plan moved to covers it in part',
            [],
            DMS_ARCHIVE.id,
            { plansAhead: [ahead('BUSINESS', ['ARCHIVE'])] },
        ],
    ];
    for (const [name, running, bundleVersionId, given] of CASES) {
        test(`refuses exactly where the booking does, with its code: ${name}`, async () => {
            const dto = await (await tenantOnPro(running)).preview(bundleVersionId, given);
            const refusal = await (await tenantOnPro(running)).book(bundleVersionId, given).then(
                () => null,
                (error) => error.getResponse(),
            );
            if (refusal === null) assert.deepEqual(dto.blockers, []);
            else assert.ok(codes(dto).includes(refusal.code), `${refusal.code} in ${codes(dto)}`);
        });
    }
});

/** The tenant with `bundleVersionId` booked and cancelled to end in 2099, beside `running`. */
async function cancelled(bundleVersionId, running = []) {
    const tenant = await tenantOnPro(running);
    const { id } = await tenant.bookings.add({
        subscriptionId: SUB,
        bundleVersionId,
        startedAt: at('2026-02-01'),
        minimumTermEndsAt: null,
    });
    await tenant.bookings.cancel(id, {
        canceledAt: at('2026-02-02'),
        canceledEffectiveAt: at('2099-01-01'),
    });
    const stillCancelled = async () => (await tenant.bookings.findById(id)).canceledAt !== null;
    return { ...tenant, id, stillCancelled };
}

/** The refusal of `bundleName`, which `coveredBy` hold whole from the move on 1 July. */
const coveredAhead = (bundleName, coveredBy) => ({
    code: 'BUNDLE_COVERED_ON_UPCOMING_PLAN',
    message:
        `From 2026-07-01, when the subscription changes, every feature of ${bundleName} is ` +
        `included in ${coveredBy}. Booking it would mean paying for them twice.`,
    params: { bundleName, coveredBy, from: '2026-07-01' },
    dayParams: ['from'],
});

describe('undoing the cancellation of an add-on, which books it again', () => {
    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('is refused where the plan has come to hold every feature of it', async () => {
        const tenant = await cancelled(PREMIUM.id);
        assert.deepEqual(
            await refusalOf(tenant.reinstate(tenant.id)),
            covered('Premium Allround', 'Pro'),
        );
        assert.equal(await tenant.stillCancelled(), true);
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('is refused where another add-on running holds it', async () => {
        const tenant = await cancelled(ARCHIVE_LITE.id, [ARCHIVE.id]);
        assert.deepEqual(
            await refusalOf(tenant.reinstate(tenant.id, { planFeatures: ['CORE'] })),
            covered('Archive Lite', 'Archive'),
        );
        assert.equal(await tenant.stillCancelled(), true);
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('goes through where it overlaps in part', async () => {
        const tenant = await cancelled(MOSTLY.id);
        await tenant.reinstate(tenant.id);
        assert.equal(await tenant.stillCancelled(), false);
    });

    // @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
    test('is not covered by the booking itself', async () => {
        const tenant = await cancelled(ARCHIVE.id);
        await tenant.reinstate(tenant.id);
        assert.equal(await tenant.stillCancelled(), false);
    });

    test('is refused where a plan it is set to move to holds it', async () => {
        const tenant = await cancelled(ARCHIVE.id);
        const refusal = await refusalOf(
            tenant.reinstate(tenant.id, { plansAhead: [ahead('BUSINESS', ['ARCHIVE'])] }),
        );
        assert.deepEqual(refusal, coveredAhead('Archive', 'BUSINESS'));
        assert.equal(await tenant.stillCancelled(), true);
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('goes through once the change it was cancelled for is replaced by one to a plan that does not hold it', async () => {
        const tenant = await cancelled(ARCHIVE.id);
        await tenant.reinstate(tenant.id, { plansAhead: [ahead('BUSINESS', ['CORE'])] });
        assert.equal(await tenant.stillCancelled(), false);
    });
});

/**
 * A scheduled change ends, on its day, every add-on its plan holds whole
 * together with the add-ons that stay, so undoing the cancellation of such an
 * add-on, or booking it anew, would sell what ends with the change. Both are
 * measured as the run that makes the change measures it: the plan ahead with
 * the add-ons still running then, of which one cancelled holds nothing. Today
 * the tenant holds CORE alone, and Archive runs beside it; the plan ahead
 * holds DMS.
 */
// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('an add-on a plan ahead holds whole only with an add-on that stays', () => {
    const TODAY = { planFeatures: ['CORE'] };
    const HOLDS_DMS = { ...TODAY, plansAhead: [ahead('BUSINESS', ['CORE', 'DMS'])] };

    test('cannot have its cancellation undone', async () => {
        const tenant = await cancelled(DMS_ARCHIVE.id, [ARCHIVE.id]);
        assert.deepEqual(
            await refusalOf(tenant.reinstate(tenant.id, HOLDS_DMS)),
            coveredAhead('DMS Archive', 'BUSINESS, Archive'),
        );
        assert.equal(await tenant.stillCancelled(), true);
    });

    test('is not booked, and its preview gives the same refusal', async () => {
        const tenant = await tenantOnPro([ARCHIVE.id]);
        assert.deepEqual(
            await refusalOf(tenant.book(DMS_ARCHIVE.id, HOLDS_DMS)),
            coveredAhead('DMS Archive', 'BUSINESS, Archive'),
        );
        assert.deepEqual(await tenant.booked(), [ARCHIVE.id]);
        const dto = await tenant.preview(DMS_ARCHIVE.id, HOLDS_DMS);
        assert.deepEqual(dto.blockers, [coveredAhead('DMS Archive', 'BUSINESS, Archive')]);
    });

    // @requirement SC-BUN-082 — An add-on holds for another only the features it keeps
    test('is refused all the same where the add-on beside it gives the feature up after the move: the refusal asks of the day alone', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
        const tenant = await tenantOnPro([ARCHIVE.id]);
        const [archive] = await tenant.bookings.listBySubscription(SUB);
        // From September Archive continues on a version without its feature;
        // one that brings none stands in for it.
        Object.assign(archive, {
            pendingBundleVersionId: SEATS.id,
            pendingVersionEffectiveAt: at('2026-09-01'),
        });

        assert.deepEqual(
            await refusalOf(tenant.book(DMS_ARCHIVE.id, HOLDS_DMS)),
            coveredAhead('DMS Archive', 'BUSINESS, Archive'),
        );
        const dto = await tenant.preview(DMS_ARCHIVE.id, HOLDS_DMS);
        assert.deepEqual(dto.blockers, [coveredAhead('DMS Archive', 'BUSINESS, Archive')]);
    });

    test('has its cancellation undone where the add-on beside it ends before the move', async (t) => {
        // On 15 May, while the add-on beside it still runs.
        t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
        const tenant = await cancelled(DMS_ARCHIVE.id, [
            { id: ARCHIVE.id, endsAt: at('2026-06-15') },
        ]);
        await tenant.reinstate(tenant.id, HOLDS_DMS);
        assert.equal(await tenant.stillCancelled(), false);
    });

    test('has its cancellation undone where the add-on beside it is cancelled for after the move, and so holds nothing', async (t) => {
        // On 15 May, while the add-on beside it still runs.
        t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
        const tenant = await cancelled(DMS_ARCHIVE.id, [
            { id: ARCHIVE.id, endsAt: at('2026-09-01') },
        ]);
        await tenant.reinstate(tenant.id, HOLDS_DMS);
        assert.equal(await tenant.stillCancelled(), false);
    });

    test('has its cancellation undone where the plan ahead and that add-on hold it in part', async () => {
        const tenant = await cancelled(DMS_ARCHIVE.id, [ARCHIVE.id]);
        await tenant.reinstate(tenant.id, {
            ...TODAY,
            plansAhead: [ahead('BUSINESS', ['CORE', 'CALENDAR'])],
        });
        assert.equal(await tenant.stillCancelled(), false);
    });

    test('has its cancellation undone, and is booked, where no change is scheduled', async () => {
        const tenant = await cancelled(DMS_ARCHIVE.id, [ARCHIVE.id]);
        await tenant.reinstate(tenant.id, TODAY);
        assert.equal(await tenant.stillCancelled(), false);
        const booking = await tenantOnPro([ARCHIVE.id]);
        await booking.book(DMS_ARCHIVE.id, TODAY);
        assert.deepEqual(await booking.booked(), [ARCHIVE.id, DMS_ARCHIVE.id].sort());
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on a plan the subscription is set to move to holds', () => {
    test('is refused where a scheduled change moves it to that plan', async () => {
        const tenant = await tenantOnPro();
        assert.deepEqual(
            await refusalOf(
                tenant.book(ARCHIVE.id, { plansAhead: [ahead('BUSINESS', ['CORE', 'ARCHIVE'])] }),
            ),
            coveredAhead('Archive', 'BUSINESS'),
        );
        assert.deepEqual(await tenant.booked(), []);
    });

    test('is refused where a retirement moves it to a replacement that holds it', async () => {
        const tenant = await tenantOnPro();
        const refusal = await refusalOf(
            tenant.book(ARCHIVE.id, {
                plansAhead: [ahead('PRO', ['CORE', 'ARCHIVE'], { by: 'retirement' })],
            }),
        );
        assert.deepEqual(refusal, coveredAhead('Archive', 'Pro'));
    });

    test('is booked where that plan holds it in part', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(DMS_ARCHIVE.id, { plansAhead: [ahead('BUSINESS', ['ARCHIVE'])] });
        assert.deepEqual(await tenant.booked(), [DMS_ARCHIVE.id]);
    });

    test('is booked where the subscription ends on the day of the move, which then never lands', async () => {
        const tenant = await tenantOnPro();
        await tenant.book(ARCHIVE.id, {
            plansAhead: [ahead('BUSINESS', ['ARCHIVE'])],
            parentEndsAt: MOVE,
        });
        assert.deepEqual(await tenant.booked(), [ARCHIVE.id]);
    });

    test('is refused for not running there first, where it can neither run there nor add anything', async () => {
        const tenant = await tenantOnPro();
        const refusal = await refusalOf(
            tenant.book(PRO_ONLY.id, {
                planFeatures: ['CORE'],
                plansAhead: [ahead('BUSINESS', ['DMS'])],
            }),
        );
        assert.equal(refusal.code, 'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN');
    });

    test('is shown in the preview with the refusal the booking gives', async () => {
        const plansAhead = [ahead('BUSINESS', ['CORE', 'ARCHIVE'])];
        const dto = await (await tenantOnPro()).preview(ARCHIVE.id, { plansAhead });
        assert.deepEqual(dto.blockers, [coveredAhead('Archive', 'BUSINESS')]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a sign-up choosing add-ons together', () => {
    /** The two halves of the same feature. */
    const LEFT = addOn('aaa-left', 'Left', ['SHARED']);
    const RIGHT = addOn('zzz-right', 'Right', ['SHARED']);
    /** Right's feature again, priced for another plan only: not sold beside Pro. */
    const ELSEWHERE = addOn('zzz-elsewhere', 'Elsewhere', ['SHARED'], {
        monthlyNet: null,
        yearlyNet: null,
        pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '4.00', yearlyNet: '40.00' }],
    });

    /** Left's one feature and one more of its own: it holds Left whole. */
    const plus = (id, fields = {}) => addOn(id, 'Left Plus', ['SHARED', 'EXTRA'], fields);

    /**
     * Pro activated with the add-ons `chosen`, in that order; what was booked
     * and what was said. `more` versions join the catalogue, the add-ons of
     * `deleted` are deleted from it, those keyed in `salesOnly` are sold
     * through a contract only, and the versions of `running` were booked
     * before the sign-up. `names` is what features go by today.
     */
    async function signUp(
        chosen,
        { more = [], deleted = [], salesOnly = [], running = [], names = NAMES_AS_WRITTEN } = {},
    ) {
        const bookings = new FakeSubscriptionBundleRepository();
        const bundles = catalogue([...ADD_ONS, LEFT, RIGHT, ELSEWHERE, ...more]);
        for (const version of deleted) {
            const bundle = await bundles.findById(version.bundleId);
            bundles.seedBundle({ ...bundle, deletedAt: '2026-04-01T00:00:00.000Z' });
        }
        for (const bundleVersionId of running) {
            await bookings.add({
                subscriptionId: SUB,
                bundleVersionId,
                startedAt: at('2026-02-01'),
                minimumTermEndsAt: null,
            });
        }
        const subscription = {
            id: SUB,
            plan: 'PRO',
            billingCycle: 'MONTHLY',
            status: 'TRIAL',
            isPilot: false,
            pilotEndsAt: null,
            trialEndsAt: null,
            startedAt: at('2026-05-01'),
            currentPeriodStart: null,
            currentPeriodEnd: null,
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            planVersion: { id: 'pv-pro-1', planId: 'PRO', version: 1, features: PRO_FEATURES },
        };
        const routes = tenantBillingRoutes({
            entitlements: {
                computeLimits: async () => ({ plan: 'PRO', quotas: {}, features: new Set() }),
                invalidateTenant() {},
            },
            planPreview: {
                preview: async () => ({
                    blockers: [],
                    target: { planVersionId: null },
                    addOnsEnding: [],
                }),
            },
            subscriptionUsage: { findForTenant: async () => subscription },
            usageSnapshot: { snapshot: async () => ({}) },
            subscriptionWrite: {
                changePlanImmediate: async (_tenantId, input) => ({
                    plan: input.planId,
                    billingCycle: input.cycle,
                    claimed: true,
                }),
            },
            tenantIdResolver: () => 't1',
            userIdResolver: () => 'u1',
            subscriptionBundles: new SubscriptionBundlesService(
                bookings,
                bundles,
                { defaultMinimumTermMonths: 0 },
                { bundleKeys: salesOnly },
                null,
                NAMING_PRO,
                names,
            ),
        });
        const result = await routes.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
            { plan: 'PRO', billingCycle: 'MONTHLY', bundleVersionIds: chosen },
        );
        const booked = (await bookings.listBySubscription(SUB))
            .map((b) => b.bundleVersionId)
            .sort();
        return { booked, result };
    }

    test('books, of two that cover each other, the one the browser charges for — in either order', async () => {
        // The browser keeps the later of the two in the order it sorts a
        // selection by; with no sort order of their own, that is the version id.
        for (const chosen of [
            [LEFT.id, RIGHT.id],
            [RIGHT.id, LEFT.id],
        ]) {
            const { booked, result } = await signUp(chosen);
            assert.deepEqual(booked, [RIGHT.id], `chosen as ${chosen}`);
            assert.equal(result.bundlesAdded, 1);
            assert.deepEqual(result.warnings, [warnedOf(LEFT, covered('Left', 'Right'))]);
        }
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('books, of two that bring one feature under two names, the one the browser charges for', async () => {
        const old = addOn('aab-old', 'By the old name', ['OLD']);
        const today = addOn('zzy-new', 'By the new name', ['NEW']);
        const more = [old, today];
        const names = namesWhere({ NEW: 'OLD' });
        // The browser reads both by today's name, as the catalogue answers them.
        const [charged] = selectChargeableBundles(
            [],
            more.map((one) => ({ bundleVersionId: one.id, features: ['NEW'] })),
        );

        for (const chosen of [
            [old.id, today.id],
            [today.id, old.id],
        ]) {
            const { booked, result } = await signUp(chosen, { more, names });
            assert.deepEqual(booked, [charged.bundleVersionId], `chosen as ${chosen}`);
            assert.deepEqual(result.warnings, [warnedOf(old, covered(old.label, today.label))]);
        }
        const apart = await signUp([old.id, today.id], { more });
        assert.deepEqual(apart.booked, [old.id, today.id]);
    });

    test('books the larger of two where one holds the other, and says why the smaller is not', async () => {
        const { booked, result } = await signUp([ARCHIVE.id, DMS_ARCHIVE.id]);
        assert.deepEqual(booked, [DMS_ARCHIVE.id]);
        assert.deepEqual(result.warnings, [warnedOf(ARCHIVE, covered('Archive', 'DMS Archive'))]);
    });

    test('books none the plan covers, and says so', async () => {
        const { booked, result } = await signUp([PREMIUM.id, ARCHIVE.id]);
        assert.deepEqual(booked, [ARCHIVE.id]);
        assert.deepEqual(result.warnings, [warnedOf(PREMIUM, covered('Premium Allround', 'Pro'))]);
    });

    test('lets one not sold beside the plan cover nothing: the one that is sold is booked', async () => {
        // The browser prices only what is sold beside the plan, so it never
        // drops Left for Elsewhere.
        const { booked, result } = await signUp([LEFT.id, ELSEWHERE.id]);
        assert.deepEqual(booked, [LEFT.id]);
        assert.equal(result.warnings.length, 1);
        assert.deepEqual(
            [result.warnings[0].code, result.warnings[0].params.bundleVersionId],
            ['BUNDLE_NOT_PRICED_FOR_THIS_PLAN', 'zzz-elsewhere'],
        );
    });

    // Each holds Left whole and is refused for a reason of its own, which the
    // catalogue can come to give after the configurator was loaded.
    const PLUS_ONCE = plus('plus-once', {
        bundleId: 'b-plus-twice',
        bundleKey: 'PLUS_TWICE',
        features: ['OTHER'],
    });
    const refusedOnItsOwn = [
        {
            name: 'not published',
            version: plus('plus-draft', { publishedAt: null }),
            code: 'BUNDLE_VERSION_NOT_PUBLISHED',
        },
        {
            name: 'not on sale yet',
            version: plus('plus-early', { validFrom: '2099-01-01T00:00:00.000Z' }),
            code: 'BUNDLE_VERSION_NOT_YET_ON_SALE',
            days: { validFrom: '2099-01-01' },
        },
        {
            name: 'no longer on sale',
            version: plus('plus-late', { validUntil: '2026-02-01T00:00:00.000Z' }),
            code: 'BUNDLE_VERSION_SUPERSEDED',
        },
        {
            name: 'deleted from the catalogue',
            version: plus('plus-deleted'),
            given: (version) => ({ deleted: [version] }),
            code: 'BUNDLE_DELETED',
        },
        {
            name: 'sold through a contract only',
            version: plus('plus-sales'),
            given: (version) => ({ salesOnly: [version.bundleKey] }),
            code: 'BUNDLE_NOT_SELF_SERVICE',
        },
        {
            name: 'not allowed beside the plan',
            version: plus('plus-business', { compatibility: { planIds: ['BUSINESS'] } }),
            code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
        },
        {
            name: 'booked already, in another version',
            version: plus('plus-twice', {
                bundleId: PLUS_ONCE.bundleId,
                bundleKey: PLUS_ONCE.bundleKey,
                version: 2,
                features: ['SHARED', 'OTHER'],
            }),
            given: () => ({ more: [PLUS_ONCE], running: [PLUS_ONCE.id] }),
            code: 'BUNDLE_ALREADY_SUBSCRIBED',
        },
    ];
    for (const { name, version, given = () => ({}), code, days = {} } of refusedOnItsOwn) {
        // @requirement SC-REG-024 — What a sign-up could not do beside the plan is said by code, and recorded
        test(`lets one the booking refuses cover nothing — ${name}: the one it holds is booked`, async () => {
            const { more = [], ...rest } = given(version);
            const options = { ...rest, more: [version, ...more] };
            const { booked, result } = await signUp([LEFT.id, version.id], options);
            const alone = await signUp([version.id], options);

            assert.deepEqual(booked, [LEFT.id, ...(options.running ?? [])].sort());
            assert.equal(result.bundlesAdded, 1);
            assert.deepEqual(
                result.warnings,
                alone.result.warnings,
                'it is refused for what it is refused for alone',
            );
            assert.equal(result.warnings.length, 1);
            const [warning] = result.warnings;
            assert.equal(warning.code, code);
            assert.deepEqual(
                [warning.params.bundleVersionId, warning.params.bundleName],
                [version.id, version.label],
            );
            const named = warning.dayParams ?? [];
            assert.deepEqual(
                Object.fromEntries(named.map((day) => [day, warning.params[day]])),
                days,
            );
            const { message, ...uncaptioned } = warning;
            for (const sentence of [
                message,
                resolveErrorMessage(uncaptioned, {}, ERROR_MESSAGES_EN),
                resolveErrorMessage(uncaptioned, {}, ERROR_MESSAGES_DE),
            ]) {
                assert.ok(!sentence.includes('{'), sentence);
                for (const id of [version.id, version.bundleId, version.bundleKey, SUB]) {
                    assert.ok(!sentence.includes(id), `names an identifier: ${sentence}`);
                }
            }
        });
    }

    // @requirement SC-REG-024 — What a sign-up could not do beside the plan is said by code, and recorded
    test('one the catalogue no longer holds is named by its version beside the sentence, not in it', async () => {
        const { booked, result } = await signUp([LEFT.id, 'bv-gone']);

        assert.deepEqual(booked, [LEFT.id]);
        const [{ message, ...uncaptioned }, ...others] = result.warnings;
        assert.deepEqual(others, []);
        assert.deepEqual(uncaptioned, {
            code: 'BUNDLE_VERSION_NOT_FOUND',
            params: { bundleVersionId: 'bv-gone', bundleName: 'bv-gone' },
        });
        assert.deepEqual(
            [
                message,
                resolveErrorMessage(uncaptioned, {}, ERROR_MESSAGES_EN),
                resolveErrorMessage(uncaptioned, {}, ERROR_MESSAGES_DE),
            ],
            [
                'This version of the add-on was not found.',
                'This version of the add-on was not found.',
                'Diese Version des Zusatzpakets wurde nicht gefunden.',
            ],
        );
    });

    test('lets one the tenant holds already cover nothing: what holds both is named, not it', async () => {
        // Left Plus is covered by Held, which runs, so it is not booked;
        // Left is then covered by what runs, not by an add-on that never ran.
        const HELD = addOn('held', 'Held', ['SHARED', 'EXTRA']);
        const PLUS = plus('plus-held');
        const { booked, result } = await signUp([LEFT.id, PLUS.id], {
            more: [HELD, PLUS],
            running: [HELD.id],
        });

        assert.deepEqual(booked, [HELD.id]);
        assert.deepEqual(result.warnings, [
            warnedOf(LEFT, covered('Left', 'Held')),
            warnedOf(PLUS, covered('Left Plus', 'Held')),
        ]);
    });

    test('books every one where none covers another', async () => {
        const { booked, result } = await signUp([MOSTLY.id, ARCHIVE.id]);
        assert.deepEqual(booked, [ARCHIVE.id, MOSTLY.id]);
        assert.deepEqual(result.warnings, []);
    });
});
