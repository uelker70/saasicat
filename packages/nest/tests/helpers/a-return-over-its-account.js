// The tenant of `subscription-return.js` charged by the journal that writes
// charges in production (`SubscriberChargeService`), ended at once by the
// operator, and back through the platform's own return service: what its
// return is told and what its first invoice asks, over one account.

import { sumToCents } from '@saasicat/core';

import { initialPeriodWindow } from '../../dist/billing/index.js';
import {
    aJournal,
    cancelledOwing,
    ChargesWrittenAtTheirRun,
    discountLine,
    invoiceAt,
    line,
} from './charge-journal.js';
import { partiesNamed } from './contract-parties.js';
import {
    ADMIN,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    V2,
    aTenantThatEnded,
} from './subscription-return.js';
import { endedAt } from './tenant-deletion.js';

/** 1 October 2026, midnight in Berlin: the period the tenant was charged for begins. */
export const OCT_1 = new Date('2026-09-30T22:00:00.000Z');
/** 1 November 2026, midnight in Berlin, after the clocks went back on 25 October. */
export const NOV_1 = new Date('2026-10-31T23:00:00.000Z');
export const HOUR = 3_600_000;

export const STANDARD_YEARLY = { ...STANDARD_MONTHLY, billingCycle: 'YEARLY' };

/** STANDARD at V2 for 49 a month: what the tenant paid until it ended. */
export const STANDARD_AT_49 = () => line('plan', 'STANDARD', 49, { sourceVersionId: V2.id });

/** A code that took 9.80 off each of twelve months. */
export const WELCOME = () =>
    discountLine(9.8, {
        promoCode: {
            code: 'WELCOME20',
            durationType: 'MONTHS',
            durationValue: 12,
            resolvedAmountNet: 9.8,
        },
    });

/**
 * The tenant in `period` on `row`, under a contract of `lines` with the add-on
 * booked where `addOn` says so, charged for the period by the real journal
 * unless `charged` is false. `reductions` are the features withdrawn before and
 * what the subscription was told of them, as its contracts and its account read
 * them. The return service is wired to that journal, and
 * `services` are what else `aTenantThatEnded` takes.
 */
export async function aChargedTenant({
    cycle = 'MONTHLY',
    period = { start: OCT_1, end: NOV_1 },
    row = {},
    lines = [STANDARD_AT_49()],
    addOn = false,
    charged = true,
    reductions = { withdrawals: [], told: [] },
    ...services
} = {}) {
    // What the subscription was told, and the feature withdrawals on record.
    const told = [...reductions.told];
    const withdrawals = [...reductions.withdrawals];
    const tenant = await aTenantThatEnded({
        ...services,
        withdrawals,
        told,
        ended: false,
        row: {
            billingCycle: cycle,
            currentPeriodStart: period.start,
            currentPeriodEnd: period.end,
            canceledAt: null,
            canceledEffectiveAt: null,
            ...row,
        },
    });
    const ledger = aJournal();
    const journal = new ChargesWrittenAtTheirRun(
        ledger,
        tenant.contracts,
        { findByTenantId: async () => ({ id: 'subscriber-t1' }) },
        tenant.subscription,
        tenant.bookings,
        null,
        { listForSubscription: async () => [...told].reverse() },
        { list: async () => withdrawals },
        null,
        tenant.reductions,
    );
    for (const asked of [
        'recordDueCharges',
        'recordChargesBefore',
        'recordChargesBeforeOn',
        'recordWaitedOn',
        'holdAccountOf',
        'recordDueChargesOn',
        'chargesOfOpening',
        'chargedPeriodAt',
        'accountBeforeAPeriodOpenedAt',
    ]) {
        tenant.charges[asked] = (...given) => journal[asked](...given);
    }
    const rhythm = cycle === 'YEARLY' ? 'yearly' : 'monthly';
    const booking = addOn
        ? await tenant.bookings.add({
              subscriptionId: SUBSCRIPTION,
              bundleVersionId: 'bv-archive-1',
              startedAt: period.start,
              billingCycle: cycle,
              currentPeriodStart: period.start,
              currentPeriodEnd: period.end,
          })
        : null;
    const old = await tenant.contracts.create({
        tenantId: TENANT,
        status: 'active',
        effectiveFrom: new Date('2025-10-01T08:00:00.000Z'),
        effectiveUntil: null,
        agreedAt: new Date('2025-10-01T08:00:00.000Z'),
        priceSnapshot: {
            currency: 'EUR',
            billingCycle: rhythm,
            subtotalNet: 49,
            discountNet: 0,
            totalNet: 49,
            vatRate: 19,
            totalGross: 58.31,
        },
        entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: [] },
        lineItems: [
            ...lines,
            ...(addOn
                ? [
                      line('bundle', 'ARCHIVE', 10, {
                          sourceVersionId: 'bv-archive-1',
                          billingCycle: rhythm,
                      }),
                  ]
                : []),
        ],
        parties: partiesNamed('Fahrschule Weber'),
    });
    if (charged) await journal.recordDueCharges(TENANT, new Date(period.start.getTime() + HOUR));
    return { tenant, ledger, journal, old, booking, told, withdrawals };
}

