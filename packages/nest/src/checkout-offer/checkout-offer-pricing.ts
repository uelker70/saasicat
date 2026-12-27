// What an offer costs, computed from the catalogue.
//
// A caller chooses a plan, a rhythm, add-ons and perhaps a promo code; the
// amounts are worked out here. The plan price comes from the plan version on
// sale, an add-on's from its bundle version with the price it carries for that
// plan, the promotion is the one the public catalogue shows for the same key,
// language and rhythm, and a promo code is whatever the promo module accepts.
// Nothing a request says is an amount.
//
// An application previews an offer through `price` before it creates one: the
// preview and the offer are the one computation, so a checkout shows the
// amounts the contract will carry.
//
// The same computation runs again when an offer is consumed, over the plan and
// bundle versions the offer froze and the promotions as they stood when it was
// last priced. Published versions do not change, so an offer this code priced
// comes out the same; one whose stored amounts it did not produce does not, and
// is refused rather than turned into a contract.

import { Inject, Injectable, Optional, UnprocessableEntityException } from '@nestjs/common';
import type {
    BundleRepository,
    BundleVersionRow,
    CatalogEntryRepository,
    CheckoutOfferAddOnRefusal,
    CheckoutOfferLineItem,
    CheckoutOfferPriceBreakdown,
    CheckoutOfferPromoCodeRefusal,
    CheckoutOfferPromoCodeSnapshot,
    CheckoutOfferPromotionSnapshot,
    CheckoutOfferRow,
    DiscoverySnapshot,
    PlanCatalogSettings,
    PlanRepository,
    PlanVersionRow,
    PromotionRepository,
    PromotionRow,
    TransactionContext,
} from '@saasicat/core';
import { CONTRACT_ERROR_CODES, promotionOnPrice, promotionTextsFor } from '@saasicat/core';

import { resolveBundlePriceNet } from '../billing/bundle-price.js';
import {
    missingInSelection,
    needsBeforeATenant,
    standingNamesBeforeATenant,
} from '../billing/add-on-dependencies.js';
import {
    PLAN_CATALOG_SETTINGS_TOKEN,
    PLAN_CATALOG_SOURCE_TOKEN,
} from '../billing/plan-catalog.module.js';
import type { PlanCatalogSource } from '../billing/plan-catalog-source.js';
import { isFeaturePlannedOnly } from '../billing/plan-helpers.js';
import {
    BUNDLE_REPOSITORY_TOKEN,
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    PROMOTION_REPOSITORY_TOKEN,
} from '../catalog/catalog.tokens.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { codedError } from '../errors/coded-error.js';
import { promoCodeDiscountNet } from '../promo/calculator.js';
import { discountOnPlan, payableBasisOf } from '../promo/code-rules.js';
import { sumToCents } from '@saasicat/core';
import { grossFromNet } from '../promo/math.js';
import { PromoCodesService } from '../promo/promo.service.js';
import { appendImplicitDiscountLineItem, isGeneratedDiscount } from './discount-line-items.js';
import { sameAddOn } from '../billing/add-on-already-booked.js';
import { firstCoveredInSelection } from '../billing/add-on-covered.js';
import { addOnMisfits, type AddOnMisfit } from '../billing/add-on-fits-plan.js';
import type { BundleBookingRefusal } from '../billing/bundle-version-not-on-sale.js';
import { bundleVersionNotBookableReason } from './bundle-version-bookable.js';
import { versionOnSale } from '../billing/version-on-sale.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import { rateOfTheFile, type TaxTreatments } from '../tax/tax-treatments.js';
import { effectiveNetOf } from './offer-money-at-rate.js';

type Cycle = 'monthly' | 'yearly';

/** What pricing needs to know about a selection. */
export interface CheckoutOfferPricingInput {
    planKey: string;
    billingCycle: Cycle;
    bundleVersionIds: readonly string[];
    promoCode: string | null;
    locale: string;
    /**
     * The offer when it is priced again. A slot of its promo code held for its
     * checkout is its own, not counted against it.
     */
    checkoutOfferId?: string;
    /**
     * Priced as the offer is concluded: its held slot also keeps the code as it
     * stood when the slot was taken.
     */
    concluding?: boolean;
}

