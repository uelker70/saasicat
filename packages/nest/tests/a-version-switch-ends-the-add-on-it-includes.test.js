// A switch to another version of the plan made now ends the add-ons running
// beside it that the version it binds includes whole, and credits what is
// left of the period charged for them on the invoice of the switch — whether
// the subscriber takes a newer version of their plan, or moves to the
// replacement of a retired one before its date. The offer and the retirement
// card name each add-on that ends with its credit, what is left to pay, and
// what goes to the account; the switch ends them at the moment it binds the
// version, the contract it writes names each end, and the journal sets the
// credit against the charge.
//
// Every monthly case runs on STANDARD version 1 at 49 from 1 November 2026
// (thirty days), with its add-ons booked and charged from that day; a switch
// on 16 November leaves 15 of the 30 days. The services, the contract freeze,
// the account and the end of a booking are the platform's own; the stores are
// kept in memory (`helpers/charge-journal.js`, `helpers/covered-add-ons.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled, subscriptionBundleGone } from '@saasicat/core';
import {
    AddOnsBesideAChangeService,
    CoveredAddOnEndService,
    RetirementSwitchService,
    VersionOfferService,
    VersionSwitchService,
    computeNextPeriod,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { anAccount, invoiceAt, line, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    addOnLine,
    bookingStore,
    cancellationOf,
    contractFreezeOver,
    credits,
    decidedWhile,
    ends,
    entitlementsOf,
    refusedWith,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './helpers/covered-add-ons.js';
import {
    aRateCutAfter,
    anInvoicedSubscriber,
    berlin,
    invoicingAdapter,
    line as invoicedLine,
} from './helpers/invoice-run.js';
import { incompleteAddressRefusal, unsupportedTaxCase } from './helpers/tax-adapter.js';
import {
    NAMES_AS_WRITTEN,
    namesUntilReplaced,
    namesWhere,
} from './helpers/features-of-the-code.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import { version } from './helpers/version-offers.js';

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const SWITCH = utc('2026-11-16');
/** The date a retirement of version 1 takes effect on. */
const RETIRED_ON = utc('2027-02-01');

/** A version of STANDARD, as the plan repository reads it: each brings EXPORT, and `features`. */
const standard = (id, number, monthlyNet, yearlyNet, features) =>
    version({
        id,
        version: number,
        features: ['EXPORT', ...features],
        quotas: {},
        monthlyNet: monthlyNet.toFixed(2),
        yearlyNet: yearlyNet.toFixed(2),
    });

const V1 = standard('pv-1', 1, 49, 490, []);
/** Version 2, which includes DMS: dearer by 6 a month (Example C). */
const V2_WITH_DMS = standard('pv-2', 2, 55, 550, ['DMS']);
/** Version 2, which includes DMS: dearer by 15 a month, exactly what DMS costs (Example D). */
const V2_AT_DMS_PRICE = standard('pv-2', 2, 64, 640, ['DMS']);
/** Version 2 at the same price, with DMS: an improvement. */
const V2_FREE_DMS = standard('pv-2', 2, 49, 490, ['DMS']);
/** Version 2 with everything Premium Allround brings (Example M). */
const V2_WITH_ALL = standard('pv-2', 2, 99, 990, ['DMS', 'CALENDAR', 'AUDIT']);
/** Version 2 of a yearly STANDARD at 490, which includes DMS (Example F). */
const V2_YEARLY = standard('pv-2', 2, 52, 520, ['DMS']);
/** Version 1 naming a feature by its old key, and version 2 by the new one, with X beside it: dearer by 3. */
const V1_BEFORE = standard('pv-1', 1, 49, 490, ['OLD']);
const V2_RENAMED_AND_MORE = standard('pv-2', 2, 52, 520, ['NEW', 'X']);
/** Version 2 that takes EXPORT away: it waits for the end of the term. */
const V2_TAKES_AWAY = { ...V2_WITH_DMS, features: ['DMS'] };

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

/** DMS, billed yearly at 180 (Example F). */
const DMS_YEARLY = { ...ADD_ONS.dms, yearlyNet: '180.00' };

/**
 * A tenant on STANDARD version 1 with `addOns` booked and charged from the
 * start of its period, the version `offered` on sale, and the platform around
 * it at `now`. `retirement` announces version 1 retired onto `offered`;
 * `paidNet` is what its contract bills for the plan, where not its list price.
 * `subscribers` is the subscriber service the offer and the early switch state
 * the tax from; none without. `meanwhile(account)` is what the tenant does in
 * another tab while a switch is being decided (`decidedWhile`). `bound` is
 * version 1, and `names` what features go by today (`namesWhere`).
 */
async function aTenant(
    t,
    {
        bound = V1,
        offered = V2_WITH_DMS,
        names = NAMES_AS_WRITTEN,
        addOns = [ADD_ONS.dms],
        subscription = {},
        periodStart = NOVEMBER,
        periodEnd = DECEMBER,
        now = SWITCH,
        cycle = 'monthly',
        store: storeOptions = {},
        freeze: freezeOptions = {},
        writes: writesOptions = {},
        meanwhile = null,
        charged = true,
        retirement = false,
        paidNet = null,
        subscribers = null,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: periodStart.getTime() });
    const versions = [bound, offered];
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            billingCycle: cycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
            startedAt: periodStart,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            ...subscription,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
    });
    const price = (row) => Number(cycle === 'yearly' ? row.yearlyNet : row.monthlyNet);
    if (charged) {
        await account.contract({
            effectiveFrom: periodStart,
            lineItems: [
                line('plan', 'STANDARD', paidNet ?? price(V1), {
                    sourceVersionId: 'pv-1',
                    billingCycle: cycle,
                }),
                ...addOns.map((addOn) => addOnLine(addOn, cycle)),
            ],
        });
    } else {
        account.subscription.planVersion = { id: 'pv-1', planId: 'STANDARD' };
    }
    for (const addOn of addOns) {
        account.book({
            bundleVersionId: addOn.id,
            billingCycle: cycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
            startedAt: periodStart,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            createdAt: periodStart,
        });
    }
    if (charged) await account.charge(periodStart);

    const repository = {
        findVersionById: async (id) => versions.find((row) => row.id === id) ?? null,
        findActivePlanVersion: async () => offered,
    };
    const plans = {
        catalog: CATALOG,
        repository,
        boundVersionOf: (sub) => versions.find((row) => row.id === sub.planVersion?.id),
        names,
    };
    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account, plans);
    const freeze = contractFreezeOver(account, store, entitlements, plans, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const usage = { findForTenant: async () => ({ ...account.subscription }) };
    const addOnVersions = {
        findVersionById: async (id) =>
            id === DMS_YEARLY.id && cycle === 'yearly' ? DMS_YEARLY : versionOf(id),
    };
    const weighs = new AddOnsBesideAChangeService(
        store,
        addOnVersions,
        account.service,
        givenPlanCatalogSource(CATALOG),
        null,
        entitlements,
    );
    const transactions = transactionsOver(account);
    const endsAddOns = new CoveredAddOnEndService(transactions, store, account.notices);
    const writes = subscriptionStore(account, t, {
        versionIdOf: (input) => input.quotedPlanVersionId,
        transactions,
        ...writesOptions,
    });
    // The lock a switch is written under, on the transaction its ends roll back with.
    const lock = bookingLockOver({ subscriptionUsage: usage, transactions, bookings: store });
    const offers = new VersionOfferService(
        usage,
        repository,
        null,
        null,
        null,
        weighs,
        account.contracts,
        subscribers,
        entitlements,
    );
    const decidedThrough = meanwhile ? decidedWhile(freeze, () => meanwhile(account)) : freeze;
    const switches = new VersionSwitchService(
        offers,
        usage,
        { snapshot: async () => ({}) },
        writes,
        entitlements,
        decidedThrough,
        account.service,
        null,
        endsAddOns,
        lock,
        weighs,
    );
    const notice = retirementOf(offered);
    const retirements = new RetirementSwitchService(
        {
            pendingFor: async (sub) =>
                retirement && sub.planVersion?.id === 'pv-1' ? notice : null,
        },
        usage,
        writes,
        entitlements,
        null,
        decidedThrough,
        account.service,
        store,
        addOnVersions,
        null,
        null,
        weighs,
        endsAddOns,
        subscribers,
        lock,
    );
    t.mock.timers.setTime(now.getTime());
    return {
        account,
        writes,
        offer: () => offers.offerFor('t1', new Date()),
        take: (shown, classShown) => switches.take('t1', offered.id, new Date(), shown, classShown),
        retirementTerms: async () =>
            retirements.termsFor('t1', await usage.findForTenant('t1'), new Date()),
        switchEarly: (shown) => retirements.switchNow('t1', offered.id, new Date(), shown),
    };
}

