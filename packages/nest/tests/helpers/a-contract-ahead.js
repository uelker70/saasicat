// A tenant in its trial from 1 November 2026 that concludes an offer on the
// 10th for the 16th, when the trial ends: a contract that is concluded and has
// not begun, with the tenant's add-on routes and its account beside it. The
// offer, the contract, the booking under the lock, the end of a covered add-on
// and the journal are the platform's own; the stores are kept in memory, and a
// transaction that throws takes back what it wrote to any of them.

import { neverInForce } from '@saasicat/core';

import {
    AddOnsBesideAChangeService,
    BundleRetirementMoveService,
    BundleVersionSwitchRunService,
    BundleVersionSwitchService,
    ContractAheadService,
    CoveredAddOnEndService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { SubscriberService } from '../../dist/subscriber/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';

import { anAccount, utc } from './charge-journal.js';
import {
    CATALOG,
    PLAN,
    PLAN_VERSION,
    buildOfferService,
    fakeBundleRepo,
    fakePlanRepo,
    fakePromoCodes,
    fakePromotionRepo,
} from './checkout-catalogue.js';
import { fakeSubscriberRepo } from './conclusion.js';
import {
    ADD_ONS,
    bookingStore,
    contractFreezeOver,
    entitlementsOf,
    transactionsOver,
} from './covered-add-ons.js';
import { discountsOverAccount } from './discounts-as-charged.js';
import { bookingLockOver, subscriptionBundleRoutes } from './subscription-bundle-routes.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';
import { boundPlanVersion } from './subscription-fixtures.js';

export const TRIAL = utc('2026-11-01');
export const CONCLUDED = utc('2026-11-10');
export const BOOKED = utc('2026-11-12');
export const START = utc('2026-11-16');
export const DECEMBER = utc('2026-12-16');
export const JANUARY = utc('2027-01-16');
export const FEBRUARY = utc('2027-02-16');

const REQUEST = {
    user: { tenantId: 't1', sub: 'u1', role: 'TENANT_ADMIN', isTenantAdmin: true },
    headers: {},
};

/** STANDARD as the offer sells it (`PLAN_VERSION`): the dashboard, 49 a month, 490 a year. */
const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    tagline: '',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: PLAN_VERSION.quotas,
    features: PLAN_VERSION.features,
};

/** Each run undone where it throws, the contracts and the journal with the account (`transactionsOver`). */
export function transactionsWithContracts(account) {
    const overTheAccount = transactionsOver(account);
    return {
        get rolledBack() {
            return overTheAccount.rolledBack;
        },
        async run(work) {
            const before = new Map(account.contracts.byId);
            const charged = account.ledger.rows.length;
            try {
                return await overTheAccount.run(work);
            } catch (error) {
                account.contracts.byId.clear();
                for (const [id, contract] of before) account.contracts.byId.set(id, contract);
                account.ledger.rows.splice(charged);
                throw error;
            }
        },
    };
}

/**
 * The tenant on 12 November, its offer concluded two days before — or no offer,
 * with `offer: null`. `offer` is what it was made of; `versions` the add-ons in
 * the catalogue; `trial` fields of the subscription it starts with; `taxes` a
 * tax adapter, and `subscriber` details of the customer it decides for;
 * `vatRate()` the rate of the file as it stands; `until` an end the contract is
 * concluded with; `beforeTheOffer` sets the account up before it is concluded;
 * `names` is what features go by today (`namesWhere`).
 */
