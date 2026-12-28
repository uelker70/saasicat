<template>
    <AdminDialog
        v-model="open"
        :title="msg.publishDialog.title"
        :subtitle="`${msg.publishDialog.bundleLabel} ${draft.label} (${bundleKey}) · v${draft.version}`"
        size="md"
        persistent
    >
        <div class="bvpd">
            <StrictModeHints :warnings="warnings" :labels="hintLabels" />

            <div class="bvpd__facts">
                <KvBlock
                    v-for="fact in facts"
                    :key="fact.label"
                    :class="{ 'bvpd__fact--wide': fact.wide }"
                    :label="fact.label"
                    :value="fact.value"
                    :note="fact.note"
                />
            </div>

            <AdminBanner v-if="givesNothing" tone="warning">
                {{ msg.publishDialog.noContent }}
            </AdminBanner>

            <div v-if="namesZeroPrice">
                <q-toggle
                    v-model="allowZeroPrice"
                    dense
                    :label="msg.publishDialog.allowZeroPrice"
                />
                <p class="bvpd__hint">{{ msg.publishDialog.allowZeroPriceHint }}</p>
            </div>

            <section v-if="previous" class="bvpd__changes">
                <h3 class="bvpd__label">
                    {{ msg.publishDialog.changesVs }} v{{ previous.version }}
                </h3>
                <AdminBanner v-if="diff.changes.length === 0" tone="info">
                    {{ msg.publishDialog.noChanges }}
                </AdminBanner>
                <VersionDiffPreview
                    v-else
                    :changes="diff.changes"
                    :field-labels="quotaFieldLabels"
                    :value-labels="featureLabels"
                />
            </section>
            <p v-else class="bvpd__hint">{{ msg.publishDialog.noPrevious }}</p>

            <AdminBanner
                v-if="!diff.nonRegressive"
                tone="negative"
                :title="msg.publishDialog.regressionTitle"
            >
                {{ msg.publishDialog.regressionBody }}
                <div class="bvpd__confirm">
                    <q-toggle
                        v-model="forceRegressive"
                        dense
                        :label="msg.publishDialog.forceRegressive"
                        color="negative"
                    />
                </div>
            </AdminBanner>
        </div>

        <template #footer>
            <AdminErrorBanner :error="refusal" />
            <div class="sa-dialog__actions">
                <q-btn
                    flat
                    no-caps
                    :label="common.cancel"
                    :disable="submitting"
                    @click="open = false"
                />
                <q-btn
                    unelevated
                    no-caps
                    :color="diff.nonRegressive ? 'positive' : 'negative'"
                    :label="
                        diff.nonRegressive
                            ? msg.publishDialog.confirm
                            : msg.publishDialog.confirmRegressive
                    "
                    :loading="submitting"
                    :disable="!canSubmit"
                    @click="onSubmit"
                />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type {
    BundlePricingOverride,
    BundleVersionMutationResult,
    BundleVersionRow,
    StrictModeWarning,
    VersionChange,
} from '@saasicat/core';

import { formatDay, formatMessage } from '../../client/i18n/format.js';
import { formatStoredDay, lastDayBefore, storedDayOf } from '../../client/installation-day.js';
import { isZeroPrice } from '../../client/price-input.js';
import type { HintLabels, KeyLabels } from '../../client/strict-mode-hints.js';
import { versionChangesIn } from '../../client/version-changes.js';
import KvBlock from '../../ui/data/KvBlock.vue';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminDialog from '../../ui/overlay/AdminDialog.vue';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import StrictModeHints from '../version-draft/StrictModeHints.vue';
import VersionDiffPreview from './VersionDiffPreview.vue';

// BundleVersionPublishDialog — the last check before a version is sold. It
// shows what the stored draft says and asks for nothing the editor already has:
// a date entered here would be a second answer to the same question. The two
// things it does ask are the ones the server refuses without being told they
// are meant, a price of zero and a version that takes something away.

