// A change into a longer rhythm charges first what nobody has charged yet of
// the time before it. That stands on invoices of its own, beside the price of
// the change, so the preview names it before the tenant confirms: how much,
// and for which days. Held against every entry the change itself writes, over
// the platform's own route and journal.
//
// The tenant is on STANDARD at 49 a month, charged for November. Its renewal
// job rolled the window into December and has not charged it. On 16 December, at
// nine in the morning, it asks for BUSINESS: 99 a month or 990 a year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoiceGroupsOf, sumToCents } from '@saasicat/core';

import { aTenant, DECEMBER, NOVEMBER } from './helpers/a-tenant-changing-its-plan.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { discountLine, line, planReductionLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOnLine } from './helpers/covered-add-ons.js';

const JANUARY = utc('2027-01-01');
const FEBRUARY = utc('2027-02-01');
const NOW = new Date('2026-12-16T09:00:00.000Z');

/** 9.80 off each of twelve months. */
const WELCOME = discountLine(9.8, {
    promoCode: {
        code: 'WELCOME20',
        durationType: 'MONTHS',
        durationValue: 12,
        resolvedAmountNet: 9.8,
    },
});

/**
 * The tenant at `now`, under a contract from November with `lines` and `addOns`
 * beside the plan, whose line names `planFeatures`. `isRolled: false` leaves every window at November, as a
 * renewal job that stopped does; `inNovember` happens to the account before.
 */
async function inDecember(
    t,
    {
        lines = [],
        planFeatures = [],
        addOns = [],
        hasContract = true,
        isRolled = true,
        now = NOW,
        inNovember = () => {},
        ...setup
    } = {},
) {
    const tenant = await aTenant(t, { addOns, charged: false, ...setup });
    const { account } = tenant;
    if (hasContract) {
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                line('plan', 'STANDARD', 49, {
                    sourceVersionId: 'pv-standard',
                    featuresSnapshot: planFeatures,
                }),
                ...addOns.map(addOnLine),
                ...lines,
            ],
        });
        await account.charge(NOVEMBER);
    }
    inNovember(account);
    if (isRolled) {
        account.roll(DECEMBER, JANUARY);
        for (const booking of account.bookings.filter((one) => one.canceledAt === null)) {
            Object.assign(booking, { currentPeriodStart: DECEMBER, currentPeriodEnd: JANUARY });
        }
    }
    t.mock.timers.setTime(now.getTime());
    return tenant;
}

/** `net` for December, as the preview names what is the whole subscription's. */
const december = (net) => ({ net, from: DECEMBER, until: JANUARY, addOns: null });

/** The preview of BUSINESS by the year, and the entries the change to it writes. */
async function shownAndWritten(tenant) {
    const shown = await tenant.preview('BUSINESS', 'YEARLY');
    const before = tenant.account.ledger.rows.length;
    await tenant.change('BUSINESS', 'YEARLY');
    return { shown, written: tenant.account.ledger.rows.slice(before) };
}

