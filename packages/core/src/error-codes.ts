import { FEATURE_NOT_LICENSED } from './upsell.types.js';

// Central error codes shared by backend AND frontend. Single source of
// truth, so that service response and UI mapping do not silently drift
// apart. String literals stay stable as the wire format.
//
// The code is the contract, not the message. Consumers resolve their own i18n
// by code; `message` is an English developer-facing fallback and may be
// reworded at any time. Renaming or removing a code is a breaking change.
//
// Scope: codes carried by thrown exceptions. Codes that travel inside
// successful responses live with their own payload type — strict-mode
// warnings in `bundle.types.ts`, plan-change and bundle-preview blockers in
// the respective preview types.

/** Codes of the first-run setup endpoints (`SetupController`). */
export const SETUP_ERROR_CODES = {
    /** `SETUP_TOKEN` env not set → setup disabled. */
    SETUP_DISABLED: 'SETUP_DISABLED',
    /** Provided token does not match. */
    INVALID_SETUP_TOKEN: 'INVALID_SETUP_TOKEN',
    /** A SUPER_ADMIN already exists — self-disable. */
    SETUP_ALREADY_DONE: 'SETUP_ALREADY_DONE',
    /** Invalid email in the request. */
    INVALID_EMAIL: 'INVALID_EMAIL',
    /** Email already taken (mapped from `PlatformUserExistsError`). */
    EMAIL_EXISTS: 'EMAIL_EXISTS',
} as const;

export type SetupErrorCode = (typeof SETUP_ERROR_CODES)[keyof typeof SETUP_ERROR_CODES];

/** Plan and bundle lifecycle in the admin catalogue. */
export const CATALOG_ERROR_CODES = {
    // ── plan master data ──
    PLAN_HAS_DRAFTS: 'PLAN_HAS_DRAFTS',
    PLAN_HAS_PUBLISHED_VERSIONS: 'PLAN_HAS_PUBLISHED_VERSIONS',
    PLAN_HARD_DELETE_NOT_IMPLEMENTED: 'PLAN_HARD_DELETE_NOT_IMPLEMENTED',

    // ── plan versions ──
    PLAN_VERSION_ALREADY_PUBLISHED: 'PLAN_VERSION_ALREADY_PUBLISHED',
    PLAN_VERSION_NOT_EDITABLE: 'PLAN_VERSION_NOT_EDITABLE',
    PLAN_VERSION_REGRESSION: 'PLAN_VERSION_REGRESSION',
    PLAN_VERSION_ZERO_PRICE: 'PLAN_VERSION_ZERO_PRICE',
    PLAN_VERSION_DISCARD_NOT_IMPLEMENTED: 'PLAN_VERSION_DISCARD_NOT_IMPLEMENTED',
    /** Version was never published, so it cannot be terminated. */
    PLAN_VERSION_NOT_PUBLISHED: 'PLAN_VERSION_NOT_PUBLISHED',
    /** Version was replaced by a successor (`supersededAt` set). */
    PLAN_VERSION_SUPERSEDED: 'PLAN_VERSION_SUPERSEDED',
    PLAN_VERSION_VALID_FROM_REQUIRED: 'PLAN_VERSION_VALID_FROM_REQUIRED',
    PLAN_VERSION_VALID_FROM_INVALID: 'PLAN_VERSION_VALID_FROM_INVALID',
    PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS: 'PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS',
    PLAN_VERSION_VALID_FROM_NOT_GAPLESS: 'PLAN_VERSION_VALID_FROM_NOT_GAPLESS',
    PLAN_VERSION_VALID_FROM_NOT_FUTURE: 'PLAN_VERSION_VALID_FROM_NOT_FUTURE',
    PLAN_VERSION_VALID_UNTIL_INVALID: 'PLAN_VERSION_VALID_UNTIL_INVALID',
    PLAN_VERSION_VALID_UNTIL_BEFORE_FROM: 'PLAN_VERSION_VALID_UNTIL_BEFORE_FROM',
    PLAN_TERMINATE_INVALID_DATE: 'PLAN_TERMINATE_INVALID_DATE',
    PLAN_TERMINATE_DATE_NOT_FUTURE: 'PLAN_TERMINATE_DATE_NOT_FUTURE',
    PLAN_TERMINATE_NOT_IMPLEMENTED: 'PLAN_TERMINATE_NOT_IMPLEMENTED',
    /**
     * Subscriptions told of a retirement still move onto this version, and
     * nothing moves onto a version that has ended. Carries the version, its
     * plan key and the first day it may end: the day after the last move.
     */
    PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES: 'PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES',
    /**
     * Subscriptions told of a retirement are past their date and still to be
     * moved onto this version — a move the platform could not make yet — so it
     * cannot end until they have moved. Carries how many, the version and its
     * plan key.
     */
    PLAN_TERMINATE_WHILE_MOVES_OVERDUE: 'PLAN_TERMINATE_WHILE_MOVES_OVERDUE',
    /**
     * Subscriptions on a retired version have not yet been told of their move
     * onto this version — their notice has reached nobody, so their date is not
     * set — and it cannot end until they have been. Carries how many, the
     * version and its plan key.
     */
    PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED: 'PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED',

    // ── bundle versions ──
    BUNDLE_VERSION_ALREADY_PUBLISHED: 'BUNDLE_VERSION_ALREADY_PUBLISHED',
    BUNDLE_VERSION_NOT_EDITABLE: 'BUNDLE_VERSION_NOT_EDITABLE',
    BUNDLE_VERSION_NOT_PUBLISHED: 'BUNDLE_VERSION_NOT_PUBLISHED',
    BUNDLE_VERSION_SUPERSEDED: 'BUNDLE_VERSION_SUPERSEDED',
    /**
     * The bundle version is published, and its window has not opened: it goes
     * on sale on `validFrom`, and until then its predecessor is the one sold.
     */
    BUNDLE_VERSION_NOT_YET_ON_SALE: 'BUNDLE_VERSION_NOT_YET_ON_SALE',
    /**
     * The add-on itself has been deleted from the catalogue. Deleting it leaves
     * its versions' dates as they were, so the version asked for can still be
     * inside its window; it is not on offer all the same.
     */
    BUNDLE_DELETED: 'BUNDLE_DELETED',
    BUNDLE_VERSION_REGRESSION: 'BUNDLE_VERSION_REGRESSION',
    BUNDLE_VERSION_ZERO_PRICE: 'BUNDLE_VERSION_ZERO_PRICE',
    BUNDLE_VERSION_NO_PRICE: 'BUNDLE_VERSION_NO_PRICE',
    BUNDLE_VERSION_NOT_PRICED_FOR_PLAN: 'BUNDLE_VERSION_NOT_PRICED_FOR_PLAN',
    BUNDLE_VERSION_DISCARD_NOT_IMPLEMENTED: 'BUNDLE_VERSION_DISCARD_NOT_IMPLEMENTED',
    BUNDLE_VERSION_VALID_FROM_REQUIRED: 'BUNDLE_VERSION_VALID_FROM_REQUIRED',
    BUNDLE_VERSION_VALID_FROM_INVALID: 'BUNDLE_VERSION_VALID_FROM_INVALID',
    BUNDLE_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS: 'BUNDLE_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS',
    BUNDLE_VERSION_VALID_FROM_NOT_GAPLESS: 'BUNDLE_VERSION_VALID_FROM_NOT_GAPLESS',
    BUNDLE_VERSION_VALID_FROM_NOT_FUTURE: 'BUNDLE_VERSION_VALID_FROM_NOT_FUTURE',
    BUNDLE_VERSION_VALID_UNTIL_INVALID: 'BUNDLE_VERSION_VALID_UNTIL_INVALID',
    BUNDLE_VERSION_VALID_UNTIL_BEFORE_FROM: 'BUNDLE_VERSION_VALID_UNTIL_BEFORE_FROM',

    /**
     * The code says of features that they replace each other in a circle, so
     * none of them has a name of today by which two versions could be compared.
     * Carries the circle, `A → B → A`. It is corrected in the code: no
     * confirmation of the operator's answers it.
     */
    FEATURE_REPLACES_CYCLE: 'FEATURE_REPLACES_CYCLE',

    /** Publish blocked by strict mode. Carries `warnings[]` with own codes. */
    STRICT_MODE_VIOLATIONS: 'STRICT_MODE_VIOLATIONS',

    // ── resources not found (stage 3) ──
    PLAN_NOT_FOUND: 'PLAN_NOT_FOUND',
    PLAN_VERSION_NOT_FOUND: 'PLAN_VERSION_NOT_FOUND',
    BUNDLE_NOT_FOUND: 'BUNDLE_NOT_FOUND',
    /**
     * Bookings told that their add-on version is being retired have still to
     * move onto a version of this add-on — waiting for their notice, for their
     * date, or past it — and a deleted add-on is booked by nothing, the move
     * included. Carries how many, and the add-on's key.
     */
    BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING: 'BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING',
    BUNDLE_VERSION_NOT_FOUND: 'BUNDLE_VERSION_NOT_FOUND',
    FEATURE_NOT_FOUND: 'FEATURE_NOT_FOUND',
    QUOTA_NOT_FOUND: 'QUOTA_NOT_FOUND',
    PROMOTION_NOT_FOUND: 'PROMOTION_NOT_FOUND',
    /**
     * A promotion's value is not one its type takes: a percentage above 0 and
     * at most 100, an amount above 0, an intro price of at least 0 for a whole
     * number of months, or a whole number of free months.
     */
    PROMOTION_VALUE_INVALID: 'PROMOTION_VALUE_INVALID',
    MARKETING_PROJECTION_NOT_FOUND: 'MARKETING_PROJECTION_NOT_FOUND',

    // ── already exists ──
    PLAN_ALREADY_EXISTS: 'PLAN_ALREADY_EXISTS',
    BUNDLE_ALREADY_EXISTS: 'BUNDLE_ALREADY_EXISTS',
    MARKETING_PROJECTION_ALREADY_EXISTS: 'MARKETING_PROJECTION_ALREADY_EXISTS',
    /** A draft already exists — publish or discard it before creating another. */
    PLAN_DRAFT_ALREADY_EXISTS: 'PLAN_DRAFT_ALREADY_EXISTS',
    BUNDLE_DRAFT_ALREADY_EXISTS: 'BUNDLE_DRAFT_ALREADY_EXISTS',

    // ── discovery ──
    QUOTA_NOT_IN_DISCOVERY_SNAPSHOT: 'QUOTA_NOT_IN_DISCOVERY_SNAPSHOT',
    DISCOVERY_STATUS_TRANSITION_INVALID: 'DISCOVERY_STATUS_TRANSITION_INVALID',
    DISCOVERY_NOT_INITIALIZED: 'DISCOVERY_NOT_INITIALIZED',

    // ── catalogue import ──
    /** The uploaded document is not a plan catalog — unparseable, or not an object. */
    PLAN_CATALOG_UNREADABLE: 'PLAN_CATALOG_UNREADABLE',
    /** It parsed, and then failed the schema or a cross-field rule. */
    PLAN_CATALOG_INVALID: 'PLAN_CATALOG_INVALID',
} as const;

export type CatalogErrorCode = (typeof CATALOG_ERROR_CODES)[keyof typeof CATALOG_ERROR_CODES];

