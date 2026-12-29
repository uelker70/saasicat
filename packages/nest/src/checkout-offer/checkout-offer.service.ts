// CheckoutOfferService — package snapshot website → onboarding → billing
//
// `create` is called by the pricing page, `getById`/`update` by
// onboarding (customization), `holdPromoCode` when its checkout starts, and
// `conclude` on subscription completion, which consumes the offer and writes
// its contract together (`consume` alone freezes the offer and leaves the
// contract to the caller). Every amount on an offer comes from
// `CheckoutOfferPricing`; a caller only chooses. An offer concluded for a
// tenant whose subscription ended takes it back, as a return does
// (`SC-CANC-039`): its new contract lifts the end, its deletion day and the
// read-only state that end put the tenant in.

import { isDeepStrictEqual } from 'node:util';

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    AddOnsOfAChangeView,
    BookingVersionRead,
    BundleRepository,
    BundleVersionRow,
    CheckoutOfferFilter,
    CheckoutOfferRepository,
    CheckoutOfferRow,
    CheckoutOfferSelection,
    CheckoutOfferSelectionUpdate,
    CreateSubscriptionContractData,
    NewSubscriberDetails,
    OpenPeriodsWithDays,
    QuotedTaxView,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionEnd,
    SubscriptionRepository,
    SubscriptionUsagePort,
    TransactionContext,
    TransactionRunner,
} from '@saasicat/core';
import {
    ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
    CONTRACT_ERROR_CODES,
    SUBSCRIBER_ERROR_CODES,
    sumToCents,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { SUBSCRIPTION_REPOSITORY_TOKEN } from '../entitlement/entitlement.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { sameAddOn } from '../billing/add-on-already-booked.js';
import {
    AddOnsBesideAChangeService,
    type AddOnsEndedWithAConclusion,
} from '../billing/add-ons-beside-a-change.service.js';
import { endsTheAddOnsShown } from '../billing/add-ons-a-plan-change-ends.js';
import { addOnOfPromotion } from '../billing/promotion-target.js';
import { isOfTheAddOn } from '../billing/contract-ahead.js';
import { grantMovedTo } from '../billing/contract-grant.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../billing/subscription-bundles.tokens.js';
import {
    SubscriptionReturnService,
    type PlanConcluded,
    type ProrationWithDays,
} from '../billing/subscription-return.service.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from '../billing/tenant-billing.tokens.js';
import { bundleVersionNotBookableReason, isValidUntilExpired } from './bundle-version-bookable.js';
import {
    type CreateContractFromOfferOptions,
    SubscriptionContractService,
} from '../subscription-contract/subscription-contract.service.js';
import { settleNewSubscriberDetails } from '../subscriber/subscriber-details.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { codedError } from '../errors/coded-error.js';
import { PromoCodesService } from '../promo/promo.service.js';
import { CheckoutOfferPricing, type HeldByAnOffer, wireCycle } from './checkout-offer-pricing.js';
import {
    addOnsAnOfferEndsAt,
    addOnsAnOfferHolds,
    addOnsBesideAnOffer,
    type AddOnAnOfferIncludes,
    type AddOnsAnOfferEndsAt,
    type AddOnsBesideAnOffer,
    type BookedAddOn,
} from './add-ons-beside-an-offer.js';
import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import {
    CHECKOUT_OFFER_REPOSITORY_TOKEN,
    CHECKOUT_OFFER_TRANSACTION_RUNNER_TOKEN,
} from './checkout-offer.tokens.js';
import { contractTaxPeriod } from '../tax/tax-treatments.js';

/** The language an offer is described in when the caller names none. */
const DEFAULT_OFFER_LOCALE = 'de';

/**
 * How often a hold follows an offer whose code changes under it before the
 * start is refused as changed: once to follow one change, and once more for a
 * change that crossed the first.
 */
const HOLD_ATTEMPTS = 3;

/**
 * How the reason a tenant's end put it in reads as lifted by an offer: the
 * offer, and no person, since a conclusion carries none.
 */
function takenBackBy(offerId: string): string {
    return `checkout-offer:${offerId}`;
}

/** What concluding an offer produced: the consumed offer and its contract. */
export interface ConcludedCheckoutOffer {
    offer: CheckoutOfferRow;
    contract: SubscriptionContractRecord;
}

/**
 * The running add-ons a conclusion includes whole, booked beside the offer —
 * in a trial, before any contract — and held by its plan and add-ons. The
 * contract names no line for them, and they end once the conclusion is
 * committed (`CheckoutOfferService.endTheAddOnsIncluded`).
 */
export interface AddOnsAConclusionIncludes {
    readonly offerId: string;
    readonly tenantId: string;
    /**
     * When the offer's contract takes effect. They end then, where that is
     * later than the ending: until then a contract that runs to that day may
     * have charged them, and the subscriber keeps what was paid for.
     */
    readonly effectiveFrom: Date;
    /** Each booking, by name, with what includes it; empty where none is included. */
    readonly addOns: readonly AddOnAConclusionEnds[];
}

/** A running add-on a conclusion ends, and where its booking stood as the conclusion weighed it. */
export interface AddOnAConclusionEnds extends AddOnAnOfferIncludes {
    /**
     * The version the booking was on, and the switch it had scheduled, as the
     * conclusion weighed it against the offer — under the lock on the
     * subscription, or, for a conclusion that stands already, as read again.
     * It ends only while it still stands there: one moved onto another
     * version or switch since was weighed by nobody against the offer, and
     * runs on. Left out, it ends wherever it stands.
     */
    readonly readOn?: BookingVersionRead;
}

/**
 * What concluding an offer produced, and what became of the running add-ons
 * it includes whole.
 */
export interface CheckoutOfferConclusion extends ConcludedCheckoutOffer {
    readonly addOnsIncluded: AddOnsAConclusionIncludes;
    /**
     * What ending them did, once the conclusion committed on a transaction of
     * its own. Null where it concluded on the caller's: the platform cannot
     * see that commit, so the caller passes `addOnsIncluded` to
     * `endTheAddOnsIncluded` once it has committed. Not called, they run on
     * with no line in the contract, and nothing charges them; `conclude`
     * called again for the same tenant names them again.
     */
    readonly addOnsEnded: AddOnsEndedWithAConclusion | null;
}

/**
 * What a customer reads before concluding an offer, of the add-ons running
 * beside it: those it ends, those that run to a day of their own, and those
 * that run on, each as the line the contract will name it with. Nothing is
 * credited, since nothing was charged for them without a contract.
 */
export interface AddOnsBesideAnOfferView extends AddOnsOfAChangeView, QuotedTaxView {
    readonly addOnsRunningOn: readonly PricedContractLineItem[];
    /**
     * Where the tenant comes back while a period charged before still runs:
     * the unused rest of it `dueNet` is reduced by, with the period's days;
     * null where nothing is set off. While such a period runs, `tax` and
     * `dueGross` are stated too: the offer's own gross is of its whole price.
     */
    readonly proration: ProrationWithDays | null;
    /**
     * What the conclusion moves on the contract that ended, net and signed, on
     * that contract's own invoice and not part of `dueNet`
     * (`SubscriptionReturnTerms.earlierContractNet`); null where nothing.
     */
    readonly earlierContractNet: number | null;
    /**
     * What the conclusion charges first of the subscription before: its
     * periods nobody has charged yet, on invoices of their own and not part of
     * `dueNet`; null where nothing.
     */
    readonly openPeriods: OpenPeriodsWithDays | null;
}

/** How an offer is concluded, and for whom. */
export interface ConcludeCheckoutOfferOptions extends CreateContractFromOfferOptions {
    /**
     * The add-ons the customer was shown would end, by booking id
     * (`addOnsBesideFor`). Where the conclusion would end others, it is
     * refused with `CHECKOUT_OFFER_CHANGED` before anything is written. Left
     * out, it ends what it includes unasked.
     */
    addOnsEnding?: readonly string[];
    /**
     * The subscriber of a tenant that does not have one yet, created on the
     * conclusion's transaction before its contract — what a sign-up passes,
     * `subscriberFromRegistration(pending)` giving the details. Left out, the
     * tenant's existing subscriber is the party; a tenant with neither is
     * refused with `SUBSCRIBER_REQUIRED`, and one that already has a subscriber
     * with `SUBSCRIBER_ALREADY_EXISTS`.
     */
    subscriber?: NewSubscriberDetails;
    /**
     * The transaction to conclude on, when the caller already holds one. A
     * sign-up's activation does: the gateway's confirmation is claimed on it,
     * and the offer, the subscriber, the contract and `within` are written on
     * it and undone with it. Left out, the conclusion opens a transaction of
     * its own. The audit entry of a tenant taken back is written as the
     * conclusion returns, which on a caller's transaction is before it
     * commits.
     */
    tx?: TransactionContext;
}

/**
 * The application's own writes that belong to concluding an offer, such as
 * starting its subscription. They run on the same transaction, after the offer
 * is consumed and its contract written; throwing undoes all of it.
 *
 * Where the offer takes back a tenant whose subscription ended
 * (`SC-CANC-039`), they start the subscription again and empty its
 * cancellation dates, `canceledAt` and `canceledEffectiveAt`, as
 * `TenantSubscriptionWritePort.startAgain` does for a return through the
 * platform. Read again once they ran, a subscription whose cancellation has
 * still landed is refused with an error, and nothing is written.
 *
 * Where the tenant taken back was a pilot, they take the mark off too
 * (`isPilot` false), as `startAgain` does. Nothing checks it, since an offer
 * may keep a tenant a pilot on purpose; but a mark left standing keeps the
 * pilot's entitlements, and holds the tenant's next deletion as a pilot's
 * (`SC-PRIV-030`).
 */
export type ConcludeCheckoutOfferWithin = (
    tx: TransactionContext,
    concluded: ConcludedCheckoutOffer,
) => Promise<void>;

/**
 * A conclusion, the end of the tenant it took back, where it took one back,
 * and the add-ons running beside it as it weighed them under the lock.
 */
interface ConcludedTakingBack {
    readonly concluded: ConcludedCheckoutOffer;
    readonly takenBack: SubscriptionEnd | null;
    readonly weighedUnderTheLock: WeighedBeside;
}

@Injectable()
export class CheckoutOfferService {
    private readonly logger = new Logger(CheckoutOfferService.name);

    constructor(
        @Inject(CHECKOUT_OFFER_REPOSITORY_TOKEN)
        private readonly repo: CheckoutOfferRepository,
        @Inject(CheckoutOfferPricing)
        private readonly pricing: CheckoutOfferPricing,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Both present, or `conclude` is not wired: the module provides them together.
        @Optional()
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService | null = null,
        @Optional()
        @Inject(CHECKOUT_OFFER_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService | null = null,
        // Where the promo module is registered: an offer's promo code is held
        // for its checkout and handed to the redemption its conclusion runs.
        @Optional()
        @Inject(PromoCodesService)
        private readonly promoCodes: PromoCodesService | null = null,
        // Where tenant billing and add-on bookings are wired: the add-ons the
        // tenant has booked already, which an offer may not name in another
        // version, nor duplicate with one of its own.
        @Optional()
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Where tenant billing records the ends of subscriptions: a tenant
        // whose subscription ended is taken back by the offer's contract.
        @Optional()
        @Inject(SubscriptionReturnService)
        private readonly returns: Pick<
            SubscriptionReturnService,
            | 'assertMayBeTakenBack'
            | 'makeWhatWasDueBeforeTheEnd'
            | 'recordWhatWaited'
            | 'recordWhatWaitedOn'
            | 'recordWhatAMoveHeld'
            | 'assertNotBesideAChargedPeriod'
            | 'planChargeOfAConclusion'
            | 'accountBeforeAConclusion'
            | 'takeBackWithin'
            | 'auditReturnThroughOffer'
        > | null = null,
        // Wherever tenant billing is: it registers the entitlements, and this
        // repository with them, for every module. The conclusion locks the
        // subscription with it before it reads the add-ons running, and reads
        // the subscription a tenant taken back was started again on, in its
        // transaction; without it the run that records the ends still refuses
        // to hold such a tenant again, and says why.
        @Optional()
        @Inject(SUBSCRIPTION_REPOSITORY_TOKEN)
        private readonly subscriptionRows: Pick<
            SubscriptionRepository,
            'findByTenantIdLocked'
        > | null = null,
        // Where tenant billing is wired: the add-ons a conclusion includes
        // whole end through it. A module standing alone ends none, and they
        // run on with no line in the contract, charged by nothing.
        @Optional()
        @Inject(AddOnsBesideAChangeService)
        private readonly addOnsBeside: Pick<
            AddOnsBesideAChangeService,
            'endWithAConclusion'
        > | null = null,
    ) {}

    list(filter: CheckoutOfferFilter): Promise<CheckoutOfferRow[]> {
        return this.repo.list(filter);
    }

    async getById(id: string, tx?: TransactionContext): Promise<CheckoutOfferRow> {
        const row = await this.repo.findById(id, tx);
        if (!row) {
            throw new NotFoundException(
                codedError(CONTRACT_ERROR_CODES.CHECKOUT_OFFER_NOT_FOUND, { offerId: id }),
            );
        }
        return row;
    }

    /**
     * Prices what the caller chose, as `CheckoutOfferPricing.price` previews
     * it, and stores it as an open offer.
     */
    async create(selection: CheckoutOfferSelection): Promise<CheckoutOfferRow> {
        const locale = selection.locale ?? DEFAULT_OFFER_LOCALE;
        const priced = await this.pricing.price({
            planKey: selection.planKey,
            billingCycle: selection.billingCycle,
            bundleVersionIds: selection.bundleVersionIds ?? [],
            promoCode: selection.promoCode ?? null,
            locale,
        });
        return this.repo.create({
            planKey: selection.planKey,
            billingCycle: selection.billingCycle,
            locale,
            validUntil: selection.validUntil ?? null,
            ...priced,
        });
    }

    /**
     * Customization in onboarding — only while the offer is `open`. The plan
     * stays; whatever else changes, the whole offer is priced again. A slot of
     * its promo code held for its checkout stays with it while the code does,
     * and is given back when the code is changed or removed.
     */
    async update(id: string, change: CheckoutOfferSelectionUpdate): Promise<CheckoutOfferRow> {
        const existing = await this.getById(id);
        this.assertOpen(existing, 'changed');
        const billingCycle = change.billingCycle ?? existing.billingCycle;
        const locale = change.locale ?? existing.locale;
        const priced = await this.pricing.price({
            planKey: existing.planKey,
            billingCycle,
            bundleVersionIds: change.bundleVersionIds ?? existing.bundleVersionIds ?? [],
            promoCode: change.promoCode !== undefined ? change.promoCode : existing.promoCode,
            locale,
            checkoutOfferId: id,
        });
        const codeChanges = priced.promoCode !== existing.promoCode;
        const updated = await this.repo.update(id, {
            billingCycle,
            locale,
            ...(change.validUntil !== undefined ? { validUntil: change.validUntil } : {}),
            ...priced,
        });
        if (codeChanges) await this.promoCodes?.releaseCheckoutHold(id);
        return updated;
    }

    /**
     * Whether `holdPromoCode` can hold every code an offer can carry. An offer
     * carries one only through the promo module, so without that module there
     * is nothing to hold.
     */
    canHoldPromoCodes(): boolean {
        return this.promoCodes === null || this.promoCodes.canHoldForCheckout();
    }

    /**
     * Holds a slot of the offer's promo code for its checkout until `until` —
     * what a sign-up does as its checkout starts, until a confirmation of its
     * payment form can no longer arrive — so that the code cannot run out
     * before the payment is confirmed and the offer concluded. A live slot the
     * offer holds of that code already moves to `until`, never earlier. The
     * conclusion turns the slot into the redemption; the slot goes back when
     * the offer's code changes or `until` passes.
     *
     * Refused, and nothing held, when the offer is no longer open or its code
     * cannot be held: `PROMO_CODE_NOT_REDEEMABLE` with the reason a preview
     * gives, `EXHAUSTED` when every slot is redeemed or held. An offer without
     * a code holds nothing.
     */
    async holdPromoCode(id: string, hold: { email?: string; until: Date }): Promise<void> {
        // The offer can be changed while its code is being held. Its update
        // gives back the slot of the code it replaces, and a slot taken for that
        // code a moment later would outlive it: the old code blocked, the new
        // one unheld. So the offer is read again once the slot is taken, and the
        // hold follows the code the offer carries by then — holding another
        // code for the offer gives the first one's slot back.
        for (let attempt = 0; attempt < HOLD_ATTEMPTS; attempt += 1) {
            const offer = await this.getById(id);
            this.assertOpen(offer, 'held');
            // Kept apart from the row: a repository may hand out the row it
            // stores, and the change being guarded against would move it too.
            const code = offer.promoCode;
            if (!code) {
                await this.promoCodes?.releaseCheckoutHold(id);
                return;
            }
            if (!this.promoCodes) {
                throw new Error(
                    `Checkout offer '${id}' carries a promo code and no promo module is registered to ` +
                        'hold it: enable `promoCodes` in SaaSiCatModule.forRoot, or register ' +
                        'PromoCodesModule globally beside CheckoutOfferModule.',
                );
            }
            await this.promoCodes.holdForCheckout({
                checkoutOfferId: id,
                code,
                planId: offer.planKey,
                billingCycle: wireCycle(offer.billingCycle),
                email: hold.email,
                until: hold.until,
            });
            if ((await this.getById(id)).promoCode === code) return;
        }
        // A slot for a code the offer no longer carries would only block it.
        await this.promoCodes?.releaseCheckoutHold(id);
        throw offerChanged(id, 'its promo code was being held');
    }

    /**
     * Gives back the slot held for the offer's checkout while it is still held
     * until `heldUntil`, as the caller wrote it. A slot another start of the
     * checkout moved later stays with the form that start opened.
     */
    async releasePromoCodeHold(id: string, heldUntil: Date): Promise<void> {
        await this.promoCodes?.releaseCheckoutHoldIfUnmoved(id, heldUntil);
    }

    /**
     * Freezes the offer (`status = 'consumed'`). Returns the final
     * snapshot — the caller (registration/billing) writes it
     * as `Subscription.packageSnapshot`.
     *
     * Refused unless every add-on is still bookable, adds something to the plan
     * and the offer's other add-ons (`BUNDLE_ALREADY_COVERED`), and the stored
     * amounts are what the catalogue makes of the offer's own selection, so an
     * offer whose amounts were written by anything but the pricing never
     * becomes a contract. No tenant is named here, so what one has running is
     * not asked; `conclude` asks it.
     *
     * The plan, the add-ons and the promotions are priced as they stood when the
     * offer was priced; a promo code is checked with the promo module as it
     * stands now. A code is redeemed when the contract is concluded, so one that
     * has expired or run out of redemptions since refuses the offer with
     * `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED`; `CHECKOUT_OFFER_PRICE_NOT_CURRENT`
     * is kept for amounts that no longer match.
     */
    async consume(id: string): Promise<CheckoutOfferRow> {
        await this.assertConsumable(id, [], await this.pricing.standingNames());
        return this.repo.consume(id);
    }

    /**
     * Consumes an offer and creates its contract in one transaction, together
     * with the application's own writes in `within`, so an offer is never
     * consumed without its contract, and no contract is written for an offer
     * that stays open.
     *
     * Everything that can refuse runs before the transaction: what `consume`
     * checks — with the add-ons the tenant has running beside the offer's, an
     * add-on of the offer they hold already refused as `BUNDLE_ALREADY_COVERED`
     * —, and the checks the contract the offer becomes is held to. Inside
     * it, the offer is consumed on the condition that it is still open, the
     * contract is written, and `within` runs; an error in any of them undoes
     * the others, and the offer can be concluded again.
     *
     * A tenant whose subscription ended is taken back by the contract, as a
     * return is (`SC-CANC-039`): in the same transaction, once the offer is
     * consumed and before the contract is asked about again, the end and the
     * reason it put the tenant in are lifted, the reason locked first as a
     * deletion beginning beside it locks it. It is refused as a return is —
     * from the deletion day unless it is a pilot, while its deletion has
     * begun, while the operator suspends it —, first ahead of the offer's own
     * checks and again once the reason is locked, nothing written. A return
     * that took the tenant back meanwhile leaves a contract in force, which
     * refuses the offer. A tenant without an end — in a trial, or suspended
     * without one — concludes as before. The return is audited once the
     * conclusion stands.
     *
     * A change of plan that was due before that end and that nothing made yet
     * is made first, and what the account waited to charge is charged before
     * the application's subscription takes the place of the window it is for.
     * Where the change was tried and cannot be made, the conclusion is refused
     * with the reason, nothing of it is written and the offer stays open; the
     * move of a retirement made before the change stands. A change that no run
     * makes holds nothing up. Making the change needs
     * a transaction of the conclusion's own: with `tx` it is not made, and
     * only what is owed up to its date is charged, on `tx`. The log says so as
     * an error, so an application concludes an offer for a tenant whose
     * subscription ended without it, its own writes in `within`. An
     * offer refused after the change was made leaves it made, as the run would
     * have, and charges nothing at the old plan.
     *
     * A subscription that runs on once its contract ended by its date is
     * charged for the time before as well. A change due on it is not made here,
     * and it is charged up to the date of that change.
     *
     * Starting the subscription again is the application's, in `within`: once
     * it ran, the subscription of a tenant taken back is read again on the
     * transaction, and one whose cancellation still lands by now is an error
     * of the application's, thrown and undoing everything. The platform would
     * read that subscription as ended still, grant and charge nothing of it,
     * and its run that records the ends would find an end the tenant came
     * back from.
     *
     * An offer that is already concluded for the same tenant answers with its
     * contract rather than a refusal, so a caller retrying after a lost answer,
     * or losing a race to another call for that tenant, gets the conclusion that
     * stands; `within` does not run again, its writes committed with it. Its
     * `addOnsIncluded` names what the conclusion includes and has not ended
     * yet, weighed again as the add-ons run now, and a call on a transaction
     * of its own ends them, so a retry finishes what an earlier call left. A
     * conclusion for another tenant is refused with
     * `CHECKOUT_OFFER_ALREADY_CONSUMED`, and an offer changed between the checks
     * and the transaction with `CHECKOUT_OFFER_CHANGED`, nothing written; so
     * are add-ons running beside it that were booked, ended or moved since the
     * checks, read again on the transaction just before the contract.
     *
     * The contract is between the tenant's subscriber and the configured
     * issuer. A sign-up creates the tenant in `within` and has no subscriber
     * yet, so it passes `subscriber`, which is created on the same transaction
     * before the contract; whether one may be created, or whether the tenant
     * has one, is asked before the transaction with the other checks.
     *
     * A promo code on the offer is redeemed in `within`, with
     * `PromoCodesService.redeemInTransaction` on the same transaction. Before
     * the transaction the code is only checked the way pricing checks it; the
     * redemption checks the rest, the customer and the remaining redemptions,
     * where a refusal still undoes everything. Nothing checks the code again
     * after `within`, so a redemption that takes its last slot does not refuse
     * the offer it was redeemed for.
     *
     * A slot held for the offer's checkout (`holdPromoCode`) is the offer's own
     * throughout: the checks before the transaction do not count it against
     * the code and accept the code as it stood when the slot was held, and the
     * redemption in `within` takes that slot rather than a free one. A slot
     * `within` did not redeem is given back before the conclusion commits.
     */
    async conclude(
        id: string,
        options: ConcludeCheckoutOfferOptions,
        within?: ConcludeCheckoutOfferWithin,
    ): Promise<CheckoutOfferConclusion> {
        const { contracts, transactions, subscribers } = this.conclusionPorts();
        const {
            subscriber,
            tx: callersTransaction,
            addOnsEnding: addOnsShown,
            ...contractOptions
        } = options;
        const { tenantId } = contractOptions;
        const standing = await this.standingConclusion(
            await this.getById(id, callersTransaction),
            contracts,
            tenantId,
            callersTransaction,
        );
        if (standing) return this.answerStanding(standing, callersTransaction);

        // One moment for the check and the lift: the day it decides is the day
        // the end is lifted on.
        const now = new Date();
        await this.returns?.assertMayBeTakenBack(tenantId, now, callersTransaction);
        // A change due before the end and not made yet comes first, as before a
        // return: what is read below stands on it. On the caller's transaction
        // it is not made, since that may hold the subscription it waits for.
        const keepsAnAccount =
            callersTransaction === undefined &&
            ((await this.returns?.makeWhatWasDueBeforeTheEnd(tenantId, now)) ?? false);
        const running = await this.runningAddOnsOf(tenantId, callersTransaction);
        const standingNames = await this.pricing.standingNames();
        const existing = await this.assertConsumable(
            id,
            running.map(({ version }) => version),
            standingNames,
            callersTransaction,
        );
        await this.assertFirstContract(contracts, existing.id, contractOptions, callersTransaction);
        const concludedPlan = planConcludedBy(existing);
        const { effectiveFrom } = contractOptions;
        await this.returns?.assertNotBesideAChargedPeriod(
            tenantId,
            concludedPlan,
            effectiveFrom,
            callersTransaction,
        );
        await this.assertBookedVersionsAgree(existing, running, callersTransaction);
        const holds = await this.pricing.heldByTheOffer(
            existing,
            standingNames,
            callersTransaction,
        );
        const weighed = this.weighBeside(existing, holds, running, now, contractOptions);
        const { beside, ending } = weighed;
        if (addOnsShown && !endsTheAddOnsShown({ addOnsEnding: ending }, addOnsShown)) {
            throw offerChanged(id, 'the add-ons it ends were shown');
        }
        // The party first: a subscriber that may not be created, or a tenant
        // without one, is refused as such before its tax is asked about.
        await this.assertParty(subscribers, tenantId, subscriber, callersTransaction);
        // The offer shows the rate for a subscriber in the issuer's country; the
        // contract is concluded at the one decided for the subscriber who takes
        // it, and a case the tax adapter does not support is refused here.
        const rate = await contracts.contractTaxRateFor(
            subscriber ? { newSubscriber: subscriber } : { tenantId },
            contractTaxPeriod(
                {
                    effectiveFrom: contractOptions.effectiveFrom,
                    effectiveUntil: contractOptions.effectiveUntil ?? null,
                    billingCycle: existing.billingCycle,
                },
                contracts.installationZone,
            ),
            callersTransaction,
        );
        const checked = contracts.prepareFromOffer(existing, contractOptions, rate, beside.lines);
        // Once nothing above refuses the conclusion, and before the new
        // subscription takes the place of the window: what the one before
        // still owes, at the plan the tenant was on where no run makes a change
        // that was due. One whose contract alone ran out owes the time under it as
        // well, which no run finds once this contract begins. A refused
        // conclusion leaves it to the next run.
        if (keepsAnAccount) await this.returns?.recordWhatWaited(tenantId, now);
        let consumeFailed = false;
        const concludeOn = async (tx: TransactionContext): Promise<ConcludedTakingBack> => {
            // Per attempt: a runner may run this again, and a consume refused
            // in an earlier attempt says nothing about the one that failed.
            consumeFailed = false;
            let offer: CheckoutOfferRow;
            try {
                offer = await this.repo.consume(id, tx);
            } catch (error) {
                consumeFailed = true;
                throw error;
            }
            // The checks read the offer before this transaction, and an open
            // offer can still be changed in between. The contract has to be
            // the one the consumed row describes, so it is built from that row
            // and must be the contract that was checked — compared before the
            // contract's checks run again, so none of them answers for a
            // changed offer. Building it can still refuse first, since it has
            // to exist to be compared: lines emptied in the window, or a
            // minimum term that stopped being a date. Either way nothing is
            // written.
            const data = contracts.createDataFromOffer(offer, contractOptions, rate, beside.lines);
            if (!isDeepStrictEqual(data, checked)) throw offerChanged(id);
            // Before the contract is asked about again, and before `within`
            // writes the application's subscription: the reason is locked
            // ahead of the subscription row, as a return locks them, and a
            // return that took the tenant back while this waited for the
            // reason has a contract in force by then.
            const takenBack =
                (await this.returns?.takeBackWithin(tenantId, now, takenBackBy(id), tx)) ?? null;
            if (subscriber) await subscribers.createForTenant(tenantId, subscriber, tx);
            // What the checks read is read again under the lock on the
            // subscription, which an add-on booking and another offer's
            // conclusion are written under too (`BookingLock`): one that holds
            // it is committed before this reads, and one that asks for it
            // waits for this commit and reads what it wrote. After the offer
            // and the reason of a return, as a return locks them; a
            // subscription `within` creates has no row yet, and nothing to
            // book.
            await this.subscriptionRows?.findByTenantIdLocked(tenantId, tx);
            // On the caller's transaction what the one before still owes is
            // charged here; on one of its own, what waited for a retirement's
            // move, which this conclusion ends. It moves bookings, which are
            // written only once the subscription is held, as everywhere else.
            if (callersTransaction !== undefined) {
                await this.returns?.recordWhatWaitedOn(tenantId, now, tx);
            } else if (keepsAnAccount) {
                await this.returns?.recordWhatAMoveHeld(tenantId, now, tx);
            }
            // A contract written since the check above, by the conclusion of
            // another offer, would otherwise run beside this one.
            await this.assertFirstContract(contracts, id, contractOptions, tx);
            // An invoice cancelled, or a period charged, since the check above
            // moves what is left of it.
            await this.returns?.assertNotBesideAChargedPeriod(
                tenantId,
                concludedPlan,
                effectiveFrom,
                tx,
            );
            // A booking made, ended or moved since the checks, from another
            // tab or another request, would otherwise run beside a contract
            // that does not say what it costs, or end an add-on the customer
            // was not shown.
            const again = this.weighBeside(
                existing,
                holds,
                await this.runningAddOnsOf(tenantId, tx),
                now,
                contractOptions,
            );
            if (!isDeepStrictEqual(asWeighed(again), asWeighed(weighed))) {
                throw offerChanged(id, 'the add-ons running beside it were weighed');
            }
            const contract = await contracts.create(leavingOut(again.beside.leftOut, data), tx);
            const concluded = { offer, contract };
            const handedOver = (await this.promoCodes?.handOverCheckoutHold(id, tx)) ?? false;
            if (within) await within(tx, concluded);
            if (takenBack) await this.assertStartedAgain(id, tenantId, now, tx);
            if (handedOver) await this.promoCodes?.releaseCheckoutHold(id, tx);
            return { concluded, takenBack, weighedUnderTheLock: again };
        };
        let outcome: ConcludedTakingBack;
        try {
            outcome = await (callersTransaction === undefined
                ? transactions.run(concludeOn)
                : concludeOn(callersTransaction));
        } catch (error) {
            // Only a consume that failed can have lost a race: the condition on it
            // refuses a caller that another one beat to the offer after the checks
            // above, and that caller's conclusion is the answer when it was for the
            // same tenant. A failure after the consume is this caller's own and
            // stands, even if somebody concludes the offer while it rolls back.
            if (!consumeFailed) throw error;
            // A lookup that fails on its own must not replace the refusal.
            const offer = await this.repo.findById(id, callersTransaction).catch(() => null);
            const concludedMeanwhile = await this.standingConclusion(
                offer,
                contracts,
                tenantId,
                callersTransaction,
            ).catch(() => null);
            if (concludedMeanwhile) {
                return this.answerStanding(concludedMeanwhile, callersTransaction);
            }
            throw error;
        }
        const { concluded, takenBack, weighedUnderTheLock } = outcome;
        if (takenBack) {
            await this.returns?.auditReturnThroughOffer(tenantId, takenBack, {
                offerId: id,
                contractId: concluded.contract.id,
                plan: concluded.offer.planKey,
                billingCycle: wireCycle(concluded.offer.billingCycle),
                planVersionId: concluded.offer.planVersionId,
            });
        }
        const addOnsIncluded = {
            ...this.includedBy(concluded, contractOptions),
            addOns: readOnAsWeighed(weighedUnderTheLock.ending, weighedUnderTheLock.running),
        };
        // After the commit, never before: ended ahead of a conclusion that is
        // then undone, the add-ons would be gone without the contract that
        // includes them. On the caller's transaction that commit is the
        // caller's, and so is the ending.
        const addOnsEnded =
            callersTransaction === undefined ? await this.endTheIncludedOnce(addOnsIncluded) : null;
        return { ...concluded, addOnsIncluded, addOnsEnded };
    }

    /**
     * The answer to a conclusion that stands already — a call retried, or one
     * that lost the race to another for the same tenant. The call that wrote
     * it may have committed without ending the add-ons it includes, cut off
     * before it got there, refused by the store, or on a transaction whose
     * caller never ended them. So they are weighed again as they run now, and
     * ended again where this call concludes on a transaction of its own;
     * ending is idempotent. On the caller's, `tx`, they are read there and
     * named only, as the first time.
     */
    private async answerStanding(
        concluded: ConcludedCheckoutOffer,
        tx?: TransactionContext,
    ): Promise<CheckoutOfferConclusion> {
        const addOnsIncluded = await this.stillIncluded(concluded, tx);
        const addOnsEnded = tx === undefined ? await this.endTheIncludedOnce(addOnsIncluded) : null;
        return { ...concluded, addOnsIncluded, addOnsEnded };
    }

    /**
     * The running add-ons a conclusion that stands includes whole and has not
     * ended yet, weighed as `conclude` weighs them, from its offer and its
     * contract. Only a booking that began by the time the contract was agreed
     * takes part: one booked after it was booked beside the contract, not
     * beside the offer, and is not the conclusion's to end. Nor is one the
     * contract names on a line of its own: it was agreed beside the offer and
     * is charged for, whatever the features go by since, and ending it here
     * would credit nothing. None is, once the contract no longer stands
     * (`stillBinds`).
     */
    private async stillIncluded(
        { offer, contract }: ConcludedCheckoutOffer,
        tx?: TransactionContext,
    ): Promise<AddOnsAConclusionIncludes> {
        if (!stillBinds(contract, new Date())) {
            return { ...this.includedBy({ offer, contract }, contract), addOns: [] };
        }
        const holds = await this.pricing.heldByTheOffer(
            offer,
            await this.pricing.standingNames(),
            tx,
        );
        const running = (await this.runningAddOnsOf(contract.tenantId, tx)).filter(
            ({ booking }) => booking.startedAt <= contract.agreedAt,
        );
        const included = addOnsAnOfferHolds(offer, holds, running).filter(
            ({ addOn }) => !contract.lineItems.some((line) => isOfTheAddOn(line, addOn.version)),
        );
        const { ending } = this.endingsOf(included, holds.plan.name, new Date(), contract);
        return {
            ...this.includedBy({ offer, contract }, contract),
            addOns: readOnAsWeighed(ending, running),
        };
    }

    /**
     * Ends the running add-ons a committed conclusion includes whole
     * (`CheckoutOfferConclusion.addOnsIncluded`): at once, or — where the
     * offer's contract takes effect later — cancelled for that moment, so
     * the subscriber keeps until then what a contract running to it may have
     * charged. Nothing is recorded and nothing credited: no contract charged
     * them beside the offer's. `conclude` calls it itself on a transaction of
     * its own; a caller that concludes on its own transaction calls it once
     * that has committed.
     *
     * Where the offer's contract no longer stands by then — a later contract
     * took its place, it was terminated, or it ran out — nothing is ended: the
     * add-ons are answered as not ended, and run on as that later contract
     * names them.
     *
     * A second call writes nothing and answers the same. A booking that moved
     * since the conclusion weighed it — cancelled, removed, or onto another
     * version or switch than its `readOn` — or a store that fails, leaves the
     * add-on running with no line in the contract, uncharged, and the answer
     * names it. Throws only for a
     * conclusion that is not committed for that tenant, ending nothing.
     */
    async endTheAddOnsIncluded(
        included: AddOnsAConclusionIncludes,
    ): Promise<AddOnsEndedWithAConclusion> {
        const ids = included.addOns.map((addOn) => addOn.subscriptionBundleId);
        if (ids.length === 0) return { ended: [], notEnded: [] };
        const { contracts } = this.conclusionPorts();
        const offer = await this.repo.findById(included.offerId);
        const standing = await this.standingConclusion(offer, contracts, included.tenantId);
        if (!standing) {
            throw new Error(
                `Checkout offer '${included.offerId}' is not concluded for tenant ` +
                    `'${included.tenantId}', and the add-ons it includes end only once its ` +
                    'conclusion is committed. Nothing was ended.',
            );
        }
        const now = new Date();
        const subscription = await this.subscriptions?.findForTenant(included.tenantId);
        if (!this.addOnsBeside || !subscription?.id || !stillBinds(standing.contract, now)) {
            return { ended: [], notEnded: ids };
        }
        const readOn = new Map<string, BookingVersionRead>();
        for (const addOn of included.addOns) {
            if (addOn.readOn) readOn.set(addOn.subscriptionBundleId, addOn.readOn);
        }
        return this.addOnsBeside.endWithAConclusion({
            tenantId: included.tenantId,
            subscriptionId: subscription.id,
            subscriptionBundleIds: ids,
            at: laterOf(now, included.effectiveFrom),
            now,
            readOn,
        });
    }

    /**
     * What concluding the open offer `offerId` would do to the add-ons
     * `tenantId` has running: which it ends, at the moment of the conclusion
     * or the later one its contract takes effect at (`effectiveFrom`, now
     * where left out), which run to a day of their own, and which run on as
     * lines of its contract — refused as the conclusion would refuse one that
     * cannot run beside its plan. `dueNet` is the offer with those lines,
     * less the unused rest of a period charged before its end that the
     * contract would open inside (`proration`), and refused as the conclusion
     * would be where that period has to end first (`SC-PRIC-121`). It counts
     * the plan's first period from the moment the contract takes effect, so
     * the application opens that window as it concludes. What the conclusion
     * charges first of the time before is beside it, in `openPeriods`.
     *
     * An offer carries no tenant: an open one is anyone's who holds its link.
     * One concluded — for this tenant or another — or expired is refused
     * before any add-on is read, as concluding it would be.
     */
    async addOnsBesideFor(
        offerId: string,
        tenantId: string,
        options: { effectiveFrom?: Date } = {},
    ): Promise<AddOnsBesideAnOfferView> {
        const offer = await this.getById(offerId);
        this.assertOpen(offer, 'consumed');
        const holds = await this.pricing.heldByTheOffer(offer, await this.pricing.standingNames());
        const running = await this.runningAddOnsOf(tenantId);
        const now = new Date();
        const at = laterOf(now, options.effectiveFrom ?? now);
        const beside = addOnsBesideAnOffer(offer, holds, running, at);
        const { ending, overlapping } = this.endingsOf(beside.held, holds.plan.name, now, {
            effectiveFrom: at,
        });
        const besideAPeriod = await this.returns?.planChargeOfAConclusion(
            tenantId,
            planConcludedBy(offer),
            at,
            () =>
                this.conclusionPorts().contracts.prepareFromOffer(
                    offer,
                    { tenantId, effectiveFrom: at },
                    undefined,
                    beside.lines,
                ),
        );
        const before = await this.returns?.accountBeforeAConclusion(tenantId, now);
        const linesNet = beside.lines.map((line) => line.priceNet);
        const dueNet = besideAPeriod
            ? sumToCents(besideAPeriod.planNet, ...addOnsNetOf(offer), ...linesNet)
            : sumToCents(offer.priceBreakdown.effectiveNet, ...linesNet);
        // One invoice, issued now: an add-on running beside it is charged for
        // periods of its own, and a contract that begins later is taxed as the
        // subscriber and the rate stand then.
        const isOneInvoiceNow = linesNet.length === 0 && at <= now;
        return {
            addOnsEnding: ending.map((addOn) => ({
                ...addOn,
                endsAt: at.toISOString(),
                creditNet: 0,
            })),
            addOnsOverlapping: overlapping,
            addOnsKeptForTheirQuota: [],
            creditCurrency: null,
            dueNet,
            creditToAccountNet: 0,
            addOnsRunningOn: beside.lines,
            proration: besideAPeriod?.proration ?? null,
            earlierContractNet: besideAPeriod
                ? besideAPeriod.earlierContractNet
                : (before?.creditedNet ?? null),
            openPeriods: before?.openPeriods ?? null,
            ...(besideAPeriod &&
                (await this.taxOfTheFirstInvoice(
                    offer,
                    tenantId,
                    at,
                    isOneInvoiceNow ? dueNet : null,
                ))),
        };
    }

    /**
     * The tax the first invoice of `offer`, concluded for `tenantId` at `at`,
     * is charged at, and the gross of `net` where that is the whole of it;
     * none for `net` null.
     */
    private async taxOfTheFirstInvoice(
        offer: CheckoutOfferRow,
        tenantId: string,
        at: Date,
        net: number | null,
    ): Promise<QuotedTaxView> {
        const { contracts, subscribers } = this.conclusionPorts();
        const tax = await subscribers.quotedTaxFor(
            { tenantId },
            contractTaxPeriod(
                { effectiveFrom: at, billingCycle: offer.billingCycle },
                contracts.installationZone,
            ),
        );
        return { tax, dueGross: net === null ? null : subscribers.grossOfOneInvoice(tax, net) };
    }

    /**
     * `endTheAddOnsIncluded` within a conclusion that has committed: what it
     * cannot do is logged and answered as not ended, never thrown, since the
     * conclusion stands.
     */
    private async endTheIncludedOnce(
        included: AddOnsAConclusionIncludes,
    ): Promise<AddOnsEndedWithAConclusion> {
        try {
            return await this.endTheAddOnsIncluded(included);
        } catch (error) {
            this.logger.error(
                `The add-ons checkout offer '${included.offerId}' includes were not ended for ` +
                    `tenant ${included.tenantId}, and run on without being charged: ${String(error)}`,
            );
            return {
                ended: [],
                notEnded: included.addOns.map((addOn) => addOn.subscriptionBundleId),
            };
        }
    }

    /**
     * What concluding `offer` does to the add-ons `running` beside it: the
     * lines its contract names, and those it ends or leaves to their day.
     */
    private weighBeside(
        offer: CheckoutOfferRow,
        holds: HeldByAnOffer,
        running: readonly BookedAddOn[],
        now: Date,
        options: { readonly effectiveFrom: Date },
    ): WeighedBeside {
        const at = laterOf(now, options.effectiveFrom);
        const beside = addOnsBesideAnOffer(offer, holds, running, at);
        return { running, beside, ...this.endingsOf(beside.held, holds.plan.name, now, options) };
    }

    /** The add-ons `held` by an offer that its conclusion ends, as of `now` or its contract's start. */
    private endingsOf(
        held: AddOnsBesideAnOffer['held'],
        planName: string,
        now: Date,
        { effectiveFrom }: { readonly effectiveFrom: Date },
    ): AddOnsAnOfferEndsAt {
        return addOnsAnOfferEndsAt(held, {
            planName,
            at: laterOf(now, effectiveFrom),
            zone: this.conclusionPorts().contracts.installationZone,
            bookings: this.bookings,
        });
    }

    /** Who and what a conclusion's add-ons are ended for, before naming them. */
    private includedBy(
        concluded: ConcludedCheckoutOffer,
        {
            tenantId,
            effectiveFrom,
        }: Pick<CreateContractFromOfferOptions, 'tenantId' | 'effectiveFrom'>,
    ): Omit<AddOnsAConclusionIncludes, 'addOns'> {
        return { offerId: concluded.offer.id, tenantId, effectiveFrom };
    }

    /**
     * Refuses an offer for a tenant with a contract in force when the offer's
     * would take effect, or one beginning after it (`SC-MKT-034`). An offer
     * concludes a first contract and ends none, so the two would run side by
     * side, each billed. A tenant in a trial has none and concludes as before;
     * a running subscription changes through its plan and its add-ons.
     */
    private async assertFirstContract(
        contracts: SubscriptionContractService,
        offerId: string,
        options: Pick<CreateContractFromOfferOptions, 'tenantId' | 'effectiveFrom'>,
        tx?: TransactionContext,
    ): Promise<void> {
        const running = await contracts.runningFrom(options.tenantId, options.effectiveFrom, tx);
        if (!running) return;
        throw new ConflictException({
            code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_CONTRACT_IN_FORCE,
            message:
                `Checkout offer '${offerId}' concludes a first contract, and this tenant already ` +
                'has one. A running subscription changes through its plan and its add-ons.',
            params: { offerId, contractId: running.id },
        });
    }

    /**
     * Throws where the subscription of `tenantId`, taken back by offer
     * `offerId` at `now`, still has a cancellation landed by then, as `tx`
     * reads it once `within` ran. Read on `tx`, since what `within` wrote is
     * not committed yet.
     */
    private async assertStartedAgain(
        offerId: string,
        tenantId: string,
        now: Date,
        tx: TransactionContext,
    ): Promise<void> {
        const subscription = await this.subscriptionRows?.findByTenantIdLocked(tenantId, tx);
        if (!subscription || !cancellationHasLanded(subscription, now)) return;
        throw new Error(
            `Checkout offer '${offerId}' takes tenant '${tenantId}' back from the end of its ` +
                'subscription, and once `within` ran, its cancellation has still landed. ' +
                '`within` starts the subscription again and empties its cancellation dates, ' +
                '`canceledAt` and `canceledEffectiveAt`, as `TenantSubscriptionWritePort.startAgain` ' +
                'does for a return through the platform. Nothing was written (SC-CANC-039).',
        );
    }

    /**
     * The add-ons `tenantId` has running now, each booking with the version it
     * is on, read on `tx` where given; none where tenant billing, its bookings
     * or the catalogue are not wired, or the tenant has no subscription. A
     * booking whose version cannot be read is left out: a booked version
     * cannot be deleted, so the row is broken, and the tenant cannot repair
     * it.
     */
    private async runningAddOnsOf(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<BookedAddOn[]> {
        const { bundles, subscriptions, bookings } = this;
        if (!bundles || !subscriptions || !bookings) return [];
        const sub = await subscriptions.findForTenant(tenantId, tx);
        if (!sub?.id) return [];
        const running = await bookings.listActiveBySubscription(sub.id, new Date(), tx);
        const read = await Promise.all(
            running.map(async (booking) => ({
                booking,
                version: await bundles.findVersionById(booking.bundleVersionId, tx),
            })),
        );
        return read.filter((entry): entry is BookedAddOn => entry.version !== null);
    }

    /**
     * Refuses an offer that names a version of an add-on the tenant has booked
     * in another version (`SC-MKT-029`), of the add-ons `running`. Concluded,
     * the contract would name a version the booking is not on, and the booking
     * would be priced from a line that is not its own. The booking changes its
     * version through the offer beside it (`SC-BUN-107`).
     */
    private async assertBookedVersionsAgree(
        offer: CheckoutOfferRow,
        running: readonly BookedAddOn[],
        tx?: TransactionContext,
    ): Promise<void> {
        const named = offer.bundleVersionIds ?? [];
        if (!this.bundles || named.length === 0) return;
        for (const { booking, version: booked } of running) {
            for (const bundleVersionId of named) {
                if (bundleVersionId === booking.bundleVersionId) continue;
                const version = await this.bundles.findVersionById(bundleVersionId, tx);
                if (!version || !sameAddOn(version, booked)) continue;
                throw new UnprocessableEntityException({
                    code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION,
                    message:
                        `Checkout offer '${offer.id}' names version ${version.version} of add-on ` +
                        `'${version.bundleKey}', which this tenant has booked in version ` +
                        `${booked.version} (booking ${booking.id}). Its version changes through ` +
                        'the offer beside the add-on.',
                    params: {
                        offerId: offer.id,
                        bundleKey: version.bundleKey,
                        subscriptionBundleId: booking.id,
                        bookedVersion: String(booked.version),
                        offeredVersion: String(version.version),
                    },
                });
            }
        }
    }

    /** The offer `id`, refused unless it can be consumed beside the add-ons `running`. */
    private async assertConsumable(
        id: string,
        running: readonly BundleVersionRow[],
        standingNames: StandingNames,
        tx?: TransactionContext,
    ): Promise<CheckoutOfferRow> {
        const existing = await this.getById(id, tx);
        this.assertOpen(existing, 'consumed');
        await this.assertBundleVersionsStillBookable(existing, tx);
        await this.pricing.assertPricedByCatalogue(existing, running, standingNames, tx);
        return existing;
    }

    /**
     * The conclusion that stands for this tenant, if the offer has one. An offer
     * carries no tenant and its id travels in a link, so a conclusion for
     * another tenant is not an answer: that caller is refused as before.
     */
    private async standingConclusion(
        offer: CheckoutOfferRow | null,
        contracts: SubscriptionContractService,
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<ConcludedCheckoutOffer | null> {
        if (!offer || offer.status !== 'consumed') return null;
        const contract = await contracts.findByOriginalOfferId(offer.id, tx);
        return contract && contract.tenantId === tenantId ? { offer, contract } : null;
    }

    private conclusionPorts(): {
        contracts: SubscriptionContractService;
        transactions: TransactionRunner;
        subscribers: SubscriberService;
    } {
        if (!this.contracts || !this.transactions || !this.subscribers) {
            throw new Error(
                'CheckoutOfferService.conclude needs the subscription contract repository, the ' +
                    'subscriber repository and a transaction runner: pass `conclusion` to ' +
                    'CheckoutOfferModule.forRoot, or give SaaSiCatModule.forRoot a persistence ' +
                    'bundle that has all three.',
            );
        }
        return {
            contracts: this.contracts,
            transactions: this.transactions,
            subscribers: this.subscribers,
        };
    }

    /**
     * Before anything is written: the subscriber to create is one that may be
     * created, or the tenant already has the party the contract is with.
     */
    private async assertParty(
        subscribers: SubscriberService,
        tenantId: string,
        subscriber: NewSubscriberDetails | undefined,
        tx?: TransactionContext,
    ): Promise<void> {
        // The party only: the tax is decided after it, over the contract's own
        // first period.
        if (!subscriber) {
            await subscribers.requireForTenant(tenantId, tx);
            return;
        }
        settleNewSubscriberDetails(subscriber);
        if (await subscribers.findByTenantId(tenantId, tx)) {
            throw new ConflictException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_ALREADY_EXISTS, { tenantId }),
            );
        }
    }

    private async assertBundleVersionsStillBookable(
        offer: CheckoutOfferRow,
        tx?: TransactionContext,
    ): Promise<void> {
        if (!this.bundles || !offer.bundleVersionIds || offer.bundleVersionIds.length === 0) {
            return;
        }
        const now = Date.now();
        const violations: Array<{ bundleVersionId: string; reason: string }> = [];
        const named: BundleVersionRow[] = [];
        for (const bundleVersionId of offer.bundleVersionIds) {
            const version = await this.bundles.findVersionById(bundleVersionId, tx);
            if (!version) {
                violations.push({ bundleVersionId, reason: 'missing' });
                continue;
            }
            // Two versions of one add-on are the same add-on twice
            // (`SC-BUN-027`), whenever the offer was made. Refused here for
            // what it is, rather than further on as prices that changed.
            if (named.some((other) => sameAddOn(other, version))) {
                violations.push({ bundleVersionId, reason: 'duplicate' });
                continue;
            }
            named.push(version);
            const reason = bundleVersionNotBookableReason(
                version,
                await this.bundles.findById(version.bundleId),
                now,
            );
            if (reason) violations.push({ bundleVersionId, reason });
        }
        if (violations.length > 0) {
            throw new UnprocessableEntityException({
                ...codedError(CONTRACT_ERROR_CODES.CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE),
                violations,
            });
        }
    }

    private assertOpen(existing: CheckoutOfferRow, action: 'changed' | 'consumed' | 'held'): void {
        if (existing.status === 'consumed') {
            throw new ConflictException(
                codedError(CONTRACT_ERROR_CODES.CHECKOUT_OFFER_ALREADY_CONSUMED, {
                    offerId: existing.id,
                    action,
                }),
            );
        }
        if (existing.status === 'expired' || this.isExpired(existing)) {
            throw new ConflictException(
                codedError(CONTRACT_ERROR_CODES.CHECKOUT_OFFER_EXPIRED, {
                    offerId: existing.id,
                    action,
                    validUntil: existing.validUntil ?? null,
                }),
            );
        }
    }

    private isExpired(row: CheckoutOfferRow): boolean {
        return isValidUntilExpired(row.validUntil, Date.now());
    }
}

/** What a conclusion weighed of the add-ons running beside an offer, and the bookings it read. */
interface WeighedBeside extends AddOnsAnOfferEndsAt {
    readonly running: readonly BookedAddOn[];
    readonly beside: AddOnsBesideAnOffer;
}

/**
 * `weighed` as two reads are compared: each booking on its version, the
 * versions the contract names, and the add-ons ended or left to their day, each
 * in one order, since a store need not list the bookings in the same order
 * twice. What a line says follows from the booking and its version. A
 * cancellation for a day after the contract takes effect is no difference: the
 * line stands until then. Nor is a switch to another version scheduled for a
 * day: the contract names the version the booking is on, and the run that makes
 * the switch writes the contract that names the new one — from the first day of
 * a contract that has not begun, as a successor of one that has. A switch made
 * already is a difference, since the booking is on another version then.
 */
function asWeighed({ running, beside, ending, overlapping }: WeighedBeside): unknown {
    const ordered = <T>(items: readonly T[], key: (item: T) => string): T[] =>
        [...items].sort((a, b) => key(a).localeCompare(key(b)));
    return {
        bookings: ordered(
            running.map(({ booking }) => `${booking.id} ${booking.bundleVersionId}`),
            (entry) => entry,
        ),
        named: ordered(
            beside.lines.map((line) => line.sourceVersionId ?? ''),
            (entry) => entry,
        ),
        ending: ordered(ending, (addOn) => addOn.subscriptionBundleId),
        overlapping: ordered(overlapping, (addOn) => addOn.subscriptionBundleId),
    };
}

/**
 * The contract `data` granting none of the add-ons `leftOut`, named on its
 * lines with an end declared: their bookings grant them until then.
 */
function leavingOut(
    leftOut: readonly string[],
    data: CreateSubscriptionContractData,
): CreateSubscriptionContractData {
    if (leftOut.length === 0) return data;
    const recorded = { ...data, entitlementSnapshot: data.entitlementSnapshot ?? null };
    return { ...data, entitlementSnapshot: grantMovedTo(recorded, data.lineItems, leftOut) };
}

/** The plan `offer` concludes, as the tenant's account reads it. */
function planConcludedBy(offer: CheckoutOfferRow): PlanConcluded {
    return {
        plan: offer.planKey,
        billingCycle: wireCycle(offer.billingCycle),
        planVersionId: offer.planVersionId,
    };
}

/** What the add-ons `offer` names itself cost, net, each for its first period less its promotions. */
function addOnsNetOf(offer: CheckoutOfferRow): number[] {
    const lines = offer.lineItems ?? [];
    return lines
        .filter((line) => line.kind === 'bundle')
        .map((line) => {
            const takenOff = (offer.promotionSnapshots ?? [])
                .filter((promotion) => addOnOfPromotion(promotion, lines) === line.sourceKey)
                .map((promotion) => -promotion.resolvedAmountNet);
            return Math.max(0, sumToCents(line.priceNet, ...takenOff));
        });
}

/**
 * Whether the contract an offer was concluded into is still the one its
 * add-ons are weighed by: in force or ahead, and not run out. Once a later
 * contract has taken its place — after a plan change, or a booking that
 * re-froze it — that contract may name and charge an add-on the offer held
 * whole, which is then no longer the conclusion's to end.
 */
function stillBinds(contract: SubscriptionContractRecord, now: Date): boolean {
    return (
        ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES.includes(contract.status) &&
        (contract.effectiveUntil === null || contract.effectiveUntil > now)
    );
}

/**
 * The add-ons `ending`, each with the version its booking was on and the
 * switch it had scheduled, as `running` read them where they were weighed.
 */
function readOnAsWeighed(
    ending: readonly AddOnAnOfferIncludes[],
    running: readonly BookedAddOn[],
): AddOnAConclusionEnds[] {
    const readOf = new Map(
        running.map(({ booking }): [string, BookingVersionRead] => [
            booking.id,
            {
                bundleVersionId: booking.bundleVersionId,
                pendingBundleVersionId: booking.pendingBundleVersionId,
                pendingVersionEffectiveAt: booking.pendingVersionEffectiveAt,
            },
        ]),
    );
    return ending.map((addOn) => ({ ...addOn, readOn: readOf.get(addOn.subscriptionBundleId) }));
}

/** The later of two moments. */
function laterOf(a: Date, b: Date): Date {
    return a.getTime() >= b.getTime() ? a : b;
}

function offerChanged(offerId: string, during = 'it was being concluded'): ConflictException {
    return new ConflictException({
        code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_CHANGED,
        // Own words: says which step met the change.
        message: `Checkout offer '${offerId}' changed while ${during}. Load it again.`,
        params: { offerId },
    });
}