/** The part of a stored offer the server computes. */
export interface PricedCheckoutOffer {
    planVersionId: string;
    bundles: string[];
    bundleVersionIds: string[];
    promotionId: string | null;
    promoCode: string | null;
    priceBreakdown: CheckoutOfferPriceBreakdown;
    lineItems: CheckoutOfferLineItem[];
    promotionSnapshots: CheckoutOfferPromotionSnapshot[];
    promoCodeSnapshot: CheckoutOfferPromoCodeSnapshot | null;
}

/**
 * What a concluded offer holds: its plan, by name, with its features, and its
 * add-ons — and the names the add-ons running beside it are weighed by.
 */
export interface HeldByAnOffer {
    readonly plan: { readonly name: string; readonly features: readonly string[] };
    readonly offered: readonly BundleVersionRow[];
    readonly standingNames: StandingNames;
}

/** A priced line before the discount, with the promotion it earns. */
interface PricedLine {
    line: CheckoutOfferLineItem;
    promotion: CheckoutOfferPromotionSnapshot | null;
}

@Injectable()
export class CheckoutOfferPricing {
    constructor(
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN) private readonly settings: PlanCatalogSettings,
        @Inject(PLAN_REPOSITORY_TOKEN) private readonly plans: PlanRepository,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        @Optional()
        @Inject(PROMOTION_REPOSITORY_TOKEN)
        private readonly promotions: PromotionRepository | null = null,
        @Optional()
        @Inject(PromoCodesService)
        private readonly promoCodes: PromoCodesService | null = null,
        @Optional()
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments | null = null,
        // The curated feature entries say which feature needs which; without
        // them there is nothing to check a selection's dependencies against.
        @Optional()
        @Inject(CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntries: CatalogEntryRepository | null = null,
        // What the code replaces each feature by, and which features it does not
        // have yet: a selection is judged by what it would be granted. Without
        // them each feature counts as itself.
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discovery: Pick<DiscoverySnapshot, 'features'> | null = null,
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly planCatalogs: PlanCatalogSource | null = null,
    ) {
        // Checkout prices the version on sale and nothing else; a repository
        // that cannot name it would refuse every checkout as not offered.
        if (typeof plans.findActivePlanVersion !== 'function') {
            throw new Error(
                'CheckoutOfferPricing: PlanRepository.findActivePlanVersion is missing — checkout ' +
                    'prices the version of a plan on sale at the moment of asking, and the ' +
                    'repository cannot say which one that is.',
            );
        }
    }

    /**
     * Prices a selection against the plan version on sale at `asOf`: the
     * preview an application shows before it creates an offer, and the
     * pricing `CheckoutOfferService.create` and `update` store.
     *
     * It gives the amounts an offer created from the same selection at the
     * same moment carries, and refuses what creating that offer refuses — a
     * plan or add-on not on sale, an add-on every feature of which the plan
     * version and the offer's other add-ons hold already
     * (`BUNDLE_ALREADY_COVERED`), a promo code the promo module does not
     * accept, a feature whose dependency neither the plan nor the selected
     * add-ons bring (`CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`).
     *
     * It stores no offer, holds no slot of a promo code and redeems nothing.
     * A promo code is checked by the promo module, which records the check in
     * its validation log, accepted or refused (`SC-PROMO-017`), and lets the
     * codes, redemptions and holds whose time has passed lapse first
     * (`SC-PROMO-016`); without a promo code nothing is written.
     *
     * Where a tax adapter decides, the rate is the one for a subscriber in the
     * issuer's country, as on the offer; the contract takes the rate decided
     * for the subscriber who concludes it (`SC-MKT-027`).
     */
    async price(
        input: CheckoutOfferPricingInput,
        asOf: Date = new Date(),
    ): Promise<PricedCheckoutOffer> {
        const planVersion = await this.planVersionOnSale(input.planKey, input.billingCycle, asOf);
        const bundleVersions = await this.bundleVersionsFor(input, asOf, true);
        // No tenant is known before an offer is concluded, so nothing it has
        // running is asked here.
        const covered = coveredInOffer(
            await this.standingNames(),
            await this.planNamed(input.planKey),
            planVersion,
            bundleVersions,
            [],
        );
        if (covered) throw new UnprocessableEntityException(covered);
        const priced = await this.compute(input, planVersion, bundleVersions, asOf);
        await this.assertFeatureDependenciesMet(planVersion, bundleVersions);
        return priced;
    }