/** Bundle bookings on a tenant subscription. */
export const BILLING_ERROR_CODES = {
    /**
     * Feature not covered by the plan. Defined in `upsell.types.ts` because the
     * upsell body type is built around it; re-exported here so an exhaustive
     * `PlatformErrorCode` switch covers it.
     */
    FEATURE_NOT_LICENSED,
    BUNDLE_ALREADY_SUBSCRIBED: 'BUNDLE_ALREADY_SUBSCRIBED',
    BUNDLE_INCOMPATIBLE_WITH_PLAN: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
    BUNDLE_NOT_SELF_SERVICE: 'BUNDLE_NOT_SELF_SERVICE',
    BUNDLE_CYCLE_EXCEEDS_PLAN: 'BUNDLE_CYCLE_EXCEEDS_PLAN',
    BUNDLE_NOT_PRICED_FOR_THIS_PLAN: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
    /**
     * Every feature of the add-on is held already — by the plan version the
     * subscription is bound to, by another add-on still running beside it, or
     * by the two together — so booking it would buy nothing and charge for it
     * twice. Refused on a booking, on undoing a cancellation, in a checkout
     * offer when it is priced and when it is concluded — there the plan and
     * the other add-ons are the offer's — and on a contract that would add
     * its line; the preview carries it as a blocker. An add-on that overlaps
     * only in part is a warning (`REDUNDANT_FEATURES`). Carries the add-on's name (`bundleName`) and
     * what covers it (`coveredBy`): the plan's name in the catalogue — its key
     * where the catalogue names none — where the plan holds one of the
     * features, then the names of the add-ons that hold the rest, joined by
     * commas. Its own code rather than `BUNDLE_INCOMPATIBLE_WITH_PLAN`: the
     * add-on can run beside the plan, it would only add nothing.
     */
    BUNDLE_ALREADY_COVERED: 'BUNDLE_ALREADY_COVERED',
    /**
     * The bundle cannot run on a plan the subscription is already set to move
     * to — by a scheduled change, or by a retirement it has been told of — and
     * the booking would still be running then: that plan does not book it, or
     * has no price for it. Carries that plan's key, the rhythm it is billed in
     * there, and the day the move takes effect from, which can lie in the past
     * while the move has not run yet.
     */
    BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN: 'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN',
    /**
     * As `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`, where only the rhythm stands in
     * the way: a yearly bundle, and the subscription billed monthly from the
     * day of the move — a switch of rhythm on the plan it keeps, for one, where
     * naming the plan would point at the one it is already on. Same values.
     */
    BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE: 'BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE',
    /**
     * Every feature of the add-on is included in a plan the subscription is
     * already set to move to — by a scheduled change, or by a retirement it
     * has been told of — at the version that move binds, and the booking would
     * still be running then: from that day it would be paid for twice. Carries
     * that plan's key and the day the move takes effect from. Its own code
     * rather than `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`, because the add-on can
     * run there; it would only add nothing.
     */
    BUNDLE_COVERED_ON_UPCOMING_PLAN: 'BUNDLE_COVERED_ON_UPCOMING_PLAN',
    SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED: 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED',
    /**
     * The booking to end was moved to another version or another period, or
     * had a switch scheduled or cleared, since it was read, and an end decided
     * for where it stood is not written (`CancelSubscriptionBundleData.whileOn`
     * and `whilePeriod`).
     */
    SUBSCRIPTION_BUNDLE_VERSION_MOVED: 'SUBSCRIPTION_BUNDLE_VERSION_MOVED',
    SUBSCRIPTION_BUNDLE_NOT_CANCELLED: 'SUBSCRIPTION_BUNDLE_NOT_CANCELLED',
    SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE: 'SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE',

    // ── subscriptions and plan changes (stage 3) ──
    SUBSCRIPTION_NOT_FOUND: 'SUBSCRIPTION_NOT_FOUND',
    SUBSCRIPTION_TENANT_MISMATCH: 'SUBSCRIPTION_TENANT_MISMATCH',
    SUBSCRIPTION_BUNDLE_NOT_FOUND: 'SUBSCRIPTION_BUNDLE_NOT_FOUND',
    TENANT_NOT_FOUND: 'TENANT_NOT_FOUND',
    /** No plan version is active as of the requested date. */
    NO_ACTIVE_PLAN_VERSION: 'NO_ACTIVE_PLAN_VERSION',
    /** Plan is unknown to the loaded plan catalogue. */
    PLAN_NOT_IN_CATALOG: 'PLAN_NOT_IN_CATALOG',
    /** Plan exists but cannot be booked via self-service. */
    PLAN_NOT_SELF_SERVICE: 'PLAN_NOT_SELF_SERVICE',
    /**
     * Plan carries no price for the requested billing cycle, so it is not sold
     * in it: a plan without a yearly price is a monthly plan.
     */
    PLAN_NOT_SOLD_IN_CYCLE: 'PLAN_NOT_SOLD_IN_CYCLE',
    /**
     * The subscription is bound to a plan version the plan repository does not
     * find, or finds as a version of another plan. What the subscription pays
     * cannot be read, so no change is quoted until the binding is repaired.
     */
    BOUND_PLAN_VERSION_UNREADABLE: 'BOUND_PLAN_VERSION_UNREADABLE',
    /** Plan change refused. Carries `blockers[]` with their own codes. */
    PLAN_CHANGE_BLOCKED: 'PLAN_CHANGE_BLOCKED',
    /**
     * The subscription moved between the read a request was decided on and the
     * write it attempted, so nothing was written. The caller reloads and asks
     * again.
     */
    SUBSCRIPTION_CHANGED: 'SUBSCRIPTION_CHANGED',
    /**
     * The tenant has no subscription to act on.
     *
     * `SUBSCRIPTION_NOT_FOUND` states the same fact on the read routes. Both
     * are already on the wire and a code is renamed only deliberately, so both
     * are named here rather than one being dropped behind a consumer's back.
     */
    NO_SUBSCRIPTION: 'NO_SUBSCRIPTION',
    /**
     * What the reader was shown before confirming the end of a subscription is
     * no longer what would apply — the date of a cancellation or the deletion
     * day it announces moved, the deletion day an end at once announces moved,
     * or, between the decision of an end at once and its write, the
     * subscription, a cancellation of it or of the add-on, the add-ons booked
     * or the contracts moved —, so the confirmation is refused rather than
     * silently applied, and nothing is written. So is an end at once that first
     * made a change that was due: its credit was reckoned before it. Each route
     * carries what it can say would apply now, so the page can re-ask instead of
     * guessing:
     *
     * - a cancellation: `effectiveAt`, `termEndsAt`, `noticeDeadline` and
     *   `afterNoticeDeadline` (the last three null on a repeat, which explains
     *   no decision), and as `deletion` the read-only period, the last readable
     *   day and the deletion day, or null where no day is announced;
     * - an end at once, of the subscription or of an add-on: `params: {}`, and
     *   `deletion` where the deletion day is what moved. No dates: it ends now.
     */
    CANCELLATION_TERMS_CHANGED: 'CANCELLATION_TERMS_CHANGED',
    /**
     * The version the caller asked to switch to is no longer the one offered —
     * another is on sale, the subscription moved, or there is no offer. Nothing
     * was switched. Carries the current `offer`, or `null`, so the page can show
     * it instead of guessing.
     */
    VERSION_OFFER_CHANGED: 'VERSION_OFFER_CHANGED',
    /**
     * The version a change to another plan named is not the one on sale when
     * the change was submitted: its preview was shown at another moment.
     * Nothing was changed. Carries the current `preview`, so the page shows
     * what the change binds now instead of what it would have.
     */
    PLAN_CHANGE_QUOTE_CHANGED: 'PLAN_CHANGE_QUOTE_CHANGED',
    /**
     * A change to another plan named no version, where its preview names one:
     * nothing says which price and terms the customer was shown, so nothing
     * is changed.
     */
    PLAN_CHANGE_VERSION_NOT_NAMED: 'PLAN_CHANGE_VERSION_NOT_NAMED',
    /**
     * A version that takes something away takes effect when the term ends, and
     * the subscription's cancellation lands no later: the switch would never
     * happen, so it is refused rather than recorded. Carries both dates.
     */
    VERSION_SWITCH_AFTER_CANCELLATION: 'VERSION_SWITCH_AFTER_CANCELLATION',
    /**
     * A version that takes something away takes effect when the term ends, and
     * it stops being sold before then — by its window or because an operator
     * ended it — so it could not be bound when the change comes due. Refused
     * rather than recorded; carries the dates.
     */
    VERSION_ENDS_BEFORE_SWITCH: 'VERSION_ENDS_BEFORE_SWITCH',
    /**
     * A plan change, a switch to a newer version or the early switch to a
     * retirement's replacement is written with the contract it ends in on one
     * transaction, and a store failed composing or writing them, or no version
     * of the plan could be read for the contract to name: nothing changed and
     * nothing is charged; the caller may try again (`SC-CHG-048`). A contract
     * refused for a reason of its own — the subscriber, the tax, the rhythm —
     * is answered with that reason's code instead. A plan chosen, or a return
     * after an end, is refused in the same two ways where the change the tenant
     * scheduled before it is due and cannot be made, or waits for a
     * retirement's move that cannot (`SC-CHG-051`).
     */
    PLAN_CHANGE_CONTRACT_NOT_WRITTEN: 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN',
    /**
     * A newer version of an add-on taken, at once or for the end of its term,
     * or the early switch to a retired add-on version's replacement is written
     * on one transaction with the contract it ends in, and a store failed
     * composing or writing them: the booking stays on its version, no switch is
     * scheduled and nothing is charged; the caller may try again
     * (`SC-BUN-106`, `SC-BUN-107`). A contract refused for a reason of its own
     * is answered with that reason's code instead.
     */
    BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN: 'BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN',

    // ── retiring a version for running subscriptions ──
    /**
     * The operator's terms are not confirmed to carry the clause a retirement
     * rests on (`tenantBilling.orderlyRetirement.termsConfirmed` in
     * `config/saas.yaml`), so none is accepted.
     */
    RETIREMENT_TERMS_NOT_CONFIRMED: 'RETIREMENT_TERMS_NOT_CONFIRMED',
    /**
     * The version is still on sale: a subscription booked after the
     * announcement would be on it without having been told. Carries the plan
     * key and the version.
     */
    RETIREMENT_VERSION_ON_SALE: 'RETIREMENT_VERSION_ON_SALE',
    /** The replacement is not on sale, so nobody can continue on it. Carries plan key and version. */
    RETIREMENT_REPLACEMENT_NOT_ON_SALE: 'RETIREMENT_REPLACEMENT_NOT_ON_SALE',
    /**
     * The replacement has no price in the rhythm some of the subscriptions it
     * reaches are billed in, so they cannot continue on it. Carries how many,
     * and the replacement's plan key and version.
     */
    RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM: 'RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM',
    /**
     * Some of the subscriptions the retirement reaches hold an add-on that
     * cannot run on the replacement's plan, so they cannot continue on it.
     * Carries how many, and the replacement's plan key and version.
     */
    RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES: 'RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES',
    /**
     * A hint, not a blocker: some of the subscriptions the retirement reaches
     * hold an add-on the replacement includes whole, together with the add-ons
     * that stay, and the move ends it on the date. Carries how many, and the
     * replacement's plan key and version.
     */
    RETIREMENT_REPLACEMENT_ENDS_ADD_ONS: 'RETIREMENT_REPLACEMENT_ENDS_ADD_ONS',
    /** The replacement named is the version being retired. */
    RETIREMENT_REPLACEMENT_IS_RETIRED: 'RETIREMENT_REPLACEMENT_IS_RETIRED',
    /** No running subscription is on the version: there is nobody to tell. Carries plan key and version. */
    RETIREMENT_NOTHING_AFFECTED: 'RETIREMENT_NOTHING_AFFECTED',
    /**
     * Some of the subscriptions it reaches were reached by a retirement within
     * the last twelve months, and a subscription is reached at most once in that
     * time. Carries how many and which.
     */
    RETIREMENT_WITHIN_TWELVE_MONTHS: 'RETIREMENT_WITHIN_TWELVE_MONTHS',
    /**
     * The subscriptions the retirement reaches, or their dates, changed since
     * the preview the operator confirmed. Carries the preview as it stands.
     */
    RETIREMENT_PREVIEW_CHANGED: 'RETIREMENT_PREVIEW_CHANGED',
    /**
     * No retirement of the version of the subscription, or of the add-on's
     * booking, waits for its date: there is nothing to switch to. For an add-on
     * also while a switch its booking has scheduled is due and not made, which
     * takes it off that version.
     */
    RETIREMENT_SWITCH_NOT_PENDING: 'RETIREMENT_SWITCH_NOT_PENDING',
    /** The switch opens once the trial has converted: a trial has no contract to hold the price on. */
    RETIREMENT_SWITCH_IN_TRIAL: 'RETIREMENT_SWITCH_IN_TRIAL',
    /**
     * An add-on running today cannot run beside the replacement's plan, which
     * the switch would move the subscription onto today. Carries the add-on,
     * the plan and the earliest day the booking can end. Its own code rather
     * than a plan change's: the switch has no other plan to choose and no day
     * to pick, so the way past it is the add-on ending.
     */
    RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW: 'RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW',
    /**
     * As `RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW`, where only the version the
     * add-on continues on from a retirement's date cannot run beside the
     * replacement's plan. The version it is on can, so cancelling it — it then
     * ends before that date — lets the switch through. Given while that date
     * is ahead and the add-on is not cancelled yet; otherwise the earlier code
     * names the day it can end. Carries the add-on, that version, its date and
     * the plan.
     */
    RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW:
        'RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW',
    /**
     * The subscription takes no switch now: a change is scheduled, it has
     * ended, its plan is held for a special contract, or the replacement is
     * another plan and the early switch of an add-on holds that add-on's price
     * beside the plan it is on (`SC-BUN-116`).
     */
    RETIREMENT_SWITCH_NOT_OPEN: 'RETIREMENT_SWITCH_NOT_OPEN',
    /**
     * The version named is not the replacement the retirement names. Carries
     * the retirement as it now stands.
     */
    RETIREMENT_SWITCH_CHANGED: 'RETIREMENT_SWITCH_CHANGED',

    // ── retiring an add-on version for running bookings ──
    //
    // An add-on retirement answers with the plan retirement's codes where the
    // sentence is the same — terms not confirmed, a version named as its own
    // replacement, twelve months, a preview that changed — and with these
    // where it names an add-on rather than a plan.
    /**
     * The add-on version is still on sale: a booking made after the
     * announcement would be on it without having been told. Carries the
     * add-on key and the version.
     */
    BUNDLE_RETIREMENT_VERSION_ON_SALE: 'BUNDLE_RETIREMENT_VERSION_ON_SALE',
    /** The replacement is not on sale, so no booking can continue on it. Carries add-on key and version. */
    BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE: 'BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE',
    /**
     * The replacement is a version of another add-on. A booking continues on
     * a version of its own add-on, so it stays the same booking with its term.
     * Carries both add-on keys.
     */
    BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE:
        'BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE',
    /**
     * Some of the bookings it reaches run, at their date, beside a plan the
     * replacement cannot run beside: not allowed there, without a price there
     * in the booking's rhythm, or in a longer rhythm than the plan's. Carries
     * how many, and the replacement's add-on key and version.
     */
    BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN: 'BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN',
    /**
     * Some of the bookings it reaches run, at their date, beside a plan that
     * holds every feature of the replacement already, together with the other
     * add-ons running that no cancellation is declared for: moved onto it,
     * they would pay for them twice. A booking the replacement cannot run
     * beside is counted under `BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN`
     * instead. Carries how many, and the replacement's add-on key and version.
     */
    BUNDLE_RETIREMENT_REPLACEMENT_COVERED: 'BUNDLE_RETIREMENT_REPLACEMENT_COVERED',
    /** No running booking is on the version: there is nobody to tell. Carries add-on key and version. */
    BUNDLE_RETIREMENT_NOTHING_AFFECTED: 'BUNDLE_RETIREMENT_NOTHING_AFFECTED',
    /**
     * The booking is on an add-on version being retired, and was cancelled to
     * end before it would move, so it was never told and nothing moves it.
     * Reinstated, it would run on past the date on a version nobody sells;
     * booking the replacement once it has ended is the way. Carries the add-on
     * key, the version, the replacement's version and the day it can be booked
     * from.
     */
    BUNDLE_RETIREMENT_REINSTATE_REFUSED: 'BUNDLE_RETIREMENT_REINSTATE_REFUSED',
    /**
     * As `BUNDLE_RETIREMENT_REINSTATE_REFUSED`, where the replacement cannot
     * run beside the plan the subscription is on when the booking ends, or
     * beside one it is already set to move to after that, in any rhythm it
     * could be booked in, so there is no version of the add-on to book.
     * Carries the add-on key, the version and the replacement's version.
     */
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN:
        'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN',
    /**
     * As `BUNDLE_RETIREMENT_REINSTATE_REFUSED`, where the plan the
     * subscription is on when the booking ends, together with the other
     * add-ons running that no cancellation is declared for, holds every
     * feature of the replacement already, so booking it would mean paying for
     * them twice. Carries the add-on key, the version and the replacement's
     * version.
     */
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED:
        'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED',
    /**
     * As `BUNDLE_RETIREMENT_REINSTATE_REFUSED`, where the subscription ends by
     * the day the replacement could be booked from, so there is no day to
     * name. Carries the add-on key, the version and the replacement's version.
     */
    BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS: 'BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS',
    /**
     * The plan the add-on runs beside, or the rhythm it is billed in, changes
     * before the date the booking was told — by a change scheduled, or by a
     * retirement told that moves the subscription to another plan — so the
     * price a switch now would hold is not the one the booking pays until
     * then. Also while a change or a move of the plan, whichever version it
     * leads to, is due and a run is still to make it: the plan may include the
     * add-on from that day. And while the early switch of the plan holds the
     * price of the add-on (`SC-BUN-116`). Switching once the plan has changed, or
     * waiting for the date, is the way. Carries the add-on and the date.
     */
    BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES: 'BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES',
    /**
     * The plan the add-on runs beside, together with the other add-ons that
     * stay, holds every feature of the replacement already, so switching to
     * it early would mean paying for them twice. Nothing is for the subscriber
     * to do: the date asks again, and the add-on ends then instead of moving
     * where the plan and the other add-ons still hold it (`SC-BUN-113`); it
     * may be cancelled sooner. Carries the add-on's name, what holds it — the
     * plan first, then each add-on — and the date (a day).
     */
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED: 'BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED',
    /**
     * As `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED`, for a replacement that
     * adds to a quota: it moves on the date all the same, since ending it would
     * take away the quota it brings, and cancelling it is the way where that
     * quota is not needed. Carries the same values.
     */
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA:
        'BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA',
    /**
     * The add-on version the caller asked to switch a booking to is no longer
     * the one offered beside it — another is on sale, the booking moved, or
     * there is no offer. Nothing was switched. Carries the version named
     * (`bundleVersionId`) and the current `offer`, or `null`, so the page can
     * show it instead of guessing.
     */
    BUNDLE_VERSION_OFFER_CHANGED: 'BUNDLE_VERSION_OFFER_CHANGED',

    // ── withdrawing a feature for an external reason ──
    /**
     * Withdrawing a feature is not offered: the installation's stores cannot
     * list everybody a withdrawal would reach.
     */
    FEATURE_WITHDRAWAL_UNAVAILABLE: 'FEATURE_WITHDRAWAL_UNAVAILABLE',
    /** The catalogue knows no feature of that key, so there is nothing to withdraw. Carries `featureKey`. */
    FEATURE_WITHDRAWAL_FEATURE_UNKNOWN: 'FEATURE_WITHDRAWAL_FEATURE_UNKNOWN',
    /**
     * The date names a moment before now. A feature is withdrawn from the
     * moment it is announced or from a later date: the days before were
     * delivered.
     */
    FEATURE_WITHDRAWAL_DATE_IN_PAST: 'FEATURE_WITHDRAWAL_DATE_IN_PAST',
    /** A withdrawal of the feature is not lifted yet; one at a time. Carries `featureKey`. */
    FEATURE_WITHDRAWAL_OPEN: 'FEATURE_WITHDRAWAL_OPEN',
    /**
     * A withdrawal of the feature is lifted only from a date after the one
     * named, so the two would overlap. Carries `featureKey` and the `date` a
     * new one may begin on.
     */
    FEATURE_WITHDRAWAL_OVERLAPS: 'FEATURE_WITHDRAWAL_OVERLAPS',
    /**
     * A reduction names a plan or an add-on, in a rhythm, that no line the
     * withdrawal reaches is. Carries `kind`, `key` and `billingCycle`.
     */
    FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED: 'FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED',
    /** A reduction is named twice. Carries `kind`, `key` and `billingCycle`. */
    FEATURE_WITHDRAWAL_REDUCTION_NAMED_TWICE: 'FEATURE_WITHDRAWAL_REDUCTION_NAMED_TWICE',
    /**
     * A reduction is more than the lowest price among the lines it reduces:
     * a price is reduced to nothing at most. Carries `key`, `billingCycle` and
     * that `price`.
     */
    FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE: 'FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE',
    /**
     * The subscriptions the withdrawal reaches changed since the preview the
     * operator looked at. Nothing was announced; carries the current `preview`.
     */
    FEATURE_WITHDRAWAL_PREVIEW_CHANGED: 'FEATURE_WITHDRAWAL_PREVIEW_CHANGED',
    /** No withdrawal has that id. Carries `withdrawalId`. */
    FEATURE_WITHDRAWAL_NOT_FOUND: 'FEATURE_WITHDRAWAL_NOT_FOUND',
    /** The withdrawal was lifted already. Carries the `date` it is lifted from. */
    FEATURE_WITHDRAWAL_ALREADY_LIFTED: 'FEATURE_WITHDRAWAL_ALREADY_LIFTED',
    /**
     * Nobody the withdrawal reaches has been told of it yet, and telling them
     * failed just now: a withdrawal is lifted only once they were. Nothing was
     * lifted; the next try, or the quarter-hourly run, tells them first.
     */
    FEATURE_WITHDRAWAL_NOT_TOLD_YET: 'FEATURE_WITHDRAWAL_NOT_TOLD_YET',
    /**
     * The date a withdrawal would be lifted from lies before now: what was
     * withdrawn until then was withdrawn.
     */
    FEATURE_WITHDRAWAL_LIFT_IN_PAST: 'FEATURE_WITHDRAWAL_LIFT_IN_PAST',
    /**
     * The withdrawal does not take its feature away now — its date is ahead,
     * or it was lifted — so nothing ends at once because of it. Carries
     * `featureKey`.
     */
    FEATURE_WITHDRAWAL_NOT_IN_EFFECT: 'FEATURE_WITHDRAWAL_NOT_IN_EFFECT',
    /**
     * The withdrawal did not reach the subscription, or the line to end: it
     * was not running at the announcement, or no longer holds the feature.
     */
    FEATURE_WITHDRAWAL_DOES_NOT_REACH: 'FEATURE_WITHDRAWAL_DOES_NOT_REACH',
    /** What was to be ended at once has ended already. */
    FEATURE_WITHDRAWAL_ALREADY_ENDED: 'FEATURE_WITHDRAWAL_ALREADY_ENDED',
    /**
     * A cancellation is declared for a later date, and the installation's
     * subscription write or booking store cannot bring it forward (`endNow`).
     * It ends as declared. Carries that `date`.
     */
    FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED: 'FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED',
    /**
     * An add-on was to be ended at once, and a store failed while the end or the
     * contract without it was composed or written. Nothing of it stands: the
     * add-on runs on as it did, nothing is credited and nobody is told of an
     * end; the caller may try again (`SC-BUN-117`). A contract refused for a
     * reason of its own — the subscriber, the tax — is answered with that
     * reason's code instead.
     */
    FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN: 'FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN',

    // ── the preview routes' own blockers and warnings ──
    //
    // These travel inside a 200 response, in `blockers[]` and `warnings[]`, not
    // as thrown errors — but they are read by a person and so belong in the same
    // catalogue. Each carries `params` with the values its sentence names. Two
    // routes emit them: the plan-change preview and the bundle preview.
    //
    // Three of them used to construct their code from the subject:
    // `VEHICLES_OVER_TARGET`, `ENTERPRISE_LOCKED`, `PRO_NOT_SELF_SERVICE`. That
    // made the set grow with every quota and plan an installation defines, so no
    // catalogue could be complete against it and no guard could check one. The
    // subject is a parameter now.

    /** The subscription has ended, so nothing changes it any more: no plan change, no booking, no activation. */
    SUBSCRIPTION_ENDED: 'SUBSCRIPTION_ENDED',
    /**
     * Onboarding would set the plan of a subscription concluded through a
     * checkout offer whose agreement still runs — its contract, or a successor
     * a booking or a plan change wrote, in force or beginning later: the
     * contract it writes at the catalogue's prices would replace what the
     * offer sold. Carries the `offerId` and the `effectiveFrom` of the
     * contract the agreement runs on. The plan route changes such a plan.
     */
    SUBSCRIPTION_CONCLUDED_FROM_OFFER: 'SUBSCRIPTION_CONCLUDED_FROM_OFFER',
    /**
     * There is no trial that ran out unbought for `TrialEndService.endRanOut`
     * to end. Either the trial is still running, and a later call ends it once
     * it has run out; or it converted, it never was one, or it ended another
     * way — a cancellation that lands after the trial's end, such as one its
     * tenant declared once it had run out, cannot be told from a paid term's
     * end. For those an end that landed is recorded by the quarter-hourly run
     * on its own, and the caller does not try again.
     */
    TRIAL_NOT_RUN_OUT: 'TRIAL_NOT_RUN_OUT',
    /**
     * A trial cannot be converted into a paid subscription before it ends.
     * Carries its end as `trialEndsAt`, null for a trial that records none; a
     * call from that moment on converts it.
     */
    TRIAL_STILL_RUNNING: 'TRIAL_STILL_RUNNING',
    /**
     * The tenant cancelled its trial, so it ends unpaid and no later call
     * converts it. Carries when the cancellation takes effect, as
     * `canceledEffectiveAt`.
     */
    TRIAL_CANCELLED: 'TRIAL_CANCELLED',
    /**
     * There is no trial to convert: the subscription never was one, or it
     * waits for sales.
     */
    SUBSCRIPTION_IS_NO_TRIAL: 'SUBSCRIPTION_IS_NO_TRIAL',
    /**
     * The start of paid time an application names for a conversion lies before
     * the trial's end or after the call. Carries it as `from`, and the bounds
     * as `earliest` and `latest`, both allowed.
     */
    TRIAL_CONVERSION_START_OUT_OF_RANGE: 'TRIAL_CONVERSION_START_OUT_OF_RANGE',
    /**
     * The contract concluded in the trial begins later than now, and nobody
     * agreed to a price before it: the trial stays, and a call from
     * `effectiveFrom` on converts it.
     */
    TRIAL_CONTRACT_NOT_BEGUN: 'TRIAL_CONTRACT_NOT_BEGUN',
    /**
     * A contract was in force in what would be paid time and has ended, and
     * none runs now: its days were agreed to, and nobody agreed to anything
     * after them. The trial stays. Carries that end as `effectiveUntil`; an
     * application that wants the tenant to go on names it, or a later moment,
     * as the start of paid time, and a first contract begins there.
     */
    TRIAL_CONTRACT_ENDED: 'TRIAL_CONTRACT_ENDED',
    /** An active special contract blocks self-service plan changes. */
    PLAN_LOCKED: 'PLAN_LOCKED',
    /** Current usage of one quota exceeds what the target plan allows. */
    QUOTA_OVER_TARGET: 'QUOTA_OVER_TARGET',
    /** The change drops features the tenant has today. */
    FEATURE_LOST: 'FEATURE_LOST',
    FEATURES_LOST: 'FEATURES_LOST',
    /** Target plan and cycle already match what is in place. */
    NO_CHANGE: 'NO_CHANGE',
    /** A shorter cycle cannot start inside the term already running. */
    CYCLE_SHORTENS_AT_TERM_END: 'CYCLE_SHORTENS_AT_TERM_END',
    /** A cancelled subscription cannot change its billing cycle. */
    CANCELLATION_LOCKS_THE_CYCLE: 'CANCELLATION_LOCKS_THE_CYCLE',
    /**
     * A hint, not a refusal: the plan a change made now binds includes every
     * feature of an add-on running beside it, so the add-on ends with the
     * change and the unused rest of what was charged for it is credited.
     * Carries the add-on, what includes it, and the credit with its currency.
     */
    ADD_ON_ENDS_WITH_CHANGE: 'ADD_ON_ENDS_WITH_CHANGE',
    /**
     * A hint, as `ADD_ON_ENDS_WITH_CHANGE`, where nothing charged for the
     * add-on is left to credit — a trial, or an account the platform does not
     * keep. Carries the add-on and what includes it.
     */
    ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT: 'ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT',
    /**
     * A hint, not a refusal: the replacement of the plan version a change leaves
     * was to include every feature of an add-on from the date the subscriber was
     * told, and nobody made that move, so the add-on ends as of that day and the
     * unused rest of what was charged for it is credited. The plan the change
     * binds need not include it. Carries the add-on, what was to include it, the
     * day, and the credit with its currency.
     */
    ADD_ON_ENDED_AT_RETIREMENT: 'ADD_ON_ENDED_AT_RETIREMENT',
    /**
     * A hint, as `ADD_ON_ENDED_AT_RETIREMENT`, where nothing charged for the
     * add-on is left to credit. Carries the add-on, what was to include it and
     * the day.
     */
    ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT: 'ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT',
    /**
     * A hint, not a refusal: the add-on a booking made now books includes,
     * with the plan and the add-ons that stay, every feature of an add-on
     * running beside it that nothing held whole before, so that add-on ends
     * with the booking and the unused rest of what was charged for it is
     * credited. Carries the add-on, what includes it, and the credit with its
     * currency.
     */
    ADD_ON_ENDS_WITH_BOOKING: 'ADD_ON_ENDS_WITH_BOOKING',
    /**
     * A hint, as `ADD_ON_ENDS_WITH_BOOKING`, where nothing charged for the
     * add-on is left to credit — a trial, or an account the platform does not
     * keep. Carries the add-on and what includes it.
     */
    ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT: 'ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT',
    /**
     * A hint: the plan a change made now binds includes every feature of an
     * add-on that is cancelled for a later day and cannot be ended sooner
     * here, so its features are paid twice until it ends. Carries the add-on,
     * what includes it, and its last day.
     */
    ADD_ON_OVERLAPS_UNTIL: 'ADD_ON_OVERLAPS_UNTIL',
    /**
     * A hint, not a refusal: a change scheduled for a later day binds a plan
     * that, with the add-ons that stay, includes every feature of an add-on
     * running beside it, so the add-on ends on the day the change takes
     * effect. Scheduling cancels nothing; the add-on runs, and is paid for,
     * until the change is made. Carries the add-on, what includes it, and the
     * day.
     */
    ADD_ON_ENDS_AT_SCHEDULED_CHANGE: 'ADD_ON_ENDS_AT_SCHEDULED_CHANGE',
    /**
     * A hint: the plan a change made now binds includes every feature of an
     * add-on that adds to a quota as well, and the add-on carries on for that
     * quota. Carries the add-on and what includes its features.
     */
    ADD_ON_FEATURES_IN_PLAN: 'ADD_ON_FEATURES_IN_PLAN',
    /**
     * A bundle the tenant already holds runs past the cycle they are moving to.
     * Carries the bundle, the earliest day the booking can end, and the two
     * rhythms.
     *
     * Its own code rather than `BUNDLE_CYCLE_EXCEEDS_PLAN`, which states the
     * same rule about a booking that has not been made yet. The two need
     * different sentences: this one can name the day the obstacle lifts and
     * tell the reader how to get past it, and that advice is wrong for someone
     * who is only about to book. One template cannot serve both.
     */
    BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE: 'BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE',
    /**
     * A bundle the tenant already holds cannot run on the plan they are moving
     * to: that plan may not book it, or it has no price there in the rhythm
     * the booking is billed in. Carries the bundle, the plan and the earliest
     * day the booking can end.
     */
    BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN: 'BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN',
    /**
     * A bundle the tenant already holds can run on the plan they are moving
     * to, but the version it continues on from a retirement's date cannot.
     * Cancelling it lets the change through at once: the booking then ends
     * before that date and never reaches the version. Given while that date is
     * ahead and the booking is not cancelled yet; otherwise
     * `BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN` names the day it can end.
     * Carries the bundle, that version, its date and the plan.
     */
    BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN: 'BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN',
    /**
     * Features of the previewed bundle are already covered by the plan or by
     * another booked bundle. A warning rather than a blocker: paying twice is
     * the customer's decision, and the preview only has to say so first.
     */
    REDUNDANT_FEATURES: 'REDUNDANT_FEATURES',
    /**
     * A booking's minimum term outlasts the period being cancelled, so the
     * cancellation takes effect at the end of the term, not of the period.
     */
    MINIMUM_TERM_BINDS: 'MINIMUM_TERM_BINDS',
    /**
     * The previewed bundle requires features that neither the plan nor an
     * active booking provides.
     *
     * The same string is a `StrictModeWarningCode` in `bundle.types.ts`, where
     * it names the catalogue-authoring reading of the rule and travels with its
     * own message. This declaration is the booking preview's blocker, which a
     * tenant reads and therefore needs a shipped text for.
     */
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
    /**
     * The store failed while an activation was written whole, and nothing of
     * it is. What the store said is in the server's log.
     */
    ONBOARDING_CREATE_FAILED: 'ONBOARDING_CREATE_FAILED',
    /**
     * A warning of onboarding: the code sent (`promoCode`) was not redeemed,
     * because the installation is not set up to redeem one. The plan stands;
     * the server's log says what is missing.
     */
    ONBOARDING_PROMO_NOT_AVAILABLE: 'ONBOARDING_PROMO_NOT_AVAILABLE',
    /**
     * A warning of onboarding: redeeming the code sent (`promoCode`) failed.
     * The plan stands. A code that is refused answers with its refusal's own
     * code instead.
     */
    ONBOARDING_PROMO_NOT_REDEEMED: 'ONBOARDING_PROMO_NOT_REDEEMED',
    /**
     * A warning of onboarding: the plan includes a running add-on
     * (`subscriptionBundleId`, `bundleName`), which was changed while the plan
     * was written, so it did not end and runs on beside it.
     */
    ONBOARDING_ADD_ON_RUNS_ON: 'ONBOARDING_ADD_ON_RUNS_ON',
    /**
     * A warning of onboarding: add-ons were chosen, and none was booked,
     * because the installation is not set up to book them. The plan stands;
     * the server's log says what is missing.
     */
    ONBOARDING_ADD_ONS_NOT_AVAILABLE: 'ONBOARDING_ADD_ONS_NOT_AVAILABLE',
    /**
     * A warning of onboarding: the add-on chosen (`bundleVersionId`,
     * `bundleName`) was not booked, because a running one it includes was
     * changed meanwhile. It can be booked again.
     */
    ONBOARDING_ADD_ON_MOVED_MEANWHILE: 'ONBOARDING_ADD_ON_MOVED_MEANWHILE',
    /**
     * A warning of onboarding: the add-on chosen (`bundleVersionId`,
     * `bundleName`) was not booked, because the store failed. It can be booked
     * again.
     */
    ONBOARDING_ADD_ON_NOT_WRITTEN: 'ONBOARDING_ADD_ON_NOT_WRITTEN',
    BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS: 'BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS',
    /**
     * The adapter returned a `SubscriptionUsageRecord` without `id`. A wiring
     * error in the consumer, not a missing subscription — hence its own code.
     */
    SUBSCRIPTION_PK_MISSING: 'SUBSCRIPTION_PK_MISSING',

    // ── entitlements ──
    /** Quota exhausted. Carries `dimension`, `used`, `max`. */
    LIMIT_EXCEEDED: 'LIMIT_EXCEEDED',
    QUOTA_DIMENSION_UNKNOWN: 'QUOTA_DIMENSION_UNKNOWN',
} as const;

