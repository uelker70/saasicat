// A booking's own move at its date — onto the version it took for the end of
// its term, or onto the replacement of a retirement it was told of — ends the
// booking instead where the plan of that day and the other add-ons that stay
// hold the version whole: moved, it would be paid for twice from then on.
//
// Every case is t1's Archive version 1 (DMS and the archive export, 12 a
// month), booked and charged from 1 January 2027 beside a monthly plan, set to
// move to version 2 (DMS only) on 1 February — by a switch it took, or by the
// retirement of version 1. Standard holds no DMS; Business does. The runs, the
// contract freeze, the account and the end of a booking are the platform's
// own; the stores are kept in memory (`helpers/charge-journal.js`,
// `helpers/covered-add-ons.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { cancellationStandsAsRead } from '@saasicat/core';

import { AdminAuditService, RLS_BYPASS_PORT_TOKEN } from '../dist/admin/index.js';
import {
    AddOnsBesideAChangeService,
    BookingLock,
    BundleRetirementMoveService,
    BundleVersionSwitchRunService,
    CONTRACT_FREEZE_PORT_TOKEN,
    CoveredAddOnEndService,
    PLAN_CATALOG_SOURCE_TOKEN,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SubscriberChargeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../dist/catalog/index.js';
import { TRANSACTION_RUNNER_TOKEN } from '../dist/entitlement/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    addOnLine,
    bookingStore,
    cancellationOf,
    clearingTheChange,
    contractFreezeOver,
    credits,
    dueChangesOf,
    ends,
    entitlementsOf,
    LATER_VERSIONS,
    noticeStoreOver,
    RENAMING,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './helpers/covered-add-ons.js';
import { auditLogFailing } from './helpers/audit-log.js';
import { NAMES_AS_WRITTEN, namesWhere } from './helpers/features-of-the-code.js';
import { answersEverything, bootable, everythingOnOptions } from './helpers/operator-routes.js';
import { version } from './helpers/version-offers.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';

const JANUARY = utc('2027-01-01');
/** The date the booking moves at: the end of its January period. */
const THE_DATE = utc('2027-02-01');
const MARCH = utc('2027-03-01');
const at = (iso) => new Date(iso);
/** Fifteen minutes after the date: when the run every quarter of an hour comes. */
const ON_TIME = at('2027-02-01T00:15:00.000Z');
const DAYS_LATE = at('2027-02-03T09:00:00.000Z');
/** Fifteen minutes after 1 March: when the run comes for a step due then. */
const MARCH_ON_TIME = at('2027-03-01T00:15:00.000Z');

const STANDARD = version({ id: 'pv-standard', planId: 'STANDARD', features: ['EXPORT'] });
const BUSINESS = version({
    id: 'pv-business',
    planId: 'BUSINESS',
    features: ['EXPORT', 'DMS'],
    monthlyNet: '99.00',
});
/** Standard's version 2, which a plan retirement moves onto: it holds DMS. */
const STANDARD_2 = version({
    id: 'pv-standard-2',
    planId: 'STANDARD',
    version: 2,
    features: ['EXPORT', 'DMS'],
    monthlyNet: '55.00',
});
/** Standard, which names DMS by the key it had before `NEW` replaced it. */
const STANDARD_BEFORE = version({
    id: 'pv-standard-before',
    planId: 'STANDARD',
    features: ['EXPORT', 'OLD'],
});
const PLAN_VERSIONS = [STANDARD, BUSINESS, STANDARD_2, STANDARD_BEFORE];
const PRICES = {
    'pv-standard': 49,
    'pv-business': 99,
    'pv-standard-2': 55,
    'pv-standard-before': 49,
};

const plan = (id, name, monthlyNet) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas: {},
    features: [],
});
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [plan('STANDARD', 'Standard', 49), plan('BUSINESS', 'Business', 99)],
};

const {
    archive2: ARCHIVE_2,
    archive2Calendar: ARCHIVE_2_CALENDAR,
    archive2Storage: ARCHIVE_2_STORAGE,
    premium2: PREMIUM_2,
    premium2Sign: PREMIUM_2_SIGN,
    dms2: DMS_2,
    dms2AtTwelve: DMS_2_AT_TWELVE,
    calendarAtTwenty: CALENDAR_AT_TWENTY,
} = LATER_VERSIONS;

/**
 * The add-on retirement notice the booking was told: version 1 of `from`
 * onto `to` from `effectiveAt` — the date unless said otherwise — by the
 * retirement `retirementId`.
 */
const retiredNoticeOf = (
    bookingId,
    to,
    { from = ADD_ONS.archive, retirementId = 'bret-1', effectiveAt = THE_DATE } = {},
) => ({
    tenantId: 't1',
    subscriptionId: 'sub-1',
    kind: 'bundle-version-retired',
    subject: `${bookingId}@${retirementId}`,
    delivery: { recipients: ['admin@example.com'], channel: 'email' },
    content: {
        kind: 'bundle-version-retired',
        tenantId: 't1',
        subscriptionId: 'sub-1',
        subscriptionBundleId: bookingId,
        retirementId,
        retired: { bundleVersionId: from.id, bundleKey: from.bundleKey, version: 1 },
        replacement: { bundleVersionId: to.id, bundleKey: to.bundleKey, version: 2 },
        effectiveAt: effectiveAt.toISOString(),
    },
});

/** The add-on retirements the subscription was told of, as `ADD_ONS_AHEAD_TOKEN` hands them. */
const addOnsAheadOf = (account) => ({
    of: async () =>
        account.told
            .filter((record) => record.kind === 'bundle-version-retired')
            .map(({ content }) => ({
                subscriptionBundleId: content.subscriptionBundleId,
                retiredBundleVersionId: content.retired.bundleVersionId,
                replacementBundleVersionId: content.replacement.bundleVersionId,
                effectiveAt: content.effectiveAt,
            })),
});

/** A plan retirement told to the subscription: Standard 1 onto Standard 2 from the date. */
const planRetiredNotice = () => ({
    tenantId: 't1',
    subscriptionId: 'sub-1',
    kind: 'version-retired',
    subject: 'pv-standard',
    delivery: { recipients: ['admin@example.com'], channel: 'email' },
    content: {
        kind: 'version-retired',
        tenantId: 't1',
        subscriptionId: 'sub-1',
        retirementId: 'ret-1',
        retired: { planVersionId: 'pv-standard', planKey: 'STANDARD' },
        replacement: {
            planVersionId: 'pv-standard-2',
            planKey: 'STANDARD',
            version: 2,
            features: STANDARD_2.features,
        },
        billingCycle: 'MONTHLY',
        effectiveAt: THE_DATE.toISOString(),
    },
});