    /**
     * The names a selection is weighed by (`standingNamesBeforeATenant`). A
     * conclusion reads them once, before its transaction, and weighs by them
     * throughout.
     */
    standingNames(): Promise<StandingNames> {
        return standingNamesBeforeATenant(this.discovery, async () => this.planCatalogs?.current());
    }

    /**
     * Throws unless the offer's stored amounts are what this pricing makes of
     * its own selection: the plan and bundle versions it froze, and the
     * promotions as they stood when it was last priced.
     *
     * Before that, an add-on of the offer that the plan version it froze, its
     * other add-ons and the add-ons `running` for the tenant concluding it
     * hold already is refused as `BUNDLE_ALREADY_COVERED`: an offer priced
     * before such add-ons were refused carries amounts that still match, and
     * the reason it cannot be concluded is the add-on, not its price. An
     * add-on running in a version of an add-on the offer names is that
     * add-on, not another one; where no tenant is known, `running` is empty.
     * What holds what is asked by `standingNames`.
     *
     * Where `tx` is given, the offer is concluded on a transaction its caller
     * has open: the promo code is checked there (`PromoCodesService.previewOn`)
     * and the add-on versions are read there.
     */
    async assertPricedByCatalogue(
        offer: CheckoutOfferRow,
        running: readonly BundleVersionRow[],
        standingNames: StandingNames,
        tx?: TransactionContext,
    ): Promise<void> {
        const notCurrent = () =>
            new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_PRICE_NOT_CURRENT,
                message: `The prices of checkout offer '${offer.id}' no longer match the catalogue; create a new offer.`,
                params: { offerId: offer.id },
            });
        if (!offer.planVersionId) throw notCurrent();
        const planVersion = await this.plans.findVersionById?.(offer.planVersionId);
        if (!planVersion || planVersion.planId !== offer.planKey) throw notCurrent();

        const input: CheckoutOfferPricingInput = {
            planKey: offer.planKey,
            billingCycle: offer.billingCycle,
            bundleVersionIds: offer.bundleVersionIds ?? [],
            promoCode: offer.promoCode,
            locale: offer.locale,
            checkoutOfferId: offer.id,
            concluding: true,
        };
        const pricedAt = new Date(offer.updatedAt);
        let covered: BundleBookingRefusal | null;
        let repriced: PricedCheckoutOffer | null = null;
        try {
            this.assertPlanPriced(planVersion, input.billingCycle);
            const bundleVersions = await this.bundleVersionsFor(input, pricedAt, false, tx);
            covered = coveredInOffer(
                standingNames,
                await this.planNamed(offer.planKey),
                planVersion,
                bundleVersions,
                running,
            );
            if (!covered) {
                repriced = await this.compute(input, planVersion, bundleVersions, pricedAt, tx);
            }
        } catch (error) {
            // A code the promo module no longer accepts is its own answer: the
            // prices still match, and a customer told that they changed would
            // rebuild an offer that fails the same way.
            if (refusesThePromoCode(error)) throw error;
            if (error instanceof UnprocessableEntityException) throw notCurrent();
            throw error;
        }
        if (covered) throw new UnprocessableEntityException(covered);
        if (repriced === null || moneyOf(repriced) !== moneyOf(offer)) throw notCurrent();
    }

    /**
     * What an offer holds once concluded: its plan, by name, with the features
     * of the version it froze, and the add-on versions it names. Read after
     * `assertPricedByCatalogue` accepted it, so each exists; one that is gone
     * meanwhile holds nothing. The add-on versions are read on `tx` where
     * given.
     */
    async heldByTheOffer(
        offer: CheckoutOfferRow,
        standingNames: StandingNames,
        tx?: TransactionContext,
    ): Promise<HeldByAnOffer> {
        const planVersion = offer.planVersionId
            ? await this.plans.findVersionById?.(offer.planVersionId)
            : null;
        const offered: BundleVersionRow[] = [];
        for (const id of offer.bundleVersionIds ?? []) {
            const version = await this.bundles?.findVersionById(id, tx);
            if (version) offered.push(version);
        }
        return {
            plan: {
                name: await this.planNamed(offer.planKey),
                features: planVersion?.features ?? [],
            },
            offered,
            standingNames,
        };
    }

    /**
     * The plan `planKey` by the name its line on the offer carries, which the
     * catalogue names it by too; its key where the repository has no such plan.
     */
    private async planNamed(planKey: string): Promise<string> {
        return (await this.plans.findByKey(planKey))?.label ?? planKey;
    }

    private async compute(
        input: CheckoutOfferPricingInput,
        planVersion: PlanVersionRow,
        bundleVersions: BundleVersionRow[],
        asOf: Date,
        tx?: TransactionContext,
    ): Promise<PricedCheckoutOffer> {
        // The subscriber's origin is not known yet: the offer shows the rate for
        // a subscriber in the issuer's country, and the contract is concluded
        // at the rate decided for the subscriber who takes it.
        const vatRate = this.taxes
            ? this.taxes.shown(asOf, input.billingCycle).rate
            : rateOfTheFile(this.settings).rate;
        const promotions = this.promotions ? await this.promotions.list() : [];
        const plan = await this.plans.findByKey(input.planKey);

        const planLine = this.pricePlan(input, planVersion, plan?.label, promotions, asOf, vatRate);
        const bundleLines = bundleVersions.map((version) =>
            this.priceBundle(input, version, promotions, asOf, vatRate),
        );
        const promotionSnapshots = [planLine, ...bundleLines]
            .map((priced) => priced.promotion)
            .filter((promotion): promotion is CheckoutOfferPromotionSnapshot => promotion !== null);

        const planNet = planLine.line.priceNet;
        const bundlesNet = sumToCents(...bundleLines.map((priced) => priced.line.priceNet));
        const regularNet = sumToCents(planNet, bundlesNet);
        const promotionDiscount = sumToCents(
            ...promotionSnapshots.map((promotion) => promotion.resolvedAmountNet),
        );
        const planNetAfterPromotion = sumToCents(
            planNet,
            -(planLine.promotion?.resolvedAmountNet ?? 0),
        );
        const promoCodeSnapshot = await this.pricePromoCode(
            input,
            planNetAfterPromotion,
            vatRate,
            tx,
        );
        const effectiveNet = effectiveNetOf(
            regularNet,
            promotionDiscount,
            promoCodeSnapshot?.resolvedAmountNet ?? 0,
        );

        const priceBreakdown: CheckoutOfferPriceBreakdown = {
            currency: this.settings.currency,
            billingCycle: input.billingCycle,
            planNet,
            bundlesNet,
            regularNet,
            effectiveNet,
            vatRate,
            effectiveGross: grossFromNet(effectiveNet, vatRate),
        };
        const lineItems = appendImplicitDiscountLineItem({
            billingCycle: input.billingCycle,
            priceBreakdown,
            lineItems: [planLine.line, ...bundleLines.map((priced) => priced.line)],
            promotionSnapshots,
            promoCodeSnapshot,
        });

        return {
            planVersionId: planVersion.id,
            bundles: bundleVersions.map((version) => version.bundleKey),
            bundleVersionIds: bundleVersions.map((version) => version.id),
            promotionId: planLine.promotion?.id ?? null,
            promoCode: promoCodeSnapshot?.code ?? null,
            priceBreakdown,
            lineItems,
            promotionSnapshots,
            promoCodeSnapshot,
        };
    }

    /**
     * A feature the plan or a selected add-on brings may need another one; the
     * plan and the add-ons together have to bring it (`SC-MKT-039`), or the
     * tenant would be sold a combination that cannot work. What they bring is
     * what they are granted as, so a feature that was replaced counts as the
     * ones that replaced it, and one planned only counts for nothing.
     */
    private async assertFeatureDependenciesMet(
        planVersion: PlanVersionRow,
        bundleVersions: BundleVersionRow[],
    ): Promise<void> {
        if (!this.catalogEntries) return;
        const [entries, catalog] = await Promise.all([
            this.catalogEntries.listFeatures({}),
            this.planCatalogs?.current(),
        ]);
        const needs = needsBeforeATenant(
            entries,
            this.discovery,
            (key) => catalog !== undefined && isFeaturePlannedOnly(catalog, key),
        );
        const selected = [
            ...(planVersion.features ?? []),
            ...bundleVersions.flatMap((version) => version.features ?? []),
        ];
        const missingRequires = missingInSelection(selected, needs);
        if (missingRequires.length > 0) {
            const { code, message } = codedError(
                CONTRACT_ERROR_CODES.CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED,
                { missingRequires: missingRequires.join(', ') },
            );
            throw new UnprocessableEntityException({ code, message, missingRequires });
        }
    }

    /** The plan version on sale for new bookings, as the public catalogue resolves it. */
    private async planVersionOnSale(
        planKey: string,
        billingCycle: Cycle,
        asOf: Date,
    ): Promise<PlanVersionRow> {
        const version = await versionOnSale(this.plans, planKey, asOf);
        if (!version) throw planNotOffered(planKey, billingCycle);
        this.assertPlanPriced(version, billingCycle);
        return version;
    }

    /** A plan without a list price is not sold at one (`SC-PRIC-011`). */
    private assertPlanPriced(version: PlanVersionRow, billingCycle: Cycle): void {
        if (version.marketed === false || priceOf(version, billingCycle) === null) {
            throw planNotOffered(version.planId, billingCycle);
        }
    }

    private async bundleVersionsFor(
        input: CheckoutOfferPricingInput,
        asOf: Date,
        checkBookable: boolean,
        tx?: TransactionContext,
    ): Promise<BundleVersionRow[]> {
        const ids = input.bundleVersionIds;
        if (ids.length === 0) return [];
        const out: BundleVersionRow[] = [];
        for (const bundleVersionId of ids) {
            const version = this.bundles
                ? await this.bundles.findVersionById(bundleVersionId, tx)
                : null;
            if (!this.bundles || !version) throw bundleNotOffered(bundleVersionId, 'missing');
            // An offer holds an add-on once (`SC-BUN-027`): two versions of one
            // add-on are a duplicate as much as one version named twice.
            if (out.some((held) => sameAddOn(held, version))) {
                throw bundleNotOffered(bundleVersionId, 'duplicate');
            }
            if (checkBookable) {
                const notBookable = bundleVersionNotBookableReason(
                    version,
                    await this.bundles.findById(version.bundleId),
                    asOf.getTime(),
                );
                if (notBookable) throw bundleNotOffered(bundleVersionId, notBookable);
                if (!version.marketed) throw bundleNotOffered(bundleVersionId, 'not_marketed');
            }
            // Booked in the plan's own rhythm, so only the plan and the price
            // can be in the way.
            const cycle = wireCycle(input.billingCycle);
            const [misfit] = addOnMisfits(
                version,
                { planKey: input.planKey, billingCycle: cycle },
                cycle,
            );
            if (misfit) throw bundleNotOffered(bundleVersionId, OFFER_MISFIT_REASON[misfit]);
            out.push(version);
        }
        return out;
    }

    private pricePlan(
        input: CheckoutOfferPricingInput,
        version: PlanVersionRow,
        label: string | undefined,
        promotions: PromotionRow[],
        asOf: Date,
        vatRate: number,
    ): PricedLine {
        const priceNet = priceOf(version, input.billingCycle) as number;
        return {
            line: this.line({
                kind: 'plan',
                sourceKey: input.planKey,
                sourceVersionId: version.id,
                title: label ?? input.planKey,
                priceNet,
                vatRate,
                billingCycle: input.billingCycle,
                features: version.features ?? [],
                quotas: version.quotas ?? {},
            }),
            promotion: promotionFor(promotions, input.planKey, 'PLAN', input, priceNet, asOf),
        };
    }

    private priceBundle(
        input: CheckoutOfferPricingInput,
        version: BundleVersionRow,
        promotions: PromotionRow[],
        asOf: Date,
        vatRate: number,
    ): PricedLine {
        const priceNet = resolveBundlePriceNet(
            version,
            input.planKey,
            wireCycle(input.billingCycle),
        ) as number;
        return {
            line: this.line({
                kind: 'bundle',
                sourceKey: version.bundleKey,
                sourceVersionId: version.id,
                title: version.label,
                priceNet,
                vatRate,
                billingCycle: input.billingCycle,
                features: version.features ?? [],
                quotas: version.quotas ?? {},
            }),
            promotion: promotionFor(promotions, version.bundleKey, 'BUNDLE', input, priceNet, asOf),
        };
    }

    private line(fields: {
        kind: 'plan' | 'bundle';
        sourceKey: string;
        sourceVersionId: string;
        title: string;
        priceNet: number;
        vatRate: number;
        billingCycle: Cycle;
        features: string[];
        quotas: Record<string, number>;
    }): CheckoutOfferLineItem {
        return {
            kind: fields.kind,
            sourceKey: fields.sourceKey,
            sourceVersionId: fields.sourceVersionId,
            titleSnapshot: fields.title,
            descriptionSnapshot: null,
            quantity: 1,
            unit: null,
            priceNet: fields.priceNet,
            priceGross: grossFromNet(fields.priceNet, fields.vatRate),
            billingCycle: fields.billingCycle,
            featuresSnapshot: [...fields.features],
            quotaEffectsSnapshot: { ...fields.quotas },
            metadata: null,
        };
    }

    /**
     * The promo code's discount on the plan, after its promotion.
     *
     * Eligibility is the promo module's to decide, and it decides on its own
     * terms: status, validity, the plan and rhythm the code is limited to. Only
     * the amount is computed here, on the price this offer actually carries.
     */
    private async pricePromoCode(
        input: CheckoutOfferPricingInput,
        planNet: number,
        vatRate: number,
        tx?: TransactionContext,
    ): Promise<CheckoutOfferPromoCodeSnapshot | null> {
        if (!input.promoCode) return null;
        if (!this.promoCodes) throw promoCodeNotAccepted('PROMO_CODES_NOT_AVAILABLE');
        const asked = {
            code: input.promoCode,
            planId: input.planKey,
            billingCycle: wireCycle(input.billingCycle),
        };
        const options = { checkoutOfferId: input.checkoutOfferId, concluding: input.concluding };
        const preview = tx
            ? await this.promoCodes.previewOn(tx, asked, options)
            : await this.promoCodes.preview(asked, options);
        if (!preview.valid) throw promoCodeNotAccepted(preview.reason);
        // The promo module measured the code against the plan's own price; it
        // comes off the price after the promotion, and must not take all that
        // the promotion leaves (`SC-PROMO-030`) — measured where the subscriber
        // pays least, as the promo module measures. Priced again at conclusion,
        // so asked there too. A promotion that leaves nothing is the operator's
        // own, and the code then takes nothing.
        const afterPromotion =
            payableBasisOf(this.taxes) === 'net' ? planNet : grossFromNet(planNet, vatRate);
        if (afterPromotion > 0 && discountOnPlan(preview.discount, afterPromotion).zeroInvoice) {
            throw promoCodeNotAccepted('WOULD_PRODUCE_ZERO_INVOICE');
        }

        const resolvedAmountNet = promoCodeDiscountNet(planNet, vatRate, preview.discount);
        return {
            code: preview.code,
            label: preview.label,
            valueType: preview.discount.valueType,
            value: Number(preview.discount.value),
            resolvedAmountNet,
            durationType: preview.discount.durationType,
            durationValue: preview.discount.durationValue,
        };
    }
}

