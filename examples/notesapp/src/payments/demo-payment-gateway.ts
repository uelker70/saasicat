import { DevPaymentGateway } from '@saasicat/nest/payments';

/** The account of `config/saas.yaml#payments` the gateway below is bound to. */
export const DEMO_PAYMENT_ACCOUNT = 'dev';

/**
 * The one gateway the notes app takes payments through. It keeps the pages it
 * opened and the key its callbacks are signed with in memory, so a page is paid
 * on this instance and on no other: `saasicat.config.ts` binds it, and
 * `DemoPaymentPageController` pays on it.
 */
export const DEMO_PAYMENT_GATEWAY = new DevPaymentGateway();
