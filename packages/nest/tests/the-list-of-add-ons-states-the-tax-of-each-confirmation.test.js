// The tenant's list of its add-ons offers three confirmations beside a
// booking: the early switch a retirement opens, a newer version offered, and
// the undoing of a cancellation. Each states the tax its amounts are charged
// at — the rate of the period the invoice for them covers, decided for the
// requesting tenant's own subscriber — and, where it ends in a contract, the
// refusal that contract would meet. The subscriber is read once for the whole
// list, and an adapter that fails leaves the list readable without the tax.
//
// t1's monthly booking of Reports v1 runs from 1 November to 1 December 2026;
// it is 16 November. The tax adapter charges 16 % for a period whose last day
// is after 16 December, 19 % before: the rest of November is charged at 19 %,
// the booking's next period at 16 %.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';

import {
    AddOnListTaxService,
    buildTenantSubscriptionBundlesController,
    computeNextBundlePeriod,
    computeNextPeriod,
} from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import { ADDRESS, aRateCutAfter, anInvoicedSubscriber, berlin } from './helpers/invoice-run.js';
import { incompleteAddressRefusal, unsupportedTaxCase } from './helpers/tax-adapter.js';

const NOW = new Date('2026-11-16T09:00:00.000Z');
const OCTOBER = utc('2026-10-01');
const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const NOVEMBER_30 = utc('2026-11-30');

const STANDARD_19 = { basis: 'decided', kind: 'standard', rate: 19 };
const STANDARD_16 = { basis: 'decided', kind: 'standard', rate: 16 };

/** The booking of `tenantId`, cancelled where `canceled` says so, and as `overrides` say. */
const bookingOf = (tenantId, canceled = null, overrides = {}) => ({
    id: `sb-${tenantId}`,
    subscriptionId: `sub-${tenantId}`,
    bundleId: 'b-reports',
    bundleVersionId: 'bv-1',
    bundleKey: 'REPORTS',
    label: 'Reports',
    billingCycle: 'MONTHLY',
    startedAt: NOVEMBER,
    currentPeriodStart: NOVEMBER,
    currentPeriodEnd: DECEMBER,
    minimumTermEndsAt: null,
    canceledAt: canceled && utc('2026-11-10'),
    canceledEffectiveAt: canceled,
    pendingBundleVersionId: null,
    pendingVersionEffectiveAt: null,
    ...overrides,
});

const subscriptionOf = (tenantId, overrides = {}) => ({
    id: `sub-${tenantId}`,
    plan: 'STANDARD',
    planVersion: { id: 'pv-standard', planId: 'STANDARD', features: [] },
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    trialEndsAt: null,
    currentPeriodStart: NOVEMBER,
    currentPeriodEnd: DECEMBER,
    canceledAt: null,
    canceledEffectiveAt: null,
    ...overrides,
});

const NO_ADD_ONS = {
    addOnsEnding: [],
    addOnsOverlapping: [],
    addOnsKeptForTheirQuota: [],
    creditCurrency: 'EUR',
    dueNet: 0,
    creditToAccountNet: 0,
};
const ENDS_DMS = {
    ...NO_ADD_ONS,
    addOnsEnding: [
        {
            subscriptionBundleId: 'sb-dms',
            bundleName: 'DMS',
            coveredBy: 'Reports',
            endsAt: NOW,
            creditNet: 7.5,
        },
    ],
    creditToAccountNet: 7.5,
};

/** Reports v2 offered beside the booking, of `kind`; one that takes something away at `at`. */
const offerOf = (kind, at = DECEMBER) => ({
    subscriptionBundleId: 'sb-t1',
    planKey: 'STANDARD',
    billingCycle: 'MONTHLY',
    bound: { bundleVersionId: 'bv-1', version: 1 },
    offered: { bundleVersionId: 'bv-2', version: 2 },
    class: kind,
    changes: [],
    takesEffectAt: (kind === 'takes-something-away' ? at : NOW).toISOString(),
    takesEffectAtDay: (kind === 'takes-something-away' ? at : NOW).toISOString().slice(0, 10),
});