/** Version 1 retired onto `replacement` from RETIRED_ON, as the subscription was told. */
function retirementOf(replacement) {
    const side = (row) => ({
        planVersionId: row.id,
        planKey: 'STANDARD',
        version: row.version,
        features: row.features,
        quotas: row.quotas,
        monthlyNet: Number(row.monthlyNet),
        yearlyNet: Number(row.yearlyNet),
        validUntil: null,
        endsAt: null,
    });
    return {
        kind: 'version-retired',
        tenantId: 't1',
        subscriptionId: 'sub-1',
        retirementId: 'ret-1',
        retired: side(V1),
        replacement: side(replacement),
        changes: [],
        billingCycle: 'MONTHLY',
        effectiveAt: RETIRED_ON.toISOString(),
        lastDayToCancel: '2027-01-31',
    };
}

/** What a page reads of the add-ons: `[name, what includes it, credit]`, and the sums. */
const addOnsIn = (terms) => ({
    ending: terms.addOnsEnding.map((ending) => [
        ending.bundleName,
        ending.coveredBy,
        ending.creditNet,
    ]),
    overlapping: terms.addOnsOverlapping.map((one) => [one.bundleName, one.lastDay]),
    creditCurrency: terms.creditCurrency,
    dueNet: terms.dueNet,
    creditToAccountNet: terms.creditToAccountNet,
});

/** DMS plus, booked on `account`, kept for its quota though Standard includes every feature of it. */
const dmsPlusKeptOn = (account) => [
    { subscriptionBundleId: account.bookings[0].id, bundleName: 'DMS plus', coveredBy: 'Standard' },
];

/** That nothing of the switch stands: it was written once at most, on the transaction that rolled back. */
async function assertNothingWritten(account, writes) {
    assert.ok(writes.calls.changes.length <= 1, 'a switch that stood was put back');
    await assertUnchanged(account);
}

