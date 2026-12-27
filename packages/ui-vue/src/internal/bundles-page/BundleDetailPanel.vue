<template>
    <div class="sa-bd-grid">
        <div class="sa-bd-col">
            <div class="sa-bd-section-label">
                {{ msg.fields.masterData }}
                <span
                    v-if="masterDataDirty"
                    class="sa-bd-dirty"
                    role="img"
                    :aria-label="msg.detail.unsavedChanges"
                    :title="msg.detail.unsavedChanges"
                />
            </div>
            <div class="sa-bundles__form">
                <q-input
                    :model-value="editForm.label"
                    outlined
                    dense
                    :label="msg.fields.label"
                    @update:model-value="(value) => patchEditForm({ label: String(value ?? '') })"
                />
                <div>
                    <q-input
                        :model-value="editForm.description"
                        outlined
                        dense
                        type="textarea"
                        autogrow
                        :label="common.description"
                        :aria-describedby="descriptionHintId"
                        @update:model-value="
                            (value) => patchEditForm({ description: String(value ?? '') })
                        "
                    />
                    <p :id="descriptionHintId" class="sa-field__hint">
                        {{ msg.fields.descriptionHint }}
                    </p>
                </div>
                <q-input
                    :model-value="editForm.icon"
                    outlined
                    dense
                    :label="common.icon"
                    @update:model-value="(value) => patchEditForm({ icon: String(value ?? '') })"
                />
                <q-input
                    :model-value="editForm.sortOrder"
                    outlined
                    dense
                    type="number"
                    :label="common.sortOrder"
                    @update:model-value="
                        (value) => patchEditForm({ sortOrder: Number(value ?? 0) })
                    "
                />
            </div>

            <div class="sa-bd-section-label sa-bd-section-label--mt">
                <span>{{ msg.detail.translations }}</span>
                <span class="sa-bd-section-count">{{ languageCount }}</span>
            </div>
            <div v-if="translatableLocales.length === 0" class="sa-bd-i18n-hint">
                {{ msg.detail.noTranslatableLocales }}
            </div>
            <div v-for="lng in translatableLocales" :key="lng" class="sa-bd-i18n-block">
                <div class="sa-bd-i18n-head">
                    <span class="sa-bd-i18n-code">{{ lng.toUpperCase() }}</span>
                    <span
                        v-if="!i18nDraft[lng]?.label || !i18nDraft[lng]?.description"
                        class="sa-bd-i18n-fallback"
                    >
                        {{ msg.detail.fallbackFromDe }}
                    </span>
                </div>
                <q-input
                    outlined
                    dense
                    :model-value="i18nDraft[lng]?.label || ''"
                    :placeholder="labelPlaceholder"
                    @update:model-value="
                        (value) => emit('setI18n', lng, 'label', String(value ?? ''))
                    "
                />
                <q-input
                    outlined
                    dense
                    type="textarea"
                    autogrow
                    :model-value="i18nDraft[lng]?.description || ''"
                    :placeholder="msg.detail.descriptionPlaceholder"
                    @update:model-value="
                        (value) => emit('setI18n', lng, 'description', String(value ?? ''))
                    "
                />
            </div>

            <AdminErrorBanner :error="editError" />
            <q-btn
                class="sa-bd-save"
                unelevated
                no-caps
                color="primary"
                :label="msg.detail.save"
                :loading="editSubmitting"
                :disable="!masterDataDirty || editSubmitting"
                @click="emit('submitEdit')"
            />
        </div>

        <div class="sa-bd-col sa-bd-col--versions">
            <BundleVersionStrip
                :versions="detailVersions"
                :model-value="selectedVersionId"
                @update:model-value="(id) => emit('selectVersion', bundle.id, id)"
                @add-version="emit('addVersion', bundle.id)"
            />

            <BundleVersionInlineEditor
                v-if="selectedVersion"
                :key="selectedVersion.id"
                :version="selectedVersion"
                :available-features="availableFeatures"
                :available-quotas="availableQuotas"
                :plans="plans"
                :live-plan-versions="livePlanVersions"
                :feature-registry="featureRegistry"
                :quota-registry="quotaRegistry"
                :saving="inlineEditorSaving"
                :save-error="inlineEditorError"
                @save="(data) => emit('inlineSave', bundle.id, selectedVersion!.id, data)"
                @discard="emit('discardVersion', bundle.id, selectedVersion!.id)"
                @publish="(unsaved) => emit('publishVersion', selectedVersion!, unsaved)"
            />
            <template v-else>
                <div class="sa-bd-empty-row">{{ msg.detail.noVersion }}</div>
                <AdminBanner v-if="inlineEditorError" tone="negative" role="alert">
                    {{ inlineEditorError }}
                </AdminBanner>
            </template>
            <!-- What the last check found in the version above. -->
            <slot name="below-editor" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import type {
    BundleRow,
    BundleVersionRow,
    CatalogEntryI18n,
    DiscoverySnapshot,
    PlanRow,
    PlanVersionRow,
    UpdateBundleVersionDraftData,
} from '@saasicat/core';
import BundleVersionInlineEditor from '../../features/bundle/BundleVersionInlineEditor.vue';
import BundleVersionStrip from '../../features/bundle/BundleVersionStrip.vue';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import type { FeatureMeta } from '../../features/bundle/internal/BundleFeaturesEditor.vue';
import type { QuotaMeta } from '../../features/bundle/internal/catalog-i18n.js';
import { formatMessage } from '../../client/i18n/format.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import type { BundleEditForm } from './types.js';

