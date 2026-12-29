import { isDeepStrictEqual } from 'node:util';

import { Inject, Injectable, Optional, UnprocessableEntityException } from '@nestjs/common';
import type {
    BillingCycle,
    BundleRepository,
    CheckoutOfferPromoCodeSnapshot,
    ContractLineItemRecord,
    CreateSubscriptionContractData,
    PlanCatalog,
    PlanRepository,
    PlanVersionRow,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionContractPriceSnapshot,
    SubscriptionContractRecord,
    SubscriptionNoticeRecord,
    SubscriptionNoticeRepository,
    SubscriptionRecord,
    SubscriptionRepository,
    SubscriptionUsagePort,
    TenantSubscriptionWritePort,
    TransactionContext,
} from '@saasicat/core';
import { assertBillingCycle, isVersionActiveAt } from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { bookedAddOn } from '../entitlement/booked-add-on.js';
import { EntitlementService, type ContractLimits } from '../entitlement/entitlement.service.js';
import {
    ENTITLEMENT_SERVICE_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
} from '../entitlement/entitlement.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { cancellationLandsAt, subscriptionHasEnded } from '../entitlement/landed-cancellation.js';
import { compareBookingIds } from './booking-id-order.js';
import { BookingLock } from './booking-lock.js';
import {
    contractsBefore,
    contractsBeforeTheEnd,
    type ContractsAmong,
} from './contracts-composed-among.js';
import {
    activationsRecorded,
    awaitsItsCode,
    cameWithTheActivation,
    contractAnActivationOwes,
    contractOwedAmong,
    type ContractOfAnActivation,
} from './activation-contract-due.js';
import {
    contractChanged,
    contractNoneToSucceed,
    isRateNotDecided,
    SUCCESSOR_ATTEMPTS,
    SubscriptionContractService,
    type IntendedContract,
    type SuccessorOptions,
    withComposedLines,
} from '../subscription-contract/subscription-contract.service.js';
import type { SuccessorAgreement } from '../subscription-contract/contract-agreement.js';
import { wasEndedPast } from '../subscription-contract/contract-runs-from.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    bookingsLeft,
    endedByTheChange,
    endsTheChangeRecords,
    movedByTheChange,
    type BookingOnItsVersion,
    type BookingsLeft,
    type EndingBookings,
    type MomentsOfAChange,
} from './bookings-a-change-leaves.js';
import {
    coveredAddOnEndsOf,
    coveredAddOnLines,
    coveredAddOnSourceKeyOf,
    type CoveredAddOnEnd,
} from './covered-add-on-lines.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';
import { generatedDiscountLine } from '../checkout-offer/discount-line-items.js';
import { buildLabel, promoCodeDiscountNet } from '../promo/calculator.js';
import { PromoCodesService, type RedeemedPromoCode } from '../promo/promo.service.js';
import {
    planDefOfVersion,
    isPlanNotSoldInCycle,
    listPriceNet,
    planNotSoldInCycle,
} from './plan-helpers.js';
import {
    CONTRACT_FREEZE_SOURCE_PORT_TOKEN,
    type AddOnPriceHold,
    type ChangeOfAContract,
    type ContractChangeTerms,
    type ContractFreezeBundleSnapshot,
    type ContractFreezePort,
    type ContractFreezeSourcePort,
    type ContractOfAChange,
    type ContractTarget,
    type EndsAddOnsContractTerms,
    type RedemptionAsRead,
    type RetirementContractTerms,
} from './contract-freeze.tokens.js';
import {
    contractTotalsOf,
    type PricedContractLineItem,
    recordComposedLinesMoney,
    withoutMoney,
} from '../subscription-contract/contract-line-item-money.js';
import {
    assertContractWindow,
    assertNoNegativeDiscount,
    assertOnePlanLine,
    assertTaxRatePercent,
} from '../subscription-contract/contract-refusals.js';
import {
    addOnPriceHoldTitle,
    priceHoldTitle,
} from '../subscription-contract/generated-line-titles.js';
import { contractTaxPeriod, rateOfTheFile } from '../tax/tax-treatments.js';
import { FeatureWithdrawalContractService } from './feature-withdrawal-contract.service.js';
import { firstCoveredInSelection, type ChosenAddOn, type PlanNamed } from './add-on-covered.js';
import {
    contractLineOfABooking,
    markedAsMovedBy,
    markedForAddOnSwitch,
} from './booked-add-on-line.js';
import type { PlanInRhythm } from './add-on-fits-plan.js';
import { versionOnSale } from './version-on-sale.js';
import { differenceHeld, differenceHeldOnTaking } from './add-on-prices-held.js';
import { addOnHoldOf, priceHoldKeyOf } from './charges/charge-entries.js';
import { momentAfter } from './a-change-a-run-makes.js';
import { agreedFromOn, contractEndedBy } from './charges/contracts-as-priced.js';
import { DiscountsAsCharged } from './discounts-as-charged.js';
import { lastDayBefore } from './retirement-reach.js';
import { runsPast, type BookingToConvert } from './trial-conversion.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

// SubscriptionContractFreezeService (#18) — on a plan change, freezes the
// agreed service as a `SubscriptionContract` with `entitlementSnapshot`.
// The `EntitlementService` reads the active contract FIRST → from the change
// onward the tenant's entitlements are catalog-independent (AdminUI edits/deletes
// no longer touch the running plan), and the change is documented audit-safely
// via the frozen line items + prices.
//
// Generic: uses EntitlementService + SubscriptionContractService + PlanCatalogSource.
// Consumer-specific is only the bundle/version data access
// (`ContractFreezeSourcePort`).

/**
 * An add-on line as a selection judges it. Ordered by the version it names,
 * as a selection of versions is; a line from a source that names none is
 * ordered by its add-on.
 */
function addOnOfLine(line: PricedContractLineItem): ChosenAddOn {
    return {
        bundleVersionId: line.sourceVersionId ?? line.sourceKey,
        features: line.featuresSnapshot,
        label: line.titleSnapshot,
    };
}

/** What a trial converts with, beyond the version it is paid on. */
export interface TrialAsConverted {
    /**
     * The bookings the contract has a line for, each priced beside the plan
     * converted onto. Null where the installation reads none: then the source
     * says what is booked.
     */
    readonly bookings: readonly BookingToConvert[] | null;
    /** What the contract repeats of the one whose place it takes from its first day; null where it takes none. */
    readonly discounts: DiscountsCarried | null;
}

/** The discounts a contract was concluded with: their lines, and what they were made from. */
export interface DiscountsCarried {
    readonly lineItems: readonly ContractLineItemRecord[];
    readonly promotionSnapshots: readonly unknown[];
    readonly promoCodeSnapshots: readonly unknown[];
}

/** What a contract that books no add-on carries of them. */
const NOTHING_BOOKED: ContractFreezeBundleSnapshot = { lineItems: [], bundleVersionIds: [] };

/** What a contract holds beside its plan line, and grants with it. */
interface BesideThePlan {
    readonly bundles: ContractFreezeBundleSnapshot;
    readonly limits: ContractLimits;
    /** A line for each end of a booking by a change the contract records. */
    readonly covered: readonly PricedContractLineItem[];
    /** Whether a line it adds although the others hold every feature of it refuses it (`addedLineCovered`). */
    readonly refusesWhatIsCovered: boolean;
    /** The bookings its discounts are counted beside, ended ones included; none where the installation reads none. */
    readonly bookings: readonly SubscriptionBundleRecord[];
}

/** What a contract is composed from. */
interface ContractToCompose {
    readonly tenantId: string;
    readonly plan: string;
    readonly versionOf: () => Promise<PlanVersionRow>;
    readonly intended: IntendedContract;
    readonly beside: (bound: PlanVersionRow, catalog: PlanCatalog) => Promise<BesideThePlan>;
    readonly terms?: ContractChangeTerms | null;
    /** The contract starts a subscription that ended again (`ContractTarget.startsAgain`). */
    readonly startsAgain?: boolean;
    readonly discounts?: DiscountsCarried | null;
    /**
     * When the change it records takes effect, where that is before it begins
     * (`contractsAsPriced`). Left out, it takes effect as the contract begins.
     */
    readonly takesEffectAt?: Date;
    /** What becomes of the price held for a booking that moves to another version; null where none was. */
    readonly holdMovedAlong?: HoldMovedAlong | null;
    /** Whether the code redeemed is one the contract records; left out, any is. */
    readonly recordsCode?: (redeemed: RedeemedPromoCode) => boolean;
    /** The tenant's contracts it is composed among; left out, those on record. */
    readonly among?: ContractsAmong;
}

/** What the switch of a plan holds of an add-on once its booking is on another version. */
interface HoldMovedAlong {
    /** Null where that version costs no more beside the replacement. */
    readonly held: HeldBesideThePlan | null;
}

/** The price of an add-on held beside a plan, with the retirement whose switch holds it. */
interface HeldBesideThePlan extends AddOnPriceHold {
    readonly retirementId: string;
}

/**
 * The versions a contract has a line for and grants nothing of: the snapshot
 * names them, or a reader would take the line for an add-on it contains.
 */
function billedOnly({ billed, granted }: BookingsLeft): string[] {
    const grantedVersions = new Set(granted.map(({ version }) => version.id));
    return billed.map(({ version }) => version.id).filter((id) => !grantedVersions.has(id));
}

/** What a change does beside binding a version, as its contract is composed for it. */
interface ChangeAsLeft
    extends
        Pick<MomentsOfAChange, 'takesEffectAt'>,
        Pick<ContractToCompose, 'recordsCode'>,
        Pick<ChangeOfAContract, 'addOnMoved' | 'terms' | 'onlyAsSuccessor'> {
    /** The bookings it ends, and when. */
    readonly ending: EndingBookings;
    /** Those of them the contract has a line for, with what holds each now. */
    readonly named: readonly CoveredAddOn[];
    /**
     * The activation it is written for, where that is long after it was agreed
     * (`writeContractDue`): then it names no add-on booked since it took effect,
     * and is refused for none it names.
     */
    readonly owed?: ContractOfAnActivation;
}

/** The bookings of a subscription, ended ones included. */
interface BookingsOfASubscription {
    readonly subscriptionId: string;
    readonly bookings: readonly SubscriptionBundleRecord[];
}

/** What the bookings a change ended give a contract. */
interface CoveredAddOns {
    /** The add-on versions of the bookings the change ends as the contract takes effect. */
    readonly ending: ReadonlySet<string>;
    /** A line for each end the contract records. */
    readonly lines: readonly PricedContractLineItem[];
    /** The bookings they were read from, as they are on record. */
    readonly bookings: readonly SubscriptionBundleRecord[];
}

