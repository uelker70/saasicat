import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
    CollectInvoiceInput,
    CollectionOutcome,
    ConfirmedPaymentMethod,
    FindCollectionInput,
    FindInvoicePaymentPageInput,
    InvoicePaymentPageOutcome,
    OpenedInvoicePaymentPage,
    OpenInvoicePaymentPageInput,
    PaymentGateway,
    PaymentGatewayCallback,
    PaymentGatewayEvent,
    PaymentMethodSetupSession,
    PaymentMethodType,
    StartPaymentMethodSetupInput,
} from '@saasicat/core';
import { PaymentCallbackRejectedError } from '@saasicat/core';

const SIGNATURE_HEADER = 'x-saasicat-dev-signature';

/** The provider name `config/saas.yaml` gives an account bound to this gateway. */
export const DEV_PAYMENT_PROVIDER = 'dev';

/** How long a page can be paid on, as at a provider that gives it a day. */
const PAGE_OPEN_FOR_MS = 24 * 60 * 60 * 1000;

/** The query parameter a page's reference is read from, in the address bar. */
const PAGE_PARAMETER = 'dev_page';

/** What this gateway reports: each event is the body of its own callback. */
type DevEvent = Extract<
    PaymentGatewayEvent,
    { kind: 'payment-method-confirmed' | 'collection-reported' }
>;

/** A callback signed by this gateway, as `fetch` takes it for a request. */
interface DevCallback extends PaymentGatewayCallback {
    body: string;
    headers: Record<string, string>;
}

interface DevPage {
    input: OpenInvoicePaymentPageInput;
    opened: OpenedInvoicePaymentPage;
    /** The payment made on it with `payPage`, and the callback that reports it. */
    paid: { outcome: CollectionOutcome; callback: DevCallback } | null;
}

/**
 * A payment gateway for development and tests, with no provider behind it.
 *
 * It opens no form: starting a setup confirms the first payment method the
 * account offers straight away, as a callback signed with a key it holds in
 * memory, which the platform handles like any other — verified, claimed and
 * recorded on one transaction. The person is sent to the success URL.
 *
 * Collecting an invoice succeeds at once, by card and by direct debit alike,
 * and is kept in memory under its key, so a repeat of the request answers what
 * the first one did and asking about it finds it — until the process restarts.
 *
 * A page to pay an invoice on is the application's own return page, told that
 * nobody paid: there is no form behind it, so it is paid with `payPage`. Pages
 * are kept in memory as well.
 *
 * It keeps nothing about a customer but the reference it handed out, so one is
 * forgotten as soon as it is asked to be.
 *
 * It takes no means of payment and charges nothing, which is why it refuses to
 * be constructed with `NODE_ENV=production`.
 */
export class DevPaymentGateway implements PaymentGateway {
    readonly provider = DEV_PAYMENT_PROVIDER;
    private readonly key = randomBytes(32);
    /** Every collection made, by its attempt key. */
    private readonly collections = new Map<string, CollectionOutcome>();
    /** Every page opened, by its reference. */
    private readonly pages = new Map<string, DevPage>();

    constructor() {
        if (process.env.NODE_ENV === 'production') {
            throw new Error(
                'DevPaymentGateway confirms every payment method without taking one, and refuses to ' +
                    'run with NODE_ENV=production. Bind a gateway adapter such as @saasicat/payment-stripe.',
            );
        }
    }

    async startPaymentMethodSetup(
        input: StartPaymentMethodSetupInput,
    ): Promise<PaymentMethodSetupSession> {
        const sessionRef = `dev_cs_${randomUUID()}`;
        const customerRef = input.holder.customerRef ?? `dev_cus_${randomUUID()}`;
        const immediateCallback = this.report({
            kind: 'payment-method-confirmed',
            eventId: `dev_evt_${randomUUID()}`,
            occurredAt: new Date(),
            sessionRef,
            subject: input.subject,
            paymentMethod: {
                ...maskedDetailsOf(input.methods[0] ?? 'card'),
                customerRef,
                paymentMethodRef: `dev_pm_${randomUUID()}`,
            },
        });
        return {
            sessionRef,
            redirectUrl: input.successUrl,
            customerRef,
            // Confirmed on the spot: there is no form left to complete later.
            confirmableUntil: null,
            immediateCallback,
        };
    }

    async readCallback(callback: PaymentGatewayCallback): Promise<PaymentGatewayEvent> {
        const body =
            typeof callback.body === 'string'
                ? callback.body
                : Buffer.from(callback.body).toString('utf8');
        const signature = callback.headers[SIGNATURE_HEADER];
        if (typeof signature !== 'string' || !this.verify(body, signature)) {
            throw new PaymentCallbackRejectedError('the development signature does not verify');
        }
        // SAFETY: the signature verified, so `report` wrote the body from a `DevEvent`; its one
        // date is a string here, and made one again below.
        const event = JSON.parse(body) as DevEvent;
        return { ...event, occurredAt: new Date(event.occurredAt) };
    }

    async collect(input: CollectInvoiceInput): Promise<CollectionOutcome> {
        const made = this.collections.get(input.attemptKey);
        if (made) return made;
        const outcome: CollectionOutcome = {
            status: 'succeeded',
            paymentRef: `dev_pi_${randomUUID()}`,
            amountCents: input.amountCents,
            currency: input.currency,
            paymentMethodType: input.type,
        };
        this.collections.set(input.attemptKey, outcome);
        return outcome;
    }

    async findCollection(input: FindCollectionInput): Promise<CollectionOutcome | null> {
        return this.collections.get(input.attemptKey) ?? null;
    }

