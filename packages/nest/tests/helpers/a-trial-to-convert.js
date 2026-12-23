// A trial that ran out on 16 November 2026, on STANDARD at 49 a month, read
// for its conversion — and the decision carried out over a journal in memory,
// so a test reads what the subscriber is charged for it. What is carried out
// is what the decision names and nothing else.

import { decideTrialConversion } from '../../dist/billing/index.js';

import { PARTIES, anAccount, line, utc } from './charge-journal.js';
import { addOnLine } from './covered-add-ons.js';

export const TRIAL_ENDED = utc('2026-11-16');
export const NEXT_MONTH = utc('2026-12-16');
export const NEXT_YEAR = utc('2027-11-16');

const HOUR = 3_600_000;
const SECOND = 1_000;
export const hoursAfter = (at, hours) => new Date(at.getTime() + hours * HOUR);
export const secondsAfter = (at, seconds) => new Date(at.getTime() + seconds * SECOND);

/** The plan versions sold: BUSINESS holds the document store DMS brings. */
export const PLANS = {
    basic: { id: 'pv-basic', key: 'BASIC', name: 'Basic', features: [], net: 19 },
    standard: { id: 'pv-standard', key: 'STANDARD', name: 'Standard', features: ['DASH'], net: 49 },
    business: {
        id: 'pv-business',
        key: 'BUSINESS',
        name: 'Business',
        features: ['DASH', 'DMS'],
        net: 89,
    },
};
const MONTHS_PAID_A_YEAR = 10;
const priceOf = (plan, cycle) => (cycle === 'YEARLY' ? plan.net * MONTHS_PAID_A_YEAR : plan.net);
const planOf = (key) => Object.values(PLANS).find((plan) => plan.key === key);

/** The row of a trial on `plan`, as the usage port answers it. */
export function trialOn(plan = PLANS.standard, overrides = {}) {
    return {
        id: 'sub-1',
        plan: plan.key,
        planVersion: { id: plan.id, planId: plan.key, features: plan.features },
        billingCycle: 'MONTHLY',
        status: 'TRIAL',
        isPilot: false,
        trialEndsAt: TRIAL_ENDED,
        startedAt: null,
        currentPeriodStart: null,
        currentPeriodEnd: null,
        billingTimeZone: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        pendingChangeVersionId: null,
        pendingAgreement: null,
        ...overrides,
    };
}

/** The columns of a change to `plan` scheduled for the trial's end. */
export const scheduled = (plan, overrides = {}) => ({
    pendingPlan: plan.key,
    pendingBillingCycle: 'MONTHLY',
    pendingEffectiveAt: TRIAL_ENDED,
    pendingChangeVersionId: plan.id,
    pendingAgreement: agreedAt(utc('2026-11-05')),
    ...overrides,
});

export const agreedAt = (at) => ({
    termsVersion: '1',
    cancellationNoticeDays: 14,
    agreedAt: at,
});

export function planLine(plan, cycle = 'MONTHLY') {
    return line('plan', plan.key, priceOf(plan, cycle), {
        sourceVersionId: plan.id,
        billingCycle: cycle === 'YEARLY' ? 'yearly' : 'monthly',
        featuresSnapshot: plan.features,
    });
}

/** A contract of the tenant, agreed to on 10 November and in force from the trial's end. */
export function contractOn(plan, overrides = {}) {
    const { cycle = 'MONTHLY', addOns = [], lines = [], carried = [], ...columns } = overrides;
    return {
        id: 'contract-1',
        tenantId: 't1',
        ...PARTIES,
        status: 'active',
        effectiveFrom: TRIAL_ENDED,
        effectiveUntil: null,
        ...agreedAt(utc('2026-11-10')),
        createdAt: utc('2026-11-10'),
        originalOfferId: 'offer-1',
        originalPlanVersionId: plan.id,
        originalBundleVersionIds: [],
        entitlementSnapshot: null,
        priceSnapshot: { currency: 'EUR', billingCycle: cycle === 'YEARLY' ? 'yearly' : 'monthly' },
        lineItems: [
            planLine(plan, cycle),
            ...addOns.map((one) => addOnLine(one)),
            ...lines,
            ...carried,
        ],
        ...columns,
    };
}

/** A booking of `version` made on 12 November, in the trial, and so without a period. */
export function booked(version, overrides = {}) {
    const { movedBy, keeps, ...columns } = overrides;
    return {
        version,
        movedBy,
        keeps,
        booking: {
            id: `booking-${version.id}`,
            subscriptionId: 'sub-1',
            bundleVersionId: version.id,
            startedAt: utc('2026-11-12'),
            minimumTermEndsAt: null,
            canceledAt: null,
            canceledEffectiveAt: null,
            billingCycle: 'MONTHLY',
            currentPeriodStart: null,
            currentPeriodEnd: null,
            pendingBundleVersionId: null,
            pendingVersionEffectiveAt: null,
            pendingAgreement: null,
            agreement: agreedAt(utc('2026-11-12')),
            ...columns,
        },
    };
}