/** What a contract that no change ended a booking for carries of them. */
const NOTHING_COVERED: CoveredAddOns = { ending: new Set(), lines: [], bookings: [] };

/** The rhythm of a contract, as its lines spell it. */
function cycleOf({ cycle }: Pick<IntendedContract, 'cycle'>): 'monthly' | 'yearly' {
    return cycle === 'YEARLY' ? 'yearly' : 'monthly';
}

/** The add-ons booked, less the lines of the bookings a change ends (`ending`, by version). */
function withoutEnding(
    bundles: ContractFreezeBundleSnapshot,
    ending: ReadonlySet<string>,
): ContractFreezeBundleSnapshot {
    if (ending.size === 0) return bundles;
    return {
        lineItems: bundles.lineItems.filter(
            (line) => line.sourceVersionId == null || !ending.has(line.sourceVersionId),
        ),
        bundleVersionIds: bundles.bundleVersionIds.filter((id) => !ending.has(id)),
    };
}

@Injectable()
export class SubscriptionContractFreezeService implements ContractFreezePort {
    constructor(
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        // tsup build has no emitDecoratorMetadata — class type args explicitly @Inject.
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService,
        @Inject(CONTRACT_FREEZE_SOURCE_PORT_TOKEN)
        private readonly source: ContractFreezeSourcePort,
        // Required: without it a contract would name none of the discounts that
        // run on, and state more than the account asks.
        @Inject(DiscountsAsCharged) private readonly discounts: DiscountsAsCharged,
        @Optional()
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        writes: TenantSubscriptionWritePort | null = null,
        // Both optional: without the promo module nothing is redeemed, and the
        // subscription is how a redemption is found.
        @Optional()
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort | null = null,
        @Optional()
        @Inject(PromoCodesService)
        private readonly promoCodes: PromoCodesService | null = null,
        // Present where features are withdrawn: a contract written for any
        // reason carries the reductions no contract of the tenant records yet.
        @Optional()
        @Inject(FeatureWithdrawalContractService)
        private readonly withdrawalReductions: FeatureWithdrawalContractService | null = null,
        // Reads the version a plan change will bind, to compose its contract
        // before the change is written. Without it no version a change names can
        // be read, and none is on sale: only a change that names none and keeps
        // the plan is composed. `TenantBillingModule` refuses the start then.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        // Both optional: a booking a change ended is read from its record and
        // the booking itself, and without either no change ends one.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // The lock on the subscription a contract is ended under, which
        // `TenantBillingModule` provides wherever it provides this service.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Bound beside the bookings, whose versions it reads.
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Reads which version the subscription is bound to once a change is
        // written, on the transaction its contract is written on, and where a
        // subscription that gets its first contract ends: the store the lock
        // reads too.
        @Inject(SUBSCRIPTION_REPOSITORY_TOKEN)
        private readonly subscriptionRows: Pick<
            SubscriptionRepository,
            'findByTenantId' | 'findByTenantIdLocked'
        >,
    ) {
        // Said once, at start. A write that does not bind is wrong for every
        // tenant at once: a change would name one version in its contract and
        // leave the subscription on another, and each freeze after it would
        // refuse on its own.
        if (writes?.bindsPlanVersion === false) {
            throw new Error(
                'The contract freeze records the plan version a subscription is bound to, and ' +
                    "this installation's subscription write does not bind it on a plan change. " +
                    'With @saasicat/adapter-prisma, leave `tenantSubscription.synchronizePlanVersion` ' +
                    'at its default of true — or do not configure `contractFreeze`.',
            );
        }
    }

    assertPartyFor(tenantId: string, intended: IntendedContract | null): Promise<void> {
        return this.contracts.assertPartyFor(tenantId, intended);
    }

    async assertContractFor(
        tenantId: string,
        target: ContractTarget,
        intended: IntendedContract | null,
        terms?: EndsAddOnsContractTerms,
    ): Promise<void> {
        const composed = intended ? await this.composeFor(tenantId, target, intended, terms) : null;
        if (!composed) await this.contracts.assertPartyFor(tenantId, intended);
    }

    async composeFor(
        tenantId: string,
        target: ContractTarget,
        intended: IntendedContract,
        terms?: EndsAddOnsContractTerms,
    ): Promise<CreateSubscriptionContractData | null> {
        assertBillingCycle(intended.cycle, `The contract for tenant ${tenantId}`);
        const version = await this.versionToBind(tenantId, target);
        if (!version) return null;
        if (!target.startsAgain) {
            const { effectiveFrom } = intended;
            const { next } = await this.composeAsLeft(tenantId, version, intended, {
                ending: new Map((terms?.endsAddOns ?? []).map((id) => [id, effectiveFrom])),
                named: [],
                takesEffectAt: effectiveFrom,
                addOnMoved: null,
                terms: null,
                onlyAsSuccessor: false,
            });
            return next;
        }
        return this.compose({
            tenantId,
            plan: target.plan,
            versionOf: () => Promise.resolve(version),
            intended,
            beside: async (bound, catalog) => ({
                bundles: NOTHING_BOOKED,
                limits: await this.entitlements.computeContractLimits(
                    tenantId,
                    intended.effectiveFrom,
                    catalog,
                    { version: bound, startsAgain: true },
                ),
                covered: [],
                refusesWhatIsCovered: true,
                bookings: [],
            }),
            startsAgain: true,
        });
    }

    /**
     * The contract `change` concludes as `intended`, composed before anything
     * of the change is written, for the subscription as the change leaves it:
     * on the version it binds, with the add-ons that run on beside it, the one
     * it moves on the version it moves it to, and a line for each it ends, but
     * none for one it leaves out (`change.addOnsLeftOut`); with what its lines
     * record of a retirement or a switch (`change.terms`), and with the contract
     * whose place it takes, for `writeOfAChange` to write with the change. Where
     * `freezeOnPlanChange`
     * would write a contract once the change is made, this is that one, field
     * for field, less what the source prices by rules of its own: here an
     * add-on costs what its version says beside the plan.
     *
     * A contract that begins after the change takes effect (`change.boundAt`)
     * prices from there (`contractsAsPriced`), and names what has ended and
     * counts what was charged since. One the subscriber asked for ends where
     * the contract it was due under did, if that is over and none follows
     * (`endingWithTheOneBefore`). It then records no code redeemed after the
     * change took effect: over as it is written, it would keep that code from
     * the next contract, which it belongs to.
     *
     * Refused where the change is made only in place of a contract in force
     * (`change.onlyAsSuccessor`) and none is as this one begins.
     *
     * `null` where the version it names cannot be read, or none can that the
     * change would bind: then no contract can name it.
     */
    async composeForAChange(
        tenantId: string,
        change: ChangeOfAContract,
        intended: IntendedContract,
    ): Promise<ContractOfAChange | null> {
        assertBillingCycle(intended.cycle, `The contract for tenant ${tenantId}`);
        const version = await this.versionAChangeBinds(tenantId, change);
        if (!version) return null;
        const { addOnsEnding, addOnsLeftOut, addOnsEndAt } = change;
        const ending = new Map([
            ...addOnsLeftOut.map((id) => [id, addOnsEndAt] as const),
            ...addOnsEnding.map(
                ({ subscriptionBundleId, endsAt = addOnsEndAt }) =>
                    [subscriptionBundleId, endsAt] as const,
            ),
        ]);
        // Read before the contract is composed: a code redeemed while it is
        // then differs under the lock, whether or not the contract names it.
        const redemption = await this.redemptionOf(tenantId);
        const asIfOnTime = change.onlyAsSuccessor
            ? intended
            : await this.endingWithTheOneBefore(tenantId, intended, change.boundAt);
        const endsEarlier = asIfOnTime.endsAt?.getTime() !== intended.endsAt?.getTime();
        return {
            ...(await this.composeAsLeft(tenantId, version, asIfOnTime, {
                ending,
                named: addOnsEnding,
                takesEffectAt: change.boundAt,
                recordsCode: endsEarlier
                    ? ({ redeemedAt }) => redeemedAt <= change.boundAt
                    : undefined,
                addOnMoved: change.addOnMoved,
                terms: change.terms,
                onlyAsSuccessor: change.onlyAsSuccessor,
            })),
            redemption,
        };
    }

    /**
     * Writes the contract of a change on `tx`, once the change is written
     * there. Throws where the subscription is bound to another version than the
     * contract names (`assertBoundAsNamed`), and where it would settle the one
     * an activation still owes (`assertNoActivationOwes`).
     */
    async writeOfAChange(
        { previous, next, redemption }: ContractOfAChange,
        tx: TransactionContext,
        agreed?: SuccessorAgreement,
    ): Promise<boolean> {
        if (redemption && !(await this.redemptionStands(redemption, tx))) return false;
        await this.assertBoundAsNamed(next, tx);
        await this.assertNoActivationOwes(next.tenantId, tx);
        try {
            const written = await this.contracts.writeSuccessor(
                previous,
                next,
                next.effectiveFrom,
                withComposedLines({ agreement: agreed }),
                tx,
            );
            return written !== null;
        } catch (error) {
            // Composed at the rate decided then: another one now means that
            // the subscriber's origin moved in between.
            if (isRateNotDecided(error)) return false;
            throw error;
        }
    }

    /**
     * Refuses the contract of a change whose write left the subscription on
     * another version than the contract names: written beside it, the account
     * would find no price for the plan the subscription is on, and charge
     * nothing for it. A subscription store that does not say which version is
     * bound leaves nothing to compare.
     */
    private async assertBoundAsNamed(
        { tenantId, originalPlanVersionId: named }: CreateSubscriptionContractData,
        tx: TransactionContext,
    ): Promise<void> {
        const bound = (await this.subscriptionRows.findByTenantIdLocked(tenantId, tx))
            ?.planVersionId;
        if (!bound || !named || bound === named) return;
        throw new Error(
            `The change left the subscription on plan version '${bound}', and its contract names ` +
                `'${named}'. \`TenantSubscriptionWritePort.changePlanImmediate\` has to bind the ` +
                'version it is given as `quotedPlanVersionId`, or keep the one bound where ' +
                '`keepsBoundVersion` is set, on the transaction it is given.',
        );
    }

    /**
     * Refuses the contract of a change while an activation before it still owes
     * its own (`writeContractDue`): written, it would settle that one, and nobody
     * would charge the days between the two at what the activation agreed.
     * Whoever makes a change has the one due written first, so this says that
     * writing it failed.
     */
    private async assertNoActivationOwes(tenantId: string, tx: TransactionContext): Promise<void> {
        const owed = await this.owedByAnActivation(tenantId, tx);
        if (!owed) return;
        throw new Error(
            `The contract of tenant ${tenantId}'s activation at ${owed.at.toISOString()} is not ` +
                'written yet, and no other contract takes its place before it is.',
        );
    }

