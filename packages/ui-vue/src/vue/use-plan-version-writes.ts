import { ref, type Ref } from 'vue';
import type {
    PlanRow,
    PlanVersionRow,
    StrictModeWarning,
    UpdatePlanVersionDraftData,
} from '@saasicat/core';

import { toAdminError } from '../client/admin-error.js';
import { formatMessage } from '../client/i18n/format.js';
import { strictModeWarningsIn } from '../client/strict-mode-hints.js';
import type { PlanDraftEditing, PlanDraftForm, PlanWizardState } from './plan-wizard.js';
import type { UiNotify } from './ui-notify.js';
import type { MfaPrompt } from './use-mfa-prompt.js';
import type { UsePlanVersionsResult } from './use-plans.js';
import { useAdminErrorText, useSaMessages } from './use-super-admin-i18n.js';

/** The two words the server asks for before it publishes. */
export interface PublishConsent {
    forceRegressive: boolean;
    allowZeroPrice: boolean;
}

export interface PlanVersionWritesOptions {
    /** The plan that is open. */
    plan: Readonly<Ref<PlanRow | null>>;
    /** What can be done with its versions, or `null` while none is open. */
    operations: Readonly<Ref<UsePlanVersionsResult | null>>;
    /** Its versions, as they were last read. */
    versions: Readonly<Ref<PlanVersionRow[]>>;
    /** Reads the versions of a plan again. */
    reload: (plan: PlanRow) => Promise<unknown>;
    wizard: PlanWizardState;
    mfa: MfaPrompt;
    notify: UiNotify;
    /** A version of the plan was written. */
    written: (plan: PlanRow) => void;
    /** Whether the operator still looks at a version of the plan in the wizard. */
    isShown: (plan: PlanRow) => boolean;
}

/** The plan a write is about. Another one may be open by the time it is answered. */
interface PlanOfTheWrite {
    row: PlanRow;
    operations: UsePlanVersionsResult;
}

export interface PlanVersionWrites {
    saving: Ref<boolean>;
    publishing: Ref<boolean>;
    /** Why the last write of the wizard did not go through as asked, or `null`. */
    refusal: Ref<string | null>;
    /** What the check of the version found, where that is what refused it. */
    findings: Ref<StrictModeWarning[]>;
    /** Another draft is opened: nothing said about the one before holds. */
    forget: () => void;
    /** Stores the wizard's form; whether it is done with. */
    save: (form: PlanDraftForm, editingId: string | null) => Promise<boolean>;
    /** Stores the wizard's form and publishes it; whether it was published. */
    saveAndPublish: (
        form: PlanDraftForm,
        editingId: string | null,
        consent: PublishConsent,
    ) => Promise<boolean>;
    /** Publishes what is stored, behind the second factor. Rejects with the refusal. */
    publish: (version: PlanVersionRow, consent: PublishConsent) => Promise<boolean>;
}

const NOT_FOUND = 404;

/** What of the form is stored; the server numbers the version itself. */
function entriesOf(form: PlanDraftForm): Required<UpdatePlanVersionDraftData> {
    return {
        features: [...form.features],
        bundles: [...form.bundles],
        quotas: { ...form.quotas },
        monthlyNet: form.monthlyNet,
        yearlyNet: form.yearlyNet,
        marketed: form.marketed,
        changeNote: form.changeNote,
        validFrom: form.validFrom,
        validUntil: form.validUntil,
    };
}

/**
 * What the plans page writes about a version: the wizard's form as a draft, and
 * a version that is published.
 *
 * The server publishes the draft it has, so the form is always stored first.
 * Somebody else may have published or discarded that draft since it was opened;
 * then nothing is published, and the operator reads what became of it.
 */
