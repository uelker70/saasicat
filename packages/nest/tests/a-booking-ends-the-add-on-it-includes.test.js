// An add-on booked now ends each add-on running beside it that it holds whole
// — with the plan and the add-ons that stay — and that nothing held whole
// without it, and credits what is left of the period charged for that add-on
// on the invoice of the booking: the preview names each with its credit and
// what is left to pay, the route ends them at the moment the booking starts,
// the contract it re-freezes names each end, and the journal sets the credit
// against the booking's first charge. Undoing the cancellation of an add-on
// does the same, and charges nothing again, so the credit stands alone.
//
// Every case runs on a monthly STANDARD at 49 from 1 November 2026 (thirty
// days), with its add-ons booked and charged from that day; a booking on
// 16 November leaves 15 of the 30 days. The route, the preview, the contract
// freeze, the account and the end of a booking are the platform's own; the
// stores are kept in memory (`helpers/charge-journal.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled, subscriptionBundleGone } from '@saasicat/core';
import {
    AddOnsBesideAChangeService,
    CoveredAddOnEndService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { anAccount, invoiceAt, line, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    addOn,
    addOnHints,
    addOnLine,
    bookingStore,
    cancellationOf,
    contractFreezeOver,
    credits,
    endingIn,
    ends,
    entitlementsOf,
    refusedWith,
    transactionsOver,
    versionOf,
} from './helpers/covered-add-ons.js';
import { subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const BOOKING = utc('2026-11-16');

const plan = (id, name, monthlyNet, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas: {},
    features,
});
const PLANS = {
    STANDARD: plan('STANDARD', 'Standard', 49, []),
    STANDARD_PLUS: plan('STANDARD_PLUS', 'Standard Plus', 50, ['CALENDAR']),
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: Object.values(PLANS),
};
const PLAN_WORLD = {
    catalog: CATALOG,
    boundVersionOf: (subscription) =>
        boundPlanVersion(PLANS[subscription.plan], subscription.planVersion?.id),
};
/** Standard Plus holds its CALENDAR, Archive its DMS: only the two together hold it whole. */
const DMS_CALENDAR = addOn('bv-dms-calendar', 'DMS Calendar', ['DMS', 'CALENDAR'], 18);
/** Booked on day 15 of 30, charged one cent more, or one cent less, than DMS credits. */
const DMS_DEAR = addOn('bv-dms-dear', 'DMS Dear', ['DMS', 'AUDIT'], 15.02);
const DMS_CHEAP = addOn('bv-dms-cheap', 'DMS Cheap', ['DMS', 'AUDIT'], 14.98);
/** The export and signing: booked beside Archive, it holds Archive's export. */
const EXPORT_SIGN = addOn('bv-export-sign', 'Export Sign', ['ARCHIVE_EXPORT', 'SIGN'], 6);
/** DMS Dear's version 2, which a switch of it moves onto: without DMS, and with it. */
const DMS_DEAR_AUDIT_ONLY = addOn('bv-dms-dear-2', 'DMS Dear', ['AUDIT'], 15.02, {
    bundleId: 'b-bv-dms-dear',
    version: 2,
});
const DMS_DEAR_SIGNING = addOn('bv-dms-dear-2s', 'DMS Dear', ['DMS', 'AUDIT', 'SIGN'], 15.02, {
    bundleId: 'b-bv-dms-dear',
    version: 2,
});
const MORE = [
    DMS_CALENDAR,
    DMS_DEAR,
    DMS_CHEAP,
    EXPORT_SIGN,
    DMS_DEAR_AUDIT_ONLY,
    DMS_DEAR_SIGNING,
];
const versionIn = (id) => MORE.find((version) => version.id === id) ?? versionOf(id);

/**
 * A tenant on `planKey` in November with `addOns` booked and charged from the
 * 1st, and the add-on route around it at `now`. `store` configures the
 * booking store (`bookingStore`); `freeze.fails` fails that many contract
 * writes; `reading: false` leaves the add-on reading out of the route;
 * `journal: false` leaves the account out of it.
 */
async function aTenant(
    t,
    {
        planKey = 'STANDARD',
        addOns = [ADD_ONS.dms],
        subscription = {},
        now = BOOKING,
        store: storeOptions = {},
        freeze: freezeOptions = {},
        charged = true,
        reading = true,
        journal = true,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            plan: planKey,
            planVersion: { id: `pv-${planKey.toLowerCase()}`, planId: planKey },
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
                line('plan', planKey, PLANS[planKey].monthlyNet, {
                    sourceVersionId: `pv-${planKey.toLowerCase()}`,
                }),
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

    // Every write moves the clock on by a millisecond, as it does between two
    // statements, so a moment read after the booking is another moment.
    const store = bookingStore(account, { ...storeOptions, tick: () => t.mock.timers.tick(1) });
    const transactions = transactionsOver(account);
    const entitlements = entitlementsOf(account, PLAN_WORLD);
    const freeze = contractFreezeOver(account, store, entitlements, PLAN_WORLD, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const catalogs = givenPlanCatalogSource(CATALOG);
    // Reading a version takes a millisecond too, so the booking's moment is
    // read once, not again after the reads that precede the writes.
    const bundles = {
        async findVersionById(id) {
            t.mock.timers.tick(1);
            return versionIn(id);
        },
        findById: async () => ({ deletedAt: null }),
    };
    const addOnBookings = new AddOnsBesideAChangeService(
        store,
        bundles,
        journal ? account.service : null,
        catalogs,
        new CoveredAddOnEndService(transactions, store, account.notices),
        entitlements,
    );
    const service = new SubscriptionBundlesService(store, bundles, {}, null, null, catalogs);
    const previews = new SubscriptionBundlePreviewService(
        store,
        bundles,
        null,
        null,
        {},
        null,
        catalogs,
        reading ? addOnBookings : null,
    );
    // A reading, as a store hands one out, with the features of the version bound.
    const usage = {
        findForTenant: async () => ({
            ...account.subscription,
            planVersion: {
                ...account.subscription.planVersion,
                features: PLAN_WORLD.boundVersionOf(account.subscription).features,
            },
        }),
    };
    const route = subscriptionBundleRoutes({
        service,
        previewService: previews,
        subscriptionUsage: usage,
        tenantIdResolver: () => 't1',
        contractFreeze: freeze,
        charges: account.service,
        plansAhead: { of: async () => [] },
        addOnBookings: reading ? addOnBookings : null,
        bookings: store,
        transactions,
    });
    t.mock.timers.setTime(now.getTime());
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        account,
        store,
        transactions,
        preview: (version) => route.preview(request, { bundleVersionId: version.id }),
        book: (version, body = {}) => route.add(request, { bundleVersionId: version.id, ...body }),
        reactivate: (id, body) => route.reactivate(request, id, body),
        list: () => route.list(request),
    };
}

/** The booking of `version` in the account. */
const bookingOf = (account, version) =>
    account.bookings.find((one) => one.bundleVersionId === version.id);

/** The contract in force now, and its lines as `[kind, sourceKey]`. */
async function contractNow(account) {
    const contract = await account.contracts.findActiveByTenantId('t1', new Date());
    return { contract, lines: contract.lineItems.map((item) => [item.kind, item.sourceKey]) };
}

/**
 * That booking `version` wrote nothing: no booking of it, not even one ended
 * as it began, no add-on ended, no end recorded, the contract of November
 * still in force, and nothing charged or credited for it.
 */
async function assertNothingWritten(account, version) {
    assert.equal(bookingOf(account, version), undefined, 'the booking was written');
    assert.ok(
        account.bookings.every((one) => one.canceledAt === null),
        'an add-on ended, or a booking stands cancelled',
    );
    assert.deepEqual(ends(account), [], 'an end was recorded');
    const { contract } = await contractNow(account);
    assert.equal(contract.effectiveFrom.getTime(), NOVEMBER.getTime(), 'a contract was written');
    const rows = account.ledger.rows.length;
    await account.charge(new Date());
    assert.equal(account.ledger.rows.length, rows, 'something was charged or credited');
}

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('the preview of a booking names the add-ons it ends, and what each credits', () => {
    test('day 15 of 30: DMS ends with 7.50 credited, and 5.00 of the 12.50 is left to pay (Example L)', async (t) => {
        const { preview, account } = await aTenant(t);

        const quoted = await preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), [['DMS', 'Premium Allround', 7.5]]);
        assert.equal(quoted.addOnsEnding[0].subscriptionBundleId, account.bookings[0].id);
        assert.equal(quoted.addOnsEnding[0].endsAt.getTime(), BOOKING.getTime());
        assert.equal(quoted.proration.prorataDeltaNet, 12.5);
        assert.equal(quoted.dueNet, 5);
        assert.equal(quoted.creditToAccountNet, 0);
        assert.equal(quoted.creditCurrency, 'EUR');
        assert.deepEqual(quoted.addOnsOverlapping, []);
        assert.deepEqual(quoted.addOnsKeptForTheirQuota, []);
        assert.deepEqual(quoted.blockers, []);
        // DMS ends, so nothing of Premium is paid twice.
        assert.deepEqual(quoted.redundantFeatures, []);
        assert.deepEqual(
            quoted.warnings.map((warning) => [warning.code, warning.params]),
            [
                [
                    'ADD_ON_ENDS_WITH_BOOKING',
                    {
                        bundleName: 'DMS',
                        coveredBy: 'Premium Allround',
                        creditNet: '7.50',
                        currency: 'EUR',
                    },
                ],
            ],
        );
    });

    test('an add-on the booked one holds only together with the plan ends, named with both', async (t) => {
        const { preview } = await aTenant(t, {
            planKey: 'STANDARD_PLUS',
            addOns: [DMS_CALENDAR],
        });

        // Archive holds DMS, the plan CALENDAR — neither on its own all of it.
        const quoted = await preview(ADD_ONS.archive);

        assert.deepEqual(endingIn(quoted), [['DMS Calendar', 'Standard Plus, Archive', 9]]);
        assert.equal(quoted.dueNet, 0);
        assert.equal(quoted.creditToAccountNet, 3);
    });

    test('two add-ons end, each with its own credit, and together they pay the booking exactly', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dms, ADD_ONS.calendar] });

        const quoted = await preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), [
            ['DMS', 'Premium Allround', 7.5],
            ['Calendar', 'Premium Allround', 5],
        ]);
        assert.equal(quoted.dueNet, 0);
        assert.equal(quoted.creditToAccountNet, 0);
    });

    test('one cancelled for later ends now where the store can bring it forward, and one held by a minimum term too', async (t) => {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.dms, ADD_ONS.calendar] });
        const [dms, calendar] = tenant.account.bookings;
        Object.assign(dms, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });
        calendar.minimumTermEndsAt = utc('2027-11-01');

        const quoted = await tenant.preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), [
            ['DMS', 'Premium Allround', 7.5],
            ['Calendar', 'Premium Allround', 5],
        ]);
    });

    test('an add-on booked one cent dearer than the credit leaves 0.01 to pay; one cent cheaper credits 0.01', async (t) => {
        const { preview } = await aTenant(t);

        // DMS credits 7.50; the two are charged 7.51 and 7.49.
        const quotedDearer = await preview(DMS_DEAR);
        const quotedCheaper = await preview(DMS_CHEAP);

        assert.deepEqual([quotedDearer.dueNet, quotedDearer.creditToAccountNet], [0.01, 0]);
        assert.deepEqual([quotedCheaper.dueNet, quotedCheaper.creditToAccountNet], [0, 0.01]);
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('what a booking leaves running', () => {
    test('an add-on held whole itself is refused, and nothing ends that it would otherwise end (SC-BUN-075)', async (t) => {
        // A holds DMS; booked, DMS would hold A's DMS and B its ONLINE.
        const { preview, book, account } = await aTenant(t, { addOns: [ADD_ONS.a, ADD_ONS.b] });

        const quoted = await preview(ADD_ONS.dms);

        assert.deepEqual(
            quoted.blockers.map((blocker) => blocker.code),
            ['BUNDLE_ALREADY_COVERED'],
        );
        assert.deepEqual(endingIn(quoted), []);
        await assert.rejects(book(ADD_ONS.dms), refusedWith('BUNDLE_ALREADY_COVERED'));
        assert.deepEqual(account.bookings.map(cancellationOf), [
            [null, null],
            [null, null],
        ]);
        assert.deepEqual(ends(account), []);
    });

    test('an add-on the booked one holds only in part stays, and the overlap is a warning as before', async (t) => {
        const { preview, book, account } = await aTenant(t, { addOns: [ADD_ONS.archive] });

        const quoted = await preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(
            quoted.warnings.map((warning) => warning.code),
            ['REDUNDANT_FEATURES'],
        );
        await book(ADD_ONS.premium);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.archive)), [null, null]);
    });

    test('an add-on held whole before the booking, by another that stays, stays as it was', async (t) => {
        // DMS is held twice by Premium already; Archive is no occasion to end it.
        const { preview, book, account } = await aTenant(t, {
            addOns: [ADD_ONS.premium, ADD_ONS.dms],
        });

        const quoted = await preview(ADD_ONS.archive);

        assert.deepEqual(endingIn(quoted), []);
        await book(ADD_ONS.archive);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [null, null]);
        assert.deepEqual(ends(account), []);
    });

    /**
     * Archive and DMS Dear on Standard, DMS Dear switching on 1 December to
     * `later`: booking Export Sign holds Archive's export, DMS Dear its DMS.
     */
    async function besideDmsSwitching(t, later) {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.archive, DMS_DEAR] });
        Object.assign(bookingOf(tenant.account, DMS_DEAR), {
            pendingBundleVersionId: later.id,
            pendingVersionEffectiveAt: DECEMBER,
        });
        return tenant;
    }

    test('an add-on that gives DMS up later holds nothing of it: Archive, which the booking and it would hold, stays', async (t) => {
        const { preview, book, account } = await besideDmsSwitching(t, DMS_DEAR_AUDIT_ONLY);

        assert.deepEqual(endingIn(await preview(EXPORT_SIGN)), []);
        await book(EXPORT_SIGN);

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.archive)), [null, null]);
        assert.deepEqual(ends(account), []);
    });

    test('one that keeps DMS on the version it switches to holds it: Archive ends with the booking', async (t) => {
        const { preview, book, account } = await besideDmsSwitching(t, DMS_DEAR_SIGNING);

        assert.deepEqual(endingIn(await preview(EXPORT_SIGN)), [
            ['Archive', 'Export Sign, DMS Dear', 6],
        ]);
        await book(EXPORT_SIGN);

        assert.deepEqual(
            ends(account).map(([id]) => id),
            [bookingOf(account, ADD_ONS.archive).id],
        );
    });

    test('an add-on that adds to a quota never ends', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dmsPlus] });

        assert.deepEqual(endingIn(await preview(ADD_ONS.premium)), []);
    });

    test('one cancelled for later that the store cannot bring forward runs on, paid twice to its last day, and the booking goes through', async (t) => {
        const tenant = await aTenant(t, { store: { endNow: false } });
        const dms = tenant.account.bookings[0];
        Object.assign(dms, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });

        const quoted = await tenant.preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_OVERLAPS_UNTIL',
                { bundleName: 'DMS', coveredBy: 'Premium Allround', lastDay: '2026-11-30' },
            ],
        ]);
        assert.equal(quoted.dueNet, 12.5);
        await tenant.book(ADD_ONS.premium);
        assert.equal(dms.canceledEffectiveAt.getTime(), DECEMBER.getTime());
        await tenant.account.charge(new Date());
        assert.deepEqual(credits(tenant.account), []);
    });

    test('in a trial, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        const quoted = await preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), [['DMS', 'Premium Allround', 0]]);
        assert.equal(quoted.creditCurrency, null);
        assert.equal(quoted.dueNet, 0);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT',
                { bundleName: 'DMS', coveredBy: 'Premium Allround' },
            ],
        ]);
    });
    test('without the journal, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, { journal: false });

        const quoted = await preview(ADD_ONS.premium);

        assert.deepEqual(endingIn(quoted), [['DMS', 'Premium Allround', 0]]);
        assert.equal(quoted.creditCurrency, null);
        assert.equal(quoted.dueNet, 12.5);
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('the route ends the add-ons the booking holds whole at the moment it starts', () => {
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test('DMS ends, its end is recorded, the contract names it, and its rest is set off on one invoice (Example L)', async (t) => {
        const { book, account } = await aTenant(t);
        const dms = account.bookings[0];

        await book(ADD_ONS.premium);

        const premium = bookingOf(account, ADD_ONS.premium);
        assert.equal(premium.startedAt.getTime(), BOOKING.getTime());
        assert.deepEqual(cancellationOf(dms), [BOOKING, BOOKING], 'DMS did not end');
        assert.deepEqual(ends(account), [[dms.id, BOOKING.toISOString()]]);
        assert.equal(account.told[0].content.by.kind, 'booking');
        assert.equal(account.told[0].content.by.bundleKey, 'PREMIUM_ALLROUND');
        const { contract, lines } = await contractNow(account);
        assert.equal(contract.effectiveFrom.getTime(), BOOKING.getTime());
        assert.deepEqual(lines, [
            ['plan', 'STANDARD'],
            ['bundle', 'PREMIUM_ALLROUND'],
            ['discount', `covered-add-on:${dms.id}:${BOOKING.toISOString()}`],
        ]);
        assert.deepEqual(invoiceAt(account, contract, BOOKING), {
            charges: [
                ['bundleBooking', 'bundle', 12.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 5,
        });
    });

    // @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('the booking, the end of DMS and its record are written on the transaction that holds the lock, before it commits; the contract follows the commit', async (t) => {
        const { book, account, transactions } = await aTenant(t);
        const dms = account.bookings[0];
        const run = transactions.run;
        // What a conclusion waiting on the lock reads once the booking commits.
        let atTheCommit = null;
        transactions.run = (work) =>
            run(async (tx) => {
                const written = await work(tx);
                const { contract } = await contractNow(account);
                atTheCommit = {
                    booked: bookingOf(account, ADD_ONS.premium) !== undefined,
                    dms: cancellationOf(dms),
                    ends: ends(account),
                    contractFrom: contract.effectiveFrom,
                };
                return written;
            });

        await book(ADD_ONS.premium);

        assert.deepEqual(atTheCommit, {
            booked: true,
            dms: [BOOKING, BOOKING],
            ends: [[dms.id, BOOKING.toISOString()]],
            contractFrom: NOVEMBER,
        });
        const { contract } = await contractNow(account);
        assert.equal(contract.effectiveFrom.getTime(), BOOKING.getTime());
    });

    test('a page that showed the add-ons the booking ends books it', async (t) => {
        const { book, account } = await aTenant(t);

        await book(ADD_ONS.premium, { addOnsEnding: [account.bookings[0].id] });

        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKING, BOOKING]);
    });

    test('a page that showed other add-ons ending is refused, and nothing is written', async (t) => {
        const { book, account } = await aTenant(t);

        await assert.rejects(
            book(ADD_ONS.premium, { addOnsEnding: [] }),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );

        assert.equal(bookingOf(account, ADD_ONS.premium), undefined, 'Premium was booked');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(ends(account), []);
    });

    test('one cancelled for later is ended now, and credited', async (t) => {
        const tenant = await aTenant(t);
        const dms = tenant.account.bookings[0];
        Object.assign(dms, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });

        await tenant.book(ADD_ONS.premium);

        assert.deepEqual(cancellationOf(dms), [BOOKING, BOOKING]);
        await tenant.account.charge(new Date());
        assert.deepEqual(credits(tenant.account), [[dms.id, -7.5]]);
    });

    test('in a trial, DMS ends, nothing is recorded, and no contract is written', async (t) => {
        const { book, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await book(ADD_ONS.premium);

        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKING, BOOKING]);
        assert.deepEqual(ends(account), []);
        assert.equal(await account.contracts.findActiveByTenantId('t1', new Date()), null);
    });

    test('on a subscription cancelled to the end of the term, DMS ends and is credited, and the contract ends with it', async (t) => {
        const { book, account } = await aTenant(t, {
            subscription: { canceledAt: utc('2026-11-05'), canceledEffectiveAt: DECEMBER },
        });

        await book(ADD_ONS.premium);

        assert.deepEqual(cancellationOf(account.bookings[0]), [BOOKING, BOOKING]);
        const { contract } = await contractNow(account);
        assert.equal(contract.effectiveUntil.getTime(), DECEMBER.getTime());
        await account.charge(new Date());
        assert.deepEqual(credits(account), [[account.bookings[0].id, -7.5]]);
    });

    test('where the contract cannot be written, the journal writes it with the booking and the end, on one invoice', async (t) => {
        // The route's contract write fails; the journal's, after it, goes through.
        const { book, account } = await aTenant(t, { freeze: { fails: 1 } });
        const dms = account.bookings[0];

        await book(ADD_ONS.premium);

        assert.deepEqual(cancellationOf(dms), [BOOKING, BOOKING]);
        const { contract, lines } = await contractNow(account);
        assert.deepEqual(lines, [
            ['plan', 'STANDARD'],
            ['bundle', 'PREMIUM_ALLROUND'],
            ['discount', `covered-add-on:${dms.id}:${BOOKING.toISOString()}`],
        ]);
        assert.deepEqual(invoiceAt(account, contract, BOOKING), {
            charges: [
                ['bundleBooking', 'bundle', 12.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 5,
        });
    });

    test('a booking another request cancelled first is not written, ends nothing, and the caller is told to look again', async (t) => {
        const { book, account } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(book(ADD_ONS.premium), refusedWith('SUBSCRIPTION_CHANGED'));

        await assertNothingWritten(account, ADD_ONS.premium);
    });

    test('a booking another request removed is not written, ends nothing, and the caller is told to look again', async (t) => {
        const { book, account } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleGone } },
        });

        await assert.rejects(book(ADD_ONS.premium), refusedWith('SUBSCRIPTION_CHANGED'));

        await assertNothingWritten(account, ADD_ONS.premium);
    });

    test('a booking whose add-on a run moves onto another version as it is ended is not written, and the caller is told to look again', async (t) => {
        const tenant = await aTenant(t);
        const dms = tenant.account.bookings[0];
        const { store, transactions } = tenant;
        const cancel = store.cancel;
        // A run moves DMS, committed beside the booking's transaction, after
        // the lock read it running on its version and before its end.
        store.cancel = async (...args) => {
            await transactions.beside(async () =>
                Object.assign(dms, { bundleVersionId: 'bv-dms-2' }),
            );
            return cancel(...args);
        };

        await assert.rejects(tenant.book(ADD_ONS.premium), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(dms.bundleVersionId, 'bv-dms-2');
        await assertNothingWritten(tenant.account, ADD_ONS.premium);
    });

    test('a booking whose add-on another request moves onto another version once the lock read it, before its end, is not written, and the caller is told to look again', async (t) => {
        const tenant = await aTenant(t);
        const dms = tenant.account.bookings[0];
        const { store, transactions } = tenant;
        const add = store.add;
        // A version switch takes no lock: it commits beside the booking's
        // transaction, after the lock read DMS on its version and before its
        // end reads it again.
        store.add = async (...args) => {
            await transactions.beside(async () =>
                Object.assign(dms, { bundleVersionId: 'bv-dms-2' }),
            );
            return add(...args);
        };

        await assert.rejects(tenant.book(ADD_ONS.premium), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(dms.bundleVersionId, 'bv-dms-2');
        await assertNothingWritten(tenant.account, ADD_ONS.premium);
    });

    test('where the store fails on the second add-on, nothing is written, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { book, account } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });

        await assert.rejects(book(ADD_ONS.premium), (error) => error === down);

        await assertNothingWritten(account, ADD_ONS.premium);
    });

    test('a booking that could not end its add-ons is never charged, no contract the journal writes names it, and the add-on can be booked again', async (t) => {
        const down = new Error('the booking store is down');
        const fails = { 'booking-1': down };
        const { book, account } = await aTenant(t, { store: { fails } });
        await assert.rejects(book(ADD_ONS.premium), (error) => error === down);
        assert.equal(bookingOf(account, ADD_ONS.premium), undefined);

        // The journal, a minute later, finds nothing the contract misses.
        t.mock.timers.tick(60_000);
        await account.charge(new Date());
        const before = await contractNow(account);
        assert.equal(before.contract.effectiveFrom.getTime(), NOVEMBER.getTime());
        assert.deepEqual(before.lines, [
            ['plan', 'STANDARD'],
            ['bundle', 'DMS'],
        ]);

        // The store is back, and the tenant books the add-on again.
        delete fails['booking-1'];
        const again = await book(ADD_ONS.premium);

        assert.deepEqual(cancellationOf(account.bookings[0]), [again.startedAt, again.startedAt]);
        assert.deepEqual((await contractNow(account)).lines.slice(0, 2), [
            ['plan', 'STANDARD'],
            ['bundle', 'PREMIUM_ALLROUND'],
        ]);
        // Across the renewal, only the booking written is charged.
        await account.charge(utc('2026-12-15'));
        assert.deepEqual(
            account.bookings.map((one) => one.id),
            [account.bookings[0].id, again.id],
        );
        assert.ok(account.ledger.rows.some((row) => row.sourceRef === again.id));
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('undoing the cancellation of an add-on ends those it holds whole', () => {
    /**
     * Premium cancelled to 1 December beside DMS, both charged for November:
     * cancelled, Premium holds nothing DMS needs.
     */
    async function aTenantUndoing(t, options = {}) {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.premium, ADD_ONS.dms], ...options });
        const [premium, dms] = tenant.account.bookings;
        Object.assign(premium, { canceledAt: utc('2026-11-05'), canceledEffectiveAt: DECEMBER });
        return { ...tenant, premium, dms };
    }

    test('DMS ends, and its rest is credited alone: nothing is charged again', async (t) => {
        const { reactivate, account, premium, dms } = await aTenantUndoing(t);

        await reactivate(premium.id);

        assert.deepEqual(cancellationOf(premium), [null, null]);
        assert.deepEqual(cancellationOf(dms), [BOOKING, BOOKING]);
        assert.equal(account.told[0].content.by.kind, 'reactivation');
        const { contract } = await contractNow(account);
        assert.deepEqual(invoiceAt(account, contract, BOOKING), {
            charges: [['credit', 'bundle', -7.5]],
            totalNet: -7.5,
        });
    });

    test('where DMS cannot be ended, the cancellation of Premium stands as it was, never declared again, and DMS runs on', async (t) => {
        const down = new Error('the booking store is down');
        const { reactivate, account, store, premium, dms } = await aTenantUndoing(t, {
            store: { fails: { 'booking-2': down } },
        });

        await assert.rejects(reactivate(premium.id), (error) => error === down);

        assert.deepEqual(cancellationOf(premium), [utc('2026-11-05'), DECEMBER]);
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(store.writes, [], 'a cancellation was written');
        assert.deepEqual(ends(account), []);
    });

    test('where DMS moved meanwhile, the cancellation of Premium stands as it was, and the caller is told to look again', async (t) => {
        const { reactivate, account, store, premium, dms } = await aTenantUndoing(t, {
            store: { refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(reactivate(premium.id), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(premium), [utc('2026-11-05'), DECEMBER]);
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(store.writes, [], 'a cancellation was written');
        assert.deepEqual(ends(account), []);
    });

    test('the list says, beside the cancelled add-on, what undoing its cancellation ends and credits', async (t) => {
        const { list, premium, dms } = await aTenantUndoing(t);

        const rows = await list();

        const undoing = rows.find((row) => row.id === premium.id).reactivation;
        assert.deepEqual(endingIn(undoing), [['DMS', 'Premium Allround', 7.5]]);
        assert.equal(undoing.addOnsEnding[0].subscriptionBundleId, dms.id);
        // On the wire, as an offer states it: an ISO instant.
        assert.equal(typeof undoing.addOnsEnding[0].endsAt, 'string');
        assert.equal(undoing.dueNet, 0);
        assert.equal(undoing.creditToAccountNet, 7.5);
        assert.equal(undoing.creditCurrency, 'EUR');
        // A running add-on has no cancellation to undo.
        assert.equal(rows.find((row) => row.id === dms.id).reactivation, null);
    });

    test('a cancellation that has landed has nothing to undo, and says nothing', async (t) => {
        const { list, premium } = await aTenantUndoing(t);
        Object.assign(premium, { canceledEffectiveAt: utc('2026-11-10') });

        const rows = await list();

        assert.equal(rows.find((row) => row.id === premium.id).reactivation, null);
    });

    test('a page that showed the add-ons it ends undoes the cancellation', async (t) => {
        const { reactivate, premium, dms } = await aTenantUndoing(t);

        await reactivate(premium.id, { addOnsEnding: [dms.id] });

        assert.deepEqual(cancellationOf(premium), [null, null]);
        assert.deepEqual(cancellationOf(dms), [BOOKING, BOOKING]);
    });

    test('a page that showed other add-ons ending is refused, and nothing is written', async (t) => {
        const { reactivate, account, premium, dms } = await aTenantUndoing(t);

        await assert.rejects(
            reactivate(premium.id, { addOnsEnding: [] }),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );

        assert.deepEqual(cancellationOf(premium), [utc('2026-11-05'), DECEMBER]);
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(ends(account), []);
    });

    test('the booking of another subscription is not found, whatever add-ons the page names', async (t) => {
        const { reactivate, account, premium, dms } = await aTenantUndoing(t);
        Object.assign(premium, { subscriptionId: 'the-subscription-of-another-tenant' });

        // Weighed against this tenant's add-ons it would end DMS, and naming
        // none would then answer that the subscription changed.
        await assert.rejects(
            reactivate(premium.id, { addOnsEnding: [] }),
            refusedWith('SUBSCRIPTION_BUNDLE_NOT_FOUND'),
        );

        assert.deepEqual(cancellationOf(premium), [utc('2026-11-05'), DECEMBER]);
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(ends(account), []);
    });
});
