// A checkout offer concluded for a tenant that already has add-ons running —
// booked in its trial, before any contract — and what becomes of each: one the
// offer names is the offer's own; one the offer's plan and add-ons, with the
// add-ons that stay, hold whole ends as the offer is concluded; every other one
// runs on, named by the offer's contract and charged from it.
//
// Every case runs on a tenant in a trial from 1 November 2026 that concludes on
// 16 November; the application starts its paid month there in `within`. The
// offer service, the contract service, the account and the end of a booking
// are the platform's own; the stores are kept in memory
// (`helpers/charge-journal.js`, `helpers/covered-add-ons.js`).

// @requirement SC-MKT-036 — An offer's contract names the add-ons beside it, each on the version it runs on

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { subscriptionBundleAlreadyCancelled } from '@saasicat/core';

import { AddOnsBesideAChangeService } from '../dist/billing/index.js';
import { storeSecretsInPlainText } from '../dist/index.js';
import { CheckoutOfferService, SaaSiCatModule } from '../dist/platform/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriberShrinkRepository,
    FakeSubscriptionContractRepository,
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
    FakeTenantDeletionRepository,
} from '../dist/testing/index.js';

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
import {
    ADD_ONS,
    RENAMING,
    addOn,
    bookingStore,
    cancellationOf,
    contractFreezeOver,
    credits,
    ends,
    entitlementsOf,
    refusedWith,
} from './helpers/covered-add-ons.js';
import { discoveryWhere } from './helpers/features-of-the-code.js';
import { aDeletion } from './helpers/installation-mark.js';
import { ISSUER } from './helpers/invoice-run.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { anExport } from './helpers/tenant-data-export.js';
import { noticeRecord, sendingPort } from './helpers/version-notices.js';

const TRIAL = utc('2026-11-01');
const BOOKED = utc('2026-11-05');
const CONCLUDED = utc('2026-11-16');
const MONTH_END = utc('2026-12-16');

/** STANDARD as the offer sells it (`PLAN_VERSION`): the dashboard, 49 a month. */
const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    tagline: '',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: {},
    features: PLAN_VERSION.features,
};
const PLAN_WORLD = {
    catalog: {
        schemaVersion: 1,
        app: { name: 'Test App' },
        currency: 'EUR',
        vatRate: 19,
        plans: [STANDARD],
    },
    boundVersionOf: (subscription) =>
        boundPlanVersion(STANDARD, subscription.planVersion?.id ?? PLAN_VERSION.id),
};

/**
 * A tenant in its trial on STANDARD with `running` booked on 5 November, and an
 * offer service that concludes for it on 16 November. `replacing` names, for
 * each feature the code says replaced another, the one it replaced;
 * `discovery` is that as the service reads it.
 */
async function aTenantInItsTrial(
    t,
    {
        running = [ADD_ONS.calendar],
        cancelled = {},
        store: storeOptions = {},
        ends = true,
        replacing = {},
        discovery = discoveryWhere(replacing),
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: CONCLUDED.getTime() });
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            status: 'TRIAL',
            plan: 'STANDARD',
            planVersion: { id: PLAN_VERSION.id, planId: 'STANDARD' },
            startedAt: TRIAL,
            trialEndsAt: CONCLUDED,
            currentPeriodStart: TRIAL,
            currentPeriodEnd: CONCLUDED,
            // The paid month runs from the day the offer is concluded.
            billingAnchorDay: 16,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
    });
    for (const version of running) {
        // A booking of the trial, its period aligned to the plan's when the
        // paid month begins, as the application's renewal does.
        account.book({
            bundleVersionId: version.id,
            startedAt: BOOKED,
            currentPeriodStart: CONCLUDED,
            currentPeriodEnd: MONTH_END,
            createdAt: BOOKED,
            ...cancelled[version.id],
        });
    }
    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account, PLAN_WORLD);
    freezeOfJournal.freeze = contractFreezeOver(account, store, entitlements, PLAN_WORLD);

    const subscribers = new SubscriberService(fakeSubscriberRepo(['t1']), OFFER_CATALOG);
    const bundles = fakeBundleRepo([
        ...Object.values(ADD_ONS),
        ...Object.values(RENAMING),
        BUSINESS_ONLY,
        CALENDAR_2,
        CALENDAR_WITH_DMS,
    ]);
    const invalidated = [];
    const offers = fakeOfferRepo();
    // A throw puts the offer back, as a database rolls back its consume. The
    // contract store is not put back: the cases that throw after a contract
    // is written read nothing from it afterwards.
    const transactions = {
        /** Runs once, ahead of the next transaction: another call in between. */
        before: null,
        async run(fn) {
            const before = transactions.before;
            transactions.before = null;
            if (before) await before();
            const saved = offers.snapshot();
            try {
                return await fn({ id: 'tx-1' });
            } catch (error) {
                offers.restore(saved);
                throw error;
            }
        },
    };
    const { service } = buildOfferService({
        repo: offers,
        plans: fakePlanRepo({ versions: [PLAN_VERSION], plans: [PLAN] }),
        bundles,
        discovery,
        contracts: new SubscriptionContractService(account.contracts, subscribers),
        transactions,
        subscribers,
        subscriptionUsage: {
            findForTenant: async (tenantId) => (tenantId === 't1' ? account.subscription : null),
        },
        bookings: store,
        // What a standing `CheckoutOfferModule` leaves out: then nothing ends.
        addOnsBeside: ends
            ? new AddOnsBesideAChangeService(store, bundles, null, null, null, {
                  invalidateTenant: (tenantId) => invalidated.push(tenantId),
              })
            : null,
    });
    /** An open offer of STANDARD with `bundleVersionIds`. */
    const anOffer = (bundleVersionIds = []) =>
        service.create({ planKey: 'STANDARD', billingCycle: 'monthly', bundleVersionIds });
    /**
     * Concludes an offer of STANDARD with `bundleVersionIds`, starting the
     * paid month in `within`; `options` are passed on to `conclude`.
     */
    async function conclude(bundleVersionIds = [], options = {}, within = startThePaidMonth) {
        const offer = await anOffer(bundleVersionIds);
        return service.conclude(
            offer.id,
            { tenantId: 't1', effectiveFrom: CONCLUDED, ...options },
            within,
        );
    }
    async function startThePaidMonth() {
        Object.assign(account.subscription, {
            status: 'ACTIVE',
            currentPeriodStart: CONCLUDED,
            currentPeriodEnd: MONTH_END,
        });
    }
    return { account, store, service, conclude, anOffer, invalidated, transactions };
}