export function usePlanVersionWrites({
    plan,
    operations,
    versions,
    reload,
    wizard,
    mfa,
    notify,
    written,
    isShown,
}: PlanVersionWritesOptions): PlanVersionWrites {
    const msg = useSaMessages('plans');
    const shell = useSaMessages('shell');
    const errorText = useAdminErrorText();

    const saving = ref(false);
    const publishing = ref(false);
    const refusal = ref<string | null>(null);
    const findings = ref<StrictModeWarning[]>([]);

    function forget(): void {
        refusal.value = null;
        findings.value = [];
    }

    function planOfTheWrite(): PlanOfTheWrite | null {
        if (!plan.value || !operations.value) return null;
        return { row: plan.value, operations: operations.value };
    }

    /** Says it beside the form, or aloud where the operator has left it. */
    function refuse({ row }: PlanOfTheWrite, reason: string, err?: unknown): void {
        if (!isShown(row)) {
            const { refusedElsewhere } = msg.value.page;
            notify('negative', formatMessage(refusedElsewhere, { plan: row.label, reason }));
            return;
        }
        refusal.value = reason;
        findings.value = strictModeWarningsIn(err);
    }

    /** The wizard goes on as `next`, unless another draft was opened meanwhile. */
    function follow(before: PlanDraftEditing | null, next: Partial<PlanDraftEditing>): void {
        if (before && wizard.editing.value === before) {
            wizard.editing.value = { ...before, ...next };
        }
    }

    /**
     * Stores the form. Answers the version, or `null` where the draft is gone
     * or on sale by now, which is said.
     */
    async function store(
        of: PlanOfTheWrite,
        form: PlanDraftForm,
        editingId: string | null,
    ): Promise<PlanVersionRow | null> {
        const inTheWizard = wizard.editing.value;
        if (editingId === null) {
            const { planVersion } = await of.operations.createDraft(entriesOf(form));
            const { id, version } = planVersion;
            // The draft exists from here on, whatever becomes of publishing it:
            // a second attempt changes it, since creating another is refused.
            follow(inTheWizard, { editingId: id, initialForm: { ...form, version } });
            await reload(of.row);
            return planVersion;
        }
        const wasDraft = versions.value.some(
            ({ id, publishedAt }) => id === editingId && publishedAt === null,
        );
        try {
            const { planVersion } = await of.operations.updateDraft(editingId, entriesOf(form));
            await reload(of.row);
            if (!wasDraft || planVersion.publishedAt === null) return planVersion;
            // Until its first day a published version still takes what is stored in it.
            refuse(of, msg.value.page.publishedMeanwhileAndStored);
            return null;
        } catch (err) {
            if (toAdminError(err).status !== NOT_FOUND) throw err;
            follow(inTheWizard, { editingId: null });
            await reload(of.row);
            refuse(of, msg.value.page.discardedMeanwhileKept);
            return null;
        }
    }

    async function publishOf(
        of: PlanOfTheWrite,
        { id, version }: PlanVersionRow,
        consent: PublishConsent,
    ): Promise<boolean> {
        const { planKey } = of.row;
        const outcome = await mfa.run(
            formatMessage(msg.value.page.mfaPublish, { planKey, version }),
            shell.value.mfa.invalidCode,
            (code) => of.operations.publish(id, { ...consent }, code),
        );
        if (!outcome.done) return false;
        await reload(of.row);
        written(of.row);
        notify('positive', formatMessage(msg.value.page.toastPlanPublished, { planKey, version }));
        return true;
    }

    async function publish(version: PlanVersionRow, consent: PublishConsent): Promise<boolean> {
        const of = planOfTheWrite();
        return of !== null && (await publishOf(of, version, consent));
    }

    /** Runs one write of the wizard, and none beside it. */
    async function alone(
        busy: Ref<boolean>,
        write: (of: PlanOfTheWrite) => Promise<boolean>,
    ): Promise<boolean> {
        const of = planOfTheWrite();
        if (!of || saving.value || publishing.value) return false;
        busy.value = true;
        forget();
        try {
            return await write(of);
        } catch (err) {
            refuse(of, errorText(err), err);
            return false;
        } finally {
            busy.value = false;
        }
    }

    return {
        saving,
        publishing,
        refusal,
        findings,
        forget,
        publish,
        save: (form, editingId) =>
            alone(saving, async (of) => {
                const stored = await store(of, form, editingId);
                if (!stored) return false;
                written(of.row);
                const { toastDraftSaved, toastVersionSaved } = msg.value.page;
                notify(
                    'positive',
                    formatMessage(
                        stored.publishedAt === null ? toastDraftSaved : toastVersionSaved,
                        { version: stored.version, planKey: of.row.planKey },
                    ),
                );
                return true;
            }),
        saveAndPublish: (form, editingId, consent) =>
            alone(publishing, async (of) => {
                const stored = await store(of, form, editingId);
                if (!stored) return false;
                if (stored.version !== form.version) {
                    // What was confirmed is a comparison with a version that is no longer the
                    // one before: the review shows the new one, and asks again.
                    const { planKey } = of.row;
                    const { version } = stored;
                    const { numberedMeanwhile } = msg.value.page;
                    refuse(of, formatMessage(numberedMeanwhile, { planKey, version }));
                    return false;
                }
                return publishOf(of, stored, consent);
            }),
    };
}