export type BillingErrorCode = (typeof BILLING_ERROR_CODES)[keyof typeof BILLING_ERROR_CODES];

/** Checkout offers and the subscription contracts derived from them. */
export const CONTRACT_ERROR_CODES = {
    CHECKOUT_OFFER_LINE_ITEMS_REQUIRED: 'CHECKOUT_OFFER_LINE_ITEMS_REQUIRED',
    CHECKOUT_OFFER_PLAN_LINE_ITEM_REQUIRED: 'CHECKOUT_OFFER_PLAN_LINE_ITEM_REQUIRED',
    CHECKOUT_OFFER_BUNDLE_LINE_ITEMS_REQUIRED: 'CHECKOUT_OFFER_BUNDLE_LINE_ITEMS_REQUIRED',
    CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE: 'CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE',
    CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED: 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED',
    CHECKOUT_OFFER_PLAN_NOT_OFFERED: 'CHECKOUT_OFFER_PLAN_NOT_OFFERED',
    CHECKOUT_OFFER_BUNDLE_NOT_OFFERED: 'CHECKOUT_OFFER_BUNDLE_NOT_OFFERED',
    CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED: 'CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED',
    CHECKOUT_OFFER_PRICE_NOT_CURRENT: 'CHECKOUT_OFFER_PRICE_NOT_CURRENT',

    SUBSCRIPTION_CONTRACT_LINE_ITEMS_REQUIRED: 'SUBSCRIPTION_CONTRACT_LINE_ITEMS_REQUIRED',
    SUBSCRIPTION_CONTRACT_PLAN_LINE_ITEM_REQUIRED: 'SUBSCRIPTION_CONTRACT_PLAN_LINE_ITEM_REQUIRED',
    SUBSCRIPTION_CONTRACT_INVALID_DATE: 'SUBSCRIPTION_CONTRACT_INVALID_DATE',
    SUBSCRIPTION_CONTRACT_INVALID_WINDOW: 'SUBSCRIPTION_CONTRACT_INVALID_WINDOW',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH: 'SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH',
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT: 'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH:
        'SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH',
    /**
     * The lines do not add up to a total the contract states, counted as often
     * as each falls due in one period. `field` names the total.
     */
    SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP: 'SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP',
    /** Something that takes money off states a negative amount. */
    SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE: 'SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE',
    SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START:
        'SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START',

    // ── stage 3 ──
    CHECKOUT_OFFER_NOT_FOUND: 'CHECKOUT_OFFER_NOT_FOUND',
    CHECKOUT_OFFER_EXPIRED: 'CHECKOUT_OFFER_EXPIRED',
    CHECKOUT_OFFER_ALREADY_CONSUMED: 'CHECKOUT_OFFER_ALREADY_CONSUMED',
    CHECKOUT_OFFER_NOT_CONSUMED: 'CHECKOUT_OFFER_NOT_CONSUMED',
    /**
     * The offer changed between the checks of `conclude` and the transaction
     * that consumed it, so the contract checked is not the one the offer now
     * describes. Nothing was written; load the offer and conclude it again.
     */
    CHECKOUT_OFFER_CHANGED: 'CHECKOUT_OFFER_CHANGED',
    /**
     * An offer concludes a tenant's first contract, and this tenant has a
     * contract in force at the moment the offer's would take effect, or one
     * beginning after it. Concluded, the two would run side by side. Nothing
     * was written; a running subscription changes through its plan and its
     * add-ons. Carries the offer and the contract that runs.
     */
    CHECKOUT_OFFER_CONTRACT_IN_FORCE: 'CHECKOUT_OFFER_CONTRACT_IN_FORCE',
    /**
     * The offer names a version of an add-on the tenant has booked in another
     * version. Concluded, the contract would name a version the booking is not
     * on. Nothing was written; a booking changes its version through the offer
     * beside it. Carries the offer, the add-on, the booking and both versions.
     */
    CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION:
        'CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION',
    SUBSCRIPTION_CONTRACT_NOT_FOUND: 'SUBSCRIPTION_CONTRACT_NOT_FOUND',
    NO_ACTIVE_SUBSCRIPTION_CONTRACT: 'NO_ACTIVE_SUBSCRIPTION_CONTRACT',
    /**
     * The contract to end was over when it was read — `terminated`, or
     * `superseded` by a successor (`params.status`) — and keeps the end it
     * has. A store refuses an end with it too (`subscriptionContractClosed`)
     * where it finds the contract over when it writes: another end that came
     * first stays this code, with its status; one superseded since the read
     * the service answers as `SUBSCRIPTION_CONTRACT_CHANGED`.
     */
    SUBSCRIPTION_CONTRACT_ALREADY_CLOSED: 'SUBSCRIPTION_CONTRACT_ALREADY_CLOSED',
    /**
     * The tenant's contracts moved while one was being written or ended, and
     * nothing was written. A successor would run beside another contract of
     * the tenant: the contract in force moved while it was being written —
     * another successor took its place, or a cancellation capped it — and
     * kept moving on a second attempt, or a contract begins after the moment
     * the successor would take effect. Or the contract to end was superseded
     * after it was read, a successor in its place (`params.contractId`,
     * `params.status`): the caller reads again which contract runs, and ends
     * that one. A contract already closed when it is read, or ended otherwise
     * since, is `SUBSCRIPTION_CONTRACT_ALREADY_CLOSED`.
     */
    SUBSCRIPTION_CONTRACT_CHANGED: 'SUBSCRIPTION_CONTRACT_CHANGED',
    /**
     * The tenant's first contract is not written, for one of two reasons. A run
     * of the platform would have written it: no contract is in force at
     * `params.at` for its own to succeed, and a run concludes none in the
     * subscriber's place (`SC-SUB-055`, `SC-BUN-092`), so it leaves its change
     * undone. Or the subscription is over at `params.at`, whoever asked
     * (`SC-SUB-063`): nothing is owed under it from then on. Nothing was
     * written.
     */
    SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED: 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED',
    /**
     * A contract states a tax rate — `field` names where — other than the one
     * the installation's tax adapter decides for its subscriber.
     */
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED: 'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED',
    /**
     * A file of the contract's confirmation has another checksum than the one
     * recorded or archived for it (`contractId`, `recorded`, `rendered`), and
     * the first stays. The run takes the archived file as the confirmation,
     * or — where nothing is archived — records the new rendering in place of
     * the old; the next run settles one that another run changed in between.
     */
    CONTRACT_CONFIRMATION_CHANGED: 'CONTRACT_CONFIRMATION_CHANGED',
    /**
     * The archived confirmation does not match the checksum recorded when it
     * was rendered (`contractId`). It is not handed out.
     */
    CONTRACT_CONFIRMATION_MISMATCH: 'CONTRACT_CONFIRMATION_MISMATCH',
    /**
     * The contract has no archived confirmation (`contractId`): it was written
     * before confirmations, or its confirmation is still being made. Nothing is
     * offered until one is archived.
     */
    CONTRACT_CONFIRMATION_NOT_ARCHIVED: 'CONTRACT_CONFIRMATION_NOT_ARCHIVED',
    /**
     * The contract does not say who its parties were when it was written — a
     * migration copied them, or it names no issuer (`contractId`) — so it is
     * not confirmed.
     */
    CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED: 'CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED',
    /**
     * The subscriber's record holds no invoice email (`subscriberId`), so the
     * confirmation cannot be sent; it is sent once one is entered.
     */
    CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL: 'CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL',
    /**
     * The terms of the version the contract records are not in the archive
     * (`contractId`, `version`), so the confirmation is not sent without them.
     */
    CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED: 'CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED',
} as const;

