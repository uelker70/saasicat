// Default English texts for every error code, shipped so a consumer has
// something readable without translating every code first.
//
// This is where a refusal is worded: `codedError()` and `refusal()` take the
// `message` they send from here and fill the `{name}` placeholders with the
// values beside it. A sentence written out in the server instead says why in
// front of it (`// Own words: …`), and `a-refusal-is-worded-once.test` refuses
// one that does not. The readers are tenants and operators, so the words are
// the ones the pages use.
//
// `Record<PlatformErrorCode, string>` over a closed union is what keeps this
// file and its German counterpart in step: a code with no text here is a
// compile error, and so is a text for a code that no longer exists. What the
// type cannot check is that both locales interpolate the SAME placeholders —
// `error-messages.test` does that, and it is the failure worth having, because
// a drifted placeholder renders as `{waitSeconds}` at the reader.
//
// A consumer overlays its own catalogue on top; see `resolveErrorMessage`.

import { FEATURE_NOT_LICENSED } from './upsell.types.js';

import type { PlatformErrorBody, PlatformErrorCode } from './error-codes.js';

export const ERROR_MESSAGES_EN: Record<PlatformErrorCode, string> = {
    // ── setup ──
    SETUP_DISABLED: '{envVar} is not set — setup is disabled.',
    INVALID_SETUP_TOKEN: 'The setup token is not valid.',
    SETUP_ALREADY_DONE: 'Setup has already been completed.',
    INVALID_EMAIL: 'That is not a valid email address.',
    EMAIL_EXISTS: 'An account with this email address already exists.',
    // ── auth ──
    NOT_AUTHENTICATED: 'Not authenticated',
    NO_TENANT_ASSIGNED: 'No tenant assigned',
    TENANT_CONTEXT_MISSING: 'The request does not say which tenant or which user it is for.',
    TENANT_ADMIN_REQUIRED: 'Only an administrator of your account may do this.',
    BILLING_PERMISSION_REQUIRED: 'This part of the billing area requires the billing permission.',
    SUPER_ADMIN_REQUIRED: 'Only administrators of the platform may do this.',
    MFA_NOT_SET_UP:
        "The second factor is not set up for this account yet. It is set up on the application's command line.",
    MFA_REQUIRED: 'Please enter the code from the authenticator app.',
    MFA_FAILED: 'The code is not valid.',
    AUTH_GUARDS_NOT_CONFIGURED: 'TenantBillingModule.forRoot.authGuards is not configured.',
    // ── catalog ──
    PLAN_HAS_DRAFTS:
        'Plan “{planKey}” still has open drafts ({draftCount}). It can be deleted once they are discarded.',
    PLAN_HAS_PUBLISHED_VERSIONS:
        'Plan “{planKey}” cannot be deleted, because it has been published and subscriptions may run on its versions (published versions: {publishedCount}, not replaced: {liveCount}, replaced: {supersededCount}).',
    PLAN_HARD_DELETE_NOT_IMPLEMENTED: 'This installation cannot delete plans.',
    PLAN_VERSION_ALREADY_PUBLISHED:
        'This plan version ({versionId}) is already published. It can neither be published again nor discarded.',
    PLAN_VERSION_NOT_EDITABLE:
        'This plan version ({versionId}) can no longer be changed. A draft can be, and so can the newest version while it is not on sale yet and no subscription runs on it.',
    PLAN_VERSION_REGRESSION:
        'This plan version takes something away or costs more: a feature is missing, a quota is lower or a price is higher. To publish it, confirm explicitly that this is intended.',
    PLAN_VERSION_ZERO_PRICE:
        'The monthly or the yearly price of this plan version is 0.00. To publish it, confirm explicitly that the price is meant.',
    PLAN_VERSION_DISCARD_NOT_IMPLEMENTED: 'This installation cannot discard drafts.',
    PLAN_VERSION_NOT_PUBLISHED:
        'This plan version ({versionId}) is still a draft. It is not sold, so there is no sale to end.',
    PLAN_VERSION_SUPERSEDED:
        'A successor to this plan version ({versionId}) is already published. Its sale ends by itself the day before the successor applies.',
    PLAN_VERSION_VALID_FROM_REQUIRED: '“Valid from” is missing. Please give a date to publish.',
    PLAN_VERSION_VALID_FROM_INVALID:
        '“Valid from” ({validFrom}) is not a date in the form YYYY-MM-DD.',
    PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS:
        '“Valid from” ({validFrom}) must be after the “Valid from” of the previous version ({previousValidFrom}).',
    PLAN_VERSION_VALID_FROM_NOT_GAPLESS:
        'The previous version is valid until {previousValidUntil}. The new one has to start the day after, on {requiredValidFrom}. Given was {received}.',
    PLAN_VERSION_VALID_FROM_NOT_FUTURE:
        'The plan version is published but not on sale yet. Its “Valid from” ({validFrom}) therefore has to stay in the future.',
    PLAN_VERSION_VALID_UNTIL_INVALID:
        '“Valid until” ({validUntil}) is not a date in the form YYYY-MM-DD.',
    PLAN_VERSION_VALID_UNTIL_BEFORE_FROM:
        '“Valid until” ({validUntil}) must be after “Valid from” ({validFrom}).',
    PLAN_TERMINATE_INVALID_DATE: 'The last day of sale is not a valid date.',
    PLAN_TERMINATE_DATE_NOT_FUTURE: 'The last day of sale ({endsAt}) must not be in the past.',
    PLAN_TERMINATE_NOT_IMPLEMENTED: 'This installation cannot end the sale of a version.',
    PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES:
        'Subscriptions still move to version {version} of {planKey}, so it can end on {date} at the earliest.',
    PLAN_TERMINATE_WHILE_MOVES_OVERDUE:
        'Subscriptions whose move to version {version} of {planKey} is overdue: {count}. This version cannot end until all of them have moved.',
    PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED:
        'Subscriptions not yet told that they move to version {version} of {planKey}: {count}. This version cannot end until all of them have been told.',
    BUNDLE_VERSION_ALREADY_PUBLISHED:
        'This add-on version ({versionId}) is already published. It can neither be published again nor discarded.',
    BUNDLE_VERSION_NOT_EDITABLE:
        'This add-on version ({versionId}) can no longer be changed. A draft can be, and so can the newest version while it is not on sale yet and no subscription runs on it.',
    BUNDLE_VERSION_NOT_PUBLISHED:
        'This version of the add-on is not published and cannot be booked.',
    BUNDLE_VERSION_SUPERSEDED: 'This version of the add-on is no longer sold.',
    BUNDLE_VERSION_NOT_YET_ON_SALE:
        'This version of the add-on goes on sale on {validFrom} and cannot be booked before.',
    BUNDLE_DELETED: 'This add-on has been deleted from the catalogue and cannot be booked.',
    BUNDLE_VERSION_REGRESSION:
        'This add-on version takes something away or costs more: a feature is missing, a quota is lower or a price is higher. To publish it, confirm explicitly that this is intended.',
    BUNDLE_VERSION_ZERO_PRICE:
        'The monthly or the yearly price of this add-on version is 0.00. To publish it, confirm explicitly that the price is meant.',
    BUNDLE_VERSION_NO_PRICE:
        'This add-on version cannot be published without a price: neither a base price nor any plan override resolves one.',
    BUNDLE_VERSION_NOT_PRICED_FOR_PLAN:
        'This add-on is offered with plan “{planKey}” but has no price for a billing cycle that plan is sold in ({billingCycle}). Enter the price, or take the plan out of the selection.',
    BUNDLE_VERSION_DISCARD_NOT_IMPLEMENTED: 'This installation cannot discard drafts.',
    BUNDLE_VERSION_VALID_FROM_REQUIRED:
        'A published add-on version needs “Valid from”. Please give a date in the future.',
    BUNDLE_VERSION_VALID_FROM_INVALID:
        '“Valid from” ({validFrom}) is not a date in the form YYYY-MM-DD.',
    BUNDLE_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS:
        '“Valid from” ({validFrom}) must be after the “Valid from” of the previous version ({previousValidFrom}).',
    BUNDLE_VERSION_VALID_FROM_NOT_GAPLESS:
        'The previous version is valid until {previousValidUntil}. The new one has to start the day after, on {requiredValidFrom}. Given was {received}.',
    BUNDLE_VERSION_VALID_FROM_NOT_FUTURE:
        'The add-on version is published but not on sale yet. Its “Valid from” ({validFrom}) therefore has to stay in the future.',
    BUNDLE_VERSION_VALID_UNTIL_INVALID:
        '“Valid until” ({validUntil}) is not a date in the form YYYY-MM-DD.',
    BUNDLE_VERSION_VALID_UNTIL_BEFORE_FROM:
        '“Valid until” ({validUntil}) must be after “Valid from” ({validFrom}).',
    FEATURE_REPLACES_CYCLE:
        'In the application, features replace each other in a circle: {cycle}. Versions cannot be compared until this is corrected in the code of the application.',
    STRICT_MODE_VIOLATIONS:
        'The check found something in this version that does not exist in the application or the catalogue, or is not approved.',
    PLAN_NOT_FOUND: 'Plan “{planId}” was not found.',
    PLAN_VERSION_NOT_FOUND: 'Version “{versionId}” of the plan was not found.',
    BUNDLE_NOT_FOUND: "Add-on '{bundleId}' not found",
    BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING:
        'Bookings still to move onto a version of {bundleKey}, as a retirement told them: {count}. The add-on can be deleted once all of them have moved.',
    BUNDLE_VERSION_NOT_FOUND: 'This version of the add-on was not found.',
    FEATURE_NOT_FOUND: "Feature '{featureKey}' not found",
    QUOTA_NOT_FOUND: "Quota '{quotaKey}' not found",
    PROMOTION_NOT_FOUND: 'This promotion no longer exists. Please reload the page.',
    PROMOTION_VALUE_INVALID:
        "The value of a promotion of type '{type}' is not one its type takes: a percentage above 0 and at most 100, an amount above 0, an introductory price of at least 0 for a whole number of months, or a whole number of free months.",
    MARKETING_PROJECTION_NOT_FOUND:
        'The details for the pricing page ({projectionId}) were not found.',
    PLAN_ALREADY_EXISTS: 'The key “{planKey}” already exists.',
    BUNDLE_ALREADY_EXISTS: "Add-on '{bundleKey}' already exists",
    MARKETING_PROJECTION_ALREADY_EXISTS:
        'Details for the pricing page already exist here ({targetType}/{targetVersionId}/{locale}). Reload the page and change the existing ones.',
    PLAN_DRAFT_ALREADY_EXISTS:
        "Plan '{planKey}' already has a draft version v{draftVersion}; publish or discard it first",
    BUNDLE_DRAFT_ALREADY_EXISTS:
        "Add-on '{bundleKey}' already has a draft version v{draftVersion}; publish or discard it first",
    QUOTA_NOT_IN_DISCOVERY_SNAPSHOT:
        'The code names no quota “{quotaKey}”, so it cannot be approved.',
    DISCOVERY_STATUS_TRANSITION_INVALID: "Transition '{from}' → '{to}' is not allowed",
    DISCOVERY_NOT_INITIALIZED:
        'Approving is possible only once the features have been read from the code.',
    // ── catalogue import ──
    PLAN_CATALOG_UNREADABLE:
        'That file is not a plan catalog — it could not be read as one. Check that it is the YAML your app declares its plans in.',
    PLAN_CATALOG_INVALID: 'The plan catalog was read, and then rejected: {message}',
    // ── billing ──
    BUNDLE_ALREADY_SUBSCRIBED: 'This add-on is already booked on this subscription.',
    BUNDLE_INCOMPATIBLE_WITH_PLAN:
        'This add-on cannot be booked on the {planKey} plan. The plans that can book it: {allowedPlanKeys}.',
    BUNDLE_NOT_SELF_SERVICE:
        'This add-on is only available under a special contract. Please contact your provider.',
    BUNDLE_CYCLE_EXCEEDS_PLAN:
        'A yearly add-on cannot run beside a monthly plan: it would still be committed on every day the plan could end.',
    BUNDLE_NOT_PRICED_FOR_THIS_PLAN:
        'This add-on has no price for the {planKey} plan in this billing cycle, so it cannot be booked here.',
    BUNDLE_ALREADY_COVERED:
        'Every feature of {bundleName} is already included in {coveredBy}. Booking it would mean paying for them twice.',
    BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN:
        'This add-on cannot run on the {planKey} plan, which the subscription moves to with effect from {from}.',
    BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE:
        'A yearly add-on cannot run beside the monthly billing the subscription moves to with effect from {from}.',
    BUNDLE_COVERED_ON_UPCOMING_PLAN:
        'From {from}, when the subscription changes, every feature of {bundleName} is included in {coveredBy}. Booking it would mean paying for them twice.',
    SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED: 'This add-on is already cancelled.',
    SUBSCRIPTION_BUNDLE_VERSION_MOVED:
        'This add-on has moved to another version or on to its next billing period, or its version switch has changed, meanwhile, so it was not ended.',
    SUBSCRIPTION_BUNDLE_NOT_CANCELLED:
        'This add-on is not cancelled (booking {subscriptionBundleId}).',
    SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE:
        'The cancellation is already in effect. Book the add-on again.',
    SUBSCRIPTION_NOT_FOUND: 'No subscription for tenant {tenantId}',
    SUBSCRIPTION_TENANT_MISMATCH: 'Subscription does not belong to the tenant',
    SUBSCRIPTION_BUNDLE_NOT_FOUND: 'This add-on booking was not found ({subscriptionBundleId}).',
    TENANT_NOT_FOUND: 'Tenant {slug} not found',
    NO_ACTIVE_PLAN_VERSION: 'No version of plan {planId} is on sale as of {asOf}.',
    BOUND_PLAN_VERSION_UNREADABLE:
        'The plan version this subscription is bound to ({planVersionId}) cannot be read for plan "{planKey}", so no change can be quoted.',
    PLAN_NOT_IN_CATALOG: 'Plan "{planKey}" is not in the catalog',
    PLAN_NOT_SELF_SERVICE:
        '{planName} is only available under a special contract. Please contact your provider.',
    PLAN_NOT_SOLD_IN_CYCLE:
        '{planName} has no price for this billing rhythm and cannot be booked in it.',
    PLAN_CHANGE_BLOCKED: 'The plan change is blocked.',
    SUBSCRIPTION_CHANGED:
        'This subscription changed while the request was being decided. Reload it.',
    NO_SUBSCRIPTION: 'This tenant has no subscription to cancel.',
    CANCELLATION_TERMS_CHANGED:
        'The cancellation changed since it was shown. Look at it again before confirming it.',
    VERSION_OFFER_CHANGED:
        'The offer changed since it was shown. Look at the current one before switching.',
    PLAN_CHANGE_QUOTE_CHANGED:
        'This plan changed since it was shown. Look at it again before changing to it.',
    PLAN_CHANGE_VERSION_NOT_NAMED: 'A plan change has to name the version its preview showed.',
    VERSION_SWITCH_AFTER_CANCELLATION:
        'This subscription ends before this version would take effect, so it cannot be switched to.',
    VERSION_ENDS_BEFORE_SWITCH:
        'This version stops being sold before it would take effect, so it cannot be switched to.',
    PLAN_CHANGE_CONTRACT_NOT_WRITTEN:
        'The contract for this change could not be written, so nothing was changed. Please try again later.',
    BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN:
        'The add-on was not changed because its contract could not be saved. Please try again.',
    RETIREMENT_TERMS_NOT_CONFIRMED:
        'Retiring a version for running subscriptions needs a clause in your terms. Set tenantBilling.orderlyRetirement.termsConfirmed in config/saas.yaml once they carry it.',
    RETIREMENT_VERSION_ON_SALE:
        'Version {version} of {planKey} is still on sale. End its sale first, so nobody books it after the announcement.',
    RETIREMENT_REPLACEMENT_NOT_ON_SALE:
        'Version {version} of {planKey} is not on sale, so subscriptions cannot continue on it.',
    RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM:
        'Subscriptions billed in a rhythm that version {version} of {planKey} has no price for: {count}. They cannot continue on this version.',
    RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES:
        'Subscriptions with an add-on that cannot run on version {version} of {planKey}: {count}. They cannot continue on this version.',
    RETIREMENT_REPLACEMENT_ENDS_ADD_ONS:
        'Subscriptions with an add-on that version {version} of {planKey} includes whole: {count}. Such an add-on ends on the day of the move.',
    RETIREMENT_REPLACEMENT_IS_RETIRED: 'A version cannot be its own replacement.',
    RETIREMENT_NOTHING_AFFECTED:
        'No running subscription is on version {version} of {planKey}, so there is nobody to tell.',
    RETIREMENT_WITHIN_TWELVE_MONTHS:
        'Already reached by a retirement within the last twelve months: {count}. A subscription is reached at most once a year.',
    RETIREMENT_PREVIEW_CHANGED:
        'The subscriptions this retirement reaches changed since they were shown. Look at them again before announcing it.',
    BUNDLE_RETIREMENT_VERSION_ON_SALE:
        'Version {version} of {bundleKey} is still on sale. Publish the version that replaces it, and retire this one once its sale has ended, so nobody books it after the announcement.',
    BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE:
        'Version {version} of {bundleKey} is not on sale, so bookings cannot continue on it.',
    BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE:
        'The replacement is a version of {replacementBundleKey}, not of {bundleKey}. A booking continues on a version of its own add-on.',
    BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN:
        'Bookings beside a plan that version {version} of {bundleKey} cannot run beside: {count}. They cannot continue on this version.',
    BUNDLE_RETIREMENT_REPLACEMENT_COVERED:
        'Bookings beside a plan or add-ons that already include every feature of version {version} of {bundleKey}: {count}. On this version they would pay for those features twice.',
    BUNDLE_RETIREMENT_NOTHING_AFFECTED:
        'No running booking is on version {version} of {bundleKey}, so there is nobody to tell.',
    BUNDLE_RETIREMENT_REINSTATE_REFUSED:
        'Version {version} of {bundleKey} is being retired, and this booking ends before it would move. Book version {replacementVersion} from {bookableFrom}, when this booking has ended.',
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN:
        'Version {version} of {bundleKey} is being retired, and this booking ends before it would move. Version {replacementVersion}, which replaces it, cannot run beside your plan, or beside one your subscription is set to move to.',
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED:
        'Version {version} of {bundleKey} is being retired, and this booking ends before it would move. Your plan and add-ons already include every feature of version {replacementVersion}, which replaces it.',
    BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS:
        'Version {version} of {bundleKey} is being retired, and this booking ends before it would move. Your subscription ends by then as well.',
    BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES:
        '{bundleName} moves to its new version on {date}, and your plan changes before then, so the price a switch would keep is not known yet. Switch once your plan has changed, or let it move on that date.',
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED:
        'Every feature of the new version of {bundleName} is already included in {coveredBy}, so switching to it would mean paying for them twice. You need not do anything: on {date} this is looked at again, and {bundleName} ends then instead of moving where your plan and your other add-ons still include it. You can cancel it sooner.',
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA:
        'Every feature of the new version of {bundleName} is already included in {coveredBy}, so switching to it would mean paying for them twice. It still moves to the new version on {date}, because it adds to your quotas: cancel {bundleName} if you do not need them.',
    BUNDLE_VERSION_OFFER_CHANGED:
        'The offer changed since it was shown. Look at the current one before switching.',
    FEATURE_WITHDRAWAL_UNAVAILABLE:
        'Withdrawing a feature is not offered here: the stores cannot list everybody a withdrawal reaches.',
    FEATURE_WITHDRAWAL_FEATURE_UNKNOWN: 'The catalogue knows no feature {featureKey}.',
    FEATURE_WITHDRAWAL_DATE_IN_PAST:
        'A feature is withdrawn from now on or from a later date, never from a date already past.',
    FEATURE_WITHDRAWAL_OPEN:
        '{featureKey} is withdrawn already, and that withdrawal is not lifted. Lift it before announcing another.',
    FEATURE_WITHDRAWAL_OVERLAPS:
        '{featureKey} is withdrawn until {date}. Another withdrawal can begin on that date at the earliest.',
    FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED:
        'The reduction for {key} billed {billingCycle} names nothing this withdrawal reaches.',
    FEATURE_WITHDRAWAL_REDUCTION_NAMED_TWICE:
        'The reduction for {key} billed {billingCycle} is named twice.',
    FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE:
        'The reduction for {key} billed {billingCycle} is more than the lowest price it reduces, {price}.',
    FEATURE_WITHDRAWAL_PREVIEW_CHANGED:
        'The subscriptions this withdrawal reaches changed since they were shown. Look at them again before announcing it.',
    FEATURE_WITHDRAWAL_NOT_FOUND: 'Feature withdrawal {withdrawalId} not found.',
    FEATURE_WITHDRAWAL_ALREADY_LIFTED: 'This withdrawal is lifted already, from {date}.',
    FEATURE_WITHDRAWAL_NOT_TOLD_YET:
        'Nobody has been told of this withdrawal yet, and it is not lifted before they are. Try again in a moment.',
    FEATURE_WITHDRAWAL_LIFT_IN_PAST:
        'A withdrawal is lifted from now on or from a later date, never from a date already past.',
    FEATURE_WITHDRAWAL_NOT_IN_EFFECT:
        '{featureKey} is not withdrawn now, so nothing can be ended at once because of it.',
    FEATURE_WITHDRAWAL_DOES_NOT_REACH:
        'This withdrawal does not reach your subscription, or no longer this booking.',
    FEATURE_WITHDRAWAL_ALREADY_ENDED: 'This has ended already.',
    FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED:
        'Your cancellation is recorded and cannot be brought forward here: it runs until {lastDay}, and until then the reduction applies.',
    FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN:
        'The contract without this add-on could not be written, so it was not ended. Please try again later.',
    RETIREMENT_SWITCH_NOT_PENDING:
        'No retirement of your version is waiting for its date, so there is nothing to switch to.',
    RETIREMENT_SWITCH_IN_TRIAL: 'The switch opens when your trial ends.',
    RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW:
        '{bundleName} cannot run on {planName} and runs until {lastDay} at the earliest. Once it is cancelled, the switch can be made from {until}.',
    RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW:
        '{bundleName} continues on version {version} from {from}, which cannot run on {planName}. Once it is cancelled, the switch can be made.',
    RETIREMENT_SWITCH_NOT_OPEN:
        'This subscription cannot switch now: a change is scheduled, it has ended, or its plan is held for a special contract.',
    RETIREMENT_SWITCH_CHANGED:
        'The retirement changed since it was shown. Look at it again before switching.',
    SUBSCRIPTION_ENDED: 'This subscription has ended, so it can no longer be changed.',
    SUBSCRIPTION_CONCLUDED_FROM_OFFER:
        'This subscription was concluded through an offer, so onboarding does not set its plan again. Change the plan on the plan page.',
    TRIAL_NOT_RUN_OUT:
        'There is no trial here that ran out unbought for this call to end: it is still running, and a later call ends it once it has run out; or it converted or ended another way, and then any end is recorded on its own.',
    TRIAL_STILL_RUNNING:
        'This trial is still running. It can be converted into a paid subscription once it has ended.',
    TRIAL_CANCELLED: 'This trial was cancelled, so it is not converted into a paid subscription.',
    SUBSCRIPTION_IS_NO_TRIAL: 'This subscription is no trial, so there is nothing to convert.',
    TRIAL_CONVERSION_START_OUT_OF_RANGE:
        'Paid time begins when the trial ended at the earliest, and now at the latest.',
    TRIAL_CONTRACT_NOT_BEGUN:
        'The contract concluded for this subscription has not begun yet. The trial can be converted from the day it begins.',
    TRIAL_CONTRACT_ENDED:
        'The contract of this subscription has ended since the trial did, and none runs now. The trial can be converted from the moment the contract ended, by naming it as the start of paid time (`from`).',
    PLAN_LOCKED:
        'You have a special contract ({planName}). To change your plan, please contact your provider.',
    QUOTA_OVER_TARGET:
        'Current usage {used} exceeds the limit of {targetMax} ({quotaKey}) you would have on the {planName} plan. Please reduce usage first.',
    FEATURE_LOST:
        'Switching means losing access to one feature. The change deletes no data; a larger plan makes it usable again.',
    FEATURES_LOST:
        'Switching means losing access to {count} features. The change deletes no data; a larger plan makes it usable again.',
    NO_CHANGE: 'Target plan and billing cycle already match the current state.',
    CANCELLATION_LOCKS_THE_CYCLE:
        'This subscription is cancelled, so its billing cycle cannot change. The plan can — keep the current cycle to change it today.',
    ADD_ON_ENDS_WITH_CHANGE:
        '{bundleName} is included in {coveredBy}. Your add-on ends with this change, and we credit you {creditNet} {currency} for the time after that.',
    ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT:
        '{bundleName} is included in {coveredBy}, so your add-on ends with this change.',
    ADD_ON_ENDED_AT_RETIREMENT:
        '{bundleName} was to be included in {coveredBy} from {date}, as your current version is retired. Your add-on therefore ends as of that day, and we credit you {creditNet} {currency} for the time after that. If your new choice does not include it, you can book it again afterwards.',
    ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT:
        '{bundleName} was to be included in {coveredBy} from {date}, as your current version is retired. Your add-on therefore ends as of that day. If your new choice does not include it, you can book it again afterwards.',
    ADD_ON_ENDS_WITH_BOOKING:
        '{coveredBy} includes every feature of {bundleName}. {bundleName} ends with this booking, and {creditNet} {currency} of what you paid for it is credited.',
    ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT:
        '{coveredBy} includes every feature of {bundleName}, so {bundleName} ends with this booking.',
    ADD_ON_OVERLAPS_UNTIL:
        '{bundleName} is cancelled and runs until {lastDay}; until then you pay for its features twice, once in {coveredBy}.',
    ADD_ON_ENDS_AT_SCHEDULED_CHANGE:
        '{coveredBy} includes every feature of {bundleName}, so {bundleName} ends on {date}, when the change takes effect.',
    ADD_ON_FEATURES_IN_PLAN:
        '{coveredBy} already includes every feature of {bundleName}. {bundleName} carries on for the quota it adds.',
    CYCLE_SHORTENS_AT_TERM_END:
        'A monthly {planName} cannot start inside the yearly term you are in. The upgrade takes effect when that term ends; to have it today, keep the yearly cycle.',
    BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE:
        '{bundleName} is billed yearly and runs until {lastDay} at the earliest, which a monthly plan cannot carry. Once it is cancelled, a change that takes effect on or after {until} goes through — or keep the yearly cycle.',
    BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN:
        '{bundleName} cannot run on {planName} and runs until {lastDay} at the earliest. Once it is cancelled, a change that takes effect on or after {until} goes through — or choose another plan.',
    BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN:
        '{bundleName} continues on version {version} from {from}, which cannot run on {planName}. Cancel it, and the change goes through — or choose another plan.',
    REDUNDANT_FEATURES:
        'Your plan or another booked add-on already includes {count} of the features in this add-on. Booking it means paying for that twice.',
    MINIMUM_TERM_BINDS:
        'The minimum term extends beyond the end of the period — the cancellation only takes effect when the minimum term ends.',
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED:
        'This add-on needs features that neither your plan nor your other add-ons include: {features}.',
    ONBOARDING_CREATE_FAILED: 'The account could not be created. Please try again.',
    ONBOARDING_PROMO_NOT_AVAILABLE:
        'Your plan is active, but the code {promoCode} was not redeemed: codes cannot be redeemed here at the moment.',
    ONBOARDING_PROMO_NOT_REDEEMED:
        'Your plan is active, but the code {promoCode} could not be redeemed. Please contact support.',
    ONBOARDING_ADD_ON_RUNS_ON:
        '{bundleName} is included in your plan now, but was changed while the plan was being activated. The add-on keeps running beside it; cancel it if you no longer need it.',
    ONBOARDING_ADD_ONS_NOT_AVAILABLE:
        'Your plan is active, but the add-ons you chose were not booked: add-ons cannot be booked here at the moment.',
    ONBOARDING_ADD_ON_MOVED_MEANWHILE:
        '{bundleName} was not booked: an add-on it includes changed in the meantime. Please book it again.',
    ONBOARDING_ADD_ON_NOT_WRITTEN:
        '{bundleName} was not booked because of a technical error. Please book it again.',
    BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS:
        'Exactly one of bundleVersionId (add preview) or subscriptionBundleId (cancel preview) must be given.',
    SUBSCRIPTION_PK_MISSING:
        'The adapter returned a subscription usage record without an id. Pass the subscription primary key through (see SubscriptionUsageRecord.id).',
    LIMIT_EXCEEDED: 'The limit for {dimension} has been reached: {used} of {max}.',
    QUOTA_DIMENSION_UNKNOWN: 'Unknown quota dimension "{dimension}".',
    // ── promo ──
    PROMO_CODE_NOT_FOUND: 'Code not found',
    PROMO_CODE_ALREADY_EXISTS:
        'The code exists, or a deleted code carries it; a deleted code keeps its name.',
    PROMO_CODE_HAS_REDEMPTIONS:
        'The code has already been redeemed, or a running checkout holds it, so it cannot be deleted. Pause it instead.',
    PROMO_CODE_NOT_REDEEMABLE: 'Code cannot be redeemed: {reason}',
    PROMO_CODE_FORMAT_INVALID:
        'The code may only contain upper-case letters, digits, "-" and "_" (4–32 characters).',
    PROMO_PERCENT_OUT_OF_RANGE: 'The percentage must be between 0 and 100.',
    PROMO_AMOUNT_NOT_POSITIVE: 'The amount must be positive.',
    PROMO_ONE_OFF_WITH_DURATION: 'A one-off discount must not set a duration.',
    PROMO_DURATION_INVALID: 'Invalid duration (at most 24 months or billing periods).',
    PROMO_VALIDITY_WINDOW_INVALID: 'Invalid validity window.',
    PROMO_PLAN_NOT_DISCOUNTABLE: '{plan}-Plan cannot be discounted.',
    PROMO_MIN_AMOUNT_NOT_POSITIVE: 'The minimum plan gross amount must be positive.',
    PROMO_WOULD_PRODUCE_ZERO_INVOICE:
        'A discount given as an amount must stay below the lowest price of the chosen plans. Otherwise an invoice of 0 has to be allowed explicitly.',
    PROMO_MAX_REDEMPTIONS_LOWERED: 'The maximum number of redemptions cannot be lowered.',
    // ── contract ──
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED:
        'The contract states {stated} % in {field}, and the tax adapter decides {decided} %.',
    CONTRACT_CONFIRMATION_CHANGED:
        'The confirmation of contract {contractId} differs from the one recorded or archived for it ({rendered} instead of {recorded}); the first stays, and the next run settles which one the contract keeps.',
    CONTRACT_CONFIRMATION_MISMATCH:
        'The archived confirmation of contract {contractId} does not match the checksum recorded when it was rendered, and is not handed out.',
    CONTRACT_CONFIRMATION_NOT_ARCHIVED:
        'Contract {contractId} has no archived confirmation: it was written before confirmations, or its confirmation is still being made.',
    CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED:
        'Contract {contractId} does not say who its parties were when it was written — a migration copied them, or it names no issuer — so it is not confirmed.',
    CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL:
        'Subscriber {subscriberId} has no invoice email, so its contract confirmation cannot be sent; it is sent once one is entered.',
    CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED:
        'The terms of version {version}, which contract {contractId} records, are not in the archive, so its confirmation is not sent without them.',
    SUBSCRIPTION_INVOICE_CHARGE_INVOICED: "Charge '{chargeId}' already stands on an invoice.",
    SUBSCRIPTION_INVOICE_ALREADY_CANCELLED:
        'Invoice {number} is cancelled already. Where it was replaced, a mistake on its replacement is corrected by cancelling the replacement.',
    SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED:
        'Invoice {number} is cancelled only once its document is archived.',
    SUBSCRIPTION_INVOICE_IS_CANCELLATION:
        'Invoice {number} is a cancellation invoice, which is not cancelled itself.',
    SUBSCRIPTION_INVOICE_STATES_A_CREDIT:
        'Invoice {number} states a credit, which the subscriber was credited when it was issued; it is not cancelled.',
    SUBSCRIPTION_INVOICE_LINE_UNKNOWN: 'Invoice {number} has no line {position}.',
    SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE:
        'The cancellation of invoice {number} names line {position} twice.',
    SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE:
        'Line {position} of invoice {number} asks for nothing — a discount, a credit or a correction. A discount follows what it reduced.',
    SUBSCRIPTION_INVOICE_LINE_OWED_INVALID:
        'What is still owed of line {position} of invoice {number} is at least nothing and below the {standsAt} it stands at, in whole cents, not {owed}. A line owed in full is left out.',
    SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT:
        'Corrected so, the replacement of invoice {number} would ask for less than nothing ({totalGross}). A replacement asks for something, or there is none.',
    SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS:
        "The subscriber's record holds no invoice email: name an address to deliver the cancellation of invoice {number} to, and its replacement where there is one.",
    SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID:
        'The address to deliver the cancellation of invoice {number} to, and its replacement where there is one, is not an email address.',
    SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID:
        'The cancellation of invoice {number} needs a reason of one line and at most {max} characters, which both invoices name.',
    SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED:
        'What cancelling invoice {number} writes changed since it was shown. Look at it again before cancelling.',
    SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED:
        'Invoice {number} was moved to another subscriber by a join twice while it was being cancelled. Nothing was written; cancel it again.',
    SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF:
        'Of invoice {number}, {amount} is written off ({day}). An invoice written off is not cancelled.',
    SUBSCRIPTION_INVOICE_OWES_NOTHING:
        'Invoice {number} owes nothing that is still pursued: it is paid, cancelled, a cancellation invoice, states a credit or is written off for all it owes. Nothing was done.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID:
        'Writing off invoice {number} needs a reason of one line and at most {max} characters, which its record keeps.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE:
        'The subscriber of invoice {number} has a live tenant. An invoice is collected while its subscriber is a customer, and written off only once it is not.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY:
        'The deletion of a tenant of the subscriber of invoice {number} has begun and is not complete. Continue the deletion to its end, then write the invoice off.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY:
        'A collection of invoice {number}, or of an invoice it replaced, is on its way. Write it off once the gateway has answered.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY:
        'A payment made by a payment link for invoice {number}, or for an invoice it replaced, is on its way. Write it off only if the gateway answers that the payment failed.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE:
        'A payment link of invoice {number} can be used to the end of {through}. Write the invoice off after that day.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN:
        'The payment page of invoice {number}, or of an invoice it replaced, can still be paid on through {through}. Write the invoice off once the page has ended.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED:
        'Invoice {number} owes {owed} now, not what was shown. Look at it again before writing it off.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE:
        'The subscriber of invoice {number} has a live tenant, whose billing area offers to pay it. A payment link is mailed only once there is none.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY:
        'The deletion of a tenant of the subscriber of invoice {number} has begun and is not complete. Continue the deletion to its end, then send the payment link.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY:
        'A payment for invoice {number}, or for an invoice it replaced, is on its way. Send a payment link only if the gateway answers that it failed.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS:
        "There is no email address to send a payment link of invoice {number} to: the subscriber's record holds no invoice email. Write to the subscriber at the address on the invoice instead.",
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY:
        'Invoice {number} is in {currency}, and the payment gateway account takes {accountCurrency}. It cannot be paid by a payment link.',
    PAYMENT_LINK_NOT_SENT:
        'The payment link of invoice {number} could not be sent. Send it again; that sends a new link.',
    SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE:
        'The invoice lacks what the tax adapter {adapter} requires of it: {missing}. It is issued once that is supplied.',
    SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED:
        'Contract {contractId} does not say who its parties were when it was concluded — a migration copied them, or it names no issuer — so its charges are not invoiced.',
    SUBSCRIPTION_INVOICE_MANDATE_MISSING:
        'The direct debit {paymentMethodId} names no mandate reference, which has to be announced before it is debited. The invoice waits until the payment method is replaced.',
    SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD:
        'The subscriber {subscriberId} has no payment method in use. The invoice is collected once one is.',
    SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD:
        'The direct debit is announced once the subscriber has been told that collection {attemptKey} failed.',
    SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED:
        'The document of invoice {invoiceId} differs from the one recorded or archived for it ({rendered} instead of {recorded}); the first stays, and the next run settles which one the invoice keeps.',
    SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED:
        'The tax adapter {adapter} refuses the rendered invoice: {missing}. The invoice keeps its number and waits for a document that passes.',
    SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH:
        'The archived document of invoice {invoiceId} does not match the checksum recorded when it was rendered, and is not handed out.',
    SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED:
        'The document of invoice {invoiceId} is not archived yet.',
    SUBSCRIPTION_INVOICE_NOT_FOUND: "No invoice '{invoiceId}'.",
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED:
        'The register is read from one month to a later one, and {until} comes before {from}.',
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG:
        'The register shows at most {max} months at a time, and {from} to {until} spans {months}. Read a longer stretch a year at a time.',
    SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE:
        'An export is taken as of {latest} at the latest, five minutes before now, so that what was still being written is in it; {asOf} is later.',
    SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL:
        'Subscriber {subscriberId} has no invoice email, so its invoice cannot be sent; it is sent once one is entered.',
    SUBSCRIBER_CREDIT_NOT_FOUND: "No credit '{creditId}' of this tenant's subscriber.",
    SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT:
        'The credit {creditId} still owes {open}; nothing beyond that is paid out, and nothing was recorded.',
    SUBSCRIBER_PAYOUT_NOT_MADE_YET:
        'A payout is recorded once it left: {paidOn} is after today, {today}.',
    SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND: "Unmatched payment '{caseId}' not found",
    SUBSCRIBER_RECONCILIATION_CASE_CLOSED:
        'The case {caseId} was closed on {closedAt}; its note stands, and nothing was recorded.',
    CHECKOUT_OFFER_LINE_ITEMS_REQUIRED:
        'A checkout offer can yield only one contract, and only once its line items are frozen.',
    CHECKOUT_OFFER_PLAN_LINE_ITEM_REQUIRED: 'A checkout offer requires a frozen plan line item.',
    CHECKOUT_OFFER_BUNDLE_LINE_ITEMS_REQUIRED:
        'Every selected add-on requires a frozen add-on line item.',
    CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE:
        'At least one add-on from the offer can no longer be booked.',
    CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED:
        'The chosen add-ons need features that neither the plan nor another chosen add-on includes: {missingRequires}.',
    CHECKOUT_OFFER_PLAN_NOT_OFFERED:
        "Plan '{planKey}' is not offered with a {billingCycle} price at the moment.",
    CHECKOUT_OFFER_BUNDLE_NOT_OFFERED:
        'This add-on cannot be added to the offer (version {bundleVersionId}, reason: {reason}).',
    CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED:
        'The promo code cannot be applied to this offer ({reason}).',
    CHECKOUT_OFFER_PRICE_NOT_CURRENT:
        "The prices of checkout offer '{offerId}' no longer match the catalogue; create a new offer.",
    SUBSCRIPTION_CONTRACT_LINE_ITEMS_REQUIRED:
        'A subscription contract requires at least one line item.',
    SUBSCRIPTION_CONTRACT_PLAN_LINE_ITEM_REQUIRED:
        'A subscription contract requires exactly one plan base item.',
    SUBSCRIPTION_CONTRACT_INVALID_DATE: '{field} must be a valid date.',
    SUBSCRIPTION_CONTRACT_INVALID_WINDOW: 'effectiveUntil must be after effectiveFrom.',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH:
        "A line item's taxAmount must be exactly priceGross minus priceNet.",
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT:
        'A subscription contract states a tax rate of {taxRate} at {field}, which is not a percentage: a rate lies from 0 to 100, and a value between 0 and 1 is refused as a fraction.',
    SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START:
        'effectiveUntil must be after the effectiveFrom of the contract.',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH:
        'A line item must be booked in the currency its contract was priced in.',
    SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP:
        'The line items of a subscription contract add up to {lines} for {field}, but the contract states {stated}.',
    SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE:
        'A subscription contract states a discount of {amount} at {field}; a discount takes money off and is never negative.',
    CHECKOUT_OFFER_NOT_FOUND: "Offer '{offerId}' was not found.",
    CHECKOUT_OFFER_EXPIRED: "Offer '{offerId}' has expired.",
    CHECKOUT_OFFER_ALREADY_CONSUMED: "Offer '{offerId}' has already been accepted.",
    CHECKOUT_OFFER_NOT_CONSUMED:
        "CheckoutOffer '{offerId}' must be consumed before the contract is created",
    CHECKOUT_OFFER_CHANGED:
        "Checkout offer '{offerId}' changed while it was being concluded. Load it again.",
    CHECKOUT_OFFER_CONTRACT_IN_FORCE:
        "Checkout offer '{offerId}' concludes a first contract, and this tenant already has one. A running subscription changes through its plan and its add-ons.",
    CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION:
        "Checkout offer '{offerId}' names version {offeredVersion} of add-on '{bundleKey}', which this tenant has booked in version {bookedVersion} (booking {subscriptionBundleId}). Its version changes through the offer beside the add-on.",
    SUBSCRIPTION_CONTRACT_NOT_FOUND: "Subscription contract '{contractId}' not found",
    NO_ACTIVE_SUBSCRIPTION_CONTRACT: 'No active subscription contract for tenant {tenantId}',
    SUBSCRIPTION_CONTRACT_ALREADY_CLOSED: "Subscription contract '{contractId}' is already closed",
    SUBSCRIPTION_CONTRACT_CHANGED:
        "The contracts of tenant '{tenantId}' changed while a successor was being written or a contract was being ended, or one begins after the moment the successor would take effect, so it would run beside another. Nothing was written.",
    SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED:
        "Tenant '{tenantId}' has no contract in force at {at} for this change's contract to succeed, or its subscription has ended by then. A run concludes no contract in the subscriber's place, and none is written for a subscription that is over. Nothing was written.",
    // ── subscriber ──
    SUBSCRIBER_REQUIRED:
        "Tenant '{tenantId}' has no subscriber. Nothing is agreed or charged without the party to it: create the tenant's subscriber first.",
    SUBSCRIBER_ALREADY_EXISTS: "Tenant '{tenantId}' already has a subscriber.",
    SUBSCRIBER_NOT_FOUND: "Subscriber '{subscriberId}' not found",
    SUBSCRIBER_LEGAL_NAME_REQUIRED: 'A subscriber needs its legal name.',
    SUBSCRIBER_DETAIL_INVALID: "The subscriber's {field} is not valid.",
    SUBSCRIBER_IDENTITY_INCOMPLETE:
        "The subscriber's billing address is not complete yet: a contract names it only with street and number, postal code, city and country.",
    SUBSCRIBER_IDENTITY_NOT_A_CONTACT:
        "{field} is part of the subscriber's legal identity and changes only as a correction, with a reason.",
    SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE:
        '{field} is not changed here: this application keeps it elsewhere.',
    SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED:
        'A change of whether the subscriber is a business needs a reason.',
    SUBSCRIBER_VAT_ID_MISSING: 'The subscriber has no VAT identification number to check.',
    SUBSCRIBER_CORRECTION_REASON_REQUIRED: 'A correction of the legal identity needs a reason.',
    SUBSCRIBER_CORRECTION_ACTOR_REQUIRED:
        'A correction of the legal identity has to say who makes it.',
    SUBSCRIBER_CORRECTION_CHANGES_NOTHING:
        'The correction changes nothing: every value it names is already recorded.',
    SUBSCRIBER_JOIN_REASON_REQUIRED: 'Joining a subscriber into the one it had needs a reason.',
    SUBSCRIBER_JOIN_SAME_SUBSCRIBER: 'A subscriber cannot be joined into itself.',
    SUBSCRIBER_JOIN_ALREADY_JOINED:
        'Subscriber {customerNumber} was joined into another subscriber already; its record names which.',
    SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT:
        "Subscriber {customerNumber} has no live tenant, and a join brings a returning customer's new tenant to the subscriber it had.",
    SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT:
        'Subscriber {customerNumber} still has a live tenant ({tenantId}), and a subscriber has at most one. The link closes when the deletion of that tenant closes.',
    SUBSCRIBER_JOIN_DELETION_UNDER_WAY:
        'A tenant of subscriber {customerNumber} is being deleted. The subscriber can be joined once that deletion has closed.',
    SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY:
        'The details of subscriber {customerNumber} are being reduced to what its documents need. The subscriber can be joined once that has closed, which takes a few minutes as a rule.',
    SUBSCRIBER_JOIN_PREVIEW_CHANGED:
        'What the join would do changed since it was shown. Look at it again before joining.',
    SUBSCRIBER_JOIN_KEEP_REASON_INVALID:
        "Keeping invoice {number} written off at the join needs a reason of one line and at most {max} characters, which the join's record keeps.",
    SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE:
        'The join keeps an invoice ({invoiceId}) written off of which nothing stands written off at the earlier subscriber. Look at the join again.',
    SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE:
        'The join names invoice {number} twice to keep written off. Name each invoice once, with one reason.',
    SUBSCRIBER_JOINED:
        'Subscriber {customerNumber} was joined into another subscriber; its record stays as it was and takes no change.',
    SUBSCRIBER_TAKEOVER_IS_A_TRANSFER:
        'Another legal entity taking over a subscriber is a transfer, not a correction, and cannot be recorded as an edit.',
    SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT:
        'Whether the subscriber is a business is part of its tax origin and changes only as a recorded change that names who made it.',
    SUBSCRIBER_CHANGE_ACTOR_REQUIRED:
        "A change of the subscriber's details has to say who makes it.",
    // ── registration ──
    PENDING_REGISTRATION_NOT_FOUND:
        'This registration could not be found. It may have already been completed or discarded.',
    PENDING_REGISTRATION_EXPIRED: 'This registration has expired. Please start again.',
    INVALID_REGISTRATION_STATE:
        'This step is not available at the current stage of the registration.',
    OTP_INVALID: 'That code is not correct. Please check it and try again.',
    OTP_EXPIRED: 'That code has expired. Please request a new one.',
    OTP_LOCKED: 'Too many incorrect attempts. Please request a new code.',
    RATE_LIMITED: 'Too many attempts. Please try again in {retryAfterSeconds} seconds.',
    RESUME_TOKEN_INVALID: 'This resume link is no longer valid. Please request a new one.',
    RESUME_NOT_CONFIGURED: 'Resuming a registration is not available.',
    CONFIGURATOR_NOT_CONFIGURED: 'The configurator is not available.',
    CONFIG_NOT_SAVED: 'The configuration could not be saved.',
    PLAN_NOT_AVAILABLE: 'This plan is not available.',
    PLAN_NOT_SELECTED: 'Please select a plan first.',
    MODEL_NOT_AVAILABLE: 'This option is not available.',
    // ── payments ──
    PAYMENTS_NOT_CONFIGURED: 'Payment methods cannot be set up here yet.',
    PAYMENT_GATEWAY_ACCOUNT_UNKNOWN: "No payment gateway account is configured under '{account}'.",
    PAYMENT_CALLBACK_REJECTED: 'The payment callback could not be verified.',
    PAYMENT_RETURN_URL_NOT_ALLOWED:
        'The {field} leads to a site this installation does not return to.',
    PAYMENT_GATEWAY_FAILED:
        'The payment provider did not answer as expected. Please try again in a few minutes.',
    // ── entitlement (code lives in upsell.types.ts) ──
    [FEATURE_NOT_LICENSED]: 'Feature {featureKeys} is not included in the current plan.',
    // ── settings ──
    SETTINGS_CHANGE_NOT_FOUND: 'No recorded settings change has this id.',
    TERMS_VERSION_CHANGED:
        'Version {version} of the terms was archived with another file. A changed file is a new version: name one in config/saas.yaml.',
    // ── maintenance ──
    MAINTENANCE: 'The application is under maintenance.',
    MAINTENANCE_WINDOW_ALREADY_OPEN:
        'A maintenance window is already open. Move or cancel it before announcing another.',
    MAINTENANCE_WINDOW_NOT_OPEN: 'No open maintenance window has this id.',
    MAINTENANCE_WINDOW_LOCKED:
        'This maintenance window is locked. Its start cannot move, and unlocking is what ends it.',
    MAINTENANCE_WINDOW_END_NOT_AFTER_START:
        'The end of a maintenance window has to be after its start.',
    MAINTENANCE_WINDOW_END_IN_PAST: 'The end of a maintenance window cannot be in the past.',
    MAINTENANCE_TIME_INVALID:
        'The {field} has to be a date and time with its zone, such as 2026-10-02T22:00+02:00.',
    MAINTENANCE_MESSAGE_TOO_LONG: 'The message may be at most {max} characters long.',
    // ── tenant access ──
    TENANT_READ_ONLY:
        'This account can be read but not changed at the moment. You can still view and export its data.',
    TENANT_SUSPENDED: 'This account is suspended. Please contact your provider.',
    TENANT_BEING_DELETED: 'This account is being deleted.',
    TENANT_ALREADY_SUSPENDED: 'This tenant is suspended already.',
    TENANT_NOT_SUSPENDED: 'This tenant is not suspended.',
    TENANT_DELETION_BEGUN:
        'This tenant is being deleted: it can no longer be suspended, and its export can no longer be taken.',
    TENANT_EXPORT_NOT_OFFERED:
        'The export of this account is offered once its subscription has ended.',
    TENANT_EXPORT_FAILED:
        'The export of this account could not be produced just now. Please try again later.',
    TENANT_EXPORT_NOT_FOR_OPERATOR:
        'Only an administrator of this account can take its export, not the provider acting as the account.',
    TENANT_EXPORT_IN_PROGRESS:
        'The export of this account is being produced already. Please try again once it has arrived.',
    TENANT_RETURN_NOT_ENDED:
        'This account has no ended subscription to subscribe again to: its subscription is running, or its end is still being recorded, which takes up to a quarter of an hour. Reload the page to see where it stands.',
    TENANT_RETURN_DELETION_DAY_REACHED:
        'The deletion day of this account, {deletesOn}, has come, so it can no longer subscribe again. Please contact your provider, who can set up a new account for you.',
    TENANT_RETURN_PAYMENT_METHOD_REQUIRED:
        'Please enter a payment method first; then you can subscribe again.',
    TENANT_RETURN_DELETION_DAY_CHANGED:
        'What this page showed about the deletion of this account no longer applies. Please reload it and look again before you subscribe.',
    TENANT_RETURN_CONTRACT_STILL_RUNNING:
        'This account still has a contract running although its subscription ended, so it cannot subscribe again here yet. Please contact your provider, who can end that contract.',
    TENANT_RETURN_NOT_FOR_OPERATOR:
        'Only an administrator of this account can subscribe it again, not the provider acting as the account.',
    TENANT_RETURN_CHARGED_PERIOD_RUNS:
        'The period this account was last charged for is still running. Until it ends, you can subscribe to the same plan or a higher one, billed at least as long at a time. Every plan is open to you again from {availableFrom}.',
    TENANT_RETURN_DUE_CHANGED:
        'The amount due has changed since this page showed it. Please look at it again before you subscribe.',
    TENANT_RETURN_PLAN_CHANGE_MADE:
        'Your plan has just been changed, because that change was due before your subscription ended. The time from its date to that end is charged at the new price, which this page did not show yet. Please look at it again before you subscribe.',
    // ── the operator's deletion of a tenant ──
    TENANT_DELETION_NO_END:
        "No end of this tenant's subscription is recorded, so no deletion day has been announced. Its subscription has to end first; an end that landed is recorded within a quarter of an hour.",
    TENANT_DELETION_INSTALLATION_UNMARKED:
        'This database is not marked as an installation of its own, and no tenant is deleted in it until it is. Mark it as {expected} on the command line first.',
    TENANT_DELETION_INSTALLATION_DIFFERS:
        'This database is marked as installation {marked}, not as {expected}, and no tenant is deleted in it. Settle first which of the two is right.',
    TENANT_DELETION_NO_SUBSCRIBER:
        'This tenant has no subscriber to keep the record of its deletion with. Assign it to one first.',
    TENANT_DELETION_CONTRACT_STILL_RUNNING:
        'Contract {contractId} of this tenant runs past the end of its subscription. End that contract first.',
    TENANT_DELETION_LEFT_TO_THE_RUN:
        'The deletion day, {deletesOn}, has come and nothing holds the deletion: the next run deletes this tenant, and nothing is left to do here.',
    TENANT_DELETION_PREVIEW_CHANGED:
        'What was shown of this deletion has changed since. Look at it again before confirming.',
    TENANT_DELETION_KEEP_NOT_ANSWERED:
        'The application did not say what this tenant has to keep itself, which the record of a deletion carries. Nothing was begun; please try again later.',
    TENANT_DELETION_NAME_NOT_MATCHING:
        'What was typed is not the name of this tenant, {name}. Type it exactly, capitals included.',
    TENANT_DELETION_CATEGORY_NOT_KNOWN: 'Choose the kind of reason: {categories}.',
    TENANT_DELETION_CATEGORY_NOT_DUE_YET:
        'This deletion is not due before {deletesOn}. Until then, choose the legal reason it is for.',
    TENANT_DELETION_REASON_REQUIRED: 'Deleting a tenant by hand needs a written reason.',
    TENANT_DELETION_REASON_TOO_LONG: 'The reason may have {max} characters at most.',
    TENANT_DELETION_REASON_INVALID_CHARACTER:
        'The reason contains a character that cannot be kept (NUL). Remove it, or type the reason anew.',
    TENANT_DELETION_NOT_FOUND:
        "No deletion of a tenant with the id {tenantId} has begun. The tenant's id is expected, not its slug; the server log and the subscriber's record name it.",
    TENANT_DELETION_CLOSED:
        'The deletion of this tenant closed on {closedOn}. There is nothing left to resume.',
    TENANT_DELETION_NOT_HALTED:
        'The deletion of this tenant is not halted over a lost commercial record, so there is nothing to resume: a run goes on with it by itself as soon as nothing else holds it.',
    TENANT_DELETION_RECORD_STILL_SHORT:
        "Parts of the subscriber's commercial record are still missing: {lost}. Put them back first, or accept the loss with a written reason.",
    TENANT_DELETION_NO_LOSS_TO_ACCEPT:
        "Nothing of the subscriber's commercial record is missing any more, so there is no loss to accept and no reason to keep. Resume the deletion without them.",
    TENANT_DELETION_LOSS_REASON_REQUIRED:
        'Accepting the loss needs a written reason, which the record of the deletion keeps.',
    // ── installation ──
    INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS:
        'The identifier {given} is not the one this environment names ({environment}); a database is marked only as the installation of the environment that marks it.',
    INSTALLATION_MARKED_OTHERWISE:
        'This database is marked as installation {marked} already; replacing that mark is a deliberate step of its own.',
    INSTALLATION_MARK_MOVED:
        'The mark of this database changed while it was being replaced. Nothing was written; read it again.',
    INSTALLATION_OPERATION_FIXED:
        "This installation has issued documents in a {issued} operation, so it cannot be marked as a {requested} one: an installation's operation is fixed with its first document. Nothing was written.",
    INSTALLATION_DOCUMENTS_NOT_READABLE:
        'This installation stays a {standing} operation and is not marked as a {requested} one: the documents it issued cannot be read here, so nothing shows that none exists, and its operation is fixed with its first one. Nothing was written.',
    // ── tax ──
    TAX_TREATMENT_NOT_SUPPORTED: 'The tax adapter {adapter} does not support this case: {reason}',
    TAX_VAT_ID_CHECK_NOT_COMPLETED:
        'The VAT identification number could not be checked just now ({reason}). Please try again later.',
    TAX_VAT_ID_CHECK_NOT_AVAILABLE:
        'This installation names no tax adapter, so no VAT identification number is checked.',
};