    /** Whether `activation` is about to redeem the code sent with it. */
    private async isCodeToCome(
        tenantId: string,
        activation: ContractOfAnActivation,
    ): Promise<boolean> {
        if (activation.codeRedeemedBeside === null || !this.promoCodes) return false;
        const subscriptionId = (await this.subscriptions?.findForTenant(tenantId))?.id;
        if (!subscriptionId) return false;
        const redeemed = await this.promoCodes.redeemedCodeFor(subscriptionId);
        return awaitsItsCode(activation, redeemed, new Date());
    }

    /** Whether a code is redeemed for the tenant's subscription; null where nothing is redeemed at all. */
    private async redemptionOf(tenantId: string): Promise<RedemptionAsRead | null> {
        if (!this.promoCodes) return null;
        const subscriptionId = (await this.subscriptions?.findForTenant(tenantId))?.id;
        if (!subscriptionId) return null;
        return { subscriptionId, redeemedAt: await this.promoCodes.redeemedAt(subscriptionId) };
    }

    /**
     * Whether the code redeemed for a subscription is, on `tx`, the one read. A
     * redemption writes neither the subscription, its bookings nor its
     * contracts, so the lock on them sees none; and a contract written after it
     * that does not name the code would keep it out of every later one
     * (`redeemedCodeNotYetRecorded`).
     */
    private async redemptionStands(
        { subscriptionId, redeemedAt }: RedemptionAsRead,
        tx: TransactionContext,
    ): Promise<boolean> {
        const now = (await this.promoCodes?.redeemedAt(subscriptionId, tx)) ?? null;
        return now?.getTime() === redeemedAt?.getTime();
    }

    /**
     * The contract a trial converts into, composed as `composeForAChange`
     * composes one and not written: for the subscription as the conversion
     * leaves it, paid on `target`, with the bookings and discounts `converted`
     * names. `null` where the version cannot be read as one of `target`'s plan.
     */
    async composeForConversion(
        tenantId: string,
        target: ContractTarget,
        intended: IntendedContract,
        converted: TrialAsConverted,
    ): Promise<CreateSubscriptionContractData | null> {
        const version = await this.versionToBind(tenantId, target);
        if (!version) return null;
        const bookings = converted.bookings && bookingsNamed(converted.bookings);
        return this.compose({
            tenantId,
            plan: target.plan,
            versionOf: () => Promise.resolve(version),
            intended,
            beside: async (bound, catalog) => {
                const beside = await this.besideBookings(
                    tenantId,
                    bound,
                    intended,
                    catalog,
                    bookings && { billed: bookings, granted: bookings },
                );
                const { effectiveFrom } = intended;
                const covered = await this.coveredAddOnsOf(
                    tenantId,
                    effectiveFrom,
                    cycleOf(intended),
                    [],
                );
                return {
                    ...beside,
                    covered: covered.lines,
                    // A conversion ends the add-ons the plan includes itself, and
                    // names one that ended since for the days it ran: where it says
                    // what is booked, nothing is left to refuse.
                    refusesWhatIsCovered: bookings === null,
                    bookings: covered.bookings,
                };
            },
            discounts: converted.discounts,
        });
    }

    /**
     * The contract of a subscription on `version` as `intended`, with its
     * bookings as a change that takes effect at `takesEffectAt` leaves them:
     * the one `addOnMoved` names on its new version, and those `ending` names
     * ended when it says. An end has a line where `named` says what holds
     * the add-on now; one that is not named has none, which changes nothing the
     * contract is refused for.
     */
    private async composeAsLeft(
        tenantId: string,
        version: PlanVersionRow,
        intended: IntendedContract,
        {
            ending,
            named,
            takesEffectAt,
            recordsCode,
            addOnMoved,
            terms,
            onlyAsSuccessor,
            owed,
        }: ChangeAsLeft,
    ): Promise<Omit<ContractOfAChange, 'redemption'>> {
        const { effectiveFrom } = intended;
        const { previous, among } = await this.contractLeftAt(tenantId, effectiveFrom, {
            alsoEnded: owed !== undefined,
        });
        if (!previous && onlyAsSuccessor) throw contractNoneToSucceed(tenantId, effectiveFrom);
        const subscriptionEndsAt = await this.endToWriteOver(previous, tenantId, intended.endsAt);
        const endsAt = owed
            ? endInItsPlace(previous, owed, subscriptionEndsAt)
            : subscriptionEndsAt;
        const asLeft = { ...intended, endsAt };
        const moments = { takesEffectAt, contractFrom: effectiveFrom };
        const holdMovedAlong =
            addOnMoved &&
            (await this.holdMovedAlong(tenantId, version.planId, addOnMoved, {
                cycle: intended.cycle,
                takesEffectAt,
                isTakenAtOnce: !onlyAsSuccessor,
            }));
        const next = await this.compose({
            tenantId,
            plan: version.planId,
            versionOf: () => Promise.resolve(version),
            intended: asLeft,
            beside: async (bound, catalog) => {
                const read = await this.bookingsOf(tenantId);
                const agreed = (read?.bookings ?? []).filter(
                    ({ startedAt }) => !owed || startedAt <= takesEffectAt,
                );
                const booked = read && {
                    ...read,
                    bookings: endedByTheChange(movedByTheChange(agreed, addOnMoved), ending),
                };
                const left =
                    booked && (await this.bookingsLeftOf(booked.bookings, ending, moments));
                const cycle = cycleOf(asLeft);
                return {
                    ...(await this.besideBookings(tenantId, bound, asLeft, catalog, left)),
                    covered: booked
                        ? await this.linesOfEnds(tenantId, booked, effectiveFrom, cycle, {
                              ahead: named,
                              among,
                          })
                        : [],
                    // The add-ons of one agreed before ran beside it, and nobody
                    // is left to book them otherwise.
                    refusesWhatIsCovered: !owed,
                    bookings: booked?.bookings ?? [],
                };
            },
            terms,
            takesEffectAt,
            holdMovedAlong,
            recordsCode,
            among,
        });
        return { previous, next };
    }

    /**
     * The contract one from `at` takes the place of, and the tenant's contracts
     * as that one is composed among them: the one in force at `at` or, where
     * `alsoEnded`, one that ran then and is over by now, with that one still
     * running.
     */
    private async contractLeftAt(
        tenantId: string,
        at: Date,
        { alsoEnded }: { readonly alsoEnded: boolean },
    ): Promise<{
        readonly previous: SubscriptionContractRecord | null;
        readonly among: ContractsAmong;
    }> {
        const inForce = await this.contracts.findActiveByTenantId(tenantId, at);
        if (inForce || !alsoEnded) return { previous: inForce, among: this.contracts };
        const ofTheTenant = await this.contracts.list({ tenantId });
        const ended = ofTheTenant.find((contract) => wasEndedPast(contract, at));
        if (!ended) return { previous: null, among: this.contracts };
        return { previous: ended, among: contractsBeforeTheEnd(this.contracts, ended) };
    }

    /**
     * What the early switch of the plan holds of the price of a booking that
     * moves, worked out for the version it moves to (`SC-BUN-116`): what that
     * one costs more beside `planKey` than beside the plan the subscription
     * left. One the tenant takes at once (`isTakenAtOnce`) is held where it was
     * offered as costing no more, at what the add-on cost at most
     * (`differenceHeldOnTaking`). Null where the switch holds nothing for the
     * version it leaves, or the tenant takes a dearer one. The hold names the
     * version it is for, so the one agreed first takes nothing off any more.
     *
     * Every contract of the tenant is asked, since one written late prices days
     * the hold ran on that the contract in force no longer names.
     */
    private async holdMovedAlong(
        tenantId: string,
        planKey: string,
        { subscriptionBundleId, to }: NonNullable<ChangeOfAContract['addOnMoved']>,
        {
            cycle,
            takesEffectAt,
            isTakenAtOnce,
        }: {
            readonly cycle: BillingCycle;
            readonly takesEffectAt: Date;
            readonly isTakenAtOnce: boolean;
        },
    ): Promise<HoldMovedAlong | null> {
        const booking = (await this.bookingsOf(tenantId))?.bookings.find(
            ({ id }) => id === subscriptionBundleId,
        );
        if (!booking) return null;
        const rhythm = booking.billingCycle ?? cycle;
        const contracts = await this.contracts.list({ tenantId });
        for (const line of contracts.flatMap(({ lineItems }) => lineItems)) {
            const hold = addOnHoldOf(line);
            if (
                hold?.subscriptionBundleId !== booking.id ||
                hold.bundleVersionId !== booking.bundleVersionId ||
                hold.besidePlan !== planKey ||
                hold.heldAsBeside === null ||
                hold.until <= takesEffectAt ||
                line.billingCycle !== cycleOf({ cycle: rhythm })
            ) {
                continue;
            }
            const { retirementId, until, heldAsBeside } = hold;
            const [version, left] = await Promise.all([
                this.bundles?.findVersionById(to),
                this.bundles?.findVersionById(booking.bundleVersionId),
            ]);
            if (!version || !left) return null;
            const plans = { beside: planKey, asBeside: heldAsBeside };
            const amountNet = isTakenAtOnce
                ? differenceHeldOnTaking(version, { left, heldNet: hold.amountNet }, plans, rhythm)
                : differenceHeld(version, plans, rhythm);
            if (amountNet === null) return isTakenAtOnce ? null : { held: null };
            return {
                held: {
                    retirementId,
                    subscriptionBundleId,
                    bundleVersionId: to,
                    amountNet,
                    until,
                    lastDay: lastDayBefore(until, this.contracts.installationZone),
                    heldAsBeside,
                },
            };
        }
        return null;
    }

    /**
     * `intended`, for a change that took effect at `takesEffectAt` and is made
     * later, where the contract the tenant was under then or since has ended
     * and none follows it: the change's own ends there too. Made on its date,
     * it would have been the one that ended; running on, it would put the
     * tenant under a contract again that somebody ended, and charge the time
     * since. It begins after the one it replaces did, and prices from its date
     * all the same (`contractsAsPriced`).
     *
     * Not where the change took effect once that contract had ended: then it
     * begins a new one, which runs on.
     */
    private async endingWithTheOneBefore(
        tenantId: string,
        intended: IntendedContract,
        takesEffectAt: Date,
    ): Promise<IntendedContract> {
        const { effectiveFrom, endsAt } = intended;
        const now = new Date();
        if (effectiveFrom >= now) return intended;
        const last = contractEndedBy(await this.contracts.list({ tenantId }), now);
        if (!last || last.effectiveUntil <= takesEffectAt) return intended;
        const next = momentAfter(last.effectiveFrom);
        return {
            ...intended,
            effectiveFrom: next > effectiveFrom ? next : effectiveFrom,
            endsAt: endsAt && endsAt < last.effectiveUntil ? endsAt : last.effectiveUntil,
        };
    }

