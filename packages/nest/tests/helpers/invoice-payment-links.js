// The mailing of a payment link for an invoice a former customer left open,
// over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them
// (`SC-ADM-069`).

import { createHash } from 'node:crypto';

import {
    InvoicePaymentLinkService,
    InvoicePaymentLinkUseService,
} from '../../dist/billing/index.js';
import { COLLECTING_SETTINGS } from './invoice-collection.js';
import { OPERATOR, anInvoiceOfAFormerCustomer } from './invoice-write-offs.js';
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

/** `invoice` cancelled and replaced while its subscriber was still a customer, `request` naming what else. */
export const replaced = (request) => async (at) => {
    const { replacement } = await at.cancellation.cancel(
        at.invoice.id,
        { reason: 'The billing address was wrong.', ...request },
        OPERATOR,
        new Date('2026-03-05T09:00:00.000Z'),
    );
    at.replacement = replacement;
};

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

const turns = new WeakMap();

/**
 * Runs the transactions over the stores of `installation` one after another,
 * whoever begins them: what the lock of the account does to those of one
 * subscriber in a database.
 */
function inTurn(installation) {
    const { pages } = installation;
    if (!turns.has(pages)) {
        const runner = new RollbackRunner([pages, installation.payments]);
        let last = Promise.resolve();
        turns.set(pages, {
            run(work) {
                const next = last.then(() => runner.run(work));
                last = next.catch(() => {});
                return next;
            },
        });
    }
    return turns.get(pages);
}

/**
 * The use of the links of `installation`, over what a test names instead;
 * `deletions` are the records of each tenant's deletion.
 */
export function linkUsesOver(
    installation,
    {
        deletions = [],
        ledger = installation.ledger,
        invoices = installation.store,
        links = installation.pages,
        inquiry = installation.inquiry,
        settings = LINK_SETTINGS,
        gateways = installation.gateways,
        transactions = inTurn(installation),
        rlsBypass = null,
        maintenance = null,
    } = {},
) {
    return new InvoicePaymentLinkUseService(
        invoices,
        ledger,
        installation.subscribers,
        installation.payments,
        installation.collections,
        links,
        inquiry,
        settings,
        gateways,
        transactions,
        {
            findForSubscriber: async (subscriberId) =>
                structuredClone(deletions.filter((each) => each.subscriberId === subscriberId)),
        },
        rlsBypass,
        maintenance,
    );
}

/** Mails a link for `invoice` when `SENT_AT` says, and answers its token. */
export async function tokenMailed(installation, invoice = installation.invoice) {
    await paymentLinksOver(installation).send(invoice.id, OPERATOR, SENT_AT);
    return tokenIn(installation.mail.told.at(-1));
}

/**
 * The mail of every link mailed so far was not handed on, as the application
 * said: such a link does not keep its invoice from being written off, and leads
 * whoever got it all the same to what became of the invoice.
 */
export function noMailHandedOn({ notices }) {
    for (const row of notices.rows.values()) {
        if (row.kind === 'invoice-payment-link') {
            Object.assign(row, { claimedAt: null, deliveredAt: null, delivery: null });
        }
    }
}

/** The return page, told `state`. */
export const returnedWith = (state) => `${PAYMENT_LINK.returnUrl}?state=${state}`;

/** The token of the link the message `mail` was handed carries. */
export const tokenIn = (mail) => mail.notice.url.slice(mail.notice.url.lastIndexOf('/') + 1);

/** The digest of `token`, as it is kept. */
export const digestOf = (token) => createHash('sha256').update(token).digest('hex');