/**
 * t1 on `planVersion` with Archive version 1 — and `others` beside it —
 * booked and charged from 1 January, set to move to `to` on 1 February by
 * `way`: `'switch'`, a switch it took for the end of its term, or `'move'`,
 * the retirement of version 1; and the run that makes it. Not `contracted`, the
 * subscription runs without a contract, and nothing of it is charged. `names`
 * is what features go by today (`namesWhere`).
 */
async function aTenant(
    t,
    {
        way,
        planVersion = BUSINESS,
        to = ARCHIVE_2,
        others = [],
        archive = {},
        subscription = {},
        contracted = true,
        store: storeOptions = {},
        freeze: freezeOptions = {},
        told = [],
        plansReadable = true,
        composed = false,
        whenReadAgain = null,
        whenFrozen = null,
        names = NAMES_AS_WRITTEN,
    },
) {
    t.mock.timers.enable({ apis: ['Date'], now: JANUARY.getTime() });
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            plan: planVersion.planId,
            planVersion: { id: planVersion.id, planId: planVersion.planId },
            startedAt: JANUARY,
            currentPeriodStart: JANUARY,
            currentPeriodEnd: THE_DATE,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            pendingChangeVersionId: null,
            ...subscription,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
    });
    const trial = account.subscription.status === 'TRIAL';
    const addOns = [ADD_ONS.archive, ...others];
    const underContract = !trial && contracted;
    if (underContract) {
        await account.contract({
            effectiveFrom: JANUARY,
            lineItems: [
                line('plan', planVersion.planId, PRICES[planVersion.id], {
                    sourceVersionId: planVersion.id,
                }),
                ...addOns.map((addOn) => addOnLine(addOn)),
            ],
        });
    }
    for (const addOn of addOns) {
        const fields = {
            bundleVersionId: addOn.id,
            startedAt: JANUARY,
            currentPeriodStart: JANUARY,
            currentPeriodEnd: THE_DATE,
            createdAt: JANUARY,
            pendingBundleVersionId: null,
            pendingVersionEffectiveAt: null,
            pendingAgreement: null,
        };
        if (addOn === ADD_ONS.archive) Object.assign(fields, archive);
        account.book(fields);
    }
    const booking = account.bookings[0];
    if (way === 'switch') {
        Object.assign(booking, {
            pendingBundleVersionId: to.id,
            pendingVersionEffectiveAt: THE_DATE,
        });
    } else {
        account.told.push(retiredNoticeOf(booking.id, to));
    }
    account.told.push(...told);
    if (underContract) await account.charge(JANUARY);

    const plans = {
        catalog: CATALOG,
        repository: {
            findVersionById: async (id) => {
                if (!plansReadable) throw new Error('the plan store is down');
                return PLAN_VERSIONS.find((row) => row.id === id) ?? null;
            },
            findActivePlanVersion: async () => null,
        },
        boundVersionOf: (sub) => PLAN_VERSIONS.find((row) => row.id === sub.planVersion?.id),
        names,
    };
    const store = {
        ...bookingStore(account, storeOptions),
        listOfVersion: async (id) =>
            account.bookings.filter((one) => one.bundleVersionId === id).map((one) => ({ ...one })),
        async moveToVersion(id, from, onto, { whileCancellation } = {}) {
            const one = account.bookings.find((row) => row.id === id);
            if (
                one?.bundleVersionId !== from ||
                (whileCancellation && !cancellationStandsAsRead(one, whileCancellation))
            ) {
                return null;
            }
            one.bundleVersionId = onto;
            return { ...one };
        },
        scheduleVersion: async () => null,
        async unscheduleVersion(id, onto) {
            const one = account.bookings.find((row) => row.id === id);
            if (!one || one.pendingBundleVersionId !== onto) return null;
            Object.assign(one, {
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                pendingAgreement: null,
            });
            return { ...one };
        },
        listScheduledVersionsDue: async (asOf) =>
            account.bookings
                .filter(
                    (one) => one.pendingVersionEffectiveAt && one.pendingVersionEffectiveAt <= asOf,
                )
                .map((one) => ({ ...one })),
    };
    const entitlements = entitlementsOf(account, plans);
    const freeze = contractFreezeOver(account, store, entitlements, plans, freezeOptions);
    freezeOfJournal.freeze = freeze;
    // `whenFrozen` acts once, as the first contract of the run is frozen, or
    // composed to be written with the step.
    let frozen = whenFrozen;
    for (const method of ['freezeOnPlanChange', 'composeForAChange']) {
        const freezes = freeze[method].bind(freeze);
        freeze[method] = async (...args) => {
            const act = frozen;
            frozen = null;
            await act?.(account);
            return freezes(...args);
        };
    }
    const notices = noticeStoreOver(account);
    const withFeatures = () => ({
        ...account.subscription,
        planVersion: {
            ...account.subscription.planVersion,
            features: plans.boundVersionOf(account.subscription).features,
        },
    });
    let readAgain = whenReadAgain;
    const usage = {
        // The run lists the subscription, and reads it again as it makes the
        // step: `whenReadAgain` acts in between, once.
        async findForTenant() {
            const act = readAgain;
            readAgain = null;
            await act?.(account);
            return withFeatures();
        },
        listByIds: async (ids) =>
            ids.includes('sub-1') ? [{ tenantId: 't1', subscription: withFeatures() }] : [],
    };
    const audited = [];
    const bundles = { findVersionById: async (id) => versionOf(id) };
    const transactions = transactionsOver(account);
    const ending = new CoveredAddOnEndService(transactions, store, notices);
    const catalogs = givenPlanCatalogSource(CATALOG);
    const audit = auditLogFailing(audited, 0);
    const toldAhead = addOnsAheadOf(account);
    const lock = bookingLockOver({
        subscriptionUsage: { findForTenant: async () => withFeatures() },
        bookings: store,
        contracts: account.contracts,
        transactions,
    });
    const handBuilt = {
        switch: () =>
            new BundleVersionSwitchRunService(
                store,
                usage,
                entitlements,
                null,
                freeze,
                account.service,
                audit,
                ending,
                bundles,
                notices,
                plans.repository,
                catalogs,
                toldAhead,
            ),
        move: () =>
            new BundleRetirementMoveService(
                store,
                usage,
                notices,
                entitlements,
                null,
                freeze,
                account.service,
                audit,
                ending,
                bundles,
                plans.repository,
                catalogs,
                toldAhead,
                lock,
            ),
        plan: () =>
            scheduledChangeRun({
                query: dueChangesOf(account),
                writes: clearingTheChange(account, subscriptionStore(account, t)),
                entitlements,
                contractFreeze: freeze,
                usage,
                audit,
                settings: { timeZone: 'UTC' },
                addOns: new AddOnsBesideAChangeService(
                    store,
                    { ...bundles, findById: async () => ({ deletedAt: null }) },
                    account.service,
                    catalogs,
                    null,
                    entitlements,
                    plans.repository,
                    toldAhead,
                ),
                addOnEnds: ending,
                transactions,
                bookings: store,
                contracts: account.contracts,
            }),
    };
    const runs = composed
        ? await composedRun(t, way, [
              [SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN, answersEverything(store)],
              [SUBSCRIPTION_USAGE_PORT_TOKEN, answersEverything(usage)],
              [SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN, answersEverything(notices)],
              [BUNDLE_REPOSITORY_TOKEN, answersEverything(bundles)],
              [PLAN_REPOSITORY_TOKEN, answersEverything(plans.repository)],
              [PLAN_CATALOG_SOURCE_TOKEN, catalogs],
              [CONTRACT_FREEZE_PORT_TOKEN, freeze],
              [SubscriberChargeService, account.service],
              [AdminAuditService, audit],
              [RLS_BYPASS_PORT_TOKEN, { runWithBypass: (work) => work() }],
              [TRANSACTION_RUNNER_TOKEN, transactions],
              [BookingLock, lock],
          ])
        : { switch: handBuilt.switch(), move: handBuilt.move(), plan: handBuilt.plan() };
    /** Runs `kind` at `now`: the add-on switches, the add-on moves, or the plan changes due. */
    const runOf = async (kind, now) => {
        t.mock.timers.setTime(now.getTime());
        if (kind === 'switch') return runs.switch.switchDue(now);
        if (kind === 'move') return runs.move.moveDue(now);
        return runs.plan.materializeDuePlanChanges(now);
    };
    return {
        account,
        booking,
        store,
        transactions,
        audited,
        plans,
        /** Runs the step at `now`, as the run every quarter of an hour does. */
        run: (now = ON_TIME) => runOf(way, now),
        runOf,
        /** Runs each of `order` on the date, one after the other and each at its own time. */
        async runAll(order) {
            for (const [place, kind] of order.entries()) {
                await runOf(kind, new Date(ON_TIME.getTime() + place * 1000));
            }
        },
        /** What the tenant holds at `now`: the features of its plan and of the add-ons running. */
        async features(now) {
            t.mock.timers.setTime(now.getTime());
            return [...(await entitlements.computeLimits()).features].sort();
        },
        /** Brings the account up to date at `now`. */
        async charge(now) {
            t.mock.timers.setTime(now.getTime());
            return account.charge(now);
        },
    };
}

