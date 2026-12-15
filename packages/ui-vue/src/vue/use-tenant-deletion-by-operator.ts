// The operator deletes a tenant with their own hand, from the tenant's page
// (`SC-ADM-020`, `SC-ADM-061`): offered where the manifest announces it and
// core's rule allows it, opened on the server's preview, and confirmed behind
// the second factor with the kind of reason, the reason and the tenant's name.
//
// What is confirmed is what was shown (`SC-UI-017`): the confirmation names the
// preview's digest, and where the server refuses it because something changed,
// the new preview stands in its place. What the operator entered outlives every
// refusal, because a state that moved on is no reason to write it again; it is
// gone once the dialog is opened anew.
//
// `confirm` is the confirm dialog's action: it rejects on a failure, so the
// dialog keeps what is on screen and shows why, and resolves `null` where
// nothing was done and the dialog says so itself — the second factor not given,
// or a tenant that cannot be deleted any more, whose refusal is then the
// preview.

import { computed, reactive, readonly, ref, watch, type ComputedRef, type Ref } from 'vue';
import {
    TENANT_DELETE_NOW_CAPABILITY,
    type AdminManifest,
    type AdminTenantDeletion,
    type AdminTenantDeletionBegun,
    type AdminTenantDeletionPreview,
    type OperatorDeletionCategory,
} from '@saasicat/core';

import { formatMessage } from '../client/i18n/format.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import {
    chosenDeletionCategory,
    emptyTenantDeletionDraft,
    operatorDeletionOffer,
    standsAfterRefusal,
    tenantDeletionConfirmationOf,
    type OperatorDeletionOffer,
    type TenantDeletionDraft,
} from '../client/tenant-deletion-by-operator.js';
import { report } from './report.js';
import type { UiNotify } from './ui-notify.js';
import { useAsyncData, type AsyncData } from './use-async-data.js';
import type { MfaOutcome, MfaPrompt } from './use-mfa-prompt.js';
import { useSaMessages } from './use-super-admin-i18n.js';

/** The operations the operator's deletion calls, already bound to the shell's client. */
export type TenantDeletionByOperatorResource = Pick<
    Bound<(typeof tenantsResource)['ops']>,
    'previewDeletion' | 'deleteNow'
>;

export interface TenantDeletionByOperatorPorts {
    notify: UiNotify;
    /** The page's second-factor prompt; the deletion asks it for a code. */
    mfa: Pick<MfaPrompt, 'run' | 'close'>;
    /** Reads again where the deletion stands: the server has just said it stands otherwise. */
    reread: () => void;
    /** Reads the page again: the tenant is closed, and its deletion begun. */
    onBegun: () => void;
}

export interface TenantDeletionByOperator {
    /** How the tenant on the page can be deleted now, or `null` where it cannot. */
    readonly offer: ComputedRef<OperatorDeletionOffer | null>;
    readonly shown: Readonly<Ref<boolean>>;
    /** How the deletion on screen is meant: as it was offered, until its preview says. */
    readonly kind: ComputedRef<OperatorDeletionOffer>;
    /** What the deletion would do, or why it is refused; `null` while it is read. */
    readonly preview: AsyncData<AdminTenantDeletionPreview | null>;
    /** What the operator has entered so far; written by `enter`. */
    readonly draft: Readonly<TenantDeletionDraft>;
    /** The kind of reason that counts (`chosenDeletionCategory`). */
    readonly category: ComputedRef<OperatorDeletionCategory | null>;
    /** Whether everything is given but the tenant's name, which the dialog compares. */
    readonly complete: ComputedRef<boolean>;
    open: () => void;
    close: () => void;
    enter: (part: Partial<TenantDeletionDraft>) => void;
    /** Reads the preview again, what was entered kept. */
    again: () => Promise<void>;
    /** Begins the deletion as shown, with the tenant's name as typed. */
    confirm: (typedName: string) => Promise<AdminTenantDeletionBegun | null>;
}

