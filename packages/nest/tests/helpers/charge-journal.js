// A subscriber's account in memory: the subscription, its contracts, its
// bookings and the journal, behind the ports `SubscriberChargeService` reads.
//
// The journal fake holds the natural key the way the unique index does, so a
// test that derives a charge twice sees what an adapter would do with it.

import { AsyncLocalStorage } from 'node:async_hooks';

import {
    assertCorrectionsFitTheirCharges,
    correctedChargeIdsOf,
    invoiceGroupsOf,
    lineCorrectionsOf,
    subscriberChargeColumns,
    toCents,
} from '@saasicat/core';
import {
    BookingLock,
    SubscriberAccountService,
    SubscriberChargeService,
    computeNextBundlePeriod,
    computeNextPeriod,
} from '../../dist/billing/index.js';
import { FakeSubscriptionContractRepository } from '../../dist/testing/index.js';
import { openingPeriodsOf } from './opening-a-bookings-period.js';

export const PARTIES = {
    subscriberId: 'subscriber-1',
    subscriber: {
        customerNumber: '10001',
        legalName: 'Tenant One GmbH',
        vatId: null,
        taxNumber: null,
        addressLine1: null,
        addressLine2: null,
        postalCode: null,
        city: null,
        country: null,
    },
    issuer: null,
};

export const utc = (iso) => new Date(`${iso}T00:00:00.000Z`);

const HOUR = 3_600_000;

/**
 * The moment of the run that is writing, where one is. A store stamps a row's
 * `createdAt` on the application's clock as the row is written; a test's clock
 * is the moment it brings the account up to date at, so the journal takes that.
 */
const writingAt = new AsyncLocalStorage();

/**
 * `SubscriberChargeService` whose runs hand their moment to the journal
 * (`aJournal`), so what a run writes carries it as `createdAt` — whoever calls
 * the run: a test, or a change or an end that brings the account up to date.
 */
export class ChargesWrittenAtTheirRun extends SubscriberChargeService {
    recordDueCharges(tenantId, now = new Date()) {
        return writingAt.run(now, () => super.recordDueCharges(tenantId, now));
    }

    recordChargesBeforeErasing(tenantId, now) {
        return writingAt.run(now, () => super.recordChargesBeforeErasing(tenantId, now));
    }

    recordChargesBefore(tenantId, movesAt, ...rest) {
        const now = new Date(movesAt.getTime() - 1);
        return writingAt.run(now, () => super.recordChargesBefore(tenantId, movesAt, ...rest));
    }

    recordChargesOfAddOnsBefore(tenantId, ids, endsAt, onMoved) {
        const now = new Date(endsAt.getTime() - 1);
        return writingAt.run(now, () =>
            super.recordChargesOfAddOnsBefore(tenantId, ids, endsAt, onMoved),
        );
    }

    recordWaitedOn(tenantId, at, tx) {
        const now = new Date(at.getTime() - 1);
        return writingAt.run(now, () => super.recordWaitedOn(tenantId, at, tx));
    }

    recordChargesBeforeOn(tenantId, movesAt, tx) {
        const now = new Date(movesAt.getTime() - 1);
        return writingAt.run(now, () => super.recordChargesBeforeOn(tenantId, movesAt, tx));
    }

    recordDueChargesOn(tenantId, now, tx) {
        return writingAt.run(now, () => super.recordDueChargesOn(tenantId, now, tx));
    }
}

/** The add-on the account books: 10 a month. */
export const ARCHIVE = () => line('bundle', 'ARCHIVE', 10, { sourceVersionId: 'bv-archive' });

/** A contract line as the freeze or an offer writes it. */
export function line(kind, sourceKey, priceNet, overrides = {}) {
    return {
        kind,
        sourceKey,
        sourceVersionId: null,
        titleSnapshot: sourceKey,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet,
        priceGross: Math.round(priceNet * 119) / 100,
        billingCycle: 'monthly',
        currency: 'EUR',
        taxRate: 19,
        taxAmount: Math.round(priceNet * 19) / 100,
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: null,
        ...overrides,
    };
}

/**
 * The invoice the charges of `account` booked at `at` under `contract` make,
 * as `invoiceGroupsOf` groups them: each charge as `[origin, source, amount]`,
 * and the total — or null where they make none.
 */
