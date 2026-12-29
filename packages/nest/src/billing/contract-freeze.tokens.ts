// DI tokens + ports for the contract freeze (#18).
//
// On a package change the agreed service is frozen as a `SubscriptionContract`
// with `entitlementSnapshot` — the `EntitlementService` reads the active
// contract FIRST, so that later AdminUI catalog changes no longer touch the
// running plan. The freeze service (`SubscriptionContractFreezeService`)
// is generic; only the bundle/plan-version data access
// (`ContractFreezeSourcePort`) is consumer-specific.

import type {
    BillingCycle,
    ContractAgreement,
    CreateSubscriptionContractData,
    PlanVersionRow,
    SubscriptionContractRecord,
    TransactionContext,
} from '@saasicat/core';

import type { SuccessorAgreement } from '../subscription-contract/contract-agreement.js';
import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import type { IntendedContract } from '../subscription-contract/subscription-contract.service.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';

/**
 * Optional hook token: the plan route, a switch of the plan or of an add-on to
 * a newer version or to a retired version's replacement, and the runs that make
 * a scheduled change or switch, or a retirement's move, on its date write the
 * contract of a change with the change through it; an activation, and what
 * books, cancels or ends an add-on, freezes one after it. Without a port nothing
 * is frozen — the entitlements then stay catalog-/version-pinned.
 */
export const CONTRACT_FREEZE_PORT_TOKEN = Symbol.for('saasicat/nest/ContractFreezePort');

/** Adapter token: consumer-specific bundle/version data access. */
export const CONTRACT_FREEZE_SOURCE_PORT_TOKEN = Symbol.for(
    'saasicat/nest/ContractFreezeSourcePort',
);

export interface ContractFreezePort {
    /**
     * Refuses, with `SUBSCRIBER_REQUIRED`, a tenant that has no subscriber,
     * and — where a tax adapter decides — with `TAX_TREATMENT_NOT_SUPPORTED` a
     * subscriber it supports no treatment for over `intended`'s first period.
     *
     * A frozen contract names the party it is concluded with and the tax
     * decided for it, and may be written long after the change that asks for
     * it — on the day a change is scheduled for, or once an add-on is booked.
     * Asked first, the change is refused while nothing has moved.
     * So the question is asked of the contract the freeze will write, not of
     * one that resembles it: an adapter may treat a yearly period, or one that
     * starts later, otherwise than a month from today. `null` where the change
     * ends in no contract now — a plan change in a trial — asks for the party
     * alone.
     */
    assertPartyFor(tenantId: string, intended: IntendedContract | null): Promise<void>;

    /**
     * Refuses a change of plan or version whose contract could not be written,
     * with the code the freeze would refuse it with, while nothing has moved:
     * the contract `freezeOnPlanChange` would write once the subscription is
     * bound to `target`'s version is composed, checked as it would be, and not
     * written. `planVersionId: null` names the version bound now.
     *
     * For an activation, which writes its contract once it has committed: what
     * the contract can refuse — the subscriber, the tax, a plan not sold in the
     * rhythm, the catalogue's rate — is asked before it is written, so it is
     * refused rather than written and undone. The add-ons booked are priced
     * beside `target`'s plan, less those `terms` says the change ends; one that
     * runs on and is not offered beside that plan refuses it. Where the
     * installation reads no bookings, the source says what is booked, as it
     * reads it before the change. `null` where the change ends in no contract
     * now — a change in a trial — asks for the party alone, as
     * `assertPartyFor` does.
     */
    assertContractFor(
        tenantId: string,
        target: ContractTarget,
        intended: IntendedContract | null,
        terms?: EndsAddOnsContractTerms,
    ): Promise<void>;

    /**
     * The contract a subscription bound to `target`'s version concludes as
     * `intended`, composed and checked as `assertContractFor` checks it, and
     * handed back instead of written — for a caller that writes it in a
     * transaction of its own. `null` where the version cannot be read as one
     * of `target`'s plan.
     */
    composeFor(
        tenantId: string,
        target: ContractTarget,
        intended: IntendedContract,
        terms?: EndsAddOnsContractTerms,
    ): Promise<CreateSubscriptionContractData | null>;

