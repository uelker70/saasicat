// A plan change scheduled for the end of the term ends every add-on the plan
// it binds holds whole, together with the add-ons that stay, when it takes
// effect — on the day it was scheduled for, however late the run that makes it
// comes, and never before: until the new plan is there, the add-on runs and is
// paid for, so the tenant loses nothing where the change stays due. Scheduling
// it cancels nothing. The preview says beforehand which add-ons will end; the
// run decides afresh from those running on the day. The end is recorded, the
// contract of the change names it, and a period of the add-on already charged
// from that day is credited on the invoice of the change.
//
// Every case runs on a yearly STANDARD from 1 November 2026, whose term ends on
// 1 November 2027, with DMS booked monthly beside it; the change to a monthly
// BUSINESS is made on 16 November 2026 and waits for that day (Example O). The
// route, the preview, the run, the contract freeze and the account are the
// platform's own; the stores are kept in memory (`helpers/covered-add-ons.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import { subscriptionBundleAlreadyCancelled } from '@saasicat/core';
import {
    AddOnsBesideAChangeService,
    CoveredAddOnEndService,
    PendingPlanMaterializationService,
    PlanChangePreviewService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { anAccount, invoiceAt, line, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    addOnHints,
    addOnLine,
    bookingStore,
    cancellationOf,
    clearingTheChange,
    contractFreezeOver,
    credits,
    dueChangesOf,
    endingIn,
    ends,
    entitlementsOf,
    noticeStoreOver,
    refusedWith,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './helpers/covered-add-ons.js';
import { auditLogFailing } from './helpers/audit-log.js';
import { bootable, everythingOnOptions } from './helpers/operator-routes.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { version } from './helpers/version-offers.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';

const NOVEMBER = utc('2026-11-01');
const SCHEDULED = utc('2026-11-16');
/** The end of the yearly term, when the change takes effect. */
const TERM_END = utc('2027-11-01');
const DECEMBER_2027 = utc('2027-12-01');
const at = (iso) => new Date(iso);
/** The morning of that day, when the daily run makes the change. */
const ON_TIME = at('2027-11-01T04:20:00.000Z');
/** Two days late. */
const LATE = at('2027-11-03T04:20:00.000Z');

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
// In catalogue order, which ranks them.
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
/** A newer version of STANDARD that includes DMS, as a version offer schedules it. */
const STANDARD_2 = version({ id: 'pv-standard-2', version: 2, features: ['DMS'], quotas: {} });
const NAMED_VERSIONS = [STANDARD_2, boundPlanVersion(PLANS.BUSINESS, 'pv-business')];
const PLAN_WORLD = {
    catalog: CATALOG,
    boundVersionOf: (subscription) =>
        subscription.planVersion?.id === STANDARD_2.id
            ? { ...boundPlanVersion(PLANS.STANDARD, STANDARD_2.id), features: ['DMS'] }
            : boundPlanVersion(PLANS[subscription.plan], subscription.planVersion?.id),
};

/**
 * A tenant on a yearly `onPlan` from 1 November 2026 with `addOns` booked
 * monthly and charged from that day, the route around it on 16 November, and
 * the run that makes the change when it comes due.
 */
async function aTenant(
    t,
    {
        onPlan = 'STANDARD',
        addOns = [ADD_ONS.dms],
        subscription = {},
        store: storeOptions = {},
        writes: writeOptions = {},
        freeze: freezeOptions = {},
        addOnVersions = versionOf,
        addOnsAhead = [],
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            plan: onPlan,
            billingCycle: 'YEARLY',
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: TERM_END,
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
    await account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: [
            line('plan', onPlan, PLANS[onPlan].yearlyNet, {
                sourceVersionId: `pv-${onPlan.toLowerCase()}`,
                billingCycle: 'yearly',
            }),
            ...addOns.map((addOn) => addOnLine(addOn)),
        ],
    });
    // The version bound, with what it holds, as the subscription store reads it.
    account.subscription.planVersion = {
        id: `pv-${onPlan.toLowerCase()}`,
        planId: onPlan,
        features: PLANS[onPlan].features,
    };
    for (const version of addOns) {
        account.book({
            bundleVersionId: version.id,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: utc('2026-12-01'),
            createdAt: NOVEMBER,
        });
    }
    await account.charge(NOVEMBER);

    const plans = {
        ...PLAN_WORLD,
        repository: {
            findVersionById: async (id) => NAMED_VERSIONS.find((one) => one.id === id) ?? null,
        },
    };
    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account, plans);
    const freeze = contractFreezeOver(account, store, entitlements, plans, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const usage = { findForTenant: async () => ({ ...account.subscription }) };
    const usageSnapshot = { snapshot: async () => ({}) };
    const catalogue = {
        findVersionById: async (id) => addOnVersions(id),
        findById: async () => ({ deletedAt: null }),
    };
    const toldAhead = { of: async () => addOnsAhead };
    const addOnsBeside = new AddOnsBesideAChangeService(
        store,
        catalogue,
        account.service,
        givenPlanCatalogSource(CATALOG),
        null,
        entitlements,
        plans.repository,
        toldAhead,
    );
    const planPreview = new PlanChangePreviewService(
        givenPlanCatalogSource(CATALOG),
        entitlements,
        usage,
        usageSnapshot,
        null,
        null,
        store,
        account.contracts,
        null,
        catalogue,
        toldAhead,
        null,
        account.service,
    );
    const writes = clearingTheChange(account, subscriptionStore(account, t, writeOptions));
    const transactions = transactionsOver(account);
    const coveredAddOnEnds = new CoveredAddOnEndService(
        transactions,
        store,
        noticeStoreOver(account),
    );
    const routes = tenantBillingRoutes({
        entitlements,
        planPreview,
        subscriptionUsage: usage,
        usageSnapshot,
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze: freeze,
        charges: account.service,
        coveredAddOnEnds,
        addOnBookings: addOnsBeside,
    });
    const audited = [];
    const materialization = scheduledChangeRun({
        query: dueChangesOf(account),
        writes,
        entitlements,
        contractFreeze: freeze,
        usage,
        audit: auditLogFailing(audited, 0),
        settings: { timeZone: 'UTC' },
        addOns: addOnsBeside,
        addOnEnds: coveredAddOnEnds,
        transactions,
        bookings: store,
        contracts: account.contracts,
    });
    t.mock.timers.setTime(SCHEDULED.getTime());
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        account,
        store,
        writes,
        audited,
        booking: (version = ADD_ONS.dms) =>
            account.bookings.find((one) => one.bundleVersionId === version.id),
        preview: (planKey, cycle = 'MONTHLY') =>
            planPreview.preview('t1', planKey, cycle, new Date()),
        schedule: (planKey, billingCycle = 'MONTHLY', fields = {}) =>
            routes.changePlan(request, { plan: planKey, billingCycle, ...fields }),
        /** Runs the materialization at `now`, as the daily run does. */
        async run(now = ON_TIME) {
            t.mock.timers.setTime(now.getTime());
            return materialization.materializeDuePlanChanges(now);
        },
        /** Brings the account up to date at `now`. */
        async charge(now) {
            t.mock.timers.setTime(now.getTime());
            return account.charge(now);
        },
    };
}

