// Subscribers, and everything the operator reads about one in its record: its
// standing and tenants, its history and corrections, its account, credits,
// invoices and contracts.
//
// Keyed by the subscriber's id rather than by a tenant's slug, because the
// record outlives the tenant: a subscriber whose tenant was deleted still has
// invoices to cancel, to be paid by a link or to write off, and credits to pay
// out (`SC-ADM-021`). An invoice and a contract are reached by their own ids,
// as their files already were. Each operation is served where the manifest
// announces its capability; elsewhere the route answers 404.

import type {
    AdminCancelledInvoice,
    AdminInvoice,
    AdminInvoiceCancellationPlan,
    AdminInvoicePaymentLink,
    AdminSubscriberAccount,
    AdminSubscriberContractDossier,
    AdminSubscriberContracts,
    AdminSubscriberCorrected,
    AdminSubscriberCredits,
    AdminSubscriberDeletions,
    AdminSubscriberShrink,
    AdminSubscriberHistoryEntry,
    AdminSubscriberJoined,
    AdminSubscriberJoinPreview,
    AdminSubscriberList,
    AdminSubscriberPayments,
    AdminSubscriberPayout,
    AdminSubscriberRecord,
    AdminWrittenOffInvoice,
    InvoiceCancellationRequest,
    InvoiceWriteOffRequest,
    SubscriberJoinKeep,
} from '@saasicat/core';

import { mfaHeader } from '../mfa-header.js';
import { defineResource, type ResourceContext } from './define-resource.js';
import { requestFile, requestJsonBody, type DownloadedFile } from './resource-request.js';

/** A join of the subscriber on screen into the earlier one, as the operator confirmed it. */
export interface SubscriberJoinInput {
    intoSubscriberId: string;
    reason: string;
    /** The digest of the preview the operator was shown; the join is refused where it changed. */
    previewDigest: string;
    /**
     * The invoices of the earlier subscriber that stay written off, each with
     * a reason; every other one with something written off is taken back.
     */
    keepWrittenOff: SubscriberJoinKeep[];
}

/**
 * A correction of a subscriber's legal identity, as the operator states it:
 * the fields that change — `null` clears a tax identifier — and why. It is
 * always a correction of the same legal entity; a takeover is not an edit.
 */
export interface SubscriberIdentityCorrectionInput {
    legalName?: string;
    vatId?: string | null;
    taxNumber?: string | null;
    reason: string;
}

/** Whether the subscriber acts as a business — `null` for not stated — and why. */
export interface SubscriberBusinessStatusInput {
    business: boolean | null;
    reason: string;
}

/** What one page of the list of subscribers is asked for. */
export interface SubscriberListRequest {
    /** A customer number, a legal name or a VAT number; blank for every subscriber. */
    query?: string;
    /** Only those whose every tenant link is closed. */
    withoutLiveTenant?: boolean;
    /** The subscriber the page before ended with. */
    after?: string;
}

function subscriberUrl(ctx: ResourceContext, id: string): string {
    return `${ctx.apiBase}/subscribers/${encodeURIComponent(id)}`;
}

function invoiceUrl(ctx: ResourceContext, invoiceId: string): string {
    return `${ctx.apiBase}/invoices/${encodeURIComponent(invoiceId)}`;
}