/** An add-on sold beside BUSINESS alone: it cannot run beside STANDARD. */
const BUSINESS_ONLY = addOn('bv-business-only', 'Fleet', ['FLEET'], 8, {
    compatibility: { planIds: ['BUSINESS'] },
});

/** Calendar in a second version: the same add-on as `ADD_ONS.calendar`. */
const CALENDAR_2 = { ...ADD_ONS.calendar, id: 'bv-calendar-2', version: 2 };

/** Calendar in a version that brings DMS: it holds the DMS add-on whole. */
const CALENDAR_WITH_DMS = {
    ...ADD_ONS.calendar,
    id: 'bv-calendar-dms',
    version: 2,
    features: ['CALENDAR', 'DMS'],
};

/** Rolls the plan and every booking on to the month from 16 December, as a renewal does. */
function rollToDecember(account) {
    account.roll(MONTH_END, utc('2027-01-16'));
    for (const booking of account.bookings) {
        booking.currentPeriodStart = MONTH_END;
        booking.currentPeriodEnd = utc('2027-01-16');
    }
}

/** The add-on lines a contract names, by the version each is for. */
const addOnLinesOf = (contract) =>
    contract.lineItems
        .filter((item) => item.kind === 'bundle')
        .map((item) => [item.sourceVersionId, item.priceNet]);

describe('an add-on running beside an offer that neither names nor holds it', () => {
    test('is named by the contract the offer concludes', async (t) => {
        const { conclude } = await aTenantInItsTrial(t);

        const { contract } = await conclude([]);

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.calendar.id, 10]]);
    });

    test('is named in the rhythm of its booking, beside an offer billed yearly', async (t) => {
        const { account, service } = await aTenantInItsTrial(t);
        account.bookings[0].billingCycle = 'MONTHLY';
        const offer = await service.create({
            planKey: 'STANDARD',
            billingCycle: 'yearly',
            bundleVersionIds: [],
        });

        const { contract } = await service.conclude(
            offer.id,
            { tenantId: 't1', effectiveFrom: CONCLUDED },
            async () => {},
        );

        assert.deepEqual(
            contract.lineItems
                .filter((item) => item.kind === 'bundle')
                .map((item) => [item.sourceVersionId, item.billingCycle, item.priceNet]),
            [[ADD_ONS.calendar.id, 'monthly', 10]],
        );
    });

    test('is charged its first paid month beside the plan', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t);

        await conclude([]);
        await account.charge(utc('2026-11-17'));

        assert.deepEqual(account.entries(), [
            ['2026-11-16', 'bundle', 'bundleBooking', 10],
            ['2026-11-16', 'plan', 'activation', 49],
        ]);
    });

    test('and every month after it, from the same contract', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t);

        const { contract } = await conclude([]);
        await account.charge(utc('2026-11-17'));
        rollToDecember(account);
        await account.charge(utc('2026-12-17'));

        assert.deepEqual(
            account.ledger.rows
                .filter((row) => row.source === 'bundle')
                .map((row) => [
                    row.periodStart.toISOString().slice(0, 10),
                    row.contractId,
                    row.amountNet,
                ]),
            [
                ['2026-11-16', contract.id, 10],
                ['2026-12-16', contract.id, 10],
            ],
        );
        assert.equal((await account.contracts.list({ tenantId: 't1' })).length, 1);
    });

    test('is counted in the contract’s totals, after the offer’s own lines', async (t) => {
        const { conclude } = await aTenantInItsTrial(t);

        const { contract } = await conclude([]);

        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceVersionId, item.priceGross]),
            [
                ['plan', PLAN_VERSION.id, 58.31],
                ['bundle', ADD_ONS.calendar.id, 11.9],
            ],
        );
        assert.deepEqual(
            [
                contract.priceSnapshot.subtotalNet,
                contract.priceSnapshot.totalNet,
                contract.priceSnapshot.totalGross,
            ],
            [59, 59, 70.21],
        );
    });

    // @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
    test('cancelled for a later day, is named, and runs to that day', async (t) => {
        const { conclude } = await aTenantInItsTrial(t, {
            cancelled: {
                [ADD_ONS.calendar.id]: {
                    canceledAt: utc('2026-11-10'),
                    canceledEffectiveAt: MONTH_END,
                },
            },
        });

        const { contract } = await conclude([]);

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.calendar.id, 10]]);
        // Granted by its booking until then, and by nothing after.
        assert.deepEqual(contract.entitlementSnapshot, {
            plan: 'STANDARD',
            quotas: PLAN_VERSION.quotas,
            features: ['DASHBOARD'],
            leftOutBundleVersionIds: [ADD_ONS.calendar.id],
        });
    });

    // @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
    test('cancelled for a later day, is taken out of what the application says the contract grants', async (t) => {
        const { conclude } = await aTenantInItsTrial(t, {
            running: [ADD_ONS.storage, ADD_ONS.calendar],
            cancelled: {
                [ADD_ONS.storage.id]: {
                    canceledAt: utc('2026-11-10'),
                    canceledEffectiveAt: MONTH_END,
                },
            },
        });

        const { contract } = await conclude([], {
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 7, storageGb: 60 },
                features: ['DASHBOARD', 'BETA', 'CALENDAR'],
            },
        });

        assert.deepEqual(contract.entitlementSnapshot, {
            plan: 'STANDARD',
            quotas: { users: 7, storageGb: 10 },
            features: ['DASHBOARD', 'BETA', 'CALENDAR'],
            leftOutBundleVersionIds: [ADD_ONS.storage.id],
        });
    });

    test('that adds to a quota alone is named, as nothing holds a quota', async (t) => {
        const { conclude } = await aTenantInItsTrial(t, { running: [ADD_ONS.storage] });

        const { contract } = await conclude([]);

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.storage.id, 5]]);
    });

    test('that cannot run beside the offer’s plan refuses the offer, which stays open, and nothing is written', async (t) => {
        const { account, service, conclude } = await aTenantInItsTrial(t, {
            running: [BUSINESS_ONLY],
        });

        await assert.rejects(conclude([]), (error) => {
            assert.equal(error.getStatus(), 422);
            assert.equal(error.getResponse().code, 'BUNDLE_INCOMPATIBLE_WITH_PLAN');
            return true;
        });
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
        assert.deepEqual(
            (await service.list({})).map((offer) => offer.status),
            ['open'],
        );
    });
});

