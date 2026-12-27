// translation-catalogue: the German half of this file is German on purpose.
// The values of a refusal that are words of the platform's own.
//
// A refusal carries the values its sentence names beside it (`params`), and
// some of them are the value as the code spells it: `MONTHLY`,
// `PLAN_MISMATCH`, `startsAt`, a plan's key. In a sentence they read as what
// they are, a word nobody chose for a reader. So a page writes them by their
// names before it fills the sentence, as it writes the days (`writeDayParams`)
// and the amounts (`writeMoneyParams`).
//
// Which of the values those are cannot be told from the name alone: `{from}`
// is a day in one refusal and a state in another, and `{reason}` is a whole
// sentence where a tax adapter says why. So the kind of a value is looked up by
// the refusal's code and the value's name, and by the name alone only where it
// means one thing in every refusal.
//
// The server's own English sentence keeps the value as the code spells it: a
// log is searched for that spelling.

import type {
    CheckoutOfferAddOnRefusal,
    CheckoutOfferPromoCodeRefusal,
} from './checkout-offer.types.js';
import type { PlatformErrorCode } from './error-codes.js';
import type { MaintenanceWindowRecord } from './maintenance-window.types.js';
import type { BillingCycle } from './promo-code.types.js';

/** What a value of a refusal is, where a page can write it by a name. */
export type RefusalValueKind =
    /** The rhythm something is billed in. */
    | 'billingCycle'
    /** The state a feature, a module or a quota found in the code is reviewed to. */
    | 'discoveryStatus'
    /** The time of a maintenance window a request gave. */
    | 'maintenanceTime'
    /** A calendar month, `YYYY-MM`, which a page writes as its reader writes months. */
    | 'month'
    /** What a promotion gives: a percentage, an amount, a price to start with, months free. */
    | 'promotionType'
    /** Why a promo code does not apply. */
    | 'promoCodeRefusal'
    /** Why an add-on cannot be part of an offer. */
    | 'addOnRefusal'
    /** A plan's key, or several. */
    | 'plan'
    /** A quota's key. */
    | 'quota'
    /** A feature's key, or several. */
    | 'feature';

/**
 * How a page names the values of each kind: a table of the values the platform
 * knows, or a function where the names are the application's. A kind left out,
 * and a value without a name, stay as the refusal carries them.
 */
export type RefusalValueNames = {
    readonly [Kind in RefusalValueKind]?:
        Readonly<Partial<Record<string, string>>> | ((value: string) => string);
};

/** Values that mean the same in every refusal that names them. */
const KIND_BY_NAME = new Map<string, RefusalValueKind>([
    ['billingCycle', 'billingCycle'],
    ['planKey', 'plan'],
    ['allowedPlanKeys', 'plan'],
    ['quotaKey', 'quota'],
    ['dimension', 'quota'],
    ['featureKey', 'feature'],
    ['featureKeys', 'feature'],
    ['missingRequires', 'feature'],
]);

/** Values whose meaning depends on the refusal that names them. */
const KINDS_BY_CODE: {
    readonly [Code in PlatformErrorCode]?: Readonly<Record<string, RefusalValueKind>>;
} = {
    DISCOVERY_STATUS_TRANSITION_INVALID: { from: 'discoveryStatus', to: 'discoveryStatus' },
    MAINTENANCE_TIME_INVALID: { field: 'maintenanceTime' },
    PROMOTION_VALUE_INVALID: { type: 'promotionType' },
    PROMO_CODE_NOT_REDEEMABLE: { reason: 'promoCodeRefusal' },
    CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED: { reason: 'promoCodeRefusal' },
    CHECKOUT_OFFER_BUNDLE_NOT_OFFERED: { reason: 'addOnRefusal' },
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED: { features: 'feature' },
    // Elsewhere a `planId` is the id of a row, which has no name to show.
    NO_ACTIVE_PLAN_VERSION: { planId: 'plan' },
    PROMO_PLAN_NOT_DISCOUNTABLE: { plan: 'plan' },
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED: { from: 'month', until: 'month' },
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG: { from: 'month', until: 'month' },
};
const KIND_BY_CODE_AND_NAME = new Map(
    Object.entries(KINDS_BY_CODE).map(([code, kinds]) => [code, new Map(Object.entries(kinds))]),
);

/**
 * The names the platform ships for its own values. The states of a review and
 * the types of a promotion are not among them: the administration names those on
 * the pages that show them, and no other reader meets one.
 */
type ShippedValueNames = {
    readonly billingCycle: Readonly<Record<BillingCycle, string>>;
    readonly maintenanceTime: Readonly<
        Record<Extract<keyof MaintenanceWindowRecord, 'startsAt' | 'endsAt'>, string>
    >;
    readonly promoCodeRefusal: Readonly<Record<CheckoutOfferPromoCodeRefusal, string>>;
    readonly addOnRefusal: Readonly<Record<CheckoutOfferAddOnRefusal, string>>;
};