/** The one promotion the public catalogue shows for this key, language and rhythm, as a snapshot. */
function promotionFor(
    promotions: PromotionRow[],
    targetKey: string,
    targetType: 'PLAN' | 'BUNDLE',
    input: CheckoutOfferPricingInput,
    priceNet: number,
    asOf: Date,
): CheckoutOfferPromotionSnapshot | null {
    const shown = promotionOnPrice(
        promotions,
        targetKey,
        input.locale,
        input.billingCycle,
        priceNet,
        asOf,
        targetType,
    );
    if (!shown) return null;
    const { promotion } = shown;
    const resolvedAmountNet = Math.max(0, sumToCents(priceNet, -shown.result.discounted));
    if (resolvedAmountNet <= 0) return null;
    return {
        id: promotion.id,
        type: promotion.type,
        value: promotion.value,
        label: promotionTextsFor(promotion, input.locale).badge,
        resolvedAmountNet,
        appliesTo: [targetKey],
        billingCycle: promotion.billingCycle,
    };
}

/** The version's net price for the rhythm, or `null` when it carries none. */
function priceOf(version: PlanVersionRow, billingCycle: Cycle): number | null {
    const raw = billingCycle === 'yearly' ? version.yearlyNet : version.monthlyNet;
    if (raw === null || raw === undefined) return null;
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : null;
}