describe('an add-on running that the offer names', () => {
    test('is the offer’s own, named once, at the offer’s price', async (t) => {
        const { conclude } = await aTenantInItsTrial(t);

        const { contract } = await conclude([ADD_ONS.calendar.id]);

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.calendar.id, 10]]);
        assert.equal(contract.priceSnapshot.totalNet, 59);
    });
});

describe('an add-on running that the offer holds whole', () => {
    test('with an add-on of the offer, is not named by its contract, nor charged', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, { running: [ADD_ONS.dms] });

        const { contract } = await conclude([ADD_ONS.premium.id]);
        await account.charge(utc('2026-11-17'));

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.premium.id, 25]]);
        assert.deepEqual(
            account.ledger.rows.filter((row) => row.sourceRef === account.bookings[0].id),
            [],
        );
    });
});

/** The booking of `version` on the account. */
const bookingOf = (account, version) =>
    account.bookings.find((booking) => booking.bundleVersionId === version.id);

/** What a conclusion says of the add-ons it includes: `[booking, what includes it]`, and what ending them did. */
const includedBy = (concluded) => ({
    addOns: concluded.addOnsIncluded.addOns.map((one) => [one.subscriptionBundleId, one.coveredBy]),
    ended: concluded.addOnsEnded,
});

/** DMS beside an offer of STANDARD with Premium Allround, which holds every feature of it. */
const DMS_BESIDE_PREMIUM = { running: [ADD_ONS.dms] };

describe('concluding an offer that includes a running add-on whole', () => {
    test('ends it at the moment of the conclusion, and names what includes it', async (t) => {
        const { account, conclude, invalidated } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const dms = bookingOf(account, ADD_ONS.dms);

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(cancellationOf(dms), [CONCLUDED, CONCLUDED]);
        assert.deepEqual(includedBy(concluded), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: { ended: [dms.id], notEnded: [] },
        });
        assert.deepEqual(invalidated, ['t1']);
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('ends it where the offer names its feature by the key it had before, and names it beside the offer where nothing was replaced', async (t) => {
        const { archive1: archive, new: dms } = RENAMING;
        const renamed = await aTenantInItsTrial(t, { running: [dms], replacing: { NEW: 'OLD' } });
        const running = bookingOf(renamed.account, dms);

        const concluded = await renamed.conclude([archive.id]);

        assert.deepEqual(cancellationOf(running), [CONCLUDED, CONCLUDED]);
        assert.deepEqual(includedBy(concluded), {
            addOns: [[running.id, 'Archive']],
            ended: { ended: [running.id], notEnded: [] },
        });
        assert.deepEqual(addOnLinesOf(concluded.contract), [[archive.id, 12]]);
        t.mock.timers.reset();
        const apart = await aTenantInItsTrial(t, { running: [dms] });
        assert.deepEqual(addOnLinesOf((await apart.conclude([archive.id])).contract), [
            [archive.id, 12],
            [dms.id, 15],
        ]);
    });

    test('records no end of it, and neither credits nor charges it, as no contract charged it before', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);

        await conclude([ADD_ONS.premium.id]);
        await account.charge(utc('2026-11-17'));

        assert.deepEqual(ends(account), []);
        assert.deepEqual(credits(account), []);
        // Premium Allround is the application's to book; the plan alone is charged.
        assert.deepEqual(account.entries(), [['2026-11-16', 'plan', 'activation', 49]]);
    });

    test('ends nothing where the conclusion is not written', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);

        await assert.rejects(
            conclude([ADD_ONS.premium.id], {}, async () => {
                throw new Error('the application could not start the subscription');
            }),
            /could not start the subscription/,
        );

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [null, null]);
    });

    test('a store that fails ending it leaves the conclusion standing, and the add-on running', async (t) => {
        // The one booking of the trial.
        const dmsId = 'booking-1';
        const { account, conclude, service } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            store: { fails: { [dmsId]: new Error('connection reset') } },
        });

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(concluded.addOnsEnded, { ended: [], notEnded: [dmsId] });
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [null, null]);
        assert.deepEqual(
            (await service.list({})).map((offer) => offer.status),
            ['consumed'],
        );
        assert.equal((await account.contracts.list({ tenantId: 't1' })).length, 1);
    });

    test('one cancelled by another request meanwhile is not ended, and the conclusion stands', async (t) => {
        // The one booking of the trial.
        const dmsId = 'booking-1';
        const { account, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            store: { refused: { [dmsId]: subscriptionBundleAlreadyCancelled } },
        });

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(concluded.addOnsEnded, { ended: [], notEnded: [dmsId] });
        assert.equal((await account.contracts.list({ tenantId: 't1' })).length, 1);
    });

    test('cancelled for a later day, has that day brought forward to the conclusion', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: {
                [ADD_ONS.dms.id]: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: MONTH_END },
            },
        });

        await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [CONCLUDED, CONCLUDED]);
    });

    test('cancelled for a later day where the store cannot bring it forward, runs to that day', async (t) => {
        const cancelledFor = { canceledAt: utc('2026-11-10'), canceledEffectiveAt: MONTH_END };
        const { account, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: { [ADD_ONS.dms.id]: cancelledFor },
            store: { endNow: false },
        });

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(includedBy(concluded).addOns, []);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [
            cancelledFor.canceledAt,
            MONTH_END,
        ]);
    });

    test('that adds to a quota is never ended', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            running: [ADD_ONS.dmsPlus],
        });

        await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dmsPlus)), [null, null]);
    });

    test('one cancelled for later holds nothing for another, so the other is not ended', async (t) => {
        const { store, conclude } = await aTenantInItsTrial(t, {
            running: [ADD_ONS.premium, ADD_ONS.dms],
            cancelled: {
                [ADD_ONS.premium.id]: {
                    canceledAt: utc('2026-11-10'),
                    canceledEffectiveAt: MONTH_END,
                },
            },
        });

        const concluded = await conclude([]);

        assert.deepEqual(includedBy(concluded).addOns, []);
        assert.deepEqual(store.writes, []);
    });

    test('the offer’s own add-on, booked ahead of it, is not one beside it, and is not ended', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t);

        const concluded = await conclude([ADD_ONS.calendar.id]);

        assert.deepEqual(includedBy(concluded).addOns, []);
        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.calendar)), [null, null]);
    });

    test('where nothing can end it, it runs on, and the conclusion stands', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            ends: false,
        });
        const dms = bookingOf(account, ADD_ONS.dms);

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(includedBy(concluded), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: { ended: [], notEnded: [dms.id] },
        });
        assert.deepEqual(cancellationOf(dms), [null, null]);
    });

    test('concluded a second time, ends nothing again, and answers the conclusion that stands', async (t) => {
        const { store, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        const first = await service.conclude(offer.id, options);

        const second = await service.conclude(offer.id, options);

        assert.equal(second.contract.id, first.contract.id);
        assert.deepEqual(includedBy(second), { addOns: [], ended: { ended: [], notEnded: [] } });
        assert.equal(store.writes.length, 1);
    });
});