    /**
     * Opens a page that is paid with `payPage`. Its address is `cancelUrl` with
     * the page's reference as `dev_page`: whoever is sent there is told that
     * nothing was paid, which is so, and the reference is read off the address
     * bar.
     */
    async openInvoicePaymentPage(
        input: OpenInvoicePaymentPageInput,
    ): Promise<OpenedInvoicePaymentPage> {
        for (const page of this.pages.values()) {
            if (page.input.attemptKey === input.attemptKey) return page.opened;
        }
        const pageRef = `dev_page_${randomUUID()}`;
        const url = new URL(input.cancelUrl);
        url.searchParams.set(PAGE_PARAMETER, pageRef);
        const opened: OpenedInvoicePaymentPage = {
            pageRef,
            url: url.href,
            payableUntil: new Date(Date.now() + PAGE_OPEN_FOR_MS),
        };
        this.pages.set(pageRef, { input, opened, paid: null });
        return opened;
    }

    /**
     * A page this process does not hold — it was opened before a restart — is
     * `ended`: nobody can pay on it any more. The platform asks only once the
     * page's time is over, so until then the link goes on leading to it, and
     * only a use after that opens another.
     */
    async findInvoicePaymentPage(
        input: FindInvoicePaymentPageInput,
    ): Promise<InvoicePaymentPageOutcome> {
        const page = this.pages.get(input.pageRef);
        if (!page) return { status: 'ended' };
        if (page.input.attemptKey !== input.attemptKey) {
            throw new Error(`Page ${input.pageRef} carries another key than ${input.attemptKey}.`);
        }
        if (page.paid) return page.paid.outcome;
        return { status: isOver(page) ? 'ended' : 'open' };
    }

    /**
     * Pays an open page, as the person would on a provider's: with `type`, or
     * with the first payment method the page offers. The whole amount arrives at
     * once, by direct debit as well.
     *
     * Follow a payment link, read `dev_page` from the address you land on, and
     * send what this answers to the webhook route of the gateway's account —
     * `dev` here, behind the application's global prefix where it sets one:
     *
     * ```ts
     * await fetch('http://localhost:3000/webhooks/payment/dev', {
     *     method: 'POST',
     *     ...gateway.payPage('dev_page_…'),
     * });
     * ```
     *
     * Call it on the instance the application is wired with: another one holds
     * neither the page nor the key the callback is signed with. Until the
     * callback is sent the application knows of the payment only by asking, as
     * where a provider's report is lost. A page is paid once: paying it again
     * answers the first payment's callback, whatever `type` says.
     */
    payPage(pageRef: string, type?: PaymentMethodType): DevCallback {
        const page = this.pages.get(pageRef);
        if (!page) {
            throw new Error(
                `This DevPaymentGateway holds no page '${pageRef}'. It keeps its pages in memory: ` +
                    'one opened before a restart, or by another instance, is not here.',
            );
        }
        if (page.paid) return page.paid.callback;
        const { input, opened } = page;
        if (isOver(page)) {
            throw new Error(`Page ${pageRef} ran out at ${opened.payableUntil.toISOString()}.`);
        }
        if (type && !input.methods.includes(type)) {
            throw new Error(
                `Page ${pageRef} offers ${input.methods.join(', ')}, and not ${type}: it offers ` +
                    'what `methods` of its account in `config/saas.yaml` names.',
            );
        }
        const outcome: CollectionOutcome = {
            status: 'succeeded',
            paymentRef: `dev_pi_${randomUUID()}`,
            amountCents: input.amountCents,
            currency: input.currency,
            paymentMethodType: type ?? input.methods[0] ?? 'card',
        };
        const callback = this.report({
            kind: 'collection-reported',
            eventId: `dev_evt_${randomUUID()}`,
            occurredAt: new Date(),
            attemptKey: input.attemptKey,
            outcome,
        });
        page.paid = { outcome, callback };
        return callback;
    }

    async forgetCustomer(): Promise<void> {
        // Nothing is kept under a customer's reference, so nothing is left of it.
    }

    /** The callback that reports `event`, with the content type whose body a framework keeps raw. */
    private report(event: DevEvent): DevCallback {
        const body = JSON.stringify(event);
        return {
            body,
            headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: this.sign(body) },
        };
    }

    private sign(body: string): string {
        return createHmac('sha256', this.key).update(body).digest('hex');
    }

    private verify(body: string, signature: string): boolean {
        const expected = Buffer.from(this.sign(body), 'hex');
        const given = Buffer.from(signature, 'hex');
        return given.length === expected.length && timingSafeEqual(given, expected);
    }
}

/** Whether nobody can pay on the page any more. */
function isOver(page: DevPage): boolean {
    return Date.now() >= page.opened.payableUntil.getTime();
}

/** Test data a real gateway would never hand out: Stripe's documented test card and test IBAN. */
function maskedDetailsOf(
    type: PaymentMethodType,
): Omit<ConfirmedPaymentMethod, 'customerRef' | 'paymentMethodRef'> {
    if (type === 'sepa_debit') {
        return {
            type,
            brand: null,
            last4: '3000',
            expiryMonth: null,
            expiryYear: null,
            country: 'DE',
            bankCode: '37040044',
            mandateReference: `DEV-${randomUUID().slice(0, 8).toUpperCase()}`,
        };
    }
    return {
        type,
        brand: 'visa',
        last4: '4242',
        expiryMonth: 12,
        expiryYear: new Date().getUTCFullYear() + 3,
        country: null,
        bankCode: null,
        mandateReference: null,
    };
}
