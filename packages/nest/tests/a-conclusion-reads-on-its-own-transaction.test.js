// A checkout offer concluded on an installation that refuses a query beside an
// open transaction. Every store that keeps something of a tenant is held to
// that — its subscription, add-ons, contracts, subscriber, the reasons it is
// held back, the ends of its subscription, the promo codes and what was
// redeemed and held of them —, and the offers with them, so a read that is not
// handed the transaction fails its case by the name of the store and the
// method. The catalogue belongs to no tenant and is not held.
//
// The conclusion runs on a transaction of its own, or on one the application
// opened (`tx`): there, its checks read on it too, since what the application
// wrote before it is visible nowhere else.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    AddOnsBesideAChangeService,
    SubscriberChargeService,
    SubscriptionReturnService,
} from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { aChargedTenant, endedAtOnce } from './helpers/a-return-over-its-account.js';
import { line } from './helpers/charge-journal.js';
import { CATALOG, fakeBundleRepo } from './helpers/checkout-catalogue.js';
import { fakeSubscriberRepo } from './helpers/conclusion.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    anOfferFor,
    concludedFor,
    heldBy,
    startingTheSubscription,
} from './helpers/offer-for-a-tenant-that-ended.js';
import {
    ADMIN_TAG,
    DELETION_DAY,
    RETURN_AT,
    SUBSCRIPTION,
    TENANT,
    V3,
    aTenantThatEnded,
    contractsOf,
    endsOf,
    reasonsOf,
} from './helpers/subscription-return.js';
import { MemoryPromoCodes, inDays, promoCodesOver } from './helpers/promo-slots.js';
import { ZONE } from './helpers/tenant-deletion.js';
import { TransactionsHeldToTheirConnection } from './helpers/transactions-held-to-their-connection.js';

const BOOKED = new Date('2026-10-05T08:00:00.000Z');

/** The subscription of a tenant in its trial, which no end has touched. */
const IN_ITS_TRIAL = {
    status: 'TRIAL',
    startedAt: new Date('2026-10-01T08:00:00.000Z'),
    trialEndsAt: RETURN_AT,
    canceledAt: null,
    canceledEffectiveAt: null,
};

const CALENDAR_2 = { ...ADD_ONS.calendar, id: 'bv-calendar-2', version: 2 };

const refusedWith = (code) => (error) => error.response?.code === code;

/** The reads that took no transaction before they were offered one, by store. */
const READS_OFFERED_A_TRANSACTION = {
    subscriptions: ['findForTenant'],
    holds: ['listOpen'],
    ends: ['listFor'],
    offers: ['findById'],
};

/** `port` as an application wrote it whose reads take the first argument and no transaction. */
function takingNoTransaction(port, name) {
    const reads = READS_OFFERED_A_TRANSACTION[name] ?? [];
    return new Proxy(port, {
        get: (target, key) => {
            const member = target[key];
            if (typeof member !== 'function') return member;
            return reads.includes(key) ? (first) => target[key](first) : member.bind(target);
        },
    });
}

/**
 * The tenant on 20 October, its subscription ended or, with `ended: false`,
 * in its trial with the add-ons `running` booked, and an open offer of
 * STANDARD naming the add-ons `offered`. Every store of the tenant the
 * conclusion and the return reach is held to the open transaction, or is
 * reached as `reaching` makes it; `subscribed: false` leaves the tenant
 * without a subscriber. With `promoCode` the offer names that code of
 * `codes`, and `checks` lists what the validation log was given.
 */
