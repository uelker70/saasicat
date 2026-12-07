// A plan change made now ends the add-ons running beside it that the plan it
// binds includes whole, and credits what is left of the period charged for
// them on the invoice of the change: the preview names each with its credit
// and what is left to pay, the route ends them at the moment it changes the
// plan, the contract it writes names each end, and the journal sets the
// credit against the charge.
//
// Every case runs on a monthly STANDARD at 49 from 1 November 2026 (thirty
// days), with its add-ons booked and charged from that day; a change on
// 16 November leaves 15 of the 30 days. The route, the preview, the contract
// freeze, the account and the end of a booking are the platform's own; the
// stores are kept in memory (`helpers/charge-journal.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled, subscriptionBundleGone } from '@saasicat/core';
import {
    CoveredAddOnEndService,
    PlanChangePreviewService,
    SubscriptionBundlePreviewService,
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { PARTIES, anAccount, invoiceAt, line, utc } from './helpers/charge-journal.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const CHANGE = utc('2026-11-16');

const plan = (id, name, monthlyNet, yearlyNet, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet,
    quotas: {},
    features,
});
// In catalogue order, which ranks them: STANDARD, then STANDARD PLUS, then BUSINESS.
const PLANS = {
    STANDARD: plan('STANDARD', 'Standard', 49, 490, []),
    STANDARD_PLUS: plan('STANDARD_PLUS', 'Standard Plus', 50, 500, ['DMS']),
    BUSINESS: plan('BUSINESS', 'Business', 99, 990, ['DMS', 'CALENDAR', 'AUDIT']),
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: Object.values(PLANS),
};

