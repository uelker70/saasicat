// What onboarding answers beside a plan that stands: a code not redeemed, an
// add-on not booked, an add-on that runs on. Each is a code with its values,
// never a sentence (`OnboardingWarning`), and all of them are built here, so
// `preview-issues-are-translatable.test.js` holds each against both catalogues.

import { HttpException } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    ERROR_MESSAGES_EN,
    PROMO_ERROR_CODES,
    resolveErrorMessage,
    type OnboardingWarning,
} from '@saasicat/core';

/** An add-on chosen at onboarding, as a warning names it. */
export interface AddOnChosen {
    readonly bundleVersionId: string;
    /** Its name in the catalogue; null where the catalogue does not hold it or cannot be read. */
    readonly bundleName: string | null;
}

/** The codes a promo code is refused with when it is redeemed. */
const REFUSALS_OF_A_PROMO_CODE: ReadonlySet<string> = new Set([
    PROMO_ERROR_CODES.PROMO_CODE_NOT_REDEEMABLE,
    PROMO_ERROR_CODES.PROMO_CODE_NOT_FOUND,
]);

/** `issue` with the English sentence the shipped catalogue has for it. */
function warning(issue: Omit<OnboardingWarning, 'message'>): OnboardingWarning {
    return { ...issue, message: resolveErrorMessage(issue, {}, ERROR_MESSAGES_EN) };
}

export function promoNotAvailable(promoCode: string): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_PROMO_NOT_AVAILABLE,
        params: { promoCode },
    });
}

export function promoNotRedeemed(promoCode: string): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_PROMO_NOT_REDEEMED,
        params: { promoCode },
    });
}

export function addOnRunsOn(subscriptionBundleId: string, bundleName: string): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_ADD_ON_RUNS_ON,
        params: { subscriptionBundleId, bundleName },
    });
}

export function addOnsNotAvailable(): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_ADD_ONS_NOT_AVAILABLE,
        params: {},
    });
}

export function addOnMovedMeanwhile({
    bundleVersionId,
    bundleName,
}: AddOnChosen): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_ADD_ON_MOVED_MEANWHILE,
        params: { bundleVersionId, bundleName: bundleName ?? bundleVersionId },
    });
}

export function addOnNotWritten({ bundleVersionId, bundleName }: AddOnChosen): OnboardingWarning {
    return warning({
        code: BILLING_ERROR_CODES.ONBOARDING_ADD_ON_NOT_WRITTEN,
        params: { bundleVersionId, bundleName: bundleName ?? bundleVersionId },
    });
}

/**
 * The refusal of a booking, with the add-on it is about beside its own values.
 * Where the catalogue does not name the add-on, the name the refusal gives it
 * stands, and only without one the identifier of its version.
 */
export function addOnRefused(refusal: OnboardingWarning, addOn: AddOnChosen): OnboardingWarning {
    const { bundleVersionId } = addOn;
    const bundleName = addOn.bundleName ?? refusal.params.bundleName ?? bundleVersionId;
    return { ...refusal, params: { ...refusal.params, bundleVersionId, bundleName } };
}

/**
 * The refusal of a promo code `error` carries, or null where it is anything
 * else. Redeeming a code also refuses a subscription it does not find or that
 * is another tenant's: that says nothing about the code, and is for the log.
 */
export function promoRefusalIn(error: unknown): OnboardingWarning | null {
    const refusal = codedRefusalIn(error);
    return refusal && REFUSALS_OF_A_PROMO_CODE.has(refusal.code) ? refusal : null;
}

/**
 * The coded refusal `error` carries, or null where it carries none — a store
 * that failed, an exception with nothing but a text. What such an error says
 * is for the log, never for the answer.
 */
export function codedRefusalIn(error: unknown): OnboardingWarning | null {
    if (!(error instanceof HttpException)) return null;
    const body: unknown = error.getResponse();
    if (typeof body !== 'object' || body === null) return null;
    if (!('code' in body) || typeof body.code !== 'string') return null;
    const { code } = body;
    const params = 'params' in body ? valuesOf(body.params) : {};
    const message =
        'message' in body && typeof body.message === 'string'
            ? body.message
            : resolveErrorMessage({ code, params }, {}, ERROR_MESSAGES_EN);
    const dayParams =
        'dayParams' in body && Array.isArray(body.dayParams)
            ? body.dayParams.filter((name): name is string => typeof name === 'string')
            : [];
    return dayParams.length > 0 ? { code, message, params, dayParams } : { code, message, params };
}

/** The values of `params` a sentence can name: text, numbers and lists of text. */
function valuesOf(params: unknown): OnboardingWarning['params'] {
    if (typeof params !== 'object' || params === null) return {};
    const values: OnboardingWarning['params'] = {};
    for (const [name, value] of Object.entries(params)) {
        if (typeof value === 'string' || typeof value === 'number') values[name] = value;
        else if (Array.isArray(value) && value.every((one) => typeof one === 'string')) {
            values[name] = value;
        }
    }
    return values;
}