/** An installation whose terms are confirmed to allow a retirement, which runs both steps. */
const termsConfirmed = (options) => ({
    ...options,
    planCatalog: {
        ...options.planCatalog,
        tenantBilling: {
            ...options.planCatalog.tenantBilling,
            orderlyRetirement: { termsConfirmed: true },
        },
    },
});

/**
 * The run of `way` as `SaaSiCatModule` composes it, each token of `ports`
 * bound to the store given: everything else it is handed — the end of a
 * booking among it — is the installation's own.
 */
async function composedRun(t, way, ports) {
    let builder = Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(bootable(termsConfirmed(everythingOnOptions())))],
    });
    for (const [token, value] of ports) builder = builder.overrideProvider(token).useValue(value);
    const moduleRef = await builder.compile();
    t.after(() => moduleRef.close());
    return {
        [way]: moduleRef.get(
            way === 'switch' ? BundleVersionSwitchRunService : BundleRetirementMoveService,
            { strict: false },
        ),
    };
}

/** What the run answers where it made the move or the switch, and where it made neither. */
const madeOne = (way) => (way === 'switch' ? { switched: 1, failed: 0 } : { moved: 1, failed: 0 });
const madeNone = (way, failed = 0) =>
    way === 'switch' ? { switched: 0, failed } : { moved: 0, failed };

/** Rolls the plan and every booking still running into the period from the date. */
function rollIntoFebruary(account) {
    account.roll(THE_DATE, MARCH);
    for (const booking of account.bookings) {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= THE_DATE) {
            continue;
        }
        booking.currentPeriodStart = THE_DATE;
        booking.currentPeriodEnd = MARCH;
    }
}

const contractNow = (account) => account.contracts.findActiveByTenantId('t1', new Date());

const namesTheEnd = (contract, booking) =>
    contract.lineItems.some(
        (item) => item.sourceKey === `covered-add-on:${booking.id}:${THE_DATE.toISOString()}`,
    );

const endsAtTheDate = (booking) =>
    assert.deepEqual(cancellationOf(booking), [THE_DATE, THE_DATE], 'it did not end on the date');

/** Whether the booking is left as it was before the run: on version 1, running, still due. */
function leftAsItWas(way, booking) {
    assert.equal(booking.bundleVersionId, ADD_ONS.archive.id);
    assert.deepEqual(cancellationOf(booking), [null, null]);
    if (way === 'switch') assert.equal(booking.pendingBundleVersionId, ARCHIVE_2.id);
}

const actionsOf = (audited) => audited.map((entry) => entry.action);
const ENDED_ACTION = {
    switch: 'BUNDLE_VERSION_SWITCH_ENDED_INCLUDED',
    move: 'BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED',
};
const BY_KIND = { switch: 'add-on-version-switch', move: 'add-on-retirement-move' };

/** What `work` logs as errors, for as long as it runs. */
async function errorsLoggedBy(work) {
    const logged = [];
    const error = Logger.prototype.error;
    Logger.prototype.error = function (message) {
        logged.push(String(message));
    };
    try {
        await work();
    } finally {
        Logger.prototype.error = error;
    }
    return logged;
}