const addOn = (id, label, features, monthlyNet, extra = {}) => ({
    id,
    bundleId: `b-${id}`,
    bundleKey: label.toUpperCase().replace(/ /g, '_'),
    label,
    version: 1,
    features,
    quotas: {},
    compatibility: { planIds: [] },
    pricingOverrides: [],
    monthlyNet: monthlyNet.toFixed(2),
    yearlyNet: null,
    marketed: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    supersededAt: null,
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    ...extra,
});
const ADD_ONS = {
    dms: addOn('bv-dms', 'DMS', ['DMS'], 15),
    calendar: addOn('bv-calendar', 'Calendar', ['CALENDAR'], 10),
    premium: addOn('bv-premium', 'Premium Allround', ['DMS', 'CALENDAR', 'AUDIT'], 25),
    archive: addOn('bv-archive-1', 'Archive', ['DMS', 'ARCHIVE_EXPORT'], 12),
    storage: addOn('bv-storage', 'Storage', [], 5, { quotas: { storageGb: 50 } }),
    dmsPlus: addOn('bv-dms-plus', 'DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } }),
    // Example N: A {DMS, ONLINE} and B {ONLINE, CALENDAR} hold each other's ONLINE.
    a: addOn('bv-a', 'A', ['DMS', 'ONLINE'], 20),
    b: addOn('bv-b', 'B', ['ONLINE', 'CALENDAR'], 10),
    // Sold beside STANDARD only: it cannot run on BUSINESS.
    dmsStandardOnly: addOn('bv-dms-standard', 'DMS', ['DMS'], 15, {
        compatibility: { planIds: ['STANDARD'] },
    }),
};
const versionOf = (id) => Object.values(ADD_ONS).find((version) => version.id === id) ?? null;

/** The add-on line a contract carries for a booking of `version`. */
const addOnLine = (version) =>
    line('bundle', version.bundleKey, Number(version.monthlyNet), {
        sourceVersionId: version.id,
        titleSnapshot: version.label,
        featuresSnapshot: version.features,
    });

/** The add-on line a source hands the freeze for a booking of `version`, before its money is recorded. */
const pricedLine = (version) => ({
    kind: 'bundle',
    sourceKey: version.bundleKey,
    sourceVersionId: version.id,
    titleSnapshot: version.label,
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet: Number(version.monthlyNet),
    billingCycle: 'monthly',
    minimumTermUntil: null,
    featuresSnapshot: version.features,
    quotaEffectsSnapshot: {},
    metadata: null,
});

/**
 * The bookings of the account, as a booking store keeps them. Without
 * `endNow`, a booking cancelled for later cannot be ended sooner; without
 * `restoreCancellation`, one ended cannot be put back. `moved` names bookings
 * whose cancellation moved meanwhile, which `endNow` then does not bring
 * forward. `refused` maps a booking to the refusal its `cancel` throws, as an
 * adapter's does where another request cancelled or removed it first; `fails`
 * maps one to the error its `cancel` throws, as a store that is down does.
 */
function bookingStore(
    account,
    { endNow = true, restore = true, moved = [], refused = {}, fails = {} } = {},
) {
    const find = (id) => account.bookings.find((one) => one.id === id) ?? null;
    const same = (a, b) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
    const store = {
        listBySubscription: async () => account.bookings,
        listActiveBySubscription: async (_id, asOf = new Date()) =>
            account.bookings.filter(
                (one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > asOf,
            ),
        findById: async (id) => find(id),
        async cancel(id, { canceledAt, canceledEffectiveAt }) {
            if (refused[id]) throw refused[id](id);
            if (fails[id]) throw fails[id];
            Object.assign(find(id), { canceledAt, canceledEffectiveAt });
            return find(id);
        },
    };
    if (endNow) {
        store.endNow = async (id, { at, expectedCanceledEffectiveAt }) => {
            const booking = find(id);
            if (
                moved.includes(id) ||
                !same(booking.canceledEffectiveAt, expectedCanceledEffectiveAt)
            ) {
                return null;
            }
            Object.assign(booking, { canceledAt: at, canceledEffectiveAt: at });
            return booking;
        };
    }
    if (restore) {
        store.restoreCancellation = async (id, { endedAt, canceledAt, canceledEffectiveAt }) => {
            const booking = find(id);
            if (!same(booking.canceledAt, endedAt) || !same(booking.canceledEffectiveAt, endedAt)) {
                return null;
            }
            Object.assign(booking, { canceledAt, canceledEffectiveAt });
            return booking;
        };
    }
    return store;
}

/** What the tenant holds today: its plan's features and those of the add-ons running. */
function entitlementsOf(account) {
    return {
        async computeLimits() {
            const running = account.bookings.filter(
                (one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > new Date(),
            );
            return {
                plan: account.subscription.plan,
                quotas: {},
                features: new Set([
                    ...PLANS[account.subscription.plan].features,
                    ...running.flatMap((one) => versionOf(one.bundleVersionId)?.features ?? []),
                ]),
            };
        },
        async computeContractLimits() {
            return {
                limits: { plan: account.subscription.plan, quotas: {}, features: new Set() },
                leftOutBundleVersionIds: [],
            };
        },
        invalidateTenant() {},
    };
}

/**
 * The platform's contract freeze over the account's contracts and bookings.
 * The first `fails` contract writes fail, as a store that is down does.
 */
function contractFreezeOver(account, store, entitlements, { fails = 0 } = {}) {
    let failing = fails;
    const contracts = {
        taxAdapterDecides: false,
        installationZone: 'UTC',
        assertPartyFor: async () => {},
        findActiveByTenantId: (tenantId, at) =>
            account.contracts.findActiveByTenantId(tenantId, at),
        list: (filter) => account.contracts.list(filter),
        terminate: (id, data) => account.contracts.terminate(id, data),
        async writeSuccessor(previous, data, at) {
            if (failing > 0) {
                failing -= 1;
                throw new Error('connection reset');
            }
            if (previous) {
                await account.contracts.terminate(previous.id, {
                    tenantId: previous.tenantId,
                    effectiveUntil: at,
                    status: 'superseded',
                });
            }
            return account.contracts.create({ ...data, parties: PARTIES });
        },
    };
    const source = {
        findBoundPlanVersion: async () =>
            boundPlanVersion(
                PLANS[account.subscription.plan],
                account.subscription.planVersion?.id,
            ),
        async loadBookedBundles() {
            const running = account.bookings.filter(
                (one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > new Date(),
            );
            return {
                // Priced as a source hands them over; the freeze records the money.
                lineItems: running.map((one) => pricedLine(versionOf(one.bundleVersionId))),
                bundleVersionIds: running.map((one) => one.bundleVersionId),
            };
        },
    };
    return new SubscriptionContractFreezeService(
        givenPlanCatalogSource(CATALOG),
        entitlements,
        contracts,
        source,
        undefined,
        { findForTenant: async () => account.subscription },
        null,
        null,
        null,
        account.notices,
        store,
    );
}

/**
 * What the subscription store writes: the plan, its version and, where the
 * change opens one, its window. The clock moves on by a millisecond with every
 * write, as it does between two statements, so a second reading of it is a
 * different moment. `takeBackFails` fails the write that puts a change back.
 */
function subscriptionStore(account, t, { takeBackFails = false } = {}) {
    const calls = { changes: [], takenBack: [] };
    return {
        calls,
        async changePlanImmediate(_tenantId, input) {
            const putsBack = input.putsBack ?? null;
            if (putsBack && takeBackFails) throw new Error('connection reset');
            (putsBack ? calls.takenBack : calls.changes).push(input);
            Object.assign(account.subscription, {
                plan: input.planId,
                billingCycle: input.cycle,
                planVersion: {
                    id: `pv-${input.planId.toLowerCase()}`,
                    planId: input.planId,
                },
            });
            if (input.periodStart) {
                account.subscription.currentPeriodStart = input.periodStart;
                account.subscription.currentPeriodEnd = input.periodEnd;
            }
            if (putsBack) {
                account.subscription.status = putsBack.status;
                account.subscription.currentPeriodStart = putsBack.currentPeriodStart;
                account.subscription.currentPeriodEnd = putsBack.currentPeriodEnd;
            }
            t.mock.timers.tick(1);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
    };
}

/**
 * A tenant on STANDARD in November with `addOns` booked and charged from the
 * 1st, and the platform around it at `now`. `journal: false` keeps no account;
 * `bookings: false` installs no booking module. `ends.readFails` and
 * `ends.recordFails` are the errors the bookings read and the record of the
 * ends throw where the add-ons are ended, as a store that is down does; the
 * preview still reads them.
 */
async function aTenant(
    t,
    {
        addOns = [ADD_ONS.dms],
        subscription = {},
        now = CHANGE,
        store: storeOptions = {},
        freeze: freezeOptions = {},
        writes: writeOptions = {},
        ends = {},
        journal = true,
        bookings = true,
        charged = true,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    // The journal writes a contract a change left standing without one, through
    // the same freeze the route writes with.
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            ...subscription,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
    });
    if (charged) {
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                ...addOns.map(addOnLine),
            ],
        });
    }
    for (const version of addOns) {
        account.book({
            bundleVersionId: version.id,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            createdAt: NOVEMBER,
        });
    }
    if (charged) await account.charge(NOVEMBER);

    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account);
    const freeze = contractFreezeOver(account, store, entitlements, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const checked = [];
    const contractFreeze = {
        assertPartyFor: (...args) => freeze.assertPartyFor(...args),
        assertContractFor: (...args) => {
            checked.push(args);
            return freeze.assertContractFor(...args);
        },
        freezeOnPlanChange: (...args) => freeze.freezeOnPlanChange(...args),
    };
    const charges = journal ? account.service : null;
    // A reading, as a store hands one out: the route keeps what it read.
    const usage = { findForTenant: async () => ({ ...account.subscription }) };
    // Reading usage takes a millisecond too, so a moment read after the
    // route's own is a different one, as it is between two statements.
    const usageSnapshot = {
        async snapshot() {
            t.mock.timers.tick(1);
            return {};
        },
    };
    const planPreview = new PlanChangePreviewService(
        givenPlanCatalogSource(CATALOG),
        entitlements,
        usage,
        usageSnapshot,
        null,
        null,
        bookings ? store : null,
        account.contracts,
        null,
        { findVersionById: async (id) => versionOf(id) },
        null,
        null,
        charges,
    );
    const writes = subscriptionStore(account, t, writeOptions);
    const routes = tenantBillingRoutes({
        entitlements,
        planPreview,
        subscriptionUsage: usage,
        usageSnapshot,
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze,
        charges,
        coveredAddOnEnds: new CoveredAddOnEndService(
            bookings ? endingStoreOver(store, ends) : null,
            ends.recordFails ? { record: () => Promise.reject(ends.recordFails) } : account.notices,
        ),
    });
    t.mock.timers.setTime(now.getTime());
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        account,
        store,
        writes,
        checked,
        preview: (planKey, cycle = 'MONTHLY') =>
            planPreview.preview('t1', planKey, cycle, new Date()),
        change: (planKey, billingCycle = 'MONTHLY') =>
            routes.changePlan(request, { plan: planKey, billingCycle }),
        onboard: (planKey, billingCycle = 'MONTHLY') =>
            routes.completeOnboardingSubscription(request, { plan: planKey, billingCycle }),
    };
}

