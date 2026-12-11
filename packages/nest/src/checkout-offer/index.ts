// @saasicat/nest/checkout-offer — package snapshot across website →
// onboarding → billing.

export type { AddOnAnOfferIncludes } from './add-ons-beside-an-offer.js';
export {
    CheckoutOfferService,
    type AddOnAConclusionEnds,
    type AddOnsAConclusionIncludes,
    type AddOnsBesideAnOfferView,
    type CheckoutOfferConclusion,
    type ConcludeCheckoutOfferOptions,
    type ConcludeCheckoutOfferWithin,
    type ConcludedCheckoutOffer,
} from './checkout-offer.service.js';
export {
    CheckoutOfferPricing,
    type CheckoutOfferPricingInput,
    type PricedCheckoutOffer,
} from './checkout-offer-pricing.js';
export { buildCheckoutOfferController } from './checkout-offer.controller.js';
export {
    CheckoutOfferModule,
    type CheckoutOfferConclusionOptions,
    type CheckoutOfferControllerConfig,
    type CheckoutOfferModuleOptions,
} from './checkout-offer.module.js';
export {
    CHECKOUT_OFFER_REPOSITORY_TOKEN,
    CHECKOUT_OFFER_TRANSACTION_RUNNER_TOKEN,
} from './checkout-offer.tokens.js';
export { CreateCheckoutOfferDto, UpdateCheckoutOfferDto } from './dto/checkout-offer.dto.js';
