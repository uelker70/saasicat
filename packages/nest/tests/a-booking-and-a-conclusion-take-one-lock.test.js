// A tenant in its trial books an add-on in one tab while it concludes a checkout
// offer in another. Both take the lock on its subscription — the booking to be
// written, the conclusion before it reads the add-ons running — so whichever
// asks second waits for the first to commit and reads what it wrote. A booking
// made first is seen by the conclusion, which is refused as changed and names
// the add-on once concluded again; a conclusion made first is read by the
// booking, which is decided again on the subscription the conclusion left.
//
// The lock is the test's own (`rowLocks`): one holder per tenant, let go when
// its transaction ends, as `SELECT … FOR NO KEY UPDATE` holds a row. Each race
// holds the first party inside the lock, checks that the second asked for it
// before the first let go, and then what the second read and answered. The offer
// service, the booking route and the lock are the platform's own; the stores
// are kept in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    AddOnsBesideAChangeService,
    BOOKING_ATTEMPTS,
    BookingLock,
    OnboardingAddOnsService,
    SubscriptionBundlesService,
} from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';

import {
    CATALOG as OFFER_CATALOG,
    PLAN,
    PLAN_VERSION,
    buildOfferService,
    fakeBundleRepo,
    fakeOfferRepo,
    fakePlanRepo,
} from './helpers/checkout-catalogue.js';
import { anAccount, utc } from './helpers/charge-journal.js';
import { fakeSubscriberRepo } from './helpers/conclusion.js';
import { ADD_ONS, addOn, bookingStore } from './helpers/covered-add-ons.js';
import { NOTHING_CACHED, subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';

const TRIAL = utc('2026-11-01');
const CONCLUDED = utc('2026-11-16');
const MONTH_END = utc('2026-12-16');

/** The trial's plan version, which holds nothing an add-on adds. */
const TRIAL_VERSION = { id: 'pv-basic', planId: 'BASIC' };
/** What each plan version grants: the offer's STANDARD holds the dashboard. */
const FEATURES_OF = { [TRIAL_VERSION.id]: [], [PLAN_VERSION.id]: PLAN_VERSION.features };
/** An add-on of the dashboard alone: the offer's plan holds it whole. */
const DASHBOARD = addOn('bv-dashboard', 'Dashboard', ['DASHBOARD'], 7);

/**
 * A lock on each tenant's subscription row: one holder at a time, let go when
 * the holder's transaction ends. `events` names who asked, who holds and who
 * let go, in order; `pauseInside(who)` holds `who` the next time it gets the
 * lock, until the pause is let go.
 */
function rowLocks() {
    const holders = new Map();
    const pauses = new Map();
    const events = [];
    return {
        events,
        pauseInside(who) {
            let reached;
            let resume;
            const pause = {
                reached: new Promise((resolve) => (reached = resolve)),
                resumed: new Promise((resolve) => (resume = resolve)),
            };
            pause.arrive = reached;
            pause.letGo = resume;
            pauses.set(who, pause);
            return pause;
        },
        async take(tenantId, tx) {
            events.push(['asks', tx.who, tenantId]);
            while (holders.has(tenantId) && holders.get(tenantId).tx !== tx) {
                await holders.get(tenantId).gone;
            }
            let free;
            const gone = new Promise((resolve) => (free = resolve));
            holders.set(tenantId, { tx, gone, free });
            events.push(['holds', tx.who, tenantId]);
            const pause = pauses.get(tx.who);
            if (pause) {
                pauses.delete(tx.who);
                pause.arrive();
                await pause.resumed;
            }
        },
        letGo(tx) {
            for (const [tenantId, holder] of holders) {
                if (holder.tx !== tx) continue;
                holders.delete(tenantId);
                events.push(['lets go', tx.who, tenantId]);
                holder.free();
            }
        },
    };
}

/** A runner whose transactions are `who`'s, and let go of the locks they took when they end. */
const runnerOf = (locks, who, onThrow = () => {}) => ({
    async run(work) {
        const tx = { who };
        try {
            return await work(tx);
        } catch (error) {
            onThrow();
            throw error;
        } finally {
            locks.letGo(tx);
        }
    },
});

/** The position of the first event `[what, who]`, or -1. */
const when = (events, what, who) => events.findIndex(([w, by]) => w === what && by === who);

/** Waits until `who` has asked for the lock, or `settled` has settled — whichever comes first. */
async function untilAsked(locks, who, settled) {
    let done = false;
    settled.then(
        () => (done = true),
        () => (done = true),
    );
    for (let turn = 0; turn < 1000 && !done && when(locks.events, 'asks', who) < 0; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** Waits a thousand turns of the event loop for `promise` to settle, and no longer. */
async function untilSettled(promise) {
    let done = false;
    promise.then(
        () => (done = true),
        () => (done = true),
    );
    for (let turn = 0; turn < 1000 && !done; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** That `second` asked for the lock before `first` let go of it, and held it only after. */
function assertWaited(locks, second, first) {
    const asked = when(locks.events, 'asks', second);
    const letGo = when(locks.events, 'lets go', first);
    assert.ok(
        asked >= 0 && asked < letGo,
        `the ${second} did not ask for the lock while the ${first} held it: ${JSON.stringify(locks.events)}`,
    );
    assert.ok(
        when(locks.events, 'holds', second) > letGo,
        `the ${second} held the lock before the ${first} let go: ${JSON.stringify(locks.events)}`,
    );
}

/**
 * A tenant in its trial on BASIC until 16 November, with an offer of STANDARD
 * to conclude there and the add-on route to book in the other tab, both over
 * one account and one lock. `within` starts the paid month on STANDARD.
 * `cancelled` is an add-on booked in the trial whose cancellation lands after
 * the paid month.
 */
function aTenantInTwoTabs(t, { cancelled = null } = {}) {
    t.mock.timers.enable({ apis: ['Date'], now: CONCLUDED.getTime() });
    const account = anAccount({
        subscription: {
            status: 'TRIAL',
            plan: 'BASIC',
            planVersion: TRIAL_VERSION,
            startedAt: TRIAL,
            trialEndsAt: CONCLUDED,
            currentPeriodStart: TRIAL,
            currentPeriodEnd: CONCLUDED,
            billingAnchorDay: 16,
        },
    });
    if (cancelled) {
        account.book({
            bundleVersionId: cancelled.id,
            startedAt: TRIAL,
            currentPeriodStart: TRIAL,
            currentPeriodEnd: CONCLUDED,
            createdAt: TRIAL,
            canceledAt: TRIAL,
            canceledEffectiveAt: MONTH_END,
        });
    }
    const store = bookingStore(account);
    const locks = rowLocks();
    const read = () => structuredClone(account.subscription);
    const subscriptionRows = {
        findByTenantId: async (tenantId) => (tenantId === 't1' ? read() : null),
        async findByTenantIdLocked(tenantId, tx) {
            await locks.take(tenantId, tx);
            return tenantId === 't1' ? read() : null;
        },
    };
    const bundles = fakeBundleRepo([...Object.values(ADD_ONS), DASHBOARD]);

    const subscribers = new SubscriberService(fakeSubscriberRepo(['t1']), OFFER_CATALOG);
    const offers = fakeOfferRepo();
    let saved = null;
    // A conclusion that throws puts its consume back, as a database rolls it back.
    const conclusions = runnerOf(locks, 'conclusion', () => offers.restore(saved));
    const { service: offerService } = buildOfferService({
        repo: offers,
        plans: fakePlanRepo({ versions: [PLAN_VERSION], plans: [PLAN] }),
        bundles,
        contracts: new SubscriptionContractService(account.contracts, subscribers),
        transactions: {
            run(work) {
                saved = offers.snapshot();
                return conclusions.run(work);
            },
        },
        subscribers,
        subscriptionUsage: {
            findForTenant: async (tenantId) => (tenantId === 't1' ? read() : null),
        },
        bookings: store,
        subscriptionRows,
    });
    const offer = offerService.create({ planKey: 'STANDARD', billingCycle: 'monthly' });
    async function startThePaidMonth() {
        Object.assign(account.subscription, {
            status: 'ACTIVE',
            plan: 'STANDARD',
            planVersion: { id: PLAN_VERSION.id, planId: 'STANDARD' },
            trialEndsAt: null,
            currentPeriodStart: CONCLUDED,
            currentPeriodEnd: MONTH_END,
        });
    }
    /** Concludes the offer of STANDARD, starting the paid month in `within`. */
    const conclude = async () =>
        offerService.conclude(
            (await offer).id,
            { tenantId: 't1', effectiveFrom: CONCLUDED },
            startThePaidMonth,
        );

    const refrozen = [];
    const bookingService = new SubscriptionBundlesService(store, bundles, {}, null, null, null);
    const usage = {
        findForTenant: async () => {
            const sub = read();
            return {
                ...sub,
                planVersion: { ...sub.planVersion, features: FEATURES_OF[sub.planVersion.id] },
            };
        },
    };
    const route = subscriptionBundleRoutes({
        service: bookingService,
        previewService: {},
        subscriptionUsage: usage,
        tenantIdResolver: () => 't1',
        contractFreeze: {
            hasContractInForce: async (tenantId, at) =>
                (await account.contracts.findActiveByTenantId(tenantId, at)) !== null,
            assertPartyFor: async () => {},
            freezeOnPlanChange: async (tenantId) => refrozen.push(tenantId),
        },
        plansAhead: { of: async () => [] },
        bookingLock: new BookingLock(
            runnerOf(locks, 'booking'),
            subscriptionRows,
            store,
            NOTHING_CACHED,
        ),
    });
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    const book = (version) => route.add(request, { bundleVersionId: version.id });
    /** Undoes the cancellation of the add-on booked cancelled. */
    const reactivate = () => route.reactivate(request, account.bookings[0].id, {});
    // A third tab finishes onboarding: its activation kept the trial on
    // BASIC, and books the add-ons chosen with it.
    const onboarding = new OnboardingAddOnsService(
        new BookingLock(runnerOf(locks, 'onboarding'), subscriptionRows, store, NOTHING_CACHED),
        usage,
        new AddOnsBesideAChangeService(store, bundles),
        bookingService,
    );
    const activated = read();
    const onboard = (version) =>
        onboarding.book(
            {
                tenantId: 't1',
                before: activated,
                plan: 'BASIC',
                billingCycle: 'MONTHLY',
                period: null,
                at: CONCLUDED,
                zone: 'UTC',
            },
            [version.id],
        );
    return { account, locks, conclude, book, reactivate, refrozen, onboard };
}

/** The add-on lines of the contract in force now, by version. */
async function addOnLinesNow(account) {
    const contract = await account.contracts.findActiveByTenantId('t1', new Date());
    return contract.lineItems
        .filter((item) => item.kind === 'bundle')
        .map((item) => item.sourceVersionId);
}

/**
 * Runs `first` held inside the lock, then `second` until it asks for it, then
 * lets `first` go. A `first` that never takes the lock runs to its end before
 * `second` starts.
 */
async function race(locks, first, second) {
    const pause = locks.pauseInside(first.who);
    const firstDone = first.run();
    await Promise.race([pause.reached, firstDone.catch(() => {})]);
    const secondDone = second.run();
    await untilAsked(locks, second.who, secondDone);
    pause.letGo();
    return Promise.allSettled([firstDone, secondDone]);
}

// @requirement SC-BUN-086 — One tenant's bookings, onboarding choice and offer conclusion are decided in turn
describe('a booking and a conclusion for one tenant, one after the other', () => {
    test('a conclusion that asks while a booking holds the lock reads the booking, is refused as changed, and writes nothing', async (t) => {
        const { account, locks, conclude, book } = aTenantInTwoTabs(t);

        const [booked, concluded] = await race(
            locks,
            { who: 'booking', run: () => book(ADD_ONS.calendar) },
            { who: 'conclusion', run: conclude },
        );

        assertWaited(locks, 'conclusion', 'booking');
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.equal(concluded.status, 'rejected', 'the conclusion did not see the booking');
        assert.equal(concluded.reason.getResponse().code, 'CHECKOUT_OFFER_CHANGED');
        assert.equal(await account.contracts.findActiveByTenantId('t1', new Date()), null);
        assert.equal(account.subscription.status, 'TRIAL');
    });

    test('concluded again, the contract names the add-on booked meanwhile', async (t) => {
        const { account, locks, conclude, book } = aTenantInTwoTabs(t);
        await race(
            locks,
            { who: 'booking', run: () => book(ADD_ONS.calendar) },
            { who: 'conclusion', run: conclude },
        );

        await conclude();

        assert.deepEqual(await addOnLinesNow(account), [ADD_ONS.calendar.id]);
    });

    test('a booking that asks while a conclusion holds the lock reads the plan it concluded, and is refused where that plan holds the add-on', async (t) => {
        const { account, locks, conclude, book } = aTenantInTwoTabs(t);

        const [concluded, booked] = await race(
            locks,
            { who: 'conclusion', run: conclude },
            { who: 'booking', run: () => book(DASHBOARD) },
        );

        assertWaited(locks, 'booking', 'conclusion');
        assert.equal(concluded.status, 'fulfilled', String(concluded.reason));
        assert.equal(
            booked.status,
            'rejected',
            'the booking was written beside the plan that holds it',
        );
        assert.equal(booked.reason.getStatus(), 422);
        assert.equal(booked.reason.getResponse().code, 'BUNDLE_ALREADY_COVERED');
        assert.deepEqual(account.bookings, []);
    });

    test('a booking that asks while a conclusion holds the lock, of an add-on the plan does not hold, is written and re-freezes the contract concluded', async (t) => {
        const { account, locks, conclude, book, refrozen } = aTenantInTwoTabs(t);

        const [concluded, booked] = await race(
            locks,
            { who: 'conclusion', run: conclude },
            { who: 'booking', run: () => book(ADD_ONS.calendar) },
        );

        assertWaited(locks, 'booking', 'conclusion');
        assert.equal(concluded.status, 'fulfilled', String(concluded.reason));
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.deepEqual(
            account.bookings.map((one) => one.bundleVersionId),
            [ADD_ONS.calendar.id],
        );
        // The contract concluded before the booking does not name it; the
        // booking, decided again beside it, re-freezes it so that it does.
        assert.deepEqual(await addOnLinesNow(account), []);
        assert.deepEqual(refrozen, ['t1']);
    });
});

// @requirement SC-BUN-086 — One tenant's bookings, onboarding choice and offer conclusion are decided in turn
describe('the add-ons chosen at onboarding, and a booking or a conclusion in another tab', () => {
    test('a conclusion that asks while onboarding books holds the lock reads the add-on, is refused as changed, and writes nothing', async (t) => {
        const { account, locks, conclude, onboard } = aTenantInTwoTabs(t);

        const [onboarded, concluded] = await race(
            locks,
            { who: 'onboarding', run: () => onboard(ADD_ONS.calendar) },
            { who: 'conclusion', run: conclude },
        );

        assertWaited(locks, 'conclusion', 'onboarding');
        assert.deepEqual(onboarded.value, { bundlesAdded: 1, warnings: [] });
        assert.equal(concluded.status, 'rejected', 'the conclusion did not see the add-on');
        assert.equal(concluded.reason.getResponse().code, 'CHECKOUT_OFFER_CHANGED');
        assert.equal(await account.contracts.findActiveByTenantId('t1', new Date()), null);
    });

    test('onboarding that asks while a booking holds the lock reads it, and does not book the add-on twice', async (t) => {
        const { account, locks, book, onboard } = aTenantInTwoTabs(t);

        const [booked, onboarded] = await race(
            locks,
            { who: 'booking', run: () => book(ADD_ONS.calendar) },
            { who: 'onboarding', run: () => onboard(ADD_ONS.calendar) },
        );

        assertWaited(locks, 'onboarding', 'booking');
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.equal(onboarded.value.bundlesAdded, 0);
        assert.match(onboarded.value.warnings[0], /has already actively booked this bundle/);
        assert.deepEqual(
            account.bookings.map((one) => one.bundleVersionId),
            [ADD_ONS.calendar.id],
        );
    });

    test('onboarding that asks while a conclusion holds the lock reads the subscription it left, and books nothing', async (t) => {
        const { account, locks, conclude, onboard } = aTenantInTwoTabs(t);

        const [concluded, onboarded] = await race(
            locks,
            { who: 'conclusion', run: conclude },
            { who: 'onboarding', run: () => onboard(ADD_ONS.calendar) },
        );

        assertWaited(locks, 'onboarding', 'conclusion');
        assert.equal(concluded.status, 'fulfilled', String(concluded.reason));
        assert.equal(onboarded.value.bundlesAdded, 0);
        assert.match(onboarded.value.warnings[0], /This subscription changed/);
        assert.deepEqual(account.bookings, []);
    });
});

// @requirement SC-BUN-086 — One tenant's bookings, onboarding choice and offer conclusion are decided in turn
describe('undoing a cancellation and a conclusion for one tenant, one after the other', () => {
    test('undoing a cancellation that asks while a conclusion holds the lock reads the contract concluded, and re-freezes it', async (t) => {
        const { account, locks, conclude, reactivate, refrozen } = aTenantInTwoTabs(t, {
            cancelled: ADD_ONS.calendar,
        });

        const [concluded, undone] = await race(
            locks,
            { who: 'conclusion', run: conclude },
            { who: 'booking', run: reactivate },
        );

        assertWaited(locks, 'booking', 'conclusion');
        assert.equal(concluded.status, 'fulfilled', String(concluded.reason));
        assert.equal(undone.status, 'fulfilled', String(undone.reason));
        assert.equal(account.bookings[0].canceledAt, null);
        // Decided on the trial, the cancellation undone would re-freeze no
        // contract; decided again beside the one concluded, it does.
        assert.deepEqual(refrozen, ['t1']);
    });

    test('a conclusion that asks while a cancellation is being undone waits for it, and names the add-on running on', async (t) => {
        const { account, locks, conclude, reactivate } = aTenantInTwoTabs(t, {
            cancelled: ADD_ONS.calendar,
        });

        const [undone, concluded] = await race(
            locks,
            { who: 'booking', run: reactivate },
            { who: 'conclusion', run: conclude },
        );

        assertWaited(locks, 'conclusion', 'booking');
        assert.equal(undone.status, 'fulfilled', String(undone.reason));
        assert.equal(concluded.status, 'fulfilled', String(concluded.reason));
        assert.equal(account.bookings[0].canceledAt, null);
        assert.deepEqual(await addOnLinesNow(account), [ADD_ONS.calendar.id]);
    });
});

/** A lock over subscriptions read from `rows`, on a runner of `locks`, with no bookings running. */
function aLockOver(locks, rows, who = 'booking') {
    const subscriptions = {
        findByTenantId: async (tenantId) => structuredClone(rows[tenantId] ?? null),
        async findByTenantIdLocked(tenantId, tx) {
            await locks.take(tenantId, tx);
            return structuredClone(rows[tenantId] ?? null);
        },
    };
    const bookings = { listActiveBySubscription: async () => [] };
    return new BookingLock(runnerOf(locks, who), subscriptions, bookings, NOTHING_CACHED);
}

// @requirement SC-BUN-086 — One tenant's bookings, onboarding choice and offer conclusion are decided in turn
describe('the lock a booking is written under', () => {
    test('is the tenant’s own: a booking of another tenant does not wait for it', async () => {
        const locks = rowLocks();
        const rows = {
            t1: { id: 'sub-1', status: 'ACTIVE' },
            t2: { id: 'sub-2', status: 'ACTIVE' },
        };
        const first = aLockOver(locks, rows, 'booking of t1');
        const second = aLockOver(locks, rows, 'booking of t2');
        const pause = locks.pauseInside('booking of t1');

        const firstDone = first.book(
            't1',
            async () => 'decided',
            async () => 'written',
        );
        await Promise.race([pause.reached, firstDone]);
        const secondDone = second.book(
            't2',
            async () => 'decided',
            async () => 'written',
        );
        await untilSettled(secondDone);
        pause.letGo();
        const [, written] = await Promise.all([firstDone, secondDone]);

        assert.equal(written.written, 'written');
        assert.ok(
            when(locks.events, 'holds', 'booking of t2') <
                when(locks.events, 'lets go', 'booking of t1'),
            `the other tenant waited: ${JSON.stringify(locks.events)}`,
        );
    });

    test(`writes nothing where the subscription moves before each of ${BOOKING_ATTEMPTS} attempts, and says it changed`, async () => {
        const locks = rowLocks();
        const rows = { t1: { id: 'sub-1', status: 'TRIAL', moves: 0 } };
        const lock = aLockOver(locks, rows);
        const written = [];
        let decided = 0;

        await assert.rejects(
            lock.book(
                't1',
                async () => {
                    decided += 1;
                    // Another request moves the subscription after this decision read it.
                    rows.t1.moves += 1;
                },
                async () => written.push('written'),
            ),
            (error) =>
                error.getStatus() === 409 && error.getResponse().code === 'SUBSCRIPTION_CHANGED',
        );
        assert.equal(decided, BOOKING_ATTEMPTS);
        assert.deepEqual(written, []);
    });

    test('decides again where only the window the booking is priced from rolled', async () => {
        const locks = rowLocks();
        const march = { billingCycle: 'MONTHLY', currentPeriodEnd: new Date('2026-04-01') };
        const april = { billingCycle: 'MONTHLY', currentPeriodEnd: new Date('2026-05-01') };
        const rows = { t1: { id: 'sub-1', status: 'ACTIVE', billingWindow: march } };
        const lock = aLockOver(locks, rows);
        const pricedFrom = [];

        const { written } = await lock.book(
            't1',
            async () => {
                pricedFrom.push(rows.t1.billingWindow);
                // The renewal rolls the period after this decision read it.
                if (pricedFrom.length === 1) rows.t1.billingWindow = april;
                return rows.t1.billingWindow;
            },
            async (window) => window,
        );

        assert.deepEqual(pricedFrom, [march, april]);
        assert.equal(written, april);
    });

    test('decides again where the subscription moved once, and writes what the second decision read', async () => {
        const locks = rowLocks();
        const rows = { t1: { id: 'sub-1', status: 'TRIAL' } };
        const lock = aLockOver(locks, rows);
        const seen = [];

        const { written } = await lock.book(
            't1',
            async () => {
                seen.push(rows.t1.status);
                if (seen.length === 1) rows.t1.status = 'ACTIVE';
                return rows.t1.status;
            },
            async (status) => `written on ${status}`,
        );

        assert.deepEqual(seen, ['TRIAL', 'ACTIVE']);
        assert.equal(written, 'written on ACTIVE');
    });
});