/** The subscribers of the installation: t1 in Germany unless `details` says otherwise, t2 in France. */
async function subscribersWith(adapter = aRateCutAfter('2026-12-16'), details = {}) {
    const { invoicing } = await anInvoicedSubscriber(adapter, details, 't1');
    await new SubscriberService(invoicing.subscriberRepository, invoicing.settings).createForTenant(
        't2',
        { legalName: 'Customer of t2', ...ADDRESS, country: 'FR' },
    );
    return invoicing.subscribers;
}

/**
 * The list route at 16 November, over `tenantId`'s subscription and booking,
 * with a retirement told and its switch open, `offer` beside it and
 * `reactivation` where the booking is cancelled, and `contractAhead` concluded
 * and not begun. `asked` gathers each reading
 * of the subscribers.
 */
function aList(
    t,
    {
        subscribers,
        tenantId = 't1',
        subscription = {},
        booking = {},
        canceled = null,
        offer = offerOf('more-for-more'),
        reactivation = NO_ADD_ONS,
        retirement = true,
        contractAhead = null,
    },
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
    const asked = [];
    const reading = subscribers && {
        quotedTaxesFor: (subject, periods) => {
            asked.push({ subject, periods });
            return subscribers.quotedTaxesFor(subject, periods);
        },
        refusalOfQuoted: (tax) => subscribers.refusalOfQuoted(tax),
    };
    const sub = subscriptionOf(tenantId, subscription);
    const told = retirement
        ? [
              {
                  subscriptionBundleId: `sb-${tenantId}`,
                  retired: { bundleVersionId: 'bv-1' },
                  effectiveAt: '2027-02-01T00:00:00.000Z',
              },
          ]
        : [];
    const Ctrl = buildTenantSubscriptionBundlesController();
    const route = new Ctrl(
        { listForSubscription: async () => [bookingOf(tenantId, canceled, booking)] },
        {},
        { findForTenant: async (id) => (id === tenantId ? sub : null) },
        (req) => req.user.tenantId,
        { writeContractDue: async () => false, hasContractInForce: async () => false },
        null,
        { of: async () => [], inRhythmOf: async () => [] },
        { toldForSubscription: async () => told },
        { openFor: async () => ({ priceNet: 12.9, held: null }) },
        { offerFor: async () => offer },
        null,
        null,
        null,
        null,
        null,
        null,
        { ofReactivation: async () => ({ addOns: reactivation }) },
        new AddOnListTaxService(reading ?? null, null),
        null,
        { find: async () => contractAhead },
    );
    return {
        asked,
        list: async () => (await route.list({ user: { tenantId, sub: 'u1' } }))[0],
    };
}

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('each confirmation in the list of add-ons states its tax', () => {
    test('the early switch states the rate of the booking’s next period, the first it is invoiced for, and no gross', async (t) => {
        const { list } = aList(t, { subscribers: await subscribersWith() });

        const row = await list();

        assert.deepEqual(row.retirementSwitch.tax, STANDARD_16);
        assert.deepEqual(row.retirementSwitch.blockers, []);
        assert.equal(row.retirementSwitch.dueGross, null);
    });

    test('the period the switch is asked for is the one the journal charges the booking next', async (t) => {
        const subscribers = await subscribersWith();
        const { list, asked } = aList(t, { subscribers, offer: null, canceled: null });
        const account = anAccount({
            subscription: {
                startedAt: NOVEMBER,
                currentPeriodStart: NOVEMBER,
                currentPeriodEnd: DECEMBER,
            },
        });
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                line('plan', 'STANDARD', 49),
                line('bundle', 'REPORTS', 9.9, { sourceVersionId: 'bv-1' }),
            ],
        });
        const booking = account.book({
            bundleVersionId: 'bv-1',
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            createdAt: NOVEMBER,
        });

        await list();
        await account.charge(NOVEMBER);
        // The renewal on 1 December moves the plan's window and the booking's.
        account.roll(DECEMBER, JANUARY);
        Object.assign(booking, { currentPeriodStart: DECEMBER, currentPeriodEnd: JANUARY });
        await account.charge(DECEMBER);

        const next = account.ledger.rows.filter(
            (row) => row.sourceRef === booking.id && row.periodStart >= DECEMBER,
        );
        assert.equal(next.length, 1, 'the journal charged the booking’s next period');
        // An invoice of that charge covers its period: from its start to its end.
        assert.deepEqual(asked[0].periods, [
            { from: next[0].periodStart, until: next[0].periodEnd },
        ]);
        assert.deepEqual(asked[0].periods, [{ from: DECEMBER, until: JANUARY }]);
    });

    test('an offer taken now states the rate of the rest of the booking’s period, which it is charged for', async (t) => {
        const { list, asked } = aList(t, {
            subscribers: await subscribersWith(),
            retirement: false,
        });

        const row = await list();

        assert.deepEqual(row.offer.tax, STANDARD_19);
        assert.deepEqual(row.offer.blockers, []);
        assert.equal(row.offer.dueGross, null);
        assert.deepEqual(asked[0].periods, [{ from: NOW, until: DECEMBER }]);
    });

    test('one that takes something away states the rate of its first period from the day it takes effect', async (t) => {
        const { list } = aList(t, {
            subscribers: await subscribersWith(),
            retirement: false,
            offer: offerOf('takes-something-away'),
        });

        assert.deepEqual((await list()).offer.tax, STANDARD_16);
    });

    test('undoing a cancellation that credits an ending add-on states the rate of the rest of the period', async (t) => {
        const { list } = aList(t, {
            subscribers: await subscribersWith(),
            retirement: false,
            offer: null,
            canceled: DECEMBER,
            reactivation: ENDS_DMS,
        });

        const row = await list();

        assert.deepEqual(row.reactivation.tax, STANDARD_19);
        assert.deepEqual(row.reactivation.blockers, []);
    });

    // The booking was paid to 1 November and its renewal has not come: its
    // period now is the November the renewal opens, as where it came on time.
    const RENEWAL_TO_COME = {
        subscription: { currentPeriodStart: OCTOBER, currentPeriodEnd: NOVEMBER },
        booking: { startedAt: OCTOBER, currentPeriodStart: OCTOBER, currentPeriodEnd: NOVEMBER },
    };
    for (const [confirmation, options, period] of [
        ['the early switch', { offer: null }, { from: DECEMBER, until: JANUARY }],
        ['an offer taken now', { retirement: false }, { from: NOW, until: DECEMBER }],
        [
            'undoing a cancellation that credits an ending add-on',
            { retirement: false, offer: null, canceled: DECEMBER, reactivation: ENDS_DMS },
            { from: NOW, until: DECEMBER },
        ],
    ]) {
        test(`${confirmation} is asked for the same period where the renewal is still to come`, async (t) => {
            const { list, asked } = aList(t, {
                subscribers: await subscribersWith(),
                ...RENEWAL_TO_COME,
                ...options,
            });

            await list();

            assert.deepEqual(asked[0].periods, [period]);
        });
    }

    test('a row that says nothing of a cancellation is read as one without', async (t) => {
        const { subscription, booking } = RENEWAL_TO_COME;
        const { list, asked } = aList(t, {
            subscribers: await subscribersWith(),
            retirement: false,
            subscription,
            booking: { ...booking, canceledAt: undefined, canceledEffectiveAt: undefined },
        });

        assert.deepEqual((await list()).offer.tax, STANDARD_19);
        assert.deepEqual(asked[0].periods, [{ from: NOW, until: DECEMBER }]);
    });

    test('the whole list reads the subscriber once', async (t) => {
        const { list, asked } = aList(t, { subscribers: await subscribersWith() });

        await list();

        assert.equal(asked.length, 1);
        assert.equal(asked[0].periods.length, 2, 'the switch and the offer');
    });
});