    /**
     * The contract `change` concludes as `intended`, composed and checked
     * before anything of the change is written, for the subscription as the
     * change leaves it, with the contract whose place it takes — for
     * `writeOfAChange` to write on the change's own transaction. Refused as
     * `assertContractFor` refuses, and, where the change is one a run makes
     * (`onlyAsSuccessor`), with `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` where no
     * contract is in force as it begins. `null` where the version the change
     * names cannot be read, or no version of the plan can that it would bind:
     * then no contract can name it.
     *
     * Where the change took effect while a contract was in force that has ended
     * since, and none follows, its contract ends where that one did.
     *
     * Reads through ports that take no transaction, so it is asked before the
     * lock the change is written under.
     */
    composeForAChange(
        tenantId: string,
        change: ChangeOfAContract,
        intended: IntendedContract,
    ): Promise<ContractOfAChange | null>;

    /**
     * Writes `contract` in place of the one it was composed beside, on `tx`,
     * the transaction its change is written on, so that the two land together
     * or not at all (`SC-CHG-048`). `agreed` is what the subscriber agreed to
     * when they scheduled the change, or `kept` for one they did not ask for:
     * the contract then records what the one it replaces does. Left out, they
     * agree now.
     *
     * `false`, with nothing written, where what the contract was composed from
     * moved since: another contract took the place of the one it replaces, the
     * tax decided for the subscriber is another, or a promo code was redeemed
     * or taken back. The caller then rolls its change back, and decides it
     * again or refuses it as changed. Throws where the subscription, as the
     * change left it on `tx`, is bound to another version than the contract
     * names: beside it, the account would charge nothing for the plan. Throws
     * as well where an activation before it still owes its own contract
     * (`writeContractDue`). Reads nothing beside `tx`.
     */
    writeOfAChange(
        contract: ContractOfAChange,
        tx: TransactionContext,
        agreed?: SuccessorAgreement,
    ): Promise<boolean>;

    /**
     * Whether a contract of the tenant is in force at `at`. A change to the
     * add-ons in a trial re-freezes only that one: the platform freezes a
     * trial's contract when it converts, and a contract the application
     * concluded during the trial is followed by its successor.
     */
    hasContractInForce(tenantId: string, at: Date): Promise<boolean>;

    /**
     * When the contract of the tenant in force at `at` began; null where none
     * is. A run that makes a change after its date asks it, since the contract
     * of the change can take that one's place only after it began.
     */
    contractInForceSince(tenantId: string, at: Date): Promise<Date | null>;

    /**
     * The first moment from `from` on, before `until`, at which the tenant was
     * under a contract; null where they were under none. Asked for a change
     * nobody agreed to that is made late, which prices no time before it. Where
     * a change the subscriber asked for took effect under none and was made
     * later, the time from its date to the next contract counts as well.
     */
    underContractFrom(tenantId: string, from: Date, until: Date): Promise<Date | null>;

    /**
     * Writes the contract an activation of the tenant still owes: the
     * activation stands, a store failed as its contract was written, and none
     * has begun since (`SC-CHG-057`). From the day of the activation, in place of
     * the one that ran until then, at the version bound and on the terms agreed
     * then, with the add-ons and the code the activation came with, and ending
     * where the subscription ends. Where somebody ended the contract before it
     * alone since the activation, and the subscription runs on, it ends on that
     * day instead. An end that contract had already as the plan was activated,
     * which the notice of the activation holds (`contractLeftEndsAt`), is not
     * this one's.
     *
     * `true` where one was written, so what the caller read of the tenant's
     * contracts is behind; `false` where none is due, as for a subscription
     * that never had a contract and records no activation. Throws where one is
     * due and cannot be written: the days since would otherwise be passed over
     * by whatever is written or charged next. So it does for as long as an
     * activation may still be about to redeem its code beside it. An installation that keeps no
     * notices records no activation, and answers `false`.
     *
     * Asked before anything takes that contract's place, and never inside a
     * transaction that holds the lock on the subscription: it takes that lock.
     */
    writeContractDue(tenantId: string): Promise<boolean>;

