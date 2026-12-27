// An ended tenant whose account is kept, so that what is still to charge of it is
// derived from its records rather than claimed by a fake: the run that deletes
// (`./tenant-deletion.js`) and the journal (`./charge-journal.js`) over the same
// subscription.

import { sumToCents } from '@saasicat/core';

import { anAccount, line, utc } from './charge-journal.js';
import { DELETES_ON, contracted, endedAt, setUp } from './tenant-deletion.js';

const A_DAY_MS = 24 * 60 * 60_000;
/** The contract line of the add-on `account.book` books. */
const ADD_ON = () => line('bundle', 'ARCHIVE', 5, { sourceVersionId: 'bv-archive' });

const NOTHING_SCHEDULED = {
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
};

export const TENANT = 't1';
export const SUBSCRIPTION = `subscription-${TENANT}`;

/**
 * An ended tenant whose account is kept: STANDARD at 49 for September, a change
 * to STARTER at 9 that was due on 1 October and is still to be made, and the end
 * a month later. The run and the account read the same subscription. September
 * is charged; with `openSeptemberAt` it is not, and costs that, August having
 * been charged before it. With `addOn` it has one at 5 from its first month on,
 * whose row names that month.
 */
export async function anAccountThatWaits({ openSeptemberAt = null, addOn = false } = {}) {
    const begun = utc(openSeptemberAt === null ? '2026-09-01' : '2026-08-01');
    const account = anAccount({
        subscription: {
            id: SUBSCRIPTION,
            startedAt: begun,
            currentPeriodStart: begun,
            currentPeriodEnd: utc(openSeptemberAt === null ? '2026-10-01' : '2026-09-01'),
            canceledAt: utc('2026-09-20'),
            canceledEffectiveAt: utc('2026-11-01'),
            pendingPlan: 'STARTER',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: utc('2026-10-01'),
        },
    });
    await account.contract({
        effectiveFrom: begun,
        lineItems: [line('plan', 'STANDARD', openSeptemberAt ?? 49), ...(addOn ? [ADD_ON()] : [])],
    });
    if (addOn) {
        const { id: subscriptionId, currentPeriodStart, currentPeriodEnd } = account.subscription;
        account.book({ subscriptionId, startedAt: begun, currentPeriodStart, currentPeriodEnd });
    }
    await account.charge(new Date(begun.getTime() + A_DAY_MS));
    account.roll(utc('2026-09-01'), utc('2026-10-01'));
    const run = await setUp({ charges: account.service });
    await endedAt(run, TENANT, {
        subscriptionId: SUBSCRIPTION,
        endsAt: utc('2026-11-01'),
        deletesOn: DELETES_ON,
    });
    await contracted(run, TENANT, utc('2026-09-01'), utc('2026-11-01'));
    run.subscriptions.changes.set(SUBSCRIPTION, account.subscription);
    return { run, account };
}

/** The same tenant with no change scheduled, so that October is the renewal's to open. */
export async function anAccountNoRenewalCameTo(options = {}) {
    const world = await anAccountThatWaits(options);
    Object.assign(world.account.subscription, NOTHING_SCHEDULED);
    return world;
}

/**
 * Makes the change `anAccountThatWaits` waits for, to STARTER at `price` in
 * `currency`, and charges nothing, as a run does whose charge failed. The
 * contract also prices the add-on `account.book` books, at 5.
 */
export async function theChangeIsMade(account, { price = 9, currency = 'EUR' } = {}) {
    Object.assign(account.subscription, {
        plan: 'STARTER',
        currentPeriodStart: utc('2026-10-01'),
        currentPeriodEnd: utc('2026-11-01'),
        ...NOTHING_SCHEDULED,
    });
    await account.supersede(utc('2026-10-01'));
    await account.contract({
        effectiveFrom: utc('2026-10-01'),
        until: utc('2026-11-01'),
        lineItems: [line('plan', 'STARTER', price, { currency }), ADD_ON()],
    });
}

/** What the journal holds, as `[source, amount, period start]` in the order it was written. */
export const amountsOf = (account) =>
    account.ledger.rows.map((row) => [row.source, row.amountNet, row.periodStart]);
export const SEPTEMBER = ['plan', 49, utc('2026-09-01')];
export const OCTOBER = ['plan', 9, utc('2026-10-01')];

export const eur = (amountNet) => ({ currency: 'EUR', amountNet });

/** The account of a tenant that never had a contract, as a pilot has none. */
export const withoutAContract = ({ account }) => {
    account.contracts.list = async () => [];
};

/** What `charges` come to per currency, as the test adds them. */
export function sumsOf(charges) {
    const codes = [...new Set(charges.map(({ currency }) => currency))].sort();
    return codes.map((currency) => ({
        currency,
        amountNet: sumToCents(
            ...charges
                .filter((charge) => charge.currency === currency)
                .map(({ amountNet }) => amountNet),
        ),
    }));
}

/**
 * How far the renewal can be behind on an ended tenant (`anAccountNoRenewalCameTo`
 * with `given`, then `prepare`): what is `open` of the periods it opened, and
 * what comes to it once it has caught up.
 */
export const RENEWAL_BEHIND = [
    {
        what: 'the last month is not opened, the one before it charged',
        open: [],
        awaitingRenewal: [eur(49)],
    },
    {
        what: 'the month before is open too: each amount by itself',
        given: { openSeptemberAt: 49.5 },
        open: [eur(49.5)],
        awaitingRenewal: [eur(49.5)],
    },
    {
        what: 'two months are not opened, the end having been declared before them',
        given: { openSeptemberAt: 49 },
        prepare: ({ account }) => {
            account.subscription.canceledAt = utc('2026-08-20');
            account.roll(utc('2026-08-01'), utc('2026-09-01'));
        },
        open: [],
        awaitingRenewal: [eur(98)],
    },
    {
        what: 'the add-on is behind with its plan',
        given: { addOn: true },
        open: [],
        awaitingRenewal: [eur(54)],
    },
    {
        what: 'only the add-on is behind',
        given: { addOn: true },
        prepare: async ({ account }) => {
            account.roll(utc('2026-10-01'), utc('2026-11-01'));
            await account.charge(utc('2026-10-02'));
        },
        open: [],
        awaitingRenewal: [eur(5)],
    },
    {
        what: 'a change into the year was due before the end, which settles it: no run makes it',
        prepare: ({ account }) => {
            Object.assign(account.subscription, {
                pendingPlan: 'STARTER',
                pendingBillingCycle: 'YEARLY',
                pendingEffectiveAt: utc('2026-10-01'),
            });
        },
        open: [],
        awaitingRenewal: [eur(49)],
    },
    {
        what: 'the end was declared once the month on the row was over, before any renewal',
        prepare: ({ account }) => {
            account.subscription.canceledAt = utc('2026-10-01');
        },
        open: [],
        awaitingRenewal: [eur(49)],
    },
    {
        what: 'the end was made at once, with the month on the row over: no renewal opens more',
        prepare: ({ account }) => {
            account.subscription.canceledAt = account.subscription.canceledEffectiveAt;
        },
        open: [],
        awaitingRenewal: [],
    },
    {
        what: 'the end is that of the month on the row',
        prepare: ({ account }) => {
            account.subscription.canceledEffectiveAt = utc('2026-10-01');
        },
        open: [],
        awaitingRenewal: [],
    },
    {
        what: 'no contract was ever written',
        prepare: withoutAContract,
        open: [],
        awaitingRenewal: [],
    },
];