export type ContractErrorCode = (typeof CONTRACT_ERROR_CODES)[keyof typeof CONTRACT_ERROR_CODES];

/** Invoices issued from the charge journal (`SubscriptionInvoiceService`). */
export const INVOICE_ERROR_CODES = {
    /**
     * A charge already stands on an invoice: a second run issuing the same
     * charges lost the race. Nothing is written and no number is drawn.
     */
    SUBSCRIPTION_INVOICE_CHARGE_INVOICED: 'SUBSCRIPTION_INVOICE_CHARGE_INVOICED',
    /**
     * The invoice (`number`) is cancelled already (`SC-PRIC-036`): a mistake on
     * its replacement is corrected by cancelling the replacement. Nothing is
     * written and no number is drawn.
     */
    SUBSCRIPTION_INVOICE_ALREADY_CANCELLED: 'SUBSCRIPTION_INVOICE_ALREADY_CANCELLED',
    /**
     * The invoice (`number`) is cancelled only once its document is archived,
     * so a cancellation never corrects a document the subscriber could not
     * have received (`SC-PRIC-095`).
     */
    SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED: 'SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED',
    /** The invoice (`number`) is a cancellation invoice, which is not cancelled itself. */
    SUBSCRIPTION_INVOICE_IS_CANCELLATION: 'SUBSCRIPTION_INVOICE_IS_CANCELLATION',
    /**
     * The invoice (`number`) states a credit — its total is negative —, which
     * the subscriber was credited when it was issued (`SC-PRIC-083`). A
     * replacement would state it again, so it is not cancelled.
     */
    SUBSCRIPTION_INVOICE_STATES_A_CREDIT: 'SUBSCRIPTION_INVOICE_STATES_A_CREDIT',
    /** The cancellation of the invoice (`number`) names a line it does not have (`position`). */
    SUBSCRIPTION_INVOICE_LINE_UNKNOWN: 'SUBSCRIPTION_INVOICE_LINE_UNKNOWN',
    /** The cancellation of the invoice (`number`) names one of its lines twice (`position`). */
    SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE: 'SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE',
    /**
     * The cancellation of the invoice (`number`) names a line (`position`) whose
     * charge asks for nothing — a discount, a credit or a correction. A
     * discount follows what it reduced (`SC-PRIC-020`).
     */
    SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE: 'SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE',
    /**
     * What the cancellation of the invoice (`number`) says is still owed of a
     * line (`position`, `owed`) is not at least nothing and below what the
     * line stands at (`standsAt`), in whole cents. A line owed in full is left
     * out.
     */
    SUBSCRIPTION_INVOICE_LINE_OWED_INVALID: 'SUBSCRIPTION_INVOICE_LINE_OWED_INVALID',
    /**
     * Corrected as the cancellation of the invoice (`number`) says, its
     * replacement would ask for less than nothing (`totalGross`): what is left
     * on it is a credit. A replacement asks for something, or there is none.
     */
    SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT:
        'SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT',
    /**
     * The subscriber's record (`subscriberId`) holds no invoice email, and the
     * cancellation of the invoice (`number`) names no address to deliver it
     * and its replacement to (`SC-PRIC-094`).
     */
    SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS: 'SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS',
    /**
     * The address given to deliver the cancellation of the invoice (`number`)
     * and its replacement to is not shaped like an email address.
     */
    SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID: 'SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID',
    /**
     * The cancellation of the invoice (`number`) gives no reason, or one longer
     * than `max` characters or holding what its documents cannot carry, such
     * as a line break (`SC-ADM-020`).
     */
    SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID:
        'SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID',
    /**
     * What cancelling the invoice (`number`) would write differs from the
     * preview the operator confirmed — a payment came in, a correction of the
     * subscriber was recorded, the tax treatment or the day moved —, so
     * nothing is written; the refusal carries the new preview (`SC-UI-017`).
     */
    SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED:
        'SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED',
    /**
     * A join moved the invoice (`number`) to another subscriber between the
     * cancellation's read of it and the turn of its account, and once more
     * after the cancellation had read it again, so the turn of the account it
     * stands in was not taken. Nothing is written; asked again, the
     * cancellation is decided for the subscriber it stands with then.
     */
    SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED:
        'SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED',
    /**
     * The invoice (`number`) has something written off (`amount`, the last of
     * it on `day`), and an invoice written off is not cancelled: whether its
     * tax was corrected is the bookkeeping's, and a cancellation would correct
     * it a second time. Nothing is written.
     */
    SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF: 'SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF',
    /**
     * The invoice (`number`) owes nothing that is still pursued — it is paid,
     * cancelled, a cancellation invoice, states a credit or is written off for
     * all it owes —, so it is neither written off nor asked for by a payment
     * link.
     */
    SUBSCRIPTION_INVOICE_OWES_NOTHING: 'SUBSCRIPTION_INVOICE_OWES_NOTHING',
    /**
     * The write-off of the invoice (`number`) gives no reason, or one longer
     * than `max` characters or holding what one line cannot, such as a line
     * break (`SC-ADM-059`).
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID: 'SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID',
    /**
     * The subscriber of the invoice (`number`) has a live tenant: an invoice is
     * collected while its subscriber is a customer, and written off only once
     * it is not.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE: 'SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE',
    /**
     * The deletion of a tenant of the invoice's (`number`) subscriber has begun,
     * or is held, and is not complete; the invoice is written off once the
     * deletion is continued to its end.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY:
        'SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY',
    /**
     * A collection of the invoice (`number`), or of an invoice it replaced, is
     * on its way at the gateway, and its money would settle the invoice; it is
     * written off once the gateway has answered.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY:
        'SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY',
    /**
     * A payment made on a gateway page for the invoice (`number`), or for one it
     * replaced, is on its way, and its money would settle the invoice; it is
     * written off only where the gateway answers that the payment failed.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY:
        'SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY',
    /**
     * A payment link mailed for the invoice (`number`) can still be used,
     * `through` being the last day any of its links can (`SC-ADM-069`).
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE: 'SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE',
    /**
     * A gateway page for the invoice (`number`), or for one it replaced, can
     * still be paid on: `through` the day named, `until` the moment on it, ISO
     * 8601, from which it is worth trying again. Where the page's time has
     * passed and the gateway takes a payment on it all the same, that is when the
     * gateway may be asked again.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN: 'SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN',
    /**
     * What the invoice (`number`) owes moved since the operator was shown it —
     * a payment, a reversal or a cancellation came in between —, so nothing is
     * written off; `owed` is what it owes now.
     */
    SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED: 'SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED',
    /**
     * The subscriber of the invoice (`number`) has a live tenant: it pays in its
     * own billing area, and no payment link is mailed.
     */
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE: 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE',
    /**
     * The deletion of a tenant of the invoice's (`number`) subscriber has begun,
     * or is held, and is not complete; a payment link is mailed once the
     * deletion is continued to its end.
     */
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY:
        'SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY',
    /**
     * A collection of the invoice (`number`), or a payment made on a page for
     * it, is on its way at the gateway, or one of an invoice it replaced: its
     * money would settle the invoice, and a link would ask for it twice.
     */
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY:
        'SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY',
    /**
     * There is no address to mail a payment link of the invoice (`number`) to:
     * no cancellation gave one, and the subscriber's record keeps no invoice
     * email.
     */
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS: 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS',
    /**
     * The invoice (`number`) is in `currency`, and the installation's gateway
     * accounts take `accountCurrency`: the gateway would open no page for it.
     */
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY: 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY',
    /**
     * The payment link of the invoice (`number`) was not handed on by the
     * application's mail. Nobody was sent it; sending again mails another.
     */
    PAYMENT_LINK_NOT_SENT: 'PAYMENT_LINK_NOT_SENT',
    /**
     * The invoice lacks content the tax adapter requires of it — `missing`
     * names the fields, `adapter` the adapter. It draws no number and waits
     * until what is missing is supplied (`SC-PRIC-027`).
     */
    SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE: 'SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE',
    /**
     * Nothing says who the contract's parties were on the day it was concluded:
     * the migration to subscribers copied them, or it was concluded before a
     * contract needed an issuer. Its charges are not invoiced (`SC-AUD-020`).
     */
    SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED: 'SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED',
    /**
     * The subscriber's direct debit names no mandate reference
     * (`paymentMethodId`), which has to be announced before it is debited
     * (`SC-PRIC-028`). An invoice collected by it draws no number, and one
     * planned with it is not announced, until the payment method is replaced.
     */
    SUBSCRIPTION_INVOICE_MANDATE_MISSING: 'SUBSCRIPTION_INVOICE_MANDATE_MISSING',
    /**
     * The subscriber (`subscriberId`) has no payment method in use, so the
     * invoice is not collected until one is (`SC-PRIC-127`).
     */
    SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD: 'SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD',
    /**
     * A direct debit announced again after a failed collection (`attemptKey`)
     * waits until the subscriber has been told of that failure
     * (`SC-PRIC-101`).
     */
    SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD: 'SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD',
    /**
     * A file of the invoice's document has another checksum than the one
     * recorded or archived for it (`invoiceId`, `recorded`, `rendered`), and
     * the first stays. The run takes the archived file as the one issued, or —
     * where nothing is archived — records the new rendering in place of the
     * old (`SC-AUD-019`); the invoice waits only where another run changed the
     * record or the archive in between, and the next run settles it.
     */
    SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED: 'SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED',
    /**
     * The tax adapter refuses the rendered document — `missing` names what it
     * lacks or disagrees with, `adapter` the adapter. The invoice keeps its
     * number and waits for a document that passes (`SC-PRIC-042`).
     */
    SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED: 'SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED',
    /**
     * The archived document does not match the checksum recorded when it was
     * rendered (`invoiceId`). It is not handed out (`SC-AUD-019`).
     */
    SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH: 'SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH',
    /** The invoice's document is not archived yet (`invoiceId`); nothing is offered until it is (`SC-AUD-014`). */
    SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED: 'SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED',
    /** No invoice with this id (`invoiceId`). */
    SUBSCRIPTION_INVOICE_NOT_FOUND: 'SUBSCRIPTION_INVOICE_NOT_FOUND',
    /**
     * The register is asked for the months `from` to `until`, and `until`
     * comes first (`SC-ADM-042`).
     */
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED: 'SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED',
    /**
     * The register is asked for `months` months, `from` to `until`, and shows
     * at most `max` at a time, so that one read stays bounded (`SC-ADM-042`).
     */
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG: 'SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG',
    /**
     * The register's export is asked for as of `asOf`, a clock of the
     * installation's zone, and is taken as of `latest` at the latest: five
     * minutes before the request, so that what was still being written then is
     * in it, and the export repeats (`SC-ADM-043`).
     */
    SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE: 'SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE',
    /**
     * The subscriber's record holds no invoice email (`subscriberId`), so the
     * archived invoice cannot be sent (`SC-PRIC-094`); it is sent once one is
     * entered.
     */
    SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL: 'SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL',
    /** No credit under this id for the tenant's subscriber (`creditId`). */
    SUBSCRIBER_CREDIT_NOT_FOUND: 'SUBSCRIBER_CREDIT_NOT_FOUND',
    /**
     * A payout of more than the credit still owes (`creditId`, `open`): nothing
     * is paid out beyond it (`SC-PRIC-083`), and nothing is recorded.
     */
    SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT: 'SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT',
    /**
     * A payout on a day still to come (`paidOn`, `today` in the installation's
     * zone): a payout is recorded once it left.
     */
    SUBSCRIBER_PAYOUT_NOT_MADE_YET: 'SUBSCRIBER_PAYOUT_NOT_MADE_YET',
    /** No case to reconcile under this id (`caseId`). */
    SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND: 'SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND',
    /**
     * A case closed before (`caseId`, `closedAt`), by the operator or by
     * SaaSiCat; its note stands, and nothing is written (`SC-ADM-039`).
     */
    SUBSCRIBER_RECONCILIATION_CASE_CLOSED: 'SUBSCRIBER_RECONCILIATION_CASE_CLOSED',
} as const;