async function aConclusionHeldToItsTransaction(
    t,
    {
        ended = false,
        running = [],
        offered = [],
        subscribed = true,
        row = {},
        promoCode,
        reaching,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: RETURN_AT });
    const tenant = await aTenantThatEnded({
        ended,
        row: ended ? row : { ...IN_ITS_TRIAL, ...row },
    });
    for (const version of running) await book(tenant, version);

    const transactions = new TransactionsHeldToTheirConnection();
    const runner = transactions.runner(tenant.transactions);
    const held = reaching ?? ((port, name) => transactions.held(port, name));
    const subscriptions = held(tenant.subscription, 'subscriptions');
    const bookings = held(tenant.bookings, 'bookings');
    const bundles = fakeBundleRepo([...Object.values(ADD_ONS), CALENDAR_2]);
    const subscribers = new SubscriberService(
        held(fakeSubscriberRepo(subscribed ? [TENANT] : []), 'subscribers'),
        CATALOG,
    );
    const entitlements = { invalidateTenant: () => {} };
    const returns = new SubscriptionReturnService(
        subscriptions,
        null,
        held(tenant.ends, 'ends'),
        runner,
        null,
        ZONE,
        entitlements,
        null,
        held(tenant.holds, 'holds'),
    );
    const codes = new MemoryPromoCodes();
    const heldCodes = held(codes, 'promoCodes');
    codes.holdRepository = held(codes.holdRepository, 'promoCodeHolds');
    const redemptions = { expireDueRedemptions: async () => 0 };
    const checks = [];
    const validationLog = { log: async ({ result }) => void checks.push(result) };
    if (promoCode) codes.add(promoCode);
    const { offers, offer, statusOf } = await anOfferFor(tenant, {
        bundleVersionIds: offered.map((version) => version.id),
        promoCode: promoCode?.code,
        keptAs: (repo) => held(repo, 'offers'),
        promoCodes: promoCodesOver({
            codes: heldCodes,
            redemptions: held(redemptions, 'redemptions'),
            validationLog,
            transactions: runner,
        }).service,
        bundles,
        contracts: new SubscriptionContractService(
            held(tenant.contracts, 'contracts'),
            subscribers,
        ),
        transactions: runner,
        subscribers,
        returns,
        subscriptionRows: subscriptions,
        subscriptionUsage: subscriptions,
        bookings,
        addOnsBeside: new AddOnsBesideAChangeService(
            bookings,
            bundles,
            null,
            null,
            null,
            entitlements,
        ),
    });
    /** Concludes the offer, starting the subscription again in `within`. */
    const conclude = (options = {}, within = startingTheSubscription(tenant, RETURN_AT)) =>
        offers.conclude(offer.id, { ...concludedFor(RETURN_AT), ...options }, within);
    checks.length = 0;
    return { tenant, transactions, runner, returns, conclude, statusOf, offer, codes, checks };
}

const book = (tenant, version) =>
    tenant.bookings.add({
        subscriptionId: SUBSCRIPTION,
        bundleVersionId: version.id,
        startedAt: BOOKED,
    });

/**
 * Runs `change` once, right after the first read of the add-ons running, or of
 * what `[store, read]` names: where a request from another tab lands, between
 * the conclusion's checks and its lock. What was read before it stays as it
 * was read.
 */
function meanwhile(tenant, change, [store, read] = ['bookings', 'listActiveBySubscription']) {
    const reading = tenant[store][read].bind(tenant[store]);
    let changed = false;
    tenant[store][read] = async (...args) => {
        const found = structuredClone(await reading(...args));
        if (!changed) {
            changed = true;
            await change();
        }
        return found;
    };
}

const addOnsNamedBy = (contract) =>
    contract.lineItems.filter((item) => item.kind === 'bundle').map((item) => item.sourceVersionId);

/** The two transactions an offer is concluded on, each with how it is concluded there. */
const EITHER_TRANSACTION = [
    ['its own transaction', ({ conclude }, options, within) => conclude(options, within)],
    [
        'the caller’s transaction',
        ({ runner, conclude }, options, within) =>
            runner.run((tx) => conclude({ ...options, tx }, within)),
    ],
];