for (const way of ['switch', 'move']) {
    const what =
        way === 'switch' ? 'a switch taken for the end of the term' : 'a retirement’s move';

    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    describe(`${what}, onto a version the plan of its date and the other add-ons hold whole`, () => {
        test('ends the booking on the date instead, recorded, named in the contract, and nothing of it charged from the date', async (t) => {
            const world = await aTenant(t, { way });
            const { account, booking } = world;
            rollIntoFebruary(account);
            await world.charge(at('2027-02-01T00:05:00.000Z'));

            assert.deepEqual(await world.run(), madeNone(way));
            await world.charge(at('2027-02-01T00:20:00.000Z'));

            endsAtTheDate(booking);
            assert.equal(booking.bundleVersionId, ADD_ONS.archive.id);
            assert.equal(booking.pendingBundleVersionId ?? null, null);
            assert.deepEqual(ends(account), [[booking.id, THE_DATE.toISOString()]]);
            const record = account.told.find((one) => one.kind === 'add-on-ended-by-change');
            assert.deepEqual(record.content.by, {
                kind: BY_KIND[way],
                toBundleVersionId: ARCHIVE_2.id,
            });
            assert.equal(record.content.coveredBy, 'Business');
            assert.equal(record.content.bundleName, 'Archive');
            const contract = await contractNow(account);
            assert.ok(namesTheEnd(contract, booking), 'the contract does not name the end');
            assert.ok(
                !contract.lineItems.some((item) => item.kind === 'bundle'),
                'the contract still bills Archive',
            );
            assert.deepEqual(
                account.entries().filter(([start]) => start === '2027-02-01'),
                [['2027-02-01', 'plan', 'renewal', 99]],
            );
            assert.deepEqual(credits(account), []);
            assert.deepEqual(actionsOf(world.audited), [ENDED_ACTION[way]]);
            assert.equal(world.audited[0].changes.coveredBy, 'Business');
        });

        // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
        test('ends it where the plan names the feature the version brings by its old key, and moves it where nothing was replaced', async (t) => {
            const onto = { way, planVersion: STANDARD_BEFORE, to: RENAMING.new };
            const renamed = await aTenant(t, { ...onto, names: namesWhere({ NEW: 'OLD' }) });

            assert.deepEqual(await renamed.run(), madeNone(way));

            endsAtTheDate(renamed.booking);
            assert.deepEqual(ends(renamed.account), [[renamed.booking.id, THE_DATE.toISOString()]]);
            t.mock.timers.reset();
            const apart = await aTenant(t, onto);

            assert.deepEqual(await apart.run(), madeOne(way));

            assert.equal(apart.booking.bundleVersionId, RENAMING.new.id);
            assert.deepEqual(cancellationOf(apart.booking), [null, null]);
        });

        test('ends it on the date where the run comes days late, and a second run does nothing more', async (t) => {
            const world = await aTenant(t, { way });
            const { account, booking } = world;

            await world.run(DAYS_LATE);
            const contracts = (await account.contracts.list({ tenantId: 't1' })).length;
            assert.deepEqual(await world.run(at('2027-02-03T09:15:00.000Z')), madeNone(way));

            endsAtTheDate(booking);
            assert.deepEqual(ends(account), [[booking.id, THE_DATE.toISOString()]]);
            assert.equal((await account.contracts.list({ tenantId: 't1' })).length, contracts);
            assert.deepEqual(actionsOf(world.audited), [ENDED_ACTION[way]]);
        });

        test('ends it where the plan holds part and another add-on that stays the rest, naming both', async (t) => {
            const world = await aTenant(t, {
                way,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.calendar],
            });

            await world.run();

            endsAtTheDate(world.booking);
            assert.equal(world.account.told.at(-1).content.coveredBy, 'Business, Calendar');
            assert.deepEqual(cancellationOf(world.account.bookings[1]), [null, null]);
        });

        test('ends it in a trial, recording nothing to credit and writing no contract', async (t) => {
            const world = await aTenant(t, { way, subscription: { status: 'TRIAL' } });

            await world.run();

            endsAtTheDate(world.booking);
            assert.deepEqual(ends(world.account), []);
            assert.equal((await world.account.contracts.list({ tenantId: 't1' })).length, 0);
        });

        test('ends it on the date where it was cancelled for a later day the store can bring forward', async (t) => {
            const world = await aTenant(t, {
                way,
                archive: { canceledAt: JANUARY, canceledEffectiveAt: MARCH },
            });

            await world.run();

            endsAtTheDate(world.booking);
        });

        test('reads the plan of the date: a change to Business on the date, made or still to come, ends it alike', async (t) => {
            const pending = await aTenant(t, {
                way,
                planVersion: STANDARD,
                subscription: {
                    pendingPlan: 'BUSINESS',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: THE_DATE,
                    pendingChangeVersionId: 'pv-business',
                },
            });
            await pending.run();
            t.mock.timers.reset();
            const made = await aTenant(t, { way, planVersion: BUSINESS });
            await made.run();

            endsAtTheDate(pending.booking);
            endsAtTheDate(made.booking);
            assert.deepEqual(ends(pending.account), ends(made.account));
        });

        test('reads the plan of the date: a plan retirement told for the date, onto a version with DMS, ends it', async (t) => {
            const world = await aTenant(t, {
                way,
                planVersion: STANDARD,
                told: [planRetiredNotice()],
            });

            await world.run();

            endsAtTheDate(world.booking);
            assert.equal(world.account.told.at(-1).content.coveredBy, 'Standard');
        });

        test('ends it as the installation composes the run: a change to Business on the date, named as the catalogue names it', async (t) => {
            const world = await aTenant(t, {
                way,
                composed: true,
                planVersion: STANDARD,
                subscription: {
                    pendingPlan: 'BUSINESS',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: THE_DATE,
                    pendingChangeVersionId: 'pv-business',
                },
            });

            assert.deepEqual(await world.run(), madeNone(way));

            endsAtTheDate(world.booking);
            assert.deepEqual(ends(world.account), [[world.booking.id, THE_DATE.toISOString()]]);
            assert.equal(world.account.told.at(-1).content.coveredBy, 'Business');
            assert.ok(namesTheEnd(await contractNow(world.account), world.booking));
            assert.deepEqual(actionsOf(world.audited), [ENDED_ACTION[way]]);
        });
    });

    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    describe(`${what}, onto a version not held whole at its date`, () => {
        test('moves the booking as before where the plan holds only part of it', async (t) => {
            const world = await aTenant(t, { way, to: ARCHIVE_2_CALENDAR });

            assert.deepEqual(await world.run(), madeOne(way));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(world.booking), [null, null]);
            assert.deepEqual(ends(world.account), []);
        });

        test('moves it where the add-on holding the rest is cancelled for later, and so holds nothing', async (t) => {
            const world = await aTenant(t, {
                way,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.calendar],
            });
            Object.assign(world.account.bookings[1], {
                canceledAt: JANUARY,
                canceledEffectiveAt: MARCH,
            });

            await world.run();

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(ends(world.account), []);
        });

        test('moves it where a change to Business lands only after the date', async (t) => {
            const world = await aTenant(t, {
                way,
                planVersion: STANDARD,
                subscription: {
                    pendingPlan: 'BUSINESS',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: MARCH,
                    pendingChangeVersionId: 'pv-business',
                },
            });

            await world.run();

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2.id);
        });

        test('moves it where the version adds to a quota: ending it would take away storage it pays for', async (t) => {
            const world = await aTenant(t, { way, to: ARCHIVE_2_STORAGE });

            assert.deepEqual(await world.run(), madeOne(way));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_STORAGE.id);
            assert.deepEqual(cancellationOf(world.booking), [null, null]);
        });

        test('moves it where it is cancelled for a later day the store cannot bring forward: it runs to that day', async (t) => {
            const world = await aTenant(t, {
                way,
                archive: { canceledAt: JANUARY, canceledEffectiveAt: MARCH },
                store: { endNow: false },
            });

            assert.deepEqual(await world.run(), madeOne(way));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2.id);
            assert.deepEqual(cancellationOf(world.booking), [JANUARY, MARCH]);
        });
    });

    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    describe(`${what} whose end at the date cannot be made`, () => {
        test('leaves the booking as it was where whether the plan holds the version cannot be read, says so once a run, and the next run ends it', async (t) => {
            const world = await aTenant(t, {
                way,
                planVersion: STANDARD,
                subscription: {
                    pendingPlan: 'BUSINESS',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: THE_DATE,
                    pendingChangeVersionId: 'pv-business',
                },
                plansReadable: false,
            });

            let answered;
            const logged = await errorsLoggedBy(async () => {
                answered = await world.run();
            });

            assert.deepEqual(answered, madeNone(way, 1));
            leftAsItWas(way, world.booking);
            assert.deepEqual(ends(world.account), []);
            assert.equal(logged.length, 1);
            assert.ok(logged[0].includes(world.booking.id), logged[0]);
            assert.deepEqual(
                world.audited.map((entry) => [entry.action, entry.changes.reason]),
                [
                    [
                        way === 'switch'
                            ? 'BUNDLE_VERSION_SWITCH_FAILED'
                            : 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED',
                        'held-not-read',
                    ],
                ],
            );

            await world.run(at('2027-02-01T00:30:00.000Z'));
            assert.equal(world.audited.length, 1, 'audited once, though every run fails');

            world.plans.repository.findVersionById = async (id) =>
                PLAN_VERSIONS.find((row) => row.id === id) ?? null;
            await world.run(at('2027-02-01T00:45:00.000Z'));
            endsAtTheDate(world.booking);
        });

        test('leaves it as it was where the booking store fails to end it, and the next run ends it once', async (t) => {
            const failing = new Error('connection reset');
            const world = await aTenant(t, { way, store: { fails: { 'booking-1': failing } } });

            assert.deepEqual(await world.run(), madeNone(way, 1));

            leftAsItWas(way, world.booking);
            assert.deepEqual(
                world.audited.map((entry) => entry.changes.reason),
                ['add-on-not-ended'],
            );

            world.store.cancel = bookingStore(world.account).cancel;
            await world.run(at('2027-02-01T00:30:00.000Z'));
            endsAtTheDate(world.booking);
            assert.deepEqual(ends(world.account), [[world.booking.id, THE_DATE.toISOString()]]);
        });

        test('leaves it as it was where the contract that names the end cannot be written, and the next run makes both', async (t) => {
            const world = await aTenant(t, { way, freeze: { fails: 1 } });
            const contracts = (await world.account.contracts.list({ tenantId: 't1' })).length;

            assert.deepEqual(await world.run(), madeNone(way, 1));

            leftAsItWas(way, world.booking);
            assert.equal(
                (await world.account.contracts.list({ tenantId: 't1' })).length,
                contracts,
            );

            await world.run(at('2027-02-01T00:30:00.000Z'));
            endsAtTheDate(world.booking);
            assert.ok(namesTheEnd(await contractNow(world.account), world.booking));
            assert.deepEqual(ends(world.account), [[world.booking.id, THE_DATE.toISOString()]]);
        });

        // The end of a retirement's move is written with its contract, or not at all.
        if (way === 'switch') {
            test('leaves it ended and recorded where it cannot be put back either, and the account writes the contract that names the end', async (t) => {
                const world = await aTenant(t, {
                    way,
                    freeze: { fails: 1 },
                    store: { restore: false },
                });

                assert.deepEqual(await world.run(), madeNone(way, 1));

                endsAtTheDate(world.booking);
                assert.deepEqual(ends(world.account), [[world.booking.id, THE_DATE.toISOString()]]);
                assert.ok(!namesTheEnd(await contractNow(world.account), world.booking));

                await world.charge(at('2027-02-01T00:30:00.000Z'));
                const contract = await contractNow(world.account);
                assert.ok(
                    namesTheEnd(contract, world.booking),
                    'the account wrote no such contract',
                );
                assert.ok(!contract.lineItems.some((item) => item.kind === 'bundle'));
            });
        }
    });

    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    describe(`${what}, beside another add-on weighed on the version it runs on at the date`, () => {
        test('moves the booking where the add-on that holds the rest today switches on the same date onto a version without it', async (t) => {
            const world = await aTenant(t, {
                way,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.premium],
            });
            Object.assign(world.account.bookings[1], {
                pendingBundleVersionId: PREMIUM_2.id,
                pendingVersionEffectiveAt: THE_DATE,
            });

            await world.run();
            await world.runOf('switch', at('2027-02-01T00:20:00.000Z'));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(world.booking), [null, null]);
            assert.deepEqual(ends(world.account), []);
            assert.equal(world.account.bookings[1].bundleVersionId, PREMIUM_2.id);
            assert.deepEqual(await world.features(at('2027-02-01T00:30:00.000Z')), [
                'AUDIT',
                'CALENDAR',
                'DMS',
                'EXPORT',
            ]);
        });

        test('ends it where another add-on moves on the same date, by a retirement it was told of, onto a version that holds the rest — as the installation composes the run', async (t) => {
            // DMS's version 2 holds Archive's too, at the same price: of the
            // two, the older ends, and DMS was booked after Archive.
            const world = await aTenant(t, {
                way,
                composed: true,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.dms],
                told: [
                    retiredNoticeOf('booking-2', DMS_2_AT_TWELVE, {
                        from: ADD_ONS.dms,
                        retirementId: 'bret-2',
                    }),
                ],
            });
            world.account.bookings[1].startedAt = utc('2027-01-15');

            await world.run();

            endsAtTheDate(world.booking);
            const record = world.account.told.find((one) => one.kind === 'add-on-ended-by-change');
            assert.equal(record.content.subscriptionBundleId, world.booking.id);
            assert.equal(record.content.coveredBy, 'Business, DMS');
        });

        test('moves it where the version the add-on holding the rest runs on at the date cannot be read: that add-on holds nothing for it', async (t) => {
            const unknown = { id: 'bv-premium-unknown', bundleKey: 'PREMIUM_ALLROUND' };
            const world = await aTenant(t, {
                way,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.premium],
                // Read through the other run's step, so that run never makes it here.
                told:
                    way === 'switch'
                        ? [
                              retiredNoticeOf('booking-2', unknown, {
                                  from: ADD_ONS.premium,
                                  retirementId: 'bret-2',
                              }),
                          ]
                        : [],
            });
            if (way === 'move') {
                Object.assign(world.account.bookings[1], {
                    pendingBundleVersionId: unknown.id,
                    pendingVersionEffectiveAt: THE_DATE,
                });
            }

            assert.deepEqual(await world.run(), madeOne(way));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(world.booking), [null, null]);
            assert.deepEqual(ends(world.account), []);
        });

        /**
         * Premium Allround beside Archive, holding the calendar at the date
         * and moving on on 1 March onto `later` — `by` a switch of its own, or
         * by a retirement it was told of.
         */
        async function besidePremiumMovingOn(t, later, by) {
            const world = await aTenant(t, {
                way,
                to: ARCHIVE_2_CALENDAR,
                others: [ADD_ONS.premium],
                told:
                    by === 'retirement'
                        ? [
                              retiredNoticeOf('booking-2', later, {
                                  from: ADD_ONS.premium,
                                  retirementId: 'bret-2',
                                  effectiveAt: MARCH,
                              }),
                          ]
                        : [],
            });
            if (by === 'switch') {
                Object.assign(world.account.bookings[1], {
                    pendingBundleVersionId: later.id,
                    pendingVersionEffectiveAt: MARCH,
                });
            }
            return world;
        }

        for (const by of ['switch', 'retirement']) {
            const how =
                by === 'switch' ? 'by a switch of its own' : 'by a retirement it was told of';

            test(`moves the booking where the add-on holding the rest at the date moves on afterwards, ${how}, onto a version without it, and the calendar stays`, async (t) => {
                const world = await besidePremiumMovingOn(t, PREMIUM_2, by);

                assert.deepEqual(await world.run(), madeOne(way));

                assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
                assert.deepEqual(cancellationOf(world.booking), [null, null]);
                assert.deepEqual(ends(world.account), []);
                rollIntoFebruary(world.account);
                await world.runOf(by === 'switch' ? 'switch' : 'move', MARCH_ON_TIME);
                assert.equal(world.account.bookings[1].bundleVersionId, PREMIUM_2.id);
                assert.ok(
                    (await world.features(MARCH_ON_TIME)).includes('CALENDAR'),
                    'the calendar is lost once Premium Allround has moved on',
                );
            });

            test(`ends it where that add-on moves on afterwards, ${how}, onto a version that keeps the rest`, async (t) => {
                const world = await besidePremiumMovingOn(t, PREMIUM_2_SIGN, by);

                await world.run();

                endsAtTheDate(world.booking);
                const record = world.account.told.find(
                    (one) => one.kind === 'add-on-ended-by-change',
                );
                assert.equal(record.content.coveredBy, 'Business, Premium Allround');
            });
        }

        test('moves the booking where the version the add-on holding the rest moves on to afterwards cannot be read: that add-on keeps nothing for it', async (t) => {
            const world = await besidePremiumMovingOn(t, { id: 'bv-premium-unknown' }, 'switch');

            assert.deepEqual(await world.run(), madeOne(way));

            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(ends(world.account), []);
        });
    });

    // @requirement SC-BUN-090 — A run ends an add-on on a date only on the version and the switch it decided for
    describe(`${what}, moved by the tenant while the run decides`, () => {
        test('ends nothing where the tenant moves the booking onto another version after the run read it, and the next run decides afresh', async (t) => {
            const world = await aTenant(t, { way });
            const listActive = world.store.listActiveBySubscription;
            let tenantMoved = false;
            // The tenant's own move, landing between the run's read of the
            // booking and the end the run decided from it.
            world.store.listActiveBySubscription = async (...args) => {
                const answer = await listActive(...args);
                if (!tenantMoved) {
                    tenantMoved = true;
                    await world.store.moveToVersion(
                        world.booking.id,
                        ADD_ONS.archive.id,
                        ARCHIVE_2_CALENDAR.id,
                    );
                }
                return answer;
            };

            assert.deepEqual(await world.run(), madeNone(way));

            assert.ok(tenantMoved);
            assert.equal(world.booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(world.booking), [null, null]);
            assert.deepEqual(ends(world.account), []);
            assert.deepEqual(world.audited, []);
            if (way === 'switch') {
                assert.equal(world.booking.pendingBundleVersionId, ARCHIVE_2.id);
                await world.run(at('2027-02-01T00:30:00.000Z'));
                endsAtTheDate(world.booking);
            }
        });

        for (const [writes, archive] of [
            ['cancel', {}],
            ['endNow', { canceledAt: JANUARY, canceledEffectiveAt: MARCH }],
        ]) {
            // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
            test(`ends nothing and credits nothing where the tenant moves the booking onto another version as the run writes its end (${writes}), and the next run decides afresh`, async (t) => {
                const world = await aTenant(t, { way, archive });
                const { account, booking } = world;
                const declared = cancellationOf(booking);
                rollIntoFebruary(account);
                await world.charge(at('2027-02-01T00:05:00.000Z'));
                const write = world.store[writes];
                let tenantMoved = false;
                // The tenant's own move, committed beside the run's
                // transaction after the run read the booking on it, as the
                // run writes the end.
                world.store[writes] = async (...args) => {
                    if (!tenantMoved) {
                        tenantMoved = true;
                        await world.transactions.beside(() =>
                            world.store.moveToVersion(
                                booking.id,
                                ADD_ONS.archive.id,
                                ARCHIVE_2_CALENDAR.id,
                            ),
                        );
                    }
                    return write(...args);
                };

                assert.deepEqual(await world.run(), madeNone(way));
                await world.charge(at('2027-02-01T00:20:00.000Z'));

                assert.ok(tenantMoved, 'the run never wrote the end');
                assert.equal(booking.bundleVersionId, ARCHIVE_2_CALENDAR.id);
                assert.deepEqual(cancellationOf(booking), declared);
                assert.deepEqual(ends(account), [], 'an end that was not written is recorded');
                assert.ok(
                    !namesTheEnd(await contractNow(account), booking),
                    'a contract names an end that was not written',
                );
                assert.deepEqual(credits(account), []);
                assert.deepEqual(world.audited, []);
                if (way === 'switch') {
                    assert.equal(booking.pendingBundleVersionId, ARCHIVE_2.id);
                    await world.run(at('2027-02-01T00:30:00.000Z'));
                    endsAtTheDate(booking);
                    // Recorded once, as it ended: on the version it was moved to.
                    assert.deepEqual(ends(account), [[booking.id, THE_DATE.toISOString()]]);
                    assert.equal(
                        account.told.at(-1).content.bundleVersionId,
                        ARCHIVE_2_CALENDAR.id,
                    );
                }
            });
        }
    });
}