export function invoiceAt(account, contract, at) {
    const group = invoiceGroupsOf(account.ledger.rows).find(
        (one) => one.contractId === contract.id && one.bookedAt.getTime() === at.getTime(),
    );
    if (!group) return null;
    return {
        charges: group.charges.map((charge) => [charge.origin, charge.source, charge.amountNet]),
        totalNet: group.charges.reduce((sum, charge) => sum + toCents(charge.amountNet), 0) / 100,
    };
}

/**
 * The reduction line the announcement of withdrawal `fw-1` adds for the plan
 * `STANDARD`: `amountNet` off a month for the days without the feature.
 */
export function planReductionLine(amountNet, overrides = {}) {
    return line('discount', 'feature-withdrawal:fw-1', -amountNet, {
        metadata: {
            generated: true,
            source: 'feature-withdrawal',
            reduction: {
                withdrawalId: 'fw-1',
                line: 'plan',
                key: 'STANDARD',
                subscriptionBundleId: null,
                amountNet,
            },
        },
        ...overrides,
    });
}

/** The discount line an offer concludes with, carrying what it was built from. */
export function discountLine(discountNet, { promoCode = null, promotions = [] } = {}) {
    return line(
        'discount',
        promoCode?.code ?? promotions[0]?.id ?? 'price-discount',
        -discountNet,
        {
            metadata: {
                generated: true,
                source: promoCode ? 'promo_code' : 'promotion',
                discountNet,
                promotionSnapshots: promotions,
                promoCodeSnapshot: promoCode,
            },
        },
    );
}

/**
 * Refuses `charges` where a store refuses them, before anything is written:
 * a charge of a shape the columns do not take, and a correction that names a
 * charge not in `rows`, or is not what `counterEntryOf` makes of it.
 */
export function heldToTheStoresRules(charges, rows) {
    for (const charge of charges) subscriberChargeColumns(charge);
    const named = correctedChargeIdsOf(charges);
    for (const id of named) {
        if (!rows.some((row) => row.id === id)) {
            throw new Error(`charge '${id}' a correction names does not exist`);
        }
    }
    assertCorrectionsFitTheirCharges(
        charges,
        rows.filter((row) => named.includes(row.id)),
    );
}

/**
 * Cancels the invoice that holds the charges of `ledger` from `start`, the
 * plan's charge owed at `owed`, as the operator's cancellation writes it
 * (`lineCorrectionsOf`): a discount on the invoice shrinks with what it
 * reduced, and a feature withdrawal's reduction of the plan — read off its line
 * in `contracts`, as the cancellation reads it — keeps its amount as far as
 * what is left covers it. The counter-entries are booked, and written, eight
 * hours after `start`.
 */
export async function cancelledOwing(ledger, start, owed, { contracts } = {}) {
    const charged = ledger.rows.filter(
        (row) => row.periodStart.getTime() === start.getTime() && row.origin !== 'correction',
    );
    const invoice = {
        id: `cancelled-invoice-${ledger.rows.length}`,
        number: 'RE-CANCELLED',
        lines: charged.map((row, index) => ({
            position: index + 1,
            chargeId: row.id,
            origin: row.origin,
            source: row.source,
        })),
    };
    const reductions = new Set();
    for (const row of charged) {
        const contract = await contracts?.findById(row.contractId);
        const line = contract?.lineItems.find((item) => item.id === row.contractLineItemId);
        if (line?.metadata?.source === 'feature-withdrawal') reductions.add(row.id);
    }
    const plan = invoice.lines.find((one) => one.source === 'plan');
    const bookedAt = new Date(start.getTime() + 8 * HOUR);
    const { counterEntries } = lineCorrectionsOf(invoice, [{ position: plan.position, owed }], {
        journal: ledger.rows,
        reduces: (discount) =>
            reductions.has(discount.id)
                ? { source: 'plan', keepsItsAmount: true }
                : { source: 'plan' },
        reason: 'Not owed in full',
        bookedAt,
    });
    await writingAt.run(bookedAt, () => ledger.recordCharges(counterEntries));
}

/**
 * The journal in memory, keeping the natural key the way the unique index does
 * and refusing what a store refuses. A row is written at the moment of the run
 * that writes it (`ChargesWrittenAtTheirRun`); one a test writes itself, on the
 * machine's clock. `rows` is where it is kept, where another store of the test
 * reads it too.
 */