const props = withDefaults(
    defineProps<{
        modelValue: boolean;
        bundleKey: string;
        /** The draft as it is stored; nothing else is published. */
        draft: BundleVersionRow;
        /** The version it follows, or null for the first one. */
        previous: BundleVersionRow | null;
        /** What the check found in this draft when it was last saved. */
        warnings: StrictModeWarning[];
        /** Names for the features, quotas and plans the dialog mentions. */
        labels?: HintLabels;
        /** What each quota is counted in. */
        quotaUnits?: KeyLabels;
        classifyDiff: (
            previous: BundleVersionRow,
            draft: BundleVersionRow,
        ) => { changes: VersionChange[]; nonRegressive: boolean };
        /**
         * Publishes the draft. Resolves `null` when the operator cancelled a
         * step the page asked for, such as the second factor, which leaves the
         * dialog open; so does a refusal, which it shows.
         */
        submit: (opts: {
            forceRegressive: boolean;
            allowZeroPrice: boolean;
        }) => Promise<BundleVersionMutationResult | null>;
    }>(),
    { labels: () => ({}), quotaUnits: () => ({}) },
);

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
    (e: 'submitted', result: BundleVersionMutationResult): void;
}>();

/** The amount that stands for a quota without a limit. */
const UNLIMITED = -1;

const msg = useSaMessages('bundles');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();

const open = computed({
    get: () => props.modelValue,
    set: (value) => emit('update:modelValue', value),
});

const forceRegressive = ref(false);
const allowZeroPrice = ref(false);
const submitting = ref(false);
const refusal = ref<unknown>(null);
/**
 * What the server found the version to change, where it asks for a confirmation
 * the page did not. The page compares what it read before: the draft may have
 * been changed since, or a new key been marked as not built yet. Kept until the
 * dialog is opened again, so that what is confirmed stays on screen while it is
 * sent.
 */
const foundByServer = ref<VersionChange[] | null>(null);

watch(
    () => [props.modelValue, props.draft.id],
    () => {
        forceRegressive.value = false;
        allowZeroPrice.value = false;
        refusal.value = null;
        foundByServer.value = null;
    },
);

const diff = computed(() => {
    if (foundByServer.value) return { changes: foundByServer.value, nonRegressive: false };
    return props.previous
        ? props.classifyDiff(props.previous, props.draft)
        : { changes: [], nonRegressive: true };
});

/** The server asks for a word on an explicit zero; no price at all is another matter. */
const namesZeroPrice = computed(
    () => isZeroPrice(props.draft.monthlyNet) || isZeroPrice(props.draft.yearlyNet),
);

// ── What is sold ───────────────────────────────────────────
function price(amount: string | null): string {
    return amount === null ? msg.value.publishDialog.noPrice : currency.money(amount);
}

/** A predecessor without an end stops selling the day before this version starts. */
function lastDayOf(previous: BundleVersionRow): string {
    if (previous.validUntil) return formatStoredDay(previous.validUntil, intlLocale.value);
    if (!props.draft.validFrom) return '—';
    const firstDay = `${storedDayOf(props.draft.validFrom)}T00:00:00.000Z`;
    return formatDay(lastDayBefore(firstDay, 'UTC'), intlLocale.value);
}

interface Fact {
    label: string;
    value: string;
    /** What it was in the version before. */
    note?: string;
    /** A list, which takes the whole row. */
    wide?: boolean;
}

function planName(planKey: string): string {
    return props.labels.plans?.[planKey] ?? planKey;
}

/** The plans a version can be booked with; one that names none goes with every plan. */
function plansOf(version: BundleVersionRow): string[] {
    return version.compatibility.planIds ?? [];
}

function plansText(planKeys: string[]): string {
    if (planKeys.length === 0) return msg.value.publishDialog.everyPlan;
    return planKeys.map(planName).join(', ');
}

const samePlans = (a: string[], b: string[]): boolean =>
    [...a].sort().join('\n') === [...b].sort().join('\n');

const bookableWith = computed<Fact>(() => {
    const plans = plansOf(props.draft);
    const before = props.previous && plansOf(props.previous);
    return {
        label: msg.value.publishDialog.bookableWith,
        value: plansText(plans),
        note:
            before && !samePlans(before, plans)
                ? formatMessage(msg.value.publishDialog.untilNow, { plans: plansText(before) })
                : undefined,
    };
});

function quotaText(key: string, amount: number): string {
    const name = props.labels.quotas?.[key] ?? key;
    if (amount === UNLIMITED) return `${name}: ${common.value.unlimited}`;
    const unit = props.quotaUnits[key];
    return `${name}: ${amount.toLocaleString(intlLocale.value)}${unit ? ` ${unit}` : ''}`;
}

