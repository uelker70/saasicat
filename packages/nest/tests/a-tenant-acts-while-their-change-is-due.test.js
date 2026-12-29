// A tenant who changes the plan, cancels or ends at once while a change they
// scheduled is due and not made yet has it made first, by the path of the run
// and for that tenant alone. What they asked for is then decided on the
// subscription it leaves, or refused as changed where the page showed
// something else. A change that cannot be made is recorded as the run records
// it and stands in nobody's way. What each case costs over the months is in
// `an-action-beside-a-change-that-is-made-late.test.js`.
//
// The tenant is on STANDARD at 49 a month from November 2026, with the change
// to 490 a year due on 1 December, and acts on the tenth. The renewal job has
// opened December by then; no run has come.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, test } from 'node:test';

import { Logger, UnprocessableEntityException } from '@nestjs/common';

import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { END_AT_ONCE, aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { utc } from './helpers/charge-journal.js';
import { refusedWith } from './helpers/covered-add-ons.js';
import { SOLD, chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const SCHEDULED_ON = new Date('2026-11-10T09:00:00.000Z');
const DUE = utc('2026-12-01');
const THE_TENTH = new Date('2026-12-10T09:00:00.000Z');
const after = (moment, ms) => new Date(moment.getTime() + ms);

/**
 * That tenant at `now`. `change` is what it scheduled, `renewedAt` when the
 * renewal job came, null where it did not.
 */
async function withAChangeDue(
    t,
    { now = THE_TENTH, change = ['STANDARD', 'YEARLY'], renewedAt = DUE, ...options } = {},
) {
    const asked = [];
    const tenant = await aTenantChangingItsPlan(t, {
        planVersionId: 'pv-standard',
        heals: true,
        onSale: SOLD,
        ...options,
        names(found, at) {
            asked.push(at);
            return options.names?.(found, at) ?? found;
        },
    });
    tenant.at(SCHEDULED_ON);
    const { immediate } = await tenant.change(...change);
    assert.equal(immediate, false, 'premise: the change is scheduled');
    if (renewedAt) {
        tenant.at(renewedAt);
        await tenant.account.renew(renewedAt);
    }
    tenant.at(now);
    asked.length = 0;
    // `asked`: when the port was asked what is due.
    return { ...tenant, asked, subscription: tenant.account.subscription };
}

const theYearOf = ({ plan, billingCycle, currentPeriodStart, currentPeriodEnd, pendingPlan }) => [
    `${plan} ${billingCycle}`,
    currentPeriodStart,
    currentPeriodEnd,
    pendingPlan,
];
const THE_YEAR_FROM_ITS_DATE = ['STANDARD YEARLY', DUE, utc('2027-12-01'), null];
const theRunRecorded = ({ audited }) =>
    audited.map(({ actor, action, tenantId }) => [actor.context, action, tenantId]);
const ONE_FAILURE = [['scheduled-plan-changes', 'SCHEDULED_PLAN_CHANGE_FAILED', 't1']];
/** Has the contracts of an account owe `days` of notice; they are written with 14. */
const oweNotice = (days) => (account) => {
    for (const contract of account.contracts.byId.values()) contract.cancellationNoticeDays = days;
};
/** Has the clock move on by a few milliseconds with every list of `contracts` read. */
function theClockMovesOn(t, contracts) {
    const list = contracts.list.bind(contracts);
    contracts.list = (...args) => {
        t.mock.timers.tick(3);
        return list(...args);
    };
}

/** Why a change cannot be made: what the contract or the store answers, and what a choice is refused with. */
const REASONS = [
    [
        'its contract is refused',
        'contract',
        () => new UnprocessableEntityException({ code: 'SUBSCRIBER_INCOMPLETE' }),
        'SUBSCRIBER_INCOMPLETE',
    ],
    [
        'the store is down',
        'change',
        () => new Error('connection reset'),
        'PLAN_CHANGE_CONTRACT_NOT_WRITTEN',
    ],
];

/** The bypass frame of a database with row-level security, and whether the caller is in it. */
function aBypass() {
    const frame = new AsyncLocalStorage();
    return {
        port: { runWithBypass: (work) => frame.run(true, work) },
        isOpen: () => frame.getStore() === true,
    };
}

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a change of plan while the one before it is due', () => {
    test('the due one is made from its date, and the page is asked again', async (t) => {
        const tenant = await withAChangeDue(t);

        await assert.rejects(tenant.change('ECO'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(theYearOf(tenant.subscription), THE_YEAR_FROM_ITS_DATE);
        assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 490 });
        assert.deepEqual(tenant.audited, []);

        const { immediate, pendingEffectiveAt } = await tenant.change('ECO');
        assert.deepEqual([immediate, pendingEffectiveAt], [false, utc('2027-12-01')]);
        assert.equal(tenant.asked.length, 1, 'nothing is due the second time');
    });

    for (const [why, place, error, code] of REASONS) {
        test(`where ${why}, the plan asked for is refused, and what waited waits on`, async (t) => {
            const tenant = await withAChangeDue(t);
            assert.deepEqual(chargedFor(tenant.account), { plan: 49 }, 'premise: December waits');
            tenant.failAt(place, error());

            await assert.rejects(tenant.change('ECO'), refusedWith(code));

            assert.deepEqual(theRunRecorded(tenant), ONE_FAILURE);
            assert.equal(tenant.subscription.pendingPlan, 'STANDARD', 'the change is still due');
            assert.deepEqual(chargedFor(tenant.account), { plan: 49 });
        });
    }

    test('two tabs at the same moment make it once, and both are asked again', async (t) => {
        const tenant = await withAChangeDue(t);

        const answers = await Promise.allSettled([tenant.change('ECO'), tenant.change('BUSINESS')]);

        assert.deepEqual(
            answers.map(({ reason }) => reason?.response?.code),
            ['SUBSCRIPTION_CHANGED', 'SUBSCRIPTION_CHANGED'],
        );
        assert.equal(tenant.changesWritten.length, 1);
        assert.deepEqual(theYearOf(tenant.subscription), THE_YEAR_FROM_ITS_DATE);
        assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 490 });
    });

    test('the run at the same moment makes it once, and the page is asked again', async (t) => {
        const tenant = await withAChangeDue(t);

        const [, answer] = await Promise.allSettled([tenant.run(THE_TENTH), tenant.change('ECO')]);

        assert.equal(answer.reason?.response?.code, 'SUBSCRIPTION_CHANGED');
        assert.equal(tenant.changesWritten.length, 1);
        assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 490 });
    });

    test('only the change of this tenant is made, asked for in the bypass and written outside it', async (t) => {
        const bypass = aBypass();
        const frames = [];
        const ofAnother = (found) => [
            {
                ...found[0],
                tenantId: 't2',
                pendingPlan: 'BUSINESS',
                pendingBillingCycle: 'MONTHLY',
            },
        ];
        const tenant = await withAChangeDue(t, {
            rlsBypass: bypass.port,
            names(found) {
                frames.push(['asks', bypass.isOpen()]);
                return found.length > 0 ? [...ofAnother(found), ...found] : found;
            },
        });
        tenant.whileItWrites(() => frames.push(['writes', bypass.isOpen()]));

        await assert.rejects(tenant.change('ECO'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(frames, [
            ['asks', true],
            ['writes', false],
        ]);
        assert.deepEqual(
            tenant.changesWritten.map(({ planId, cycle }) => [planId, cycle]),
            [['STANDARD', 'YEARLY']],
        );
    });

    test('a change of another tenant alone is left as it is', async (t) => {
        const tenant = await withAChangeDue(t, {
            names: (found) => found.map((one) => ({ ...one, tenantId: 't2' })),
        });

        const { pendingEffectiveAt } = await tenant.change('ECO');

        assert.deepEqual(pendingEffectiveAt, utc('2027-01-01'));
        assert.deepEqual([tenant.changesWritten, tenant.audited], [[], []]);
    });

    test('one the query port does not name yet is left as it is', async (t) => {
        const tenant = await withAChangeDue(t, { names: () => [] });

        const { pendingEffectiveAt } = await tenant.change('ECO');

        assert.deepEqual(pendingEffectiveAt, utc('2027-01-01'));
        assert.equal(tenant.asked.length, 1);
        assert.deepEqual([tenant.changesWritten, tenant.audited], [[], []]);
    });

    test('while the query port cannot be read, another plan is refused, and they can still leave', async (t) => {
        const tenant = await withAChangeDue(t, {
            names: () => {
                throw new Error('connection reset');
            },
        });

        await assert.rejects(tenant.change('ECO'), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));
        assert.deepEqual(tenant.changesWritten, []);
        assert.deepEqual(tenant.subscription.pendingEffectiveAt, DUE, 'the change stays due');
        assert.ok((await tenant.cancels()).canceledEffectiveAt);
    });

    test('at its very moment it is due; a millisecond before, nothing is asked', async (t) => {
        const early = await withAChangeDue(t, { now: after(DUE, -1), renewedAt: null });
        const { pendingEffectiveAt } = await early.change('ECO');
        assert.deepEqual([pendingEffectiveAt, early.asked], [DUE, []]);

        t.mock.timers.reset();
        const due = await withAChangeDue(t, { now: DUE });
        await assert.rejects(due.change('ECO'), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.deepEqual(theYearOf(due.subscription), THE_YEAR_FROM_ITS_DATE);
    });

    test('without the run that makes them, it is replaced, and the account waits for nothing', async (t) => {
        const tenant = await withAChangeDue(t, { scheduledChangesAreMade: false });
        assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 49 }, 'December does not wait');

        const { pendingEffectiveAt } = await tenant.change('ECO');

        assert.deepEqual(pendingEffectiveAt, utc('2027-01-01'));
        assert.deepEqual([tenant.changesWritten, tenant.asked], [[], []]);
    });
});

