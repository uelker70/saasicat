// A tenant in its trial whose checkout offer is concluded for the day the trial
// ends, and two requests of it that each write that contract: two add-ons
// booked at once, or one booked while the offer is being concluded. Each
// contract written replaces the one before it whole, so the second has to
// read what the first wrote, or the first add-on is gone from the contract and
// never paid. Only a database shows that the second waits for the first's
// commit and reads it, so this runs over both shipped adapters against
// PostgreSQL in theirs.
//
// `installation` is what each of them hands in: the platform's `ports`, with
// the subscription `A_TRIAL` and the add-ons `ADD_ONS_ON_SALE` written to its
// database. The offers and the plans stay in memory.

import assert from 'node:assert/strict';

import { neverInForce } from '@saasicat/core';

import {
    BookingLock,
    ContractAheadService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { SubscriberService } from '../../dist/subscriber/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import {
    CATALOG as SOLD_FROM,
    PLAN,
    PLAN_VERSION,
    buildOfferService,
    fakeOfferRepo,
    fakePlanRepo,
} from './checkout-catalogue.js';
import { ADD_ONS } from './covered-add-ons.js';
import { discountsFromTheContract } from './discounts-as-charged.js';
import { NOTHING_CACHED, subscriptionBundleRoutes } from './subscription-bundle-routes.js';
import { CATALOG, SUBSCRIPTION, TENANT, V3 } from './subscription-return.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const DAY_MS = 86_400_000;
const REQUEST = { user: { tenantId: TENANT, sub: 'user-1' }, headers: {} };

/** The trial, five days before it ends, on the plan the offer sells: for a database to keep. */
export function aTrial() {
    const now = Date.now();
    return {
        id: SUBSCRIPTION,
        tenantId: TENANT,
        plan: V3.planId,
        billingCycle: 'MONTHLY',
        status: 'TRIAL',
        startedAt: new Date(now - 9 * DAY_MS),
        trialEndsAt: new Date(now + 5 * DAY_MS),
        planVersionId: V3.id,
    };
}

/** The two add-ons on sale, for a database to keep. */
export const ADD_ONS_ON_SALE = [ADD_ONS.dms, ADD_ONS.calendar].map(
    ({ id, bundleId, bundleKey, label, version, features, monthlyNet }) => ({
        bundle: { id: bundleId, bundleKey, label },
        version: {
            id,
            bundleId,
            version,
            features,
            monthlyNet,
            changeNote: 'On sale',
            publishedAt: new Date('2026-01-01T00:00:00.000Z'),
            validFrom: new Date('2026-01-01T00:00:00.000Z'),
        },
    }),
);

/** The add-on routes and the checkout of one installation; `over` replaces a port for one call. */
function theTenantsTabs({ ports, subscribers: customers }) {
    const settings = {
        ...CATALOG,
        ...SOLD_FROM,
        timeZone: 'UTC',
        tenantBilling: { cancellationNoticeDays: { monthly: 0, yearly: 0 } },
    };
    const subscribers = new SubscriberService(customers, settings);
    const contractsOver = (contracts) =>
        new SubscriptionContractService(contracts, subscribers, null, null, settings);
    const offers = fakeOfferRepo();

    function booking(over = {}) {
        const { bookings, bundles, contracts, transactions, notices, ...rest } = {
            ...ports,
            ...over,
        };
        const lock = new BookingLock(
            transactions,
            rest.lockedSubscriptions,
            bookings,
            NOTHING_CACHED,
            contracts,
        );
        const service = contractsOver(contracts);
        return subscriptionBundleRoutes({
            service: new SubscriptionBundlesService(bookings, bundles),
            previewService: {},
            subscriptionUsage: rest.subscriptions,
            tenantIdResolver: () => TENANT,
            contractFreeze: {
                writeContractDue: async () => false,
                hasContractInForce: async (tenantId, at) =>
                    (await contracts.findActiveByTenantId(tenantId, at)) !== null,
                assertPartyFor: async () => {},
                freezeOnPlanChange: async () => assert.fail('nothing is frozen from the catalogue'),
            },
            plansAhead: { of: async () => [] },
            settings,
            bookingLock: lock,
            contractsAhead: new ContractAheadService(
                service,
                givenPlanCatalogSource(settings),
                bookings,
                bundles,
                lock,
                NOTHING_CACHED,
                discountsFromTheContract(service),
                notices,
            ),
        });
    }

    /** The checkout over the ports; the offers it makes are shared between the tabs. */
    function checkout(over = {}) {
        const { lockedSubscriptions, subscriptions, contracts, ...rest } = { ...ports, ...over };
        return buildOfferService({
            repo: offers,
            plans: fakePlanRepo({
                versions: [{ ...PLAN_VERSION, id: V3.id, planId: V3.planId }],
                plans: [{ ...PLAN, planKey: V3.planId }],
            }),
            bundles: rest.bundles,
            contracts: contractsOver(contracts),
            transactions: rest.transactions,
            subscribers,
            subscriptionUsage: subscriptions,
            bookings: rest.bookings,
            subscriptionRows: lockedSubscriptions,
        }).service;
    }

    return {
        book: (version, over) => booking(over).add(REQUEST, { bundleVersionId: version.id }),
        /** An offer of the plan alone. */
        offered: () => checkout().create({ planKey: V3.planId, billingCycle: 'monthly' }),
        /** Concludes `offer` for the day the trial ends; refused, it stays open, as a database keeps it. */
        async conclude({ id }, over) {
            const { trialEndsAt } = await ports.subscriptions.findForTenant(TENANT);
            const open = offers.snapshot();
            try {
                const at = { tenantId: TENANT, effectiveFrom: trialEndsAt };
                return await checkout(over).conclude(id, at);
            } catch (error) {
                offers.restore(open);
                throw error;
            }
        },
    };
}