describe('concluding again, once the conclusion stands', () => {
    test('ends what a store that failed left running, and names it', async (t) => {
        // The one booking of the trial.
        const dmsId = 'booking-1';
        const fails = { [dmsId]: new Error('connection reset') };
        const { account, service, anOffer } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            store: { fails },
        });
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        await service.conclude(offer.id, options);
        delete fails[dmsId];

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(again), {
            addOns: [[dmsId, 'Premium Allround']],
            ended: { ended: [dmsId], notEnded: [] },
        });
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [CONCLUDED, CONCLUDED]);
    });

    test('ends what a conclusion committed and never ended, as one cut off before ending them', async (t) => {
        const { account, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        // Committed on the caller's transaction, and nothing ended after it.
        await service.conclude(offer.id, { ...options, tx: { id: 'callers-tx' } });
        const dms = bookingOf(account, ADD_ONS.dms);

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(again), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: { ended: [dms.id], notEnded: [] },
        });
        assert.deepEqual(cancellationOf(dms), [CONCLUDED, CONCLUDED]);
    });

    test('on the caller’s transaction, names what is still to end, and ends nothing', async (t) => {
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED, tx: { id: 'callers-tx' } };
        await service.conclude(offer.id, options);
        const dms = bookingOf(account, ADD_ONS.dms);

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(again), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: null,
        });
        assert.deepEqual(store.writes, []);
    });

    test('leaves alone an add-on booked after the conclusion, which it never included', async (t) => {
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, { running: [] });
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        await service.conclude(offer.id, options);
        t.mock.timers.tick(60 * 60 * 1000);
        const dms = bookInAnotherTab(account, ADD_ONS.dms);

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(again), { addOns: [], ended: { ended: [], notEnded: [] } });
        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(dms), [null, null]);
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('leaves alone an add-on the contract names and charges, once its feature replaces one of the offer’s', async (t) => {
        const { archive1: archive, new: dms } = RENAMING;
        const discovery = discoveryWhere({});
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, {
            running: [dms],
            discovery,
        });
        const offer = await anOffer([archive.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        const { contract } = await service.conclude(offer.id, options);
        assert.deepEqual(addOnLinesOf(contract), [
            [archive.id, 12],
            [dms.id, 15],
        ]);
        Object.assign(discovery, discoveryWhere({ NEW: 'OLD' }));

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(again), { addOns: [], ended: { ended: [], notEnded: [] } });
        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(bookingOf(account, dms)), [null, null]);
    });

    /** An hour after the conclusion: when a later contract takes the place of the offer's. */
    const LATER = new Date(CONCLUDED.getTime() + 60 * 60 * 1000);

    /** The day after: an end the contract has not reached yet, so its status alone says it is over. */
    const NEXT_DAY = new Date(LATER.getTime() + 24 * 60 * 60 * 1000);

    for (const [what, status, effectiveUntil] of [
        ['a later contract has taken its place', 'superseded', NEXT_DAY],
        ['it was terminated', 'terminated', NEXT_DAY],
        ['it ran out', null, LATER],
    ]) {
        test(`ends nothing, and names nothing, once its contract no longer stands: ${what}`, async (t) => {
            const fails = { 'booking-1': new Error('connection reset') };
            const { account, service, anOffer } = await aTenantInItsTrial(t, {
                ...DMS_BESIDE_PREMIUM,
                store: { fails },
            });
            const offer = await anOffer([ADD_ONS.premium.id]);
            const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
            const first = await service.conclude(offer.id, options);
            delete fails['booking-1'];
            // What the later contract names and charges is not the conclusion's to end.
            t.mock.timers.tick(LATER.getTime() - CONCLUDED.getTime());
            await account.contracts.terminate(first.contract.id, {
                tenantId: 't1',
                effectiveUntil,
                status,
            });

            const again = await service.conclude(offer.id, options);

            assert.deepEqual(includedBy(again), {
                addOns: [],
                ended: { ended: [], notEnded: [] },
            });
            assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [null, null]);
        });
    }

    test('the caller’s own ending, come after a later contract took its place, ends nothing', async (t) => {
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const first = await service.conclude(offer.id, {
            tenantId: 't1',
            effectiveFrom: CONCLUDED,
            tx: { id: 'callers-tx' },
        });
        const dms = bookingOf(account, ADD_ONS.dms);
        t.mock.timers.tick(LATER.getTime() - CONCLUDED.getTime());
        await account.supersede(LATER);

        const ended = await service.endTheAddOnsIncluded(first.addOnsIncluded);

        assert.deepEqual(ended, { ended: [], notEnded: [dms.id] });
        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(dms), [null, null]);
    });

    test('a call that loses the race ends what the winner, on its own transaction, left running', async (t) => {
        const { account, service, anOffer, transactions } = await aTenantInItsTrial(
            t,
            DMS_BESIDE_PREMIUM,
        );
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        // The other call concludes once this one's checks passed, and ends nothing.
        transactions.before = () =>
            service.conclude(offer.id, { ...options, tx: { id: 'the-other-call' } });
        const dms = bookingOf(account, ADD_ONS.dms);

        const lost = await service.conclude(offer.id, options);

        assert.deepEqual(includedBy(lost), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: { ended: [dms.id], notEnded: [] },
        });
        assert.deepEqual(cancellationOf(dms), [CONCLUDED, CONCLUDED]);
    });
});

