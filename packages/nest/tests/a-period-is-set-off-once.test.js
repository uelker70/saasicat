// A plan period of its own that opens inside one already charged — a return
// while the period the tenant paid for still runs, an upgrade into a longer
// rhythm — sets off the unused rest of that period, once, at what the period
// still costs (`SC-PRIC-116`).
//
// The return is taken out through the platform's own return service, and the
// charges are written by the journal that writes them in production
// (`SubscriberChargeService`); what an invoice says is what `invoiceGroupsOf`
// makes of them. The tenant of `helpers/subscription-return.js` is on
// STANDARD at V2, 49 a month (490 a year), charged for October; the operator
// ends it at once, and it comes back on STANDARD at V3, 59 a month, 590 a year.
//
// A return goes only where it costs at least as much. What the derivation
// makes of a cheaper month, or of a month after a year, is shown on a journal
// the application feeds itself, as one that concludes an offer and opens its
// window may: the derivation answers for every journal, not only for the
// paths the platform opens.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoiceGroupsOf } from '@saasicat/core';
import { SubscriberChargeService } from '../dist/billing/index.js';
import { aTenant, CHANGE, NOVEMBER } from './helpers/a-tenant-changing-its-plan.js';
import {
    aJournal,
    anAccount,
    cancelledOwing,
    discountLine,
    invoiceAt,
    line,
    planReductionLine,
    utc,
} from './helpers/charge-journal.js';
import { partiesNamed } from './helpers/contract-parties.js';
import {
    ADMIN,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    V2,
    aTenantThatEnded,
} from './helpers/subscription-return.js';
import { endedAt } from './helpers/tenant-deletion.js';

/** 1 October 2026, midnight in Berlin: the period the tenant was charged for begins. */
const OCT_1 = new Date('2026-09-30T22:00:00.000Z');
/** 1 November 2026, midnight in Berlin, after the clocks went back on 25 October. */
const NOV_1 = new Date('2026-10-31T23:00:00.000Z');
const HOUR = 3_600_000;

const STANDARD_YEARLY = { ...STANDARD_MONTHLY, billingCycle: 'YEARLY' };

/** STANDARD at V2 for 49 a month: what the tenant paid until it ended. */
const STANDARD_AT_49 = () => line('plan', 'STANDARD', 49, { sourceVersionId: V2.id });

/** A code that took 9.80 off each of twelve months. */
const WELCOME = () =>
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
 * unless `charged` is false. The return service is wired to that journal.
 */