    /**
     * Freezes the agreed service at `effectiveFrom` as the new active
     * `SubscriptionContract` (supersedes the previous one). Runs after the
     * change it records is written and committed: an add-on booked or cancelled,
     * an activation. That change stands where this throws. A change of plan or
     * of version, an add-on ended at once, and what a run makes on a date are
     * written with their contract instead (`composeForAChange`).
     *
     * The tenant's first contract is written for the subscription as it stands
     * under the lock on it (`SC-SUB-063`): refused with
     * `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` where that is over by
     * `effectiveFrom`, and ending where it ends, whatever `endsAt` says. Where
     * an activation before `effectiveFrom` still owes its contract, that one is
     * written first (`writeContractDue`).
     *
     * Reads and writes on transactions of its own, so it is never called inside
     * one that holds the lock on the subscription.
     */
    freezeOnPlanChange(
        tenantId: string,
        newPlan: string,
        /**
         * Spelled as `BILLING_CYCLES` spells it — a column of the application's
         * own holding `yearly` is refused, before anything is read, rather than
         * priced as a month.
         */
        billingCycle: BillingCycle,
        effectiveFrom: Date,
        /**
         * When the subscription ends, or null while it runs on.
         *
         * A contract cannot outlive the subscription it froze, and a freeze
         * happens AFTER a cancellation as well: a plan change on a cancelled
         * subscription is allowed, and each one supersedes the capped contract
         * with a fresh one. Without this the replacement is uncapped and the
         * ending is lost — repaired once at the cancellation, undone by the
         * next change. For a first contract it stands only where the
         * subscription records no end, or the platform finds none. The contract
         * of an activation ends earlier where somebody ended the one before it
         * alone since (`writeContractDue`).
         */
        endsAt: Date | null,
        /**
         * What the contract records beside the change: what the subscriber
         * agreed to when they scheduled it, or that it only takes the place of
         * a contract in force, as a change nobody confirms does. Left out, they
         * agree now.
         */
        terms?: ContractChangeTerms,
    ): Promise<void>;

    /**
     * Ends the active contract where the subscription ends, with no successor.
     *
     * A frozen contract is the agreed service, and it cannot outlive the
     * subscription that agreed to it. Without this the tenant's entitlements
     * end on the date while the invoice side goes on reading an active
     * agreement — two answers to "is this customer under contract", and the
     * one that bills says yes.
     *
     * `effectiveAt` is the end the caller has just written. The platform's
     * freeze ends the contract at the end the subscription has when the
     * contract is written, read under the lock on it, which is `effectiveAt`
     * unless another end was written since — an end at once bringing it
     * forward — and then that one: the contract ends where the subscription
     * does, whichever end was written last.
     *
     * It only ever brings a contract's end forward. A contract that already
     * ends on or before the end read is left as it is, so an end moved later
     * is written into the contract with `terminate`, by whoever moves it.
     *
     * The platform's freeze marks it `terminated` only where the subscription
     * ended the moment that was declared. Any other end leaves the status as it
     * is, however late it is written: what was due on the subscription before
     * that end is still made under the contract.
     *
     * Same mechanic as the supersession above and deliberately not the same
     * call: there is nothing to succeed it with.
     */
    endOnCancellation(tenantId: string, effectiveAt: Date): Promise<void>;
}

/** The plan, and the version of it, a contract is composed for before the subscription is bound to it. */
export interface ContractTarget {
    readonly plan: string;
    /** The version bound; `null` names the version the subscription is bound to now. */
    readonly planVersionId: string | null;
    /**
     * The subscription ended, and the contract starts it again (`SC-CANC-039`):
     * it records what the subscription grants once running on the version —
     * a pilot no more, without limits of the operator's own, and none of the
     * add-ons or the code of the subscription that ended, which a return does
     * not take over.
     */
    readonly startsAgain?: boolean;
}