/** The billing module spells rhythms in capitals; an offer spells them in lower case. */
export function wireCycle(billingCycle: Cycle): 'MONTHLY' | 'YEARLY' {
    return billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY';
}

/**
 * Everything about an offer that decides what is charged, in a stable order.
 *
 * Titles and feature snapshots are left out: a bundle renamed after the offer
 * was made changes its label, not its price. So are the discount lines the
 * platform writes: they follow from the breakdown, the promotions and the code
 * compared here, and the contract derives them again when it is written. An
 * offer whose discounts stand on its lines in another form still concludes at
 * the amounts it was made at.
 */
function moneyOf(offer: {
    planVersionId: string | null;
    bundleVersionIds?: string[];
    promotionId: string | null;
    promoCode: string | null;
    priceBreakdown: CheckoutOfferPriceBreakdown;
    lineItems?: CheckoutOfferLineItem[];
    promotionSnapshots?: CheckoutOfferPromotionSnapshot[];
    promoCodeSnapshot?: CheckoutOfferPromoCodeSnapshot | null;
}): string {
    const b = offer.priceBreakdown;
    return JSON.stringify({
        planVersionId: offer.planVersionId,
        bundleVersionIds: offer.bundleVersionIds ?? [],
        promotionId: offer.promotionId,
        promoCode: offer.promoCode,
        breakdown: [
            b.currency,
            b.billingCycle,
            b.planNet,
            b.bundlesNet,
            b.regularNet,
            b.effectiveNet,
            b.vatRate,
            b.effectiveGross,
        ],
        // A line's gross is not compared: it is its share of the tax on the
        // total, derived from the nets and the breakdown compared here, and the
        // contract derives it again when it is written. So an offer whose stored
        // lines carry a gross rounded another way still concludes, rather than
        // being refused over a cent that moved between two of its lines.
        lines: (offer.lineItems ?? [])
            .filter((item) => !isGeneratedDiscount(item))
            .map((item) => [
                item.kind,
                item.sourceKey,
                item.sourceVersionId ?? null,
                item.quantity,
                item.priceNet,
                item.billingCycle,
            ]),
        promotions: (offer.promotionSnapshots ?? []).map((p) => [p.id, p.resolvedAmountNet]),
        promoCodeDiscount: offer.promoCodeSnapshot
            ? [offer.promoCodeSnapshot.code, offer.promoCodeSnapshot.resolvedAmountNet]
            : null,
    });
}