/** Ends the contract in force now, as an operator ends it while the subscription runs on. */
async function endedByTheOperator(account) {
    const running = await contractNow(account);
    await account.contracts.terminate(running.id, {
        tenantId: running.tenantId,
        effectiveUntil: new Date(),
        status: 'terminated',
    });
}

/** The orders `kinds` can come in. */
const ordersOf = (kinds) =>
    kinds.length <= 1
        ? [kinds]
        : kinds.flatMap((first) =>
              ordersOf(kinds.filter((kind) => kind !== first)).map((rest) => [first, ...rest]),
          );

/**
 * Where the runs of the date left the tenant: its plan, each booking's version
 * and the day it ends, and what it holds. The day, not the moment: a plan
 * change made after a contract that begins at its very moment takes effect
 * when the run makes it, and so ends an add-on then.
 */
const endStateOf = async (world) => ({
    plan: world.account.subscription.plan,
    bookings: world.account.bookings.map((one) => [
        one.id,
        one.bundleVersionId,
        one.canceledEffectiveAt?.toISOString().slice(0, 10) ?? null,
    ]),
    features: await world.features(at('2027-02-01T00:30:00.000Z')),
});

/**
 * t1 on Standard with Archive set to switch to version 2 (DMS, calendar) on
 * the date and DMS told that its version 1 moves to `dmsTo` (DMS, calendar)
 * then: on that date each holds the other whole with the plan.
 */