/** That the subscription is on version 1 with every add-on running, and nothing credited. */
async function assertUnchanged(account) {
    assert.equal(account.subscription.planVersion.id, 'pv-1', 'the switch stands');
    for (const booking of account.bookings) {
        assert.deepEqual(cancellationOf(booking), [null, null], `${booking.id} was not put back`);
    }
    await account.charge(SWITCH);
    assert.deepEqual(credits(account), []);
}

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('a newer version that renames a feature and brings another, dearer by 3.00', () => {
    const RENAMED = { bound: V1_BEFORE, offered: V2_RENAMED_AND_MORE, addOns: [] };

    test('is taken at once, for 1.50 of the fifteen days left', async (t) => {
        const names = namesWhere({ NEW: 'OLD' });
        const { account, offer, take } = await aTenant(t, { ...RENAMED, names });

        const terms = await offer();
        assert.deepEqual([terms.class, terms.dueNet], ['more-for-more', 1.5]);
        assert.equal((await take()).immediate, true);

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        await account.charge(SWITCH);
        assert.deepEqual(account.entries(), [
            ['2026-11-01', 'plan', 'activation', 49],
            ['2026-11-16', 'plan', 'planChange', 1.5],
        ]);
    });

    // @requirement SC-SUB-021 — A newer version is taken by naming it, the way its kind says
    test('is refused where the page showed one that waits for the end of the term, and taken as what it is', async (t) => {
        const names = namesUntilReplaced();
        const { account, writes, offer, take } = await aTenant(t, { ...RENAMED, names });
        const { class: shown } = await offer();
        assert.equal(shown, 'takes-something-away', 'premise: the page announced the term’s end');
        names.replace({ NEW: 'OLD' });

        await assert.rejects(take([], shown), (error) => {
            const { code, offer: standing } = error.getResponse();
            assert.equal(code, 'VERSION_OFFER_CHANGED');
            assert.deepEqual([standing.class, standing.dueNet], ['more-for-more', 1.5]);
            return true;
        });

        await assertNothingWritten(account, writes);
        assert.equal((await take([], 'more-for-more')).immediate, true);
    });

    test('takes the feature away where nothing was replaced, and waits for the end of the term', async (t) => {
        const { offer } = await aTenant(t, RENAMED);

        const terms = await offer();

        assert.deepEqual(
            [terms.class, terms.takesEffectAt],
            ['takes-something-away', DECEMBER.toISOString()],
        );
    });
});

// @requirement SC-CHG-030 — Taking a newer version, or a replacement early, ends each add-on it includes
describe('the offer of a newer version names the add-ons taking it ends, and what each credits', () => {
    test('more for more: 3.00 to pay for the version, 7.50 credited for DMS, 4.50 to the account (Example C)', async (t) => {
        const { offer } = await aTenant(t);

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [['DMS', 'Standard', 7.5]],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 4.5,
        });
    });

    test('where the difference is exactly the credit, nothing is left to pay and nothing goes to the account (Example D)', async (t) => {
        const { offer } = await aTenant(t, { offered: V2_AT_DMS_PRICE });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [['DMS', 'Standard', 7.5]],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 0,
        });
    });

    test('an improvement costs nothing, so all DMS credits goes to the account', async (t) => {
        const { offer } = await aTenant(t, { offered: V2_FREE_DMS });

        const terms = await offer();

        assert.equal(terms.class, 'improvement');
        assert.deepEqual(addOnsIn(terms).creditToAccountNet, 7.5);
    });

    test('the difference is taken from what the contract bills for the plan, not from its list price', async (t) => {
        const { offer } = await aTenant(t, { paidNet: 45 });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [['DMS', 'Standard', 7.5]],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 2.5,
        });
    });

    test('two add-ons the version includes both end, also one held twice before (Example M)', async (t) => {
        const { offer } = await aTenant(t, {
            offered: V2_WITH_ALL,
            addOns: [ADD_ONS.dms, ADD_ONS.premium],
        });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [
                ['Premium Allround', 'Standard', 12.5],
                ['DMS', 'Standard', 7.5],
            ],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 5,
            creditToAccountNet: 0,
        });
    });

    test('an add-on the version includes only in part stays', async (t) => {
        const { offer } = await aTenant(t, { addOns: [ADD_ONS.archive] });

        assert.deepEqual(addOnsIn(await offer()).ending, []);
        assert.equal((await offer()).dueNet, 3);
        assert.deepEqual((await offer()).addOnsKeptForTheirQuota, [], 'named as kept for a quota');
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('one that takes something away waits for the term, credits nothing, and names DMS as ending then', async (t) => {
        const { offer, account } = await aTenant(t, { offered: V2_TAKES_AWAY });

        const terms = await offer();

        assert.equal(terms.class, 'takes-something-away');
        assert.deepEqual(addOnsIn(terms), {
            ending: [['DMS', 'Standard', 0]],
            overlapping: [],
            creditCurrency: null,
            dueNet: 0,
            creditToAccountNet: 0,
        });
        assert.equal(terms.addOnsEnding[0].subscriptionBundleId, account.bookings[0].id);
        assert.equal(terms.addOnsEnding[0].endsAt, DECEMBER.toISOString());
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('taking one that takes something away cancels nothing: DMS runs until the switch takes effect', async (t) => {
        const { take, account, writes } = await aTenant(t, { offered: V2_TAKES_AWAY });

        const result = await take([account.bookings[0].id]);

        assert.equal(result.immediate, false);
        assert.equal(writes.calls.scheduled.length, 1);
        assert.equal('addOnsCancelled' in result, false);
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(ends(account), []);
        assert.deepEqual(credits(account), []);
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('taking it while the page showed other add-ons is refused, and nothing is written', async (t) => {
        const { take, account, writes } = await aTenant(t, { offered: V2_TAKES_AWAY });

        await assert.rejects(take([]), refusedWith('VERSION_OFFER_CHANGED'));
        assert.equal(writes.calls.scheduled.length, 0);
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('one that takes something away names the last day of one cancelled for after it that the store cannot bring forward', async (t) => {
        const { offer, account } = await aTenant(t, {
            offered: V2_TAKES_AWAY,
            store: { endNow: false },
        });
        Object.assign(account.bookings[0], {
            canceledAt: utc('2026-11-10'),
            canceledEffectiveAt: utc('2027-01-01'),
        });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [],
            overlapping: [['DMS', '2026-12-31']],
            creditCurrency: null,
            dueNet: 0,
            creditToAccountNet: 0,
        });
    });

    test('one cancelled for later that the store cannot bring forward runs on, paid twice to its last day', async (t) => {
        const { offer, account } = await aTenant(t, { store: { endNow: false } });
        cancelledToDecember(account.bookings[0]);

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [],
            overlapping: [['DMS', '2026-11-30']],
            creditCurrency: null,
            dueNet: 3,
            creditToAccountNet: 0,
        });
    });

    test('in a trial, DMS ends and nothing is credited', async (t) => {
        const { offer } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [['DMS', 'Standard', 0]],
            overlapping: [],
            creditCurrency: null,
            dueNet: 0,
            creditToAccountNet: 0,
        });
    });

    test('an add-on the version includes that adds to a quota stays, and the offer says it carries on for it', async (t) => {
        const { offer, account } = await aTenant(t, { addOns: [ADD_ONS.dmsPlus] });

        const terms = await offer();

        assert.deepEqual(addOnsIn(terms).ending, []);
        assert.deepEqual(terms.addOnsKeptForTheirQuota, dmsPlusKeptOn(account));
    });

    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    test('one that takes something away names no add-on that adds to a quota as ending, and names it as kept for it', async (t) => {
        const { offer } = await aTenant(t, { offered: V2_TAKES_AWAY, addOns: [ADD_ONS.dmsPlus] });

        const terms = await offer();

        assert.deepEqual(terms.addOnsEnding, []);
        assert.deepEqual(
            terms.addOnsKeptForTheirQuota.map((kept) => [kept.bundleName, kept.coveredBy]),
            [['DMS plus', 'Standard']],
        );
    });

    test('yearly: 25.07 for the version, 150.41 credited for DMS, 125.34 to the account (Example F)', async (t) => {
        const { offer } = await aTenant(t, {
            offered: V2_YEARLY,
            addOns: [DMS_YEARLY],
            cycle: 'yearly',
            periodStart: utc('2027-01-01'),
            periodEnd: utc('2028-01-01'),
            now: utc('2027-03-02'),
        });

        assert.deepEqual(addOnsIn(await offer()), {
            ending: [['DMS', 'Standard', 150.41]],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 125.34,
        });
    });
});