/** Values available for interpolation into a message template. */
export type ErrorMessageParams = Record<string, unknown>;

/**
 * The text a parameter reads as, or `null` when it has none: an object would
 * read "[object Object]". A list reads as its items joined with commas, as
 * `String` joins it — `{missing}` arrives as one.
 */
function parameterText(value: unknown): string | null {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
        return String(value);
    }
    if (value instanceof Date) return String(value);
    if (!Array.isArray(value)) return null;
    const items = value.map(parameterText);
    return items.every((item) => item !== null) ? items.join(',') : null;
}

/**
 * The sentence `catalogue` holds for `code`, or `undefined`. Only text counts:
 * a code arrives from outside, and `constructor` or `toString` would otherwise
 * read the function every object inherits.
 */
function catalogueEntry(
    catalogue: Partial<Record<string, string>>,
    code: string,
): string | undefined {
    const entry = catalogue[code];
    return typeof entry === 'string' ? entry : undefined;
}

/** A `{name}` placeholder of a message template, which this file's own catalogues write. */
const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Replaces `{name}` with `params.name`. An unknown placeholder is left
 * verbatim, so a missing value is visible in the UI rather than silently
 * vanishing — and so is a value without a text of its own.
 */
export function formatErrorMessage(template: string, params: ErrorMessageParams = {}): string {
    return template.replace(
        PLACEHOLDER,
        (match, name: string) => parameterText(params[name]) ?? match,
    );
}