/** That one contract runs from the day the trial ends, and names the plan and `addOns`, each once. */
async function assertTheContractNames({ ports }, ...addOns) {
    const running = (await ports.contracts.list({ tenantId: TENANT })).filter(
        (contract) => contract.status === 'active' && !neverInForce(contract),
    );
    assert.equal(running.length, 1, `${running.length} contracts run`);
    assert.deepEqual(
        running[0].lineItems.map(({ kind, sourceVersionId }) => [kind, sourceVersionId]).sort(),
        [['plan', V3.id], ...addOns.map(({ id }) => ['bundle', id])].sort(),
    );
    const booked = await ports.bookings.listActiveBySubscription(SUBSCRIPTION);
    assert.deepEqual(
        booked.map(({ bundleVersionId }) => bundleVersionId).sort(),
        addOns.map(({ id }) => id).sort(),
    );
}

/** The value a followed call came to, or its refusal thrown. */
async function valueOf(call) {
    const { value, error } = await call.outcome;
    if (error) throw error;
    return value;
}

/**
 * Runs `first` until it is stopped at `stop`, inside the lock, starts `second`,
 * and lets `first` go on once `second` was seen to wait. Both have ended when
 * this answers, or throws: a transaction left open would hold up the next
 * test's empty database.
 */
async function secondWaitsForFirst(stop, first, second, what) {
    const earlier = followed(first());
    let later;
    try {
        await untilStopped(stop, earlier);
        later = followed(second());
        await assertWaits(later, what);
    } finally {
        stop.goOn();
        await earlier.outcome;
        await later?.outcome;
    }
    return { earlier, later };
}

/** Two add-ons booked at once: the second waits for the first, and the contract names both. */
export async function assertTwoBookingsAreBothNamed(installation) {
    const tabs = theTenantsTabs(installation);
    await tabs.conclude(await tabs.offered());
    const stopped = stoppedBefore(installation.ports.bookings, 'add');

    const { earlier, later } = await secondWaitsForFirst(
        stopped,
        () => tabs.book(ADD_ONS.dms, { bookings: stopped.port }),
        () => tabs.book(ADD_ONS.calendar),
        'the second booking',
    );

    await valueOf(earlier);
    await valueOf(later);
    await assertTheContractNames(installation, ADD_ONS.dms, ADD_ONS.calendar);
}

/** An add-on booked while the offer is concluded: it waits, and is written into that contract. */
export async function assertABookingWaitsForTheConclusion(installation) {
    const tabs = theTenantsTabs(installation);
    const offer = await tabs.offered();
    const stopped = stoppedBefore(installation.ports.contracts, 'create');

    const { earlier, later } = await secondWaitsForFirst(
        stopped,
        () => tabs.conclude(offer, { contracts: stopped.port }),
        () => tabs.book(ADD_ONS.dms),
        'the booking',
    );

    await valueOf(earlier);
    await valueOf(later);
    await assertTheContractNames(installation, ADD_ONS.dms);
}

/**
 * An offer concluded while an add-on is booked: it waits, is refused as
 * changed, since the customer agreed to a contract without the add-on, and
 * names it once concluded again.
 */
export async function assertAConclusionWaitsForTheBooking(installation) {
    const tabs = theTenantsTabs(installation);
    const offer = await tabs.offered();
    const stopped = stoppedBefore(installation.ports.bookings, 'add');

    const { earlier, later } = await secondWaitsForFirst(
        stopped,
        () => tabs.book(ADD_ONS.dms, { bookings: stopped.port }),
        () => tabs.conclude(offer),
        'the conclusion',
    );

    await valueOf(earlier);
    const { error } = await later.outcome;
    assert.equal(error?.response?.code, 'CHECKOUT_OFFER_CHANGED');
    await tabs.conclude(offer);
    await assertTheContractNames(installation, ADD_ONS.dms);
}