const netOf = (rows) => sumToCents(...rows.map((row) => row.amountNet));

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
describe('the preview of a change into a longer rhythm names what is charged for the time before it', () => {
    test('the month nobody charged: 49 for December, beside 964.71 for the change', async (t) => {
        const { shown, written } = await shownAndWritten(await inDecember(t));

        // 990 less 16 of 31 days of the 49 for December.
        assert.equal(shown.dueNet, 964.71);
        assert.deepEqual(shown.openPeriods, december(49));
        assert.deepEqual(
            written.map((row) => [row.origin, row.amountNet, row.periodStart, row.periodEnd]),
            [
                ['renewal', 49, DECEMBER, JANUARY],
                ['planChange', 964.71, written[1].periodStart, written[1].periodEnd],
            ],
        );
    });

    for (const [what, world, open] of [
        ['a code taken off it', { lines: [WELCOME] }, 39.2],
        ['an add-on that runs on', { addOns: [ADD_ONS.storage] }, 54],
        ['an add-on the change ends', { addOns: [ADD_ONS.dms] }, 64],
    ]) {
        test(`${what} is in the amount, and with it the preview names all the change writes`, async (t) => {
            const { shown, written } = await shownAndWritten(await inDecember(t, world));

            assert.deepEqual(shown.blockers, []);
            assert.deepEqual(shown.openPeriods, december(open));
            assert.equal(netOf(written.filter((row) => row.bookedAt < NOW)), open);
            assert.equal(
                sumToCents(
                    shown.dueNet,
                    -shown.creditToAccountNet,
                    shown.earlierContractNet ?? 0,
                    shown.openPeriods.net,
                ),
                netOf(written),
            );
        });
    }

    // The month is invoiced, and something more is owed for days of it: the
    // amount is what is missing, and its days are those it is missing for.
    const THE_TENTH = utc('2026-12-10');
    for (const [what, world, meanwhile, chargedOfDecember, open] of [
        [
            'a withdrawal lifted on the 10th, its reduction owed again',
            {
                planFeatures: ['EXPORT'],
                lines: [planReductionLine(10)],
                inNovember: (account) =>
                    account.toldOfWithdrawal({
                        id: 'fw-1',
                        featureKey: 'EXPORT',
                        effectiveFrom: DECEMBER,
                        liftedFrom: null,
                    }),
            },
            ({ withdrawals }) => Object.assign(withdrawals[0], { liftedFrom: THE_TENTH }),
            39,
            7.1,
        ],
        [
            'an add-on booked on the 10th, its first charge failed',
            {},
            async (account) => {
                account.book({
                    bundleVersionId: ADD_ONS.storage.id,
                    startedAt: THE_TENTH,
                    currentPeriodStart: THE_TENTH,
                    currentPeriodEnd: JANUARY,
                    createdAt: THE_TENTH,
                });
                await account.contract({
                    effectiveFrom: THE_TENTH,
                    lineItems: [
                        line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                        addOnLine(ADD_ONS.storage),
                    ],
                });
            },
            49,
            3.55,
        ],
    ]) {
        test(`December is charged, and ${what}: only what is missing, from the 10th`, async (t) => {
            const tenant = await inDecember(t, world);
            const { account } = tenant;
            await account.charge(DECEMBER);
            assert.equal(
                netOf(account.ledger.rows.filter((row) => row.periodStart >= DECEMBER)),
                chargedOfDecember,
            );
            await meanwhile(account);

            const { shown, written } = await shownAndWritten(tenant);

            assert.deepEqual(shown.openPeriods, { ...december(open), from: THE_TENTH });
            assert.equal(netOf(written.filter((row) => row.bookedAt < NOW)), open);
        });
    }

    test('two months nobody charged: one amount for both, on an invoice each', async (t) => {
        const now = new Date('2027-01-16T09:00:00.000Z');
        const tenant = await inDecember(t, { now });
        tenant.account.roll(JANUARY, FEBRUARY);

        const { shown, written } = await shownAndWritten(tenant);

        assert.deepEqual(shown.openPeriods, { ...december(98), until: FEBRUARY });
        assert.deepEqual(
            invoiceGroupsOf(written.filter((row) => row.bookedAt < now)).map((invoice) => [
                invoice.bookedAt,
                netOf(invoice.charges),
            ]),
            [
                [DECEMBER, 49],
                [JANUARY, 49],
            ],
        );
    });

    test('an account that holds nothing yet: the month the subscription is in', async (t) => {
        const tenant = await inDecember(t, { hasContract: false });
        await tenant.account.contract({
            effectiveFrom: DECEMBER,
            lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
        });

        const { shown, written } = await shownAndWritten(tenant);

        assert.deepEqual(shown.openPeriods, december(49));
        assert.equal(netOf(written.filter((row) => row.bookedAt < NOW)), 49);
    });

    test('the gross of the change stands beside it, since the month is on another invoice', async (t) => {
        const tenant = await inDecember(t, {
            subscribers: {
                quotedTaxFor: async () => ({ basis: 'decided', kind: 'standard', rate: 19 }),
                refusalOfQuoted: () => null,
                grossOfOneInvoice: (tax, net) => sumToCents(net, (net * tax.rate) / 100),
            },
        });

        const shown = await tenant.preview('BUSINESS', 'YEARLY');

        assert.equal(shown.dueGross, 1148);
        assert.deepEqual(shown.openPeriods, december(49));
    });

    // DMS ended on 21 November, and its unused rest of ten days, 5.00, is not
    // credited yet: the next charge writes it with December.
    const DMS_ENDED = {
        addOns: [ADD_ONS.dms],
        inNovember(account) {
            const at = utc('2026-11-21');
            account.toldOfWithdrawal({
                id: 'fw-1',
                featureKey: 'DMS',
                effectiveFrom: at,
                liftedFrom: null,
            });
            account.endAtOnce(at, account.bookings[0].id);
        },
    };

    test('a credit still to come is taken off, and its days are not named: they were charged', async (t) => {
        const { shown, written } = await shownAndWritten(await inDecember(t, DMS_ENDED));

        assert.deepEqual(shown.openPeriods, december(44));
        assert.equal(netOf(written.filter((row) => row.bookedAt < NOW)), 44);
    });

    test('a credit alone is nothing to pay, and is not named', async (t) => {
        const tenant = await inDecember(t, {
            ...DMS_ENDED,
            isRolled: false,
            now: utc('2026-11-26'),
        });

        const { shown, written } = await shownAndWritten(tenant);

        assert.equal(shown.openPeriods, null);
        assert.equal(netOf(written.filter((row) => row.origin === 'credit')), -5);
    });
});

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
describe('nothing is named where the change charges nothing of the time before it', () => {
    test('December is charged already, and the change costs the same', async (t) => {
        const tenant = await inDecember(t);
        await tenant.account.charge(new Date());

        const { shown, written } = await shownAndWritten(tenant);

        assert.deepEqual([shown.dueNet, shown.openPeriods], [964.71, null]);
        assert.equal(netOf(written), 964.71);
    });

    for (const [what, setup, ask, due] of [
        ['an upgrade in the same rhythm', {}, ['BUSINESS', 'MONTHLY'], 25.81],
        ['a change that waits for the period to end', {}, ['STANDARD', 'YEARLY'], 0],
        [
            'an add-on that ends in the same rhythm',
            { addOns: [ADD_ONS.dms] },
            ['BUSINESS', 'MONTHLY'],
            18.07,
        ],
        [
            'a trial',
            { hasContract: false, subscription: { status: 'TRIAL', trialEndsAt: JANUARY } },
            ['BUSINESS', 'YEARLY'],
            0,
        ],
        // Without a contract nothing can be charged, before the change or by it.
        ['a tenant never charged', { hasContract: false }, ['BUSINESS', 'YEARLY'], 990],
        [
            'an installation that keeps no account, its window not rolled',
            { journal: false, isRolled: false },
            ['BUSINESS', 'YEARLY'],
            990,
        ],
    ]) {
        test(what, async (t) => {
            const shown = await (await inDecember(t, setup)).preview(...ask);

            assert.deepEqual(shown.blockers, []);
            assert.deepEqual([shown.dueNet, shown.openPeriods], [due, null]);
        });
    }

    for (const [what, subscription, code] of [
        [
            'has ended',
            { canceledAt: DECEMBER, canceledEffectiveAt: DECEMBER },
            'SUBSCRIPTION_ENDED',
        ],
        [
            'ends later',
            { canceledAt: DECEMBER, canceledEffectiveAt: JANUARY },
            'CANCELLATION_LOCKS_THE_CYCLE',
        ],
    ]) {
        test(`a subscription that ${what} is refused the change`, async (t) => {
            const tenant = await inDecember(t);
            Object.assign(tenant.account.subscription, subscription);

            const shown = await tenant.preview('BUSINESS', 'YEARLY');

            assert.deepEqual(
                shown.blockers.map((blocker) => blocker.code),
                [code],
            );
            assert.equal(shown.openPeriods, null);
        });
    }

    test('a newer version of the plan, taken in the rhythm that runs', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { startedAt: NOVEMBER, cycle: 'MONTHLY' });
        tenant.account.roll(DECEMBER, JANUARY);
        tenant.at(NOW);

        const shown = await tenant.offer();

        // 16 of 31 days of the 3 it is dearer.
        assert.deepEqual([shown.dueNet, shown.openPeriods], [1.55, null]);
    });

    test('an activation', async (t) => {
        const tenant = await inDecember(t);

        const shown = await tenant.previewOfAnActivation('BUSINESS', 'YEARLY');

        assert.equal(shown.openPeriods, null);
    });
});
