// What a tenant coming back is shown before it confirms is what its first
// invoice asks, to the cent: the price of the plan chosen, less the unused
// rest of the period it paid for that still runs. The preview is the return
// service's own, the invoice the one the journal's charges make
// (`helpers/a-return-over-its-account.js`), so each case holds the one against
// the other and not both against a figure worked out here alone.
//
// Fahrschule Weber is on STANDARD at V2, 49 a month and 490 a year, charged
// for October 2026; the operator ends it at once, and it comes back on
// STANDARD at V3, 59 a month and 590 a year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { sumToCents } from '@saasicat/core';

import {
    HOUR,
    NOV_1,
    OCT_1,
    STANDARD_AT_49,
    STANDARD_YEARLY,
    WELCOME,
    aChargedTenant,
    bookedInAllAt,
    cancelledInPart,
    endedAtOnce,
    endedAtOnceUnderAWithdrawal,
    shownAndInvoiced,
    withdrawnAndTold,
} from './helpers/a-return-over-its-account.js';
import { cancelledOwing, line, planReductionLine } from './helpers/charge-journal.js';
import {
    anInvoicedSubscriber,
    invoicingAdapter,
    line as invoicedLine,
} from './helpers/invoice-run.js';
import { TEST_TAX_ADAPTER } from './helpers/tax-adapter.js';
import {
    ADMIN,
    RETURN_AT,
    STANDARD_MONTHLY,
    TENANT,
    aTenantThatEnded,
    contractsOf,
    endsOf,
    requestOf,
    routeOf,
} from './helpers/subscription-return.js';
import { assertWaits, followed } from './helpers/two-at-one-lock.js';

/** Makes `ledger` give the account one turn at a time, held until the transaction that took it ends. */
function takingTurns(ledger) {
    let held = null;
    ledger.holdAccount = async (_subscriberId, tx) => {
        while (held !== null && held.tx !== tx) await held.over;
        if (held) return;
        const { promise, resolve } = Promise.withResolvers();
        held = { tx, over: promise };
        tx.release.push(() => {
            held = null;
            resolve();
        });
    };
}

/** The operator ends it on the morning of 1 October, and it is back an hour later. */
const THE_SAME_MORNING = {
    endedAt: new Date('2026-10-01T07:00:00.000Z'),
    back: new Date('2026-10-01T08:00:00.000Z'),
};

/** Ended by the operator on 5 October, and back ten days later. */
const BACK_ON_THE_15TH = {
    endedAt: new Date('2026-10-05T08:00:00.000Z'),
    back: new Date('2026-10-15T08:00:00.000Z'),
};

/**
 * The return of `world` is shown `due`, `rest` of it set off, and its first
 * invoice asks the same; `earlier` is what it moves on the contract that
 * ended, and the two are all the return books.
 */