/** Moves the subscription up to STANDARD, 49 a month, at `at`, charged for the rest of its period. */
export async function movedUpToStandard(world, at) {
    const { tenant, old, journal } = world;
    await tenant.contracts.terminate(old.id, {
        tenantId: TENANT,
        effectiveUntil: at,
        status: 'superseded',
    });
    world.old = await tenant.contracts.create({
        tenantId: TENANT,
        status: 'active',
        effectiveFrom: at,
        effectiveUntil: null,
        agreedAt: at,
        priceSnapshot: old.priceSnapshot,
        entitlementSnapshot: old.entitlementSnapshot,
        lineItems: [STANDARD_AT_49()],
        parties: partiesNamed('Fahrschule Weber'),
    });
    Object.assign(tenant.subscription.row, { plan: 'STANDARD', planVersionId: V2.id });
    await journal.recordDueCharges(TENANT, new Date(at.getTime() + HOUR));
}

/**
 * The operator ends the subscription at once at `at`, and the run records the
 * end; `old` is null where the installation keeps no contracts.
 */
export async function endedAtOnce({ tenant, old, booking }, at) {
    Object.assign(tenant.subscription.row, {
        canceledAt: at,
        canceledEffectiveAt: at,
        status: 'CANCELED',
    });
    if (booking) {
        // Dates of its own, as a store answers them: of two equal ends the
        // roll of a period tells the plan's from the booking's by which it holds.
        Object.assign(await tenant.bookings.findById(booking.id), {
            canceledAt: new Date(at),
            canceledEffectiveAt: new Date(at),
        });
    }
    if (old) {
        await tenant.contracts.terminate(old.id, {
            tenantId: TENANT,
            effectiveUntil: at,
            status: 'terminated',
        });
    }
    await endedAt(tenant.run, TENANT, {
        subscriptionId: SUBSCRIPTION,
        endsAt: at,
        deletesOn: '2026-12-31',
    });
}

/**
 * The tenant cancelled at `declared` for `ends`, and that day has come, with no
 * renewal job since the period of its row ended.
 */
export async function leftWhileTheJobStoodStill(world, { declared, ends }) {
    await endedAtOnce(world, ends);
    const isAtOnce = declared.getTime() === ends.getTime();
    Object.assign(world.tenant.subscription.row, {
        canceledAt: declared,
        ...(!isAtOnce && { status: 'ACTIVE' }),
    });
}

/**
 * The contract that ended in `world` replaced from `from` on by one contract
 * per list of `added` lines, each a copy of it with those, and in force on no
 * day: the last ended as it began, with its subscription, and those before it
 * were replaced.
 */
export async function replacedByNoneInForce({ tenant: { contracts }, old }, from, added) {
    contracts.byId.set(old.id, { ...old, effectiveUntil: from, status: 'superseded' });
    for (const [index, lines] of added.entries()) {
        const { id } = await contracts.create({
            ...old,
            parties: partiesNamed('Fahrschule Weber'),
            effectiveFrom: from,
            lineItems: [...old.lineItems, ...lines],
        });
        await contracts.terminate(id, {
            tenantId: TENANT,
            effectiveUntil: from,
            status: index === added.length - 1 ? 'terminated' : 'superseded',
        });
    }
}

/**
 * The withdrawal `id` of REPORTS from 1 September, announced on 20 August, and
 * what the subscription was told of it: `net` a period off its plan in `cycle`,
 * or `lines` where a case names its own. Other dates are the case's.
 */
export function withdrawal(
    id,
    cycle,
    net,
    { subscriptionId = SUBSCRIPTION, featureKey = 'REPORTS', lines, ...dates } = {},
) {
    const plan = {
        line: 'plan',
        key: 'STANDARD',
        label: 'Standard',
        subscriptionBundleId: null,
        billingCycle: cycle,
        reductionNet: net,
    };
    return {
        withdrawn: {
            id,
            featureKey,
            announcedAt: new Date('2026-08-20T08:00:00.000Z'),
            effectiveFrom: new Date('2026-09-01T00:00:00.000Z'),
            liftedFrom: null,
            liftedAt: null,
            ...dates,
        },
        notice: {
            kind: 'feature-withdrawn',
            subject: id,
            subscriptionId,
            delivery: null,
            content: { withdrawalId: id, featureLabel: 'Reports', lines: lines ?? [plan] },
        },
    };
}

/** The withdrawal `fw-1` of `featureKey` from `from`, recorded and told to the tenant. */
export function withdrawnAndTold({ withdrawals, told }, from, featureKey = 'EXPORT') {
    withdrawals.push({ id: 'fw-1', featureKey, effectiveFrom: from, liftedFrom: null });
    told.push({
        kind: 'feature-withdrawn',
        subject: 'fw-1',
        subscriptionId: SUBSCRIPTION,
        delivery: null,
        content: { withdrawalId: 'fw-1', lines: [] },
    });
}