const twoHoldingEachOther = (t, dmsTo) =>
    aTenant(t, {
        way: 'switch',
        planVersion: STANDARD,
        to: ARCHIVE_2_CALENDAR,
        others: [ADD_ONS.dms],
        told: [retiredNoticeOf('booking-2', dmsTo, { from: ADD_ONS.dms, retirementId: 'bret-2' })],
    });

// @requirement SC-BUN-092 — A run on an add-on's date writes no first contract
describe('an add-on of a subscription that runs without a contract on the date', () => {
    const FAILED_ACTION = {
        switch: 'BUNDLE_VERSION_SWITCH_FAILED',
        move: 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED',
    };
    const contractsOf = (account) => account.contracts.list({ tenantId: 't1' });

    for (const way of ['switch', 'move']) {
        const what = way === 'switch' ? 'a switch the tenant took' : 'a retirement’s move';
        for (const [planVersion, otherwise] of [
            [STANDARD, 'moves it'],
            [BUSINESS, 'ends it, the plan holding the next version whole'],
        ]) {
            test(`${what} that otherwise ${otherwise} leaves it as it was, concludes and charges nothing, and says why once`, async (t) => {
                const { account, booking, run, charge, audited } = await aTenant(t, {
                    way,
                    planVersion,
                    contracted: false,
                });

                assert.deepEqual(await run(), madeNone(way, 1));
                assert.deepEqual(await run(at('2027-02-01T00:30:00.000Z')), madeNone(way, 1));
                rollIntoFebruary(account);
                await charge(at('2027-02-01T00:35:00.000Z'));

                leftAsItWas(way, booking);
                assert.deepEqual(await contractsOf(account), []);
                assert.deepEqual(account.entries(), []);
                assert.deepEqual(ends(account), []);
                assert.deepEqual(
                    audited.map((entry) => [entry.action, entry.changes.reason]),
                    [[FAILED_ACTION[way], 'no-contract']],
                );
            });
        }

        for (const [planVersion, otherwise] of [
            [STANDARD, 'moves it'],
            [BUSINESS, 'ends it'],
        ]) {
            for (const [when, moment] of [
                ['whenReadAgain', 'while the run makes it'],
                ['whenFrozen', 'as the run writes it'],
            ]) {
                test(`${what} that otherwise ${otherwise} is not made where its contract ends ${moment}`, async (t) => {
                    const { account, booking, run, audited } = await aTenant(t, {
                        way,
                        planVersion,
                        [when]: endedByTheOperator,
                    });
                    const charged = account.entries().length;

                    assert.deepEqual(await run(), madeNone(way, 1));

                    leftAsItWas(way, booking);
                    assert.deepEqual(
                        (await contractsOf(account)).map((contract) => contract.status),
                        ['terminated'],
                        'a contract was written',
                    );
                    assert.equal(account.entries().length, charged, 'something was charged');
                    assert.deepEqual(
                        audited.map((entry) => [entry.action, entry.changes.reason]),
                        [[FAILED_ACTION[way], 'no-contract']],
                    );
                });
            }
        }

        if (way === 'switch') {
            test(`${what}, its agreement recorded, is not made where its contract ends as the run writes it`, async (t) => {
                const { account, booking, run, audited } = await aTenant(t, {
                    way,
                    planVersion: STANDARD,
                    archive: {
                        pendingAgreement: {
                            termsVersion: '2026-12',
                            cancellationNoticeDays: 30,
                            agreedAt: JANUARY,
                        },
                    },
                    whenFrozen: endedByTheOperator,
                });

                assert.deepEqual(await run(), madeNone(way, 1));

                leftAsItWas(way, booking);
                assert.deepEqual(
                    (await contractsOf(account)).map((contract) => contract.status),
                    ['terminated'],
                    'a contract was written',
                );
                assert.deepEqual(
                    audited.map((entry) => [entry.action, entry.changes.reason]),
                    [[FAILED_ACTION[way], 'no-contract']],
                );
            });
        }

        test(`${what} is made by the run that comes once a contract is in force`, async (t) => {
            const { account, booking, run } = await aTenant(t, {
                way,
                planVersion: STANDARD,
                contracted: false,
            });
            await run();
            await account.contract({
                effectiveFrom: THE_DATE,
                lineItems: [
                    line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                    addOnLine(ADD_ONS.archive),
                ],
            });

            assert.deepEqual(await run(at('2027-02-01T00:30:00.000Z')), madeOne(way));

            assert.equal(booking.bundleVersionId, ARCHIVE_2.id);
        });

        test(`${what} is made in a trial, whose contract is written when it converts`, async (t) => {
            const { account, booking, run } = await aTenant(t, {
                way,
                planVersion: STANDARD,
                subscription: { status: 'TRIAL', trialEndsAt: MARCH },
            });

            assert.deepEqual(await run(), madeOne(way));

            assert.equal(booking.bundleVersionId, ARCHIVE_2.id);
            assert.deepEqual(await contractsOf(account), []);
        });
    }
});