    /**
     * The version a change to `target` binds, or `null` where it cannot be
     * read as a version of that plan — no repository reads versions by id, or
     * one went in between, which the write refuses on its own.
     */
    private async versionToBind(
        tenantId: string,
        target: ContractTarget,
    ): Promise<PlanVersionRow | null> {
        const version =
            target.planVersionId === null
                ? await this.source.findBoundPlanVersion(tenantId)
                : await this.versionNamed(target.planVersionId);
        return version?.planId === target.plan ? version : null;
    }

    /** The version `id` names, or `null` where it cannot be read. */
    private async versionNamed(id: string): Promise<PlanVersionRow | null> {
        return (await this.plans?.findVersionById?.(id)) ?? null;
    }

    /**
     * The version the subscription store binds for `change`: the one it names,
     * while that can be booked where the change begins; otherwise the version
     * bound, for a change that keeps the plan, and the version on sale then,
     * for one onto another plan. A retirement names the version its subscribers
     * move onto, on sale or not: that one and no other, and whether it still
     * takes bookings the store decides as it binds it. `null` where none can be
     * read, and where the one it names cannot: whether that can be booked is
     * then not known, and another in its place could cost what nobody was
     * quoted.
     */
    private async versionAChangeBinds(
        tenantId: string,
        { plan, planVersionId, boundAt, terms }: ChangeOfAContract,
    ): Promise<PlanVersionRow | null> {
        if (planVersionId !== null) {
            const named = await this.versionNamed(planVersionId);
            if (!named) return null;
            const { planId, validFrom, endsAt } = named;
            if (terms && 'retirementId' in terms) return planId === plan ? named : null;
            // A last day the publication of a successor gave it does not count
            // against a version named: it was quoted before the successor.
            if (planId === plan && isVersionActiveAt({ validFrom, endsAt }, boundAt)) return named;
        }
        const bound = await this.versionToBind(tenantId, { plan, planVersionId: null });
        if (bound) return bound;
        return this.plans ? versionOnSale(this.plans, plan, boundAt) : null;
    }

    async hasContractInForce(tenantId: string, at: Date): Promise<boolean> {
        return (await this.contractInForceSince(tenantId, at)) !== null;
    }

    async contractInForceSince(tenantId: string, at: Date): Promise<Date | null> {
        return (await this.contracts.findActiveByTenantId(tenantId, at))?.effectiveFrom ?? null;
    }

    async underContractFrom(tenantId: string, from: Date, until: Date): Promise<Date | null> {
        return agreedFromOn(await this.contracts.list({ tenantId }), from, until);
    }

    /**
     * Ends the contract where the subscription ends as it stands under the lock
     * on it, read on the transaction the contract is ended on — not where the
     * caller ended it. Each way that ends a subscription writes the end into
     * its row first, and that write waits for the lock; so the end read here is
     * the last one written, whichever way wrote it: an end at once that brought
     * a cancellation forward while the cancellation's call was on its way, or
     * an application's route that moved the end later and ended the contract
     * there itself. A subscription that records no end, or none any more,
     * ends no contract. It never moves a contract's end later: one that
     * already ends on or before the end read is not in force then, and is
     * left as it is.
     *
     * A successor written without the lock — an operator's refresh, the
     * reductions of a withdrawn feature — may take the contract's place after
     * it was read here. The contract replaced then keeps the end it has, and
     * what runs is read again and ended in its stead: ended by its date, the
     * subscription would leave the successor running for good, its tenant
     * refused a new subscription until an operator ends that contract, and
     * never deleted. A successor that begins after the end — one written a
     * moment after an end at once — ends as it begins, in force on no day; the
     * contract it replaced keeps the end the successor gave it. Where each
     * contract read is replaced in turn, that is refused rather than passed
     * over.
     */
    async endOnCancellation(tenantId: string): Promise<void> {
        await this.lock.writeAsItStands(tenantId, async (subscription, tx) => {
            const endsAt = subscription && cancellationLandsAt(subscription);
            if (!endsAt) return;
            for (let attempt = 0; attempt < SUCCESSOR_ATTEMPTS; attempt++) {
                // The contract ends when the subscription does, and nothing
                // replaces it. It is asked for as of the end rather than now,
                // so a cancellation recorded ahead of time ends the contract
                // that is running at that moment rather than whichever one is
                // running when the write happens; one already ended there is
                // not found, and stays as it is.
                const running = await this.contracts.toEndAt(tenantId, endsAt, tx);
                if (!running) return;
                const ended = await this.endWith(running, tenantId, subscription, endsAt, tx);
                if (ended) return;
            }
            throw contractChanged(tenantId);
        });
    }

    /**
     * Ends `contract` where its subscription ends at `endsAt`; `null` where it
     * is over meanwhile. One that begins after the end was never in force, and
     * ends as it begins.
     *
     * The contract of a subscription ended at once is `terminated`: it leaves
     * nothing to succeed (`hasContractToSucceed`). Any other cancellation lands
     * on the end of a period the customer agreed to, and only its end is
     * written: the invoice side has to keep finding the contract until then,
     * the window in `findActiveByTenantId` stops it afterwards, and a run can
     * still make under it what was due before that end. Which of the two it is
     * says the row and not the clock: this may be written long after the
     * cancellation, by a repeat of it.
     */
    private endWith(
        contract: SubscriptionContractRecord,
        tenantId: string,
        { canceledAt }: { readonly canceledAt: Date | null },
        endsAt: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        if (endsAt <= contract.effectiveFrom) {
            return this.contracts.endAsItBegins(contract, tenantId, tx);
        }
        const isAtOnce = canceledAt?.getTime() === endsAt.getTime();
        return this.contracts.terminateAsRead(
            contract,
            {
                tenantId,
                effectiveUntil: endsAt,
                status: isAtOnce && endsAt <= new Date() ? 'terminated' : null,
            },
            tx,
        );
    }

    async freezeOnPlanChange(
        tenantId: string,
        newPlan: string,
        billingCycle: BillingCycle,
        effectiveFrom: Date,
        endsAt: Date | null = null,
        terms?: ContractChangeTerms,
    ): Promise<void> {
        const onlyAsSuccessor = terms?.onlyAsSuccessor === true;
        const options = withComposedLines({ agreement: agreementOfChange(terms), onlyAsSuccessor });
        const compose = (until: Date | null, among: ContractsAmong = this.contracts) =>
            this.composeAsBound(
                tenantId,
                { plan: newPlan, effectiveFrom, cycle: billingCycle, endsAt: until },
                { terms, among },
            );
        for (let attempt = 0; attempt < SUCCESSOR_ATTEMPTS; attempt++) {
            // The contract of an activation that still owes one comes first:
            // this one would settle it.
            await this.writeContractDue(tenantId, effectiveFrom);
            // The contract in force is read before the successor is composed,
            // and both again at each attempt. A writer that replaced it in
            // between may have ended an add-on or bound another plan first:
            // composed before that and written over its contract, this one
            // would bring back what had ended.
            const previous = await this.contracts.findActiveByTenantId(tenantId, effectiveFrom);
            const { activation, isWritten: isWrittenAlready } = await this.activationAt(
                tenantId,
                effectiveFrom,
            );
            const inItsPlace = (left: SubscriptionContractRecord | null, end: Date | null) =>
                activation ? endInItsPlace(left, activation, end) : end;
            if (isWrittenAlready && previous?.effectiveFrom.getTime() !== effectiveFrom.getTime()) {
                return;
            }
            const written =
                isWrittenAlready && previous
                    ? await this.replaceWhatIsWritten(previous, compose, options)
                    : previous || onlyAsSuccessor
                      ? await this.contracts.writeSuccessor(
                            previous,
                            await compose(
                                inItsPlace(
                                    previous,
                                    await this.endToWriteOver(previous, tenantId, endsAt),
                                ),
                            ),
                            effectiveFrom,
                            options,
                        )
                      : await this.writeUnderTheLock(
                            tenantId,
                            { effectiveFrom, endsAt },
                            async (until) => {
                                // One in force as the change took effect may have
                                // ended in between.
                                const left = await this.contractLeftAt(tenantId, effectiveFrom, {
                                    alsoEnded: true,
                                });
                                const next = await compose(
                                    inItsPlace(left.previous, until),
                                    left.among,
                                );
                                return { previous: left.previous, next };
                            },
                            { ...options, alsoOfOneEnded: true },
                            {
                                owed: activation ?? undefined,
                                isStillDue: async (tx) =>
                                    !(await this.activationAt(tenantId, effectiveFrom, tx))
                                        .isWritten,
                            },
                        );
            if (written) {
                // The next read uses the new contract snapshot.
                this.entitlements.invalidateTenant(tenantId);
                return;
            }
        }
        throw contractChanged(tenantId);
    }

    /**
     * Writes what an activation agreed to in place of `written`, from that one's
     * own first day, and answers the contract that then stands: another writer
     * found it due before the activation had redeemed its code or booked its
     * add-ons, and wrote it without them. What names the same is left as it is.
     * `null` where it moved meanwhile.
     */
    private async replaceWhatIsWritten(
        written: SubscriptionContractRecord,
        compose: (
            until: Date | null,
            among: ContractsAmong,
        ) => Promise<CreateSubscriptionContractData>,
        options: SuccessorOptions,
    ): Promise<SubscriptionContractRecord | null> {
        const among = contractsBefore(this.contracts, written);
        const next = await compose(written.effectiveUntil, among);
        if (namesTheSame(written, next)) return written;
        return this.contracts.replaceFromItsStart(written, next, options);
    }

    /**
     * With `before`, only the one of an activation that took effect before that
     * moment. Refused while the activation is about to redeem its code.
     */
    async writeContractDue(tenantId: string, before?: Date): Promise<boolean> {
        for (let attempt = 0; attempt < SUCCESSOR_ATTEMPTS; attempt++) {
            const owed = await this.owedByAnActivation(tenantId);
            if (!owed || (before && owed.at >= before)) return false;
            if (await this.isCodeToCome(tenantId, owed)) break;
            const written = await this.writeUnderTheLock(
                tenantId,
                { effectiveFrom: owed.at, endsAt: null },
                (endsAt) => this.composeOfAnActivation(tenantId, owed, endsAt),
                withComposedLines({ agreement: owed.agreement, alsoOfOneEnded: true }),
                {
                    owed,
                    // One written meanwhile that has ended since runs beside none,
                    // and the write itself would not find it.
                    isStillDue: async (tx) =>
                        (await this.owedByAnActivation(tenantId, tx)) !== null,
                },
            );
            if (written) {
                this.entitlements.invalidateTenant(tenantId);
                return true;
            }
        }
        // The last attempt may have lost to a writer that settled it.
        if (!(await this.owedByAnActivation(tenantId))) return false;
        throw contractChanged(tenantId);
    }