// Where the booking's period ends on 30 November beside a plan billed on the
// 31st, or on 1 December in Berlin where the installation counts in UTC, a
// period opened afresh from that end would end on 30 December, at 19 %; the
// journal charges the booking's next period to 31 December, at 16 %.
const BILLED_ON_THE_31ST = {
    subscription: {
        currentPeriodStart: utc('2026-10-31'),
        currentPeriodEnd: NOVEMBER_30,
        billingAnchorDay: 31,
    },
    booking: {
        startedAt: utc('2026-10-31'),
        currentPeriodStart: utc('2026-10-31'),
        currentPeriodEnd: NOVEMBER_30,
    },
};
const COUNTED_IN_BERLIN = {
    subscription: {
        currentPeriodStart: berlin('2026-11-01'),
        currentPeriodEnd: berlin('2026-12-01'),
        billingAnchorDay: 1,
        billingTimeZone: 'Europe/Berlin',
    },
    booking: {
        startedAt: berlin('2026-11-01'),
        currentPeriodStart: berlin('2026-11-01'),
        currentPeriodEnd: berlin('2026-12-01'),
    },
};

/**
 * The period the journal charges a booking of `calendar` for once its period
 * is over: the windows the renewals open at its end, as the application's
 * jobs run them, and the charge derived for the booking's.
 */
