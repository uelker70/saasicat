// The move a retirement makes at its date ends the add-ons running beside the
// plan that the replacement includes whole, together with the add-ons that
// stay: on the date itself, however late the run that makes the move comes.
// A period of such an add-on charged from the date before the move was made is
// credited whole on the invoice of the move, beside the replacement's first
// period. What the move cannot end — a store that fails, a booking another
// request moved — leaves the subscription on the version retired, with every
// add-on running, for the next run to move.
//
// Every case runs on STANDARD version 1 at 49 a month from 1 January 2027,
// with its add-ons booked and charged from that day, retired onto version 2
// (55 a month, with DMS) from 1 February 2027. The move service, the contract
// freeze, the account and the end of a booking are the platform's own; the
// stores are kept in memory (`helpers/charge-journal.js`,
// `helpers/covered-add-ons.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled } from '@saasicat/core';
import {
    AddOnsBesideAChangeService,
    CoveredAddOnEndService,
    RetirementMoveService,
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
    ends,
    entitlementsOf,
    noticeStoreOver,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './helpers/covered-add-ons.js';
import { auditLogFailing } from './helpers/audit-log.js';
import { version } from './helpers/version-offers.js';

const JANUARY = utc('2027-01-01');
/** The date version 1 is retired on: the end of the January term. */
const RETIRED_ON = utc('2027-02-01');
const MARCH = utc('2027-03-01');
const at = (iso) => new Date(iso);
/** Fifteen minutes after the date: when the run every quarter of an hour moves it. */
const ON_TIME = at('2027-02-01T00:15:00.000Z');

const standard = (id, number, monthlyNet, features) =>
    version({
        id,
        version: number,
        features: ['EXPORT', ...features],
        quotas: {},
        monthlyNet: monthlyNet.toFixed(2),
        yearlyNet: (monthlyNet * 10).toFixed(2),
    });
const V1 = standard('pv-1', 1, 49, []);
/** The replacement: version 2, which includes DMS (Example H). */
const V2 = standard('pv-2', 2, 55, ['DMS']);
/** A replacement that includes everything Premium Allround brings (Example M). */
const V2_WITH_ALL = standard('pv-2', 2, 99, ['DMS', 'CALENDAR', 'AUDIT']);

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

/** The notice the subscription was told: version 1 retired onto `replacement` from the date. */
function noticeOf(replacement) {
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
        addOnsEnding: [],
        addOnsOverlapping: [],
    };
}

/**
 * A tenant on STANDARD version 1 with `addOns` booked and charged from 1
 * January, told that version 1 is retired onto `replacement` from 1 February,
 * and the run that moves it.
 */
async function aTenant(
    t,
    {
        replacement = V2,
        addOns = [ADD_ONS.dms],
        subscription = {},
        store: storeOptions = {},
        freeze: freezeOptions = {},
        addOnVersions = versionOf,
        addOnsAhead = [],
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: JANUARY.getTime() });
    const versions = [V1, replacement];
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            planVersion: { id: 'pv-1', planId: 'STANDARD' },
            startedAt: JANUARY,
            currentPeriodStart: JANUARY,
            currentPeriodEnd: RETIRED_ON,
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
    if (!trial) {
        await account.contract({
            effectiveFrom: JANUARY,
            lineItems: [
                line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-1' }),
                ...addOns.map((addOn) => addOnLine(addOn)),
            ],
        });
    }
    for (const addOn of addOns) {
        account.book({
            bundleVersionId: addOn.id,
            startedAt: JANUARY,
            currentPeriodStart: JANUARY,
            currentPeriodEnd: RETIRED_ON,
            createdAt: JANUARY,
        });
    }
    if (!trial) await account.charge(JANUARY);
    const notice = noticeOf(replacement);
    account.told.push({
        tenantId: 't1',
        subscriptionId: 'sub-1',
        kind: 'version-retired',
        subject: 'pv-1',
        content: notice,
        delivery: { recipients: ['admin@example.com'], channel: 'email' },
    });

    const plans = {
        catalog: CATALOG,
        repository: { findVersionById: async (id) => versions.find((row) => row.id === id) },
        boundVersionOf: (sub) => versions.find((row) => row.id === sub.planVersion?.id),
    };
    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account, plans);
    const freeze = contractFreezeOver(account, store, entitlements, plans, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const notices = noticeStoreOver(account);
    const usage = {
        findForTenant: async () => ({ ...account.subscription }),
        listBoundToVersion: async (id) =>
            account.subscription.planVersion?.id === id
                ? [{ tenantId: 't1', subscription: { ...account.subscription } }]
                : [],
    };
    const audited = [];
    const writes = subscriptionStore(account, t, {
        versionIdOf: (input) => input.quotedPlanVersionId,
    });
    const service = new RetirementMoveService(
        usage,
        notices,
        writes,
        entitlements,
        null,
        freeze,
        account.service,
        auditLogFailing(audited, 0),
        null,
        new AddOnsBesideAChangeService(
            store,
            { findVersionById: async (id) => addOnVersions(id) },
            account.service,
            givenPlanCatalogSource(CATALOG),
            null,
            null,
            null,
            { of: async (subscriptionId) => (subscriptionId === 'sub-1' ? addOnsAhead : []) },
        ),
        new CoveredAddOnEndService(transactionsOver(account), store, notices),
    );
    return {
        account,
        store,
        audited,
        /** Runs the move at `now`, as the run every quarter of an hour does. */
        async run(now = ON_TIME) {
            t.mock.timers.setTime(now.getTime());
            return service.moveDue(now);
        },
        /** Brings the account up to date at `now`, a new period from the date begun. */
        async charge(now) {
            t.mock.timers.setTime(now.getTime());
            return account.charge(now);
        },
    };
}