    /**
     * The contract the tenant's activation still owes, or null: none is
     * recorded, one has begun since, or the subscription was over as it took
     * effect. Read on `tx` where the caller holds the lock.
     */
    private async owedByAnActivation(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<ContractOfAnActivation | null> {
        const { subscription, told } = await this.toldOf(tenantId, tx);
        const owed = await contractOwedAmong(told, () => this.contracts.list({ tenantId }, tx));
        return owed && subscription && !subscriptionHasEnded(subscription, owed.at) ? owed : null;
    }

    /**
     * The activation recorded that took effect at `at`, or null, and whether its
     * contract is written already: another writer that found it due was faster
     * than the activation itself (`writeContractDue`), and what it wrote may have
     * ended since.
     */
    private async activationAt(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<{
        readonly activation: ContractOfAnActivation | null;
        readonly isWritten: boolean;
    }> {
        const { told } = await this.toldOf(tenantId, tx);
        const activation = activationsRecorded(told).find(
            (one) => one.at.getTime() === at.getTime(),
        );
        if (!activation) return { activation: null, isWritten: false };
        const owed = contractAnActivationOwes(told, await this.contracts.list({ tenantId }, tx));
        return { activation, isWritten: owed === null };
    }

    /** The subscription of the tenant and what it was told, on `tx` where the caller holds the lock. */
    private async toldOf(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<{
        readonly subscription: SubscriptionRecord | null;
        readonly told: readonly SubscriptionNoticeRecord[];
    }> {
        if (!this.notices) return { subscription: null, told: [] };
        const subscription = await (tx
            ? this.subscriptionRows.findByTenantIdLocked(tenantId, tx)
            : this.subscriptionRows.findByTenantId(tenantId));
        const told = subscription
            ? await this.notices.listForSubscription(subscription.id, tx)
            : [];
        return { subscription, told };
    }

    /**
     * The contract `activation` agreed to, as it would have been written then, in
     * place of the one in force then: at the version bound then, with the add-ons
     * that ran past it and none booked since, the code it came with and none
     * redeemed since. An add-on that ended since keeps its line, for the days it
     * ran.
     */
    private async composeOfAnActivation(
        tenantId: string,
        activation: ContractOfAnActivation,
        endsAt: Date | null,
    ): Promise<Pick<ContractOfAChange, 'previous' | 'next'>> {
        const { at, planKey, planVersionId, billingCycle } = activation;
        const version = await this.versionToBind(tenantId, { plan: planKey, planVersionId });
        if (!version) {
            throw new Error(
                `The contract of tenant ${tenantId}'s activation at ${at.toISOString()} cannot be ` +
                    `written: version '${planVersionId ?? 'bound'}' cannot be read as one of plan ` +
                    `'${planKey}'.`,
            );
        }
        const intended = { effectiveFrom: at, cycle: billingCycle, endsAt };
        return this.composeAsLeft(tenantId, version, intended, {
            ending: new Map(),
            named: [],
            takesEffectAt: at,
            recordsCode: (redeemed) => cameWithTheActivation(activation, redeemed),
            addOnMoved: null,
            terms: null,
            onlyAsSuccessor: false,
            owed: activation,
        });
    }

    /**
     * Writes a contract of `tenantId` from `effectiveFrom`, in place of the one
     * `compose` names as `previous` or in nobody's, for the subscription as it
     * stands under the lock on it: refused where that is over by then, and ending
     * where that ends, whatever the caller read. Where no contract ran to carry
     * an end to the caller, an end found none to end either: written past it,
     * this one would run for good.
     * An end written once this has the lock waits, and ends this contract
     * (`endOnCancellation`). `endsAt` stands where the subscription records no
     * end, or none is found. The one an activation still `owed` may end earlier,
     * as the one it replaces did (`endInItsPlace`). It is composed for the subscription
     * as the lock's own store reads it before the lock, so that the two readings
     * differ only where the row moved.
     *
     * `null`, nothing written, where the subscription ends elsewhere under the
     * lock than the contract was composed for, another contract runs by then than
     * `previous`, or `isStillDue`, asked under the lock, says that none is due any
     * more.
     */
    private async writeUnderTheLock(
        tenantId: string,
        { effectiveFrom, endsAt }: Pick<IntendedContract, 'effectiveFrom' | 'endsAt'>,
        compose: (endsAt: Date | null) => Promise<Pick<ContractOfAChange, 'previous' | 'next'>>,
        options: SuccessorOptions,
        {
            owed,
            isStillDue,
        }: {
            readonly owed?: ContractOfAnActivation;
            readonly isStillDue: (tx: TransactionContext) => Promise<boolean>;
        },
    ): Promise<SubscriptionContractRecord | null> {
        const endOf = (subscription: SubscriptionRecord | null): Date | null => {
            if (!subscription) return endsAt;
            if (subscriptionHasEnded(subscription, effectiveFrom)) {
                throw contractNoneToSucceed(tenantId, effectiveFrom);
            }
            return cancellationLandsAt(subscription) ?? endsAt;
        };
        const { previous, next } = await compose(
            endOf(await this.subscriptionRows.findByTenantId(tenantId)),
        );
        return this.lock.writeAsItStands(tenantId, async (subscription, tx) => {
            const subscriptionEnd = endOf(subscription);
            const end = owed ? endInItsPlace(previous, owed, subscriptionEnd) : subscriptionEnd;
            if (end?.getTime() !== next.effectiveUntil?.getTime()) return null;
            if (!(await isStillDue(tx))) return null;
            const written = await this.contracts.writeSuccessor(
                previous,
                next,
                effectiveFrom,
                options,
                tx,
            );
            if (!written || !end) return written;
            if (end !== subscriptionEnd) {
                // Its end is written already; what is left to say is that it is over.
                if (previous?.status !== 'terminated') return written;
                const ended = { tenantId, effectiveUntil: end, status: previous.status };
                return this.contracts.terminateAsRead(written, ended, tx);
            }
            if (!subscription) return written;
            return this.endWith(written, tenantId, subscription, end, tx);
        });
    }

    /**
     * Where the successor of `previous` ends, for a caller that read the
     * subscription ending at `endsAt`. A contract in force that ends before
     * that says the caller read it too early: the subscription was cancelled
     * after, and its contract ended with it. The successor then ends where the
     * subscription does now, or the cancellation would leave it running; an
     * end lifted since leaves the caller's.
     */
    private async endToWriteOver(
        previous: SubscriptionContractRecord | null,
        tenantId: string,
        endsAt: Date | null,
    ): Promise<Date | null> {
        const capped = previous?.effectiveUntil ?? null;
        if (capped === null || (endsAt !== null && endsAt <= capped)) return endsAt;
        const subscription = await this.subscriptions?.findForTenant(tenantId);
        return (subscription && cancellationLandsAt(subscription)) ?? endsAt;
    }

    /**
     * The contract `freezeOnPlanChange` would write, and nothing written: the
     * plan version the subscription is bound to, the add-ons booked, the
     * catalogue's rate and currency, and a promotional code not yet recorded —
     * checked the way a contract is checked before it is written.
     *
     * Public so that an operator's refresh can show a full re-freeze before it
     * makes one, measured by the same rules a plan change is.
     */
    async composeOnPlanChange(
        tenantId: string,
        newPlan: string,
        billingCycle: BillingCycle,
        effectiveFrom: Date,
        endsAt: Date | null = null,
        terms?: ContractChangeTerms,
    ): Promise<CreateSubscriptionContractData> {
        return this.composeAsBound(
            tenantId,
            { plan: newPlan, effectiveFrom, cycle: billingCycle, endsAt },
            { terms },
        );
    }

    /** `composeOnPlanChange` among `among`: the tenant's contracts on record, or as they were before one of them. */
    private async composeAsBound(
        tenantId: string,
        { plan, ...intended }: IntendedContract & { readonly plan: string },
        {
            terms,
            among = this.contracts,
        }: {
            readonly terms: ContractChangeTerms | undefined;
            readonly among?: ContractsAmong;
        },
    ): Promise<CreateSubscriptionContractData> {
        assertBillingCycle(intended.cycle, `The contract for tenant ${tenantId}`);
        // What the plan line records — id, price, features, quotas — is the
        // version the subscription is bound to, from one row. After an
        // activation the write has bound it; on a re-freeze after an add-on
        // changed it is the version the tenant has had all along, even with a
        // successor on sale (`SC-SUB-024`). The version on sale now would
        // charge a customer who bought v1 the price of v2.
        const bound = async (): Promise<PlanVersionRow> => {
            const row = await this.source.findBoundPlanVersion(tenantId);
            if (!row || row.planId !== plan) {
                throw new Error(
                    `The contract for tenant ${tenantId} was asked to record plan '${plan}', but ` +
                        `the subscription is bound to ${row ? `'${row.planId}' (version ${row.id})` : 'no plan version'}. ` +
                        'Bind the plan version on the subscription before the contract is frozen.',
                );
            }
            return row;
        };
        return this.compose({
            tenantId,
            plan,
            versionOf: bound,
            intended,
            beside: (_bound, catalog) =>
                this.besideAsBooked(tenantId, intended, catalog, { terms, among }),
            terms,
            among,
        });
    }

    /**
     * What stands beside the plan as the subscription is on record, once what
     * the contract records is written: the add-ons the source prices, less
     * those `terms` still ends, and what the tenant would get without a
     * contract.
     */
    private async besideAsBooked(
        tenantId: string,
        intended: IntendedContract,
        catalog: PlanCatalog,
        {
            terms,
            among,
        }: {
            readonly terms: ContractChangeTerms | undefined;
            readonly among: ContractsAmong;
        },
    ): Promise<BesideThePlan> {
        const { effectiveFrom } = intended;
        const cycle = cycleOf(intended);
        const covered = await this.coveredAddOnsOf(
            tenantId,
            effectiveFrom,
            cycle,
            terms?.endsAddOns ?? [],
            among,
        );
        return {
            bundles: withoutEnding(
                await this.source.loadBookedBundles(tenantId, cycle),
                covered.ending,
            ),
            limits: await this.entitlements.computeContractLimits(tenantId, effectiveFrom, catalog),
            covered: covered.lines,
            refusesWhatIsCovered: true,
            bookings: covered.bookings,
        };
    }

    /**
     * The lines and the limits of a contract on `bound` beside `bookings`,
     * whatever the subscription on record is bound to: each line at the price
     * the add-on has beside that plan. Where the freeze reads no bookings
     * (null), the source says what is billed, and the entitlements what is
     * granted, from the bookings they read themselves.
     */
    private async besideBookings(
        tenantId: string,
        bound: PlanVersionRow,
        { effectiveFrom, cycle: billingCycle }: IntendedContract,
        catalog: PlanCatalog,
        bookings: BookingsLeft | null,
    ): Promise<Pick<BesideThePlan, 'bundles' | 'limits'>> {
        if (!bookings) {
            return {
                bundles: await this.source.loadBookedBundles(
                    tenantId,
                    cycleOf({ cycle: billingCycle }),
                ),
                limits: await this.entitlements.computeContractLimits(
                    tenantId,
                    effectiveFrom,
                    catalog,
                    { version: bound, startsAgain: false },
                ),
            };
        }
        const { billed, granted } = bookings;
        const { limits, leftOutBundleVersionIds } = await this.limitsBeside(
            tenantId,
            bound,
            granted,
            effectiveFrom,
            catalog,
        );
        return {
            bundles: linesOfBookings(billed, { planKey: bound.planId, billingCycle }),
            limits: {
                limits,
                leftOutBundleVersionIds: [...leftOutBundleVersionIds, ...billedOnly(bookings)],
            },
        };
    }

    /** Every booking of the tenant's subscription, ended ones included, or null where the installation reads none. */
    private async bookingsOf(tenantId: string): Promise<BookingsOfASubscription | null> {
        if (!this.bookings) return null;
        const subscriptionId = (await this.subscriptions?.findForTenant(tenantId))?.id;
        if (!subscriptionId) return null;
        return { subscriptionId, bookings: await this.bookings.listBySubscription(subscriptionId) };
    }

    /** Those of `bookings` the contract of a change that ends `ending` names and grants, on their versions. */
    private async bookingsLeftOf(
        bookings: readonly SubscriptionBundleRecord[],
        ending: EndingBookings,
        moments: MomentsOfAChange,
    ): Promise<BookingsLeft> {
        const running = bookings.filter((booking) => runsPast(booking, moments.takesEffectAt));
        const onTheirVersions = await Promise.all(
            running.map(async (booking) => {
                const version = await this.bundles?.findVersionById(booking.bundleVersionId);
                if (!version) {
                    // Left out, it would run on and never be charged.
                    throw new Error(
                        `Booking ${booking.id} runs on add-on version '${booking.bundleVersionId}', ` +
                            'which cannot be read, so no contract can name it. Bind ' +
                            '`bundleRepository` beside `subscriptionBundleRepository`.',
                    );
                }
                return { booking, version };
            }),
        );
        return bookingsLeft(onTheirVersions, ending, moments);
    }

    /**
     * The lines for the ends of bookings by a change that a contract from
     * `effectiveFrom` records: those recorded that no contract of the tenant
     * names yet, and, before the change that ends the add-ons `ahead` is
     * written, those it will record; `booked` are then the bookings as it
     * leaves them. None where the installation keeps no record of an end: then
     * a change records none either.
     */
    private async linesOfEnds(
        tenantId: string,
        { subscriptionId, bookings }: BookingsOfASubscription,
        effectiveFrom: Date,
        cycle: 'monthly' | 'yearly',
        {
            ahead = [],
            among = this.contracts,
        }: { readonly ahead?: readonly CoveredAddOn[]; readonly among?: ContractsAmong },
    ): Promise<readonly PricedContractLineItem[]> {
        if (!this.notices) return [];
        const [told, contracts] = await Promise.all([
            this.notices.listForSubscription(subscriptionId),
            among.list({ tenantId }),
        ]);
        const recorded = coveredAddOnEndsOf(told);
        const keyOf = (end: CoveredAddOnEnd) =>
            coveredAddOnSourceKeyOf(end.subscriptionBundleId, end.endedAt);
        const known = new Set(recorded.map(keyOf));
        // The store keeps a record it has.
        const recordedNext = endsTheChangeRecords(ahead, bookings).filter(
            (end) => !known.has(keyOf(end)),
        );
        // In an order of their own: a store reads those of one change, recorded
        // at one moment, in any.
        const ends = [...recordedNext, ...recorded].sort(
            (a, b) =>
                b.endedAt.getTime() - a.endedAt.getTime() ||
                compareBookingIds(a.subscriptionBundleId, b.subscriptionBundleId),
        );
        return coveredAddOnLines(ends, bookings, contracts, effectiveFrom, cycle);
    }

    /**
     * The contract on `plan` at the version `versionOf` reads, with what
     * `beside` says stands beside it, checked and not written. Every contract
     * the freeze composes is composed here; the callers differ in where they
     * read the subscription: on record, or as a change, a conversion or a
     * return will leave it.
     */
    private async compose({
        tenantId,
        plan: newPlan,
        versionOf,
        intended,
        beside,
        terms,
        startsAgain = false,
        discounts: carried = null,
        takesEffectAt = intended.effectiveFrom,
        holdMovedAlong = null,
        recordsCode,
        among = this.contracts,
    }: ContractToCompose): Promise<CreateSubscriptionContractData> {
        const { effectiveFrom, cycle: billingCycle, endsAt } = intended;
        const cycle = cycleOf(intended);
        const retirement = terms && 'retirementId' in terms ? terms : undefined;
        const addOnSwitch = terms && 'addOnSwitch' in terms ? terms.addOnSwitch : undefined;
        // The catalogue gives the currency and the name the plan is sold under,
        // and the rate where no tax adapter decides; it is the reading the
        // entitlement snapshot below is filtered against.
        const catalog = await this.catalogs.current();
        const fileRate = this.contracts.taxAdapterDecides ? null : rateOfTheFile(catalog).rate;
        // Checked before anything is written: the new contract records this
        // rate, this window and a plan sold in this cycle, and a refusal after
        // the contract in force had ended would leave the tenant with none.
        if (fileRate !== null) assertTaxRatePercent('catalog.vatRate', fileRate);
        assertContractWindow(effectiveFrom, endsAt);
        const bound = await versionOf();
        const planDef = planDefOfVersion(catalog, newPlan, bound);
        if (isPlanNotSoldInCycle(planDef, billingCycle)) {
            throw new UnprocessableEntityException(planNotSoldInCycle(planDef, billingCycle));
        }
        await this.contracts.assertPartyFor(tenantId, {
            effectiveFrom,
            cycle: billingCycle,
            endsAt,
        });
        // Where a tax adapter decides, the rate is the one decided for the
        // subscriber's origin as it stands, over the contract's first period.
        // SAFETY: `contractTaxRateFor` answers undefined only where no tax
        // adapter decides, and there `fileRate` is set and wins above.
        const vatRate =
            fileRate ??
            ((await this.contracts.contractTaxRateFor(
                { tenantId },
                contractTaxPeriod(
                    { effectiveFrom, effectiveUntil: endsAt, billingCycle },
                    this.contracts.installationZone,
                ),
            )) as number);

        // What the tenant would get without the freeze, measured by the plan the
        // plan line prices rather than a trial's, a pilot's or an interim one,
        // less the add-ons whose cancellation is declared: those keep their line
        // until their effective date, and are granted by the booking until then
        // rather than by a snapshot that would outlive it. The snapshot names
        // them, which is how a reader tells them from the add-ons it does contain.
        const {
            bundles,
            limits: { limits, leftOutBundleVersionIds },
            covered,
            refusesWhatIsCovered,
            bookings,
        } = await beside(bound, catalog);
        assertTheMovedBookingHasItsLine(
            tenantId,
            bundles.lineItems,
            retirement?.addOn?.bundleVersionId ?? addOnSwitch?.bundleVersionId,
        );
        const refusal =
            refusesWhatIsCovered &&
            (await this.addedLineCovered(
                await this.entitlements.standingNames(catalog),
                tenantId,
                { name: planDef.name ?? newPlan, features: planDef.features },
                bundles.lineItems,
                new Set(leftOutBundleVersionIds),
                { effectiveFrom, among },
            ));
        if (refusal) throw new UnprocessableEntityException(refusal);

        const planPriceNet = listPriceNet(planDef, billingCycle) ?? 0;

        const planLineItem: PricedContractLineItem = {
            kind: 'plan',
            sourceKey: newPlan,
            sourceVersionId: bound.id,
            titleSnapshot: planDef.name ?? newPlan,
            descriptionSnapshot: planDef.tagline ?? null,
            quantity: 1,
            unit: null,
            priceNet: planPriceNet,
            billingCycle: cycle,
            minimumTermUntil: null,
            featuresSnapshot: planDef.features,
            quotaEffectsSnapshot: planDef.quotas,
            metadata:
                retirement && !retirement.addOn ? { retirementId: retirement.retirementId } : null,
        };

        const redeemed = startsAgain
            ? null
            : await this.redeemedCodeNotYetRecorded(
                  tenantId,
                  { priceNet: planPriceNet, cycle: billingCycle, vatRate },
                  { recordsCode, among },
              );

        // One recording for every line, plan and add-on alike: the currency,
        // the rate and each line's share of the tax are the installation's, so
        // the place that knows them writes them once rather than each source
        // carrying its own copy.
        const reductions =
            (await this.withdrawalReductions?.linesFor(
                tenantId,
                [planLineItem, ...bundles.lineItems],
                effectiveFrom,
                among,
            )) ?? [];
        const held = [
            ...(retirement ? pricesHeldBy(retirement, cycle, bound, bundles.lineItems) : []),
            ...(holdMovedAlong?.held
                ? addOnPriceHoldBeside(newPlan, bundles.lineItems, holdMovedAlong.held)
                : []),
        ];
        const discounts = await this.discounts.inContractComposed(
            tenantId,
            {
                beside: [planLineItem, ...bundles.lineItems],
                added: [
                    ...(redeemed ? [redeemed.line] : []),
                    ...(carried?.lineItems ?? []).map(withoutMoney),
                    ...held,
                    ...reductions,
                ],
                // What a return concludes is an agreement of its own (`SC-PRIC-123`).
                continues: !startsAgain,
                bookings,
            },
            { cycle, from: effectiveFrom, pricesFrom: takesEffectAt, among },
        );
        const lineItems = recordComposedLinesMoney(
            [
                planLineItem,
                ...bundles.lineItems.map((line) =>
                    markedForAddOnSwitch(
                        markedForAddOnMove(line, retirement),
                        addOnSwitch,
                        holdMovedAlong !== null,
                    ),
                ),
                ...discounts.runningOn,
                ...discounts.added,
                ...covered,
            ],
            { currency: catalog.currency, taxRate: vatRate },
        );
        // Each line keeps the rhythm it is billed in; the total states one
        // period of the contract's own rhythm, so a monthly add-on beside a
        // yearly plan counts twelve times rather than once.
        const totals = contractTotalsOf(lineItems, cycle);
        const priceSnapshot: SubscriptionContractPriceSnapshot = {
            currency: catalog.currency,
            billingCycle: cycle,
            subtotalNet: totals.subtotalNet,
            discountNet: totals.discountNet,
            totalNet: totals.totalNet,
            vatRate,
            totalGross: totals.totalGross,
        };

        // The lines are checked here for the same reason as the rate and the
        // window above.
        assertOnePlanLine(lineItems);
        assertNoNegativeDiscount({ priceSnapshot });

        const snapshots = snapshotsNamedBy(discounts.runningOn);
        const data: CreateSubscriptionContractData = {
            tenantId,
            status: 'active',
            effectiveFrom,
            // The successor inherits the ending. A cancellation capped the
            // contract that was running when it was declared; every contract
            // after it ends on the same date, or the repair lasts exactly until
            // the next plan change.
            effectiveUntil: endsAt,
            originalPlanVersionId: bound.id,
            originalBundleVersionIds: bundles.bundleVersionIds,
            entitlementSnapshot: {
                plan: limits.plan,
                quotas: { ...limits.quotas },
                features: [...limits.features],
                ...(leftOutBundleVersionIds.length > 0 ? { leftOutBundleVersionIds } : {}),
            },
            priceSnapshot,
            promotionSnapshots: [...snapshots.promotions, ...(carried?.promotionSnapshots ?? [])],
            promoCodeSnapshots: [
                ...snapshots.promoCodes,
                ...(carried?.promoCodeSnapshots ?? []),
                ...(redeemed ? [redeemed.snapshot] : []),
            ],
            lineItems,
        };
        return data;
    }

    /**
     * What a contract records as granted for `bound` with `bookings` beside it,
     * as `computeContractLimits` records it for the subscription on record: an
     * add-on whose cancellation is declared is left out and named.
     */
    private async limitsBeside(
        tenantId: string,
        bound: PlanVersionRow,
        bookings: readonly BookingOnItsVersion[],
        effectiveFrom: Date,
        catalog: PlanCatalog,
    ): Promise<ContractLimits> {
        const granted = bookings.filter(({ booking }) => booking.canceledAt === null);
        const binds = {
            planId: bound.planId,
            quotas: bound.quotas ?? {},
            features: bound.features,
        };
        const addOns = granted.map(({ booking, version }) => bookedAddOn(booking, version));
        return {
            limits: await this.entitlements.computeLimitsAfter(
                tenantId,
                { binds, addOns },
                effectiveFrom,
                catalog,
            ),
            leftOutBundleVersionIds: bookings
                .filter((one) => !granted.includes(one))
                .map(({ version }) => version.id),
        };
    }

    /**
     * What the bookings a change ended give this contract: a line for each end
     * recorded by `effectiveFrom` that no contract of the tenant records yet,
     * and the versions of the bookings `endsAddOns` names, whose lines a
     * contract composed before they end leaves out; with the bookings as they
     * are on record. No line where the installation keeps no record of an end,
     * and nothing where it has no bookings.
     */
    private async coveredAddOnsOf(
        tenantId: string,
        effectiveFrom: Date,
        cycle: 'monthly' | 'yearly',
        endsAddOns: readonly string[],
        among: ContractsAmong = this.contracts,
    ): Promise<CoveredAddOns> {
        const booked = await this.bookingsOf(tenantId);
        if (!booked) return NOTHING_COVERED;
        return {
            ending: new Set(
                booked.bookings
                    .filter((booking) => endsAddOns.includes(booking.id))
                    .map((booking) => booking.bundleVersionId),
            ),
            lines: await this.linesOfEnds(tenantId, booked, effectiveFrom, cycle, { among }),
            bookings: booked.bookings,
        };
    }

    /**
     * The refusal for an add-on line this contract would add although the
     * plan line and its other add-on lines hold every feature of it — or null.
     *
     * Only a line the contract in force at `effectiveFrom` does not carry is
     * judged, by its `sourceKey`: the add-on, the same for each of its
     * versions. A line it carries is continued, whatever covers it now. Every
     * contract of a tenant is composed from all of its bookings, so refusing
     * a carried line would refuse every later change — another booking, the
     * cancellation of this one, its move to another version — and leave the
     * tenant unable to stop paying for it.
     *
     * Nor is a line whose booking's cancellation is declared (its version in
     * `cancelled`). It keeps its line until its effective date, which a minimum
     * term can put months away, and cancelling the add-on is what a tenant can
     * do about a refusal; judging it would leave them no contract until then.
     * It still runs, so it still covers the lines that are judged. Those are
     * judged together, as a selection is (`firstCoveredInSelection`).
     */
    private async addedLineCovered(
        standingNames: StandingNames,
        tenantId: string,
        plan: PlanNamed,
        lines: readonly PricedContractLineItem[],
        cancelled: ReadonlySet<string>,
        { effectiveFrom, among }: { readonly effectiveFrom: Date; readonly among: ContractsAmong },
    ): Promise<BundleBookingRefusal | null> {
        const addOns = lines.filter((line) => line.kind === 'bundle');
        if (addOns.length === 0) return null;
        const inForce = await among.findActiveByTenantId(tenantId, effectiveFrom);
        const carried = new Set(
            (inForce?.lineItems ?? [])
                .filter((line) => line.kind === 'bundle')
                .map((line) => line.sourceKey),
        );
        const isJudged = (line: PricedContractLineItem): boolean =>
            !carried.has(line.sourceKey) &&
            !(line.sourceVersionId != null && cancelled.has(line.sourceVersionId));
        const judged = addOns.filter(isJudged);
        if (judged.length === 0) return null;
        return firstCoveredInSelection(
            standingNames,
            plan.name,
            plan.features,
            judged.map(addOnOfLine),
            addOns.filter((line) => !isJudged(line)).map(addOnOfLine),
        );
    }

    /**
     * The code redeemed for the tenant's subscription, as a discount line, where
     * no contract of the tenant records it yet.
     *
     * The first contract written after a redemption records it — at onboarding,
     * or at the activation after a trial, where onboarding wrote none — and the
     * ones after it name it as a discount that runs on
     * (`DiscountsAsCharged.inContractComposed`): it runs from where it was
     * first agreed, for the duration on its snapshot, counted from the first
     * period that is paid. A contract concluded from an offer that carried the code
     * already records it. Nothing is recorded without the promo module, for a
     * reversed redemption, or where a contract written since the redemption
     * does not record it: that was the first one, written before contracts
     * recorded codes or by the application itself, and a later contract does
     * not start the discount again. One that was over as it was written is none
     * such (`wasOverAsWritten`), nor is one an activation owed and that was
     * agreed before the code was redeemed (`agreedBeforeTheCode`).
     *
     * With `recordsCode`, only a code it says yes to is recorded.
     */
    private async redeemedCodeNotYetRecorded(
        tenantId: string,
        plan: {
            readonly priceNet: number;
            readonly cycle: BillingCycle;
            readonly vatRate: number;
        },
        {
            recordsCode = () => true,
            among,
        }: Pick<ContractToCompose, 'recordsCode'> & { readonly among: ContractsAmong },
    ): Promise<{ line: PricedContractLineItem; snapshot: CheckoutOfferPromoCodeSnapshot } | null> {
        if (!this.promoCodes || !this.subscriptions) return null;
        const subscription = await this.subscriptions.findForTenant(tenantId);
        if (!subscription?.id) return null;
        const redeemed = await this.promoCodes.redeemedCodeFor(subscription.id);
        if (!redeemed || !recordsCode(redeemed)) return null;
        const recorded = await among.list({ tenantId });
        const saysNothingOfIt = await this.agreedBeforeTheCode(subscription.id, redeemed);
        if (
            recorded.some(
                (contract) =>
                    recordsPromoCode(contract, redeemed.code) ||
                    (contract.createdAt > redeemed.redeemedAt &&
                        !wasOverAsWritten(contract) &&
                        !saysNothingOfIt(contract)),
            )
        ) {
            return null;
        }

        const cycle = cycleOf(plan);
        const snapshot: CheckoutOfferPromoCodeSnapshot = {
            code: redeemed.code,
            label: buildLabel(redeemed, plan.cycle),
            valueType: redeemed.valueType,
            value: Number(redeemed.value),
            resolvedAmountNet: promoCodeDiscountNet(plan.priceNet, plan.vatRate, redeemed),
            durationType: redeemed.durationType,
            durationValue: redeemed.durationValue,
        };
        const line = generatedDiscountLine(
            { billingCycle: cycle, promoCodeSnapshot: snapshot, promotionSnapshots: [] },
            snapshot.resolvedAmountNet,
        );
        return {
            snapshot,
            line: {
                kind: line.kind,
                sourceKey: line.sourceKey,
                sourceVersionId: line.sourceVersionId ?? null,
                titleSnapshot: line.titleSnapshot,
                descriptionSnapshot: line.descriptionSnapshot ?? null,
                quantity: line.quantity,
                unit: line.unit ?? null,
                priceNet: line.priceNet,
                billingCycle: cycle,
                minimumTermUntil: null,
                featuresSnapshot: [],
                quotaEffectsSnapshot: {},
                metadata: line.metadata ?? null,
            },
        };
    }

    /**
     * Which contracts of a subscription say nothing of the code `redeemed`,
     * whenever they were written: the one an activation concluded before it was
     * redeemed. Written with the activation it would be older than the code, and
     * the next contract record it; written later, it must leave it to that one
     * all the same.
     */
    private async agreedBeforeTheCode(
        subscriptionId: string,
        redeemed: RedeemedPromoCode,
    ): Promise<(contract: SubscriptionContractRecord) => boolean> {
        const told = (await this.notices?.listForSubscription(subscriptionId)) ?? [];
        const before = activationsRecorded(told)
            .filter((activation) => !cameWithTheActivation(activation, redeemed))
            .map(({ at }) => at.getTime());
        return ({ effectiveFrom }) => before.includes(effectiveFrom.getTime());
    }
}

/**
 * Whether `next` would say what `written` does: the same lines, at the same
 * prices, for the same rhythm. In whichever order, since a store may hand the
 * lines back in another than they were written in.
 */
function namesTheSame(
    written: Pick<SubscriptionContractRecord, 'lineItems'>,
    next: Pick<CreateSubscriptionContractData, 'lineItems'>,
): boolean {
    const said = ({ lineItems }: Pick<CreateSubscriptionContractData, 'lineItems'>): string[] =>
        lineItems
            .map((line) =>
                [
                    line.kind,
                    line.sourceKey,
                    line.sourceVersionId ?? '',
                    line.billingCycle,
                    Number(line.priceNet),
                ].join('|'),
            )
            .sort();
    return isDeepStrictEqual(said(written), said(next));
}

/**
 * Where the contract an activation still owes ends in the place of `previous`,
 * for a subscription that ends at `subscriptionEnd`: with `previous`, where that
 * one was given an end since the activation and the subscription runs on past
 * it. Somebody ended the contract alone, and written in time, this one would have
 * been the one they ended. An end `previous` had as the tenant activated the plan
 * is not this one's: the activation left it behind.
 */
function endInItsPlace(
    previous: SubscriptionContractRecord | null,
    { contractLeftEndsAt }: ContractOfAnActivation,
    subscriptionEnd: Date | null,
): Date | null {
    const endsAt = previous?.effectiveUntil;
    if (!endsAt || endsAt.getTime() === contractLeftEndsAt?.getTime()) return subscriptionEnd;
    return subscriptionEnd && subscriptionEnd <= endsAt ? subscriptionEnd : endsAt;
}

/**
 * Whether a contract was over as it was written: the one of a change made after
 * the contract it was due under had ended (`endingWithTheOneBefore`). It says
 * nothing of a code redeemed since, which the next contract records.
 */
function wasOverAsWritten({ createdAt, effectiveUntil }: SubscriptionContractRecord): boolean {
    return effectiveUntil !== null && effectiveUntil <= createdAt;
}

/**
 * Where the contract a change writes takes what was agreed from: kept, for a
 * retirement's move at its date, which the subscriber did not ask for; the
 * agreement they made when they scheduled the change, where it was scheduled;
 * otherwise the file's now, for a change they make now.
 */
function agreementOfChange(terms: ContractChangeTerms | undefined): SuccessorAgreement | undefined {
    if (terms === undefined) return undefined;
    if ('retirementId' in terms) return terms.kind === 'move' ? 'kept' : undefined;
    return 'agreed' in terms ? terms.agreed : undefined;
}

/**
 * `bookings`, one for each add-on version among them, the latest: the journal
 * finds a booking's line by its version, so one booked again after it ended is
 * charged under the same line, and a second would count its price twice.
 */
function bookingsNamed(bookings: readonly BookingToConvert[]): readonly BookingToConvert[] {
    const latest = new Map<string, BookingToConvert>();
    for (const one of bookings) {
        const known = latest.get(one.version.id);
        if (!known || one.booking.startedAt > known.booking.startedAt) {
            latest.set(one.version.id, one);
        }
    }
    return [...latest.values()];
}

/** A line for each of `bookings`, at the price it has beside `plan`. */
function linesOfBookings(
    bookings: readonly BookingOnItsVersion[],
    plan: PlanInRhythm,
): ContractFreezeBundleSnapshot {
    return {
        lineItems: bookings.map(({ booking, version, movedBy }) =>
            markedAsMovedBy(contractLineOfABooking(booking, version, plan), movedBy),
        ),
        bundleVersionIds: bookings.map(({ version }) => version.id),
    };
}

/** The promotions and the promo codes behind discount lines, each of them on one line alone. */
function snapshotsNamedBy(lines: readonly PricedContractLineItem[]): {
    promotions: unknown[];
    promoCodes: unknown[];
} {
    const named = lines.map(({ metadata }) => metadata ?? {});
    return {
        promotions: named.flatMap(({ promotionSnapshots }) =>
            Array.isArray(promotionSnapshots) ? promotionSnapshots : [],
        ),
        promoCodes: named.flatMap(({ promoCodeSnapshot }) => promoCodeSnapshot ?? []),
    };
}

function recordsPromoCode(contract: SubscriptionContractRecord, code: string): boolean {
    return contract.promoCodeSnapshots.some(
        (snapshot) =>
            snapshot !== null &&
            typeof snapshot === 'object' &&
            (snapshot as { code?: unknown }).code === code,
    );
}

/**
 * The add-on line an add-on retirement moves a booking onto, marked with it
 * (`markedAsMovedBy`). Every other line, and every line of a freeze no add-on
 * retirement writes, stays as the source handed it.
 */
function markedForAddOnMove(
    line: PricedContractLineItem,
    retirement: RetirementContractTerms | undefined,
): PricedContractLineItem {
    const target = retirement?.addOn?.bundleVersionId;
    if (!retirement || !target || line.kind !== 'bundle' || line.sourceVersionId !== target) {
        return line;
    }
    return markedAsMovedBy(line, retirement.retirementId);
}

/**
 * Refuses the contract of an add-on retirement's move, or of a switch to a
 * newer version, where none of its lines is for the version the booking moves
 * onto (`target`): the source handed none, or the booking to move is not among
 * those running. Written without it, the contract would name nothing the
 * journal could price the booking's periods with from then, and they would
 * wait for good; refused, the booking stays on the version it is on
 * (`SC-BUN-109`).
 */
function assertTheMovedBookingHasItsLine(
    tenantId: string,
    lines: readonly PricedContractLineItem[],
    target: string | undefined,
): void {
    if (!target) return;
    if (lines.some((line) => line.kind === 'bundle' && line.sourceVersionId === target)) return;
    throw new Error(
        `The contract for tenant ${tenantId} was asked to record a booking moved onto add-on ` +
            `version ${target} and has no line for it. Either the booking is not running, or ` +
            'loadBookedBundles returned no line for that version. Put the bundle version of each ' +
            'running booking on its line as sourceVersionId.',
    );
}

/**
 * The line of the booking an add-on retirement moves onto `bundleVersionId`,
 * which `assertTheMovedBookingHasItsLine` has asked for before.
 */
function lineOfTheMovedBooking(
    lines: readonly PricedContractLineItem[],
    bundleVersionId: string,
): PricedContractLineItem {
    return lines.find(
        (line) => line.kind === 'bundle' && line.sourceVersionId === bundleVersionId,
    )!;
}

/** A line for each price the switch `retirement` records holds: of the plan `bound`, or of an add-on. */
function pricesHeldBy(
    { retirementId, addOn, priceHold, addOnPriceHolds = [] }: RetirementContractTerms,
    cycle: 'monthly' | 'yearly',
    bound: PlanVersionRow,
    addOnLines: readonly PricedContractLineItem[],
): PricedContractLineItem[] {
    const besideThePlan = addOnPriceHolds.flatMap((hold) =>
        addOnPriceHoldBeside(bound.planId, addOnLines, { retirementId, ...hold }),
    );
    if (!priceHold) return besideThePlan;
    const switched = addOn
        ? addOnPriceHoldLine(
              retirementId,
              lineOfTheMovedBooking(addOnLines, addOn.bundleVersionId),
              addOn.subscriptionBundleId,
              priceHold,
          )
        : priceHoldLine(cycle, retirementId, bound.id, priceHold);
    return [switched, ...besideThePlan];
}

/**
 * The price the switch of a plan holds for one booking beside `planKey`, the
 * replacement, as a line of its own; none where the contract has no line for
 * the add-on, which it then charges nothing for.
 */
function addOnPriceHoldBeside(
    planKey: string,
    addOnLines: readonly PricedContractLineItem[],
    { retirementId, subscriptionBundleId, heldAsBeside, ...hold }: HeldBesideThePlan,
): PricedContractLineItem[] {
    const { bundleVersionId } = hold;
    const line = addOnLines.find(
        ({ kind, sourceVersionId }) => kind === 'bundle' && sourceVersionId === bundleVersionId,
    );
    if (!line) return [];
    return [
        addOnPriceHoldLine(retirementId, line, subscriptionBundleId, hold, {
            sourceKey: priceHoldKeyOf(retirementId, { subscriptionBundleId, bundleVersionId }),
            marks: { besidePlan: planKey, heldAsBeside },
        }),
    ];
}

/**
 * The add-on price a retirement's switch holds until the date the subscriber
 * was told, as a discount line for the difference in the booking's own rhythm:
 * generated, as the plan's is, so the journal reads how long it runs from the
 * line itself, and keyed by the booking it is held for and the add-on version
 * it is held on: a later booking of the same add-on agreed to no hold
 * (`SC-BUN-096`). Where the plan switched, it is `heldBeside` the replacement
 * alone, under a key of its own, and says which plan was left (`SC-BUN-116`).
 */
function addOnPriceHoldLine(
    retirementId: string,
    addOn: PricedContractLineItem,
    subscriptionBundleId: string,
    hold: NonNullable<RetirementContractTerms['priceHold']>,
    heldBeside: {
        readonly sourceKey: string;
        readonly marks: { readonly besidePlan?: string; readonly heldAsBeside?: string };
    } = { sourceKey: priceHoldKeyOf(retirementId), marks: {} },
): PricedContractLineItem {
    return {
        kind: 'discount',
        sourceKey: heldBeside.sourceKey,
        sourceVersionId: null,
        titleSnapshot: addOnPriceHoldTitle(addOn.titleSnapshot, hold.lastDay),
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: -hold.amountNet,
        billingCycle: addOn.billingCycle,
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: {
            generated: true,
            source: 'retirement',
            priceHold: {
                retirementId,
                subscriptionBundleId,
                bundleVersionId: addOn.sourceVersionId,
                until: hold.until.toISOString(),
                resolvedAmountNet: hold.amountNet,
                ...heldBeside.marks,
            },
        },
    };
}

/**
 * The price a retirement's switch holds until the date the subscriber was told,
 * as a discount line for the difference: generated, so the journal reads how
 * long it runs from the line itself rather than from the contracts written
 * after it (`SC-PRIC-063`).
 */
function priceHoldLine(
    cycle: 'monthly' | 'yearly',
    retirementId: string,
    planVersionId: string,
    hold: NonNullable<RetirementContractTerms['priceHold']>,
): PricedContractLineItem {
    return {
        kind: 'discount',
        sourceKey: priceHoldKeyOf(retirementId),
        sourceVersionId: null,
        titleSnapshot: priceHoldTitle(hold.lastDay),
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: -hold.amountNet,
        billingCycle: cycle,
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: {
            generated: true,
            source: 'retirement',
            priceHold: {
                retirementId,
                planVersionId,
                until: hold.until.toISOString(),
                resolvedAmountNet: hold.amountNet,
            },
        },
    };
}