// @requirement SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open
describe('an offer concluded where a query beside its transaction is refused', () => {
    test('the premise: a store refuses a query beside the open transaction, and takes one on it', async (t) => {
        const { tenant, transactions, runner } = await aConclusionHeldToItsTransaction(t);
        const contracts = transactions.held(tenant.contracts, 'contracts');

        await assert.rejects(
            runner.run(() => contracts.list({ tenantId: TENANT })),
            /contracts\.list ran beside the open transaction/,
        );
        assert.deepEqual(await runner.run((tx) => contracts.list({ tenantId: TENANT }, tx)), []);
    });

    for (const [where, concludeOn] of EITHER_TRANSACTION) {
        // @requirement SC-MKT-024 — An offer is concluded into its contract in one step, or not at all
        test(`on ${where}, for a tenant without add-ons, reads nothing beside it`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t);

            const { contract } = await concludeOn(conclusion);

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.deepEqual(addOnsNamedBy(contract), []);
            assert.equal(conclusion.statusOf(), 'consumed');
        });

        // @requirement SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed
        test(`on ${where}, names an add-on running that the offer does not`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, {
                running: [ADD_ONS.calendar],
            });

            const { contract } = await concludeOn(conclusion);

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.deepEqual(addOnsNamedBy(contract), [ADD_ONS.calendar.id]);
        });

        // @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
        test(`on ${where}, takes back a tenant whose subscription ended`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, { ended: true });

            await concludeOn(conclusion);

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.deepEqual(
                endsOf(conclusion.tenant).map((end) => end.liftedAt),
                [RETURN_AT],
            );
            assert.equal((await contractsOf(conclusion.tenant)).length, 1);
        });

        // @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
        test(`on ${where}, takes back a pilot held past its deletion day, reading it on that transaction`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, {
                ended: true,
                row: { isPilot: true },
            });
            t.mock.timers.setTime(DELETION_DAY.getTime());

            await concludeOn(conclusion);

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.deepEqual(
                endsOf(conclusion.tenant).map((end) => end.liftedAt),
                [DELETION_DAY],
            );
        });

        // @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
        test(`on ${where}, leaves a suspension without an end as it is`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t);
            await heldBy(conclusion.tenant, 'suspended');

            await concludeOn(conclusion);

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.deepEqual(
                reasonsOf(conclusion.tenant).map((reason) => [reason.kind, reason.liftedAt]),
                [['suspended', null]],
            );
        });

        for (const [what, code, prepare] of [
            [
                'from its deletion day',
                'TENANT_RETURN_DELETION_DAY_REACHED',
                (_conclusion, t) => t.mock.timers.setTime(DELETION_DAY.getTime()),
            ],
            [
                'once its deletion has begun',
                'TENANT_BEING_DELETED',
                (conclusion) => heldBy(conclusion.tenant, 'deleting'),
            ],
        ]) {
            // @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
            test(`on ${where}, is refused ${what}, and writes nothing`, async (t) => {
                const conclusion = await aConclusionHeldToItsTransaction(t, { ended: true });
                await prepare(conclusion, t);

                await assert.rejects(concludeOn(conclusion), refusedWith(code));

                assert.deepEqual(conclusion.transactions.refused, []);
                assert.equal(conclusion.statusOf(), 'open');
                assert.deepEqual(await contractsOf(conclusion.tenant), []);
                assert.equal(endsOf(conclusion.tenant)[0].liftedAt, null);
            });
        }

        // @requirement SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed
        for (const [what, change] of [
            ['booked', ({ tenant }) => book(tenant, ADD_ONS.storage)],
            [
                'ended',
                ({ tenant, booked }) =>
                    tenant.bookings.cancel(booked.id, {
                        canceledAt: RETURN_AT,
                        canceledEffectiveAt: RETURN_AT,
                    }),
            ],
            [
                'moved to another version',
                ({ booked }) => Object.assign(booked, { bundleVersionId: CALENDAR_2.id }),
            ],
        ]) {
            test(`on ${where}, is refused as changed where an add-on is ${what} between its checks and its lock`, async (t) => {
                const conclusion = await aConclusionHeldToItsTransaction(t);
                const { tenant } = conclusion;
                const booked = await book(tenant, ADD_ONS.calendar);
                meanwhile(tenant, () => change({ tenant, booked }));

                await assert.rejects(concludeOn(conclusion), refusedWith('CHECKOUT_OFFER_CHANGED'));

                assert.deepEqual(conclusion.transactions.refused, []);
                assert.equal(conclusion.statusOf(), 'open');
                assert.deepEqual(await contractsOf(tenant), []);
            });
        }

        // @requirement SC-MKT-024 — An offer is concluded into its contract in one step, or not at all
        test(`on ${where}, concludes a sign-up whose subscription begins in \`within\``, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, {
                subscribed: false,
                row: { tenantId: null },
            });
            const { row } = conclusion.tenant.subscription;

            const { contract } = await concludeOn(
                conclusion,
                { subscriber: { legalName: 'Fahrschule Weber' } },
                async () => Object.assign(row, { tenantId: TENANT }),
            );

            assert.deepEqual(conclusion.transactions.refused, []);
            assert.equal(contract.subscriber.legalName, 'Fahrschule Weber');
        });
    }

    for (const [where, concludeOn] of EITHER_TRANSACTION) {
        // @requirement SC-MKT-024 — An offer is concluded into its contract in one step, or not at all
        test(`on ${where}, concludes over stores whose reads take no transaction`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, {
                ended: true,
                running: [ADD_ONS.calendar],
                reaching: takingNoTransaction,
            });

            const { contract } = await concludeOn(conclusion);

            assert.deepEqual(addOnsNamedBy(contract), [ADD_ONS.calendar.id]);
            assert.deepEqual(
                endsOf(conclusion.tenant).map((end) => end.liftedAt),
                [RETURN_AT],
            );
        });
    }

    // @requirement SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed
    test('ends the add-on running that the offer includes, once it has committed', async (t) => {
        const conclusion = await aConclusionHeldToItsTransaction(t, {
            running: [ADD_ONS.dms],
            offered: [ADD_ONS.premium],
        });

        const { contract, addOnsEnded } = await conclusion.conclude();

        assert.deepEqual(conclusion.transactions.refused, []);
        assert.deepEqual(addOnsNamedBy(contract), [ADD_ONS.premium.id]);
        const [booked] = await conclusion.tenant.bookings.listBySubscription(SUBSCRIPTION);
        assert.deepEqual(addOnsEnded, { ended: [booked.id], notEnded: [] });
        assert.deepEqual(booked.canceledEffectiveAt, RETURN_AT);
    });

    // @requirement SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed
    test('names the add-on of a subscription begun on the caller’s transaction just before it', async (t) => {
        const conclusion = await aConclusionHeldToItsTransaction(t, { row: { tenantId: null } });
        const { tenant, runner, conclude } = conclusion;

        const { contract } = await runner.run(async (tx) => {
            Object.assign(tenant.subscription.row, { tenantId: TENANT });
            await book(tenant, ADD_ONS.calendar);
            return conclude({ tx });
        });

        assert.deepEqual(conclusion.transactions.refused, []);
        assert.deepEqual(addOnsNamedBy(contract), [ADD_ONS.calendar.id]);
    });

    for (const [when, askedTwice] of [
        ['again', async (conclude) => [await conclude(), await conclude()]],
        [
            'by the call that lost to another one',
            async (conclude, tenant) => {
                let winner;
                // After the checks, the last of which asks for a running contract.
                meanwhile(tenant, async () => (winner = await conclude()), ['contracts', 'list']);
                const loser = await conclude();
                return [winner, loser];
            },
        ],
    ]) {
        // @requirement SC-MKT-024 — An offer is concluded into its contract in one step, or not at all
        test(`concluded ${when} on the caller’s transaction, answers the conclusion that stands`, async (t) => {
            const conclusion = await aConclusionHeldToItsTransaction(t, {
                running: [ADD_ONS.dms],
                offered: [ADD_ONS.premium],
            });
            const { tenant, transactions, runner, conclude } = conclusion;

            const [stands, answered] = await runner.run((tx) =>
                askedTwice(() => conclude({ tx }), tenant),
            );

            assert.deepEqual(transactions.refused, []);
            assert.equal(answered.contract.id, stands.contract.id);
            const [booked] = await tenant.bookings.listBySubscription(SUBSCRIPTION);
            assert.deepEqual(
                answered.addOnsIncluded.addOns.map((addOn) => addOn.subscriptionBundleId),
                [booked.id],
            );
        });
    }
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('an application taking a tenant back in its own transaction', () => {
    test('has everything read on that transaction', async (t) => {
        const { tenant, transactions, runner, returns } = await aConclusionHeldToItsTransaction(t, {
            ended: true,
        });

        const lifted = await runner.run((tx) =>
            returns.takeBackWithin(TENANT, RETURN_AT, ADMIN_TAG, tx),
        );

        assert.deepEqual(transactions.refused, []);
        assert.equal(lifted.subscriptionId, SUBSCRIPTION);
        assert.equal(reasonsOf(tenant)[0].liftedBy, ADMIN_TAG);
    });

    test('is refused on it from the deletion day, and nothing is lifted', async (t) => {
        const { tenant, transactions, runner, returns } = await aConclusionHeldToItsTransaction(t, {
            ended: true,
        });

        await assert.rejects(
            runner.run((tx) => returns.takeBackWithin(TENANT, DELETION_DAY, ADMIN_TAG, tx)),
            refusedWith('TENANT_RETURN_DELETION_DAY_REACHED'),
        );

        assert.deepEqual(transactions.refused, []);
        assert.equal(endsOf(tenant)[0].liftedAt, null);
    });
});

