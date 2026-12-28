import { ref, type Ref } from 'vue';
import type { PlanRow, PlanVersionRow } from '@saasicat/core';

import { versionChangesIn } from '../client/version-changes.js';
import type { PlanVersionWrites, PublishConsent } from './use-plan-version-writes.js';
import { useAdminErrorText, useSaMessages } from './use-super-admin-i18n.js';

export interface PlanPublishDialogOptions {
    /** The plan that is open. */
    plan: Readonly<Ref<PlanRow | null>>;
    /** The versions of the open plan, as they were last read. */
    versions: Readonly<Ref<PlanVersionRow[]>>;
    /** Reads them again; answers why it could not, or `null`. */
    reload: (plan: PlanRow) => Promise<Error | null>;
    writes: PlanVersionWrites;
}

export interface PlanPublishDialog {
    open: Ref<boolean>;
    /** The draft as it is stored; nothing else is published. */
    target: Ref<PlanVersionRow | null>;
    consent: Ref<PublishConsent>;
    /** Why the server did not publish it, or `null`. */
    refusal: Ref<unknown>;
    /** Why the dialog was not opened, or `null`. */
    hindrance: Ref<string | null>;
    ask: (version: PlanVersionRow) => Promise<void>;
    confirm: () => Promise<void>;
}

/**
 * Asks for the word that puts a plan's version on sale, on exactly what is
 * stored: the draft is read again first, because somebody else may have
 * changed, published or discarded it since the page was opened.
 */
export function usePlanPublishDialog({
    plan,
    versions,
    reload,
    writes,
}: PlanPublishDialogOptions): PlanPublishDialog {
    const msg = useSaMessages('plans');
    const errorText = useAdminErrorText();

    const open = ref(false);
    const target = ref<PlanVersionRow | null>(null);
    const consent = ref<PublishConsent>({ forceRegressive: false, allowZeroPrice: false });
    const refusal = ref<unknown>(null);
    const hindrance = ref<string | null>(null);
    let reading = false;

    async function ask({ id }: PlanVersionRow): Promise<void> {
        const asked = plan.value;
        if (!asked || reading || open.value) return;
        reading = true;
        hindrance.value = null;
        const unreadable = await reload(asked);
        reading = false;
        // Another plan was opened, or none is any more: this was not asked about it.
        if (plan.value?.id !== asked.id) return;
        if (unreadable) {
            hindrance.value = errorText(unreadable);
            return;
        }
        const draft = versions.value.find((version) => version.id === id);
        if (draft?.publishedAt !== null) {
            const { publishedMeanwhile, discardedMeanwhile } = msg.value.page;
            hindrance.value = draft ? publishedMeanwhile : discardedMeanwhile;
            return;
        }
        target.value = draft;
        consent.value = { forceRegressive: false, allowZeroPrice: false };
        refusal.value = null;
        open.value = true;
    }

    /**
     * What the server named as changed it found in the draft it has, so what the
     * dialog says of the draft is read again. Where it cannot be read, the page
     * says so, and the refusal stands beside what was read before.
     */
    async function readTargetAgain(): Promise<void> {
        const asked = plan.value;
        const id = target.value?.id;
        if (!asked || (await reload(asked)) || plan.value?.id !== asked.id) return;
        target.value = versions.value.find((version) => version.id === id) ?? target.value;
    }

    async function confirm(): Promise<void> {
        if (!target.value || writes.publishing.value) return;
        writes.publishing.value = true;
        refusal.value = null;
        try {
            if (await writes.publish(target.value, consent.value)) open.value = false;
        } catch (err) {
            if (versionChangesIn(err).length > 0) await readTargetAgain();
            refusal.value = err;
        } finally {
            writes.publishing.value = false;
        }
    }

    return { open, target, consent, refusal, hindrance, ask, confirm };
}