async function shownAsInvoiced(t, world, when, { due, rest, earlier = null }) {
    const { shown, invoiced } = await shownAndInvoiced(t, world, when);
    assert.deepEqual(shown.blockers, []);
    assert.equal(invoiced, due, 'the first invoice');
    assert.equal(shown.dueNet, invoiced, 'what the preview says is due');
    assert.equal(shown.proration?.remainderNet ?? 0, rest, 'the rest the preview sets off');
    assert.equal(shown.earlierContractNet, earlier, 'what it moves on the contract that ended');
    assert.equal(
        sumToCents(shown.dueNet, shown.earlierContractNet ?? 0),
        bookedInAllAt(world, when.back),
        'every invoice of the return',
    );
    return shown;
}

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('a tenant coming back is shown what its first invoice asks', () => {
    test('back the same day on a dearer plan: the month less the whole of the one paid', async (t) => {
        const world = await aChargedTenant({
            row: { plan: 'STARTER', planVersionId: 'pv-starter-1' },
            lines: [line('plan', 'STARTER', 19, { sourceVersionId: 'pv-starter-1' })],
        });

        await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 40, rest: 19 });
    });

    test('back on 15 October: the rest counts from the return, and the period it is of is named', async (t) => {
        const world = await aChargedTenant();

        const shown = await shownAsInvoiced(t, world, BACK_ON_THE_15TH, {
            due: 32.13,
            rest: 26.87,
        });

        assert.deepEqual(shown.proration, {
            basis: 'newPeriod',
            daysRemainingInPeriod: 17,
            daysInPeriod: 31,
            periodStart: OCT_1,
            periodEnd: NOV_1,
            currentPriceNet: 49,
            targetPriceNet: 59,
            prorataDeltaNet: 32.13,
            rawDeltaNet: 32.13,
            isFree: false,
            remainderNet: 26.87,
        });
    });

    test('back after the period: the whole price, and nothing set off', async (t) => {
        const shown = await shownAsInvoiced(
            t,
            await aChargedTenant(),
            {
                endedAt: new Date('2026-10-05T08:00:00.000Z'),
                back: new Date('2026-11-03T08:00:00.000Z'),
            },
            { due: 59, rest: 0 },
        );

        assert.equal(shown.proration, null);
    });

    for (const [moment, back, due, rest] of [
        ['half a day before the period ends', new Date(NOV_1.getTime() - 12 * HOUR), 57.42, 1.58],
        ['a moment later', new Date(NOV_1.getTime() - 12 * HOUR + 1), 59, 0],
        ['in its last moment', new Date(NOV_1.getTime() - 1), 59, 0],
        ['in the first moment after it', NOV_1, 59, 0],
        ['in summer time', new Date('2026-10-19T22:00:00.000Z'), 40.03, 18.97],
        ['in winter time', new Date('2026-10-25T23:00:00.000Z'), 49.52, 9.48],
    ]) {
        test(`back ${moment}: ${due}`, async (t) => {
            const shown = await shownAsInvoiced(
                t,
                await aChargedTenant(),
                { endedAt: new Date(back.getTime() - HOUR), back },
                { due, rest },
            );

            if (rest === 0) assert.equal(shown.proration, null);
        });
    }

    test('back on a year after a month: the year less the month’s rest', async (t) => {
        await shownAsInvoiced(
            t,
            await aChargedTenant(),
            { ...THE_SAME_MORNING, choice: STANDARD_YEARLY },
            { due: 541, rest: 49 },
        );
    });

    test('back on the same plan, sold in a newer version since: 59 less 49', async (t) => {
        await shownAsInvoiced(t, await aChargedTenant(), THE_SAME_MORNING, { due: 10, rest: 49 });
    });

    test('an add-on that ended with the plan: only the plan’s rest is set off', async (t) => {
        await shownAsInvoiced(t, await aChargedTenant({ addOn: true }), THE_SAME_MORNING, {
            due: 10,
            rest: 49,
        });
    });

    test('a month a code took 9.80 off: 39.20 of it is set off', async (t) => {
        await shownAsInvoiced(
            t,
            await aChargedTenant({ lines: [STANDARD_AT_49(), WELCOME()] }),
            THE_SAME_MORNING,
            { due: 19.8, rest: 39.2 },
        );
    });

    test('a month whose invoice was cancelled in full: nothing is left of it to set off', async (t) => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 49);

        const shown = await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 59, rest: 0 });

        assert.equal(shown.proration, null);
    });

    test('a month whose invoice was cancelled in part: what is left of it', async (t) => {
        const world = await aChargedTenant();
        await cancelledInPart(world, 20);

        await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 30, rest: 29 });
    });

    test('a month cancelled in part with the code on its invoice: the code shrinks with it', async (t) => {
        const world = await aChargedTenant({ lines: [STANDARD_AT_49(), WELCOME()] });
        await cancelledOwing(world.ledger, OCT_1, 29);

        await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 35.8, rest: 23.2 });
    });

    test('a rest the end at once credited already: nothing is set off a second time', async (t) => {
        const world = await aChargedTenant();
        await endedAtOnceUnderAWithdrawal(world, THE_SAME_MORNING.endedAt);

        await shownAsInvoiced(t, world, { back: THE_SAME_MORNING.back }, { due: 59, rest: 0 });
    });

    test('a month still unpaid stays its own invoice, and is none of the amount shown', async (t) => {
        const world = await aChargedTenant();

        await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 10, rest: 49 });

        assert.deepEqual(
            world.ledger.rows.map((row) => row.amountNet),
            [49, 10],
        );
    });

    test('a month nobody charged before the end: charged first, and set off as shown', async (t) => {
        const world = await aChargedTenant({ charged: false });

        await shownAsInvoiced(t, world, THE_SAME_MORNING, { due: 10, rest: 49 });
    });

    test('back by the year after a month under a code: nothing is left of the code for it', async (t) => {
        const world = await aChargedTenant({ lines: [STANDARD_AT_49(), WELCOME()] });

        await shownAsInvoiced(
            t,
            world,
            { ...THE_SAME_MORNING, choice: STANDARD_YEARLY },
            { due: 550.8, rest: 39.2 },
        );
    });

    for (const [what, from, runAt, earlier] of [
        ['for the whole month', new Date('2026-09-01T00:00:00.000Z'), null, 26.87],
        [
            'from the 10th, credited by a run before the end',
            new Date('2026-10-09T22:00:00.000Z'),
            new Date('2026-10-10T08:00:00.000Z'),
            26.87,
        ],
    ]) {
        test(`a month a withdrawal reduced ${what}: what it took off the days left is owed again, and said`, async (t) => {
            const world = await aChargedTenant({
                lines: [
                    { ...STANDARD_AT_49(), featuresSnapshot: ['EXPORT'] },
                    planReductionLine(49),
                ],
                charged: false,
            });
            withdrawnAndTold(world, from);
            await world.journal.recordDueCharges(TENANT, new Date(OCT_1.getTime() + HOUR));
            if (runAt) await world.journal.recordDueCharges(TENANT, runAt);

            // 59 − 26.87 under the return, and the 26.87 of the reduction beside it.
            await shownAsInvoiced(t, world, BACK_ON_THE_15TH, {
                due: 32.13,
                rest: 26.87,
                earlier,
            });
        });
    }

    test('looking writes nothing, whatever is still to charge', async (t) => {
        const world = await aChargedTenant({ charged: false });
        await endedAtOnce(world, THE_SAME_MORNING.endedAt);
        t.mock.timers.enable({ apis: ['Date'], now: THE_SAME_MORNING.back.getTime() });

        await world.tenant.service.preview(TENANT, STANDARD_MONTHLY, THE_SAME_MORNING.back);

        assert.deepEqual(world.ledger.offered, []);
        assert.equal((await world.tenant.contracts.list({ tenantId: TENANT })).length, 1);
    });

    test('a month ended in its first moment, before anything charged it: nothing is set off', async (t) => {
        const world = await aChargedTenant({ charged: false });

        await shownAsInvoiced(
            t,
            world,
            { endedAt: OCT_1, back: THE_SAME_MORNING.back },
            { due: 59, rest: 0 },
        );
    });

    test('a held pilot back after its deletion day, its year still running: the year’s rest', async (t) => {
        const world = await aChargedTenant({
            cycle: 'YEARLY',
            period: { start: OCT_1, end: new Date('2027-09-30T22:00:00.000Z') },
            row: { isPilot: true },
            lines: [
                line('plan', 'STANDARD', 490, {
                    sourceVersionId: 'pv-standard-2',
                    billingCycle: 'yearly',
                }),
            ],
        });

        // 264 of the 365 days are left.
        await shownAsInvoiced(
            t,
            world,
            {
                endedAt: new Date('2026-10-05T08:00:00.000Z'),
                back: new Date('2027-01-10T08:00:00.000Z'),
                choice: STANDARD_YEARLY,
            },
            { due: 235.59, rest: 354.41 },
        );
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('where a return names no amount due', () => {
    test('an installation that keeps no account: no figure, rather than the price as one', async () => {
        const tenant = await aTenantThatEnded();

        const shown = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.deepEqual([shown.price.totalNet, shown.dueNet, shown.proration], [59, null, null]);
        assert.equal(shown.openPeriods, null);
    });

    test('a plan that something stands in the way of: neither price nor amount', async (t) => {
        // Nobody charged October, which the return would charge first.
        const world = await aChargedTenant({ usage: { users: 9 }, charged: false });
        await endedAtOnce(world, THE_SAME_MORNING.endedAt);
        t.mock.timers.enable({ apis: ['Date'], now: THE_SAME_MORNING.back.getTime() });

        const shown = await world.tenant.service.preview(
            TENANT,
            STANDARD_MONTHLY,
            THE_SAME_MORNING.back,
        );

        assert.equal(shown.blockers.length, 1);
        assert.deepEqual([shown.price, shown.dueNet, shown.proration], [null, null, null]);
        assert.equal(shown.openPeriods, null);
    });
});

/** The invoice the run issues for the charges a return booked under its contract, as the journal derived them. */
async function invoiceIssuedFor(world, returned, { invoicing, subscriber }) {
    const contract = await invoicing.aContract(subscriber, {
        lineItems: [invoicedLine('plan', 'STANDARD', 59)],
    });
    for (const charge of world.ledger.rows.filter((row) => row.contractId === returned.id)) {
        invoicing.charge(contract, 'plan', {
            origin: charge.origin,
            periodStart: charge.periodStart,
            periodEnd: charge.periodEnd,
            amountNet: charge.amountNet,
            bookedAt: charge.bookedAt,
            createdAt: charge.bookedAt,
        });
    }
    await invoicing.run(new Date('2026-11-16T09:00:00.000Z'));
    return invoicing.store.invoices[0];
}

/** The test adapter at `rate`, its treatment named `kind`. */
const treatedAs = (kind, rate) =>
    invoicingAdapter({
        decide(request) {
            const decision = TEST_TAX_ADAPTER.decide(request);
            return { ...decision, treatment: { ...decision.treatment, kind, rate } };
        },
    });

/** What a return is shown on 15 October by an installation deciding its tax with `adapter`. */
async function shownWithItsTax(t, adapter, world = {}) {
    const invoiced = await anInvoicedSubscriber(adapter, {}, TENANT);
    const { subscribers, taxes } = invoiced.invoicing;
    const charged = await aChargedTenant({ ...world, subscribers, taxes });
    const { shown, returned } = await shownAndInvoiced(t, charged, {
        endedAt: new Date('2026-10-05T08:00:00.000Z'),
        back: new Date('2026-10-15T08:00:00.000Z'),
    });
    return { shown, issued: () => invoiceIssuedFor(charged, returned, invoiced) };
}

// @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
describe('the gross a tenant coming back is shown', () => {
    // @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
    test('is the gross of the invoice the return is charged on: 32.13 at 19 % is 38.23', async (t) => {
        const { shown, issued } = await shownWithItsTax(t, invoicingAdapter());

        assert.deepEqual([shown.dueNet, shown.dueGross], [32.13, 38.23]);
        const invoice = await issued();
        assert.deepEqual([invoice.totalNet, invoice.totalGross], [shown.dueNet, shown.dueGross]);
    });

    test('is not stated where its tax is nothing', async (t) => {
        const { shown } = await shownWithItsTax(t, treatedAs('small-business', 0));

        assert.deepEqual([shown.dueNet, shown.dueGross], [32.13, null]);
    });

    test('is not stated where the first invoice asks nothing', async (t) => {
        // A month dearer than the plan is now, its version since replaced.
        const { shown } = await shownWithItsTax(t, invoicingAdapter(), {
            lines: [line('plan', 'STANDARD', 200, { sourceVersionId: 'pv-standard-2' })],
        });

        assert.deepEqual([shown.dueNet, shown.dueGross], [0, null]);
        assert.equal(shown.proration.isFree, true);
    });

    test('is not stated by an installation without a tax adapter', async () => {
        const tenant = await aTenantThatEnded();

        const shown = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.equal('dueGross' in shown, false);
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('the days of the period a return sets off, as the route names them', () => {
    const shownByTheRoute = (t, tenant, at) => {
        t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
        return routeOf(tenant).preview(requestOf(), STANDARD_MONTHLY);
    };

    test('stand beside its moments, as those of the new period do', async (t) => {
        const world = await aChargedTenant();
        await endedAtOnce(world, new Date('2026-10-05T08:00:00.000Z'));

        const shown = await shownByTheRoute(t, world.tenant, new Date('2026-10-15T08:00:00.000Z'));

        assert.equal(shown.proration.periodEnd.getTime(), NOV_1.getTime());
        assert.equal(shown.proration.periodStartDays.from, '2026-10-01');
        assert.equal(shown.proration.periodEndDays.until, '2026-10-31');
        assert.equal(shown.periodStartDays.from, '2026-10-15');
    });

    test('are none where nothing is set off', async (t) => {
        const shown = await shownByTheRoute(t, await aTenantThatEnded(), RETURN_AT);

        assert.equal(shown.proration, null);
        assert.ok(shown.periodEndDays);
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('a return confirmed at the amount its page showed', () => {
    const ENDED_ON_THE_5TH = new Date('2026-10-05T08:00:00.000Z');
    /** One minute before and after midnight into 15 October in Berlin. */
    const BEFORE_MIDNIGHT = new Date('2026-10-14T21:59:00.000Z');
    const AFTER_MIDNIGHT = new Date('2026-10-14T22:01:00.000Z');

    const changed = (dueNet) => (error) => {
        assert.equal(error.getStatus(), 409);
        assert.equal(error.response.code, 'TENANT_RETURN_DUE_CHANGED');
        assert.equal(error.response.preview.dueNet, dueNet);
        assert.ok(error.response.preview.periodStartDays, 'with its days, as the preview route');
        return true;
    };
    const nothingWritten = async (world) => {
        assert.equal((await contractsOf(world.tenant)).length, 1);
        assert.equal(endsOf(world.tenant)[0].liftedAt, null);
        assert.equal(world.tenant.subscription.row.status, 'CANCELED');
    };
    const ended = async (t, at, charged = {}) => {
        const world = await aChargedTenant(charged);
        await endedAtOnce(world, ENDED_ON_THE_5TH);
        t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
        return world;
    };
    const confirm = (world, expectedDueNet, at) =>
        world.tenant.service.takeOut(TENANT, { ...STANDARD_MONTHLY, expectedDueNet }, ADMIN, at);

    test('goes through while it is still what the first invoice asks', async (t) => {
        const world = await ended(t, BEFORE_MIDNIGHT);
        const { dueNet } = await world.tenant.service.preview(
            TENANT,
            STANDARD_MONTHLY,
            BEFORE_MIDNIGHT,
        );

        await confirm(world, dueNet, BEFORE_MIDNIGHT);

        assert.equal((await contractsOf(world.tenant)).length, 2);
        assert.equal(world.ledger.rows.at(-1).amountNet, dueNet);
    });

    test('over midnight, another day used up: refused with what is due now, nothing written', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);

        // 18 of 31 days were left when the page was read.
        await assert.rejects(confirm(world, 30.55, AFTER_MIDNIGHT), changed(32.13));

        await nothingWritten(world);
        await confirm(world, 32.13, AFTER_MIDNIGHT);
        assert.equal(world.ledger.rows.at(-1).amountNet, 32.13);
    });

    test('a month still to charge stays uncharged where the amount shown is refused', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT, { charged: false });

        await assert.rejects(confirm(world, 59, AFTER_MIDNIGHT), changed(32.13));

        assert.deepEqual(world.ledger.rows, []);
        await nothingWritten(world);
    });

    test('a page that showed no amount where one is due is refused; one that says nothing is not', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);

        await assert.rejects(confirm(world, null, AFTER_MIDNIGHT), changed(32.13));
        await confirm(world, undefined, AFTER_MIDNIGHT);

        assert.equal((await contractsOf(world.tenant)).length, 2);
    });

    test('where the installation keeps no account, no amount is what applies', async () => {
        const tenant = await aTenantThatEnded();
        const taking = (expectedDueNet) =>
            tenant.service.takeOut(
                TENANT,
                { ...STANDARD_MONTHLY, expectedDueNet },
                ADMIN,
                RETURN_AT,
            );

        await assert.rejects(taking(59), changed(null));
        await taking(null);

        assert.equal((await contractsOf(tenant)).length, 1);
    });

    test('the old month cancelled while it waits for the lock: refused there, and undone', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);
        const asked = world.tenant.charges.chargesOfOpening;
        const readOn = [];
        world.tenant.charges.chargesOfOpening = async (tenantId, opening, tx) => {
            readOn.push([tenantId, tx !== undefined]);
            const due = await asked(tenantId, opening, tx);
            if (readOn.length === 1) await cancelledInPart(world, 49);
            return due;
        };

        await assert.rejects(confirm(world, 32.13, AFTER_MIDNIGHT), changed(59));

        assert.deepEqual(readOn, [
            [TENANT, false],
            [TENANT, true],
            [TENANT, false],
        ]);
        await nothingWritten(world);
    });

    /** Cancels October in full in a transaction that holds the account, once `first` is over. */
    const cancelling = ({ tenant, ledger }, first = async () => {}) =>
        tenant.transactions.run(async (tx) => {
            await ledger.holdAccount('subscriber-t1', tx);
            await first();
            await cancelledInPart({ ledger }, 49);
        });

    test('the old month cancelled once the amount was checked: it waits until the return is charged', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);
        takingTurns(world.ledger);
        const { subscription } = world.tenant;
        const startAgain = subscription.startAgain.bind(subscription);
        let cancellation;
        subscription.startAgain = async (...given) => {
            cancellation = followed(cancelling(world));
            await assertWaits(cancellation, 'the cancellation');
            return startAgain(...given);
        };

        await confirm(world, 32.13, AFTER_MIDNIGHT);

        assert.ifError((await cancellation.outcome).error);
        assert.deepEqual(
            world.ledger.rows.map((row) => row.amountNet),
            [49, 32.13, -49],
        );
    });

    test('the old month being cancelled first: the return waits, and is refused with what is due then', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);
        takingTurns(world.ledger);
        const goOn = Promise.withResolvers();
        const cancellation = cancelling(world, () => goOn.promise);

        const returning = followed(confirm(world, 32.13, AFTER_MIDNIGHT));
        await assertWaits(returning, 'the return').finally(goOn.resolve);

        await cancellation;
        changed(59)((await returning.outcome).error);
        await nothingWritten(world);
    });

    test('where its charge cannot be written the return is undone, and goes through when asked again', async (t) => {
        const world = await ended(t, AFTER_MIDNIGHT);
        const { recordCharges } = world.ledger;
        world.ledger.recordCharges = async (charges, tx) => {
            if (tx) throw new Error('connection reset');
            return recordCharges(charges);
        };

        await assert.rejects(confirm(world, 32.13, AFTER_MIDNIGHT), /connection reset/);

        await nothingWritten(world);
        world.ledger.recordCharges = recordCharges;
        await confirm(world, 32.13, AFTER_MIDNIGHT);
        assert.equal(world.ledger.rows.at(-1).amountNet, 32.13);
    });
});