/**
 * How a code stands when the offer naming it is concluded, and the reason it
 * is refused for, or null where the offer is concluded with it. `since` is
 * what happened after the offer was priced; nothing has lapsed the code or
 * given a hold back yet.
 */
const CODES = [
    ['a code that stands', {}, null],
    [
        'a code whose validity ended',
        { since: ({ code }) => (code.validUntil = inDays(-1)) },
        'EXPIRED',
    ],
    [
        'a code paused before its validity ended',
        { since: ({ code }) => Object.assign(code, { status: 'PAUSED', validUntil: inDays(-1) }) },
        'EXPIRED',
    ],
    ['a code paused', { since: ({ code }) => (code.status = 'PAUSED') }, 'PAUSED'],
    [
        'a code paused whose slot the offer holds',
        {
            since: async ({ codes, code, offer }) => {
                await codes.holdRepository.take({
                    promoCodeId: code.id,
                    checkoutOfferId: offer.id,
                    expiresAt: inDays(1),
                });
                code.status = 'PAUSED';
            },
        },
        null,
    ],
    [
        'the last slot, held for another checkout until yesterday',
        { terms: { maxRedemptions: 1 }, since: heldForAnotherUntil(-1) },
        null,
    ],
    [
        'the last slot, held for another checkout until tomorrow',
        { terms: { maxRedemptions: 1 }, since: heldForAnotherUntil(1) },
        'EXHAUSTED',
    ],
    [
        'the last slot, taken by a redemption whose term ended',
        {
            terms: { maxRedemptions: 1 },
            since: ({ code }) => (code.redemptionsCount = 1),
        },
        'EXHAUSTED',
    ],
];