/** The booking store the add-ons are ended through: `store`, whose read fails with `readFails`. */
const endingStoreOver = (store, { readFails }) =>
    readFails ? { ...store, listBySubscription: () => Promise.reject(readFails) } : store;

/** The add-ons a preview ends, as `[name, what includes it, credit]`. */
const endingIn = (preview) =>
    preview.addOnsEnding.map((ending) => [ending.bundleName, ending.coveredBy, ending.creditNet]);

/** The hints a preview gives of the add-ons, as `[code, params]`. */
const addOnHints = (preview) =>
    preview.warnings
        .filter((warning) => warning.code.startsWith('ADD_ON_'))
        .map((warning) => [warning.code, warning.params]);

const credits = (account) =>
    account.ledger.rows
        .filter((row) => row.origin === 'credit')
        .map((row) => [row.sourceRef, row.amountNet]);

const ends = (account) =>
    account.told
        .filter((record) => record.kind === 'add-on-ended-by-change')
        .map((record) => [record.content.subscriptionBundleId, record.content.endedAt]);

const refusedWith = (code) => (error) => error.response?.code === code;

/** The cancellation a booking holds, as `[declared, effective]`. */
const cancellationOf = (booking) => [booking.canceledAt, booking.canceledEffectiveAt];

/**
 * That the plan change was taken back whole: the subscription is on STANDARD
 * again, under the contract it had, and nothing is credited.
 */
