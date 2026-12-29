// The tenant of `a-change-through-its-routes.js` over the nights around the date
// of its scheduled change. Two jobs come each night, 20 minutes apart: the
// application's renewal of what has run out, and the run that makes scheduled
// changes. Which comes first, and how often the run fails, is the `order`.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aTenantChangingItsPlan } from './a-change-through-its-routes.js';
import { discountLine, utc } from './charge-journal.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const FIRST_JOB = 3 * 60 * MINUTE;
const SECOND_JOB = FIRST_JOB + 20 * MINUTE;

/** The orders the two jobs are met in: `fails` is how many nights the run fails. */
export const ORDERS = {
    'the renewal before the run': { first: 'renewal', fails: 0 },
    'the run before the renewal': { first: 'run', fails: 0 },
    'the run before the renewal, failing once': { first: 'run', fails: 1 },
    'the renewal before the run, failing for 35 nights': { first: 'renewal', fails: 35 },
};

/** Orders whose run fails for `nights`, with either job first. */
export const failingFor = (nights) => ({
    [`the renewal before the run, failing for ${nights} nights`]: {
        first: 'renewal',
        fails: nights,
    },
    [`the run before the renewal, failing for ${nights} nights`]: { first: 'run', fails: nights },
});

/** STANDARD is sold for 49 a month and 490 a year, unless a case says otherwise. */
export const SOLD = { ECO: 'pv-eco', STANDARD: 'pv-standard', BUSINESS: 'pv-business' };

const hasRunOut = (account, now) =>
    [account.subscription, ...account.bookings].some(
        ({ currentPeriodEnd }) => currentPeriodEnd !== null && currentPeriodEnd <= now,
    );

const isDue = ({ pendingEffectiveAt }, now) =>
    Boolean(pendingEffectiveAt) && pendingEffectiveAt <= now;

/**
 * That tenant from its start until the night of `until`, with `steps` taken at
 * their moments: `[moment, (tenant) => …]`. What each step answered is in
 * `answers`, in their order. `leavesDueChangesOut: true` is an application
 * whose renewal passes over a subscription while its change is due.
 */
export async function throughTheNights(
    t,
    { tenant: options = {}, steps = [], until, order, leavesDueChangesOut = false },
) {
    const tenant = await aTenantChangingItsPlan(t, {
        planVersionId: 'pv-business',
        heals: true,
        ...options,
        onSale: { ...SOLD, ...options.onSale },
    });
    const { account } = tenant;
    let failuresLeft = order.fails;
    const jobs = {
        async renewal(now) {
            if (leavesDueChangesOut && isDue(account.subscription, now)) return;
            if (hasRunOut(account, now)) await account.renew(now);
        },
        async run(now) {
            if (!isDue(account.subscription, now)) return;
            if (failuresLeft > 0) {
                failuresLeft -= 1;
                tenant.failAt('change', new Error('the store is down'));
            }
            await tenant.run(now);
        },
    };
    const second = order.first === 'run' ? 'renewal' : 'run';

    const answers = [];
    const left = steps.map(([moment, take]) => ({ at: utcOf(moment), take }));
    const takeThoseBefore = async (moment) => {
        while (left.length > 0 && left[0].at <= moment) {
            const { at, take } = left.shift();
            tenant.at(at);
            answers.push(await take(tenant));
        }
    };
    const midnight = new Date(account.subscription.startedAt).setUTCHours(0, 0, 0, 0);
    for (let day = midnight; day <= utc(until).getTime(); day += DAY) {
        for (const [job, time] of [
            [jobs[order.first], FIRST_JOB],
            [jobs[second], SECOND_JOB],
        ]) {
            const now = new Date(day + time);
            await takeThoseBefore(now);
            tenant.at(now);
            await job(now);
        }
    }
    return { ...tenant, answers };
}

const utcOf = (moment) => new Date(moment.includes('T') ? `${moment}:00.000Z` : utc(moment));

const inWholeCents = (sums) =>
    Object.fromEntries(
        Object.entries(sums).map(([what, sum]) => [what, Math.round(sum * 100) / 100]),
    );

const inCents = (rows) =>
    rows.reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);

/**
 * What the account holds, by what it is charged for: the plan and what changes
 * of it cost, its discounts, and each add-on by its version's id.
 */
export function chargedFor(account) {
    const versionOf = (bookingId) =>
        account.bookings.find((one) => one.id === bookingId)?.bundleVersionId;
    const sums = {};
    for (const row of account.ledger.rows) {
        const what = row.source === 'bundle' ? versionOf(row.sourceRef) : row.source;
        sums[what] = (sums[what] ?? 0) + inCents([row]);
    }
    return Object.fromEntries(Object.entries(sums).map(([what, cents]) => [what, cents / 100]));
}

/**
 * One test for each of `orders`: the tenant goes through the nights of `given`,
 * its change is made, and the account holds `charged`, as `chargedFor` sums it.
 * `also(tenant)` asserts what else the case is about.
 */