/** Rolls the subscription and its add-ons into the period from the date, as a renewal does. */
function rollIntoFebruary(account) {
    account.roll(RETIRED_ON, MARCH);
    for (const booking of account.bookings) {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= RETIRED_ON) {
            continue;
        }
        booking.currentPeriodStart = RETIRED_ON;
        booking.currentPeriodEnd = MARCH;
    }
}

/** The contract the move wrote: the one in force once it ran. */
const moveContractOf = (account) => account.contracts.findActiveByTenantId('t1', new Date());

const namesTheEnd = (contract, booking) =>
    contract.lineItems.some(
        (item) => item.sourceKey === `covered-add-on:${booking.id}:${RETIRED_ON.toISOString()}`,
    );

const endsAtTheDate = (booking) =>
    assert.deepEqual(
        cancellationOf(booking),
        [RETIRED_ON, RETIRED_ON],
        `${booking.id} did not end on the date`,
    );

// @requirement SC-SUB-054 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('the move at the date ends the add-ons the replacement includes', () => {
    test('DMS ends on the date, its end is recorded and named in the contract, and nothing of it is charged from the date (Example H)', async (t) => {
        const { account, run, charge } = await aTenant(t);
        const dms = account.bookings[0];

        assert.deepEqual(await run(), { moved: 1, failed: 0 });
        rollIntoFebruary(account);
        await charge(at('2027-02-01T00:20:00.000Z'));

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        endsAtTheDate(dms);
        assert.deepEqual(ends(account), [[dms.id, RETIRED_ON.toISOString()]]);
        assert.equal(account.told.at(-1).content.by.kind, 'retirement-move');
        const contract = await moveContractOf(account);
        assert.ok(namesTheEnd(contract, dms), 'the contract does not name the end');
        assert.ok(
            !contract.lineItems.some((item) => item.sourceVersionId === ADD_ONS.dms.id),
            'the contract still bills DMS',
        );
        assert.deepEqual(
            account.entries().filter(([start]) => start === '2027-02-01'),
            [['2027-02-01', 'plan', 'renewal', 55]],
        );
        assert.deepEqual(credits(account), []);
    });

    test('a period of DMS charged from the date before the move is credited whole, on one invoice with the replacement’s first period (Example H)', async (t) => {
        const { account, run, charge } = await aTenant(t);
        const dms = account.bookings[0];
        rollIntoFebruary(account);
        await charge(at('2027-02-01T00:05:00.000Z'));

        await run();
        await charge(at('2027-02-01T00:20:00.000Z'));

        endsAtTheDate(dms);
        assert.deepEqual(credits(account), [[dms.id, -15]]);
        const contract = await moveContractOf(account);
        assert.deepEqual(invoiceAt(account, contract, RETIRED_ON), {
            charges: [
                ['renewal', 'plan', 55],
                ['credit', 'bundle', -15],
            ],
            totalNet: 40,
        });
    });

    test('a run that comes days late ends DMS on the date all the same, and credits the whole period charged from it', async (t) => {
        const { account, run, charge } = await aTenant(t);
        const dms = account.bookings[0];
        rollIntoFebruary(account);
        await charge(at('2027-02-01T00:05:00.000Z'));

        await run(at('2027-02-03T09:00:00.000Z'));
        await charge(at('2027-02-03T09:05:00.000Z'));

        endsAtTheDate(dms);
        assert.deepEqual(ends(account), [[dms.id, RETIRED_ON.toISOString()]]);
        assert.deepEqual(credits(account), [[dms.id, -15]]);
    });

    test('an add-on held twice before ends as well, as does one under a minimum term (Example M)', async (t) => {
        const { account, run } = await aTenant(t, {
            replacement: V2_WITH_ALL,
            addOns: [ADD_ONS.premium, ADD_ONS.dms],
        });
        const [premium, dms] = account.bookings;
        dms.minimumTermEndsAt = utc('2027-12-01');

        await run();

        endsAtTheDate(premium);
        endsAtTheDate(dms);
        assert.deepEqual(
            ends(account)
                .map(([id]) => id)
                .sort(),
            [dms.id, premium.id].sort(),
        );
    });

    test('one cancelled for a later day ends on the date, brought forward', async (t) => {
        const { account, run, store } = await aTenant(t);
        const dms = account.bookings[0];
        Object.assign(dms, { canceledAt: utc('2027-01-10'), canceledEffectiveAt: MARCH });

        await run();

        endsAtTheDate(dms);
        assert.deepEqual(store.writes, [['endNow', dms.id, RETIRED_ON]]);
    });

    test('one cancelled for a later day that the store cannot bring forward runs to that day, and nothing is recorded (N4a)', async (t) => {
        const { account, run } = await aTenant(t, { store: { endNow: false } });
        const dms = account.bookings[0];
        Object.assign(dms, { canceledAt: utc('2027-01-10'), canceledEffectiveAt: MARCH });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.deepEqual(cancellationOf(dms), [utc('2027-01-10'), MARCH]);
        assert.deepEqual(ends(account), []);
    });

    test('one booked after the date, before a run that comes late, ends when it began and never before', async (t) => {
        const { account, run } = await aTenant(t, { addOns: [] });
        const booked = utc('2027-02-02');
        const dms = account.book({
            bundleVersionId: ADD_ONS.dms.id,
            startedAt: booked,
            currentPeriodStart: booked,
            currentPeriodEnd: utc('2027-03-02'),
            createdAt: booked,
        });

        assert.deepEqual(await run(at('2027-02-03T09:00:00.000Z')), { moved: 1, failed: 0 });

        assert.deepEqual(cancellationOf(dms), [booked, booked]);
        assert.deepEqual(ends(account), [[dms.id, booked.toISOString()]]);
    });

    test('one that ends on the date or before is left as it is', async (t) => {
        const { account, run, store } = await aTenant(t);
        const dms = account.bookings[0];
        Object.assign(dms, { canceledAt: utc('2027-01-10'), canceledEffectiveAt: RETIRED_ON });

        await run();

        assert.deepEqual(store.writes, []);
        assert.deepEqual(ends(account), []);
    });

    for (const [what, addOn] of [
        ['includes only in part', ADD_ONS.archive],
        ['includes, but which adds to a quota', ADD_ONS.dmsPlus],
    ]) {
        test(`an add-on the replacement ${what} runs on`, async (t) => {
            const { account, run, store } = await aTenant(t, { addOns: [addOn] });

            assert.deepEqual(await run(), { moved: 1, failed: 0 });

            assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
            assert.deepEqual(store.writes, []);
        });
    }

    /** DMS in a later version that brings a feature the replacement lacks. */
    const DMS_2 = { ...ADD_ONS.dms, id: 'bv-dms-2', features: ['DMS', 'ARCHIVE_EXPORT'] };
    const withDms2 = (id) => (id === DMS_2.id ? DMS_2 : versionOf(id));

    test('an add-on set to continue, from the date, on a version the replacement includes only in part runs on', async (t) => {
        const { account, run, store } = await aTenant(t, { addOnVersions: withDms2 });
        Object.assign(account.bookings[0], {
            pendingBundleVersionId: DMS_2.id,
            pendingVersionEffectiveAt: RETIRED_ON,
        });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(store.writes, []);
    });

    test('one set to continue on that version only after the date ends on the date', async (t) => {
        const { account, run } = await aTenant(t, { addOnVersions: withDms2 });
        Object.assign(account.bookings[0], {
            pendingBundleVersionId: DMS_2.id,
            pendingVersionEffectiveAt: MARCH,
        });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        endsAtTheDate(account.bookings[0]);
    });

    /** The retirement of DMS v1 told to t1's booking, onto DMS_2 from `effectiveAt`. */
    const dmsRetiredOnto2 = (account, effectiveAt) => [
        {
            subscriptionBundleId: account.bookings[0].id,
            retiredBundleVersionId: ADD_ONS.dms.id,
            replacementBundleVersionId: DMS_2.id,
            effectiveAt: effectiveAt.toISOString(),
        },
    ];

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('an add-on whose own retirement moves it, by the date, onto a version the replacement includes only in part runs on', async (t) => {
        const addOnsAhead = [];
        const { account, run, store } = await aTenant(t, { addOnVersions: withDms2, addOnsAhead });
        addOnsAhead.push(...dmsRetiredOnto2(account, RETIRED_ON));

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(store.writes, []);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('one its retirement moves only after the date ends on the date', async (t) => {
        const addOnsAhead = [];
        const { account, run } = await aTenant(t, { addOnVersions: withDms2, addOnsAhead });
        addOnsAhead.push(...dmsRetiredOnto2(account, MARCH));

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        endsAtTheDate(account.bookings[0]);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('one its retirement moves onto that version, and a switch it took then moves on to one the replacement includes, both by the date, ends on the date', async (t) => {
        // The switch lands after the retirement's date, so it is made from the
        // replacement: the version the booking runs on at the date is the
        // switch's.
        const DMS_3 = { ...ADD_ONS.dms, id: 'bv-dms-3' };
        const addOnsAhead = [];
        const { account, run } = await aTenant(t, {
            addOnVersions: (id) => (id === DMS_3.id ? DMS_3 : withDms2(id)),
            addOnsAhead,
        });
        addOnsAhead.push(...dmsRetiredOnto2(account, utc('2027-01-20')));
        Object.assign(account.bookings[0], {
            pendingBundleVersionId: DMS_3.id,
            pendingVersionEffectiveAt: RETIRED_ON,
        });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        endsAtTheDate(account.bookings[0]);
    });

    test('an add-on whose version cannot be read runs on, and the subscription moves', async (t) => {
        const { account, run } = await aTenant(t, { addOnVersions: () => null });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        assert.equal(account.subscription.planVersion.id, 'pv-2');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
    });

    test('a trial moves with DMS ended on the date, and nothing recorded or credited', async (t) => {
        const { account, run } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: MARCH },
        });

        assert.deepEqual(await run(), { moved: 1, failed: 0 });

        endsAtTheDate(account.bookings[0]);
        assert.deepEqual(ends(account), []);
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('a second run ends nothing more and records nothing more', async (t) => {
        const { account, run, store } = await aTenant(t);

        await run();
        assert.deepEqual(await run(at('2027-02-01T00:30:00.000Z')), { moved: 0, failed: 0 });

        assert.equal(store.writes.length, 1);
        assert.equal(ends(account).length, 1);
    });
});

// @requirement SC-SUB-054 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('a move whose add-ons cannot all be ended stays due', () => {
    test('where the contract cannot be written, the move and DMS go back; the next run makes both, recording the end once', async (t) => {
        const { account, run, charge, audited } = await aTenant(t, { freeze: { fails: 1 } });
        const dms = account.bookings[0];

        assert.deepEqual(await run(), { moved: 0, failed: 1 });
        assert.equal(account.subscription.planVersion.id, 'pv-1');
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.equal(audited.at(-1).changes.reason, 'contract-not-written');

        assert.deepEqual(await run(at('2027-02-01T00:30:00.000Z')), { moved: 1, failed: 0 });
        rollIntoFebruary(account);
        await charge(at('2027-02-01T00:35:00.000Z'));

        endsAtTheDate(dms);
        assert.deepEqual(ends(account), [[dms.id, RETIRED_ON.toISOString()]]);
        assert.ok(namesTheEnd(await moveContractOf(account), dms));
    });

    test('a booking another request cancelled first leaves the subscription on the version retired for the next run', async (t) => {
        const { account, run } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        const outcome = await run();

        assert.deepEqual(outcome, { moved: 0, failed: 0 });
        assert.equal(account.subscription.planVersion.id, 'pv-1');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
    });

    test('a store that fails leaves the subscription on the version retired with DMS running, and the failure is recorded', async (t) => {
        const { account, run, audited } = await aTenant(t, {
            store: { fails: { 'booking-1': new Error('connection reset') } },
        });

        assert.deepEqual(await run(), { moved: 0, failed: 1 });

        assert.equal(account.subscription.planVersion.id, 'pv-1');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.equal(audited.at(-1).action, 'PLAN_VERSION_RETIREMENT_MOVE_FAILED');
        assert.equal(audited.at(-1).changes.reason, 'add-ons-not-ended');
    });
});