// @requirement SC-CANC-040 — A cancellation lands by the subscription it finds when it is written
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a cancellation while a change is due', () => {
    test('the due one is made, and the day the account shows is the one it lands on', async (t) => {
        const tenant = await withAChangeDue(t);
        const shown = await tenant.wouldCancelTo();
        assert.deepEqual(shown, utc('2027-12-01'));
        assert.deepEqual(tenant.changesWritten, [], 'premise: showing it makes nothing');

        const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

        assert.deepEqual(canceledEffectiveAt, shown);
        assert.deepEqual(theYearOf(tenant.subscription), THE_YEAR_FROM_ITS_DATE);
    });

    test('a page drawn before its date is refused with the day that applies', async (t) => {
        const tenant = await withAChangeDue(t);

        await assert.rejects(tenant.cancels('2027-01-01T00:00:00.000Z'), (error) => {
            assert.equal(error.response.code, 'CANCELLATION_TERMS_CHANGED');
            assert.deepEqual(error.response.effectiveAt, utc('2027-12-01'));
            return true;
        });
        assert.deepEqual(theYearOf(tenant.subscription), THE_YEAR_FROM_ITS_DATE);
        assert.equal(tenant.subscription.canceledAt, null);

        const { canceledEffectiveAt } = await tenant.cancels('2027-12-01T00:00:00.000Z');
        assert.deepEqual(canceledEffectiveAt, utc('2027-12-01'));
    });

    test('where the page showed the day it lands on after the change too, it goes through at once', async (t) => {
        const tenant = await withAChangeDue(t, {
            planVersionId: 'pv-business',
            change: ['STANDARD', 'MONTHLY'],
        });

        const { canceledEffectiveAt } = await tenant.cancels('2027-01-01T00:00:00.000Z');

        assert.deepEqual(canceledEffectiveAt, utc('2027-01-01'));
        assert.equal(tenant.subscription.plan, 'STANDARD');
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 });
    });

    test('one that names no day is never refused', async (t) => {
        const tenant = await withAChangeDue(t);

        const { canceledEffectiveAt } = await tenant.cancels();

        assert.deepEqual(canceledEffectiveAt, utc('2027-12-01'));
    });

    for (const [why, place, error] of REASONS) {
        test(`where ${why}, it lands on that day all the same`, async (t) => {
            const tenant = await withAChangeDue(t);
            const shown = await tenant.wouldCancelTo();
            tenant.failAt(place, error());

            const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

            assert.deepEqual(canceledEffectiveAt, utc('2027-12-01'));
            assert.equal(tenant.subscription.billingCycle, 'MONTHLY', 'premise: it was not made');
            assert.deepEqual(theRunRecorded(tenant), ONE_FAILURE);
        });
    }

    // The contracts name no notice and the file 60 days since, which on
    // 20 December would put the end on 1 March.
    for (const [what, addOns, acts] of [
        ['cancelled', [WAREHOUSE], (tenant) => tenant.endsAddOn(WAREHOUSE)],
        ['booked', [], (tenant) => tenant.booksPastWhatIsDue(WAREHOUSE)],
    ]) {
        // @requirement SC-CANC-048 — A cancellation is judged by the notice period the subscriber agreed to
        test(`with an add-on ${what} since its date, it owes the notice of the contract the change leaves`, async (t) => {
            const tenant = await withAChangeDue(t, {
                planVersionId: 'pv-business',
                change: ['STANDARD', 'MONTHLY'],
                addOns,
                noticeInTheFile: { monthly: 60, yearly: 60 },
                now: new Date('2026-12-05T09:00:00.000Z'),
            });
            await acts(tenant);
            const now = new Date('2026-12-20T09:00:00.000Z');
            tenant.at(now);
            theClockMovesOn(t, tenant.account.contracts);

            const { canceledEffectiveAt } = await tenant.cancels('2027-01-01T00:00:00.000Z');

            assert.deepEqual(canceledEffectiveAt, utc('2027-01-01'));
            const { effectiveFrom, lineItems } = await tenant.contractAt(new Date());
            assert.equal(lineItems[0].sourceKey, 'STANDARD', 'premise: the change is made');
            assert.ok(effectiveFrom > now, 'premise: its contract begins after the request');
        });
    }

    // On the 25th, too late for 1 January with fourteen days of notice.
    for (const [what, before, agreed, endsOn] of [
        ['less than the contract it leaves names', 14, 0, '2027-01-01'],
        ['more than that', 0, 14, '2027-02-01'],
    ]) {
        // @requirement SC-CANC-048 — A cancellation is judged by the notice period the subscriber agreed to
        test(`having agreed to ${what} as they scheduled it, it owes that`, async (t) => {
            const tenant = await withAChangeDue(t, {
                planVersionId: 'pv-business',
                change: ['STANDARD', 'MONTHLY'],
                prepare: oweNotice(before),
                timeZone: 'UTC',
                agreedNotice: { monthly: agreed, yearly: agreed },
                now: new Date('2026-12-25T09:00:00.000Z'),
            });
            const shown = await tenant.wouldCancelTo();
            assert.deepEqual(shown, utc(endsOn));

            const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

            assert.deepEqual(canceledEffectiveAt, utc(endsOn));
            const { cancellationNoticeDays } = await tenant.contractAt(new Date());
            assert.equal(cancellationNoticeDays, agreed, 'the contract it leaves records it');
        });
    }

    test('two at the same moment declare one cancellation after one change', async (t) => {
        const tenant = await withAChangeDue(t);

        const [first, second] = await Promise.all([tenant.cancels(), tenant.cancels()]);

        assert.deepEqual(first.canceledEffectiveAt, utc('2027-12-01'));
        assert.deepEqual(second.canceledEffectiveAt, utc('2027-12-01'));
        assert.deepEqual(
            [first.alreadyCanceled, second.alreadyCanceled].filter(Boolean),
            [true],
            'one of them is told it was cancelled already',
        );
        assert.equal(tenant.changesWritten.length, 1);
    });

    test('one the port does not name yet, or that nothing ever makes', async (t) => {
        const unnamed = await withAChangeDue(t, { names: () => [] });
        assert.deepEqual(await unnamed.wouldCancelTo(), utc('2027-12-01'));
        assert.deepEqual((await unnamed.cancels()).canceledEffectiveAt, utc('2027-12-01'));

        t.mock.timers.reset();
        const neverMade = await withAChangeDue(t, { scheduledChangesAreMade: false });
        assert.deepEqual(await neverMade.wouldCancelTo(), utc('2027-01-01'));
        assert.deepEqual((await neverMade.cancels()).canceledEffectiveAt, utc('2027-01-01'));
        assert.deepEqual([unnamed.changesWritten, neverMade.changesWritten], [[], []]);
    });

    test('one the port describes otherwise is recorded, and it lands on the day shown', async (t) => {
        const tenant = await withAChangeDue(t, {
            names: (found) => found.map((due) => ({ ...due, pendingBillingCycle: null })),
        });
        const shown = await tenant.wouldCancelTo();
        assert.deepEqual(shown, utc('2027-12-01'));

        const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

        assert.deepEqual(canceledEffectiveAt, utc('2027-12-01'));
        assert.deepEqual(theRunRecorded(tenant), ONE_FAILURE);
        assert.deepEqual(tenant.changesWritten, []);
    });

    test('in the last millisecond of a period, it lands at its end, whatever time it is once the change is made', async (t) => {
        const tenant = await withAChangeDue(t, {
            planVersionId: 'pv-business',
            change: ['STANDARD', 'MONTHLY'],
            prepare: oweNotice(0),
            timeZone: 'UTC',
            agreedNotice: { monthly: 0, yearly: 0 },
            now: after(utc('2027-01-01'), -1),
        });
        theClockMovesOn(t, tenant.account.contracts);
        const shown = utc('2027-01-01');

        const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

        assert.ok(new Date() > shown, 'premise: the year is over by now');
        assert.equal(tenant.subscription.plan, 'STANDARD', 'premise: the change is made');
        assert.deepEqual(canceledEffectiveAt, shown);
    });

    // On BUSINESS until 1 December and on STANDARD from then on, both by the
    // month, with fourteen days of notice: on the twentieth they are too late
    // for 1 January, unless the version they are on is being retired.
    for (const [which, retired, endsOn] of [
        ['the version it leaves is retired: it owes its notice', 'pv-business', '2027-02-01'],
        ['the version it brings is retired: it owes none', 'pv-standard', '2027-01-01'],
    ]) {
        // @requirement SC-CANC-023 — A plan retirement lets a subscription cancel without notice until it takes effect
        test(`where ${which}`, async (t) => {
            const tenant = await withAChangeDue(t, {
                planVersionId: 'pv-business',
                change: ['STANDARD', 'MONTHLY'],
                now: new Date('2026-12-20T09:00:00.000Z'),
                // Has the file name the fourteen days they agree to.
                timeZone: 'UTC',
                retirements: {
                    pendingFor: async ({ planVersion }) =>
                        planVersion?.id === retired ? { effectiveAt: '2027-06-01' } : null,
                },
            });
            const shown = await tenant.wouldCancelTo();
            assert.deepEqual(shown, utc(endsOn));

            const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

            assert.deepEqual(canceledEffectiveAt, utc(endsOn));
            assert.equal(tenant.subscription.plan, 'STANDARD');
        });
    }

    test('before its date it lands on it, settles it, and asks nothing', async (t) => {
        const tenant = await withAChangeDue(t, {
            now: after(DUE, -1),
            renewedAt: null,
            prepare: oweNotice(0),
        });

        assert.deepEqual((await tenant.cancels()).canceledEffectiveAt, DUE);
        assert.deepEqual(tenant.asked, []);
        await tenant.run(THE_TENTH);
        assert.deepEqual(tenant.changesWritten, []);
    });

    test('in a trial, whose change its conversion makes, it asks nothing', async (t) => {
        const tenant = await withAChangeDue(t, { renewedAt: null });
        const trialEndsAt = utc('2026-12-20');
        Object.assign(tenant.subscription, { status: 'TRIAL', trialEndsAt });

        assert.deepEqual((await tenant.cancels()).canceledEffectiveAt, trialEndsAt);
        assert.deepEqual([tenant.asked, tenant.changesWritten], [[], []]);
    });
});

// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('a cancellation on the last day of the period a change follows', () => {
    const AT_TEN = '10:00:00.000Z';
    const TERM_ENDS = new Date(`2026-12-01T${AT_TEN}`);
    const cancelledAt = (t, now, noticeDays = 0) =>
        withAChangeDue(t, {
            prepare: oweNotice(noticeDays),
            startedAt: new Date(`2026-11-01T${AT_TEN}`),
            renewedAt: null,
            now: new Date(now),
        });

    for (const [when, now] of [
        ['at the hour the period ends', `2026-12-01T${AT_TEN}`],
        ['two hours after it', '2026-12-01T12:00:00.000Z'],
        ['in its last millisecond', '2026-12-01T23:59:59.999Z'],
    ]) {
        test(`${when}, it lands at the end of the period, and the change is never made`, async (t) => {
            const tenant = await cancelledAt(t, now);

            const { canceledEffectiveAt } = await tenant.cancels(TERM_ENDS.toISOString());

            assert.deepEqual(canceledEffectiveAt, TERM_ENDS);
            await tenant.run(THE_TENTH);
            await tenant.account.charge(THE_TENTH);
            assert.deepEqual(tenant.changesWritten, []);
            assert.deepEqual(chargedFor(tenant.account), { plan: 49 });
        });
    }

    for (const [when, now, noticeDays] of [
        ['on the day after', '2026-12-02T00:00:00.000Z', 0],
        ['on that day, owing a day of notice', '2026-12-01T12:00:00.000Z', 1],
    ]) {
        test(`${when}, it lands at the end of the year the change began`, async (t) => {
            const tenant = await cancelledAt(t, now, noticeDays);

            await assert.rejects(
                tenant.cancels(TERM_ENDS.toISOString()),
                refusedWith('CANCELLATION_TERMS_CHANGED'),
            );
            const { canceledEffectiveAt } = await tenant.cancels();

            assert.deepEqual(canceledEffectiveAt, new Date(`2027-12-01T${AT_TEN}`));
            assert.deepEqual(chargedFor(tenant.account), { plan: 49 + 490 });
        });
    }
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an end at once while a change is due', () => {
    const CONFIRMED = { by: 'web:admin@t1.example:tenant-self-service' };

    /** On BUSINESS at 99 with Warehouse at 3, moving to STANDARD at 49, beside which it costs 5. */
    async function toldOfAWithdrawal(t, options = {}) {
        const tenant = await withAChangeDue(t, {
            planVersionId: 'pv-business',
            change: ['STANDARD', 'MONTHLY'],
            addOns: [WAREHOUSE],
            ...options,
        });
        const { account, endsAtOnce } = tenant;
        const [warehouse] = account.bookings;
        const withdraws = (id, featureKey, lines) => {
            account.toldOfWithdrawal({
                id,
                featureKey,
                effectiveFrom: DUE,
                announcedAt: SCHEDULED_ON,
                liftedFrom: null,
                liftedAt: null,
            });
            Object.assign(account.told.at(-1).content, { tenantId: 't1', lines });
        };
        withdraws('fw-export', 'EXPORT', [{ subscriptionBundleId: null }]);
        withdraws('fw-warehouse', 'WAREHOUSE', [{ subscriptionBundleId: warehouse.id }]);
        const [withdrawalId, bookingId] =
            options.ends === 'the add-on' ? ['fw-warehouse', warehouse.id] : ['fw-export', null];
        const asks = () => endsAtOnce.preview('t1', withdrawalId, bookingId, new Date());
        return {
            ...tenant,
            warehouse,
            creditShown: async () => (await asks()).creditNet,
            openPeriodsShown: async () => (await asks()).openPeriods,
            stepStillDueShown: async () => (await asks()).stepStillDue,
            endsIt: () => endsAtOnce.end('t1', withdrawalId, bookingId, new Date(), CONFIRMED),
            credited: () =>
                account.ledger.rows
                    .filter(({ origin }) => origin === 'credit')
                    .reduce((sum, { amountNet }) => sum + Math.round(amountNet * 100), 0) / 100,
            endsRecorded: () => account.told.filter(({ kind }) => kind === 'ended-at-once').length,
        };
    }

    // The change is due from the 1st, and neither end settles it, so the account
    // waits: of December nothing is charged yet, and nothing would be given back.
    // Once it is made, 22 of 31 days of 49 and 5 are.
    for (const [ends, shownAfter] of [
        ['the subscription', 34.77 + 3.55],
        ['the add-on', 3.55],
    ]) {
        test(`${ends} ends once the change is made and the credit shown is the one booked`, async (t) => {
            const tenant = await toldOfAWithdrawal(t, { ends });
            assert.equal(await tenant.creditShown(), 0);

            await assert.rejects(tenant.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
            assert.equal(tenant.subscription.plan, 'STANDARD');
            assert.equal(tenant.subscription.canceledAt, null);
            assert.equal(tenant.warehouse.canceledAt, null);
            assert.equal(tenant.endsRecorded(), 0, 'nothing says it ended');

            const shown = await tenant.creditShown();
            const { creditNet } = await tenant.endsIt();
            const expected = Number(shownAfter.toFixed(2));
            assert.deepEqual(
                [shown, creditNet, tenant.credited()],
                [expected, expected, -expected],
            );
        });
    }

    for (const [why, place, error] of REASONS) {
        // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
        test(`where ${why}, the subscription ends all the same, and nothing uncharged is credited`, async (t) => {
            const tenant = await toldOfAWithdrawal(t);
            tenant.failAt(place, error());

            const shown = await tenant.creditShown();
            const { creditNet } = await tenant.endsIt();

            assert.deepEqual([shown, creditNet, tenant.credited()], [0, 0, 0]);
            assert.deepEqual(tenant.subscription.canceledEffectiveAt, THE_TENTH);
            assert.deepEqual(theRunRecorded(tenant), ONE_FAILURE);
        });
    }

    const SINCE_DUE = {
        since: DUE.toISOString(),
        sinceDays: { until: '2026-11-30', from: '2026-12-01' },
    };

    test('the run that makes it after the end charges the days between them, and the question before the end says since when', async (t) => {
        const tenant = await toldOfAWithdrawal(t);
        const [[, place, error]] = REASONS;
        tenant.failAt(place, error());
        assert.equal(await tenant.openPeriodsShown(), null);
        assert.deepEqual(await tenant.stepStillDueShown(), SINCE_DUE);
        const { stepStillDue } = await tenant.endsIt();
        assert.deepEqual(stepStillDue, SINCE_DUE, 'and so does the answer');

        tenant.at(utc('2026-12-11'));
        await tenant.run(new Date());

        // November at 99 and 3, and 9 of 31 days at 49 and 5.
        assert.deepEqual(chargedFor(tenant.account), {
            plan: 99 + 14.23,
            'bv-warehouse': 3 + 1.45,
        });
    });

    // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
    test('where the change was due inside a month already charged, the period the run opens after the end is credited from the end as well', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { addOns: [], heals: true });
        tenant.at(DUE);
        await tenant.account.renew(DUE);
        const theEleventh = utc('2026-12-11');
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: theEleventh });
        tenant.beforeTheLock((_attempt, who) => {
            if (who !== END_AT_ONCE && new Date() < utc('2027-01-05'))
                throw new Error('connection reset');
        });
        const theTwentieth = utc('2026-12-20');
        tenant.at(theTwentieth);
        await endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: DUE }).endsIt();
        for (const day of ['2027-01-05', '2027-01-06']) {
            tenant.at(utc(day));
            await tenant.run(new Date());
            await tenant.account.charge(new Date());
        }

        const { rows } = tenant.account.ledger;
        const credits = rows.filter(({ origin }) => origin === 'credit');
        assert.deepEqual(
            credits.map(({ periodStart, periodEnd }) => [periodStart, periodEnd]),
            [
                [theTwentieth, utc('2027-01-01')],
                [theTwentieth, utc('2027-01-11')],
            ],
        );
        // 12 of 31 days of December at 49, and 22 of the 31 days of the period opened late.
        const { amountNet } = rows.find(({ origin }) => origin === 'planChange');
        assert.deepEqual(
            credits.map((credit) => credit.amountNet),
            [-18.97, -Number(((amountNet * 22) / 31).toFixed(2))],
        );
    });

    // @requirement SC-CANC-043 — A cancellation settles a scheduled change that would begin nothing
    test('a change into the year is settled by the end, which names December at the monthly price and charges it itself', async (t) => {
        const tenant = await toldOfAWithdrawal(t, {
            planVersionId: 'pv-standard',
            change: ['STANDARD', 'YEARLY'],
            addOns: [WAREHOUSE],
        });
        const [[, place, error]] = REASONS;
        tenant.failAt(place, error());
        const { net } = await tenant.openPeriodsShown();
        assert.equal(await tenant.stepStillDueShown(), null);
        const credit = await tenant.creditShown();
        await tenant.endsIt();
        const byTheEnd = chargedFor(tenant.account);

        tenant.at(utc('2026-12-11'));
        await tenant.run(new Date());

        // December at 49 and 5, and 22 of its 31 days back.
        assert.deepEqual([net, credit], [49 + 5, 34.77 + 3.55]);
        // November, and what is left of December.
        assert.deepEqual(byTheEnd, { plan: 63.23, 'bv-warehouse': 6.45 });
        assert.deepEqual(chargedFor(tenant.account), byTheEnd, 'and the run charges nothing');
    });

    test('where no renewal came since the period before it, what trying it charges is asked about again', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { addOns: [WAREHOUSE], heals: true });
        tenant.schedule({
            plan: 'STANDARD',
            cycle: 'YEARLY',
            names: 'pv-standard',
            at: utc('2026-12-10'),
        });
        tenant.beforeTheLock((_attempt, who) => {
            if (who !== END_AT_ONCE) throw new Error('connection reset');
        });
        tenant.at(utc('2026-12-20'));
        const ends = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: DUE });
        const { rows } = tenant.account.ledger;
        const before = rows.length;

        assert.equal((await ends.showsIt()).creditNet, 0);
        await assert.rejects(ends.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
        assert.equal(tenant.account.subscription.canceledAt, null, 'nothing has ended');

        // December at 49 and 5 is charged by now, and 12 of its 31 days come back: 18.97 and 1.94.
        assert.equal((await ends.showsIt()).creditNet, 20.91);
        assert.equal((await ends.endsIt()).creditNet, 20.91);
        const cents = rows
            .slice(before)
            .reduce((sum, { amountNet }) => sum + Math.round(amountNet * 100), 0);
        assert.equal(cents / 100, 33.09);
    });

    test('where it is refused, the add-on ends all the same, and nothing uncharged is credited', async (t) => {
        const tenant = await toldOfAWithdrawal(t, { ends: 'the add-on' });
        const [[, place, error]] = REASONS;
        tenant.failAt(place, error());

        const shown = await tenant.creditShown();
        const { creditNet, stepStillDue } = await tenant.endsIt();

        assert.deepEqual([shown, creditNet, tenant.credited()], [0, 0, 0]);
        assert.deepEqual(stepStillDue, SINCE_DUE);
        assert.deepEqual(tenant.warehouse.canceledEffectiveAt, THE_TENTH);
    });

    test('one the port does not name, or that nothing makes, stands in no end’s way', async (t) => {
        // The account waits for one the port may name later, and for none that no run makes.
        for (const [options, due] of [
            [{ names: () => [] }, SINCE_DUE],
            [{ scheduledChangesAreMade: false }, null],
        ]) {
            t.mock.timers.reset();
            const tenant = await toldOfAWithdrawal(t, options);
            const { stepStillDue } = await tenant.endsIt();
            assert.deepEqual(stepStillDue, due);
            assert.deepEqual(tenant.subscription.canceledEffectiveAt, THE_TENTH);
            assert.deepEqual(tenant.changesWritten, []);
        }
    });

    test('at the very moment of the change the subscription’s end settles it, the add-on’s does not', async (t) => {
        const subscription = await toldOfAWithdrawal(t, { now: DUE });
        await subscription.endsIt();
        assert.deepEqual(subscription.subscription.canceledEffectiveAt, DUE);
        assert.deepEqual(subscription.changesWritten, []);

        t.mock.timers.reset();
        const addOn = await toldOfAWithdrawal(t, { now: DUE, ends: 'the add-on' });
        await assert.rejects(addOn.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
        assert.equal(addOn.subscription.plan, 'STANDARD');
    });
});