export type InvoiceErrorCode = (typeof INVOICE_ERROR_CODES)[keyof typeof INVOICE_ERROR_CODES];

/** The parties contracts are concluded with (`SubscriberService`), and their absence. */
export const SUBSCRIBER_ERROR_CODES = {
    /**
     * A contract, a plan change or a booking for a tenant that has no
     * subscriber. Nothing is agreed or charged without the party to it.
     * Carries `tenantId`.
     */
    SUBSCRIBER_REQUIRED: 'SUBSCRIBER_REQUIRED',
    /** The tenant already has a live subscriber. Carries `tenantId`. */
    SUBSCRIBER_ALREADY_EXISTS: 'SUBSCRIBER_ALREADY_EXISTS',
    SUBSCRIBER_NOT_FOUND: 'SUBSCRIBER_NOT_FOUND',
    SUBSCRIBER_LEGAL_NAME_REQUIRED: 'SUBSCRIBER_LEGAL_NAME_REQUIRED',
    /**
     * A detail that has a form — the country, the invoice email — is not in it,
     * or one sign-up requires — the billing address — is missing. Carries `field`.
     */
    SUBSCRIBER_DETAIL_INVALID: 'SUBSCRIBER_DETAIL_INVALID',
    /** A contact change named a field of the legal identity. Carries `field`. */
    SUBSCRIBER_IDENTITY_NOT_A_CONTACT: 'SUBSCRIBER_IDENTITY_NOT_A_CONTACT',
    /**
     * A tenant's change named a contact detail the application keeps on a page
     * of its own, which the tenant does not change in its billing area. Carries
     * `field`.
     */
    SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE: 'SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE',
    SUBSCRIBER_CORRECTION_REASON_REQUIRED: 'SUBSCRIBER_CORRECTION_REASON_REQUIRED',
    SUBSCRIBER_CORRECTION_ACTOR_REQUIRED: 'SUBSCRIBER_CORRECTION_ACTOR_REQUIRED',
    SUBSCRIBER_CORRECTION_CHANGES_NOTHING: 'SUBSCRIBER_CORRECTION_CHANGES_NOTHING',
    /** The operator declared another legal entity: that is a transfer, not an edit. */
    SUBSCRIBER_TAKEOVER_IS_A_TRANSFER: 'SUBSCRIBER_TAKEOVER_IS_A_TRANSFER',
    /**
     * A contact change named whether the subscriber is a business. That is part
     * of its tax origin and changes as a recorded change naming who made it.
     */
    SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT: 'SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT',
    /** A change of the subscriber's contact details or business status did not say who makes it. */
    SUBSCRIBER_CHANGE_ACTOR_REQUIRED: 'SUBSCRIBER_CHANGE_ACTOR_REQUIRED',
    /**
     * Where a tax adapter decides, a contract names its subscriber only once
     * the address an invoice names is complete (`SC-PRIC-032`): a party copied
     * onto a contract incomplete cannot be completed afterwards, and a new
     * subscriber is assessed only with it (`SC-SUB-048`). Carries `missing`,
     * the empty fields, for a screen to name by their labels; the shipped
     * sentence names all four rather than the keys.
     */
    SUBSCRIBER_IDENTITY_INCOMPLETE: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
    /**
     * A change of whether the subscriber is a business states no reason. It
     * decides the tax treatment of the next invoice, so the change log keeps
     * why it moved (`SC-PRIC-043`).
     */
    SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED: 'SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED',
    /** A check of the subscriber's VAT identification number was asked for, and it holds none. */
    SUBSCRIBER_VAT_ID_MISSING: 'SUBSCRIBER_VAT_ID_MISSING',
    /** A join of a returning customer's subscriber gave no reason. */
    SUBSCRIBER_JOIN_REASON_REQUIRED: 'SUBSCRIBER_JOIN_REASON_REQUIRED',
    /** A subscriber is not joined into itself. */
    SUBSCRIBER_JOIN_SAME_SUBSCRIBER: 'SUBSCRIBER_JOIN_SAME_SUBSCRIBER',
    /**
     * One of the two was joined into another subscriber already: its record is
     * empty and names where everything went. Carries `customerNumber`.
     */
    SUBSCRIBER_JOIN_ALREADY_JOINED: 'SUBSCRIBER_JOIN_ALREADY_JOINED',
    /**
     * The subscriber to join has no live tenant: a join brings a returning
     * customer's new tenant to the subscriber it had. Carries `customerNumber`.
     */
    SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT: 'SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT',
    /**
     * The subscriber to join into still has a live tenant — open as a link,
     * whether or not the application still has the tenant (`SC-ADM-036`) — and a
     * subscriber has at most one. Carries `customerNumber` and `tenantId`.
     */
    SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT: 'SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT',
    /**
     * A deletion of one of the subscriber's tenants has begun and not closed:
     * the deletion keeps its record with that subscriber and counts the
     * subscriber's commercial record after every store, which a join would
     * move away from under it. Carries `customerNumber`.
     */
    SUBSCRIBER_JOIN_DELETION_UNDER_WAY: 'SUBSCRIBER_JOIN_DELETION_UNDER_WAY',
    /**
     * The subscriber to join is being reduced to what its documents need: the
     * record of that reduction moves with the join, and the subscriber it is
     * joined into can have one open at most. A reduction closes within a run
     * or two. Carries `customerNumber`.
     */
    SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY: 'SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY',
    /**
     * What the join would do changed since the preview the operator confirmed.
     * Carries the new one beside the code, under `preview`
     * (`AdminSubscriberJoinPreviewChanged`).
     */
    SUBSCRIBER_JOIN_PREVIEW_CHANGED: 'SUBSCRIBER_JOIN_PREVIEW_CHANGED',
    /**
     * A join keeps the invoice (`number`) written off and gives no reason, or
     * one longer than `max` characters or holding what one line cannot, such
     * as a line break (`SC-ADM-065`).
     */
    SUBSCRIBER_JOIN_KEEP_REASON_INVALID: 'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
    /**
     * A join keeps an invoice (`invoiceId`, as given) written off of which
     * nothing stands written off at the subscriber joined into.
     */
    SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE: 'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
    /**
     * A join names the invoice (`number`) twice to keep written off: each is
     * kept once, with one reason.
     */
    SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE: 'SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE',
    /**
     * The subscriber was joined into another: its record stays as it was and
     * takes no change. Carries `customerNumber`, the subscriber's own.
     */
    SUBSCRIBER_JOINED: 'SUBSCRIBER_JOINED',
} as const;