describe('concluding on the caller’s transaction', () => {
    test('ends nothing, and names what to end once it is committed', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const dms = bookingOf(account, ADD_ONS.dms);

        const concluded = await conclude([ADD_ONS.premium.id], { tx: { id: 'callers-tx' } });

        assert.deepEqual(includedBy(concluded), {
            addOns: [[dms.id, 'Premium Allround']],
            ended: null,
        });
        assert.deepEqual(store.writes, []);
    });

    test('the caller ends them after the commit, once and only once', async (t) => {
        const { account, store, service, conclude } = await aTenantInItsTrial(
            t,
            DMS_BESIDE_PREMIUM,
        );
        const dms = bookingOf(account, ADD_ONS.dms);
        const { addOnsIncluded } = await conclude([ADD_ONS.premium.id], {
            tx: { id: 'callers-tx' },
        });

        const first = await service.endTheAddOnsIncluded(addOnsIncluded);
        const second = await service.endTheAddOnsIncluded(addOnsIncluded);

        assert.deepEqual(first, { ended: [dms.id], notEnded: [] });
        assert.deepEqual(second, first);
        assert.deepEqual(store.writes, [['cancel', dms.id, CONCLUDED, CONCLUDED]]);
    });

    test('ending them for a conclusion that was never committed is refused, and nothing ends', async (t) => {
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const dms = bookingOf(account, ADD_ONS.dms);

        await assert.rejects(
            service.endTheAddOnsIncluded({
                offerId: offer.id,
                tenantId: 't1',
                effectiveFrom: CONCLUDED,
                addOns: [{ subscriptionBundleId: dms.id, bundleName: 'DMS', coveredBy: 'Premium' }],
            }),
            /is not concluded for tenant 't1'.*Nothing was ended/s,
        );
        assert.deepEqual(store.writes, []);
    });
});

/** DMS in a version of its own beyond the one the trial booked. */
const DMS_2 = 'bv-dms-2';

/** Puts `booking` on DMS 2 at once, as a switch committed in another tab writes it. */
const ontoDms2 = (booking) => {
    booking.bundleVersionId = DMS_2;
};

/** Schedules `booking` to switch to DMS 2 at the end of the month, as another tab does. */
const switchingToDms2 = (booking) => {
    Object.assign(booking, { pendingBundleVersionId: DMS_2, pendingVersionEffectiveAt: MONTH_END });
};

/**
 * Runs `move` once the ending of the add-ons a conclusion includes has read
 * the bookings and before it writes an end: another tab commits it in
 * between.
 */
function movedOnceRead(store, move) {
    const list = store.listBySubscription;
    store.listBySubscription = async (...args) => {
        const read = await list(...args);
        store.listBySubscription = list;
        move();
        return read;
    };
}

describe('an add-on a conclusion includes, moved since the conclusion weighed it', () => {
    test('names where it was weighed: the version it is on, and no switch', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const dms = bookingOf(account, ADD_ONS.dms);
        // No switch scheduled, as a store reads it.
        Object.assign(dms, { pendingBundleVersionId: null, pendingVersionEffectiveAt: null });

        const concluded = await conclude([ADD_ONS.premium.id], { tx: { id: 'callers-tx' } });

        assert.deepEqual(
            concluded.addOnsIncluded.addOns.map((addOn) => [
                addOn.subscriptionBundleId,
                addOn.readOn,
            ]),
            [
                [
                    dms.id,
                    {
                        bundleVersionId: ADD_ONS.dms.id,
                        pendingBundleVersionId: null,
                        pendingVersionEffectiveAt: null,
                    },
                ],
            ],
        );
    });

    for (const [what, move] of [
        ['onto another version', ontoDms2],
        ['to switch to another version', switchingToDms2],
    ]) {
        test(`${what} before it is ended: runs on, and the conclusion stands`, async (t) => {
            const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
            const dms = bookingOf(account, ADD_ONS.dms);
            movedOnceRead(store, () => move(dms));

            const concluded = await conclude([ADD_ONS.premium.id]);

            assert.deepEqual(concluded.addOnsEnded, { ended: [], notEnded: [dms.id] });
            assert.deepEqual(cancellationOf(dms), [null, null]);
            assert.deepEqual(store.writes, []);
            assert.equal((await account.contracts.list({ tenantId: 't1' })).length, 1);
        });
    }

    test('a switch scheduled while the conclusion is checked is weighed under the lock, and the add-on ends', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const dms = bookingOf(account, ADD_ONS.dms);
        meanwhile(store, () => switchingToDms2(dms));

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(concluded.addOnsEnded, { ended: [dms.id], notEnded: [] });
        assert.deepEqual(cancellationOf(dms), [CONCLUDED, CONCLUDED]);
    });

    test('it ends nothing, and so credits nothing: the plan alone is charged', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        movedOnceRead(store, () => ontoDms2(bookingOf(account, ADD_ONS.dms)));

        await conclude([ADD_ONS.premium.id]);
        await account.charge(utc('2026-11-17'));

        assert.deepEqual(ends(account), []);
        assert.deepEqual(credits(account), []);
        assert.deepEqual(account.entries(), [['2026-11-16', 'plan', 'activation', 49]]);
    });

    test('cancelled for a later day and moved before that day is brought forward: runs to its day', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: {
                [ADD_ONS.dms.id]: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: MONTH_END },
            },
        });
        const dms = bookingOf(account, ADD_ONS.dms);
        movedOnceRead(store, () => switchingToDms2(dms));

        const concluded = await conclude([ADD_ONS.premium.id]);

        assert.deepEqual(concluded.addOnsEnded, { ended: [], notEnded: [dms.id] });
        assert.deepEqual(cancellationOf(dms), [utc('2026-11-10'), MONTH_END]);
    });

    test('on the caller’s transaction, moved before the caller ends them: runs on', async (t) => {
        const { account, store, service, conclude } = await aTenantInItsTrial(
            t,
            DMS_BESIDE_PREMIUM,
        );
        const dms = bookingOf(account, ADD_ONS.dms);
        const { addOnsIncluded } = await conclude([ADD_ONS.premium.id], {
            tx: { id: 'callers-tx' },
        });
        ontoDms2(dms);

        const ended = await service.endTheAddOnsIncluded(addOnsIncluded);

        assert.deepEqual(ended, { ended: [], notEnded: [dms.id] });
        assert.deepEqual(cancellationOf(dms), [null, null]);
        assert.deepEqual(store.writes, []);
    });

    test('concluded again once a store failed, moved before it is ended again: runs on', async (t) => {
        // The one booking of the trial.
        const dmsId = 'booking-1';
        const fails = { [dmsId]: new Error('connection reset') };
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            store: { fails },
        });
        const dms = bookingOf(account, ADD_ONS.dms);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        await service.conclude(offer.id, options);
        delete fails[dmsId];
        movedOnceRead(store, () => ontoDms2(dms));

        const again = await service.conclude(offer.id, options);

        assert.deepEqual(again.addOnsEnded, { ended: [], notEnded: [dmsId] });
        assert.deepEqual(cancellationOf(dms), [null, null]);
    });
});