/**
 * The sentence `catalogue` words the refusal `body` carries in, every
 * placeholder filled from its `params` and its other fields; `null` where the
 * catalogue does not know its code, or where a value the sentence names is
 * not there to fill it. A sentence with a hole in it reads worse than the
 * failing side's own, so the caller falls back to that one.
 */
export function catalogueSentenceFor(
    body: unknown,
    catalogue: Partial<Record<string, string>>,
): string | null {
    if (typeof body !== 'object' || body === null) return null;
    const code = 'code' in body ? body.code : undefined;
    const template = typeof code === 'string' ? catalogueEntry(catalogue, code) : undefined;
    if (template === undefined) return null;
    const { sentence, complete } = filled(template, body);
    return complete ? sentence : null;
}

/**
 * `template` with each placeholder filled from `body` — its `params` first,
 * its other fields second —, and whether every one found a value with a text
 * of its own.
 */
function filled(template: string, body: object): { sentence: string; complete: boolean } {
    const values = new Map(Object.entries(body));
    const params = values.get('params');
    if (typeof params === 'object' && params !== null) {
        for (const [name, value] of Object.entries(params)) values.set(name, value);
    }
    let complete = true;
    const sentence = template.replace(PLACEHOLDER, (match, name: string) => {
        const text = parameterText(values.get(name));
        if (text === null) complete = false;
        return text ?? match;
    });
    return { sentence, complete };
}

