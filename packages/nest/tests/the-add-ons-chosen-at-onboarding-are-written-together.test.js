// The add-ons a tenant chooses at onboarding are booked as one selection under
// the lock on its subscription, each written with the ends of the add-ons it
// holds whole on the lock's transaction. Where one of them cannot be written —
// an add-on it ends moved meanwhile — that one is left out and the others are
// booked; where the store fails, none is; where the subscription is no longer
// the one the activation wrote, none is. The plan stands in every case: the
// activation has written it before.
//
// Every case runs on a monthly STANDARD, activated for November 2026 and
// booked into on 16 November. The service, the lock, the booking service and
// the end of a booking are the platform's own; the stores are kept in memory,
// on a transaction that takes back what it wrote where it throws
// (`transactionsOver`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled } from '@saasicat/core';
import {
    AddOnsBesideAChangeService,
    BookingLock,
    CoveredAddOnEndService,
    OnboardingAddOnsService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { anAccount, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    addOn,
    bookingStore,
    cancellationOf,
    ends,
    transactionsOver,
} from './helpers/covered-add-ons.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const BOOKED_AT = utc('2026-11-16');

const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [
        {
            id: 'STANDARD',
            name: 'Standard',
            tagline: '',
            marketed: true,
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: {},
            features: [],
        },
    ],
};

/**
 * Running before onboarding: DMS and the export, which no chosen add-on holds
 * alone. Dearer than either chosen, so it is weighed first, as the dearer is.
 */
const DMS_AND_EXPORT = addOn('bv-dms-export', 'DMS Export', ['DMS', 'EXPORT'], 13);
/** Chosen first: DMS and signing. */
const DMS_AND_SIGN = addOn('bv-dms-sign', 'DMS Sign', ['DMS', 'SIGN'], 11);
/**
 * Chosen second: signing, the export and the audit — with the first, it holds
 * DMS Export whole, and the audit is its own, so the two running beside it do
 * not hold it.
 */
const SIGN_AND_EXPORT = addOn('bv-sign-export', 'Sign Export', ['SIGN', 'EXPORT', 'AUDIT'], 8);
/** Running before onboarding: DMS and the archive. */
const DMS_AND_ARCHIVE = addOn('bv-dms-archive', 'DMS Archive', ['DMS', 'ARCHIVE'], 9);
/** Chosen first: DMS and the calendar — with the archive running, the second holds it whole. */
const DMS_AND_CALENDAR = addOn('bv-dms-calendar', 'DMS Calendar', ['DMS', 'CALENDAR'], 10);
/** Chosen second: the calendar and signing. */
const CALENDAR_AND_SIGN = addOn('bv-calendar-sign', 'Calendar Sign', ['CALENDAR', 'SIGN'], 10);

/** Not published: its booking refuses it for that, whatever else is chosen. */
const UNPUBLISHED = addOn('bv-unpublished', 'Unpublished', ['DRAFT'], 5, { publishedAt: null });

const VERSIONS = [
    UNPUBLISHED,
    ...Object.values(ADD_ONS),
    DMS_AND_EXPORT,
    DMS_AND_SIGN,
    SIGN_AND_EXPORT,
    DMS_AND_ARCHIVE,
    DMS_AND_CALENDAR,
    CALENDAR_AND_SIGN,
];

/**
 * A tenant whose activation wrote STANDARD for November, with `running`
 * booked from the 1st, and the service that books the add-ons it chose.
 * `store` is what the booking store does (`bookingStore`); `afterActivation`
 * changes the subscription as another tab would before the add-ons are
 * decided; `trial` keeps it in its trial, which opens no window. `needs` names
 * the features each feature needs, as the catalogue says it.
 */