describe('concluding an offer whose contract takes effect later', () => {
    const LATER = MONTH_END;

    for (const [what, canceledEffectiveAt, addOns] of [
        ['before that day', utc('2026-12-01'), []],
        ['as that day begins', LATER, []],
        ['a moment after', new Date(LATER.getTime() + 1), [[ADD_ONS.calendar.id, 10]]],
    ]) {
        const verb = addOns.length > 0 ? 'names' : 'does not name';
        // @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
        test(`${verb} a cancelled add-on that ends ${what}, and says so before`, async (t) => {
            const { service, conclude, anOffer } = await aTenantInItsTrial(t, {
                cancelled: {
                    [ADD_ONS.calendar.id]: {
                        canceledAt: utc('2026-11-10'),
                        canceledEffectiveAt,
                    },
                },
            });
            const total = addOns.length > 0 ? 59 : 49;

            const read = await service.addOnsBesideFor((await anOffer()).id, 't1', {
                effectiveFrom: LATER,
            });
            const { contract } = await conclude([], { effectiveFrom: LATER });

            assert.deepEqual([read.addOnsRunningOn.length, read.dueNet], [addOns.length, total]);
            assert.deepEqual(addOnLinesOf(contract), addOns);
            assert.equal(contract.priceSnapshot.totalNet, total);
        });
    }

    test('cancels a running add-on it includes for that day, so nothing is lost until then', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);

        const concluded = await conclude([ADD_ONS.premium.id], { effectiveFrom: LATER });

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [CONCLUDED, LATER]);
        assert.deepEqual(concluded.addOnsEnded.ended, [bookingOf(account, ADD_ONS.dms).id]);
        assert.deepEqual(ends(account), []);
    });

    test('brings one cancelled for a later day forward to that day', async (t) => {
        const { account, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: {
                [ADD_ONS.dms.id]: {
                    canceledAt: utc('2026-11-10'),
                    canceledEffectiveAt: utc('2027-01-16'),
                },
            },
        });

        await conclude([ADD_ONS.premium.id], { effectiveFrom: LATER });

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [LATER, LATER]);
    });

    test('leaves one cancelled for an earlier day as it is', async (t) => {
        const cancelledFor = {
            canceledAt: utc('2026-11-10'),
            canceledEffectiveAt: utc('2026-12-01'),
        };
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: { [ADD_ONS.dms.id]: cancelledFor },
        });

        const concluded = await conclude([ADD_ONS.premium.id], { effectiveFrom: LATER });

        assert.deepEqual(includedBy(concluded).addOns, []);
        assert.deepEqual(store.writes, []);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [
            cancelledFor.canceledAt,
            cancelledFor.canceledEffectiveAt,
        ]);
    });
});

describe('what the customer reads before concluding', () => {
    test('names the add-ons that end and those that run on, with what is due', async (t) => {
        const { account, service, anOffer } = await aTenantInItsTrial(t, {
            running: [ADD_ONS.dms, ADD_ONS.calendar],
        });
        const offer = await anOffer([ADD_ONS.archive.id]);

        const read = await service.addOnsBesideFor(offer.id, 't1');

        assert.deepEqual(read.addOnsEnding, [
            {
                subscriptionBundleId: bookingOf(account, ADD_ONS.dms).id,
                bundleName: 'DMS',
                coveredBy: 'Archive',
                endsAt: CONCLUDED.toISOString(),
                creditNet: 0,
            },
        ]);
        assert.deepEqual(
            read.addOnsRunningOn.map((line) => [line.sourceVersionId, line.priceNet]),
            [[ADD_ONS.calendar.id, 10]],
        );
        assert.deepEqual(
            [read.dueNet, read.creditToAccountNet, read.creditCurrency],
            [71, 0, null],
        );
    });

    test('reads only the add-ons of the tenant that asks', async (t) => {
        const { service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);

        const read = await service.addOnsBesideFor(offer.id, 't2');

        assert.deepEqual([read.addOnsEnding, read.addOnsRunningOn], [[], []]);
    });

    test('of an offer concluded for another tenant, is refused before anything is weighed', async (t) => {
        const { service, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const { offer } = await conclude([ADD_ONS.premium.id]);
        let read = 0;
        store.listActiveBySubscription = async () => {
            read += 1;
            return [];
        };

        await assert.rejects(
            service.addOnsBesideFor(offer.id, 't2'),
            refusedWith('CHECKOUT_OFFER_ALREADY_CONSUMED'),
        );
        assert.equal(read, 0);
    });

    test('the conclusion ends the add-ons shown', async (t) => {
        const { account, service, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);
        const read = await service.addOnsBesideFor(offer.id, 't1');

        await service.conclude(offer.id, {
            tenantId: 't1',
            effectiveFrom: CONCLUDED,
            addOnsEnding: read.addOnsEnding.map((ending) => ending.subscriptionBundleId),
        });

        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [CONCLUDED, CONCLUDED]);
    });

    test('a conclusion that would end others than shown is refused, and nothing is written', async (t) => {
        const { account, service, store, anOffer } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        const offer = await anOffer([ADD_ONS.premium.id]);

        await assert.rejects(
            service.conclude(offer.id, {
                tenantId: 't1',
                effectiveFrom: CONCLUDED,
                addOnsEnding: [],
            }),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );
        assert.deepEqual(
            (await service.list({})).map((one) => one.status),
            ['open'],
        );
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
        assert.deepEqual(store.writes, []);
    });
});

/**
 * Runs `change` once, right after the store's first read of the add-ons
 * running: where a request from another tab lands, between the read the
 * conclusion is checked on and the write of its contract.
 */
function meanwhile(store, change) {
    const read = store.listActiveBySubscription;
    let changed = false;
    store.listActiveBySubscription = async (...args) => {
        const running = await read(...args);
        if (!changed) {
            changed = true;
            await change();
        }
        return running;
    };
}