export type SubscriberErrorCode =
    (typeof SUBSCRIBER_ERROR_CODES)[keyof typeof SUBSCRIBER_ERROR_CODES];

/** Self-service registration funnel (`PendingRegistration`). */
export const REGISTRATION_ERROR_CODES = {
    PENDING_REGISTRATION_NOT_FOUND: 'PENDING_REGISTRATION_NOT_FOUND',
    PENDING_REGISTRATION_EXPIRED: 'PENDING_REGISTRATION_EXPIRED',
    INVALID_REGISTRATION_STATE: 'INVALID_REGISTRATION_STATE',
    OTP_INVALID: 'OTP_INVALID',
    OTP_EXPIRED: 'OTP_EXPIRED',
    OTP_LOCKED: 'OTP_LOCKED',
    /** Too many attempts from this origin. Carries `retryAfterSeconds`. */
    RATE_LIMITED: 'RATE_LIMITED',
    RESUME_TOKEN_INVALID: 'RESUME_TOKEN_INVALID',
    RESUME_NOT_CONFIGURED: 'RESUME_NOT_CONFIGURED',
    CONFIGURATOR_NOT_CONFIGURED: 'CONFIGURATOR_NOT_CONFIGURED',
    CONFIG_NOT_SAVED: 'CONFIG_NOT_SAVED',
    PLAN_NOT_AVAILABLE: 'PLAN_NOT_AVAILABLE',
    PLAN_NOT_SELECTED: 'PLAN_NOT_SELECTED',
    MODEL_NOT_AVAILABLE: 'MODEL_NOT_AVAILABLE',
} as const;

export type RegistrationErrorCode =
    (typeof REGISTRATION_ERROR_CODES)[keyof typeof REGISTRATION_ERROR_CODES];

/** Authentication, role and tenant-context failures raised by the guards. */
export const AUTH_ERROR_CODES = {
    /** No authenticated user on the request. */
    NOT_AUTHENTICATED: 'NOT_AUTHENTICATED',
    /** Authenticated, but the request carries no tenant. */
    NO_TENANT_ASSIGNED: 'NO_TENANT_ASSIGNED',
    /** Neither `tenantId` nor `userId` could be resolved from the request. */
    TENANT_CONTEXT_MISSING: 'TENANT_CONTEXT_MISSING',
    TENANT_ADMIN_REQUIRED: 'TENANT_ADMIN_REQUIRED',
    /**
     * The tenant's billing area — its payment method, and later its invoices
     * and account — needs the billing permission, which the application maps
     * to its roles and the tenant's administrator holds by default.
     */
    BILLING_PERMISSION_REQUIRED: 'BILLING_PERMISSION_REQUIRED',
    SUPER_ADMIN_REQUIRED: 'SUPER_ADMIN_REQUIRED',
    /** TOTP MFA has never been set up for this user. */
    MFA_NOT_SET_UP: 'MFA_NOT_SET_UP',
    /** Endpoint is MFA-gated and no `X-Mfa-Code` header was sent. */
    MFA_REQUIRED: 'MFA_REQUIRED',
    /** The supplied TOTP code did not verify. */
    MFA_FAILED: 'MFA_FAILED',
    /** Module misconfiguration, not an end-user condition. */
    AUTH_GUARDS_NOT_CONFIGURED: 'AUTH_GUARDS_NOT_CONFIGURED',
} as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