function heldForAnotherUntil(days) {
    return ({ codes, code }) =>
        codes.holdRepository.take({
            promoCodeId: code.id,
            checkoutOfferId: 'another-offer',
            expiresAt: inDays(days),
        });
}

describe('an offer with a promo code', () => {
    for (const [where, concludeOn] of EITHER_TRANSACTION) {
        for (const [what, { terms = {}, since = () => {} }, refusal] of CODES) {
            // @requirement SC-MKT-024 — An offer is concluded into its contract in one step, or not at all
            test(`on ${where}, with ${what}, is ${refusal ? `refused as ${refusal}` : 'concluded'}`, async (t) => {
                const conclusion = await aConclusionHeldToItsTransaction(t, {
                    promoCode: { code: 'START10', ...terms },
                });
                const { codes, offer, checks } = conclusion;
                const code = [...codes.codes.values()][0];
                await since({ codes, code, offer });

                const concluding = concludeOn(conclusion);

                if (refusal) {
                    await assert.rejects(concluding, (error) => {
                        const { code: refusedAs, params } = error.getResponse();
                        assert.equal(refusedAs, 'CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED');
                        assert.equal(params.reason, refusal);
                        return true;
                    });
                } else {
                    await concluding;
                }
                assert.deepEqual(conclusion.transactions.refused, []);
                assert.equal(conclusion.statusOf(), refusal ? 'open' : 'consumed');
                assert.deepEqual(checks, [refusal ?? 'VALID']);
            });
        }
    }
});

// @requirement SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open
describe('the account read while a conclusion or a return holds its lock', () => {
    const ENDED_ON_THE_5TH = new Date('2026-10-05T08:00:00.000Z');

    /** The tenant charged for October and ended on the 5th, and its journal over stores held to their transaction. */
    async function anAccountHeldToItsTransaction() {
        const world = await aChargedTenant({ addOn: true });
        await endedAtOnce(world, ENDED_ON_THE_5TH);
        const { tenant, ledger, told, withdrawals } = world;
        const transactions = new TransactionsHeldToTheirConnection();
        const held = (port, name) => transactions.held(port, name);
        const journal = new SubscriberChargeService(
            held(ledger, 'ledger'),
            held(tenant.contracts, 'contracts'),
            held({ findByTenantId: async () => ({ id: 'subscriber-t1' }) }, 'subscribers'),
            held(tenant.subscription, 'subscriptions'),
            held(tenant.bookings, 'bookings'),
            null,
            held({ listForSubscription: async () => told }, 'notices'),
            held({ list: async () => withdrawals }, 'withdrawals'),
        );
        return { journal, transactions, runner: transactions.runner() };
    }

    for (const [what, asked] of [
        [
            'the period charged that still runs',
            (journal, tx) => journal.chargedPeriodAt(TENANT, RETURN_AT, tx),
        ],
        [
            'what the first invoice would ask',
            (journal, tx) =>
                journal.chargesOfOpening(
                    TENANT,
                    {
                        billingCycle: 'MONTHLY',
                        planVersionId: V3.id,
                        periodStart: RETURN_AT,
                        periodEnd: new Date('2026-11-20T09:00:00.000Z'),
                        timeZone: 'Europe/Berlin',
                        contract: {
                            tenantId: TENANT,
                            effectiveFrom: RETURN_AT,
                            lineItems: [line('plan', 'STANDARD', 59, { sourceVersionId: V3.id })],
                        },
                    },
                    tx,
                ),
        ],
    ]) {
        test(`${what} is read on it, and reads the same as outside`, async () => {
            const { journal, transactions, runner } = await anAccountHeldToItsTransaction();

            const outside = await asked(journal);
            const within = await runner.run((tx) => asked(journal, tx));

            assert.deepEqual(transactions.refused, []);
            assert.ok(outside, 'there is something to read');
            assert.deepEqual(within, outside);
        });
    }
});