function aSignUp(
    t,
    {
        running = [],
        store: storeOptions = {},
        afterActivation,
        trial = false,
        needs = {},
        replacedBy = {},
        agreed = [],
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: BOOKED_AT.getTime() });
    const account = anAccount({
        subscription: {
            plan: 'STANDARD',
            planVersion: { id: 'pv-standard', planId: 'STANDARD', features: [] },
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            status: trial ? 'TRIAL' : 'ACTIVE',
            trialEndsAt: trial ? DECEMBER : null,
        },
    });
    for (const version of running) {
        account.book({
            bundleVersionId: version.id,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            createdAt: NOVEMBER,
        });
    }
    const store = bookingStore(account, storeOptions);
    const transactions = transactionsOver(account);
    const catalogue = {
        findVersionById: async (id) => VERSIONS.find((version) => version.id === id) ?? null,
        findById: async () => ({ deletedAt: null }),
    };
    const invalidated = [];
    const entitlements = {
        ...NAMES_AS_WRITTEN,
        invalidateTenant: (tenantId) => invalidated.push(tenantId),
        grantsBesideThePlanOf: async (tenantId) => ({
            agreed: tenantId === 't1' ? agreed : [],
            asGranted: (features) =>
                new Set([...features].flatMap((key) => [key, ...(replacedBy[key] ?? [])])),
            namesOfToday: (key) => replacedBy[key] ?? [key],
        }),
    };
    const before = structuredClone(account.subscription);
    let decided = false;
    const read = async () => {
        if (!decided && afterActivation) afterActivation(account.subscription);
        decided = true;
        return structuredClone(account.subscription);
    };
    const lock = new BookingLock(
        transactions,
        { findByTenantId: read, findByTenantIdLocked: read },
        store,
        entitlements,
    );
    const service = new OnboardingAddOnsService(
        lock,
        { findForTenant: read },
        new AddOnsBesideAChangeService(
            store,
            catalogue,
            null,
            givenPlanCatalogSource(CATALOG),
            new CoveredAddOnEndService(transactions, store, account.notices),
            entitlements,
        ),
        new SubscriptionBundlesService(store, catalogue, {}, null, null, null, entitlements, {
            listFeatures: async () =>
                Object.entries(needs).map(([featureKey, requires]) => ({ featureKey, requires })),
        }),
    );
    const activation = {
        tenantId: 't1',
        before,
        plan: 'STANDARD',
        billingCycle: 'MONTHLY',
        period: trial ? null : { start: NOVEMBER, end: DECEMBER },
        at: BOOKED_AT,
        zone: 'UTC',
    };
    return {
        account,
        transactions,
        invalidated,
        choose: (versions) =>
            service.book(
                activation,
                versions.map((version) => version.id),
            ),
        /** The versions booked from the onboarding on, in order. */
        bookedNow: () =>
            account.bookings
                .filter((one) => one.startedAt.getTime() === BOOKED_AT.getTime())
                .map((one) => one.bundleVersionId),
    };
}

/** The warning that says `code` of `version`, by its code and values. */
const notBooked = (version, code, params = {}) => ({
    code,
    params: { ...params, bundleVersionId: version.id, bundleName: version.label },
});
const MOVED = 'ONBOARDING_ADD_ON_MOVED_MEANWHILE';
const STORE_FAILED = 'ONBOARDING_ADD_ON_NOT_WRITTEN';

/** `warnings` without the English sentences, which the catalogue has. */
const said = (warnings) => warnings.map(({ message: _message, ...rest }) => rest);

