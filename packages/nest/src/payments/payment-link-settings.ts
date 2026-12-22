// Whether `config/saas.yaml#payments.invoicePaymentLink` describes a link that
// works. A wrong address is otherwise found out by the subscriber it was
// mailed to, who has no other way to pay, so the start is refused instead. Pure,
// so the registry can refuse a boot with every problem at once and a test can
// read the sentences.

import type { PlanCatalogPayments } from '@saasicat/core';

import { originOf } from './return-urls.js';

/** The path of the platform's route a payment link leads to, below the application's prefix. */
export const PAYMENT_LINK_PATH = '/public/payment-links';

const BLOCK = 'config/saas.yaml#payments.invoicePaymentLink';

/** The hosts a link may name over `http:`: the machine the application is developed on. */
const HOSTS_WITHOUT_TLS: readonly string[] = ['localhost', '127.0.0.1'];

/** Every reason no payment link could work as configured, as sentences. Empty when it can, or none is configured. */
export function paymentLinkSettingsProblems(payments: PlanCatalogPayments | undefined): string[] {
    const link = payments?.invoicePaymentLink;
    if (!payments || !link) return [];
    const problems = [
        ...linkAddressProblems(link.url),
        ...returnAddressProblems(link.returnUrl, payments.returnUrlOrigins),
    ];
    if (payments.newPaymentMethods === undefined) {
        problems.push(
            `${BLOCK} is given, and config/saas.yaml#payments.newPaymentMethods names no ` +
                'account: a payment link opens its page at that account.',
        );
    }
    return problems;
}

function linkAddressProblems(address: string): string[] {
    const url = parsed(address);
    if (!url) return [notAnAddress('url')];
    const problems: string[] = [];
    if (url.protocol !== 'https:' && !HOSTS_WITHOUT_TLS.includes(url.hostname)) {
        problems.push(
            `${BLOCK}.url is at '${url.origin}', and a payment link is an https: address: whoever ` +
                'reads it on its way can use it. http: is taken on localhost and 127.0.0.1 only.',
        );
    }
    // Read from the text for the first two: a parsed URL does not tell an empty
    // query or fragment from none, and either would end up before the token.
    if (address.includes('?') || address.includes('#') || url.username || url.password) {
        problems.push(
            `${BLOCK}.url names a query, a fragment or credentials, and the token of a payment ` +
                'link is added to its end: name the address of the route alone.',
        );
    }
    if (!url.pathname.endsWith(PAYMENT_LINK_PATH)) {
        problems.push(
            `${BLOCK}.url leads to '${url.pathname}', and the route it is the address of ends ` +
                `with '${PAYMENT_LINK_PATH}', behind the application's global prefix and without ` +
                'a slash after it.',
        );
    }
    return problems;
}

function returnAddressProblems(address: string, allowedOrigins: readonly string[]): string[] {
    const url = parsed(address);
    if (!url) return [notAnAddress('returnUrl')];
    // Compared as parsed origins: `https://app.example.com.evil.test` begins
    // with an allowed one.
    if (allowedOrigins.map(originOf).includes(url.origin)) return [];
    return [
        `${BLOCK}.returnUrl is at '${url.origin}', which ` +
            'config/saas.yaml#payments.returnUrlOrigins does not name.',
    ];
}

/** Leaves the text out: credentials written into it would reach the log of the start. */
function notAnAddress(key: 'url' | 'returnUrl'): string {
    return `${BLOCK}.${key} is no absolute http: or https: address.`;
}

/**
 * `address` as an absolute web address, or `null` where it is none. White space
 * makes it none: the parser drops a line break without a word.
 */
function parsed(address: string): URL | null {
    if (/\s/.test(address) || !URL.canParse(address)) return null;
    const url = new URL(address);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
}