/** Cancels `booking` for 1 December, declared on 10 November. */
function cancelledToDecember(booking) {
    Object.assign(booking, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });
}

// @requirement SC-CHG-030 — Taking a newer version, or a replacement early, ends each add-on it includes
describe('taking the offer ends the add-ons the version includes, at the moment it binds it', () => {
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test('DMS ends, its end is recorded, the contract names it, and the invoice of the switch credits it (Example C)', async (t) => {
        const { take, account } = await aTenant(t);
        const dms = account.bookings[0];

        const result = await take();

        assert.equal(result.immediate, true);
        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.equal(dms.canceledEffectiveAt.getTime(), SWITCH.getTime(), 'DMS did not end');
        assert.deepEqual(ends(account), [[dms.id, SWITCH.toISOString()]]);
        assert.equal(account.told.at(-1).content.by.kind, 'version-switch');
        const contract = await account.contracts.findActiveByTenantId('t1', SWITCH);
        assert.equal(contract.effectiveFrom.getTime(), SWITCH.getTime());
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey, item.priceNet]),
            [
                ['plan', 'STANDARD', 55],
                ['discount', `covered-add-on:${dms.id}:${SWITCH.toISOString()}`, 0],
            ],
        );
        assert.deepEqual(invoiceAt(account, contract, SWITCH), {
            charges: [
                ['planChange', 'plan', 3],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: -4.5,
        });
    });

    test('where the difference is the credit, the invoice of the switch comes to 0.00 (Example D)', async (t) => {
        const { take, account } = await aTenant(t, { offered: V2_AT_DMS_PRICE });

        await take();

        const contract = await account.contracts.findActiveByTenantId('t1', SWITCH);
        assert.deepEqual(invoiceAt(account, contract, SWITCH)?.totalNet, 0);
    });

    test('yearly: the version is charged 25.07 and DMS credited 150.41 on one invoice (Example F)', async (t) => {
        const at = utc('2027-03-02');
        const { take, account } = await aTenant(t, {
            offered: V2_YEARLY,
            addOns: [DMS_YEARLY],
            cycle: 'yearly',
            periodStart: utc('2027-01-01'),
            periodEnd: utc('2028-01-01'),
            now: at,
        });

        await take();

        const contract = await account.contracts.findActiveByTenantId('t1', at);
        assert.deepEqual(invoiceAt(account, contract, at), {
            charges: [
                ['planChange', 'plan', 25.07],
                ['credit', 'bundle', -150.41],
            ],
            totalNet: -125.34,
        });
    });

    test('in a trial, DMS ends, nothing is recorded, and no contract is written', async (t) => {
        const { take, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });
        const dms = account.bookings[0];

        await take();

        assert.equal(dms.canceledEffectiveAt.getTime(), SWITCH.getTime(), 'DMS did not end');
        assert.deepEqual(ends(account), []);
        assert.equal(await account.contracts.findActiveByTenantId('t1', SWITCH), null);
    });

    test('one the store cannot bring forward runs on beside the version, and nothing is credited', async (t) => {
        const { take, account } = await aTenant(t, { store: { endNow: false } });
        const dms = account.bookings[0];
        cancelledToDecember(dms);

        await take();

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.equal(dms.canceledEffectiveAt.getTime(), DECEMBER.getTime());
        assert.deepEqual(credits(account), []);
    });

    test('a page that showed the add-ons the offer ends takes it', async (t) => {
        const { take, account } = await aTenant(t);

        await take([account.bookings[0].id]);

        assert.equal(account.subscription.planVersion.id, 'pv-2');
    });

    test('a page that showed other add-ons ending is refused with the offer as it stands, and nothing moves', async (t) => {
        const { take, account } = await aTenant(t);
        const dms = account.bookings[0];

        await assert.rejects(take([]), (error) => {
            assert.equal(error.response.code, 'VERSION_OFFER_CHANGED');
            assert.deepEqual(
                error.response.offer.addOnsEnding.map((one) => one.subscriptionBundleId),
                [dms.id],
            );
            return true;
        });

        assert.equal(account.subscription.planVersion.id, 'pv-1');
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(ends(account), []);
    });
});