/**
 * An error body this function can read.
 *
 * `code` is widened past `PlatformErrorCode` on purpose. The function checks
 * `typeof body.code === 'string'` and resolves whatever it finds, and the
 * `overrides` parameter exists so a consumer can bring its own codes — one
 * consumer carries 98 of them against the platform's 135, overlapping in five.
 * A closed union here would reject exactly the case the parameter is for, and
 * the cast that works around it is one a reader has to be told is deliberate.
 *
 * `PlatformErrorBody` stays closed: a body the *platform* produces really does
 * carry a platform code. It is the reader that has to accept more. The same
 * shape appears in `SaLocale` next door, for the same reason.
 */
export type ResolvableErrorBody = Omit<Partial<PlatformErrorBody>, 'code'> &
    Record<string, unknown> & { code?: PlatformErrorCode | (string & {}) };

/**
 * Turns an error body into display text.
 *
 * Falls back in this order: the consumer's own catalogue, the shipped default,
 * the English `message` the backend sent, and only then the bare code. Because
 * every coded exception carries a message, the last step is unreachable in
 * practice — a consumer that has not translated a new code yet shows English
 * prose, never `PLAN_VERSION_SUPERSEDED`. A catalogue's sentence that names a
 * value the body did not bring gives way to that message as well, as
 * `catalogueSentenceFor` does: a sentence with a hole in it reads worse than
 * the failing side's own. Only a body with no message shows the hole.
 *
 * Interpolation reads `params` first and the remaining top-level body fields
 * second, so a template may name either without the value being duplicated on
 * the wire.
 */
export function resolveErrorMessage(
    body: ResolvableErrorBody,
    overrides: Partial<Record<string, string>> = {},
    defaults: Partial<Record<string, string>> = ERROR_MESSAGES_EN,
): string {
    const code = typeof body.code === 'string' ? body.code : undefined;
    const template = code
        ? (catalogueEntry(overrides, code) ?? catalogueEntry(defaults, code))
        : undefined;
    const message = typeof body.message === 'string' ? body.message : undefined;
    if (!template) return message ?? code ?? '';
    const { sentence, complete } = filled(template, body);
    return complete || message === undefined ? sentence : message;
}