export function aJournal(rows = []) {
    // Everything a run asked to write, including what the key turned away.
    const offered = [];
    // Which transaction of `transactionsOver` each row was written on.
    const writtenOn = new WeakMap();
    const keyOf = (c) =>
        [c.subscriptionId, c.source, c.sourceRef, c.periodStart.toISOString(), c.origin].join('|');
    return {
        rows,
        offered,
        // One call at a time: nothing here ever waits for the account's turn.
        async holdAccount() {},
        async recordCharges(charges, tx) {
            offered.push(...charges);
            heldToTheStoresRules(charges, rows);
            const written = [];
            for (const charge of charges) {
                if (rows.some((row) => keyOf(row) === keyOf(charge))) continue;
                const row = {
                    ...charge,
                    id: `charge-${rows.length + 1}`,
                    createdAt: writingAt.getStore() ?? new Date(),
                };
                rows.push(row);
                written.push(row);
                writtenOn.set(row, tx?.turn);
            }
            return written;
        },
        /** Takes back the rows written on the transaction `turn`, as its rollback does. */
        takeBack(turn) {
            rows.splice(0, rows.length, ...rows.filter((row) => writtenOn.get(row) !== turn));
        },
        async listBySubscription(subscriptionId) {
            return rows
                .filter((row) => row.subscriptionId === subscriptionId)
                .sort((a, b) => a.periodStart - b.periodStart);
        },
        async listBySubscriber(subscriberId) {
            return rows
                .filter((row) => row.subscriberId === subscriberId)
                .sort((a, b) => a.periodStart - b.periodStart);
        },
    };
}

/** Each transaction by itself, for a test in which nothing else writes. */
const ONE_AT_A_TIME = { run: (work) => work({}) };

/** The freeze `freezeOf()` answers once a test has composed it, for an account the freeze itself is composed over. */
export const freezeBoundLater = (freezeOf) =>
    Object.fromEntries(
        [
            'assertPartyFor',
            'composeForAChange',
            'contractInForceSince',
            'freezeOnPlanChange',
            'hasContractInForce',
            'underContractFrom',
            'writeContractDue',
            'writeOfAChange',
        ].map((name) => [name, (...given) => freezeOf()[name](...given)]),
    );

/**
 * `freeze` as the journal writes a missing contract through: one that knows
 * only how to write a contract at once is asked to where the contract composed
 * is written, with what the journal handed over for it.
 */
function freezeOfTheJournal(freeze, versionBound) {
    if (!freeze || 'composeForAChange' in freeze) return freeze;
    return {
        writeContractDue: async () => false,
        async composeForAChange(tenantId, change, intended) {
            const { effectiveFrom } = intended;
            const originalPlanVersionId = versionBound();
            const next = { tenantId, effectiveFrom, originalPlanVersionId, lineItems: [] };
            return { change, intended, next };
        },
        async writeOfAChange({ change, intended, next }, _tx, agreed) {
            const { cycle, effectiveFrom, endsAt } = intended;
            const { onlyAsSuccessor } = change;
            await freeze.freezeOnPlanChange(
                next.tenantId,
                change.plan,
                cycle,
                effectiveFrom,
                endsAt,
                agreed ? { agreed, onlyAsSuccessor } : { onlyAsSuccessor },
            );
            return true;
        },
    };
}

/**
 * A monthly subscription and the account behind it. `subscription` is changed
 * in place by a test to roll its window forward, the way a renewal job would.
 * `contracts` and `ledger` are where the contracts and the journal are kept,
 * and `parties` who the contracts are concluded between, where another store of
 * the test reads them too; a run takes the account's turn on `transactions`,
 * and has `contractsAhead` write a contract its bookings moved away from. A
 * contract that is missing it writes through `freeze` under `lock`, or under one
 * over these very rows.
 * `scheduledChangesAreMade: false` is an installation without the run that
 * makes scheduled changes, `versionsAreRetired: false` one without the run that
 * makes a retirement's moves, and `timeZone` the installation's zone.
 */