/** Everything read for the conversion: a trial with no contract and no add-on, but for `overrides`. */
export function trialRead(overrides = {}) {
    const subscription = overrides.subscription === undefined ? trialOn() : overrides.subscription;
    const change = subscription?.pendingChangeVersionId ? planOf(subscription.pendingPlan) : null;
    return {
        tenantId: 't1',
        planName: subscription ? planOf(subscription.plan).name : '',
        changeBinds: change && { id: change.id, name: change.name, features: change.features },
        contracts: [],
        bookings: [],
        bindsPlanVersion: true,
        timeZone: 'UTC',
        ...overrides,
        subscription,
    };
}

/** The decision for `overrides` over an ordinary trial, asked an hour after it ended. */
export const decided = (overrides, asked = {}) =>
    decideTrialConversion(trialRead(overrides), { now: hoursAfter(TRIAL_ENDED, 1), ...asked });

/** What the subscriber agreed to with `contract`, which a successor keeps. */
const contractAgreement = ({ termsVersion, cancellationNoticeDays, agreedAt: at }) => ({
    termsVersion,
    cancellationNoticeDays,
    agreedAt: at,
});

/** A contract the decision asks to be composed: the plan it writes, and the bookings it names. */
function composed({ write, contract }, { bookings }, id) {
    const named = bookings.filter(({ booking }) => contract.namesBookings.includes(booking.id));
    return contractOn(planOf(write.planId), {
        id,
        cycle: write.cycle,
        lines: named.map(({ booking, version }) =>
            addOnLine(version, booking.billingCycle === 'YEARLY' ? 'yearly' : 'monthly'),
        ),
        carried: contract.discountsCarried,
        effectiveFrom: contract.from,
        originalOfferId: null,
        ...(contract.agreement === 'kept'
            ? contractAgreement(contract.contract)
            : contract.agreement),
    });
}

/** The contracts of the tenant once `plan` is carried out on `read`. */
function contractsAfter(plan, read, id) {
    const { contract } = plan;
    const before = read.contracts ?? [];
    if (contract.kind === 'none' || contract.kind === 'stays') return before;
    const next =
        contract.kind === 'continued'
            ? {
                  ...contract.contract,
                  id,
                  effectiveFrom: contract.from,
                  lineItems: contract.lineItems.map((item) =>
                      line(item.kind, item.sourceKey, item.priceNet, item),
                  ),
                  originalBundleVersionIds: contract.bundleVersionIds,
                  entitlementSnapshot: contract.entitlementSnapshot,
              }
            : composed(plan, read, id);
    return [
        ...before.map((one) =>
            one.id === contract.contract?.id
                ? { ...one, status: 'superseded', effectiveUntil: contract.from }
                : one,
        ),
        next,
    ];
}

/** `read` as the stores hold it once `plan` is carried out. */
export function carriedOut(plan, read, { now, contractId = 'contract-converted' }) {
    const { write } = plan;
    const bound = planOf(write.planId);
    const opened = new Map(plan.firstPeriods.map((one) => [one.subscriptionBundleId, one.input]));
    const ending = new Set(plan.addOnsEnding.map((one) => one.subscriptionBundleId));
    return {
        ...read,
        planName: bound.name,
        changeBinds: null,
        subscription: {
            ...trialOn(bound, { trialEndsAt: read.subscription.trialEndsAt }),
            status: 'ACTIVE',
            billingCycle: write.cycle,
            currentPeriodStart: write.periodStart,
            currentPeriodEnd: write.periodEnd,
            billingTimeZone: write.timeZone,
            billingAnchorDay: null,
        },
        contracts: read.contracts && contractsAfter(plan, read, contractId),
        bookings: read.bookings.map((one) => {
            const { booking } = one;
            const period = opened.get(booking.id);
            const end = booking.startedAt > plan.start ? booking.startedAt : plan.start;
            return {
                ...one,
                booking: {
                    ...booking,
                    ...(period && {
                        currentPeriodStart: period.periodStart,
                        currentPeriodEnd: period.periodEnd,
                    }),
                    ...(ending.has(booking.id) && { canceledAt: now, canceledEffectiveAt: end }),
                },
            };
        }),
    };
}

/**
 * What the platform's own journal charges for `read` as it stands at `now`:
 * each charge as `[what, from, until, net]`, days in UTC, the plan first.
 */
export async function chargedFor(read, now) {
    const account = anAccount({
        subscription: read.subscription,
        contracts: { list: async () => read.contracts ?? [] },
    });
    account.bookings.push(...read.bookings.map(({ booking }) => booking));
    await account.charge(now);
    const labels = new Map(
        read.bookings.map(({ booking, version }) => [booking.id, version.label]),
    );
    const day = (at) => at.toISOString().slice(0, 'YYYY-MM-DD'.length);
    return account.ledger.rows.map((charge) => [
        labels.get(charge.sourceRef) ?? read.subscription.plan,
        day(charge.periodStart),
        day(charge.periodEnd),
        charge.amountNet,
    ]);
}

/** The charges of the trial `overrides` describe, converted when `asked` says. */
export async function firstInvoiceOf(overrides, asked = {}) {
    const at = { now: hoursAfter(TRIAL_ENDED, 1), ...asked };
    const read = trialRead(overrides);
    const plan = decideTrialConversion(read, at);
    if (plan.outcome !== 'converts') throw new Error(`Not converted: ${plan.body?.code}`);
    return chargedFor(carriedOut(plan, read, at), at.now);
}
