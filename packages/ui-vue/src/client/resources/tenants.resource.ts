// The tenant list, one tenant, the two states an operator can put it in, who
// the tenant's contracts are concluded with, and what the lists mark.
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
    type AdminChangeNotMade,
    type AdminChangesNotMade,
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

/**
 * How many tenants one question names. The server takes up to
 * `SUBSCRIBER_ATTENTION_PAGE_SIZE`, but the ids travel in the address, and a
 * proxy bounds that: nginx answers a request line above 8 KB with 414 unless
 * it is configured otherwise. A hundred UUIDs stay well below it, two hundred
 * do not.
 */
const TENANTS_PER_QUESTION = 100;

/**
 * Asks `url` about the tenants, each named once, in as many questions as their
 * number takes: one after the other, because a list may hold every tenant of
 * the installation, and each question reads the database.
 */
async function askAboutTenants<TAnswer>(
    http: Parameters<typeof requestJsonBody>[0],
    url: string,
    tenantIds: readonly string[],
    withoutBody: string,
): Promise<TAnswer[]> {
    const unique = [...new Set(tenantIds)];
    const answers: TAnswer[] = [];
    for (let start = 0; start < unique.length; start += TENANTS_PER_QUESTION) {
        const named = unique.slice(start, start + TENANTS_PER_QUESTION);
        const query = new URLSearchParams(named.map((id) => ['tenantId', id]));
        answers.push(
            await requestJsonBody<TAnswer>(http, `${url}?${query.toString()}`, withoutBody),
        );
    }
    return answers;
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
     * Which changes of the tenant's plan are due and were not made, the one due
     * longest first. Refused with `TENANT_NOT_FOUND` for a tenant the
     * application does not have. Served only where the manifest announces
     * `subscriptions.changesNotMade`.
     */
    changesNotMade: async (http, ctx, slug: string): Promise<readonly AdminChangeNotMade[]> => {
        const answer = await requestJsonBody<AdminChangesNotMade>(
            http,
            `${tenantUrl(ctx, slug)}/changes-not-made`,
            'The changes that were not made returned no body',
        );
        return answer.changesNotMade;
    },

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
     * contract, and why. Asked in parts where they are many; served only
     * where the manifest announces `subscribers.attention`.
     */
    subscriberAttention: async (
        http,
        ctx,
        tenantIds: readonly string[],
    ): Promise<AdminSubscriberAttention[]> => {
        const answers = await askAboutTenants<{ attention: AdminSubscriberAttention[] }>(
            http,
            `${ctx.apiBase}/subscribers/attention`,
            tenantIds,
            'The attention returned no body',
        );
        return answers.flatMap(({ attention }) => attention);
    },

    /**
     * Those of these tenants whose subscription is paid for and under no
     * contract, so that nobody charges it. Asked in parts where they are many;
     * served only where the manifest announces `subscriptions.withoutContract`.
     */
    withoutContract: async (http, ctx, tenantIds: readonly string[]): Promise<string[]> => {
        const answers = await askAboutTenants<{ tenantIds: string[] }>(
            http,
            `${ctx.apiBase}/subscriptions/without-contract`,
            tenantIds,
            'The subscriptions without a contract returned no body',
        );
        return answers.flatMap((answer) => answer.tenantIds);
    },
});