export function anAccount({
    subscription: overrides = {},
    subscriber = { id: 'subscriber-1' },
    parties = PARTIES,
    contracts = new FakeSubscriptionContractRepository(),
    ledger = aJournal(),
    freeze = null,
    reductions = null,
    transactions = null,
    contractsAhead = null,
    scheduledChangesAreMade = true,
    versionsAreRetired = true,
    announcedMoves = null,
    timeZone = 'UTC',
    lock = null,
} = {}) {
    const subscription = {
        id: 'sub-1',
        plan: 'STANDARD',
        planVersion: { id: 'pv-standard', planId: 'STANDARD', features: [] },
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: null,
        startedAt: utc('2026-01-01'),
        currentPeriodStart: utc('2026-01-01'),
        currentPeriodEnd: utc('2026-02-01'),
        minimumTermUntil: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        billingAnchorDay: 1,
        ...overrides,
    };
    const bookings = [];
    // The retirement notices the subscription was told, as the record keeps them.
    const told = [];
    // The feature withdrawals on record.
    const withdrawals = [];
    let deleted = false;
    const subscribers = {
        findByTenantId: async () => (deleted ? null : subscriber),
        findById: async (id) => (subscriber?.id === id ? subscriber : null),
    };
    // Read as a store answers them: a row changed later is another read.
    const subscriptions = { findForTenant: async () => (deleted ? null : { ...subscription }) };
    // The notice store, as a change that ends a booking records into it.
    // Read the most recently recorded first, as the port says.
    const notices = {
        listForSubscription: async () => [...told].reverse(),
        listOfKindSince: async (kind) => told.filter((record) => record.kind === kind).reverse(),
        async record(records) {
            for (const record of records) told.push({ ...record, delivery: null });
            return records.length;
        },
    };
    const lockOverTheRows = () =>
        new BookingLock(
            transactions ?? ONE_AT_A_TIME,
            {
                findByTenantId: () => subscriptions.findForTenant(),
                findByTenantIdLocked: () => subscriptions.findForTenant(),
            },
            {
                listActiveBySubscription: async (_id, at) =>
                    bookings
                        .filter(({ canceledEffectiveAt: endsAt }) => endsAt === null || endsAt > at)
                        .map((booking) => ({ ...booking })),
            },
            { invalidateTenant() {} },
            contracts,
        );
    const serviceOver = (journal) =>
        new ChargesWrittenAtTheirRun(
            journal,
            contracts,
            subscribers,
            subscriptions,
            {
                listBySubscription: async () => bookings.map((booking) => ({ ...booking })),
                ...openingPeriodsOf((id) => bookings.find((one) => one.id === id)),
            },
            freezeOfTheJournal(freeze, () => subscription.planVersion.id),
            notices,
            { list: async () => withdrawals },
            null,
            reductions,
            transactions,
            contractsAhead,
            scheduledChangesAreMade ? { findDuePendingPlanChanges: async () => [] } : null,
            { timeZone },
            versionsAreRetired ? {} : null,
            announcedMoves,
            lock ?? lockOverTheRows(),
        );
    const contractData = ({
        effectiveFrom = utc('2026-01-01'),
        lineItems,
        offer = null,
        until = null,
        noticeDays = 14,
    }) => ({
        tenantId: 't1',
        parties,
        effectiveFrom,
        effectiveUntil: until,
        cancellationNoticeDays: noticeDays,
        termsVersion: null,
        agreedAt: effectiveFrom,
        originalOfferId: offer,
        priceSnapshot: {
            currency: 'EUR',
            // That of its plan, as a contract is composed.
            billingCycle: lineItems.find(({ kind }) => kind === 'plan')?.billingCycle ?? 'monthly',
            subtotalNet: 0,
            discountNet: 0,
            totalNet: 0,
            vatRate: 19,
            totalGross: 0,
        },
        lineItems,
    });
    const service = serviceOver(ledger);
    const reader = new SubscriberAccountService(ledger, contracts, subscribers);
    return {
        subscription,
        bookings,
        ledger,
        service,
        /** The service over `journal`, such as one that stops a call of it. */
        serviceOver,
        contracts,
        notices,
        told,
        withdrawals,
        /**
         * Writes a contract for the tenant, with the lines given. A freeze
         * writes the version the subscription is bound to, so a plan line
         * naming a version binds the subscription to it, as the change that
         * froze it did; `binds: false` writes one the binding has left.
         */
        async contract({ binds = true, ...given }) {
            const plan = given.lineItems.find(
                (item) => item.kind === 'plan' && item.sourceVersionId,
            );
            if (binds && plan && plan.sourceVersionId !== subscription.planVersion?.id) {
                subscription.planVersion = {
                    id: plan.sourceVersionId,
                    planId: plan.sourceKey,
                    features: plan.featuresSnapshot,
                };
            }
            return contracts.create(contractData(given));
        },
        /** That contract as it would be written, for a test that writes it itself. */
        contractData,
        /** Deletes the tenant, its subscription with it; the subscriber's record stays. */
        deleteTenant() {
            deleted = true;
        },
        /** Supersedes the contract in force at `at`, the way a freeze does. */
        async supersede(at) {
            const running = await contracts.findActiveByTenantId('t1', at);
            if (running) {
                await contracts.terminate(running.id, {
                    tenantId: running.tenantId,
                    effectiveUntil: at,
                    status: 'superseded',
                });
            }
        },
        /** Whether a contract of the tenant is in force at `at`, as the freeze answers it. */
        async hasContractInForce(at) {
            return (await contracts.findActiveByTenantId('t1', at)) !== null;
        },
        /** The account as the operator reads it, in the subscriber's record. */
        read(subscriberId = subscriber?.id ?? 'no-subscriber') {
            return reader.accountOf(subscriberId);
        },
        /** Brings the account up to date at `now`, as the application's call does. */
        charge(now) {
            return service.recordDueCharges('t1', now);
        },
        /**
         * Records that the subscription was told its version is retired, taking
         * effect on `effectiveAt` — what the announcement writes, delivered to an
         * administrator: the replacement costs `net` a month. With
         * `{ delivered: false }` it is recorded and has reached nobody.
         */
        toldOfRetirement(planVersionId, effectiveAt, { delivered = true, net = 52 } = {}) {
            told.push({
                kind: 'version-retired',
                subscriptionId: subscription.id,
                delivery: delivered
                    ? { recipients: ['admin@example.com'], channel: 'email' }
                    : null,
                content: {
                    subscriptionId: subscription.id,
                    retirementId: 'ret-1',
                    retired: { planKey: subscription.plan, planVersionId },
                    replacement: {
                        planKey: subscription.plan,
                        planVersionId: 'pv-next',
                        features: [],
                        monthlyNet: net,
                        yearlyNet: net && net * 10,
                    },
                    billingCycle: subscription.billingCycle,
                    effectiveAt: effectiveAt.toISOString(),
                },
            });
        },
        /**
         * Records that the booking `subscriptionBundleId` was told its add-on
         * version `retired` is retired onto `replacement`, taking effect on
         * `effectiveAt`; with `{ delivered: false }` it has reached nobody.
         */
        toldOfAddOnRetirement(
            subscriptionBundleId,
            { retired, replacement, effectiveAt },
            { delivered = true } = {},
        ) {
            told.push({
                kind: 'bundle-version-retired',
                subscriptionId: subscription.id,
                delivery: delivered
                    ? { recipients: ['admin@example.com'], channel: 'email' }
                    : null,
                content: {
                    retirementId: 'bret-1',
                    subscriptionBundleId,
                    retired: { bundleVersionId: retired },
                    replacement: { bundleVersionId: replacement },
                    effectiveAt: effectiveAt.toISOString(),
                },
            });
        },
        /**
         * Records a feature withdrawal and that the subscription was told of it,
         * as the announcement writes both. The withdrawal is kept as given, so a
         * test lifts it by setting `liftedFrom` on it.
         */
        toldOfWithdrawal(withdrawal) {
            withdrawals.push(withdrawal);
            told.push({
                kind: 'feature-withdrawn',
                subject: withdrawal.id,
                subscriptionId: subscription.id,
                delivery: null,
                content: { withdrawalId: withdrawal.id, lines: [] },
            });
            return withdrawal;
        },
        /**
         * Ends the subscription — or, with a booking's id, that booking — at
         * once at `at`, as ending at once under a withdrawal records it.
         */
        endAtOnce(at, subscriptionBundleId = null) {
            if (subscriptionBundleId === null) {
                subscription.canceledAt = at;
                subscription.canceledEffectiveAt = at;
                subscription.status = 'CANCELED';
            } else {
                const booking = bookings.find((one) => one.id === subscriptionBundleId);
                booking.canceledAt = at;
                booking.canceledEffectiveAt = at;
            }
            told.push({
                kind: 'ended-at-once',
                subject: subscriptionBundleId ?? subscription.id,
                subscriptionId: subscription.id,
                delivery: null,
                content: {
                    withdrawalId: 'fw-1',
                    subscriptionBundleId,
                    endedAt: at.toISOString(),
                },
            });
        },
        /**
         * Records that a change ended the booking `subscriptionBundleId` at
         * `at` because something now holds it whole, and ends it there, as the
         * change writes both. With `{ ends: false }` it is recorded and the
         * booking runs on — an attempt that was taken back.
         */
        endedByChange(at, subscriptionBundleId, { ends = true, ...content } = {}) {
            const booking = bookings.find((one) => one.id === subscriptionBundleId);
            if (ends) {
                booking.canceledAt = at;
                booking.canceledEffectiveAt = at;
            }
            told.push({
                kind: 'add-on-ended-by-change',
                subject: `${subscriptionBundleId}@${at.toISOString()}`,
                subscriptionId: subscription.id,
                delivery: null,
                content: {
                    kind: 'add-on-ended-by-change',
                    tenantId: 't1',
                    subscriptionId: subscription.id,
                    subscriptionBundleId,
                    bundleVersionId: booking.bundleVersionId,
                    bundleName: 'DMS',
                    coveredBy: 'BUSINESS',
                    endedAt: at.toISOString(),
                    by: { kind: 'plan-change', planKey: 'BUSINESS' },
                    ...content,
                },
            });
        },
        /** Moves the plan's window, as a renewal job does. */
        roll(start, end) {
            subscription.currentPeriodStart = start;
            subscription.currentPeriodEnd = end;
        },
        /**
         * The application's renewal job at `now`, as the guide writes it: what
         * the ending windows owe is charged, the plan's window and then each
         * booking's are moved to what the platform answers, and what they open
         * is charged.
         */
        async renew(now) {
            await service.recordDueCharges('t1', now);
            Object.assign(subscription, computeNextPeriod(subscription, now));
            const endsAt = subscription.canceledEffectiveAt ?? subscription.canceledAt;
            for (const booking of bookings) {
                Object.assign(
                    booking,
                    computeNextBundlePeriod(booking, { ...subscription, endsAt }, now),
                );
            }
            return service.recordDueCharges('t1', now);
        },
        /** Books an add-on, by default on 21 January for the rest of the month. */
        book(overrides = {}) {
            const booking = {
                id: `booking-${bookings.length + 1}`,
                subscriptionId: 'sub-1',
                bundleVersionId: 'bv-archive',
                startedAt: utc('2026-01-21'),
                minimumTermEndsAt: null,
                billingCycle: 'MONTHLY',
                currentPeriodStart: utc('2026-01-21'),
                currentPeriodEnd: utc('2026-02-01'),
                canceledAt: null,
                canceledEffectiveAt: null,
                createdAt: utc('2026-01-21'),
                updatedAt: utc('2026-01-21'),
                ...overrides,
            };
            bookings.push(booking);
            return booking;
        },
        /** The discount entries, each with the reference that says whose reduction it is. */
        discounts() {
            return [...ledger.rows]
                .filter((row) => row.source === 'discount')
                .sort(
                    (a, b) =>
                        a.periodStart - b.periodStart ||
                        a.sourceRef.localeCompare(b.sourceRef) ||
                        a.origin.localeCompare(b.origin),
                )
                .map((row) => [
                    row.periodStart.toISOString().slice(0, 10),
                    row.sourceRef,
                    row.origin,
                    row.amountNet,
                ]);
        },
        /** The journal as `[period start, source, origin, amount]`, oldest first. */
        entries() {
            return [...ledger.rows]
                .sort((a, b) => a.periodStart - b.periodStart || a.source.localeCompare(b.source))
                .map((row) => [
                    row.periodStart.toISOString().slice(0, 10),
                    row.source,
                    row.origin,
                    row.amountNet,
                ]);
        },
    };
}
