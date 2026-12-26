// useBulkPublish — bulk-publish modal orchestration.
//
// SuperAdmin selects N drafts, enters a shared `changeNote` and triggers the
// publish. The publish endpoint puts the stored draft on sale and reads no
// note from the request, so the note is stored on each draft first, at its
// `draftEndpoints` URL. The platform composable runs the publishes **in
// parallel** and tracks the status per draft (pending/publishing/published/
// failed) — the modal renders a live table with a progress bar per item.
//
// What the platform does NOT do: TOTP code entry + setting the MFA header.
// The consumer shell (Quasar modal or similar) does that and passes the
// `mfaCode` parameter through.

import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { formatMessage } from '../client/i18n/format.js';
import { sendJson } from '../client/http-json.js';
import { mfaHeader } from '../client/mfa-header.js';
import { defaultHttpClient, type HttpClient } from '../client/types.js';
import { useAdminErrorText, useSaMessages } from './use-super-admin-i18n.js';

export type BulkItemKind = 'plan';

export type BulkItemStatus = 'pending' | 'publishing' | 'published' | 'failed';

export interface BulkPublishItem {
    /** Composite ID: `<kind>:<draftId>`. Unique within the bulk set. */
    key: string;
    kind: BulkItemKind;
    draftId: string;
    /** Display label in the modal (e.g. "STANDARD v3"). */
    label: string;
    status: BulkItemStatus;
    error?: string;
    /** Server response when status='published'. */
    result?: unknown;
}

export interface UseBulkPublishOptions {
    /**
     * Endpoint mapping per kind. **Required** — the platform does not know
     * the app's globalPrefix (e.g. `/api/admin/...` or
     * `/api/v1/admin/...`), so consumers supply the full URL per kind.
     */
    endpoints: Record<BulkItemKind, (draftId: string) => string>;
    /**
     * Where a draft is stored, per kind (`PATCH /admin/catalog/plan-versions/:id`).
     * The change note goes onto the draft there before it is published. Without
     * it the note only travels with the publish request, which the platform's
     * endpoint does not read: the version is then published with the note its
     * draft had, or with none.
     */
    draftEndpoints?: Record<BulkItemKind, (draftId: string) => string>;
    http?: HttpClient;
}

export interface UseBulkPublishResult {
    items: Ref<BulkPublishItem[]>;
    /** Fraction of items already completed (0..1). */
    progress: ComputedRef<number>;
    /** Returns `true` once all items are either `published` or `failed`. */
    done: ComputedRef<boolean>;
    /** Number of successful publishes. */
    successCount: ComputedRef<number>;
    /** Number of failed publishes. */
    failureCount: ComputedRef<number>;
    /** Resets the bulk set — e.g. after modal open. */
    setItems: (items: Array<Omit<BulkPublishItem, 'status'>>) => void;
    /**
     * Publishes every draft that is not published yet, so a second call sends
     * only those that failed. `changeNote` is required: without one nothing is
     * sent, and each of them says so under its label. `mfaCode` is optional and
     * is sent in the `X-Mfa-Code` header when present.
     */
    run: (input: { changeNote: string; mfaCode?: string }) => Promise<void>;
}

export function useBulkPublish(options: UseBulkPublishOptions): UseBulkPublishResult {
    const msg = useSaMessages('planVersions');
    if (!options?.endpoints) {
        throw new Error(
            'useBulkPublish: `endpoints` is required (mapping plan → URL builder). ' +
                'The platform has no default because apps use different ' +
                'globalPrefix conventions.',
        );
    }
    const http = options.http ?? defaultHttpClient();
    const { endpoints, draftEndpoints } = options;
    const errorText = useAdminErrorText();
    const items = ref<BulkPublishItem[]>([]) as Ref<BulkPublishItem[]>;

    const successCount = computed(() => items.value.filter((i) => i.status === 'published').length);
    const failureCount = computed(() => items.value.filter((i) => i.status === 'failed').length);
    const progress = computed(() => {
        if (items.value.length === 0) return 0;
        const done = successCount.value + failureCount.value;
        return done / items.value.length;
    });
    const done = computed(
        () =>
            items.value.length > 0 &&
            items.value.every((i) => i.status === 'published' || i.status === 'failed'),
    );

    function setItems(next: Array<Omit<BulkPublishItem, 'status'>>): void {
        items.value = next.map((i) => ({ ...i, status: 'pending' as BulkItemStatus }));
    }

    async function publishOne(
        item: BulkPublishItem,
        body: { changeNote: string },
        mfaCode?: string,
    ): Promise<void> {
        const withCode: HttpClient = (url, init) =>
            http(url, { ...init, headers: { ...init?.headers, ...mfaHeader(mfaCode) } });
        item.status = 'publishing';
        item.error = undefined;
        item.result = undefined;
        try {
            if (draftEndpoints) {
                await sendJson(http, 'PATCH', draftEndpoints[item.kind](item.draftId), body);
            }
            item.result = await sendJson(
                withCode,
                'POST',
                endpoints[item.kind](item.draftId),
                body,
            );
            item.status = 'published';
        } catch (err) {
            item.error = errorText(err);
            item.status = 'failed';
        }
    }

    async function run(input: { changeNote: string; mfaCode?: string }): Promise<void> {
        const note = input.changeNote.trim();
        // A version on sale takes no other note, and one on its way is not sent twice.
        const open = items.value.filter(
            ({ status }) => status === 'pending' || status === 'failed',
        );
        if (note.length === 0) {
            for (const item of open) {
                item.status = 'failed';
                item.error = formatMessage(msg.value.bulkPublish.changeNoteRequired, {
                    version: item.label,
                });
            }
            return;
        }
        // Parallel publishes — the server enforces an optimistic lock per draft.
        await Promise.all(
            open.map((item) => publishOne(item, { changeNote: note }, input.mfaCode)),
        );
    }

    return {
        items,
        progress,
        done,
        successCount,
        failureCount,
        setItems,
        run,
    };
}