async function periodChargedNext({ subscription, booking }) {
    const start = subscription.currentPeriodStart;
    const end = subscription.currentPeriodEnd;
    const account = anAccount({ subscription: { startedAt: start, ...subscription } });
    await account.contract({
        effectiveFrom: start,
        lineItems: [
            line('plan', 'STANDARD', 49),
            line('bundle', 'REPORTS', 9.9, { sourceVersionId: 'bv-1' }),
        ],
    });
    const booked = account.book({ bundleVersionId: 'bv-1', createdAt: start, ...booking });
    await account.charge(start);
    Object.assign(
        booked,
        computeNextBundlePeriod(booked, { ...account.subscription, endsAt: null }, end),
    );
    Object.assign(account.subscription, computeNextPeriod(account.subscription, end));
    await account.charge(end);
    const next = account.ledger.rows.filter(
        (row) => row.sourceRef === booked.id && row.periodStart.getTime() === end.getTime(),
    );
    assert.equal(next.length, 1, 'the journal charged the booking’s next period');
    return { from: next[0].periodStart, until: next[0].periodEnd };
}

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('a confirmation first invoiced for the booking’s next period states the rate of that period', () => {
    for (const [confirmation, part, options] of [
        ['the early switch', 'retirementSwitch', { offer: null }],
        [
            'an offer that takes something away',
            'offer',
            { retirement: false, offer: offerOf('takes-something-away', NOVEMBER_30) },
        ],
        [
            'undoing a cancellation that credits nothing',
            'reactivation',
            { retirement: false, offer: null, canceled: NOVEMBER_30 },
        ],
    ]) {
        test(`${confirmation}, beside a plan billed on the 31st`, async (t) => {
            const { list, asked } = aList(t, {
                subscribers: await subscribersWith(aRateCutAfter('2026-12-30')),
                ...BILLED_ON_THE_31ST,
                ...options,
            });

            const row = await list();

            assert.deepEqual(asked[0].periods, [await periodChargedNext(BILLED_ON_THE_31ST)]);
            assert.deepEqual(row[part].tax, STANDARD_16);
        });
    }

    // The booking is paid to 1 December, and the plan moved to the 16th since: its
    // next period is the short one to 16 December, over before the rate is cut.
    // @requirement SC-BUN-104 — Where a plan's billing day moves, its add-on pays each day once
    for (const [recorded, billingAnchorDay] of [
        ['recorded', 16],
        ['read from its window', null],
    ]) {
        test(`the early switch, beside a plan that moved to another day, ${recorded}`, async (t) => {
            const { list, asked } = aList(t, {
                subscribers: await subscribersWith(),
                subscription: {
                    billingCycle: 'YEARLY',
                    currentPeriodStart: utc('2026-11-16'),
                    currentPeriodEnd: utc('2027-11-16'),
                    billingAnchorDay,
                },
                offer: null,
            });

            const row = await list();

            assert.deepEqual(asked[0].periods, [{ from: DECEMBER, until: utc('2026-12-16') }]);
            assert.deepEqual(row.retirementSwitch.tax, STANDARD_19);
        });
    }

    test('the early switch, beside a plan counted in Berlin where the installation counts in UTC', async (t) => {
        const { list, asked } = aList(t, {
            subscribers: await subscribersWith(aRateCutAfter('2026-12-30')),
            ...COUNTED_IN_BERLIN,
            offer: null,
        });

        const row = await list();

        assert.deepEqual(asked[0].periods, [await periodChargedNext(COUNTED_IN_BERLIN)]);
        assert.deepEqual(row.retirementSwitch.tax, STANDARD_16);
    });
});