export const subscribersResource = defineResource('subscribers', {
    /**
     * One page of the subscribers, the latest customer number first: every
     * one, those the query matches, or those without a live tenant.
     */
    list: (http, ctx, request: SubscriberListRequest = {}): Promise<AdminSubscriberList> => {
        const query = new URLSearchParams();
        const text = request.query?.trim() ?? '';
        if (text !== '') query.set('q', text);
        if (request.withoutLiveTenant) query.set('withoutLiveTenant', 'true');
        if (request.after) query.set('after', request.after);
        const search = query.toString();
        return requestJsonBody<AdminSubscriberList>(
            http,
            `${ctx.apiBase}/subscribers${search === '' ? '' : `?${search}`}`,
            'The subscribers returned no body',
        );
    },

    /** The head of the subscriber's record: its standing and every tenant it was linked to. */
    record: (http, ctx, id: string): Promise<AdminSubscriberRecord> =>
        requestJsonBody<AdminSubscriberRecord>(
            http,
            subscriberUrl(ctx, id),
            'The subscriber returned no body',
        ),

    /** The subscriber's corrections, changes of country or business status, and checks, the latest first. */
    history: async (http, ctx, id: string): Promise<AdminSubscriberHistoryEntry[]> => {
        const answer = await requestJsonBody<{ entries: AdminSubscriberHistoryEntry[] }>(
            http,
            `${subscriberUrl(ctx, id)}/history`,
            'The history returned no body',
        );
        return answer.entries;
    },

    /**
     * Corrects the subscriber's legal identity — the same legal entity, with a
     * reason. Requires the second factor. A VAT number it gives is checked
     * right after, where a tax adapter decides, and the answer says how.
     */
    correctIdentity: (
        http,
        ctx,
        id: string,
        correction: SubscriberIdentityCorrectionInput,
        mfaCode?: string,
    ): Promise<AdminSubscriberCorrected> =>
        requestJsonBody<AdminSubscriberCorrected>(
            http,
            `${subscriberUrl(ctx, id)}/identity`,
            'The correction returned no body',
            {
                method: 'POST',
                body: { kind: 'correction', ...correction },
                headers: mfaHeader(mfaCode),
            },
        ),

    /** Records whether the subscriber acts as a business, and why. Requires the second factor. */
    changeBusinessStatus: (
        http,
        ctx,
        id: string,
        change: SubscriberBusinessStatusInput,
        mfaCode?: string,
    ): Promise<AdminSubscriberCorrected> =>
        requestJsonBody<AdminSubscriberCorrected>(
            http,
            `${subscriberUrl(ctx, id)}/business-status`,
            'The change returned no body',
            { method: 'POST', body: change, headers: mfaHeader(mfaCode) },
        ),

    /**
     * What joining this subscriber — the one with the live tenant — into the
     * earlier one would do (`SC-ADM-027`). Writes nothing. Served only where
     * the manifest announces `subscribers.join`.
     */
    previewJoin: (
        http,
        ctx,
        id: string,
        intoSubscriberId: string,
    ): Promise<AdminSubscriberJoinPreview> =>
        requestJsonBody<AdminSubscriberJoinPreview>(
            http,
            `${subscriberUrl(ctx, id)}/join/preview`,
            'The preview returned no body',
            { method: 'POST', body: { intoSubscriberId } },
        ),

    /**
     * Joins this subscriber into the earlier one, declaring both one legal
     * entity, held to the preview the operator confirmed. Requires the second
     * factor; not undone.
     */
    join: (
        http,
        ctx,
        id: string,
        join: SubscriberJoinInput,
        mfaCode?: string,
    ): Promise<AdminSubscriberJoined> =>
        requestJsonBody<AdminSubscriberJoined>(
            http,
            `${subscriberUrl(ctx, id)}/join`,
            'The join returned no body',
            {
                method: 'POST',
                body: { kind: 'same-entity', ...join },
                headers: mfaHeader(mfaCode),
            },
        ),

    /** Checks the VAT number the subscriber holds again, without changing it. */
    checkVatId: (http, ctx, id: string): Promise<AdminSubscriberCorrected> =>
        requestJsonBody<AdminSubscriberCorrected>(
            http,
            `${subscriberUrl(ctx, id)}/vat-id-check`,
            'The check returned no body',
            { method: 'POST' },
        ),

    /**
     * The subscriber's charges, newest first. Served only where the manifest
     * announces `charges.read`.
     */
    charges: (http, ctx, id: string): Promise<AdminSubscriberAccount> =>
        requestJsonBody<AdminSubscriberAccount>(
            http,
            `${subscriberUrl(ctx, id)}/charges`,
            'The account returned no body',
        ),

    /**
     * The deletions of the subscriber's tenants, those still to begin first,
     * then the begun ones, the most recently begun first — also of a tenant
     * the application no longer has. Served only where the manifest announces
     * `deletions.read`.
     */
    deletions: async (http, ctx, id: string): Promise<AdminSubscriberDeletions['deletions']> => {
        const answer = await requestJsonBody<AdminSubscriberDeletions>(
            http,
            `${subscriberUrl(ctx, id)}/deletions`,
            'The deletions returned no body',
        );
        return answer.deletions;
    },

    /**
     * What the subscriber still keeps once its tenants are gone, why, and
     * every reduction recorded of it. Served beside the deletions, where the
     * manifest announces `deletions.read`.
     */
    shrink: (http, ctx, id: string): Promise<AdminSubscriberShrink> =>
        requestJsonBody<AdminSubscriberShrink>(
            http,
            `${subscriberUrl(ctx, id)}/shrink`,
            'The state of the personal data returned no body',
        ),

    /**
     * The subscriber's credits, the oldest first. Served only where the
     * manifest announces `credits.read`.
     */
    credits: (http, ctx, id: string): Promise<AdminSubscriberCredits> =>
        requestJsonBody<AdminSubscriberCredits>(
            http,
            `${subscriberUrl(ctx, id)}/credits`,
            'The credits returned no body',
        ),

    /**
     * Records a payout made outside the gateway against one of the
     * subscriber's credits, and answers the credits as they stand after it.
     * Requires the second factor; served where the manifest announces
     * `credits.payout`.
     */
    recordPayout: (
        http,
        ctx,
        id: string,
        creditId: string,
        payout: AdminSubscriberPayout,
        mfaCode?: string,
    ): Promise<AdminSubscriberCredits> =>
        requestJsonBody<AdminSubscriberCredits>(
            http,
            `${subscriberUrl(ctx, id)}/credits/${encodeURIComponent(creditId)}/payouts`,
            'The payout returned no body',
            { method: 'POST', body: payout, headers: mfaHeader(mfaCode) },
        ),

    /**
     * The subscriber's invoices with what each still owes, and its cases still
     * open to reconcile. Served only where the manifest announces
     * `payments.read`.
     */
    payments: (http, ctx, id: string): Promise<AdminSubscriberPayments> =>
        requestJsonBody<AdminSubscriberPayments>(
            http,
            `${subscriberUrl(ctx, id)}/payments`,
            'The payments returned no body',
        ),

    /**
     * The subscriber's contracts, the newest first, each with where its
     * confirmation stands. Served only where the manifest announces
     * `contracts.read`.
     */
    contracts: (http, ctx, id: string): Promise<AdminSubscriberContracts> =>
        requestJsonBody<AdminSubscriberContracts>(
            http,
            `${subscriberUrl(ctx, id)}/contracts`,
            'The contracts returned no body',
        ),

    /**
     * One of the subscriber's contracts as it was frozen, with where each line
     * came from, the invoices issued under it and whether its archived
     * confirmation is intact (`SC-ADM-041`). Served where the manifest
     * announces `contracts.read`.
     */
    contract: (
        http,
        ctx,
        id: string,
        contractId: string,
    ): Promise<AdminSubscriberContractDossier> =>
        requestJsonBody<AdminSubscriberContractDossier>(
            http,
            `${subscriberUrl(ctx, id)}/contracts/${encodeURIComponent(contractId)}`,
            'The contract returned no body',
        ),

    /**
     * The archived confirmation of one contract, the file its subscriber was
     * sent. Served where the manifest announces `contracts.read`.
     */
    contractConfirmation: (http, ctx, contractId: string): Promise<DownloadedFile> =>
        requestFile(
            http,
            `${ctx.apiBase}/contracts/${encodeURIComponent(contractId)}/confirmation`,
            'contract-confirmation.pdf',
        ),

    /**
     * The archived document of one invoice, the file it was issued as. Served
     * where the manifest announces `invoices.read`.
     */
    invoiceDocument: (http, ctx, invoiceId: string): Promise<DownloadedFile> =>
        requestFile(http, `${invoiceUrl(ctx, invoiceId)}/document`, 'invoice.pdf'),

    /**
     * One invoice with its lines, each with what its charge stands at and
     * whether a cancellation may correct it. Served where the manifest
     * announces `invoices.cancel`.
     */
    invoice: (http, ctx, invoiceId: string): Promise<AdminInvoice> =>
        requestJsonBody<AdminInvoice>(
            http,
            invoiceUrl(ctx, invoiceId),
            'The invoice returned no body',
        ),

    /**
     * What cancelling the invoice would write — the cancellation invoice, the
     * replacement and where what was paid goes —, computed as the cancellation
     * computes it and refused as it is; nothing is written. Served where the
     * manifest announces `invoices.cancel`.
     */
    previewInvoiceCancellation: (
        http,
        ctx,
        invoiceId: string,
        request: InvoiceCancellationRequest,
    ): Promise<AdminInvoiceCancellationPlan> =>
        requestJsonBody<AdminInvoiceCancellationPlan>(
            http,
            `${invoiceUrl(ctx, invoiceId)}/cancellation/preview`,
            'The cancellation preview returned no body',
            { method: 'POST', body: request },
        ),

    /**
     * Cancels the invoice by a cancellation invoice and its replacement.
     * Requires the second factor; the request carries the preview's digest,
     * and a preview that no longer holds is refused with the new one.
     */
    cancelInvoice: (
        http,
        ctx,
        invoiceId: string,
        request: InvoiceCancellationRequest,
        mfaCode?: string,
    ): Promise<AdminCancelledInvoice> =>
        requestJsonBody<AdminCancelledInvoice>(
            http,
            `${invoiceUrl(ctx, invoiceId)}/cancellation`,
            'The cancellation returned no body',
            { method: 'POST', body: request, headers: mfaHeader(mfaCode) },
        ),

    /**
     * Writes off what the invoice still owes, confirmed against the amount the
     * record showed. Requires the second factor; served where the manifest
     * announces `invoices.write-off`.
     */
    writeOffInvoice: (
        http,
        ctx,
        invoiceId: string,
        request: InvoiceWriteOffRequest,
        mfaCode?: string,
    ): Promise<AdminWrittenOffInvoice> =>
        requestJsonBody<AdminWrittenOffInvoice>(
            http,
            `${invoiceUrl(ctx, invoiceId)}/write-off`,
            'The write-off returned no body',
            { method: 'POST', body: request, headers: mfaHeader(mfaCode) },
        ),

    /**
     * Mails the former customer a new link to pay the invoice by, and answers
     * how long it can be used; every earlier link stays as it is. Served where
     * the manifest announces `invoices.payment-link`.
     */
    sendInvoicePaymentLink: (http, ctx, invoiceId: string): Promise<AdminInvoicePaymentLink> =>
        requestJsonBody<AdminInvoicePaymentLink>(
            http,
            `${invoiceUrl(ctx, invoiceId)}/payment-link`,
            'The payment link returned no body',
            { method: 'POST' },
        ),
});