/** Books `version` on the account, as the customer does in another tab. */
const bookInAnotherTab = (account, version) =>
    account.book({
        bundleVersionId: version.id,
        startedAt: new Date(),
        currentPeriodStart: CONCLUDED,
        currentPeriodEnd: MONTH_END,
        createdAt: new Date(),
    });

describe('a switch to another version, scheduled while an offer is concluded', () => {
    /** Schedules `booking` to switch to `version` on `day`, as another tab does. */
    const schedule = (booking, version, day) =>
        Object.assign(booking, {
            pendingBundleVersionId: version.id,
            pendingVersionEffectiveAt: day,
        });

    for (const [when, day] of [
        ['before the contract takes effect', utc('2026-12-01')],
        ['on the day the contract takes effect', MONTH_END],
        ['after the contract takes effect', utc('2027-01-16')],
    ]) {
        for (const [on, options] of [
            ['its own transaction', {}],
            ['the caller’s transaction', { tx: { id: 'callers-tx' } }],
        ]) {
            test(`${when}, on ${on}: the conclusion stands, and its contract names the version the booking is on`, async (t) => {
                const { account, store, conclude } = await aTenantInItsTrial(t);
                const booking = bookingOf(account, ADD_ONS.calendar);
                meanwhile(store, () => schedule(booking, CALENDAR_2, day));

                const concluded = await conclude([], { effectiveFrom: MONTH_END, ...options });

                assert.deepEqual(addOnLinesOf(concluded.contract), [[ADD_ONS.calendar.id, 10]]);
                assert.deepEqual(concluded.addOnsIncluded.addOns, []);
                assert.equal(booking.pendingBundleVersionId, CALENDAR_2.id, 'the switch is gone');
                assert.deepEqual(store.writes, []);
            });
        }
    }

    test('onto a version that holds another running add-on whole: nothing ends with the conclusion, and the contract names both', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            running: [ADD_ONS.calendar, ADD_ONS.dms],
        });
        meanwhile(store, () =>
            schedule(bookingOf(account, ADD_ONS.calendar), CALENDAR_WITH_DMS, MONTH_END),
        );

        const concluded = await conclude([], { effectiveFrom: MONTH_END });

        assert.deepEqual(addOnLinesOf(concluded.contract), [
            [ADD_ONS.calendar.id, 10],
            [ADD_ONS.dms.id, 15],
        ]);
        assert.deepEqual(concluded.addOnsIncluded.addOns, []);
        assert.deepEqual(cancellationOf(bookingOf(account, ADD_ONS.dms)), [null, null]);
    });

    test('made already, refuses the conclusion, which stays open, and nothing is written', async (t) => {
        const { account, store, service, conclude } = await aTenantInItsTrial(t);
        meanwhile(store, () => {
            bookingOf(account, ADD_ONS.calendar).bundleVersionId = CALENDAR_2.id;
        });

        await assert.rejects(
            conclude([], { effectiveFrom: MONTH_END }),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );

        assert.deepEqual(
            (await service.list({})).map((one) => one.status),
            ['open'],
        );
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
        assert.deepEqual(store.writes, []);
    });
});

describe('the add-ons running, changed while an offer is concluded', () => {
    test('an add-on booked in another tab refuses the conclusion, which stays open, and nothing is written', async (t) => {
        const { account, store, service, conclude } = await aTenantInItsTrial(
            t,
            DMS_BESIDE_PREMIUM,
        );
        meanwhile(store, () => bookInAnotherTab(account, ADD_ONS.calendar));

        await assert.rejects(conclude([ADD_ONS.premium.id]), refusedWith('CHECKOUT_OFFER_CHANGED'));

        assert.deepEqual(
            (await service.list({})).map((one) => one.status),
            ['open'],
        );
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
        assert.deepEqual(store.writes, []);
    });

    test('concluded again, its contract names the add-on booked meanwhile', async (t) => {
        const { account, store, service, anOffer } = await aTenantInItsTrial(t, { running: [] });
        const offer = await anOffer();
        const options = { tenantId: 't1', effectiveFrom: CONCLUDED };
        meanwhile(store, () => bookInAnotherTab(account, ADD_ONS.calendar));
        await assert.rejects(
            service.conclude(offer.id, options),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );

        const { contract } = await service.conclude(offer.id, options);

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.calendar.id, 10]]);
    });

    test('on the caller’s transaction, an add-on booked meanwhile refuses it before its contract is written', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        meanwhile(store, () => bookInAnotherTab(account, ADD_ONS.calendar));

        await assert.rejects(
            conclude([ADD_ONS.premium.id], { tx: { id: 'callers-tx' } }),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
        assert.deepEqual(store.writes, []);
    });

    test('an add-on that ended meanwhile refuses the conclusion', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t);
        meanwhile(store, () => {
            Object.assign(bookingOf(account, ADD_ONS.calendar), {
                canceledAt: CONCLUDED,
                canceledEffectiveAt: CONCLUDED,
            });
        });

        await assert.rejects(conclude(), refusedWith('CHECKOUT_OFFER_CHANGED'));

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('one it ends, cancelled meanwhile for a later day it cannot be brought forward from, refuses the conclusion', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            store: { endNow: false },
        });
        meanwhile(store, () => {
            Object.assign(bookingOf(account, ADD_ONS.dms), {
                canceledAt: CONCLUDED,
                canceledEffectiveAt: MONTH_END,
            });
        });

        await assert.rejects(conclude([ADD_ONS.premium.id]), refusedWith('CHECKOUT_OFFER_CHANGED'));

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('one that runs to its own day, moved meanwhile to another day, refuses the conclusion', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, {
            ...DMS_BESIDE_PREMIUM,
            cancelled: {
                [ADD_ONS.dms.id]: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: MONTH_END },
            },
            store: { endNow: false },
        });
        meanwhile(store, () => {
            bookingOf(account, ADD_ONS.dms).canceledEffectiveAt = utc('2027-01-16');
        });

        await assert.rejects(conclude([ADD_ONS.premium.id]), refusedWith('CHECKOUT_OFFER_CHANGED'));

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('one it ends with a contract that takes effect later, cancelled meanwhile for a day before then, refuses the conclusion', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, DMS_BESIDE_PREMIUM);
        meanwhile(store, () => {
            Object.assign(bookingOf(account, ADD_ONS.dms), {
                canceledAt: CONCLUDED,
                canceledEffectiveAt: utc('2026-12-01'),
            });
        });

        await assert.rejects(
            conclude([ADD_ONS.premium.id], { effectiveFrom: MONTH_END }),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('the offer’s own add-on, booked meanwhile in another version, refuses the conclusion', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t, { running: [] });
        meanwhile(store, () => bookInAnotherTab(account, CALENDAR_2));

        await assert.rejects(
            conclude([ADD_ONS.calendar.id]),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );

        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });

    test('one cancelled for a later day meanwhile leaves the conclusion standing, and its contract names it', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t);
        meanwhile(store, () => {
            Object.assign(bookingOf(account, ADD_ONS.calendar), {
                canceledAt: CONCLUDED,
                canceledEffectiveAt: MONTH_END,
            });
        });

        const { contract } = await conclude();

        assert.deepEqual(addOnLinesOf(contract), [[ADD_ONS.calendar.id, 10]]);
        assert.deepEqual(contract.entitlementSnapshot.leftOutBundleVersionIds, [
            ADD_ONS.calendar.id,
        ]);
    });

    // @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
    test('one cancelled meanwhile for the day the contract takes effect refuses the conclusion, whose price counted it', async (t) => {
        const { account, store, conclude } = await aTenantInItsTrial(t);
        meanwhile(store, () => {
            Object.assign(bookingOf(account, ADD_ONS.calendar), {
                canceledAt: CONCLUDED,
                canceledEffectiveAt: MONTH_END,
            });
        });

        await assert.rejects(
            conclude([], { effectiveFrom: MONTH_END }),
            refusedWith('CHECKOUT_OFFER_CHANGED'),
        );
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });
});