async function aChargedTenant({
    cycle = 'MONTHLY',
    period = { start: OCT_1, end: NOV_1 },
    row = {},
    lines = [STANDARD_AT_49()],
    addOn = false,
    charged = true,
} = {}) {
    const tenant = await aTenantThatEnded({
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
    // What the subscription was told, and the feature withdrawals on record.
    const told = [];
    const withdrawals = [];
    const journal = new SubscriberChargeService(
        ledger,
        tenant.contracts,
        { findByTenantId: async () => ({ id: 'subscriber-t1' }) },
        tenant.subscription,
        tenant.bookings,
        null,
        { listForSubscription: async () => told },
        { list: async () => withdrawals },
    );
    tenant.charges.recordDueCharges = (tenantId, now) => journal.recordDueCharges(tenantId, now);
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

/** The operator ends the subscription at once at `at`, and the run records the end. */
async function endedAtOnce({ tenant, old, booking }, at) {
    Object.assign(tenant.subscription.row, {
        canceledAt: at,
        canceledEffectiveAt: at,
        status: 'CANCELED',
    });
    if (booking) {
        Object.assign(await tenant.bookings.findById(booking.id), {
            canceledAt: at,
            canceledEffectiveAt: at,
        });
    }
    await tenant.contracts.terminate(old.id, {
        tenantId: TENANT,
        effectiveUntil: at,
        status: 'terminated',
    });
    await endedAt(tenant.run, TENANT, {
        subscriptionId: SUBSCRIPTION,
        endsAt: at,
        deletesOn: '2026-12-31',
    });
}

/**
 * The tenant ends at once at `at` while a feature is withdrawn, as its page
 * lets it (`SC-CANC-024`), and the end brings the account up to date at its
 * moment: the unused rest of what was charged is credited (`SC-PRIC-075`).
 * Answers the plan's credits, as amounts.
 */
async function endedAtOnceUnderAWithdrawal(world, at) {
    world.withdrawals.push({
        id: 'fw-1',
        featureKey: 'REPORTS',
        effectiveFrom: new Date(at.getTime() - HOUR),
        liftedFrom: null,
    });
    world.told.push(
        {
            kind: 'feature-withdrawn',
            subject: 'fw-1',
            subscriptionId: SUBSCRIPTION,
            delivery: null,
            content: { withdrawalId: 'fw-1' },
        },
        {
            kind: 'ended-at-once',
            subject: SUBSCRIPTION,
            subscriptionId: SUBSCRIPTION,
            delivery: null,
            content: {
                withdrawalId: 'fw-1',
                subscriptionBundleId: null,
                endedAt: at.toISOString(),
            },
        },
    );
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
async function comesBack(t, world, at, choice = STANDARD_MONTHLY) {
    t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
    await world.tenant.service.takeOut(TENANT, choice, ADMIN, at);
    const contracts = await world.tenant.contracts.list({ tenantId: TENANT });
    const returned = contracts.find((one) => one.effectiveFrom.getTime() === at.getTime());
    return { invoice: invoiceAt(world, returned, at), returned };
}

/** The net of the first invoice of a return at `at` after an end at once at `endedAt`. */
async function firstInvoiceOf(t, world, { endedAt: end, back, choice }) {
    await endedAtOnce(world, end);
    const { invoice } = await comesBack(t, world, back, choice);
    return invoice?.totalNet ?? null;
}

/**
 * Rolls the subscription's window on by a year from `start`, as the renewal
 * job does, and brings the account up to date a minute in; answers what was
 * written, as `[origin, amount]`.
 */
async function renewedForAYear({ tenant, journal }, start) {
    const end = new Date(start);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    Object.assign(tenant.subscription.row, { currentPeriodStart: start, currentPeriodEnd: end });
    const written = await journal.recordDueCharges(TENANT, new Date(start.getTime() + 60_000));
    return written.map((charge) => [charge.origin, charge.amountNet]);
}

/** Cancels `by` of the charge for October, as the cancellation of its invoice writes it. */
const cancelledInPart = ({ ledger }, by) => cancelledOwing(ledger, OCT_1, 49 - by);

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a return while the period it paid for still runs sets off its rest', () => {
    test('back the same day on a dearer plan: the month less the whole of the one paid, as AHP met it', async (t) => {
        const world = await aChargedTenant({
            row: { plan: 'FLEX', planVersionId: 'pv-flex-1' },
            lines: [line('plan', 'FLEX', 29, { sourceVersionId: 'pv-flex-1' })],
        });

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        // 59 − 29 × 31/31.
        assert.equal(invoice, 30);
    });

    test('back the same day on a newer version of the same plan: 59 − 49', async (t) => {
        const world = await aChargedTenant();

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 10);
    });

    test('ended on 5 October and back on 15 October: the rest counts from the return', async (t) => {
        const world = await aChargedTenant();

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-05T08:00:00.000Z'),
            back: new Date('2026-10-15T08:00:00.000Z'),
        });

        // 59 − 49 × 17/31: the ten days between the end and the return are not set off.
        assert.equal(invoice, 32.13);
    });

    test('back on a year after a month: the year less the month’s rest, and the next year in full', async (t) => {
        const world = await aChargedTenant();
        const back = new Date('2026-10-01T08:00:00.000Z');

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back,
            choice: STANDARD_YEARLY,
        });

        assert.equal(invoice, 541, '590 − 49 × 31/31');
        assert.deepEqual(
            await renewedForAYear(world, world.tenant.subscription.row.currentPeriodEnd),
            [['renewal', 590]],
        );
    });

    test('an add-on that ended with the plan is not set off: only the plan’s rest is', async (t) => {
        const world = await aChargedTenant({ addOn: true });
        await endedAtOnce(world, new Date('2026-10-01T07:00:00.000Z'));

        const { invoice } = await comesBack(t, world, new Date('2026-10-01T08:00:00.000Z'));

        assert.deepEqual(invoice, { charges: [['planChange', 'plan', 10]], totalNet: 10 });
        assert.equal(
            world.ledger.rows.filter((row) => row.source === 'bundle' && row.origin === 'credit')
                .length,
            0,
        );
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('the rest set off is what the period still costs', () => {
    test('a code that took 9.80 off the month: 39.20 of it is set off, not 49', async (t) => {
        const world = await aChargedTenant({ lines: [STANDARD_AT_49(), WELCOME()] });

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 19.8, '59 − (49 − 9.80)');
    });

    test('a month whose invoice was cancelled in full sets nothing off', async (t) => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 49);

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 59);
    });

    test('a month whose invoice was cancelled in part sets off what is left of it', async (t) => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 20);

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 30, '59 − (49 − 20)');
    });

    test('a rest the end at once already credited is not set off a second time', async (t) => {
        const world = await aChargedTenant();
        await endedAtOnceUnderAWithdrawal(world, new Date('2026-10-01T07:00:00.000Z'));

        const { invoice } = await comesBack(t, world, new Date('2026-10-01T08:00:00.000Z'));

        assert.deepEqual(
            world.ledger.rows
                .filter((row) => row.origin === 'credit')
                .map((row) => [row.source, row.amountNet]),
            [['plan', -49]],
        );
        assert.equal(invoice.totalNet, 59);
    });

    test('an end at once credits the rest the same way: nothing of a month whose invoice was cancelled', async () => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 49);

        const credits = await endedAtOnceUnderAWithdrawal(
            world,
            new Date('2026-10-01T07:00:00.000Z'),
        );

        assert.deepEqual(credits, []);
    });

    test('an end at once credits what is left of a month whose invoice was cancelled in part', async () => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 20);

        const credits = await endedAtOnceUnderAWithdrawal(
            world,
            new Date('2026-10-01T07:00:00.000Z'),
        );

        assert.deepEqual(credits, [-29]);
    });

    test('a month still unpaid stays its own invoice: the return’s holds none of it', async (t) => {
        const world = await aChargedTenant();
        await endedAtOnce(world, new Date('2026-10-01T07:00:00.000Z'));

        const { invoice, returned } = await comesBack(
            t,
            world,
            new Date('2026-10-01T08:00:00.000Z'),
        );

        assert.equal(invoice.totalNet, 10);
        assert.deepEqual(
            invoiceGroupsOf(world.ledger.rows).map((group) => [
                group.contractId === returned.id ? 'return' : 'October',
                group.bookedAt.toISOString(),
            ]),
            [
                ['October', OCT_1.toISOString()],
                ['return', '2026-10-01T08:00:00.000Z'],
            ],
        );
    });

    test('a month nobody charged before the end is charged first, on its own invoice, and its rest set off', async (t) => {
        const world = await aChargedTenant({ charged: false });

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 10);
        const [october] = world.ledger.rows;
        assert.deepEqual(
            [october.origin, october.periodStart, october.amountNet],
            ['renewal', OCT_1, 49],
        );
    });

    test('a month ended in its first moment, before anything charged it, sets nothing off', async (t) => {
        const world = await aChargedTenant({ charged: false });

        const invoice = await firstInvoiceOf(t, world, {
            endedAt: OCT_1,
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

        assert.equal(invoice, 59);
        assert.equal(world.ledger.rows.length, 1);
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a month cancelled with the code on its invoice: the code shrinks with it, and counts once', () => {
    /** Midnight into 17 October in Berlin: 15 of October's 31 days are left. */
    const HALFWAY = new Date('2026-10-16T22:00:00.000Z');

    /** The month at 49 with the code, its invoice cancelled to `owed`. */
    async function cancelledTo(owed) {
        const world = await aChargedTenant({ lines: [STANDARD_AT_49(), WELCOME()] });
        await cancelledOwing(world.ledger, OCT_1, owed);
        return world;
    }

    const backTheSameDay = (t, world) =>
        firstInvoiceOf(t, world, {
            endedAt: new Date('2026-10-01T07:00:00.000Z'),
            back: new Date('2026-10-01T08:00:00.000Z'),
        });

    test('cancelled in full: a return sets nothing off', async (t) => {
        assert.equal(await backTheSameDay(t, await cancelledTo(0)), 59);
    });

    test('cancelled to 29: a return sets off the 23.20 the month still costs', async (t) => {
        // The code shrinks with the month: 9.80 × 29/49 = 5.80.
        assert.equal(await backTheSameDay(t, await cancelledTo(29)), 35.8, '59 − (29 − 5.80)');
    });

    test('cancelled in full: an end at once halfway through credits nothing', async () => {
        assert.deepEqual(await endedAtOnceUnderAWithdrawal(await cancelledTo(0), HALFWAY), []);
    });

    test('cancelled to 29: an end at once halfway through credits 15 of 31 days of the 23.20', async () => {
        // 49, −9.80 and the corrections −20 and +4.00, each × 15/31.
        assert.deepEqual(
            await endedAtOnceUnderAWithdrawal(await cancelledTo(29), HALFWAY),
            [-11.23],
        );
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('the rest at its edges', () => {
    const backAt = async (t, back, { endedAt: end = new Date(back.getTime() - HOUR) } = {}) =>
        firstInvoiceOf(t, await aChargedTenant(), { endedAt: end, back });

    test('back in the last moment of the paid month: no whole day is left, and nothing is set off', async (t) => {
        assert.equal(await backAt(t, new Date(NOV_1.getTime() - 1)), 59);
    });

    test('back twelve hours before its end: half a day counts as one, 49 × 1/31', async (t) => {
        assert.equal(await backAt(t, new Date(NOV_1.getTime() - 12 * HOUR)), 57.42);
    });

    test('back a moment later: less than half a day counts as none', async (t) => {
        assert.equal(await backAt(t, new Date(NOV_1.getTime() - 12 * HOUR + 1)), 59);
    });

    test('back in the first moment after the period: it follows on, and nothing is set off', async (t) => {
        assert.equal(await backAt(t, NOV_1, { endedAt: NOV_1 }), 59);
    });

    test('the month the clocks go back in still counts the days of the calendar', async (t) => {
        // Midnight into 20 October is summer time, into 26 October winter time.
        assert.equal(
            await backAt(t, new Date('2026-10-19T22:00:00.000Z')),
            40.03,
            '59 − 49 × 12/31',
        );
        t.mock.timers.reset();
        assert.equal(
            await backAt(t, new Date('2026-10-25T23:00:00.000Z')),
            49.52,
            '59 − 49 × 6/31',
        );
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a journal the application feeds itself is derived by the same rule', () => {
    /**
     * A year on STANDARD at 490 from 1 October, charged; on 15 November the
     * application concludes a month at 59 and opens its window there itself,
     * as an application that concludes an offer may.
     */
    async function aYearTheApplicationMovesToAMonth() {
        const account = anAccount({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: utc('2026-10-01'),
                currentPeriodStart: utc('2026-10-01'),
                currentPeriodEnd: utc('2027-10-01'),
            },
        });
        await account.contract({
            effectiveFrom: utc('2026-10-01'),
            lineItems: [
                line('plan', 'STANDARD', 490, {
                    sourceVersionId: 'pv-standard',
                    billingCycle: 'yearly',
                }),
            ],
        });
        await account.charge(utc('2026-10-01'));
        await concludedAMonth(account, utc('2026-11-15'), 59);
        return account;
    }

    /** The application concludes a month at `price` at `at`, and opens its window there. */
    async function concludedAMonth(account, at, price) {
        await account.supersede(at);
        await account.contract({
            effectiveFrom: at,
            lineItems: [line('plan', 'STANDARD', price, { sourceVersionId: 'pv-standard-3' })],
        });
        Object.assign(account.subscription, {
            billingCycle: 'MONTHLY',
            billingAnchorDay: at.getUTCDate(),
        });
        account.roll(at, monthAfter(at));
        return account.charge(at);
    }

    /** Rolls the window on by `months` months, charging each, as `[origin, amount]`. */
    async function monthsAfter(account, months) {
        const written = [];
        for (let month = 0; month < months; month += 1) {
            const start = account.subscription.currentPeriodEnd;
            account.roll(start, monthAfter(start));
            const charged = await account.charge(start);
            written.push(charged.map((charge) => [charge.origin, charge.amountNet]));
        }
        return written;
    }

    const monthAfter = (start) =>
        new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));

    test('a month after a year: the year’s rest once, and every month after it in full', async () => {
        const account = await aYearTheApplicationMovesToAMonth();

        // 59 less 490 × 320/365 = 429.59 is less than nothing.
        assert.deepEqual(account.entries().slice(-1), [['2026-11-15', 'plan', 'planChange', 0]]);
        // From 15 December 2026 to 15 December 2027, past the day the year
        // would have ended: thirteen months, each charged its price.
        assert.deepEqual(await monthsAfter(account, 13), Array(13).fill([['renewal', 59]]));
    });

    test('a rest worth more than the new month makes it cost nothing, and the excess is not carried', async () => {
        const account = anAccount({
            subscription: {
                startedAt: utc('2026-10-01'),
                currentPeriodStart: utc('2026-10-01'),
                currentPeriodEnd: utc('2026-11-01'),
            },
        });
        await account.contract({
            effectiveFrom: utc('2026-10-01'),
            lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
        });
        await account.charge(utc('2026-10-01'));

        const written = await concludedAMonth(account, utc('2026-10-16'), 19);

        // 19 less 49 × 16/31 = 25.29 is 0; the 6.29 beyond it is credited nowhere.
        assert.deepEqual(
            written.map((charge) => [charge.origin, charge.amountNet]),
            [['planChange', 0]],
        );
        assert.deepEqual(await monthsAfter(account, 1), [[['renewal', 19]]]);
        assert.equal(account.ledger.rows.filter((row) => row.origin === 'credit').length, 0);
    });

    test('a rest worth exactly the new month makes it cost nothing', async () => {
        const account = anAccount({
            subscription: {
                startedAt: utc('2026-10-01'),
                currentPeriodStart: utc('2026-10-01'),
                currentPeriodEnd: utc('2026-11-01'),
            },
        });
        await account.contract({
            effectiveFrom: utc('2026-10-01'),
            lineItems: [line('plan', 'STANDARD', 19, { sourceVersionId: 'pv-standard' })],
        });
        await account.charge(utc('2026-10-01'));

        // Eight hours into the month: 30 days and 16 hours left count as 31.
        const written = await concludedAMonth(account, new Date('2026-10-01T08:00:00.000Z'), 19);

        assert.deepEqual(
            written.map((charge) => [charge.origin, charge.amountNet]),
            [['planChange', 0]],
        );
    });

    test('a month an earlier derivation set the year off against a second time stays, and the months after it are charged in full', async () => {
        const earlier = await aYearTheApplicationMovesToAMonth();
        const now = await aYearTheApplicationMovesToAMonth();
        // What the derivation before this one wrote for December: the year's
        // rest set off a second time, against a month it did not replace.
        const december = utc('2026-12-15');
        const [moved] = earlier.ledger.rows.slice(-1);
        await earlier.ledger.recordCharges([
            {
                ...moved,
                id: undefined,
                createdAt: undefined,
                periodStart: december,
                periodEnd: utc('2027-01-15'),
                bookedAt: december,
            },
        ]);
        await monthsAfter(now, 1);
        earlier.roll(december, utc('2027-01-15'));

        const after = await monthsAfter(earlier, 12);

        assert.deepEqual(after, Array(12).fill([['renewal', 59]]));
        assert.deepEqual(after, await monthsAfter(now, 12));
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
describe('an upgrade into a year sets off the rest of the month at what it cost, as its preview said', () => {
    /** November on STANDARD at 49 with the code, charged on the 1st. */
    async function aNovemberWithTheCode(t) {
        const tenant = await aTenant(t, { addOns: [], charged: false });
        await tenant.account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                WELCOME(),
            ],
        });
        await tenant.account.charge(NOVEMBER);
        return tenant;
    }

    /** The year the upgrade charged: the plan's last change written. */
    const yearCharged = (tenant) =>
        tenant.account.ledger.rows
            .filter((row) => row.source === 'plan' && row.origin === 'planChange')
            .at(-1);

    test('a month a code took 9.80 off: the preview and the account both set off 19.60, not 24.50', async (t) => {
        const tenant = await aNovemberWithTheCode(t);
        t.mock.timers.setTime(CHANGE.getTime());

        const shown = await tenant.preview('BUSINESS', 'YEARLY');
        await tenant.change('BUSINESS', 'YEARLY');

        // Fifteen of thirty days of the 39.20 November cost.
        assert.equal(shown.proration.remainderNet, 19.6);
        assert.equal(shown.proration.prorataDeltaNet, 970.4, '990 − 19.60');
        assert.equal(yearCharged(tenant).amountNet, shown.proration.prorataDeltaNet);
    });

    test('the month’s invoice cancelled to 29, the code with it: half of the 23.20 is set off, in the preview and the account', async (t) => {
        const tenant = await aNovemberWithTheCode(t);
        await cancelledOwing(tenant.account.ledger, NOVEMBER, 29);
        t.mock.timers.setTime(CHANGE.getTime());

        const shown = await tenant.preview('BUSINESS', 'YEARLY');
        await tenant.change('BUSINESS', 'YEARLY');

        // 29 less the code shrunk with it, 9.80 × 29/49 = 5.80; fifteen of thirty days.
        assert.equal(shown.proration.remainderNet, 11.6);
        assert.equal(shown.proration.prorataDeltaNet, 978.4, '990 − 11.60');
        assert.equal(yearCharged(tenant).amountNet, 978.4);
    });

    test('a change inside the month whose invoice was cancelled: its rest is set off less its correction, once', async (t) => {
        const tenant = await aTenant(t, { addOns: [] });
        // On the 16th, to STANDARD PLUS in the same rhythm: 1 × 15/30.
        await tenant.change('STANDARD_PLUS');
        await cancelledOwing(tenant.account.ledger, CHANGE, 0);
        t.mock.timers.setTime(utc('2026-11-21').getTime());

        const shown = await tenant.preview('BUSINESS', 'YEARLY');
        await tenant.change('BUSINESS', 'YEARLY');

        // Ten of thirty days of the 49 (16.33); the 0.50 the change added
        // (0.33 of it left) is taken back whole by the cancellation (−0.33).
        assert.equal(shown.proration.remainderNet, 16.33);
        assert.equal(yearCharged(tenant).amountNet, 973.67, '990 − 16.33');
    });

    test('a month at its full price: 24.50 of it, in the preview and the account alike', async (t) => {
        const tenant = await aTenant(t, { addOns: [] });
        t.mock.timers.setTime(utc('2026-11-16').getTime());

        const shown = await tenant.preview('BUSINESS', 'YEARLY');
        await tenant.change('BUSINESS', 'YEARLY');

        assert.equal(shown.proration.remainderNet, 24.5);
        const charged = tenant.account.ledger.rows.find(
            (row) => row.source === 'plan' && row.origin === 'planChange',
        );
        assert.equal(charged.amountNet, 965.5);
        assert.equal(shown.proration.prorataDeltaNet, 965.5);
    });
});

/** STANDARD at 49 granting EXPORT, which the withdrawal `fw-1` takes away. */
const STANDARD_WITH_EXPORT = (overrides = {}) =>
    line('plan', 'STANDARD', 49, {
        sourceVersionId: 'pv-standard',
        featuresSnapshot: ['EXPORT'],
        ...overrides,
    });

/** The withdrawal `fw-1` of EXPORT from `effectiveFrom`, never lifted. */
const exportWithdrawnFrom = (effectiveFrom) => ({
    id: 'fw-1',
    featureKey: 'EXPORT',
    effectiveFrom,
    liftedFrom: null,
});

const totalOf = (rows) => rows.reduce((sum, row) => sum + Math.round(row.amountNet * 100), 0) / 100;

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a month a withdrawal reduced sets off its rest as the change leaves it', () => {
    test('April reduced in full, a year at 490 from 16 April: 465.50 and the 24.50 of the reduction the change gives back, 490 in all', async () => {
        const account = anAccount({
            subscription: {
                startedAt: utc('2026-04-01'),
                currentPeriodStart: utc('2026-04-01'),
                currentPeriodEnd: utc('2026-05-01'),
            },
        });
        account.toldOfWithdrawal(exportWithdrawnFrom(utc('2026-04-01')));
        await account.contract({
            effectiveFrom: utc('2026-04-01'),
            lineItems: [STANDARD_WITH_EXPORT(), planReductionLine(49)],
        });
        await account.charge(utc('2026-04-01'));

        await account.supersede(utc('2026-04-16'));
        await account.contract({
            effectiveFrom: utc('2026-04-16'),
            lineItems: [STANDARD_WITH_EXPORT({ priceNet: 490, billingCycle: 'yearly' })],
        });
        account.subscription.billingCycle = 'YEARLY';
        account.roll(utc('2026-04-16'), utc('2027-04-16'));
        await account.charge(utc('2026-04-16'));

        // The reduction ends where the year opens and gives back its fifteen
        // days; the rest of April is set off at the 49 those days cost again.
        assert.deepEqual(account.entries().slice(-2), [
            ['2026-04-16', 'discount', 'reductionTakenBack', 24.5],
            ['2026-04-16', 'plan', 'planChange', 465.5],
        ]);
        assert.equal(totalOf(account.ledger.rows), 490, 'April without the feature costs nothing');
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
describe('an upgrade into a year sets off a month a withdrawal reduced as it quotes it', () => {
    /**
     * November on STANDARD at 49 granting EXPORT, with the reduction of `by` a
     * month the withdrawal from `from` wrote, charged on the 1st. With
     * `toldLater` the withdrawal is announced after November was charged, and
     * the account is brought up to date on `runAt`, where given. With `owed`
     * November's invoice is cancelled, its 49 owed at that: after all of it,
     * or with `cancelledFirst` before the withdrawal is announced.
     */
    async function aNovemberReduced(
        t,
        {
            from,
            by = 49,
            toldLater = false,
            runAt = null,
            code = false,
            owed = null,
            cancelledFirst = false,
        },
    ) {
        const tenant = await aTenant(t, { addOns: [], charged: false });
        const told = () => tenant.account.toldOfWithdrawal(exportWithdrawnFrom(from));
        const cancelled = async () => {
            if (owed === null) return;
            await cancelledOwing(tenant.account.ledger, NOVEMBER, owed, {
                contracts: tenant.account.contracts,
            });
        };
        if (!toldLater) told();
        await tenant.account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                STANDARD_WITH_EXPORT(),
                ...(code ? [WELCOME()] : []),
                planReductionLine(by),
            ],
        });
        await tenant.account.charge(NOVEMBER);
        if (cancelledFirst) await cancelled();
        if (toldLater) told();
        if (runAt) await tenant.account.charge(runAt);
        if (!cancelledFirst) await cancelled();
        t.mock.timers.setTime(CHANGE.getTime());
        return tenant;
    }

    /** What the upgrade to BUSINESS for a year quoted, what it charged, and November and the year in all. */
    async function upgraded(tenant) {
        const shown = await tenant.preview('BUSINESS', 'YEARLY');
        await tenant.change('BUSINESS', 'YEARLY');
        const rows = tenant.account.ledger.rows;
        return {
            quoted: [shown.proration.remainderNet, shown.proration.prorataDeltaNet],
            charged: rows.find((row) => row.source === 'plan' && row.origin === 'planChange')
                .amountNet,
            takenBack: rows
                .filter((row) => row.origin === 'reductionTakenBack')
                .map((row) => row.amountNet),
            total: totalOf(rows),
        };
    }

    // Fifteen of November's thirty days are left on the 16th: 24.50 of 49.
    // Whatever the reduction took off them comes back with the change, so the
    // rest set off is the same 24.50 however much of the month it reduced.
    const cases = [
        {
            name: 'reduced in full: November costs nothing, the year 990',
            world: { from: NOVEMBER },
            total: 990,
        },
        {
            name: 'reduced from the 10th, with the charge: the six days without the feature stay reduced, 9.80',
            world: { from: utc('2026-11-10') },
            total: 1004.7,
        },
        {
            name: 'reduced from the 10th, credited by a run before the change',
            world: { from: utc('2026-11-10'), toldLater: true, runAt: utc('2026-11-12') },
            total: 1004.7,
        },
        {
            name: 'reduced from the 10th and credited by no run yet: the change credits it first',
            world: { from: utc('2026-11-10'), toldLater: true },
            total: 1004.7,
        },
    ];
    for (const { name, world, total } of cases) {
        test(`${name}: 24.50 set off, in the preview and the account`, async (t) => {
            const done = await upgraded(await aNovemberReduced(t, world));

            assert.deepEqual(done.quoted, [24.5, 965.5]);
            assert.equal(done.charged, 965.5);
            assert.deepEqual(done.takenBack, [24.5]);
            assert.equal(done.total, total);
        });
    }

    test('with the code that took 9.80 off: 19.60 set off, as without the withdrawal', async (t) => {
        const done = await upgraded(await aNovemberReduced(t, { from: NOVEMBER, code: true }));

        // The reduction took the 39.20 the code left; it gives back 19.60.
        assert.deepEqual(done.quoted, [19.6, 970.4]);
        assert.equal(done.charged, 970.4);
        assert.deepEqual(done.takenBack, [19.6]);
    });

    // @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
    describe('November’s invoice cancelled as well', () => {
        // A reduction keeps the amount named for its days, held to what
        // November costs as owed; the change gives back what it held for the
        // fifteen days left and sets off what those days cost as owed.
        const cancelledCases = [
            {
                name: 'reduced in full, owed at nothing: nothing set off, nothing given back, the year 990',
                world: { from: NOVEMBER, owed: 0 },
                quoted: [0, 990],
                takenBack: [],
                total: 990,
            },
            {
                name: 'reduced in full, owed at 29: the reduction held the 29, gives back 14.50, and 14.50 is set off',
                world: { from: NOVEMBER, owed: 29 },
                quoted: [14.5, 975.5],
                takenBack: [14.5],
                total: 990,
            },
            {
                name: 'reduced by 10, owed at 29: the 10 stays, gives back 5, and 14.50 is set off',
                world: { from: NOVEMBER, by: 10, owed: 29 },
                quoted: [14.5, 975.5],
                takenBack: [5],
                // 29 − 10 + 5 for November, and the year less 14.50.
                total: 999.5,
            },
            {
                name: 'owed at 29 first, then reduced from the 10th and credited by a run: 20.30 credited, 14.50 of it given back',
                world: {
                    from: utc('2026-11-10'),
                    toldLater: true,
                    runAt: utc('2026-11-12'),
                    owed: 29,
                    cancelledFirst: true,
                },
                quoted: [14.5, 975.5],
                takenBack: [14.5],
                // The six days without the feature stay reduced, 29 × 6/30.
                total: 998.7,
            },
            {
                name: 'reduced from the 10th on an invoice of its own, then owed at nothing: the 34.30 credited goes back whole',
                world: {
                    from: utc('2026-11-10'),
                    toldLater: true,
                    runAt: utc('2026-11-12'),
                    owed: 0,
                },
                quoted: [0, 990],
                takenBack: [34.3],
                total: 990,
            },
        ];
        for (const { name, world, quoted, takenBack, total } of cancelledCases) {
            test(`${name}, in the preview and the account`, async (t) => {
                const done = await upgraded(await aNovemberReduced(t, world));

                assert.deepEqual(done.quoted, quoted);
                assert.equal(done.charged, quoted[1]);
                assert.deepEqual(done.takenBack, takenBack);
                assert.equal(done.total, total);
            });
        }
    });
});

// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a return sets off a month a withdrawal reduced as the return leaves it', () => {
    /**
     * October on STANDARD at 49 granting EXPORT, with the reduction of 49 a
     * month the withdrawal from `from` wrote, ended by the operator on 12
     * October and back on the 15th at 59. With `toldLater` the withdrawal is
     * announced after October was charged, and the account is brought up to
     * date on `runAt`, where given. Answers the return's invoice and the
     * account in all.
     */
    async function backAfterAReducedOctober(
        t,
        { from, toldLater = false, runAt = null, owed = null, endedUnderIt = false },
    ) {
        const world = await aChargedTenant({
            lines: [{ ...STANDARD_AT_49(), featuresSnapshot: ['EXPORT'] }, planReductionLine(49)],
            charged: false,
        });
        const told = () => {
            world.withdrawals.push(exportWithdrawnFrom(from));
            world.told.push({
                kind: 'feature-withdrawn',
                subject: 'fw-1',
                subscriptionId: SUBSCRIPTION,
                delivery: null,
                content: { withdrawalId: 'fw-1' },
            });
        };
        if (!toldLater) told();
        await world.journal.recordDueCharges(TENANT, new Date(OCT_1.getTime() + HOUR));
        if (toldLater) told();
        if (runAt) await world.journal.recordDueCharges(TENANT, runAt);
        if (owed !== null) {
            await cancelledOwing(world.ledger, OCT_1, owed, { contracts: world.tenant.contracts });
        }
        const end = new Date('2026-10-12T08:00:00.000Z');
        if (endedUnderIt) {
            world.told.push({
                kind: 'ended-at-once',
                subject: SUBSCRIPTION,
                subscriptionId: SUBSCRIPTION,
                delivery: null,
                content: {
                    withdrawalId: 'fw-1',
                    subscriptionBundleId: null,
                    endedAt: end.toISOString(),
                },
            });
        }
        await endedAtOnce(world, end);
        if (endedUnderIt) await world.journal.recordDueCharges(TENANT, end);
        const { invoice } = await comesBack(t, world, new Date('2026-10-15T08:00:00.000Z'));
        return { invoice: invoice.totalNet, total: totalOf(world.ledger.rows) };
    }

    // From 15 October 17 of 31 days are left: 49 × 17/31 = 26.87, taken back
    // of the reduction and set off of the return's 59.
    test('reduced in full: the return costs 32.13, and October with it 59 in all', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, { from: new Date('2026-09-01T00:00:00.000Z') }),
            { invoice: 32.13, total: 59 },
        );
    });

    test('reduced from 10 October, credited before the end: 32.13, the five days without the feature stay reduced', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-10-09T22:00:00.000Z'),
                toldLater: true,
                runAt: new Date('2026-10-10T08:00:00.000Z'),
            }),
            // 49 − 49 × 5/31 for the days without it, and the 59 less 26.87.
            { invoice: 32.13, total: 73.23 },
        );
    });

    test('reduced from 10 October and credited by no run before the return: it credits it first, and costs 32.13', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-10-09T22:00:00.000Z'),
                toldLater: true,
            }),
            { invoice: 32.13, total: 73.23 },
        );
    });

    // @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
    test('reduced in full and owed at nothing: the return costs 59, and nothing else', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-09-01T00:00:00.000Z'),
                owed: 0,
            }),
            { invoice: 59, total: 59 },
        );
    });

    // @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
    test('reduced in full and owed at 29: 29 × 17/31 given back and set off, 59 in all', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-09-01T00:00:00.000Z'),
                owed: 29,
            }),
            { invoice: 43.1, total: 59 },
        );
    });

    test('reduced in full and ended under the withdrawal, its rest credited at the end: the return costs 59, October nothing', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-09-01T00:00:00.000Z'),
                endedUnderIt: true,
            }),
            { invoice: 59, total: 59 },
        );
    });

    test('reduced from 5 October and ended under the withdrawal: the return costs 59, October its eleven days less seven reduced', async (t) => {
        assert.deepEqual(
            await backAfterAReducedOctober(t, {
                from: new Date('2026-10-04T22:00:00.000Z'),
                runAt: new Date('2026-10-05T08:00:00.000Z'),
                endedUnderIt: true,
            }),
            // 49 × 11/31 − 49 × 7/31 = 17.39 − 11.06, and the 59.
            { invoice: 59, total: 65.33 },
        );
    });
});