/** Rolls each add-on still running into its month from the end of the term, as its renewal does. */
function rollAddOnsIntoTheNewTerm(account) {
    for (const booking of account.bookings) {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= TERM_END) {
            continue;
        }
        booking.currentPeriodStart = TERM_END;
        booking.currentPeriodEnd = DECEMBER_2027;
    }
}

/** The contract in force once the run made the change. */
const contractInForce = (account) => account.contracts.findActiveByTenantId('t1', new Date());

const namesTheEnd = (contract, booking) =>
    contract.lineItems.some(
        (item) => item.sourceKey === `covered-add-on:${booking.id}:${TERM_END.toISOString()}`,
    );

const endsAtTheTermEnd = (booking) =>
    assert.deepEqual(
        cancellationOf(booking),
        [TERM_END, TERM_END],
        `${booking.id} did not end when the change took effect`,
    );

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('the preview of a change scheduled for the end of the term names what will end then', () => {
    test('DMS ends on 1 November 2027, with nothing credited and nothing charged now (Example O)', async (t) => {
        const { preview, booking } = await aTenant(t);

        const quoted = await preview('BUSINESS');

        assert.equal(quoted.isImmediate, false);
        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);
        assert.equal(quoted.addOnsEnding[0].subscriptionBundleId, booking().id);
        assert.equal(quoted.addOnsEnding[0].endsAt.getTime(), TERM_END.getTime());
        assert.equal(quoted.creditCurrency, null);
        assert.equal(quoted.dueNet, 0);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_AT_SCHEDULED_CHANGE',
                { bundleName: 'DMS', coveredBy: 'Business', date: '2027-11-01' },
            ],
        ]);
        assert.equal(
            quoted.warnings.find((one) => one.code === 'ADD_ON_ENDS_AT_SCHEDULED_CHANGE').message,
            'Business includes every feature of DMS, so DMS ends on 2027-11-01, when the change takes effect.',
        );
    });

    test('a downgrade whose plan still holds DMS names it as ending at the end of the term', async (t) => {
        const { preview } = await aTenant(t, { onPlan: 'BUSINESS' });

        const quoted = await preview('STANDARD_PLUS', 'YEARLY');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Standard Plus', 0]]);
    });

    test('a change of rhythm alone keeps the version, and names nothing it held twice before', async (t) => {
        const { preview } = await aTenant(t, { onPlan: 'STANDARD_PLUS' });

        const quoted = await preview('STANDARD_PLUS');

        assert.equal(quoted.isImmediate, false);
        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
    });

    test('an add-on the plan includes only in part stays, with no hint', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.archive] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
    });

    test('an add-on that adds to a quota stays, and the preview says the plan holds its features', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dmsPlus] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), [
            ['ADD_ON_FEATURES_IN_PLAN', { bundleName: 'DMS plus', coveredBy: 'Business' }],
        ]);
    });

    /** DMS in a later version that brings a feature Business lacks. */
    const DMS_2 = { ...ADD_ONS.dms, id: 'bv-dms-2', features: ['DMS', 'ARCHIVE_EXPORT'] };
    const withDms2 = (id) => (id === DMS_2.id ? DMS_2 : versionOf(id));
    /** The retirement of DMS v1 told to t1's booking, onto DMS_2 from `effectiveAt`. */
    const dmsRetiredOnto2 = (booking, effectiveAt) => ({
        subscriptionBundleId: booking.id,
        retiredBundleVersionId: ADD_ONS.dms.id,
        replacementBundleVersionId: DMS_2.id,
        effectiveAt: effectiveAt.toISOString(),
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('an add-on its own retirement moves, by then, onto a version the plan includes only in part is not named', async (t) => {
        const addOnsAhead = [];
        const tenant = await aTenant(t, { addOnVersions: withDms2, addOnsAhead });
        addOnsAhead.push(dmsRetiredOnto2(tenant.booking(), TERM_END));

        assert.deepEqual(endingIn(await tenant.preview('BUSINESS')), []);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('one its retirement moves only after then is named as ending', async (t) => {
        const addOnsAhead = [];
        const tenant = await aTenant(t, { addOnVersions: withDms2, addOnsAhead });
        addOnsAhead.push(dmsRetiredOnto2(tenant.booking(), DECEMBER_2027));

        assert.deepEqual(endingIn(await tenant.preview('BUSINESS')), [['DMS', 'Business', 0]]);
    });

    test('one cancelled for an earlier day is gone by then, and is not named', async (t) => {
        const tenant = await aTenant(t);
        Object.assign(tenant.booking(), {
            canceledAt: utc('2026-11-10'),
            canceledEffectiveAt: utc('2027-03-01'),
        });

        assert.deepEqual(endingIn(await tenant.preview('BUSINESS')), []);
    });

    test('one cancelled for a later day the store cannot bring forward runs on to it, paid twice', async (t) => {
        const tenant = await aTenant(t, { store: { endNow: false } });
        Object.assign(tenant.booking(), {
            canceledAt: utc('2026-11-10'),
            canceledEffectiveAt: DECEMBER_2027,
        });

        const quoted = await tenant.preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_OVERLAPS_UNTIL',
                { bundleName: 'DMS', coveredBy: 'Business', lastDay: '2027-11-30' },
            ],
        ]);
    });

    test('a subscription that ends by then takes its add-ons with it: nothing is named', async (t) => {
        const { preview } = await aTenant(t, {
            onPlan: 'BUSINESS',
            subscription: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: TERM_END },
        });

        assert.deepEqual(endingIn(await preview('STANDARD_PLUS', 'YEARLY')), []);
    });
});

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('scheduling the change cancels nothing', () => {
    test('DMS runs on uncancelled, and the answer names no add-on', async (t) => {
        const { schedule, booking, account, writes, store } = await aTenant(t);

        const answer = await schedule('BUSINESS', 'MONTHLY', { addOnsEnding: [booking().id] });

        assert.equal(writes.calls.scheduled.length, 1);
        assert.deepEqual(answer, {
            plan: 'STANDARD',
            billingCycle: 'YEARLY',
            pendingPlan: 'BUSINESS',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: TERM_END,
            pendingEffectiveDays: answer.pendingEffectiveDays,
            immediate: false,
        });
        assert.deepEqual(cancellationOf(booking()), [null, null]);
        assert.deepEqual(store.writes, []);
        assert.deepEqual(ends(account), []);
    });

    test('a change that would end others than shown is refused, and nothing is written', async (t) => {
        const tenant = await aTenant(t);

        await assert.rejects(
            tenant.schedule('BUSINESS', 'MONTHLY', { addOnsEnding: [] }),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );
        assert.equal(tenant.writes.calls.scheduled.length, 0);
    });

    test('a change made now that would end others than shown is refused the same way, and nothing is written', async (t) => {
        const tenant = await aTenant(t);

        await assert.rejects(
            tenant.schedule('BUSINESS', 'YEARLY', { addOnsEnding: [] }),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );
        assert.equal(tenant.writes.calls.changes.length, 0);
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
    });
});

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('the run that makes the change ends the add-ons it includes on its day', () => {
    test('DMS ends on 1 November 2027, its end is recorded and named in the contract of the change, and nothing of it is billed from then (Example O)', async (t) => {
        const { schedule, run, account, booking } = await aTenant(t);
        await schedule('BUSINESS');

        assert.deepEqual(await run(), { applied: 1 });

        assert.equal(account.subscription.plan, 'BUSINESS');
        endsAtTheTermEnd(booking());
        assert.deepEqual(ends(account), [[booking().id, TERM_END.toISOString()]]);
        assert.deepEqual(account.told.at(-1).content.by, {
            kind: 'plan-change',
            planKey: 'BUSINESS',
        });
        const contract = await contractInForce(account);
        assert.equal(contract.effectiveFrom.getTime(), TERM_END.getTime());
        assert.ok(namesTheEnd(contract, booking()), 'the contract does not name the end');
        assert.ok(
            !contract.lineItems.some((item) => item.sourceVersionId === ADD_ONS.dms.id),
            'the contract still bills DMS',
        );
    });

    test('a run that comes days late ends DMS on the day all the same, whose month from then was charged by no renewal before it', async (t) => {
        const { schedule, run, charge, account, booking } = await aTenant(t);
        await schedule('BUSINESS');
        rollAddOnsIntoTheNewTerm(account);
        await charge(at('2027-11-01T00:05:00.000Z'));

        await run(LATE);
        await charge(at('2027-11-03T04:25:00.000Z'));

        endsAtTheTermEnd(booking());
        assert.deepEqual(ends(account), [[booking().id, TERM_END.toISOString()]]);
        assert.deepEqual(credits(account), []);
        const chargedFrom = account.ledger.rows
            .filter((charge) => charge.periodStart >= TERM_END)
            .map((charge) => [charge.source, charge.amountNet]);
        assert.deepEqual(chargedFrom, [['plan', 99]]);
    });

    test('a month of DMS that began before the day is credited from it on the invoice of the change, however late the run comes', async (t) => {
        const { schedule, run, charge, account, booking } = await aTenant(t);
        await schedule('BUSINESS');
        // Billed on the 15th: 14 of the 31 days are left on 1 November.
        Object.assign(booking(), {
            currentPeriodStart: utc('2027-10-15'),
            currentPeriodEnd: utc('2027-11-15'),
        });
        await charge(utc('2027-10-15'));

        await run(LATE);
        await charge(at('2027-11-03T04:25:00.000Z'));

        endsAtTheTermEnd(booking());
        assert.deepEqual(credits(account), [[booking().id, -6.77]]);
        const invoice = invoiceAt(account, await contractInForce(account), TERM_END);
        assert.deepEqual(invoice.charges.at(-1), ['credit', 'bundle', -6.77]);
    });

    test('one held by a minimum term past that day ends all the same', async (t) => {
        const tenant = await aTenant(t);
        tenant.booking().minimumTermEndsAt = utc('2028-06-01');
        await tenant.schedule('BUSINESS');

        await tenant.run();

        endsAtTheTermEnd(tenant.booking());
    });

    test('one cancelled after the change was scheduled, for a later day, has that day brought forward', async (t) => {
        const tenant = await aTenant(t);
        await tenant.schedule('BUSINESS');
        Object.assign(tenant.booking(), {
            canceledAt: utc('2027-05-10'),
            canceledEffectiveAt: DECEMBER_2027,
        });

        await tenant.run();

        endsAtTheTermEnd(tenant.booking());
        assert.deepEqual(tenant.store.writes, [['endNow', tenant.booking().id, TERM_END]]);
    });

    test('one cancelled for a later day that the store cannot bring forward runs to that day, and nothing is recorded', async (t) => {
        const tenant = await aTenant(t, { store: { endNow: false } });
        await tenant.schedule('BUSINESS');
        Object.assign(tenant.booking(), {
            canceledAt: utc('2027-05-10'),
            canceledEffectiveAt: DECEMBER_2027,
        });

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(tenant.booking()), [utc('2027-05-10'), DECEMBER_2027]);
        assert.deepEqual(ends(tenant.account), []);
    });

    test('one booked after the day, before a run that comes late, ends when it began and never before', async (t) => {
        const { schedule, run, account } = await aTenant(t, { addOns: [] });
        await schedule('BUSINESS');
        const booked = utc('2027-11-02');
        const dms = account.book({
            bundleVersionId: ADD_ONS.dms.id,
            startedAt: booked,
            currentPeriodStart: booked,
            currentPeriodEnd: utc('2027-12-02'),
            createdAt: booked,
        });

        assert.deepEqual(await run(LATE), { applied: 1 });

        assert.deepEqual(cancellationOf(dms), [booked, booked]);
        assert.deepEqual(ends(account), [[dms.id, booked.toISOString()]]);
    });

    test('one that could not run beside the new plan ends with the change, and holds it up no day', async (t) => {
        const { dmsStandardOnly } = ADD_ONS;
        const tenant = await aTenant(t, { addOns: [dmsStandardOnly] });
        // Scheduled where nothing asked whether the add-on can run there, as
        // the platform's own route does.
        Object.assign(tenant.account.subscription, {
            pendingPlan: 'BUSINESS',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: TERM_END,
            pendingChangeVersionId: 'pv-business',
        });

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const booking = tenant.booking(dmsStandardOnly);
        endsAtTheTermEnd(booking);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(namesTheEnd(await contractInForce(tenant.account), booking), true);
        assert.deepEqual(tenant.audited, []);
    });

    test('one cancelled after the change was scheduled, for an earlier day, is left as it is', async (t) => {
        const tenant = await aTenant(t);
        await tenant.schedule('BUSINESS');
        Object.assign(tenant.booking(), {
            canceledAt: utc('2027-02-10'),
            canceledEffectiveAt: utc('2027-03-01'),
        });

        await tenant.run();

        assert.deepEqual(tenant.store.writes, []);
        assert.deepEqual(ends(tenant.account), []);
    });

    for (const [what, addOn] of [
        ['includes only in part', ADD_ONS.archive],
        ['includes, but which adds to a quota', ADD_ONS.dmsPlus],
    ]) {
        test(`an add-on the plan ${what} runs on`, async (t) => {
            const tenant = await aTenant(t, { addOns: [addOn] });
            await tenant.schedule('BUSINESS');

            assert.deepEqual(await tenant.run(), { applied: 1 });

            assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [null, null]);
            assert.deepEqual(tenant.store.writes, []);
        });
    }

    test('a change of rhythm alone ends nothing it held twice before', async (t) => {
        const tenant = await aTenant(t, { onPlan: 'STANDARD_PLUS' });
        await tenant.schedule('STANDARD_PLUS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.billingCycle, 'MONTHLY');
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
    });

    test('a change that replaced the one which would have ended DMS ends nothing, and leaves nothing cancelled', async (t) => {
        const tenant = await aTenant(t);
        await tenant.schedule('BUSINESS');
        await tenant.schedule('STANDARD');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
        assert.deepEqual(tenant.store.writes, []);
    });

    test('a newer version of the plan that takes something away ends DMS it includes, on its day', async (t) => {
        const tenant = await aTenant(t);
        Object.assign(tenant.account.subscription, {
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: TERM_END,
            pendingChangeVersionId: STANDARD_2.id,
        });

        assert.deepEqual(await tenant.run(), { applied: 1 });

        endsAtTheTermEnd(tenant.booking());
        assert.deepEqual(tenant.account.told.at(-1).content.by, {
            kind: 'version-switch',
            planKey: 'STANDARD',
        });
    });

    test('a second run ends nothing more and records nothing more', async (t) => {
        const tenant = await aTenant(t);
        await tenant.schedule('BUSINESS');

        await tenant.run();
        assert.deepEqual(await tenant.run(at('2027-11-02T04:20:00.000Z')), { applied: 0 });

        assert.equal(tenant.store.writes.length, 1);
        assert.equal(ends(tenant.account).length, 1);
    });
});

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('a change whose add-ons cannot all be ended stays due, with the old plan and every add-on', () => {
    test('where the contract cannot be written, neither the change nor the end of DMS is; the next run makes both, recording the end once', async (t) => {
        const tenant = await aTenant(t, { freeze: { fails: 1 } });
        await tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
        assert.deepEqual(ends(tenant.account), []);
        assert.equal(tenant.audited.at(-1).changes.reason, 'contract-not-written');

        assert.deepEqual(await tenant.run(at('2027-11-02T04:20:00.000Z')), { applied: 1 });

        endsAtTheTermEnd(tenant.booking());
        assert.deepEqual(ends(tenant.account), [[tenant.booking().id, TERM_END.toISOString()]]);
        assert.ok(namesTheEnd(await contractInForce(tenant.account), tenant.booking()));
    });

    test('a booking another request cancelled first leaves the change due for the next run, and nothing changed', async (t) => {
        const tenant = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });
        await tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
        assert.equal((await tenant.account.contracts.list({ tenantId: 't1' })).length, 1);
        assert.deepEqual(tenant.audited, [], 'a booking that moved is no failure to record');
    });

    // The lock reads the bookings first, to compare them; the change reads
    // them after it, for what it ends.
    for (const [whose, readsBefore, reason] of [
        ['by the lock', 0, 'failed'],
        ['for what the change ends', 1, 'add-ons-not-ended'],
    ]) {
        test(`add-ons that cannot be read ${whose} leave the change due, unwritten, recorded as ${reason}`, async (t) => {
            const tenant = await aTenant(t);
            await tenant.schedule('BUSINESS');
            const read = tenant.store.listActiveBySubscription.bind(tenant.store);
            let reads = 0;
            tenant.store.listActiveBySubscription = async (...args) => {
                if (reads++ >= readsBefore) throw new Error('connection reset');
                return read(...args);
            };

            assert.deepEqual(await tenant.run(), { applied: 0 });

            assert.equal(tenant.account.subscription.plan, 'STANDARD');
            assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
            assert.equal(tenant.writes.calls.changes.length, 0);
            const { changes } = tenant.audited.at(-1);
            assert.deepEqual([changes.reason, changes.error], [reason, 'Error: connection reset']);
        });
    }

    test('a store that fails leaves the change due with DMS running, and the failure is recorded; the run does not throw', async (t) => {
        const tenant = await aTenant(t, {
            store: { fails: { 'booking-1': new Error('connection reset') } },
        });
        await tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(cancellationOf(tenant.booking()), [null, null]);
        assert.equal(tenant.audited.at(-1).action, 'SCHEDULED_PLAN_CHANGE_FAILED');
        assert.equal(tenant.audited.at(-1).changes.reason, 'add-ons-not-ended');
    });
});

describe('where an installation makes its scheduled changes, the run that ends their add-ons is there', () => {
    test('starts through the platform module, with what it weighs and ends the add-ons by', async () => {
        const options = everythingOnOptions();
        options.tenantBilling = {
            ...options.tenantBilling,
            pendingPlanQueryPort: { findDuePendingPlanChanges: async () => [] },
        };
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(options))],
        }).compile();

        // Required in the container: had the module not provided them, it
        // would not have started.
        assert.ok(
            moduleRef.get(PendingPlanMaterializationService, { strict: false }) instanceof
                PendingPlanMaterializationService,
        );
        await moduleRef.close();
    });
});