const givesNothing = computed(
    () => props.draft.features.length === 0 && Object.keys(props.draft.quotas).length === 0,
);

/** What a first version gives; a later one shows what it changes instead. */
const content = computed<Fact[]>(() => {
    if (props.previous) return [];
    const { features, quotas } = props.draft;
    return [
        {
            label: msg.value.editor.sectionFeatures,
            value: features.map((key) => props.labels.features?.[key] ?? key).join(', '),
            wide: true,
        },
        {
            label: msg.value.fields.quotas,
            value: Object.entries(quotas)
                .map(([key, amount]) => quotaText(key, amount))
                .join(', '),
            wide: true,
        },
    ].filter((fact) => fact.value !== '');
});

/** A price of its own for a plan. `null` names none, a missing one leaves the list price. */
function planPrices(override: BundlePricingOverride, planKey: string): Fact {
    const { draft } = props;
    const own = (amount: string | null | undefined, listed: string | null): string =>
        price(amount === undefined ? listed : amount);
    return {
        label: formatMessage(msg.value.publishDialog.planPrice, { plan: planName(planKey) }),
        value: formatMessage(msg.value.publishDialog.planPriceValue, {
            monthly: own(override.monthlyNet, draft.monthlyNet),
            yearly: own(override.yearlyNet, draft.yearlyNet),
        }),
    };
}

const facts = computed<Fact[]>(() => {
    const { draft, previous } = props;
    const text = msg.value;
    const rows: Fact[] = [
        { label: text.fields.validFrom, value: formatStoredDay(draft.validFrom, intlLocale.value) },
        {
            label: text.fields.validUntil,
            value: draft.validUntil
                ? formatStoredDay(draft.validUntil, intlLocale.value)
                : text.fields.validUntilOpen,
        },
        { label: text.fields.monthlyPrice, value: price(draft.monthlyNet) },
        { label: text.fields.yearlyPrice, value: price(draft.yearlyNet) },
        // One that names no plan is applied to none.
        ...draft.pricingOverrides.flatMap((override) =>
            override.planId ? [planPrices(override, override.planId)] : [],
        ),
        bookableWith.value,
        {
            label: text.publishDialog.offer,
            value: draft.marketed
                ? text.publishDialog.offeredPublicly
                : text.publishDialog.offeredPrivately,
        },
    ];
    if (previous) {
        rows.push({
            label: formatMessage(text.publishDialog.previousEnds, { version: previous.version }),
            value: lastDayOf(previous),
        });
    }
    return [...rows, ...content.value];
});

const featureLabels = computed<KeyLabels>(() => props.labels.features ?? {});
const quotaFieldLabels = computed<Record<string, string>>(() =>
    Object.fromEntries(
        Object.entries(props.labels.quotas ?? {}).flatMap(([key, label]) =>
            label ? [[`quotas.${key}`, label]] : [],
        ),
    ),
);
const hintLabels = computed(() => props.labels);

// ── Publishing ─────────────────────────────────────────────
const canSubmit = computed(
    () =>
        !submitting.value &&
        (diff.value.nonRegressive || forceRegressive.value) &&
        (!namesZeroPrice.value || allowZeroPrice.value),
);

async function onSubmit(): Promise<void> {
    if (!canSubmit.value) return;
    submitting.value = true;
    refusal.value = null;
    try {
        const result = await props.submit({
            forceRegressive: forceRegressive.value,
            allowZeroPrice: allowZeroPrice.value,
        });
        if (!result) return;
        emit('submitted', result);
        open.value = false;
    } catch (err) {
        refusal.value = err;
        const found = versionChangesIn(err);
        if (found.some(({ direction }) => direction === 'REGRESSION')) foundByServer.value = found;
    } finally {
        submitting.value = false;
    }
}
</script>

<style scoped>
.bvpd {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-5);
}
.bvpd__facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
    gap: var(--sa-space-3);
}
.bvpd__fact--wide {
    grid-column: 1 / -1;
}
.bvpd__changes {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.bvpd__label {
    margin: 0;
    font-size: var(--sa-text-md);
    font-weight: 600;
    line-height: var(--sa-leading-md);
    color: var(--sa-color-fg-heading);
}
.bvpd__hint {
    margin: 0;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-muted);
}
.bvpd__confirm {
    margin-top: var(--sa-space-3);
}
</style>