// @requirement SC-CHG-030 — Taking a newer version, or a replacement early, ends each add-on it includes
describe('a switch whose add-ons cannot end, or whose contract cannot be written, is not made', () => {
    test('where the contract cannot be written, neither the version nor the end of DMS is, and nothing is credited', async (t) => {
        const { take, account, writes } = await aTenant(t, { freeze: { fails: Infinity } });

        await assert.rejects(take(), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

        await assertNothingWritten(account, writes);
    });

    test('a booking another request cancelled first: nothing of the switch is written, and the caller is told to look again', async (t) => {
        const { take, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(take(), refusedWith('SUBSCRIPTION_CHANGED'));

        await assertNothingWritten(account, writes);
    });

    test('a booking another request removed: nothing of the switch is written, and the caller is told to look again', async (t) => {
        const { take, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleGone } },
        });

        await assert.rejects(take(), refusedWith('SUBSCRIPTION_CHANGED'));

        await assertNothingWritten(account, writes);
    });

    test('where the store fails on the second add-on, the first stays, nothing of the switch is written, and the request is refused with a code', async (t) => {
        const down = new Error('connection reset');
        const { take, account, writes } = await aTenant(t, {
            offered: V2_WITH_ALL,
            addOns: [ADD_ONS.dms, ADD_ONS.premium],
            store: { fails: { 'booking-1': down } },
        });

        await assert.rejects(take(), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

        await assertNothingWritten(account, writes);
    });
});

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
// A switch is decided before the lock on the subscription and written under
// it, while the subscription and the add-ons running are as it read them.
describe('a switch and what the tenant writes meanwhile in another tab', () => {
    /** DMS booked in another tab while the switch is being decided. */
    const dmsBooked = (account) => {
        account.book({ bundleVersionId: ADD_ONS.dms.id, startedAt: SWITCH, createdAt: SWITCH });
    };

    test('DMS booked while the offer was being taken: refused as changed, the version and DMS stay as they are', async (t) => {
        const { take, account, writes } = await aTenant(t, { addOns: [], meanwhile: dmsBooked });

        await assert.rejects(take(), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(writes.calls.changes, [], 'the switch was written');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(account), []);
        await assertUnchanged(account);
    });

    test('a switch now and one waiting for the term are each written on the transaction that holds the lock', async (t) => {
        const now = await aTenant(t);
        await now.take([now.account.bookings[0].id]);
        t.mock.timers.reset();
        const later = await aTenant(t, { offered: V2_TAKES_AWAY });
        await later.take([later.account.bookings[0].id]);

        assert.equal(now.writes.calls.changes.length, 1, 'premise: the switch was written');
        assert.equal(later.writes.calls.scheduled.length, 1, 'premise: the switch was scheduled');
        assert.deepEqual(
            [now.writes.calls.onTransaction, later.writes.calls.onTransaction],
            [1, 1],
            'a switch went on another connection than the lock',
        );
    });

    test('taken again, the switch ends DMS with it', async (t) => {
        const { take, account } = await aTenant(t, { addOns: [], meanwhile: dmsBooked });
        await assert.rejects(take(), refusedWith('SUBSCRIPTION_CHANGED'));

        await take();

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.deepEqual(
            ends(account).map(([id]) => id),
            [account.bookings[0].id],
        );
    });

    test('DMS booked while an early switch to the replacement was being decided: refused as changed, the retired version stays', async (t) => {
        const { switchEarly, account, writes } = await aTenant(t, {
            addOns: [],
            retirement: true,
            meanwhile: dmsBooked,
        });

        await assert.rejects(switchEarly(), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(writes.calls.changes, [], 'the switch was written');
        assert.deepEqual(ends(account), []);
        await assertUnchanged(account);
    });
});

// @requirement SC-CHG-030 — Taking a newer version, or a replacement early, ends each add-on it includes
describe('switching to a retirement replacement early ends the add-ons it includes', () => {
    test('the card says DMS ends and its 7.50 go to the account, as the plan costs nothing more until the date (Example G)', async (t) => {
        const { retirementTerms } = await aTenant(t, { retirement: true });

        const terms = await retirementTerms();

        assert.equal(terms.held.amountNet, 6);
        assert.deepEqual(addOnsIn(terms), {
            ending: [['DMS', 'Standard', 7.5]],
            overlapping: [],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 7.5,
        });
    });

    test('the switch ends DMS, the contract holds the price and names the end, and the invoice only credits (Example G)', async (t) => {
        const { switchEarly, account } = await aTenant(t, { retirement: true });
        const dms = account.bookings[0];

        await switchEarly();

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.equal(dms.canceledEffectiveAt.getTime(), SWITCH.getTime(), 'DMS did not end');
        assert.equal(account.told.at(-1).content.by.kind, 'retirement-switch');
        const contract = await account.contracts.findActiveByTenantId('t1', SWITCH);
        assert.ok(
            contract.lineItems.some(
                (item) => item.sourceKey === `covered-add-on:${dms.id}:${SWITCH.toISOString()}`,
            ),
            'the contract does not name the end',
        );
        assert.deepEqual(invoiceAt(account, contract, SWITCH), {
            charges: [['credit', 'bundle', -7.5]],
            totalNet: -7.5,
        });
    });

    // The renewal is late: no row names December yet, and the early move opens
    // no period, so nobody charges DMS for its days.
    test('once its period is over, the switch ends DMS and credits nothing of days nobody charged', async (t) => {
        const { retirementTerms, switchEarly, account } = await aTenant(t, {
            retirement: true,
            now: utc('2026-12-21'),
        });
        const before = account.entries();

        const terms = await retirementTerms();
        await switchEarly();

        assert.deepEqual(addOnsIn(terms), {
            ending: [['DMS', 'Standard', 0]],
            overlapping: [],
            creditCurrency: null,
            dueNet: 0,
            creditToAccountNet: 0,
        });
        assert.equal('openPeriods' in terms, false);
        assert.deepEqual(account.entries(), before);
    });

    test('where the contract cannot be written, the retired version and DMS go back, and nothing is credited', async (t) => {
        const { switchEarly, account } = await aTenant(t, {
            retirement: true,
            freeze: { fails: Infinity },
        });

        await assert.rejects(switchEarly());

        await assertUnchanged(account);
    });

    test('a booking another request cancelled first: nothing of the early switch is written, and the caller is told to look again', async (t) => {
        const { switchEarly, account, writes } = await aTenant(t, {
            retirement: true,
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(switchEarly(), refusedWith('SUBSCRIPTION_CHANGED'));

        await assertNothingWritten(account, writes);
    });

    test('the card says an add-on that adds to a quota stays for it', async (t) => {
        const { retirementTerms, account } = await aTenant(t, {
            retirement: true,
            addOns: [ADD_ONS.dmsPlus],
        });

        const terms = await retirementTerms();

        assert.deepEqual(addOnsIn(terms).ending, []);
        assert.deepEqual(terms.addOnsKeptForTheirQuota, dmsPlusKeptOn(account));
    });

    test('the card names the last day of one cancelled for later that the store cannot bring forward, and the switch leaves it running', async (t) => {
        const { retirementTerms, switchEarly, account } = await aTenant(t, {
            retirement: true,
            store: { endNow: false },
        });
        const dms = account.bookings[0];
        cancelledToDecember(dms);

        assert.deepEqual(addOnsIn(await retirementTerms()), {
            ending: [],
            overlapping: [['DMS', '2026-11-30']],
            creditCurrency: null,
            dueNet: 0,
            creditToAccountNet: 0,
        });
        await switchEarly();
        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.equal(dms.canceledEffectiveAt.getTime(), DECEMBER.getTime());
    });

    test('a page that showed the add-ons the switch ends switches', async (t) => {
        const { switchEarly, account } = await aTenant(t, { retirement: true });
        const dms = account.bookings[0];

        await switchEarly([dms.id]);

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.equal(dms.canceledEffectiveAt.getTime(), SWITCH.getTime(), 'DMS did not end');
    });

    for (const [what, shown] of [
        ['fewer', () => []],
        ['more', (dms) => [dms.id, 'booking-elsewhere']],
        ['other', () => ['booking-elsewhere']],
    ]) {
        test(`a page that showed ${what} add-ons ending is refused with the terms as they stand, and nothing moves`, async (t) => {
            const { switchEarly, account } = await aTenant(t, { retirement: true });
            const dms = account.bookings[0];

            await assert.rejects(switchEarly(shown(dms)), (error) => {
                assert.equal(error.response.code, 'RETIREMENT_SWITCH_CHANGED');
                assert.equal(error.response.retirement.replacement.planVersionId, 'pv-2');
                assert.deepEqual(
                    error.response.terms.addOnsEnding.map((one) => one.subscriptionBundleId),
                    [dms.id],
                );
                return true;
            });

            assert.equal(account.subscription.planVersion.id, 'pv-1');
            assert.deepEqual(cancellationOf(dms), [null, null]);
            assert.deepEqual(ends(account), []);
        });
    }

    test('where neither the contract nor the retired version can be written, DMS stays ended with its end recorded, and the failure comes through', async (t) => {
        const { switchEarly, account } = await aTenant(t, {
            retirement: true,
            freeze: { fails: Infinity },
            writes: { takeBackFails: true },
        });
        const dms = account.bookings[0];

        await assert.rejects(switchEarly(), /connection reset/);

        assert.equal(account.subscription.planVersion.id, 'pv-2', 'the switch was put back');
        assert.equal(dms.canceledEffectiveAt.getTime(), SWITCH.getTime(), 'DMS was put back');
        assert.deepEqual(ends(account), [[dms.id, SWITCH.toISOString()]]);
    });
});

/**
 * The invoice the run issues for the charge taking the offer booked, as the
 * journal derived it.
 */
async function invoiceOfTheSwitch(account, { invoicing, subscriber }, priceNet) {
    const charged = account.ledger.rows.filter(
        (row) => row.amountNet > 0 && row.bookedAt >= SWITCH,
    );
    assert.equal(charged.length, 1, 'taking it booked one charge');
    const [change] = charged;
    const contract = await invoicing.aContract(subscriber, {
        lineItems: [invoicedLine('plan', 'STANDARD', priceNet)],
    });
    invoicing.charge(contract, 'plan', {
        origin: change.origin,
        periodStart: change.periodStart,
        periodEnd: change.periodEnd,
        amountNet: change.amountNet,
        bookedAt: change.bookedAt,
        createdAt: change.bookedAt,
    });
    assert.deepEqual(await invoicing.run(new Date('2026-11-16T09:00:00.000Z')), {
        issued: 1,
        held: 0,
        failed: 0,
    });
    return invoicing.store.invoices[0];
}

/**
 * The invoice of the plan's period from `periodEnd`: the window the renewal
 * opens there, as the application's job runs it, and the charge the journal
 * derives for it.
 */
async function invoiceOfTheNextPeriod(account, { invoicing, subscriber }, periodEnd) {
    Object.assign(account.subscription, computeNextPeriod(account.subscription, periodEnd));
    await account.charge(periodEnd);
    const charged = account.ledger.rows.filter(
        (row) => row.source === 'plan' && row.periodStart.getTime() === periodEnd.getTime(),
    );
    assert.equal(charged.length, 1, 'the journal charged the next period');
    const [next] = charged;
    const contract = await invoicing.aContract(subscriber, {
        lineItems: [invoicedLine('plan', 'STANDARD', next.amountNet)],
    });
    invoicing.charge(contract, 'plan', {
        origin: next.origin,
        periodStart: next.periodStart,
        periodEnd: next.periodEnd,
        amountNet: next.amountNet,
        bookedAt: next.bookedAt,
        createdAt: next.bookedAt,
    });
    assert.deepEqual(await invoicing.run(next.periodEnd), { issued: 1, held: 0, failed: 0 });
    return invoicing.store.invoices[0];
}

/** The two answers, each with whether a retirement is told and how it is read. */
const TERMS_READ = [
    ['the offer', false, (tenant) => tenant.offer()],
    ['the early switch', true, (tenant) => tenant.retirementTerms()],
];

const FAILING_ADAPTER = {
    ...invoicingAdapter(),
    decide() {
        throw new Error('rate table unreadable');
    },
};

describe('an offer and an early switch state the tax they are charged at', () => {
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('the gross an offer states is the gross of the invoice taking it is charged on, at the rate of the rest of the period: 3.00 at 19 % is 3.57', async (t) => {
        // 16 % for a period ending after 1 December: a month from today would
        // be charged at 16 %, the rest of November the switch charges at 19 %.
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-01'));
        const { offer, take, account } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await offer();
        await take([]);
        const invoice = await invoiceOfTheSwitch(account, tenant, Number(V2_WITH_DMS.monthlyNet));

        assert.deepEqual(terms.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.deepEqual(terms.blockers, []);
        assert.deepEqual([terms.dueNet, terms.dueGross], [3, 3.57]);
        assert.deepEqual([invoice.totalNet, invoice.totalGross], [terms.dueNet, terms.dueGross]);
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('an offer that credits an add-on states the rate and no gross: the credit is on another invoice', async (t) => {
        const tenant = await anInvoicedSubscriber();
        // Dearer by 46 a month: what is left to pay after DMS is credited is
        // more than nothing, and still no single invoice's gross.
        const { offer } = await aTenant(t, {
            offered: standard('pv-2', 2, 95, 950, ['DMS']),
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await offer();

        assert.equal(terms.addOnsEnding.length, 1);
        assert.ok(terms.dueNet > 0, `due ${terms.dueNet}`);
        assert.deepEqual(terms.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.equal(terms.dueGross, null);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('one that takes something away, charged nothing now, states the rate of its first period from the day it takes effect, and no gross', async (t) => {
        // 16 % for a period ending after 16 December: the period from the end
        // of the term, not a month from today and not the rest of November.
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-16'));
        const { offer } = await aTenant(t, {
            offered: V2_TAKES_AWAY,
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await offer();

        assert.equal(terms.class, 'takes-something-away');
        assert.deepEqual(terms.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.equal(terms.dueGross, null);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('an early switch to a retirement’s replacement states the rate of the next period, the first it is invoiced for, and no gross', async (t) => {
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-16'));
        const { retirementTerms } = await aTenant(t, {
            retirement: true,
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await retirementTerms();

        assert.deepEqual(terms.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.deepEqual(terms.blockers, []);
        assert.equal(terms.dueGross, null);
    });

    // A period opened afresh in the installation's zone would end a day before
    // the subscription's own next period: on 30 December, at 19 %, where the
    // invoice covers the period to 31 December, at 16 %.
    for (const [calendar, window] of [
        [
            'billed on the 31st, whose period ends on 30 November',
            {
                periodStart: utc('2026-10-31'),
                periodEnd: utc('2026-11-30'),
                subscription: { billingAnchorDay: 31 },
            },
        ],
        [
            'counted in Berlin, where the installation counts in UTC',
            {
                periodStart: berlin('2026-11-01'),
                periodEnd: berlin('2026-12-01'),
                subscription: { billingAnchorDay: 1, billingTimeZone: 'Europe/Berlin' },
            },
        ],
    ]) {
        // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
        test(`an early switch states the rate of the invoice of the next period, on a subscription ${calendar}`, async (t) => {
            const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-30'));
            const { retirementTerms, account } = await aTenant(t, {
                retirement: true,
                addOns: [],
                subscribers: tenant.invoicing.subscribers,
                ...window,
            });

            const terms = await retirementTerms();
            const invoice = await invoiceOfTheNextPeriod(account, tenant, window.periodEnd);

            assert.deepEqual(
                invoice.lines.map((one) => one.taxRate),
                [16],
            );
            assert.deepEqual(terms.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        });
    }

    // The period is over and the application's renewal job has not come: the
    // period that runs now is the one the renewal opens, and the next is the
    // one after it, as where the job came first.
    for (const { when, now, asked, ...tenant } of [
        {
            when: 'a millisecond before the month ends',
            now: new Date(DECEMBER.getTime() - 1),
            asked: [DECEMBER, utc('2027-01-01')],
        },
        {
            when: 'as the month ends',
            now: DECEMBER,
            asked: [utc('2027-01-01'), RETIRED_ON],
        },
        {
            when: 'twenty days after the month ended',
            now: utc('2026-12-21'),
            asked: [utc('2027-01-01'), RETIRED_ON],
        },
        {
            when: 'a whole month after that',
            now: utc('2027-01-16'),
            asked: [RETIRED_ON, utc('2027-03-01')],
        },
        {
            when: 'billed on the 31st, ten days after a period that ended on 30 November',
            periodStart: utc('2026-10-31'),
            periodEnd: utc('2026-11-30'),
            subscription: { billingAnchorDay: 31 },
            now: utc('2026-12-10'),
            asked: [utc('2026-12-31'), utc('2027-01-31')],
        },
        {
            when: 'counted in Berlin, where the installation counts in UTC',
            periodStart: berlin('2026-11-01'),
            periodEnd: berlin('2026-12-01'),
            subscription: { billingAnchorDay: 1, billingTimeZone: 'Europe/Berlin' },
            now: utc('2026-12-21'),
            asked: [berlin('2027-01-01'), berlin('2027-02-01')],
        },
        {
            when: 'by the year, twenty days after it ended',
            cycle: 'yearly',
            periodStart: utc('2025-12-01'),
            now: utc('2026-12-21'),
            asked: [utc('2027-12-01'), utc('2028-12-01')],
        },
    ]) {
        for (const order of ['before the renewal', 'after the renewal']) {
            // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
            test(`an early switch asks for the period after the one that runs by now, ${when}: ${order}`, async (t) => {
                const periods = [];
                const { retirementTerms, account } = await aTenant(t, {
                    retirement: true,
                    addOns: [],
                    now,
                    ...tenant,
                    subscribers: {
                        async quotedTaxesFor(_subject, askedFor) {
                            periods.push(...askedFor);
                            return [{ basis: 'decided', kind: 'standard', rate: 19 }];
                        },
                        refusalOfQuoted: () => null,
                    },
                });
                if (order === 'after the renewal') {
                    Object.assign(
                        account.subscription,
                        computeNextPeriod(account.subscription, now),
                    );
                }

                await retirementTerms();

                const [from, until] = asked;
                assert.deepEqual(periods, [{ from, until }]);
            });
        }
    }

    for (const [subscriber, details, refusal] of [
        ['the adapter cannot treat', { country: 'FR' }, async () => unsupportedTaxCase()],
        [
            'whose invoice address has gaps',
            { city: null },
            () => incompleteAddressRefusal(['city']),
        ],
    ]) {
        for (const [answer, retirement, read] of TERMS_READ) {
            // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
            test(`for a subscriber ${subscriber}, ${answer} names the refusal its contract would meet`, async (t) => {
                const tenant = await anInvoicedSubscriber(invoicingAdapter(), details);
                const terms = await read(
                    await aTenant(t, {
                        retirement,
                        addOns: [],
                        subscribers: tenant.invoicing.subscribers,
                    }),
                );

                assert.equal(terms.tax.basis, 'undecided');
                assert.deepEqual(terms.blockers, [(await refusal()).getResponse()]);
                assert.equal(terms.dueGross, null);
            });
        }
    }

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an offer taken now in a trial ends in no contract: the refusal is stated and blocks nothing', async (t) => {
        const tenant = await anInvoicedSubscriber(invoicingAdapter(), { country: 'FR' });
        const { offer } = await aTenant(t, {
            addOns: [],
            charged: false,
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await offer();

        assert.equal(terms.tax.refusal, 'A consumer outside Germany is not supported.');
        assert.deepEqual(terms.blockers, []);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails, rather than refuses, fails the offer: it never says net alone', async (t) => {
        const tenant = await anInvoicedSubscriber(FAILING_ADAPTER);
        const { offer } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        await assert.rejects(() => offer(), /rate table unreadable/);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails leaves the early switch without its tax, so the usage it rides on stays readable', async (t) => {
        const tenant = await anInvoicedSubscriber(FAILING_ADAPTER);
        const { retirementTerms } = await aTenant(t, {
            retirement: true,
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const terms = await retirementTerms();

        assert.notEqual(terms, null);
        for (const field of ['tax', 'blockers', 'dueGross']) assert.equal(field in terms, false);
    });

    for (const [answer, retirement, read] of TERMS_READ) {
        // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
        test(`without a subscriber service, ${answer} states no tax`, async (t) => {
            const terms = await read(await aTenant(t, { retirement, addOns: [] }));

            assert.notEqual(terms, null);
            for (const field of ['tax', 'blockers', 'dueGross'])
                assert.equal(field in terms, false);
        });
    }
});