/** Promo-code administration and redemption. */
export const PROMO_ERROR_CODES = {
    PROMO_CODE_NOT_FOUND: 'PROMO_CODE_NOT_FOUND',
    PROMO_CODE_ALREADY_EXISTS: 'PROMO_CODE_ALREADY_EXISTS',
    PROMO_CODE_HAS_REDEMPTIONS: 'PROMO_CODE_HAS_REDEMPTIONS',
    /** Not redeemable. Carries `reason` (`PromoPreviewInvalidReason`). */
    PROMO_CODE_NOT_REDEEMABLE: 'PROMO_CODE_NOT_REDEEMABLE',
    PROMO_CODE_FORMAT_INVALID: 'PROMO_CODE_FORMAT_INVALID',
    PROMO_PERCENT_OUT_OF_RANGE: 'PROMO_PERCENT_OUT_OF_RANGE',
    PROMO_AMOUNT_NOT_POSITIVE: 'PROMO_AMOUNT_NOT_POSITIVE',
    PROMO_ONE_OFF_WITH_DURATION: 'PROMO_ONE_OFF_WITH_DURATION',
    PROMO_DURATION_INVALID: 'PROMO_DURATION_INVALID',
    PROMO_VALIDITY_WINDOW_INVALID: 'PROMO_VALIDITY_WINDOW_INVALID',
    PROMO_PLAN_NOT_DISCOUNTABLE: 'PROMO_PLAN_NOT_DISCOUNTABLE',
    PROMO_MIN_AMOUNT_NOT_POSITIVE: 'PROMO_MIN_AMOUNT_NOT_POSITIVE',
    PROMO_WOULD_PRODUCE_ZERO_INVOICE: 'PROMO_WOULD_PRODUCE_ZERO_INVOICE',
    PROMO_MAX_REDEMPTIONS_LOWERED: 'PROMO_MAX_REDEMPTIONS_LOWERED',
} as const;

export type PromoErrorCode = (typeof PROMO_ERROR_CODES)[keyof typeof PROMO_ERROR_CODES];

/** Payment methods and the gateways that confirm them. */
export const PAYMENT_ERROR_CODES = {
    /**
     * No gateway account takes new payment methods:
     * `config/saas.yaml#payments.newPaymentMethods` names none.
     */
    PAYMENTS_NOT_CONFIGURED: 'PAYMENTS_NOT_CONFIGURED',
    /** A callback arrived for an account `config/saas.yaml#payments.accounts` does not name. Carries `account`. */
    PAYMENT_GATEWAY_ACCOUNT_UNKNOWN: 'PAYMENT_GATEWAY_ACCOUNT_UNKNOWN',
    /** A callback the gateway did not send: its signature does not verify. */
    PAYMENT_CALLBACK_REJECTED: 'PAYMENT_CALLBACK_REJECTED',
    /**
     * A success or cancel URL at an origin `config/saas.yaml#payments.returnUrlOrigins`
     * does not name. Carries `field`.
     */
    PAYMENT_RETURN_URL_NOT_ALLOWED: 'PAYMENT_RETURN_URL_NOT_ALLOWED',
    /**
     * The gateway failed — unreachable, refusing the account's keys, or
     * answering with an error — while opening its form or reading a callback
     * back. Answered with 502; what the gateway answered stays in the server
     * log.
     */
    PAYMENT_GATEWAY_FAILED: 'PAYMENT_GATEWAY_FAILED',
} as const;

export type PaymentErrorCode = (typeof PAYMENT_ERROR_CODES)[keyof typeof PAYMENT_ERROR_CODES];

/** Codes of the settings record (`GET /admin/settings`, the acknowledgement). */
export const SETTINGS_ERROR_CODES = {
    /** No recorded change has this id, or the installation keeps no record at all. */
    SETTINGS_CHANGE_NOT_FOUND: 'SETTINGS_CHANGE_NOT_FOUND',
    /**
     * A version of the terms (`version`) is archived with another file
     * (`recorded`) than the one now given (`given`), both as checksums. The
     * first stays: a changed file is a new version.
     */
    TERMS_VERSION_CHANGED: 'TERMS_VERSION_CHANGED',
} as const;
export type SettingsErrorCode = (typeof SETTINGS_ERROR_CODES)[keyof typeof SETTINGS_ERROR_CODES];

/** Codes of maintenance windows: the lock's refusal, and the operator's routes. */
export const MAINTENANCE_ERROR_CODES = {
    /** The application is locked for maintenance; the body carries the window. */
    MAINTENANCE: 'MAINTENANCE',
    /** A window is already open: move or cancel it before announcing another. */
    MAINTENANCE_WINDOW_ALREADY_OPEN: 'MAINTENANCE_WINDOW_ALREADY_OPEN',
    /** No open window has this id — it ended, or it never existed. */
    MAINTENANCE_WINDOW_NOT_OPEN: 'MAINTENANCE_WINDOW_NOT_OPEN',
    /** The window is locked: its start is history, and unlocking is what ends it. */
    MAINTENANCE_WINDOW_LOCKED: 'MAINTENANCE_WINDOW_LOCKED',
    /** The announced end is not after the announced start. */
    MAINTENANCE_WINDOW_END_NOT_AFTER_START: 'MAINTENANCE_WINDOW_END_NOT_AFTER_START',
    /** The announced end has already passed. */
    MAINTENANCE_WINDOW_END_IN_PAST: 'MAINTENANCE_WINDOW_END_IN_PAST',
    /** A time without its zone, or not a date and time at all; `field` names which. */
    MAINTENANCE_TIME_INVALID: 'MAINTENANCE_TIME_INVALID',
    /** The message is longer than `MAINTENANCE_MESSAGE_MAX_LENGTH`. */
    MAINTENANCE_MESSAGE_TOO_LONG: 'MAINTENANCE_MESSAGE_TOO_LONG',
} as const;
export type MaintenanceErrorCode =
    (typeof MAINTENANCE_ERROR_CODES)[keyof typeof MAINTENANCE_ERROR_CODES];

/**
 * Codes of a tenant's access state (`SC-ADM-062`): the refusals a held-back
 * tenant's users meet, the operator's suspension, and the export a tenant
 * whose subscription ended takes before its deletion. A refusal of the state
 * carries the open reasons as `params.reasons`, each with its `kind` and
 * `since`.
 */
export const TENANT_ACCESS_ERROR_CODES = {
    /** The tenant can read and not write: an overdue invoice or an ended subscription. */
    TENANT_READ_ONLY: 'TENANT_READ_ONLY',
    /** The operator suspended the tenant; nobody acts in it until it is reactivated. */
    TENANT_SUSPENDED: 'TENANT_SUSPENDED',
    /** The tenant is being deleted; nobody acts in it any more. */
    TENANT_BEING_DELETED: 'TENANT_BEING_DELETED',
    /** The tenant is suspended already; the suspension that stands keeps its note. */
    TENANT_ALREADY_SUSPENDED: 'TENANT_ALREADY_SUSPENDED',
    /** The tenant is not suspended, so there is nothing to reactivate. */
    TENANT_NOT_SUSPENDED: 'TENANT_NOT_SUSPENDED',
    /**
     * The tenant's deletion has begun (`409`), so it is not suspended — the
     * deletion holds it back more strictly than a suspension would, and from
     * then on only the deletion changes its reasons, but for the operator
     * lifting a suspension that stands (`SC-PRIV-025`) —, no download of its
     * export is recorded, since its close names no person in the rows that
     * outlive the tenant (`SC-PRIV-029`), and the operator does not begin it a
     * second time (`SC-ADM-020`).
     */
    TENANT_DELETION_BEGUN: 'TENANT_DELETION_BEGUN',
    /**
     * The tenant's full export is offered only once an end of its subscription
     * is recorded (`SC-PRIV-020`): before that the tenant still works in the
     * application and has no deadline (`409`). Where the application delivers
     * the export itself, no download is recorded for it.
     */
    TENANT_EXPORT_NOT_OFFERED: 'TENANT_EXPORT_NOT_OFFERED',
    /**
     * The application did not hand the export over — its port failed, or
     * answered something that is not a file. No download was recorded and no
     * file sent; asking again asks the application again (`503`). What it
     * answered stays in the server log. Where the application delivers the
     * export itself, it is what recording a delivery that is not a whole file
     * answers — no bytes, or a media type outside printable ASCII — and nothing
     * is recorded either.
     */
    TENANT_EXPORT_FAILED: 'TENANT_EXPORT_FAILED',
    /**
     * The operator — a user holding `SUPER_ADMIN`, or one the application's
     * check let through as acting as the tenant — asked for the tenant's
     * export. Only the tenant's own administrator takes it, so that every
     * recorded download is the tenant's acknowledgement (`SC-PRIV-020`,
     * `403`); the operator's own export of a tenant is the application's
     * administration. Where the application delivers the export itself, the
     * operator's download is not recorded either.
     */
    TENANT_EXPORT_NOT_FOR_OPERATOR: 'TENANT_EXPORT_NOT_FOR_OPERATOR',
    /**
     * The tenant's export is being produced for another request of the
     * tenant's just now; one is produced at a time, since each is held in
     * memory as a whole. Nothing was asked or recorded for this request; ask
     * again once the other has arrived (`409`).
     */
    TENANT_EXPORT_IN_PROGRESS: 'TENANT_EXPORT_IN_PROGRESS',
    /**
     * The tenant has no ended subscription to take out again (`SC-CANC-039`,
     * `409`): its subscription runs — it never ended, or the tenant came back
     * already — or the end that landed is not recorded yet, which the
     * quarter-hourly run does. Nothing was written.
     */
    TENANT_RETURN_NOT_ENDED: 'TENANT_RETURN_NOT_ENDED',
    /**
     * The installation's day has reached the deletion day of the tenant's end,
     * `params.deletesOn` (`SC-CANC-039`, `409`): from then on the tenant does
     * not come back, even where its deletion is held on that day, unless it is
     * held because the subscription is a pilot. The way back is a new tenant,
     * which the operator assigns to the subscriber (`SC-ADM-027`). Where the
     * platform cannot tell whether the subscription is a pilot, the return is
     * refused as `TENANT_READ_ONLY` instead. Nothing was written.
     */
    TENANT_RETURN_DELETION_DAY_REACHED: 'TENANT_RETURN_DELETION_DAY_REACHED',
    /**
     * The installation takes payment methods through a gateway, and the
     * tenant's subscriber has none in use (`SC-CANC-039`, `409`): a tenant
     * enters one before it subscribes again, so that the new subscription is
     * paid. Nothing was written.
     */
    TENANT_RETURN_PAYMENT_METHOD_REQUIRED: 'TENANT_RETURN_PAYMENT_METHOD_REQUIRED',
    /**
     * What the page showed of the deletion day is not what applies now,
     * `params.deletesOn` (`SC-CANC-039`, `409`): it showed another day, or none
     * although one applies, or one although none does, `null`, because the
     * platform holds the deletion since. The tenant is not taken back on a page
     * that told it something else of its data. Nothing was written; look again
     * before subscribing.
     */
    TENANT_RETURN_DELETION_DAY_CHANGED: 'TENANT_RETURN_DELETION_DAY_CHANGED',
    /**
     * The tenant's subscription ended and a contract of it still runs,
     * `params.contractId` (`SC-CANC-039`, `409`): the old one, recorded
     * without an end or with a later one, or one written beside the end. A new
     * subscription's contract would run beside it, so the tenant cannot
     * subscribe again until the operator has ended that contract; trying again
     * or reloading changes nothing. Nothing was written. A contract that came
     * to run only while the return was being taken out is
     * `SUBSCRIPTION_CONTRACT_CHANGED`.
     */
    TENANT_RETURN_CONTRACT_STILL_RUNNING: 'TENANT_RETURN_CONTRACT_STILL_RUNNING',
    /**
     * A new subscription for the tenant was asked by the operator — a user
     * holding `SUPER_ADMIN`, or one the application's check let through as
     * acting as the tenant (`SC-CANC-039`, `403`): the subscription is the
     * subscriber's to take out, through its own administrator. Nothing was
     * written.
     */
    TENANT_RETURN_NOT_FOR_OPERATOR: 'TENANT_RETURN_NOT_FOR_OPERATOR',
    /**
     * The period the tenant was last charged for still runs, a rest of it
     * still costs something, and the plan or the rhythm chosen is a lower or
     * a shorter one (`409`): neither begins before that period ends, as a
     * plan change to it would not. Where the plan of that period is no longer
     * sold in its rhythm, nothing is refused with this. Any plan can be taken
     * out again on the day `params.availableFrom`; until then the same plan or
     * a higher one can, in the same rhythm or a longer one. A return's preview
     * lists it among its blockers, and a checkout offer for such a tenant is
     * refused with it too. Nothing was written.
     */
    TENANT_RETURN_CHARGED_PERIOD_RUNS: 'TENANT_RETURN_CHARGED_PERIOD_RUNS',
    /**
     * The first invoice of the new subscription would ask something else than
     * the page showed (`409`): the day changed, or an invoice of the period
     * charged before was cancelled since. Nothing was written. The preview as
     * it stands now is beside the code, `preview`; confirm that.
     */
    TENANT_RETURN_DUE_CHANGED: 'TENANT_RETURN_DUE_CHANGED',
    /**
     * A plan change, or the move to the replacement of a retired version, that
     * was due before the end and that no run had made was made as the return was
     * confirmed (`409`), and the time from its date on costs another amount than
     * the page named beside the first invoice. Nothing of the return was
     * written; what was made and what it charged stay.
     * The preview as it stands now is beside the code, `preview`; confirm that.
     */
    TENANT_RETURN_PLAN_CHANGE_MADE: 'TENANT_RETURN_PLAN_CHANGE_MADE',
} as const;
export type TenantAccessErrorCode =
    (typeof TENANT_ACCESS_ERROR_CODES)[keyof typeof TENANT_ACCESS_ERROR_CODES];