// @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
describe('a confirmation that ends in a contract names the refusal it would meet', () => {
    for (const [subscriber, details, refusal] of [
        ['the adapter cannot treat', { country: 'FR' }, async () => unsupportedTaxCase()],
        [
            'whose invoice address has gaps',
            { city: null },
            () => incompleteAddressRefusal(['city']),
        ],
    ]) {
        test(`for a subscriber ${subscriber}: the switch, the offer and the undoing`, async (t) => {
            const subscribers = await subscribersWith(aRateCutAfter('2026-12-16'), details);
            const running = await aList(t, { subscribers }).list();
            t.mock.timers.reset();
            // A booking cancelled to end by the retirement's date is not moved by it.
            const cancelled = await aList(t, {
                subscribers,
                retirement: false,
                offer: null,
                canceled: DECEMBER,
                reactivation: ENDS_DMS,
            }).list();

            const expected = [(await refusal()).getResponse()];
            assert.deepEqual(running.retirementSwitch.blockers, expected);
            assert.deepEqual(running.offer.blockers, expected);
            assert.deepEqual(cancelled.reactivation.blockers, expected);
        });
    }

    test('an offer taken now in a trial ends in no contract: the refusal is stated and blocks nothing', async (t) => {
        const { list } = aList(t, {
            subscribers: await subscribersWith(aRateCutAfter('2026-12-16'), { country: 'FR' }),
            retirement: false,
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
        });

        const row = await list();

        assert.equal(row.offer.tax.refusal, 'A consumer outside Germany is not supported.');
        assert.deepEqual(row.offer.blockers, []);
    });

    test('in a trial with a contract concluded that has not begun, both an offer and the undoing end in it: the refusal blocks them', async (t) => {
        const world = {
            subscribers: await subscribersWith(aRateCutAfter('2026-12-16'), { country: 'FR' }),
            retirement: false,
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            contractAhead: { id: 'contract-1', effectiveFrom: DECEMBER },
        };
        const offered = await aList(t, world).list();
        t.mock.timers.reset();
        const cancelled = await aList(t, {
            ...world,
            offer: null,
            canceled: DECEMBER,
            reactivation: ENDS_DMS,
        }).list();

        const codes = (part) => part.blockers.map((blocker) => blocker.code);
        assert.deepEqual(codes(offered.offer), ['TAX_TREATMENT_NOT_SUPPORTED']);
        assert.deepEqual(codes(cancelled.reactivation), ['TAX_TREATMENT_NOT_SUPPORTED']);
    });

    test('each tenant reads the tax of its own subscriber, never another’s', async (t) => {
        const subscribers = await subscribersWith();
        const ofT1 = await aList(t, { subscribers, tenantId: 't1', retirement: false }).list();
        t.mock.timers.reset();
        const theirs = aList(t, { subscribers, tenantId: 't2', retirement: false });
        const ofT2 = await theirs.list();

        assert.deepEqual(ofT1.offer.tax, STANDARD_19);
        assert.equal(ofT2.offer.tax.basis, 'undecided');
        assert.equal(ofT2.offer.blockers[0].code, 'TAX_TREATMENT_NOT_SUPPORTED');
        assert.deepEqual(
            theirs.asked.map((one) => one.subject),
            [{ tenantId: 't2' }],
        );
    });
});

describe('where no tax can be stated, the list still answers', () => {
    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails leaves each confirmation without its tax, and logs it', async (t) => {
        const failing = {
            ...aRateCutAfter('2026-12-16'),
            decide() {
                throw new Error('rate table unreadable');
            },
        };
        const logged = t.mock.method(Logger.prototype, 'error', () => {});
        const { list } = aList(t, { subscribers: await subscribersWith(failing) });

        const row = await list();

        assert.notEqual(row.retirementSwitch, null);
        assert.notEqual(row.offer, null);
        for (const part of [row.retirementSwitch, row.offer]) {
            for (const field of ['tax', 'blockers', 'dueGross']) {
                assert.equal(field in part, false, field);
            }
        }
        assert.equal(logged.mock.callCount(), 2);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('without a subscriber service, nothing is stated', async (t) => {
        const row = await aList(t, { subscribers: null }).list();

        assert.notEqual(row.offer, null);
        assert.equal('tax' in row.offer, false);
        assert.equal('tax' in row.retirementSwitch, false);
    });
});