export function useTenantDeletionByOperator(
    slug: Ref<string>,
    manifest: Ref<AdminManifest | null>,
    deletion: Ref<AdminTenantDeletion | null>,
    tenants: TenantDeletionByOperatorResource,
    ports: TenantDeletionByOperatorPorts,
): TenantDeletionByOperator {
    const msg = useSaMessages('tenants');
    const shell = useSaMessages('shell');

    const offer = computed(() =>
        manifest.value?.capabilities?.[TENANT_DELETE_NOW_CAPABILITY] === true
            ? operatorDeletionOffer(deletion.value)
            : null,
    );

    const shown = ref(false);
    const openedAs = ref<OperatorDeletionOffer>('early');
    // Each opening of the dialog; what a confirmation of an earlier one is
    // refused with says nothing of the one on screen.
    let opening = 0;

    // A refusal says where the deletion stands is not what the page shows.
    const preview = useAsyncData(
        async (): Promise<AdminTenantDeletionPreview | null> => {
            const answer = await tenants.previewDeletion(slug.value);
            if (answer.refusal) ports.reread();
            return answer;
        },
        { initial: null, immediate: false },
    );
    const draft = reactive(emptyTenantDeletionDraft());
    const category = computed(() => chosenDeletionCategory(draft, preview.data.value));
    const complete = computed(
        () => tenantDeletionConfirmationOf(draft, preview.data.value, '') !== null,
    );
    const kind = computed((): OperatorDeletionOffer => {
        if (!preview.data.value) return openedAs.value;
        return preview.data.value.dayHasCome ? 'held' : 'early';
    });

    function enter(part: Partial<TenantDeletionDraft>): void {
        Object.assign(draft, part);
    }

    async function again(): Promise<void> {
        preview.data.value = null;
        await preview.reload();
    }

    function open(): void {
        if (!offer.value) return;
        opening += 1;
        openedAs.value = offer.value;
        enter(emptyTenantDeletionDraft());
        shown.value = true;
        void again();
    }

    function close(): void {
        shown.value = false;
    }

    // The question is about the tenant it was opened for, and so is the second
    // factor asked for it.
    watch(slug, () => {
        if (!shown.value) return;
        close();
        ports.mfa.close();
    });

    /**
     * Puts what stands now in place of what was confirmed; answers whether that
     * is a refusal, which the dialog then shows instead of the form.
     */
    function replaceAfter(err: unknown, confirmed: AdminTenantDeletionPreview): boolean {
        const stands = standsAfterRefusal(err, confirmed);
        if (!stands) return false;
        preview.data.value = stands;
        return stands.refusal !== null;
    }

    async function confirm(typedName: string): Promise<AdminTenantDeletionBegun | null> {
        const confirmedIn = opening;
        const ofSlug = slug.value;
        const confirmed = preview.data.value;
        const confirmation = tenantDeletionConfirmationOf(draft, confirmed, typedName);
        if (!confirmed || !confirmation) return null;
        const words = msg.value.detail.deletion.byOperator;
        const { name } = confirmed.tenant;
        let outcome: MfaOutcome<AdminTenantDeletionBegun>;
        try {
            outcome = await ports.mfa.run(
                formatMessage(words.mfa, { name }),
                shell.value.mfa.invalidCode,
                (code) => tenants.deleteNow(ofSlug, confirmation, code),
            );
        } catch (err) {
            if (confirmedIn === opening && shown.value) {
                ports.reread();
                if (replaceAfter(err, confirmed)) return null;
            }
            throw err;
        }
        if (!outcome.done) return null;
        report(() => ports.notify('positive', formatMessage(words.begun, { name })));
        if (confirmedIn === opening) close();
        ports.onBegun();
        return outcome.value;
    }

    return {
        offer,
        shown: readonly(shown),
        kind,
        preview,
        draft,
        category,
        complete,
        open,
        close,
        enter,
        again,
        confirm,
    };
}