function planNotOffered(planKey: string, billingCycle: Cycle): UnprocessableEntityException {
    return new UnprocessableEntityException({
        code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_PLAN_NOT_OFFERED,
        message: `Plan '${planKey}' is not offered with a ${billingCycle} price at the moment.`,
        params: { planKey, billingCycle },
    });
}

/**
 * The refusal for the first add-on of an offer that the plan version it binds,
 * its other add-ons and the add-ons `running` beside it hold already, or null
 * (`firstCoveredInSelection`), naming the plan `planName`. One running in a
 * version of an add-on the offer names is that add-on, and covers nothing
 * beside it.
 */
function coveredInOffer(
    standingNames: StandingNames,
    planName: string,
    planVersion: PlanVersionRow,
    bundleVersions: readonly BundleVersionRow[],
    running: readonly BundleVersionRow[],
): BundleBookingRefusal | null {
    const besides = running.filter(
        (held) => !bundleVersions.some((named) => sameAddOn(named, held)),
    );
    const chosen = bundleVersions.map((version) => ({
        bundleVersionId: version.id,
        features: version.features,
        label: version.label,
    }));
    return firstCoveredInSelection(standingNames, planName, planVersion.features, chosen, besides);
}

/** The reason an offer names for an add-on that cannot run beside its plan. */
const OFFER_MISFIT_REASON: Record<AddOnMisfit, CheckoutOfferAddOnRefusal> = {
    'not-allowed': 'incompatible_with_plan',
    'not-priced': 'not_priced',
    'longer-rhythm': 'cycle_exceeds_plan',
};

function bundleNotOffered(
    bundleVersionId: string,
    reason: CheckoutOfferAddOnRefusal,
): UnprocessableEntityException {
    return new UnprocessableEntityException(
        codedError(CONTRACT_ERROR_CODES.CHECKOUT_OFFER_BUNDLE_NOT_OFFERED, {
            bundleVersionId,
            reason,
        }),
    );
}

function refusesThePromoCode(error: unknown): boolean {
    if (!(error instanceof UnprocessableEntityException)) return false;
    const body = error.getResponse();
    return (
        typeof body === 'object' &&
        body !== null &&
        (body as { code?: unknown }).code ===
            CONTRACT_ERROR_CODES.CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED
    );
}

function promoCodeNotAccepted(reason: CheckoutOfferPromoCodeRefusal): UnprocessableEntityException {
    return new UnprocessableEntityException({
        code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED,
        message: `The promo code cannot be applied to this offer (${reason}).`,
        params: { reason },
    });
}