export function costsInEveryOrder(what, given, charged, { orders = ORDERS, also } = {}) {
    for (const [name, order] of Object.entries(orders)) {
        test(`${what}: ${name}`, async (t) => {
            const tenant = await throughTheNights(t, { ...given(), order });

            const { subscription } = tenant.account;
            assert.ok(!isDue(subscription, new Date()), 'the change is still due');
            assert.deepEqual(chargedFor(tenant.account), inWholeCents(charged));
            await also?.(tenant, order);
        });
    }
}

/** A tenant on STANDARD at 49 a month, one on it at 490 a year, and one on BUSINESS at 99 a month. */
export const onStandard = (more) => ({ planVersionId: 'pv-standard', ...more });
export const byTheYear = (startedAt, more) =>
    onStandard({ cycle: 'YEARLY', startedAt: utc(startedAt), ...more });
export const onBusiness = (more) => ({ ...more });
/** A code its contract names: 7 off a month, for three months. */
export const sevenOffForThreeMonths = () => ({
    ...discountLine(7, {
        promoCode: {
            code: 'CODE',
            valueType: 'ABSOLUTE',
            value: 7,
            resolvedAmountNet: 7,
            durationType: 'MONTHS',
            durationValue: 3,
        },
    }),
    billingCycle: 'monthly',
});

// The steps a case is made of. Where the platform refuses one because
// something moved, the page asks again with what holds now (`refused` keeps
// the codes, per tenant).

const refusals = new WeakMap();
/** The codes `tenant` was refused with before a step went through. */
export const refused = ({ account }) => refusals.get(account) ?? [];

/** The refusals after which a page shows what stands now, and asks again. */
const ASKED_AGAIN = ['SUBSCRIPTION_CHANGED', 'CANCELLATION_TERMS_CHANGED', 'VERSION_OFFER_CHANGED'];

/** What `ask` answers, asked a second time where it was refused as changed. */
export async function askedAgainWhereItMoved({ account }, ask) {
    try {
        return await ask();
    } catch (error) {
        const code = error.response?.code;
        if (!ASKED_AGAIN.includes(code)) throw error;
        refusals.set(account, [...(refusals.get(account) ?? []), code]);
        return ask(error);
    }
}

export const schedules = (plan, billingCycle, at = '2026-11-10T09:00') => [
    at,
    async (tenant) => {
        const answer = await askedAgainWhereItMoved(tenant, () =>
            tenant.change(plan, billingCycle),
        );
        assert.equal(answer.immediate, false, `premise: the change to ${plan} is scheduled`);
    },
];
/** Schedules the change to BUSINESS by the month on 1 December, which the route makes at once. */
export const schedulesBusiness = [
    '2026-11-10T09:00',
    (tenant) => tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: utc('2026-12-01') }),
];
/** Changes the plan as the page does: what the preview said is due, and when it takes effect. */
export const looksAndChanges = (plan, billingCycle, at) => [
    at,
    (tenant) =>
        askedAgainWhereItMoved(tenant, async () => {
            const { dueNet } = await tenant.preview(plan, billingCycle);
            const { immediate } = await tenant.change(plan, billingCycle);
            return { dueNet, immediate };
        }),
];
export const cancels = (at) => [
    at,
    async (tenant) => (await tenant.cancels()).canceledEffectiveAt.toISOString().slice(0, 10),
];
/**
 * Cancels at `at` for the day the account shows, and answers the day it ends.
 * `fails`: the change that is due then cannot be made.
 */
export const looksAndCancels = (at, { fails = false } = {}) => [
    at,
    async (tenant) => {
        const shown = await tenant.wouldCancelTo();
        if (fails) tenant.failAt('change', new Error('the store is down'));
        const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());
        return canceledEffectiveAt.toISOString().slice(0, 10);
    },
];
/** Takes the version of STANDARD on sale, as the notice of the offer does. */
export const takesTheOffer = (at) => [
    at,
    (tenant) => askedAgainWhereItMoved(tenant, () => tenant.takeTheOffer()),
];
export const books = (version, at) => [at, (tenant) => tenant.booksPastWhatIsDue(version)];
export const endsTheAddOn = (version, at) => [at, (tenant) => tenant.endsAddOn(version)];
/** The contract is written again for the subscription as it stands. */
export const writesTheContractAgain = (at, terms) => [at, (tenant) => writtenAgain(tenant, terms)];

function writtenAgain({ account: { subscription }, freeze }, terms) {
    return freeze.freezeOnPlanChange(
        't1',
        subscription.plan,
        subscription.billingCycle,
        new Date(),
        subscription.canceledEffectiveAt,
        terms,
    );
}

/**
 * The only add-on moves onto `version`, as the runs that move one write it:
 * the account is brought up to the moment, the booking moved, its contract
 * written on the terms `terms(booking)`, and the account brought up again.
 */
export const movesTheAddOn = (version, at, terms) => [
    at,
    async (tenant) => {
        const { account } = tenant;
        const [booking] = account.bookings;
        const now = new Date();
        await account.charge(new Date(now.getTime() - 1));
        booking.bundleVersionId = version.id;
        await writtenAgain(tenant, { onlyAsSuccessor: true, ...terms(booking) });
        await account.charge(now);
    },
];