const props = defineProps<{
    bundle: BundleRow;
    editForm: BundleEditForm;
    i18nDraft: CatalogEntryI18n;
    translatableLocales: string[];
    editSubmitting: boolean;
    /** Why the master data could not be saved, or null. */
    editError: unknown;
    detailVersions: BundleVersionRow[];
    selectedVersionId: string | null;
    selectedVersion: BundleVersionRow | null;
    availableFeatures: DiscoverySnapshot['features'];
    availableQuotas: DiscoverySnapshot['quotas'];
    plans: PlanRow[];
    livePlanVersions: Record<string, PlanVersionRow | null>;
    featureRegistry: Record<string, FeatureMeta>;
    quotaRegistry: Record<string, QuotaMeta>;
    inlineEditorSaving: boolean;
    /** Why the last step on the version shown was refused, or null. */
    inlineEditorError: string | null;
}>();

const emit = defineEmits<{
    'update:editForm': [value: BundleEditForm];
    setI18n: [locale: string, field: 'label' | 'description', value: string];
    submitEdit: [];
    selectVersion: [bundleId: string, versionId: string];
    addVersion: [bundleId: string];
    inlineSave: [bundleId: string, versionId: string, data: UpdateBundleVersionDraftData];
    discardVersion: [bundleId: string, versionId: string];
    publishVersion: [version: BundleVersionRow, unsaved: UpdateBundleVersionDraftData | null];
    deleteBundle: [bundle: BundleRow];
}>();

const msg = useSaMessages('bundles');
const common = useSaMessages('common');

const descriptionHintId = useId();

const languageCount = computed(() =>
    formatMessage(msg.value.detail.languageCount, { count: props.translatableLocales.length }),
);
/**
 * Whether the master-data column has anything to save.
 *
 * Two forms in one panel is a guessing game without this: the left column saves
 * the bundle, the right one the version, and a reader who changed the label and
 * the price has to press both. The dot says which side is waiting, and the
 * button that has nothing to do says so by being disabled.
 *
 * Compared against the bundle the form was seeded from, which is what the page
 * writes into `editForm` when the accordion opens.
 */
const masterDataDirty = computed(() => {
    const bundle = props.bundle;
    const form = props.editForm;
    if (
        form.label !== bundle.label ||
        form.description !== (bundle.description ?? '') ||
        form.icon !== (bundle.icon ?? '') ||
        form.sortOrder !== bundle.sortOrder
    ) {
        return true;
    }
    return JSON.stringify(props.i18nDraft ?? {}) !== JSON.stringify(bundle.i18n ?? {});
});

const labelPlaceholder = computed(() =>
    formatMessage(msg.value.detail.labelPlaceholder, { label: props.editForm.label }),
);

function patchEditForm(patch: Partial<BundleEditForm>): void {
    emit('update:editForm', { ...props.editForm, ...patch });
}
</script>
