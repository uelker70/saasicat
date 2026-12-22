// The mailing of a payment link for an invoice a former customer left open,
// over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them
// (`SC-ADM-069`).

import { createHash } from 'node:crypto';

import { InvoicePaymentLinkService } from '../../dist/billing/index.js';
import { COLLECTING_SETTINGS } from './invoice-collection.js';
import { anInvoiceOfAFormerCustomer } from './invoice-write-offs.js';
import { APP_ORIGIN, RollbackRunner } from './payments.js';

/** 10:00 in Berlin on 20 March, when the operator sends the link; the clocks change on the 29th. */
export const SENT_AT = new Date('2026-03-20T09:00:00.000Z');

/** The last day a link sent then can be used, and the first moment it no longer can. */
export const USABLE_THROUGH = '2026-04-03';
export const USABLE_UNTIL = new Date('2026-04-03T22:00:00.000Z');

/** What `config/saas.yaml` says of a payment link. */
export const PAYMENT_LINK = {
    url: `${APP_ORIGIN}/api/public/payment-links`,
    returnUrl: `${APP_ORIGIN}/payment`,
};

/** The file of an installation that offers payment links. */
export const LINK_SETTINGS = {
    ...COLLECTING_SETTINGS,
    payments: { ...COLLECTING_SETTINGS.payments, invoicePaymentLink: PAYMENT_LINK },
};

/** `t1`'s February invoice, left open by a subscriber without a live tenant, links and pages kept. */
export const anInvoiceLeftOpen = (method, before, kept = {}) =>
    anInvoiceOfAFormerCustomer(method, before, { keepsPages: true, ...kept });

/**
 * The mailing over `installation`, whose mail it uses unless a test names
 * another; `deletions` are the records of each tenant's deletion.
 */
export function paymentLinksOver(
    installation,
    {
        deletions = [],
        ledger = installation.ledger,
        invoices = installation.store,
        links = installation.pages,
        mail = installation.mail,
        notices = installation.notices,
        settings = LINK_SETTINGS,
        transactions = new RollbackRunner([installation.pages, installation.payments]),
        rlsBypass = null,
    } = {},
) {
    return new InvoicePaymentLinkService(
        invoices,
        ledger,
        installation.subscribers,
        installation.payments,
        installation.collections,
        links,
        notices,
        mail,
        settings,
        transactions,
        {
            findForSubscriber: async (subscriberId) =>
                structuredClone(deletions.filter((each) => each.subscriberId === subscriberId)),
        },
        rlsBypass,
    );
}

/** The token of the link the message `mail` was handed carries. */
export const tokenIn = (mail) => mail.notice.url.slice(mail.notice.url.lastIndexOf('/') + 1);

/** The digest of `token`, as it is kept. */
export const digestOf = (token) => createHash('sha256').update(token).digest('hex');