export async function aTenantWithAContractAhead(
    t,
    {
        offer = {},
        versions = Object.values(ADD_ONS),
        promotions = [],
        promoCodes,
        trial = {},
        taxes = null,
        subscriber = {},
        vatRate = () => CATALOG.vatRate,
        until = null,
        beforeTheOffer = async () => {},
        names = NAMES_AS_WRITTEN,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: TRIAL.getTime() });
    const frozen = [];
    const freezeOfJournal = {};
    const aheadOfJournal = {};
    const account = anAccount({
        subscription: {
            status: 'TRIAL',
            plan: 'STANDARD',
            planVersion: {
                id: PLAN_VERSION.id,
                planId: 'STANDARD',
                features: PLAN_VERSION.features,
            },
            startedAt: TRIAL,
            trialEndsAt: START,
            currentPeriodStart: null,
            currentPeriodEnd: null,
            billingAnchorDay: 16,
            ...trial,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
        contractsAhead: {
            keepInStep: (...args) => aheadOfJournal.contractsAhead.keepInStep(...args),
        },
    });
    const settings = {
        ...CATALOG,
        timeZone: 'UTC',
        tenantBilling: { cancellationNoticeDays: { monthly: 0, yearly: 0 } },
    };
    const catalogs = {
        ...givenPlanCatalogSource({ plans: [STANDARD] }),
        current: async () => ({
            ...settings,
            schemaVersion: 1,
            app: { name: 'Test App' },
            plans: [STANDARD],
            vatRate: vatRate(),
        }),
    };
    const world = {
        catalog: await catalogs.current(),
        boundVersionOf: (subscription) =>
            boundPlanVersion(STANDARD, subscription.planVersion?.id ?? PLAN_VERSION.id),
        names,
    };
    const store = Object.assign(bookingStore(account), {
        async moveToVersion(id, from, to) {
            const booking = account.bookings.find((one) => one.id === id);
            if (booking?.bundleVersionId !== from) return null;
            return { ...Object.assign(booking, { bundleVersionId: to }) };
        },
        scheduleVersion: async () => null,
        async unscheduleVersion(id, to) {
            const booking = account.bookings.find((one) => one.id === id);
            if (booking?.pendingBundleVersionId !== to) return null;
            return Object.assign(booking, {
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
            });
        },
        listScheduledVersionsDue: async (asOf) =>
            account.bookings
                .filter(
                    (one) => one.pendingVersionEffectiveAt <= asOf && one.pendingBundleVersionId,
                )
                .map((one) => ({ ...one })),
        listOfVersion: async (versionId) =>
            account.bookings
                .filter((one) => one.bundleVersionId === versionId)
                .map((one) => ({ ...one })),
    });
    const bundles = fakeBundleRepo(versions);
    const entitlements = entitlementsOf(account, world);
    const freeze = contractFreezeOver(account, store, entitlements, world);
    freezeOfJournal.freeze = {
        hasContractInForce: (...args) => freeze.hasContractInForce(...args),
        assertPartyFor: (...args) => freeze.assertPartyFor(...args),
        freezeOnPlanChange: (...args) => {
            frozen.push(args);
            return freeze.freezeOnPlanChange(...args);
        },
    };
    const customers = fakeSubscriberRepo(['t1']);
    customers.findCurrentVatIdCheck = async () => null;
    Object.assign(customers.rows[0], subscriber);
    const subscribers = new SubscriberService(customers, settings, taxes);
    const contracts = new SubscriptionContractService(
        account.contracts,
        subscribers,
        null,
        taxes,
        settings,
    );
    const transactions = transactionsWithContracts(account);

    const { service: offers } = buildOfferService({
        plans: fakePlanRepo({ versions: [PLAN_VERSION], plans: [PLAN] }),
        bundles,
        promotions: fakePromotionRepo(promotions),
        promoCodes: fakePromoCodes(promoCodes),
        contracts,
        taxes,
        transactions,
        subscribers,
        subscriptionUsage: { findForTenant: async () => account.subscription },
        bookings: store,
    });

    const usage = {
        findForTenant: async () => ({ ...account.subscription }),
        listByIds: async (ids) =>
            ids.includes(account.subscription.id)
                ? [{ tenantId: 't1', subscription: { ...account.subscription } }]
                : [],
    };
    const service = new SubscriptionBundlesService(store, bundles);
    const addOnBookings = new AddOnsBesideAChangeService(
        store,
        bundles,
        account.service,
        catalogs,
        new CoveredAddOnEndService(transactions, store, account.notices),
        entitlements,
        null,
    );
    const lock = bookingLockOver({
        subscriptionUsage: usage,
        bookings: store,
        contracts: account.contracts,
        transactions,
    });
    const contractsAhead = new ContractAheadService(
        contracts,
        catalogs,
        store,
        bundles,
        lock,
        entitlements,
        discountsOverAccount(contracts, account),
        account.notices,
    );
    aheadOfJournal.contractsAhead = contractsAhead;
    const routes = subscriptionBundleRoutes({
        service,
        previewService: new SubscriptionBundlePreviewService(
            store,
            bundles,
            null,
            null,
            {},
            settings,
            catalogs,
            addOnBookings,
            subscribers,
        ),
        subscriptionUsage: usage,
        tenantIdResolver: () => 't1',
        contractFreeze: freezeOfJournal.freeze,
        charges: account.service,
        plansAhead: { of: async () => [] },
        settings,
        addOnBookings,
        bookingLock: lock,
        contractsAhead,
    });

    const retirementMoves = new BundleRetirementMoveService(
        store,
        usage,
        account.notices,
        entitlements,
        null,
        freezeOfJournal.freeze,
        account.service,
    );

    const at = (moment) => t.mock.timers.setTime(moment.getTime());
    const all = () => account.contracts.list({ tenantId: 't1' });
    await beforeTheOffer({ account });
    if (offer) {
        at(CONCLUDED);
        const made = await offers.create({
            planKey: 'STANDARD',
            billingCycle: 'monthly',
            bundleVersionIds: [],
            ...offer,
        });
        await offers.conclude(made.id, {
            tenantId: 't1',
            effectiveFrom: START,
            effectiveUntil: until,
        });
    }
    at(BOOKED);
    return {
        account,
        store,
        contracts,
        contractsAhead,
        transactions,
        usage,
        entitlements,
        customers,
        /** What the platform froze from the catalogue: nothing, where a contract ahead is continued. */
        frozen,
        at,
        /** Every contract of the tenant. */
        all,
        /** The contracts that are in force on some day. */
        running: async () => (await all()).filter((contract) => !neverInForce(contract)),
        /** The one contract that is in force on some day. */
        async standing() {
            const [contract, ...others] = (await all()).filter((one) => !neverInForce(one));
            if (others.length > 0) throw new Error(`${others.length + 1} contracts run`);
            return contract;
        },
        book: (version, options = {}) =>
            routes.add(REQUEST, { bundleVersionId: version.id, minimumTermMonths: 0, ...options }),
        preview: (version, options = {}) =>
            routes.preview(REQUEST, { bundleVersionId: version.id, ...options }),
        cancel: (booking) => routes.cancel(REQUEST, booking.id, {}),
        reactivate: (booking) => routes.reactivate(REQUEST, booking.id, {}),
        list: () => routes.list(REQUEST),
        /** Takes `version` for `booking` at once, as an offer of a newer version is taken. */
        switchTo(booking, version) {
            const offerFor = async (_sub, { id, bundleVersionId }) => ({
                class: 'improvement',
                subscriptionBundleId: id,
                bound: { bundleVersionId },
                offered: { bundleVersionId: version.id },
                takesEffectAt: new Date().toISOString(),
            });
            const switches = new BundleVersionSwitchService(
                { offerFor },
                usage,
                store,
                entitlements,
                freezeOfJournal.freeze,
                account.service,
                settings,
                contractsAhead,
                retirementMoves,
            );
            return switches.take('t1', booking.id, version.id);
        },
        /**
         * Runs the switch `booking` has scheduled to `version` for `at`, as the
         * quarter-hourly step makes it on its date.
         */
        async switchOnItsDate(booking, version, at) {
            Object.assign(booking, {
                pendingBundleVersionId: version.id,
                pendingVersionEffectiveAt: at,
                pendingAgreement: null,
            });
            t.mock.timers.setTime(at.getTime());
            return new BundleVersionSwitchRunService(
                store,
                usage,
                entitlements,
                null,
                freezeOfJournal.freeze,
                account.service,
            ).switchDue(at);
        },
        /** Tells the tenant that `booking` moves off its version onto `replacement` on `on`. */
        tellsOfTheRetirement(booking, replacement, on) {
            account.toldOfAddOnRetirement(booking.id, {
                retired: booking.bundleVersionId,
                replacement: replacement.id,
                effectiveAt: on,
            });
            Object.assign(account.told.at(-1).content, {
                tenantId: 't1',
                subscriptionId: booking.subscriptionId,
            });
        },
        runsTheMoves: () => retirementMoves.moveDue(new Date()),
        /**
         * Runs the retirement `booking` was told of, off the version it is on
         * and onto `replacement` at `at`, as the quarter-hourly step makes it.
         */
        async retireOnItsDate(booking, replacement, at) {
            this.tellsOfTheRetirement(booking, replacement, at);
            t.mock.timers.setTime(at.getTime());
            return this.runsTheMoves();
        },
        /** The trial ends: the paid month opens, for the plan and every booking, and is charged. */
        async startsPaying(from = START, until = DECEMBER) {
            at(from);
            account.subscription.status = 'ACTIVE';
            return this.pays(from, until);
        },
        /** Moves the plan and every booking on to the period from `from`, and charges it. */
        async pays(from, until) {
            at(from);
            account.roll(from, until);
            for (const booking of account.bookings) {
                Object.assign(booking, { currentPeriodStart: from, currentPeriodEnd: until });
            }
            await account.charge(from);
        },
    };
}

/** The lines of `contract`, as `[kind, source, net]`, in their order. */
export const linesOf = (contract) =>
    contract.lineItems.map((line) => [line.kind, line.sourceKey, line.priceNet]);