async function assertTakenBack(account, writes) {
    assert.equal(writes.calls.takenBack.length, 1, 'the change was not taken back');
    assert.equal(account.subscription.plan, 'STANDARD');
    const contract = await account.contracts.findActiveByTenantId('t1', new Date());
    assert.equal(contract.lineItems[0].sourceKey, 'STANDARD', 'a contract was written');
    await account.charge(CHANGE);
    assert.deepEqual(credits(account), []);
}

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('the preview of a plan change made now names the add-ons it ends, and what each credits', () => {
    test('day 15 of 30: DMS ends with 7.50 credited, and 17.50 of the 25.00 is left to pay (Example A)', async (t) => {
        const { preview, account } = await aTenant(t);

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 7.5]]);
        assert.equal(quoted.addOnsEnding[0].subscriptionBundleId, account.bookings[0].id);
        assert.equal(quoted.addOnsEnding[0].endsAt.getTime(), CHANGE.getTime());
        assert.equal(quoted.proration.prorataDeltaNet, 25);
        assert.equal(quoted.dueNet, 17.5);
        assert.equal(quoted.creditToAccountNet, 0);
        assert.equal(quoted.creditCurrency, 'EUR');
        assert.deepEqual(quoted.addOnsOverlapping, []);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_WITH_CHANGE',
                { bundleName: 'DMS', coveredBy: 'Business', creditNet: '7.50', currency: 'EUR' },
            ],
        ]);
    });

    test('two add-ons end, each with its own credit, and the rest is set off once (Example B)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dms, ADD_ONS.calendar] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [
            ['DMS', 'Business', 7.5],
            ['Calendar', 'Business', 5],
        ]);
        assert.equal(quoted.dueNet, 12.5);
    });

    test('a credit above what the change costs leaves nothing to pay, and the rest is credited (Example C)', async (t) => {
        const { preview } = await aTenant(t);

        const quoted = await preview('STANDARD_PLUS');

        assert.equal(quoted.proration.prorataDeltaNet, 0.5);
        assert.deepEqual(endingIn(quoted), [['DMS', 'Standard Plus', 7.5]]);
        assert.equal(quoted.dueNet, 0);
        assert.equal(quoted.creditToAccountNet, 7);
    });

    test('an add-on held twice before the change ends with it too (Example M)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.premium, ADD_ONS.dms] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [
            ['Premium Allround', 'Business', 12.5],
            ['DMS', 'Business', 7.5],
        ]);
        assert.equal(quoted.dueNet, 5);
    });

    test('of two that hold each other with the plan, the dearer ends and the other stays (Example N)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.a, ADD_ONS.b] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['A', 'Business, B', 10]]);
        assert.equal(quoted.dueNet, 15);
    });

    test('where the other of the two is cancelled for later, it holds nothing: the dearer stays, and the cancelled one ends', async (t) => {
        // B is gone on 1 December. A, ended because B held its ONLINE, would
        // leave the tenant without ONLINE from then on.
        const tenant = await aTenant(t, { addOns: [ADD_ONS.a, ADD_ONS.b] });
        const b = tenant.account.bookings.find((one) => one.bundleVersionId === ADD_ONS.b.id);
        Object.assign(b, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });

        const quoted = await tenant.preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['B', 'Business, A', 5]]);
        assert.equal(quoted.dueNet, 20);
    });

    test('one cancelled for later ends now where the store can bring it forward', async (t) => {
        const { preview } = await aTenantCancelledToDecember(t);

        assert.deepEqual(endingIn(await preview('BUSINESS')), [['DMS', 'Business', 7.5]]);
    });

    test('one held by a minimum term still ends with the change', async (t) => {
        const tenant = await aTenant(t);
        tenant.account.bookings[0].minimumTermEndsAt = utc('2027-11-01');

        assert.deepEqual(endingIn(await tenant.preview('BUSINESS')), [['DMS', 'Business', 7.5]]);
    });

    test('on its last day, one day is credited', async (t) => {
        const { preview } = await aTenant(t, { now: utc('2026-11-30') });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0.5]]);
        assert.equal(quoted.dueNet, 1.17);
    });
});

