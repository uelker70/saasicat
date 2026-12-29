// A tenant of `a-change-through-its-routes.js` that activates a plan through the
// onboarding route while the store fails to write the contract after it, or,
// for comparison, writes it on time.

import { JANUARY, NOVEMBER, DECEMBER, ON_SALE } from './a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './a-change-through-its-routes.js';

/** The months a story is charged over. */
export const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
/** What the file of the installation names, which an activation agrees to. */
export const AGREED = { monthly: 14, yearly: 14 };
export const TERMS = { version: '2026-11' };

/** What the store of contracts throws while it is down. */
export const STORE_DOWN = new Error('the store of contracts is down');

/** 20 off a month for a year, as the promo codes redeem it. */
export const TWENTY_OFF = {
    code: 'TWENTY',
    valueType: 'ABSOLUTE',
    value: 20,
    durationType: 'MONTHS',
    durationValue: 12,
};

/**
 * What redeems `code` for `tenantOf()`, with the activation or beside it, as
 * the promo codes do: from then on the freeze finds it redeemed.
 */
const redeemingFor = (tenantOf, code) => {
    const redeem = async () => {
        const redeemedAt = new Date();
        tenantOf().redeems({ ...code, redeemedAt });
        return {
            appliedValueType: code.valueType,
            appliedValue: code.value,
            appliedDurationType: code.durationType,
            appliedDurationValue: code.durationValue,
            redeemedAt,
            startsAt: redeemedAt,
            endsAt: null,
        };
    };
    return { redeem, redeemInTransaction: redeem };
};

/**
 * Has the subscription store write the plan and the code in one write, as the
 * shipped adapters do; a store without it writes the plan alone.
 */
const writesTheSelectionWhole = ({ writes }) => {
    writes.applyOnboardingSelection = async (tenantId, input, redeem, tx) => {
        const written = await writes.changePlanImmediate(tenantId, input, tx);
        const promoRedemption = redeem ? await redeem(tx, 'sub-1') : null;
        return { ...written, subscriptionId: 'sub-1', promoRedemption };
    };
};

/**
 * The tenant, on no plan it ever had a contract for, with STANDARD at 49 on
 * sale; `store.isDown` says whether its store of contracts fails to write one,
 * and `file` is what the installation's file names, which a test may change.
 * `redeemsWithThePlan: false` is a subscription store that cannot redeem a code
 * on the write of the plan, and `code` the one it redeems; the other `options` are
 * those of `aTenantChangingItsPlan`.
 */
export async function aTenantWithoutAContract(
    t,
    { redeemsWithThePlan = true, code = TWENTY_OFF, ...options } = {},
) {
    const terms = { ...TERMS };
    const agreedNotice = { ...AGREED };
    const onSale = { ...ON_SALE, STANDARD: 'pv-standard' };
    let tenant = null;
    tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        charged: false,
        underAContract: false,
        timeZone: 'UTC',
        onSale,
        terms,
        agreedNotice,
        promoCodes: redeemingFor(() => tenant, code),
        ...options,
    });
    if (redeemsWithThePlan) writesTheSelectionWhole(tenant.ports);
    const store = { isDown: false };
    const { contracts } = tenant.account;
    const create = contracts.create.bind(contracts);
    contracts.create = async (...args) => {
        if (store.isDown) throw STORE_DOWN;
        return create(...args);
    };
    return { ...tenant, store, file: { terms, agreedNotice, onSale } };
}

/**
 * That tenant with STANDARD activated at `at`: its contract written on time, or,
 * where `isLate`, not written, with the store back since.
 */
export async function anActivation(t, { at, isLate, options, chosen, plan = 'STANDARD' }) {
    const tenant = await aTenantWithoutAContract(t, options);
    tenant.at(at);
    tenant.store.isDown = isLate;
    await tenant.activates(plan, 'MONTHLY', chosen);
    tenant.store.isDown = false;
    return tenant;
}

/** The tenant's contracts, each as `[from, until, status, the version and the price of its lines]`. */
export const contractsOf = ({ account }) =>
    [...account.contracts.byId.values()].map((contract) => [
        contract.effectiveFrom.toISOString().slice(0, 10),
        contract.effectiveUntil?.toISOString().slice(0, 10) ?? null,
        contract.status,
        contract.lineItems.map((line) => [line.sourceVersionId ?? line.kind, line.priceNet]),
    ]);

/** What each of them records as agreed: the version of the terms and the days of notice. */
export const agreedIn = ({ account }) =>
    [...account.contracts.byId.values()].map((contract) => [
        contract.termsVersion,
        contract.cancellationNoticeDays,
    ]);

/** The contracts an activation recorded as due, by the day of the activation. */
export const recordedAsDue = ({ account }) =>
    account.told
        .filter(({ kind }) => kind === 'activation-contract-due')
        .map(({ subject }) => subject.slice(0, 10));

/** Whether `error` refuses with `code`, and with status `status` where one is named. */
export const refusedWith =
    (code, status = 409) =>
    (error) =>
        error.getResponse?.().code === code && error.getStatus() === status;