export const REFUSAL_VALUE_NAMES_DE: ShippedValueNames = {
    billingCycle: { MONTHLY: 'monatlich', YEARLY: 'jährlich' },
    maintenanceTime: { startsAt: 'Der Beginn', endsAt: 'Das Ende' },
    promoCodeRefusal: {
        NOT_FOUND: 'den Code gibt es nicht',
        // Said before the first day of a code as well as after its last.
        EXPIRED: 'der Code gilt zurzeit nicht',
        EXHAUSTED: 'der Code ist aufgebraucht',
        PAUSED: 'der Code ist zurzeit ausgesetzt',
        PLAN_MISMATCH: 'der Code gilt nicht für dieses Paket',
        BILLING_MISMATCH: 'der Code gilt nicht für diesen Abrechnungsrhythmus',
        BELOW_MINIMUM_AMOUNT: 'der Preis liegt unter dem Mindestpreis des Codes',
        WOULD_PRODUCE_ZERO_INVOICE: 'mit dem Code bliebe nichts zu bezahlen',
        NOT_FIRST_TIME_CUSTOMER: 'der Code gilt nur für neue Kunden',
        RATE_LIMITED: 'zu viele Versuche, bitte später noch einmal',
        PROMO_CODES_NOT_AVAILABLE: 'Codes lassen sich hier nicht einlösen',
    },
    addOnRefusal: {
        missing: 'wird nicht angeboten',
        not_marketed: 'wird nicht angeboten',
        bundle_deleted: 'wird nicht angeboten',
        not_published: 'wird nicht angeboten',
        superseded: 'wird nicht angeboten',
        not_yet_valid: 'wird nicht angeboten',
        expired: 'wird nicht angeboten',
        duplicate: 'ist schon ausgewählt',
        incompatible_with_plan: 'passt nicht zu diesem Paket',
        not_priced: 'hat für dieses Paket keinen Preis',
        cycle_exceeds_plan: 'wird in längeren Abständen abgerechnet als dieses Paket',
    },
};

export const REFUSAL_VALUE_NAMES_EN: ShippedValueNames = {
    billingCycle: { MONTHLY: 'monthly', YEARLY: 'yearly' },
    maintenanceTime: { startsAt: 'start', endsAt: 'end' },
    promoCodeRefusal: {
        NOT_FOUND: 'the code does not exist',
        EXPIRED: 'the code is not valid at the moment',
        EXHAUSTED: 'the code is used up',
        PAUSED: 'the code is paused',
        PLAN_MISMATCH: 'the code does not apply to this plan',
        BILLING_MISMATCH: 'the code does not apply to this billing cycle',
        BELOW_MINIMUM_AMOUNT: 'the price is below the minimum of the code',
        WOULD_PRODUCE_ZERO_INVOICE: 'the code would leave nothing to pay',
        NOT_FIRST_TIME_CUSTOMER: 'the code is for new customers only',
        RATE_LIMITED: 'too many attempts, please try again later',
        PROMO_CODES_NOT_AVAILABLE: 'codes cannot be redeemed here',
    },
    addOnRefusal: {
        missing: 'not on sale',
        not_marketed: 'not on sale',
        bundle_deleted: 'not on sale',
        not_published: 'not on sale',
        superseded: 'not on sale',
        not_yet_valid: 'not on sale',
        expired: 'not on sale',
        duplicate: 'already chosen',
        incompatible_with_plan: 'does not fit this plan',
        not_priced: 'has no price for this plan',
        cycle_exceeds_plan: 'billed at longer intervals than this plan',
    },
};

/** Between the keys of a value that holds several, as the platform joins them. */
const LIST_SEPARATOR = ', ';

/**
 * `params` with each value of the refusal `code` that is one of the platform's
 * own words, or a key of the application's, written by its name in `names`. A
 * list, sent as one or joined into a text, is named entry by entry. What has no
 * name stays as it is, and so does a value that is not text; `code` and
 * `params` arrive in a response, so a code the platform does not know names
 * only the values that mean the same in every refusal.
 *
 * A refusal carries some of its values beside `params`, as
 * `FEATURE_NOT_LICENSED` does its `featureKeys`; a page hands in the body for
 * those as it hands in the `params`.
 */
export function writeValueParams<Value>(
    code: unknown,
    params: Readonly<Record<string, Value>>,
    names: RefusalValueNames,
): Record<string, Value | string> {
    const ofTheCode = typeof code === 'string' ? KIND_BY_CODE_AND_NAME.get(code) : undefined;
    const written: Record<string, Value | string> = { ...params };
    for (const [name, value] of Object.entries(params)) {
        const kind = ofTheCode?.get(name) ?? KIND_BY_NAME.get(name);
        const namesOfTheKind = kind && names[kind];
        if (!namesOfTheKind) continue;
        const keys = keysIn(value);
        if (keys === null) continue;
        written[name] = keys.map((key) => nameOf(key, namesOfTheKind)).join(LIST_SEPARATOR);
    }
    return written;
}

/** The keys a value holds: one, or several in a list or joined into a text; `null` where it is neither. */
function keysIn(value: unknown): readonly string[] | null {
    if (typeof value === 'string') return value.split(LIST_SEPARATOR);
    if (!Array.isArray(value)) return null;
    const keys = value.filter((entry): entry is string => typeof entry === 'string');
    return keys.length === value.length ? keys : null;
}

function nameOf(value: string, names: NonNullable<RefusalValueNames[RefusalValueKind]>): string {
    if (typeof names === 'function') return names(value);
    // A rhythm is spelled `monthly` in an offer's refusals and `MONTHLY` in
    // every other. Own entries only: the value arrives in a response, and
    // `constructor` would otherwise read what every object inherits.
    for (const spelled of [value, value.toUpperCase()]) {
        const name = Object.prototype.hasOwnProperty.call(names, spelled)
            ? names[spelled]
            : undefined;
        if (typeof name === 'string') return name;
    }
    return value;
}