// @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
describe('two add-ons moving on one date onto versions that hold each other with the plan', () => {
    for (const order of ordersOf(['switch', 'move'])) {
        test(`ends the dearer and moves the other, the tenant keeping every feature: the ${order.join(' run, then the ')} run`, async (t) => {
            // DMS's version 2 costs 15 a month, Archive's 12.
            const world = await twoHoldingEachOther(t, DMS_2);

            await world.runAll(order);

            const [archive, dms] = world.account.bookings;
            endsAtTheDate(dms);
            assert.equal(archive.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(archive), [null, null]);
            assert.deepEqual(await world.features(at('2027-02-01T00:30:00.000Z')), [
                'CALENDAR',
                'DMS',
                'EXPORT',
            ]);
        });

        test(`ends the older where both cost the same, and moves the other: the ${order.join(' run, then the ')} run`, async (t) => {
            // Both cost 12 a month; DMS was booked a month before Archive.
            const world = await twoHoldingEachOther(t, DMS_2_AT_TWELVE);
            const [archive, dms] = world.account.bookings;
            dms.startedAt = utc('2026-12-01');

            await world.runAll(order);

            endsAtTheDate(dms);
            assert.equal(archive.bundleVersionId, ARCHIVE_2_CALENDAR.id);
            assert.deepEqual(cancellationOf(archive), [null, null]);
            assert.deepEqual(await world.features(at('2027-02-01T00:30:00.000Z')), [
                'CALENDAR',
                'DMS',
                'EXPORT',
            ]);
        });
    }

    test('ends the cheaper where it gives the calendar up after the date, rather than the dearer it would hold', async (t) => {
        // Archive moves by the retirement of version 1 onto its version 2 with
        // the calendar, and switches on 1 March onto the one without it. DMS,
        // dearer, moves on the date by a retirement onto its version 2 with
        // the calendar: ended for Archive's calendar, DMS would leave the
        // tenant without one from March.
        const world = await aTenant(t, {
            way: 'move',
            to: ARCHIVE_2_CALENDAR,
            others: [ADD_ONS.dms],
            archive: { pendingBundleVersionId: ARCHIVE_2.id, pendingVersionEffectiveAt: MARCH },
            told: [
                retiredNoticeOf('booking-2', DMS_2, { from: ADD_ONS.dms, retirementId: 'bret-2' }),
            ],
        });

        await world.run();

        const [archive, dms] = world.account.bookings;
        endsAtTheDate(archive);
        assert.equal(dms.bundleVersionId, DMS_2.id);
        assert.deepEqual(cancellationOf(dms), [null, null]);
    });

    test('ends the dearer where both switch in the same run, the cheaper asked first', async (t) => {
        const world = await aTenant(t, {
            way: 'switch',
            planVersion: STANDARD,
            to: ARCHIVE_2_CALENDAR,
            others: [ADD_ONS.dms],
        });
        const [archive, dms] = world.account.bookings;
        Object.assign(dms, {
            pendingBundleVersionId: DMS_2.id,
            pendingVersionEffectiveAt: THE_DATE,
        });

        await world.run();

        endsAtTheDate(dms);
        assert.equal(archive.bundleVersionId, ARCHIVE_2_CALENDAR.id);
        assert.deepEqual(cancellationOf(archive), [null, null]);
    });
});