/**
 * Codes of what the operator does to a deletion with their own hand: deleting a
 * tenant (`SC-ADM-019`, `SC-ADM-020`) and resuming a deletion a run halted
 * (`SC-PRIV-031`) — why it cannot be done, and what the confirmation lacks.
 * Nothing was written, no deletion begun and none resumed with any of them. A
 * deletion that has begun already is `TENANT_DELETION_BEGUN`.
 */
export const TENANT_DELETION_ERROR_CODES = {
    /**
     * No end of the tenant's subscription is recorded (`409`): it runs, the
     * tenant came back, or the end that landed is recorded by the next
     * quarter-hourly run. No deletion day was announced then, and the tenant
     * was not offered its export (`SC-PRIV-024`). Its subscription has to end
     * first.
     */
    TENANT_DELETION_NO_END: 'TENANT_DELETION_NO_END',
    /**
     * The database carries no installation's mark (`409`, `SC-PRIV-021`);
     * `params.expected` is the identifier this process expects. The operator
     * marks it on the command line first.
     */
    TENANT_DELETION_INSTALLATION_UNMARKED: 'TENANT_DELETION_INSTALLATION_UNMARKED',
    /**
     * The database is marked as another installation, `params.marked`, than
     * this process expects, `params.expected` (`409`, `SC-PRIV-021`).
     */
    TENANT_DELETION_INSTALLATION_DIFFERS: 'TENANT_DELETION_INSTALLATION_DIFFERS',
    /**
     * The tenant has no subscriber (`409`), and the record of a deletion is
     * kept with the subscriber (`SC-PRIV-029`).
     */
    TENANT_DELETION_NO_SUBSCRIBER: 'TENANT_DELETION_NO_SUBSCRIBER',
    /**
     * A contract of the tenant, `params.contractId`, runs past the end of its
     * subscription (`409`, `SC-PRIV-026`). The operator ends it first.
     */
    TENANT_DELETION_CONTRACT_STILL_RUNNING: 'TENANT_DELETION_CONTRACT_STILL_RUNNING',
    /**
     * The deletion day, `params.deletesOn`, has come and nothing holds the
     * deletion (`409`): the next run deletes the tenant, and there is nothing
     * left for the operator to do.
     */
    TENANT_DELETION_LEFT_TO_THE_RUN: 'TENANT_DELETION_LEFT_TO_THE_RUN',
    /**
     * What the deletion is confirmed against is not what stands (`409`,
     * `SC-UI-017`): the day, what holds it, what the tenant keeps, its export
     * or its name changed since the preview, or the confirmation names no
     * preview. Of a halted deletion it is the commercial record that is counted
     * otherwise by now, or a further halt. `preview` beside the code is the one
     * that stands now.
     */
    TENANT_DELETION_PREVIEW_CHANGED: 'TENANT_DELETION_PREVIEW_CHANGED',
    /**
     * The application did not say what the tenant keeps for obligations of its
     * own (`503`, `SC-PRIV-022`): its report failed, took too long, or answered
     * something that cannot be read. The server log says which. The record of a
     * deletion carries those lines, so none begins without them; try again.
     */
    TENANT_DELETION_KEEP_NOT_ANSWERED: 'TENANT_DELETION_KEEP_NOT_ANSWERED',
    /**
     * The name typed is not the tenant's, `params.name` (`422`, `SC-ADM-019`).
     * A tenant without a name cannot be confirmed by it.
     */
    TENANT_DELETION_NAME_NOT_MATCHING: 'TENANT_DELETION_NAME_NOT_MATCHING',
    /** The kind of reason is none of `params.categories` (`422`). */
    TENANT_DELETION_CATEGORY_NOT_KNOWN: 'TENANT_DELETION_CATEGORY_NOT_KNOWN',
    /**
     * That the deletion was due is given as the reason before its day,
     * `params.deletesOn` (`422`): until then a tenant is deleted for a legal
     * reason.
     */
    TENANT_DELETION_CATEGORY_NOT_DUE_YET: 'TENANT_DELETION_CATEGORY_NOT_DUE_YET',
    /** The reason is missing or nothing but spaces (`422`). */
    TENANT_DELETION_REASON_REQUIRED: 'TENANT_DELETION_REASON_REQUIRED',
    /** The reason is longer than `params.max` characters (`422`). */
    TENANT_DELETION_REASON_TOO_LONG: 'TENANT_DELETION_REASON_TOO_LONG',
    /** The reason holds a NUL character, which the database does not keep (`422`). */
    TENANT_DELETION_REASON_INVALID_CHARACTER: 'TENANT_DELETION_REASON_INVALID_CHARACTER',
    /**
     * No deletion of a tenant with the id `params.tenantId` has begun (`404`).
     * A halted deletion is resumed by the tenant's id and not by its slug: the
     * tenant's row may be gone by then. The server log and the subscriber's
     * record name the id.
     */
    TENANT_DELETION_NOT_FOUND: 'TENANT_DELETION_NOT_FOUND',
    /**
     * The deletion of the tenant closed on `params.closedOn` (`409`): nothing
     * is left to resume.
     */
    TENANT_DELETION_CLOSED: 'TENANT_DELETION_CLOSED',
    /**
     * The deletion of the tenant is not halted over its commercial record
     * (`409`): it is under way, or was resumed already, and the next run goes on
     * with it by itself as soon as nothing else holds it.
     */
    TENANT_DELETION_NOT_HALTED: 'TENANT_DELETION_NOT_HALTED',
    /**
     * Parts of the subscriber's commercial record, `params.lost`, are still
     * missing, and the loss was not accepted (`409`, `SC-PRIV-031`). The
     * operator puts them back first, or accepts the loss with a written reason.
     */
    TENANT_DELETION_RECORD_STILL_SHORT: 'TENANT_DELETION_RECORD_STILL_SHORT',
    /**
     * A loss was accepted, or a reason given for one, although nothing of the
     * commercial record is missing any more (`409`). The record of a deletion
     * keeps neither then, so it is resumed without them.
     */
    TENANT_DELETION_NO_LOSS_TO_ACCEPT: 'TENANT_DELETION_NO_LOSS_TO_ACCEPT',
    /** A loss is accepted with no reason, or with nothing but spaces (`422`). */
    TENANT_DELETION_LOSS_REASON_REQUIRED: 'TENANT_DELETION_LOSS_REASON_REQUIRED',
} as const;
export type TenantDeletionErrorCode =
    (typeof TENANT_DELETION_ERROR_CODES)[keyof typeof TENANT_DELETION_ERROR_CODES];

/**
 * Codes of the mark a database carries as its installation's own
 * (`SC-PRIV-021`): the identifier the operator marks it with has to be the one
 * the environment of the marking process names, and a mark that stands is
 * replaced only on purpose.
 */
export const INSTALLATION_ERROR_CODES = {
    /**
     * The identifier given is not the one the environment of this process
     * names (`400`); `given` and `environment` say both. A database marked so
     * would hold every deletion of this environment from then on.
     */
    INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS: 'INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS',
    /**
     * The database is marked as another installation already, `marked` (`409`).
     * Nothing was written; replacing the mark, as after restoring a backup into
     * another environment, is its own deliberate step.
     */
    INSTALLATION_MARKED_OTHERWISE: 'INSTALLATION_MARKED_OTHERWISE',
    /**
     * The mark changed between reading it and replacing it — somebody else
     * marked the database meanwhile (`409`). Nothing was written; read it again.
     */
    INSTALLATION_MARK_MOVED: 'INSTALLATION_MARK_MOVED',
    /**
     * The installation has issued a document in the operation `issued`, and
     * its mark is asked to say `requested` (`409`): an installation's
     * operation is fixed with its first document (`SC-AUD-023`). Nothing was
     * written.
     */
    INSTALLATION_OPERATION_FIXED: 'INSTALLATION_OPERATION_FIXED',
    /**
     * The mark is asked to say the operation `requested` in place of
     * `standing`, and the documents the installation issued cannot be read
     * here, so nothing shows that none exists (`409`, `SC-AUD-023`). Nothing
     * was written.
     */
    INSTALLATION_DOCUMENTS_NOT_READABLE: 'INSTALLATION_DOCUMENTS_NOT_READABLE',
} as const;
export type InstallationErrorCode =
    (typeof INSTALLATION_ERROR_CODES)[keyof typeof INSTALLATION_ERROR_CODES];

/** Codes of the installation's tax adapter (ADR 0013). */
export const TAX_ERROR_CODES = {
    /**
     * The tax adapter answers that it does not support the subscriber's case;
     * `adapter` names it and `reason` is its sentence. Nothing is concluded with
     * a guessed tax (`SC-PRIC-039`).
     */
    TAX_TREATMENT_NOT_SUPPORTED: 'TAX_TREATMENT_NOT_SUPPORTED',
    /**
     * The tax adapter needs the VAT identification number checked to treat the
     * case, and the check did not complete — the service is unavailable, timed
     * out, or answered in a way the adapter cannot read (`503`). Nothing is
     * decided in the subscriber's favour on a number not checked
     * (`SC-PRIC-040`): try again later. `adapter` names the adapter and
     * `reason` says why.
     */
    TAX_VAT_ID_CHECK_NOT_COMPLETED: 'TAX_VAT_ID_CHECK_NOT_COMPLETED',
    /**
     * A VAT identification number was to be checked, and `config/saas.yaml`
     * names no tax adapter, which is what names the service to check with
     * (`409`).
     */
    TAX_VAT_ID_CHECK_NOT_AVAILABLE: 'TAX_VAT_ID_CHECK_NOT_AVAILABLE',
} as const;
export type TaxErrorCode = (typeof TAX_ERROR_CODES)[keyof typeof TAX_ERROR_CODES];

/**
 * Every exception code the platform emits, in one object.
 *
 * Group membership is presentational — the wire format is the bare string, so
 * a code may be moved between groups without breaking consumers. Renaming or
 * removing one may not.
 */
export const PLATFORM_ERROR_CODES = {
    ...SETUP_ERROR_CODES,
    ...AUTH_ERROR_CODES,
    ...PROMO_ERROR_CODES,
    ...CATALOG_ERROR_CODES,
    ...BILLING_ERROR_CODES,
    ...CONTRACT_ERROR_CODES,
    ...INVOICE_ERROR_CODES,
    ...SUBSCRIBER_ERROR_CODES,
    ...REGISTRATION_ERROR_CODES,
    ...PAYMENT_ERROR_CODES,
    ...SETTINGS_ERROR_CODES,
    ...MAINTENANCE_ERROR_CODES,
    ...TENANT_ACCESS_ERROR_CODES,
    ...TENANT_DELETION_ERROR_CODES,
    ...INSTALLATION_ERROR_CODES,
    ...TAX_ERROR_CODES,
} as const;

export type PlatformErrorCode =
    | SetupErrorCode
    | AuthErrorCode
    | PromoErrorCode
    | CatalogErrorCode
    | BillingErrorCode
    | ContractErrorCode
    | InvoiceErrorCode
    | SubscriberErrorCode
    | RegistrationErrorCode
    | PaymentErrorCode
    | SettingsErrorCode
    | MaintenanceErrorCode
    | TenantAccessErrorCode
    | TenantDeletionErrorCode
    | InstallationErrorCode
    | TaxErrorCode;

/**
 * Shape of a coded error response.
 *
 * Note what NestJS does with this: throwing an exception with a string
 * argument yields `{ message, error, statusCode }`, whereas throwing it with
 * an object passes that object through verbatim. Coded errors therefore carry
 * no `error`/`statusCode` field in the body — the HTTP status is on the
 * response itself, which is where a client should read it.
 */
export interface PlatformErrorBody {
    /** Stable machine-readable discriminator. Resolve i18n by this. */
    code: PlatformErrorCode;
    /** English developer-facing fallback. Do not parse it. */
    message: string;
    /**
     * Named values interpolated into `message`, so a consumer can render a
     * translated sentence without scraping the ids back out of the text.
     */
    params?: Record<string, unknown>;
    /**
     * The names in `params` whose values are days (`YYYY-MM-DD`) the server
     * named in the installation's zone, which a page writes with its own date
     * formatter (`writeDayParams`, `SC-UI-028`).
     */
    dayParams?: readonly string[];
    /**
     * The names in `params` whose values are amounts in the currency
     * `params.currency` names, which a page writes as it writes money
     * (`writeMoneyParams`, `SC-UI-033`).
     */
    moneyParams?: readonly string[];
    /**
     * Set where a plan chosen, or a return after an end, is refused because the
     * change the tenant scheduled before it is due and its contract is refused,
     * or that of a retirement's move the change waits for: the plan that change
     * leads to. `code` and `params` are then the contract's, and say what has to
     * be put right first.
     */
    scheduledChange?: { readonly planKey: string };
}