/**
 * A change of plan, of version or of rhythm, or of the version an add-on runs
 * on, as its contract is composed before it is written. Every field is asked
 * for: one left out would be a contract that says less than the change does.
 */
export interface ChangeOfAContract extends Pick<ContractTarget, 'plan' | 'planVersionId'> {
    /**
     * From when its lines, its prices, its discounts and what it grants count:
     * where the period the change opens begins, or, where it keeps the period,
     * where its contract does. A version that cannot be booked then is not the
     * one bound, unless a retirement names it (`terms`).
     *
     * The contract may begin later, where one that began since is in force. The
     * platform then records on its plan line that it prices from here
     * (`metadata.pricedFrom`), which takes what was in force in between out of
     * the account: a port has nothing to say of it. So a date that passed
     * before a run came is not named here but in `addOnsEndAt` and `terms`,
     * unless the plan itself is priced from it.
     *
     * For a change made only in place of a contract in force
     * (`onlyAsSuccessor`), the freeze is handed the first moment from then on
     * that the tenant was under a contract, where that is later.
     */
    readonly boundAt: Date;
    /** The add-ons it ends, as its preview named them. */
    readonly addOnsEnding: readonly CoveredAddOn[];
    /**
     * When those end that do not say themselves (`CoveredAddOn.endsAt`), and
     * the bookings of `addOnsLeftOut`: the moment the change writes, which may
     * be long before its contract begins.
     */
    readonly addOnsEndAt: Date;
    /**
     * The bookings, by id, that end at `addOnsEndAt` with nothing in the
     * contract to say so: an add-on ended at once, which no plan covers and
     * whose credit is reckoned from its own record. The contract neither names
     * nor prices them, so an add-on that can no longer be priced can still end.
     */
    readonly addOnsLeftOut: readonly string[];
    /** The booking it moves onto another version of its add-on, which the contract reads it on; null where it moves none. */
    readonly addOnMoved: {
        readonly subscriptionBundleId: string;
        readonly to: string;
    } | null;
    /** The retirement or the switch of an add-on it makes, as its lines record it; null for any other change. */
    readonly terms: MarksOfAChange | null;
    /** Whether it is made only in place of a contract in force, as a run makes one (`SuccessorOnlyContractTerms`). */
    readonly onlyAsSuccessor: boolean;
}

/**
 * What the lines of a contract record of the change it is written with. What
 * was agreed is said as the contract is written (`writeOfAChange`), and which
 * add-ons end beside it (`addOnsEnding`).
 */
export type MarksOfAChange = RetirementContractTerms | AddOnSwitchContractTerms;

/** The contract of a change that is not written yet, and what it was composed beside. */
export interface ContractOfAChange {
    /** The contract whose place it takes, in force as the change takes effect; null where none is. */
    readonly previous: SubscriptionContractRecord | null;
    readonly next: CreateSubscriptionContractData;
    /** The promo code redeemed for the subscription as read before it was composed; null where nothing reads one. */
    readonly redemption: RedemptionAsRead | null;
}

/** Whether a promo code is redeemed for a subscription, and since when. */
export interface RedemptionAsRead {
    readonly subscriptionId: string;
    /** Null where none is, or the one redeemed was reversed. */
    readonly redeemedAt: Date | null;
}

/**
 * What a retirement adds to the contract its move, or the switch it offers,
 * writes. The plan line is marked with the retirement, so the journal does not
 * charge the move as an upgrade the subscriber chose; and a switch to a
 * replacement that costs more holds the price the subscriber paid until the date
 * they were told, as a discount line for the difference (`SC-PRIC-063`). So it
 * does the price of each add-on that costs more beside the replacement
 * (`addOnPriceHolds`).
 *
 * An add-on retirement marks the line of the version it moves a booking onto
 * instead (`addOn`), and leaves the plan line as it is: the journal waits for
 * that line to price the booking's periods from its date (`SC-BUN-080`).
 */