describe('the add-ons chosen at onboarding', () => {
    test('none chosen: nothing is booked, and no transaction is opened', async (t) => {
        const { choose, transactions } = aSignUp(t);

        assert.deepEqual(await choose([]), { bundlesAdded: 0, warnings: [] });
        assert.equal(transactions.runs, 0);
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('one that holds a running add-on whole is booked, and that one ends with it, recorded', async (t) => {
        const { choose, account, bookedNow, invalidated } = aSignUp(t, {
            running: [ADD_ONS.dms],
        });

        const done = await choose([ADD_ONS.premium]);

        assert.deepEqual(done, { bundlesAdded: 1, warnings: [] });
        assert.deepEqual(bookedNow(), [ADD_ONS.premium.id]);
        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKED_AT, BOOKED_AT]);
        assert.deepEqual(ends(account), [[account.bookings[0].id, BOOKED_AT.toISOString()]]);
        assert.deepEqual(invalidated, ['t1'], 'what it is entitled to is read again at once');
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('in a trial, the add-on it holds ends with nothing recorded', async (t) => {
        const { choose, account } = aSignUp(t, { running: [ADD_ONS.dms], trial: true });

        await choose([ADD_ONS.premium]);

        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKED_AT, BOOKED_AT]);
        assert.deepEqual(ends(account), []);
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('several that hold nothing of each other are all booked, in one transaction', async (t) => {
        const { choose, bookedNow, transactions } = aSignUp(t);

        const done = await choose([ADD_ONS.calendar, ADD_ONS.archive]);

        assert.deepEqual(done, { bundlesAdded: 2, warnings: [] });
        assert.deepEqual(bookedNow(), [ADD_ONS.calendar.id, ADD_ONS.archive.id]);
        assert.equal(transactions.runs, 1);
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('a running add-on two of them hold whole only together ends with the second', async (t) => {
        const { choose, account, bookedNow } = aSignUp(t, { running: [DMS_AND_EXPORT] });

        const done = await choose([DMS_AND_SIGN, SIGN_AND_EXPORT]);

        assert.deepEqual(done, { bundlesAdded: 2, warnings: [] });
        assert.deepEqual(bookedNow(), [DMS_AND_SIGN.id, SIGN_AND_EXPORT.id]);
        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKED_AT, BOOKED_AT]);
        assert.equal(account.told.at(-1).content.by.bundleKey, 'SIGN_EXPORT');
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('one chosen before another that, beside what runs, holds it whole ends as that one starts', async (t) => {
        const { choose, account } = aSignUp(t, { running: [DMS_AND_ARCHIVE] });

        const done = await choose([DMS_AND_CALENDAR, CALENDAR_AND_SIGN]);

        assert.deepEqual(done, { bundlesAdded: 2, warnings: [] });
        const first = account.bookings.find((one) => one.bundleVersionId === DMS_AND_CALENDAR.id);
        assert.deepEqual(cancellationOf(first), [BOOKED_AT, BOOKED_AT]);
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'the archive ended');
        assert.deepEqual(ends(account), [[first.id, BOOKED_AT.toISOString()]]);
    });

    test('one refused for its own reason is left out before the lock: the others are written in one go', async (t) => {
        const { choose, bookedNow, transactions } = aSignUp(t);

        const done = await choose([ADD_ONS.calendar, UNPUBLISHED]);

        assert.equal(done.bundlesAdded, 1);
        assert.deepEqual(said(done.warnings), [
            notBooked(UNPUBLISHED, 'BUNDLE_VERSION_NOT_PUBLISHED'),
        ]);
        assert.deepEqual(bookedNow(), [ADD_ONS.calendar.id]);
        assert.deepEqual([transactions.runs, transactions.rolledBack], [1, 0]);
    });

    // The calendar add-on needs DMS, which another of those chosen may bring.
    const CALENDAR_NEEDS_DMS = { CALENDAR: ['DMS'] };
    const lacking = (version, features) =>
        notBooked(version, 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED', { features });

    for (const chosen of [
        [ADD_ONS.dms, ADD_ONS.calendar],
        [ADD_ONS.calendar, ADD_ONS.dms],
    ]) {
        const [first, second] = chosen.map(({ label }) => label);
        // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
        test(`one that needs what another of them brings is booked with it: ${first}, then ${second}`, async (t) => {
            const { choose, bookedNow, transactions } = aSignUp(t, { needs: CALENDAR_NEEDS_DMS });

            const done = await choose(chosen);

            assert.deepEqual(done, { bundlesAdded: 2, warnings: [] });
            assert.deepEqual(
                bookedNow(),
                chosen.map(({ id }) => id),
            );
            assert.deepEqual([transactions.runs, transactions.rolledBack], [1, 0]);
        });
    }

    // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
    test('two that need each other are booked together', async (t) => {
        const { choose, bookedNow } = aSignUp(t, {
            needs: { ...CALENDAR_NEEDS_DMS, DMS: ['CALENDAR'] },
        });

        const done = await choose([ADD_ONS.calendar, ADD_ONS.dms]);

        assert.deepEqual(done, { bundlesAdded: 2, warnings: [] });
        assert.deepEqual(bookedNow(), [ADD_ONS.calendar.id, ADD_ONS.dms.id]);
    });

    // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
    test('one that needs what an add-on running brings is booked', async (t) => {
        const { choose, bookedNow } = aSignUp(t, {
            running: [ADD_ONS.dms],
            needs: CALENDAR_NEEDS_DMS,
        });

        const done = await choose([ADD_ONS.calendar]);

        assert.deepEqual(done, { bundlesAdded: 1, warnings: [] });
        assert.deepEqual(bookedNow(), [ADD_ONS.calendar.id]);
    });

    for (const [when, chosen, of] of [
        [
            'one chosen before it brings the feature it replaced',
            [ADD_ONS.dms, ADD_ONS.calendar],
            { needs: { CALENDAR: ['SCAN'] }, replacedBy: { DMS: ['SCAN'] } },
        ],
        [
            'one chosen after it brings the feature it replaced',
            [ADD_ONS.calendar, ADD_ONS.dms],
            { needs: { CALENDAR: ['SCAN'] }, replacedBy: { DMS: ['SCAN'] } },
        ],
        [
            'it was agreed for the tenant alone',
            [ADD_ONS.calendar],
            { needs: CALENDAR_NEEDS_DMS, agreed: ['DMS'] },
        ],
    ]) {
        // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
        test(`one is booked where what it needs is there under another name or by agreement: ${when}`, async (t) => {
            const { choose, bookedNow } = aSignUp(t, of);

            const done = await choose(chosen);

            assert.deepEqual(done, { bundlesAdded: chosen.length, warnings: [] });
            assert.deepEqual(
                bookedNow(),
                chosen.map(({ id }) => id),
            );
        });
    }

    for (const [when, chosen, booked, needs, warnings] of [
        [
            'chosen alone',
            [ADD_ONS.calendar],
            [],
            CALENDAR_NEEDS_DMS,
            [lacking(ADD_ONS.calendar, 'DMS')],
        ],
        [
            'beside one that brings something else, which is booked',
            [ADD_ONS.calendar, ADD_ONS.storage],
            [ADD_ONS.storage],
            CALENDAR_NEEDS_DMS,
            [lacking(ADD_ONS.calendar, 'DMS')],
        ],
        [
            'where the one that brings it lacks something itself, both fall',
            [ADD_ONS.calendar, ADD_ONS.dms],
            [],
            { ...CALENDAR_NEEDS_DMS, DMS: ['SCAN'] },
            [lacking(ADD_ONS.calendar, 'DMS'), lacking(ADD_ONS.dms, 'SCAN')],
        ],
        [
            // Premium holds DMS whole, and lacks what its audit needs: left
            // out, it does not keep DMS from being booked.
            'one that would have held another whole keeps nothing from it',
            [ADD_ONS.premium, ADD_ONS.dms],
            [ADD_ONS.dms],
            { AUDIT: ['SCAN'] },
            [lacking(ADD_ONS.premium, 'SCAN')],
        ],
    ]) {
        // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
        test(`one that needs what nothing brings is left out before the lock and named: ${when}`, async (t) => {
            const { choose, bookedNow, transactions } = aSignUp(t, { needs });

            const done = await choose(chosen);

            assert.equal(done.bundlesAdded, booked.length);
            assert.deepEqual(said(done.warnings), warnings);
            assert.deepEqual(
                bookedNow(),
                booked.map(({ id }) => id),
            );
            assert.equal(transactions.rolledBack, 0);
        });
    }

    // @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
    test('where the one that brings it cannot be written, neither is booked, and each says why', async (t) => {
        // Premium brings the audit; the end of the calendar, which it holds whole, is refused.
        const { choose, account, bookedNow } = aSignUp(t, {
            running: [ADD_ONS.calendar],
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
            needs: { SIGN: ['AUDIT'] },
        });

        const done = await choose([ADD_ONS.premium, DMS_AND_SIGN]);

        assert.equal(done.bundlesAdded, 0);
        assert.deepEqual(said(done.warnings), [
            notBooked(ADD_ONS.premium, MOVED),
            lacking(DMS_AND_SIGN, 'AUDIT'),
        ]);
        assert.deepEqual(bookedNow(), []);
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
    });

    // Decision a1: one whose end cannot be written is not booked; the others are.
    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('one whose running add-on moved meanwhile is not booked, ends nothing, and is named; the others are booked', async (t) => {
        const { choose, account, bookedNow, transactions } = aSignUp(t, {
            running: [ADD_ONS.dms],
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        const done = await choose([ADD_ONS.premium, ADD_ONS.b]);

        assert.equal(done.bundlesAdded, 1);
        assert.deepEqual(said(done.warnings), [notBooked(ADD_ONS.premium, MOVED)]);
        assert.deepEqual(bookedNow(), [ADD_ONS.b.id]);
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(ends(account), []);
        assert.equal(transactions.rolledBack, 1, 'the selection was not written again without it');
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('where the store fails in the middle of the selection, none of it is written', async (t) => {
        const down = new Error('the booking store is down');
        const { choose, account, bookedNow } = aSignUp(t, {
            running: [ADD_ONS.dms],
            store: { fails: { 'booking-1': down } },
        });

        const done = await choose([ADD_ONS.b, ADD_ONS.premium]);

        assert.equal(done.bundlesAdded, 0);
        assert.deepEqual(said(done.warnings), [
            notBooked(ADD_ONS.b, STORE_FAILED),
            notBooked(ADD_ONS.premium, STORE_FAILED),
        ]);
        assert.deepEqual(bookedNow(), [], 'the first was booked without the second');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(ends(account), []);
    });

    // What the activation wrote, field by field: each moved by another tab
    // means the choice was priced against a subscription that is gone.
    const movedOn = [
        ['another row', (sub) => (sub.id = 'sub-2')],
        ['another plan', (sub) => (sub.plan = 'BUSINESS')],
        ['another rhythm', (sub) => (sub.billingCycle = 'YEARLY')],
        ['a change scheduled', (sub) => (sub.pendingPlan = 'BUSINESS')],
        ['cancelled', (sub) => (sub.canceledAt = BOOKED_AT)],
        ['a cancellation dated', (sub) => (sub.canceledEffectiveAt = DECEMBER)],
        ['no longer active', (sub) => (sub.status = 'PAST_DUE')],
        ['another window start', (sub) => (sub.currentPeriodStart = BOOKED_AT)],
        ['another window end', (sub) => (sub.currentPeriodEnd = BOOKED_AT)],
    ];
    for (const [what, move] of movedOn) {
        // @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
        test(`where the subscription is no longer as activated — ${what} — none is booked`, async (t) => {
            const { choose, bookedNow } = aSignUp(t, { afterActivation: move });

            const done = await choose([ADD_ONS.calendar, ADD_ONS.archive]);

            assert.equal(done.bundlesAdded, 0);
            assert.deepEqual(bookedNow(), []);
            assert.deepEqual(said(done.warnings), [
                notBooked(ADD_ONS.calendar, 'SUBSCRIPTION_CHANGED'),
                notBooked(ADD_ONS.archive, 'SUBSCRIPTION_CHANGED'),
            ]);
        });
    }

    // @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
    test('in a trial, the state and the window it kept are what it wrote', async (t) => {
        const { choose, bookedNow } = aSignUp(t, { trial: true });

        assert.deepEqual(await choose([ADD_ONS.calendar]), { bundlesAdded: 1, warnings: [] });
        assert.deepEqual(bookedNow(), [ADD_ONS.calendar.id]);
    });

    // @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
    test('bound to another version of the plan meanwhile, they are judged beside that one', async (t) => {
        const { choose, bookedNow } = aSignUp(t, {
            afterActivation: (sub) =>
                (sub.planVersion = {
                    id: 'pv-standard-2',
                    planId: 'STANDARD',
                    features: ['CALENDAR'],
                }),
        });

        const done = await choose([ADD_ONS.calendar, ADD_ONS.archive]);

        assert.deepEqual(bookedNow(), [ADD_ONS.archive.id]);
        // A plan version the store reads without a name is named by its key.
        assert.deepEqual(said(done.warnings), [
            notBooked(ADD_ONS.calendar, 'BUNDLE_ALREADY_COVERED', { coveredBy: 'STANDARD' }),
        ]);
    });
});
