// How an invoice nothing collects any more can still be paid without the
// operator: by a payment link that was mailed for it, and on a page a link led
// to (`SC-ADM-069`). Asked before the invoice is written off, so none is written
// off while its subscriber was told that it can be paid, or is paying it.
//
// Provided where the installation keeps payment links, and nowhere else.

import { BadGatewayException, Inject, Injectable, Optional } from '@nestjs/common';
import {
    PAYMENT_ERROR_CODES,
    installationZoneOf,
    isPagePaymentUnderWay,
    isPayablePage,
    isUsablePaymentLink,
    linksUsableThrough,
    mayAskAboutPage,
    openPagePeriodOf,
    type InvoicePaymentLinkRecord,
    type InvoicePaymentLinkRepository,
    type InvoicePaymentPageRecord,
    type InvoiceStillPayable,
    type PlanCatalogSettings,
    type TransactionContext,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from '../tenant-billing.tokens.js';
import { deliveredPaymentLinks, type PaymentLinkMailRecord } from './delivered-payment-links.js';
import { INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN } from './invoice-collection.tokens.js';
import type { InvoiceInTurn } from './invoice-in-turn.js';
import { InvoicePaymentPageInquiry } from './invoice-payment-page-inquiry.js';

/** The ways an invoice can still be paid, as its turn found them. */
export interface WaysToPay {
    readonly stillPayable: InvoiceStillPayable;
    /**
     * The pages of the chain whose time is over and of which the gateway did not
     * say yet what became of them: each counts as open until it did.
     */
    readonly toAskAbout: readonly InvoicePaymentPageRecord[];
}

@Injectable()
export class InvoiceWaysToPay {
    constructor(
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly links: Pick<InvoicePaymentLinkRepository, 'listLinks' | 'listPages'>,
        @Inject(InvoicePaymentPageInquiry)
        private readonly inquiry: Pick<InvoicePaymentPageInquiry, 'ask'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Without the record of what was mailed every link counts as mailed.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: PaymentLinkMailRecord | null = null,
    ) {}

    /**
     * How the invoice in `turn` can still be paid at `now`, read on the turn's
     * transaction. Its own links only: one of an invoice it replaced leads
     * nowhere, that invoice being cancelled. The pages of the whole chain: a
     * payment on the page of an invoice it replaced settles it.
     */
    async read(
        { invoice, chain, tx }: Pick<InvoiceInTurn, 'invoice' | 'chain' | 'tx'>,
        now: Date,
    ): Promise<WaysToPay> {
        const timeZone = installationZoneOf(this.settings);
        const pages = await this.links.listPages(
            chain.invoices.map((each) => each.id),
            tx,
        );
        const usable = (await this.links.listLinks([invoice.id], tx)).filter((link) =>
            isUsablePaymentLink(link.usableUntil, now),
        );
        return {
            stillPayable: {
                pagePaymentUnderWay: isPagePaymentUnderWay(pages),
                linkUsableThrough: linksUsableThrough(
                    await this.mailed(invoice, usable, tx),
                    now,
                    timeZone,
                ),
                pageOpen: openPagePeriodOf(pages, now, timeZone),
            },
            toAskAbout: pages.filter(
                (page) =>
                    page.status === 'OPEN' &&
                    !isPayablePage(page, now) &&
                    mayAskAboutPage(page, now),
            ),
        };
    }

    /**
     * Has the gateway say what became of each of `pages`, which is recorded.
     * Refused with `PAYMENT_GATEWAY_FAILED` (502) where it does not say: somebody
     * may have paid. Never called inside a transaction, because the gateway is
     * asked.
     */
    async findOutAbout(pages: readonly InvoicePaymentPageRecord[]): Promise<void> {
        for (const page of pages) {
            const { kind } = await this.inquiry.ask(page);
            // Why it did not say is in the log.
            if (kind === 'unanswered') {
                throw new BadGatewayException(
                    codedError(PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED),
                );
            }
        }
    }

    /** Those of `links` whose mail was handed on: nobody has any other. */
    private async mailed(
        invoice: InvoiceInTurn['invoice'],
        links: readonly InvoicePaymentLinkRecord[],
        tx: TransactionContext,
    ): Promise<readonly InvoicePaymentLinkRecord[]> {
        if (!this.notices || links.length === 0) return links;
        const delivered = await deliveredPaymentLinks(this.notices, [invoice], links, tx);
        return links.filter((link) => delivered.has(link.id));
    }
}