export interface RetirementContractTerms {
    readonly retirementId: string;
    /**
     * `move` where the retirement moves the subscription, or the booking, at
     * its date, which the subscriber did not ask for: the contract then keeps
     * what they agreed to — the version of the terms and the days of notice of
     * the contract it replaces. `switch` where the subscriber took the switch
     * the retirement offered, a change of theirs like any other.
     */
    readonly kind: 'move' | 'switch';
    /**
     * The add-on version an add-on retirement moves a booking onto, and that
     * booking: its line is the one marked, and a price held is held for that
     * booking alone, never for a later booking of the same add-on.
     */
    readonly addOn?: {
        readonly bundleVersionId: string;
        readonly subscriptionBundleId: string;
    } | null;
    readonly priceHold?: {
        /**
         * The difference held, net, for one period of the contract's rhythm —
         * or, where `addOn` names a version, of the rhythm that add-on's
         * booking is billed in.
         */
        readonly amountNet: number;
        /** The date the subscriber was told: periods starting before it are held. */
        readonly until: Date;
        /** The last day the price is held, as the contract names it. */
        readonly lastDay: string;
    } | null;
    /**
     * What the early switch of a plan holds of the price of each add-on that
     * runs on and costs more beside the replacement, for the booking named
     * (`SC-BUN-116`): a discount line of its own for each. Left out, or empty,
     * where none does.
     */
    readonly addOnPriceHolds?: readonly AddOnPriceHold[];
}

/** The price of one add-on, held beside the replacement of its plan until the date. */
export interface AddOnPriceHold {
    readonly subscriptionBundleId: string;
    /** The version the booking is on: beside another one the difference is another. */
    readonly bundleVersionId: string;
    /** The difference held, net, for one period of the booking's own rhythm. */
    readonly amountNet: number;
    /** The date the subscriber was told: periods starting before it are held. */
    readonly until: Date;
    /** The last day the price is held, as the contract names it. */
    readonly lastDay: string;
    /** The key of the plan left, beside which the add-on costs what is held. */
    readonly heldAsBeside: string;
}

/**
 * What taking a newer version of an add-on adds to the contract that records
 * it: the booking's line on the version taken is marked with the switch, so
 * the journal reads that the booking ran on `fromBundleVersionId` until
 * `effectiveAt`, prices it from this line from then, and charges what the new
 * line costs more for the rest of the period it falls in (`SC-BUN-107`).
 */
export interface AddOnSwitchContractTerms {
    readonly addOnSwitch: {
        readonly subscriptionBundleId: string;
        readonly fromBundleVersionId: string;
        readonly bundleVersionId: string;
        /** When the switch took effect: at once, or at the end of the booking's term. */
        readonly effectiveAt: Date;
    };
}

/**
 * A change the subscriber agreed to before the contract is written for it — a
 * plan change scheduled for the end of the term, or a booking whose own
 * contract could not be written: what they agreed to then, which the contract
 * records unless they agreed to a later one since (`ContractAgreement`).
 */
export interface AgreedChangeContractTerms {
    readonly agreed: ContractAgreement;
}

/**
 * The bookings a change ends as it takes effect, because what it binds holds
 * every feature of them — by id. A contract composed for the change before
 * they end, to ask what it would refuse, leaves their lines out, as the
 * contract written once they have ended does.
 */
export interface EndsAddOnsContractTerms {
    readonly endsAddOns: readonly string[];
}

/**
 * A change a run of the platform makes, which nobody confirms: its contract
 * succeeds the one in force or is not written. With none in force at the
 * change's moment the freeze refuses it with `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`
 * and writes nothing: a first contract would be one nobody concluded
 * (`SC-SUB-055`). A change the subscriber or the operator confirms leaves it
 * out, and may write the first, while the subscription runs (`SC-SUB-063`).
 */
export interface SuccessorOnlyContractTerms {
    readonly onlyAsSuccessor: boolean;
}