// @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
describe('the plan change, the add-on moves and the add-on switches of one date', () => {
    /** The end state each order of the three runs leaves, beside `other`, told the retirements `told`. */
    const statesOfEachOrder = async (t, other, told) => {
        const states = [];
        for (const order of ordersOf(['plan', 'move', 'switch'])) {
            t.mock.timers.reset();
            const world = await aTenant(t, {
                way: 'switch',
                planVersion: STANDARD,
                to: ARCHIVE_2_CALENDAR,
                others: [other],
                subscription: {
                    pendingPlan: 'BUSINESS',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: THE_DATE,
                    pendingChangeVersionId: 'pv-business',
                },
                told,
            });
            await world.runAll(order);
            states.push([order.join(', '), await endStateOf(world)]);
        }
        return states;
    };

    test('end in the same state in whichever order the runs come', async (t) => {
        // Standard changes to Business (DMS) on the date; Archive switches to
        // version 2 (DMS, calendar); Premium Allround, holding the calendar
        // today, moves by a retirement to its version 2 without it.
        const states = await statesOfEachOrder(t, ADD_ONS.premium, [
            retiredNoticeOf('booking-2', PREMIUM_2, {
                from: ADD_ONS.premium,
                retirementId: 'bret-2',
            }),
        ]);

        const expected = {
            plan: 'BUSINESS',
            bookings: [
                ['booking-1', ARCHIVE_2_CALENDAR.id, null],
                ['booking-2', PREMIUM_2.id, null],
            ],
            features: ['AUDIT', 'CALENDAR', 'DMS', 'EXPORT'],
        };
        for (const [order, state] of states) assert.deepEqual(state, expected, order);
    });

    test('end the dearer of two that hold each other with Business in whichever order the runs come', async (t) => {
        // Archive switches to version 2 (DMS, calendar) at 12 a month, DMS
        // moves by a retirement to version 2 (DMS, calendar) at 15.
        const states = await statesOfEachOrder(t, ADD_ONS.dms, [
            retiredNoticeOf('booking-2', DMS_2, { from: ADD_ONS.dms, retirementId: 'bret-2' }),
        ]);

        const expected = {
            plan: 'BUSINESS',
            bookings: [
                ['booking-1', ARCHIVE_2_CALENDAR.id, null],
                ['booking-2', ADD_ONS.dms.id, '2027-02-01'],
            ],
            features: ['CALENDAR', 'DMS', 'EXPORT'],
        };
        for (const [order, state] of states) assert.deepEqual(state, expected, order);
    });

    test('end the dearer of one that switches and one that stays, holding each other with Business, in whichever order the runs come', async (t) => {
        // Archive switches to version 2 (DMS, calendar) at 12 a month;
        // Calendar, at 20, has no step of its own. The change to Business
        // weighs both, and ends the dearer.
        const states = await statesOfEachOrder(t, CALENDAR_AT_TWENTY, []);

        const expected = {
            plan: 'BUSINESS',
            bookings: [
                ['booking-1', ARCHIVE_2_CALENDAR.id, null],
                ['booking-2', CALENDAR_AT_TWENTY.id, '2027-02-01'],
            ],
            features: ['CALENDAR', 'DMS', 'EXPORT'],
        };
        for (const [order, state] of states) assert.deepEqual(state, expected, order);
    });
});
