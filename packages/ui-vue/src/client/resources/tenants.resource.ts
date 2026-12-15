// The tenant list, one tenant, the two states an operator can put it in, and
// who the tenant's contracts are concluded with.
//
// The request pages; the controller does not. `AdminResourcesPort.listTenants`
// takes `status`/`plan`/`search` and answers with a bare array — no `page`, no
// `total` — while the paginated `TenantPort.list` no controller exposes returns
// `Paginated<TenantDto>`. So `page` and `pageSize` go out on every request and
// today nothing on the far side reads them. That is exactly what `useApiList`
// has been sending, and reproducing it is the point: what the server does with
// the parameters is the server's to change, and a descriptor that quietly sent
// less would be a different request wearing the same name.
//
// `detail`, `suspend` and `reactivate` mirror `createAdminResourceClient`,
// which is what `TenantDetailPage` receives them through today. Slugs are
// encoded on the way into the path there, so they are encoded here. The
// subscriber's account, invoices, contracts and corrections are in
// `subscribers.resource.ts`: they belong to the subscriber, whose record
// outlives the tenant — and so do the deletions of its tenants, of which the
// tenant's page reads only its own.

import {
    SUBSCRIBER_ATTENTION_PAGE_SIZE,
    type AdminSubscriberAttention,
    type AdminTenantDeletion,
    type AdminTenantDeletionBegun,
    type AdminTenantDeletionPreview,
    type AdminTenantDetailEntry,
    type AdminTenantSubscriber,
    type TenantDto,
    type TenantListFilter,
} from '@saasicat/core';

import { mfaHeader } from '../mfa-header.js';
import type { TenantDeletionConfirmation } from '../tenant-deletion-by-operator.js';
import { defineResource, type ResourceContext } from './define-resource.js';
import { defineListOp, type ListFilterOf } from './list-resource.js';
import { requestJson, requestJsonBody } from './resource-request.js';

/** What the tenants list can be narrowed by. The page number is not a filter. */
export type TenantsListFilter = ListFilterOf<TenantListFilter>;

function tenantsUrl(ctx: ResourceContext): string {
    return `${ctx.apiBase}/tenants`;
}

function tenantUrl(ctx: ResourceContext, slug: string): string {
    return `${tenantsUrl(ctx)}/${encodeURIComponent(slug)}`;
}

/** The tenant ids in pages the server takes, each named once. */
function attentionPages(tenantIds: readonly string[]): string[][] {
    const unique = [...new Set(tenantIds)];
    const pages: string[][] = [];
    for (let start = 0; start < unique.length; start += SUBSCRIBER_ATTENTION_PAGE_SIZE) {
        pages.push(unique.slice(start, start + SUBSCRIBER_ATTENTION_PAGE_SIZE));
    }
    return pages;
}

export const tenantsResource = defineResource('tenants', {
    list: defineListOp<TenantDto, TenantsListFilter>((ctx) => tenantsUrl(ctx)),

    detail: async (http, ctx, slug: string): Promise<AdminTenantDetailEntry | null> =>
        requestJson<AdminTenantDetailEntry>(http, tenantUrl(ctx, slug)),

    /**
     * Suspends a tenant. The reason is recorded on the audit trail, so it is a
     * required argument rather than an option with a default. Suspending and
     * reactivating both require the second factor.
     */
    suspend: async (http, ctx, slug: string, reason: string, mfaCode?: string): Promise<void> => {
        await requestJson(http, `${tenantUrl(ctx, slug)}/suspend`, {
            method: 'POST',
            body: { reason },
            headers: mfaHeader(mfaCode),
        });
    },

    reactivate: async (http, ctx, slug: string, mfaCode?: string): Promise<void> => {
        await requestJson(http, `${tenantUrl(ctx, slug)}/reactivate`, {
            method: 'POST',
            headers: mfaHeader(mfaCode),
        });
    },

    /**
     * The tenant's subscriber and what holds its next contract back — the card
     * on the tenant's page that leads into its record. Served only where the
     * manifest announces `subscribers.read`.
     */
    subscriber: async (http, ctx, slug: string): Promise<AdminTenantSubscriber> =>
        requestJsonBody<AdminTenantSubscriber>(
            http,
            `${tenantUrl(ctx, slug)}/subscriber`,
            'The subscriber returned no body',
        ),

    /**
     * Where the tenant's deletion stands, and the record of it once begun;
     * `null` where no deletion is to come. Refused with `TENANT_NOT_FOUND` for
     * a tenant the application does not have. Served only where the manifest
     * announces `deletions.read`.
     */
    deletion: async (http, ctx, slug: string): Promise<AdminTenantDeletion | null> => {
        const answer = await requestJsonBody<{ deletion: AdminTenantDeletion | null }>(
            http,
            `${tenantUrl(ctx, slug)}/deletion`,
            'The deletion returned no body',
        );
        return answer.deletion;
    },

    /**
     * What deleting the tenant with the operator's own hand would do, or why it
     * cannot be deleted so now (`SC-ADM-020`). Writes nothing. Served, with
     * `deleteNow`, only where the manifest announces `deletions.deleteNow`.
     */
    previewDeletion: async (http, ctx, slug: string): Promise<AdminTenantDeletionPreview> =>
        requestJsonBody<AdminTenantDeletionPreview>(
            http,
            `${tenantUrl(ctx, slug)}/deletion/preview`,
            'The preview of the deletion returned no body',
            { method: 'POST' },
        ),

    /**
     * Begins the deletion the operator confirmed, with the second factor: the
     * tenant is closed for everybody at once and the next run erases its data.
     * Refused with the new preview where what they were shown has changed.
     */
    deleteNow: async (
        http,
        ctx,
        slug: string,
        confirmation: TenantDeletionConfirmation,
        mfaCode?: string,
    ): Promise<AdminTenantDeletionBegun> =>
        requestJsonBody<AdminTenantDeletionBegun>(
            http,
            `${tenantUrl(ctx, slug)}/deletion`,
            'The deletion returned no body',
            { method: 'POST', body: confirmation, headers: mfaHeader(mfaCode) },
        ),

    /**
     * Which of these tenants hold their subscriber back from its next
     * contract, and why. Asked in pages the server takes; served only where
     * the manifest announces `subscribers.attention`.
     */
    subscriberAttention: async (
        http,
        ctx,
        tenantIds: readonly string[],
    ): Promise<AdminSubscriberAttention[]> => {
        const answers = await Promise.all(
            attentionPages(tenantIds).map(async (page) => {
                const query = new URLSearchParams(page.map((id) => ['tenantId', id]));
                const answer = await requestJsonBody<{ attention: AdminSubscriberAttention[] }>(
                    http,
                    `${ctx.apiBase}/subscribers/attention?${query.toString()}`,
                    'The attention returned no body',
                );
                return answer.attention;
            }),
        );
        return answers.flat();
    },
});