/**
 * The platform as an application composes it — checkout offers, tenant
 * billing and add-on bookings, every adapter a fake — with DMS running on the
 * subscription of `t1`, in its trial. The add-on is ended by tenant billing's
 * service, a sibling of the offer module, so only a booted container says
 * whether the one reaches the other.
 */
async function aPlatformWithDmsRunning() {
    const dms = {
        id: 'sb-dms',
        subscriptionId: 'sub-1',
        bundleVersionId: ADD_ONS.dms.id,
        billingCycle: 'MONTHLY',
        startedAt: BOOKED,
        minimumTermEndsAt: null,
        currentPeriodStart: TRIAL,
        currentPeriodEnd: CONCLUDED,
        canceledAt: null,
        canceledEffectiveAt: null,
    };
    const account = { bookings: [dms] };
    const store = bookingStore(account);
    const subscription = {
        id: 'sub-1',
        plan: 'STANDARD',
        billingCycle: 'MONTHLY',
        status: 'TRIAL',
        startedAt: TRIAL,
        currentPeriodStart: TRIAL,
        currentPeriodEnd: CONCLUDED,
        planVersion: { id: PLAN_VERSION.id, planId: 'STANDARD' },
    };
    const root = SaaSiCatModule.forRoot({
        adapters: { secretSealer: storeSecretsInPlainText() },
        planCatalog: {
            ...PLAN_WORLD.catalog,
            issuer: ISSUER,
            tenantBilling: {
                cancellationNoticeDays: { monthly: 0, yearly: 0 },
                selfServiceBlockedPlans: { asTarget: [], asSource: [] },
                endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [10, 3] },
            },
        },
        controller: { guards: [] },
        discoverySnapshotPath: null,
        persistence: {
            capabilities: {
                transactions: true,
                pessimisticLocking: true,
                rowLevelSecurity: false,
                advisoryLocks: false,
            },
            core: {
                tenantAccessHolds: new FakeTenantAccessHoldRepository(),
                subscriptionEnds: new FakeSubscriptionEndRepository(),
                installationMark: new FakeInstallationMarkRepository(),
                tenantDeletions: new FakeTenantDeletionRepository(),
                subscriberShrinks: new FakeSubscriberShrinkRepository(),
                mfa: {},
                audit: { write: async () => {} },
                rlsBypass: { runWithBypass: (fn) => fn() },
                transactionRunner: { run: (fn) => fn({}) },
            },
            entitlement: {
                subscriberRepository: {
                    ...fakeSubscriberRepo(['t1']),
                    findById: async () => null,
                    listTenantLinks: async () => [],
                },
                subscriptionRepository: {
                    findByTenantId: async () => null,
                    findByTenantIdLocked: async () => null,
                },
                planVersionRepository: { findById: async () => null },
                subscriptionContractRepository: new FakeSubscriptionContractRepository(),
                subscriptionBundleRepository: store,
            },
            catalog: { bundleRepository: fakeBundleRepo(Object.values(ADD_ONS)) },
            tenantBilling: {
                subscriptionUsagePort: {
                    findForTenant: async (tenantId) => (tenantId === 't1' ? subscription : null),
                },
                subscriptionWritePort: {},
            },
        },
        tenantBilling: {
            authGuards: [],
            notices: { port: sendingPort(), record: noticeRecord() },
            subscriptionEnds: { export: anExport(), deletion: aDeletion() },
        },
        subscriptionBundles: {},
        checkoutOffer: {
            checkoutOfferRepository: fakeOfferRepo(),
            planRepository: fakePlanRepo({ versions: [PLAN_VERSION], plans: [PLAN] }),
            bundleRepository: fakeBundleRepo(Object.values(ADD_ONS)),
        },
    });
    const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
    return { moduleRef, dms, store };
}

describe('an application that composes the platform', () => {
    test('concludes through it an offer that ends the running add-on it includes', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: CONCLUDED.getTime() });
        const { moduleRef, dms } = await aPlatformWithDmsRunning();
        try {
            const offers = moduleRef.get(CheckoutOfferService, { strict: false });
            const offer = await offers.create({
                planKey: 'STANDARD',
                billingCycle: 'monthly',
                bundleVersionIds: [ADD_ONS.premium.id],
            });

            const concluded = await offers.conclude(offer.id, {
                tenantId: 't1',
                effectiveFrom: CONCLUDED,
            });

            assert.deepEqual(concluded.addOnsEnded, { ended: [dms.id], notEnded: [] });
            assert.deepEqual(cancellationOf(dms), [CONCLUDED, CONCLUDED]);
        } finally {
            await moduleRef.close();
        }
    });
});