/** A tenant whose DMS was cancelled on 10 November to the end of the month. */
async function aTenantCancelledToDecember(t, options = {}) {
    const tenant = await aTenant(t, options);
    Object.assign(tenant.account.bookings[0], {
        canceledAt: utc('2026-11-10'),
        canceledEffectiveAt: DECEMBER,
    });
    return tenant;
}

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('what a plan change made now leaves running', () => {
    test('an activation on the plan it is on already keeps its version, and ends nothing held twice', async (t) => {
        // A change of rhythm on the route is never made now (the plan does not
        // go up), so the activation is the one way here that keeps the plan
        // and is made now.
        const { onboard, account } = await aTenant(t);
        account.subscription.plan = 'BUSINESS';
        account.subscription.planVersion = { id: 'pv-business', planId: 'BUSINESS' };

        await onboard('BUSINESS', 'YEARLY');

        assert.equal(account.bookings[0].canceledEffectiveAt, null, 'DMS ended');
        assert.deepEqual(ends(account), []);
    });

    test('a downgrade, which waits for the end of the term, ends nothing', async (t) => {
        const { preview, account } = await aTenant(t);
        account.subscription.plan = 'BUSINESS';

        const quoted = await preview('STANDARD');

        assert.equal(quoted.isImmediate, false);
        assert.deepEqual(endingIn(quoted), []);
    });

    test('an add-on the plan includes only in part stays, with no hint', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.archive] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
        assert.equal(quoted.dueNet, 25);
    });

    test('an add-on that adds to a quota stays; where the plan includes its features, the preview says so', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.storage, ADD_ONS.dmsPlus] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), [
            ['ADD_ON_FEATURES_IN_PLAN', { bundleName: 'DMS plus', coveredBy: 'Business' }],
        ]);
    });

    test('an add-on the target cannot carry refuses the change, and nothing ends', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dmsStandardOnly] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(
            quoted.blockers.map((blocker) => blocker.code),
            ['BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN'],
        );
        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
    });

    test('one cancelled for later that the store cannot bring forward runs on, paid twice to its last day (Example P)', async (t) => {
        const { preview } = await aTenantCancelledToDecember(t, { store: { endNow: false } });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(
            quoted.addOnsOverlapping.map((one) => [one.bundleName, one.coveredBy, one.lastDay]),
            [['DMS', 'Business', '2026-11-30']],
        );
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_OVERLAPS_UNTIL',
                { bundleName: 'DMS', coveredBy: 'Business', lastDay: '2026-11-30' },
            ],
        ]);
        assert.equal(quoted.dueNet, 25);
    });

    test('in a trial, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);
        assert.equal(quoted.creditCurrency, null);
        assert.equal(quoted.dueNet, 0);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT',
                { bundleName: 'DMS', coveredBy: 'Business' },
            ],
        ]);
    });

    test('without the journal, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, { journal: false });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);
        assert.equal(quoted.dueNet, 25);
    });

    test('without the booking module, no add-on is read and nothing ends', async (t) => {
        const { preview } = await aTenant(t, { bookings: false });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.equal(quoted.dueNet, 25);
    });
});

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('the route ends the add-ons the plan includes at the moment it changes it', () => {
    test('refuses a change its preview blocks, with the blockers of the preview, and ends nothing', async (t) => {
        const { change, account } = await aTenant(t, { addOns: [ADD_ONS.dmsStandardOnly] });

        await assert.rejects(change('BUSINESS'), (error) => {
            assert.equal(error.response?.code, 'PLAN_CHANGE_BLOCKED');
            assert.deepEqual(
                error.response.blockers.map((blocker) => blocker.code),
                ['BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN'],
            );
            return true;
        });

        assert.equal(account.subscription.plan, 'STANDARD');
        assert.equal(account.bookings[0].canceledEffectiveAt, null);
        assert.deepEqual(ends(account), []);
    });

    test('DMS ends, its end is recorded, the contract names it, and its rest is set off on one invoice (Example A)', async (t) => {
        const { change, account, checked } = await aTenant(t);
        const dms = account.bookings[0];

        await change('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime(), 'DMS did not end');
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        assert.deepEqual(checked[0][3], { endsAddOns: [dms.id] });
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveFrom.getTime(), CHANGE.getTime());
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey]),
            [
                ['plan', 'BUSINESS'],
                ['discount', `covered-add-on:${dms.id}:${CHANGE.toISOString()}`],
            ],
        );
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 25],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 17.5,
        });
    });

    test('into a longer rhythm, the window, the contract and the end are one moment, on one invoice (Example E)', async (t) => {
        const { change, account } = await aTenant(t);

        await change('BUSINESS', 'YEARLY');

        assert.equal(account.subscription.currentPeriodStart.getTime(), CHANGE.getTime());
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 965.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 958,
        });
    });

    test('one cancelled for later is ended now, and credited', async (t) => {
        const { change, account } = await aTenantCancelledToDecember(t);

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.equal(account.bookings[0].canceledAt.getTime(), CHANGE.getTime());
        assert.deepEqual(credits(account), [[account.bookings[0].id, -7.5]]);
    });

    test('one the store cannot bring forward runs on beside the plan, and nothing is credited (Example P)', async (t) => {
        const { change, account } = await aTenantCancelledToDecember(t, {
            store: { endNow: false },
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), DECEMBER.getTime());
        assert.deepEqual(ends(account), []);
        assert.deepEqual(credits(account), []);
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey]),
            [
                ['plan', 'BUSINESS'],
                ['bundle', 'DMS'],
            ],
        );
    });

    test('where the contract cannot be written, the plan and DMS go back, and nothing is credited', async (t) => {
        const { change, account, writes } = await aTenant(t, { freeze: { fails: Infinity } });
        const dms = account.bookings[0];

        await assert.rejects(change('BUSINESS'), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

        assert.equal(writes.calls.takenBack.length, 1, 'the change was not taken back');
        assert.equal(account.subscription.plan, 'STANDARD');
        assert.equal(dms.canceledAt, null, 'DMS was not put back');
        assert.equal(dms.canceledEffectiveAt, null);
        await account.charge(CHANGE);
        assert.deepEqual(credits(account), []);
    });

    test('where the change cannot be taken back either, DMS stays ended and the journal credits it under the contract it writes', async (t) => {
        // The route's contract write fails; the journal's, after it, goes through.
        const tenant = await aTenant(t, {
            freeze: { fails: 1 },
            writes: { takeBackFails: true },
        });
        const dms = tenant.account.bookings[0];

        await assert.rejects(
            tenant.change('BUSINESS'),
            refusedWith('PLAN_CHANGE_STANDS_WITHOUT_CONTRACT'),
        );

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(tenant.account), [[dms.id, CHANGE.toISOString()]]);
        const contract = await tenant.account.contracts.findActiveByTenantId('t1', new Date());
        assert.ok(
            contract.lineItems.some((item) =>
                item.sourceKey.startsWith(`covered-add-on:${dms.id}`),
            ),
            'the contract the journal wrote does not name the end',
        );
        assert.deepEqual(credits(tenant.account), [[dms.id, -7.5]]);
    });

    test('a booking whose cancellation moved meanwhile ends nothing: the plan goes back, and the caller is told to look again', async (t) => {
        // The store's guarded write finds DMS's cancellation moved since it was read.
        const { change, account, writes } = await aTenantCancelledToDecember(t, {
            store: { moved: ['booking-1'] },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(writes.calls.takenBack.length, 1, 'the change was not taken back');
        assert.equal(account.subscription.plan, 'STANDARD');
        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), DECEMBER.getTime());
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.equal(contract.lineItems[0].sourceKey, 'STANDARD', 'a contract was written');
    });

    test('a booking another request cancelled first ends nothing: the plan goes back, and the caller is told to look again', async (t) => {
        // The store's `cancel` finds DMS cancelled since it was read, and refuses as an adapter does.
        const { change, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertTakenBack(account, writes);
    });

    test('a booking another request removed ends nothing: the plan goes back, and the caller is told to look again', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleGone } },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertTakenBack(account, writes);
    });

    test('where the store fails on the second add-on, the first goes back uncancelled, the plan goes back, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS was not put back');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        await assertTakenBack(account, writes);
    });

    test('where the store fails on the second add-on, the first goes back to its cancellation for later, and the plan goes back', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenantCancelledToDecember(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(
            cancellationOf(dms).map((day) => day?.toISOString()),
            [utc('2026-11-10').toISOString(), DECEMBER.toISOString()],
            'DMS was not put back',
        );
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        await assertTakenBack(account, writes);
    });

    test('where one booking moved and the store fails on the next, the request fails with the error of the store, not as a change to look at again', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: {
                refused: { 'booking-1': subscriptionBundleAlreadyCancelled },
                fails: { 'booking-2': down },
            },
        });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[1]), [null, null], 'Calendar ended');
        await assertTakenBack(account, writes);
    });

    test('where the ends cannot be recorded, nothing ends, the plan goes back, and the request fails with that error', async (t) => {
        const down = new Error('the notice store is down');
        const { change, account, writes } = await aTenant(t, { ends: { recordFails: down } });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertTakenBack(account, writes);
    });

    test('where the bookings cannot be read, nothing ends, the plan goes back, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, { ends: { readFails: down } });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertTakenBack(account, writes);
    });

    test('where the store fails and the change cannot be taken back, it stands with every add-on running, and nothing is credited', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
            writes: { takeBackFails: true },
        });
        const [dms, calendar] = account.bookings;

        const changed = await change('BUSINESS');

        assert.equal(changed.plan, 'BUSINESS');
        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS was not put back');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey]),
            [
                ['plan', 'BUSINESS'],
                ['bundle', 'DMS'],
                ['bundle', 'CALENDAR'],
            ],
        );
        await account.charge(CHANGE);
        assert.deepEqual(credits(account), []);
    });

    test('on a subscription cancelled to the end of the term, DMS ends and is credited, and the contract ends with it', async (t) => {
        const { change, account } = await aTenant(t, {
            subscription: { canceledAt: utc('2026-11-05'), canceledEffectiveAt: DECEMBER },
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveUntil.getTime(), DECEMBER.getTime());
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 25],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 17.5,
        });
    });

    test('in a trial, DMS ends, nothing is recorded, and no contract is written', async (t) => {
        const { change, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), []);
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });
});

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('an activation ends the add-ons its plan includes', () => {
    test('outside a trial, DMS ends with the activation, its end is recorded and credited', async (t) => {
        const { onboard, account } = await aTenant(t);
        const dms = account.bookings[0];

        await onboard('BUSINESS');

        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveFrom.getTime(), CHANGE.getTime());
        assert.ok(
            contract.lineItems.some((item) =>
                item.sourceKey.startsWith(`covered-add-on:${dms.id}`),
            ),
            'the contract does not name the end',
        );
        assert.deepEqual(credits(account), [[dms.id, -7.5]]);
    });

    test('in a trial, DMS ends with nothing recorded', async (t) => {
        const { onboard, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await onboard('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), []);
    });

    test('where the store fails on the second add-on, the activation stands, the first stays ended and credited, and the second runs on with a warning', async (t) => {
        const down = new Error('the booking store is down');
        const { onboard, account } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        const activated = await onboard('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime(), 'DMS did not end');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        // The store's own message stays in the log.
        assert.deepEqual(activated.warnings, [
            'Not every add-on the plan includes could be ended with the activation; those not ended keep running.',
        ]);
        assert.deepEqual(credits(account), [[dms.id, -7.5]]);
    });

    test('a booking another request cancelled first runs on, and the activation names it', async (t) => {
        const { onboard, account } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        const activated = await onboard('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(activated.warnings, [
            "Booking 'booking-1' changed while onboarding was applied, and keeps running.",
        ]);
        assert.deepEqual(credits(account), []);
    });
});

// @requirement SC-BUN-071 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a plan is named alike where a change ends an add-on and where a booking is refused', () => {
    test('after the change to BUSINESS, booking DMS is refused naming Business, as the change said (Example A)', async (t) => {
        const tenant = await aTenant(t);
        const said = (await tenant.preview('BUSINESS')).warnings.find(
            (warning) => warning.code === 'ADD_ON_ENDS_WITH_CHANGE',
        );
        await tenant.change('BUSINESS');
        const bookings = new SubscriptionBundlePreviewService(
            tenant.store,
            {
                findVersionById: async (id) => versionOf(id),
                findById: async () => ({ deletedAt: null }),
            },
            null,
            null,
            {},
            null,
            givenPlanCatalogSource(CATALOG),
        );

        const asked = await bookings.previewAdd(
            {
                subscriptionId: 'sub-1',
                currentPlanKey: 'BUSINESS',
                planFeatures: PLANS.BUSINESS.features,
                billingCycle: 'MONTHLY',
                status: 'ACTIVE',
                startedAt: NOVEMBER,
                currentPeriodStart: CHANGE,
                currentPeriodEnd: utc('2026-12-16'),
                parentEndsAt: null,
                planCalendar: { timeZone: 'UTC', anchorDay: 16 },
                plansAhead: [],
            },
            { bundleVersionId: ADD_ONS.dms.id },
            new Date(),
        );

        const refusal = asked.blockers.find((blocker) => blocker.code === 'BUNDLE_ALREADY_COVERED');
        assert.equal(said.params.coveredBy, 'Business');
        assert.equal(refusal?.params.coveredBy, said.params.coveredBy);
    });
});