/** What a contract a change writes carries beside the plan and the add-ons booked. */
export type ContractChangeTerms = (
    | RetirementContractTerms
    | AddOnSwitchContractTerms
    | AgreedChangeContractTerms
    | EndsAddOnsContractTerms
    | SuccessorOnlyContractTerms
) &
    Partial<EndsAddOnsContractTerms> &
    Partial<SuccessorOnlyContractTerms>;

/** Frozen bundle line items + their version ids (trace). */
export interface ContractFreezeBundleSnapshot {
    /**
     * Priced in net, and nothing more — the platform records the gross, the
     * currency and the tax rate, so a source never restates a setting it does
     * not own, and every line of the contract carries its share of one tax
     * computation rather than a rounding of its own.
     */
    lineItems: PricedContractLineItem[];
    bundleVersionIds: string[];
}

/**
 * Consumer-specific data access for the freeze: the plan version the tenant's
 * subscription is bound to + booked bundles as contract line items. The generic
 * freeze logic (plan line item, snapshot, contract assembly) lives in the
 * platform `SubscriptionContractFreezeService`.
 */
export interface ContractFreezeSourcePort {
    /**
     * The plan version the tenant's subscription is bound to — the row its
     * `planVersionId` points at, whether or not a newer one is on sale — or
     * `null` when the tenant has no subscription.
     *
     * The contract records this version's price, features and quotas. Not the
     * version on sale now: a tenant who books an add-on after the operator
     * published a successor keeps the version they bought (`SC-SUB-024`).
     *
     * Asked for a contract written once its change stands: an add-on booked,
     * cancelled or ended, an activation, and the one the charge journal writes. A
     * plan change and a version switch, made at once or on their date, and a
     * retirement's move or early switch to another plan version are composed
     * before the write binds a version, from the version they are about to bind.
     * So is what moves or ends an add-on on its date, and an add-on's switch a
     * tenant takes at once: they keep the plan's version, and ask for it here.
     */
    findBoundPlanVersion(tenantId: string): Promise<PlanVersionRow | null>;

    /**
     * The tenant's active (non-terminated) bundle bookings as line items,
     * priced in net. Apps without a bundle schema return empty lists.
     *
     * A booking whose cancellation is declared is still active until its
     * effective date, and it belongs here while it is billed. Its line does not
     * put it into the contract's entitlements: the freeze leaves it out of the
     * snapshot, and the booking grants its features and quotas until that date.
     *
     * `cycle` is the **plan's** rhythm, not the bookings'. A tenant on a yearly
     * plan may hold monthly add-ons, so a source prices each booking in the
     * rhythm that booking was made in and says which one that is on the line's
     * own `billingCycle`. Pricing every line in the plan's rhythm puts a figure
     * on the contract that nobody is charged, and the contract is the evidence
     * of what was agreed.
     *
     * Each line names its booking's bundle version as `sourceVersionId`. The
     * charge journal finds a booking's contract line by it, and a line without
     * it leaves the booking uncharged.
     *
     * And it names the add-on as `sourceKey`, the same key for every version
     * of it. A line whose key the contract in force carries is continued; one
     * it does not carry is refused as `BUNDLE_ALREADY_COVERED` where the plan
     * and the other lines already hold every feature of it, unless its
     * booking's cancellation is declared, which the freeze reads from the
     * platform's bookings by `sourceVersionId`. A key that changes
     * with the version would make a booking's move to its next version a new
     * line, judged as if it had just been booked.
     *
     * Asked for the contract of an add-on booked or cancelled, or whose
     * cancellation is taken back, of an activation written with it, and of an
     * operator's full refresh. Where the platform reads the bookings itself
     * (`subscriptionBundleRepository`), no other contract asks for it: not that
     * of a plan change, a version switch or a trial's conversion, of an add-on
     * moved or ended by a run on its date or ended at once, nor the one the
     * charge journal finds missing or an activation still owes. These price
     * each add-on that runs on as its version does beside the plan bound then.
     */
    loadBookedBundles(
        tenantId: string,
        cycle: 'monthly' | 'yearly',
    ): Promise<ContractFreezeBundleSnapshot>;
}