/**
 * The tenant ends at once at `at` while a feature is withdrawn, as its page
 * lets it (`SC-CANC-024`), and the end brings the account up to date at its
 * moment: the unused rest of what was charged is credited (`SC-PRIC-075`).
 * Answers the plan's credits, as amounts.
 */
export async function endedAtOnceUnderAWithdrawal(world, at) {
    withdrawnAndTold(world, new Date(at.getTime() - HOUR), 'REPORTS');
    world.told.push({
        kind: 'ended-at-once',
        subject: SUBSCRIPTION,
        subscriptionId: SUBSCRIPTION,
        delivery: null,
        content: {
            withdrawalId: 'fw-1',
            subscriptionBundleId: null,
            endedAt: at.toISOString(),
        },
    });
    await endedAtOnce(world, at);
    await world.journal.recordDueCharges(TENANT, at);
    return world.ledger.rows
        .filter((row) => row.source === 'plan' && row.origin === 'credit')
        .map((row) => row.amountNet);
}

/**
 * Takes the return out at `at`, and answers the first invoice of it — the
 * charges the return booked under its contract, or null where they make
 * none — with the contract and every entry of the account.
 */
export async function comesBack(t, world, at, choice = STANDARD_MONTHLY) {
    t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
    await world.tenant.service.takeOut(TENANT, choice, ADMIN, at);
    const contracts = await world.tenant.contracts.list({ tenantId: TENANT });
    const returned = contracts.find((one) => one.effectiveFrom.getTime() === at.getTime());
    return { invoice: invoiceAt(world, returned, at), returned };
}

/** The net of every invoice of what the account booked at `at`, under whichever contract. */
export const bookedInAllAt = ({ ledger }, at) =>
    sumToCents(
        ...ledger.rows
            .filter((row) => row.bookedAt.getTime() === at.getTime())
            .map((row) => row.amountNet),
    );

/** The net of the first invoice of a return at `at` after an end at once at `endedAt`. */
export async function firstInvoiceOf(t, world, { endedAt: end, back, choice }) {
    await endedAtOnce(world, end);
    const { invoice } = await comesBack(t, world, back, choice);
    return invoice?.totalNet ?? null;
}

/**
 * Rolls the subscription's window on by a year from `start`, as the renewal
 * job does, and brings the account up to date a minute in; answers what was
 * written, as `[origin, amount]`.
 */
export async function renewedForAYear({ tenant, journal }, start) {
    const end = new Date(start);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    Object.assign(tenant.subscription.row, { currentPeriodStart: start, currentPeriodEnd: end });
    const written = await journal.recordDueCharges(TENANT, new Date(start.getTime() + 60_000));
    return written.map((charge) => [charge.origin, charge.amountNet]);
}

/**
 * Rolls the monthly subscription on by `months` in Berlin's calendar, as the
 * renewal job does, each time bringing the account up to date a minute in;
 * answers what each renewal wrote, as `[source, amount]`.
 */
export async function renewedByTheMonth({ tenant, journal }, months) {
    const { row } = tenant.subscription;
    const renewals = [];
    for (let month = 0; month < months; month++) {
        const start = row.currentPeriodEnd;
        const end = initialPeriodWindow(start, 'MONTHLY', 'Europe/Berlin').end;
        Object.assign(row, { currentPeriodStart: start, currentPeriodEnd: end });
        const written = await journal.recordDueCharges(TENANT, new Date(start.getTime() + 60_000));
        renewals.push(written.map((charge) => [charge.source, charge.amountNet]));
    }
    return renewals;
}

/** Cancels `by` of the charge for October, as the cancellation of its invoice writes it. */
export const cancelledInPart = ({ ledger }, by) => cancelledOwing(ledger, OCT_1, 49 - by);

/**
 * What a return with `choice` at `back` is shown, and the net of its first
 * invoice once it is taken out, after an end at once at `endedAt` — or, where
 * that is left out, of a tenant that ended already; with the contract it
 * concluded, and in `written` the net of everything the return wrote to the
 * account.
 */
export async function shownAndInvoiced(
    t,
    world,
    { endedAt: end, back, choice = STANDARD_MONTHLY },
) {
    if (end) await endedAtOnce(world, end);
    t.mock.timers.enable({ apis: ['Date'], now: back.getTime() });
    const shown = await world.tenant.service.preview(TENANT, choice, back);
    t.mock.timers.reset();
    const before = new Set(world.ledger.rows);
    const { invoice, returned } = await comesBack(t, world, back, choice);
    const written = sumToCents(
        ...world.ledger.rows.filter((row) => !before.has(row)).map((row) => row.amountNet),
    );
    return { shown, invoiced: invoice?.totalNet ?? null, returned, written };
}
