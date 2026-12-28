<template>
    <AdminSection :title="panelTitle" :subtitle="panelSubtitle" class="pd-panel">
        <template #actions>
            <div class="pd-panel-head-right pd-diff-chips">
                <template v-if="predecessor">
                    <span class="pd-diff-chip mod">{{ featuresChanged }}</span>
                    <span class="pd-diff-chip mod">{{ quotasCounted(quotaChangeCount) }}</span>
                </template>
                <template v-else-if="selectedVersion">
                    <span class="pd-diff-chip mod">{{ featuresCounted }}</span>
                    <span class="pd-diff-chip mod">{{
                        quotasCounted(quotaCount(selectedVersion))
                    }}</span>
                </template>
            </div>
        </template>

        <div v-if="predecessor" class="pd-diff-list">
            <div v-for="d in diffRows" :key="d.id" :class="['pd-diff-row', d.kind]">
                <div class="pd-diff-icon">{{ d.sign }}</div>
                <div class="pd-diff-body">
                    <span class="pd-diff-kind">{{ kindWords[d.kind] }}</span>
                    <span class="pd-diff-label">{{ d.label }}</span>
                    <code v-if="d.key" class="pd-diff-key">{{ d.key }}</code>
                    <span v-if="d.from !== undefined" class="pd-diff-vals">
                        <span :class="{ 'pd-diff-strike': d.kind !== 'renamed' }">{{
                            d.from
                        }}</span>
                        <span class="pd-diff-arrow">→</span>
                        <span :class="{ 'pd-diff-new': d.kind !== 'renamed' }">{{ d.to }}</span>
                    </span>
                    <span :class="['pd-diff-tag', d.kind === 'renamed' ? 'mod' : d.kind]">{{
                        d.tag
                    }}</span>
                </div>
            </div>
            <div v-if="diffRows.length === 0" class="pd-diff-empty">
                <b>{{ common.noChanges }}</b>
                {{ emptyText }}
            </div>
        </div>

        <div v-else-if="selectedVersion" class="pd-diff-list">
            <div
                v-if="selectedVersion.features.length === 0 && quotaCount(selectedVersion) === 0"
                class="pd-diff-empty"
            >
                <b>{{ msg.diff.noComponentsTitle }}</b>
                {{ msg.diff.noComponentsText }}
            </div>
            <template v-if="selectedVersion.features.length > 0">
                <div class="pd-diff-section">
                    <hr />
                    <span>{{
                        formatMessage(msg.diff.sectionFeatures, {
                            count: selectedVersion.features.length,
                        })
                    }}</span>
                    <hr />
                </div>
                <div
                    v-for="f in [...selectedVersion.features].sort()"
                    :key="'cf-' + f"
                    class="pd-diff-row plain"
                >
                    <div class="pd-diff-icon feature">·</div>
                    <div class="pd-diff-body">
                        <span class="pd-diff-label">{{ featureLabel(f) }}</span>
                        <code class="pd-diff-key">{{ f }}</code>
                    </div>
                </div>
            </template>
            <template v-if="quotaCount(selectedVersion) > 0">
                <div class="pd-diff-section">
                    <hr />
                    <span>{{
                        formatMessage(msg.diff.sectionQuotas, {
                            count: quotaCount(selectedVersion),
                        })
                    }}</span>
                    <hr />
                </div>
                <div
                    v-for="[k, val] in Object.entries(quotasOf(selectedVersion)).sort()"
                    :key="'cq-' + k"
                    class="pd-diff-row plain"
                >
                    <div class="pd-diff-icon quota">·</div>
                    <div class="pd-diff-body">
                        <span class="pd-diff-label">{{ quotaLabel(k) }}</span>
                        <code class="pd-diff-key">{{ k }}</code>
                        <span class="pd-diff-tag mod">{{ quotaText(k, val) }}</span>
                    </div>
                </div>
            </template>
            <template v-if="(selectedVersion.bundles ?? []).length > 0">
                <div class="pd-diff-section">
                    <hr />
                    <span>{{
                        formatMessage(msg.diff.sectionBundles, {
                            count: (selectedVersion.bundles ?? []).length,
                        })
                    }}</span>
                    <hr />
                </div>
                <div
                    v-for="b in [...(selectedVersion.bundles ?? [])].sort()"
                    :key="'cb-' + b"
                    class="pd-diff-row plain"
                >
                    <div class="pd-diff-icon bundle">·</div>
                    <div class="pd-diff-body">
                        <span class="pd-diff-label">{{ bundleLabel(b) }}</span>
                        <code class="pd-diff-key">{{ b }}</code>
                    </div>
                </div>
            </template>
        </div>
    </AdminSection>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AdminSection from '../../../ui/page/AdminSection.vue';
import type { PlanVersionRow } from '@saasicat/core';
import { formatMessage } from '../../../client/i18n/format.js';
import { useSaMessages } from '../../../vue/use-super-admin-i18n.js';
import type { DiffRow, PlanVersionDiff, StatusOf } from './plan-detail.types.js';

const props = defineProps<{
    selectedVersion: PlanVersionRow | null;
    predecessor: PlanVersionRow | null;
    diff: PlanVersionDiff;
    diffRows: DiffRow[];
    quotaChangeCount: number;
    statusOf: StatusOf;
    quotaCount: (version: PlanVersionRow) => number;
    quotasOf: (version: PlanVersionRow) => Record<string, number>;
    featureLabel: (key: string) => string;
    quotaLabel: (key: string) => string;
    quotaText: (key: string, amount: number) => string;
    bundleLabel: (key: string) => string;
}>();

const msg = useSaMessages('planDetail');
const common = useSaMessages('common');

const panelTitle = computed(() =>
    props.predecessor
        ? formatMessage(msg.value.diff.titleCompare, {
              from: props.predecessor.version,
              to: props.selectedVersion?.version ?? '',
          })
        : formatMessage(msg.value.diff.titleComponents, {
              version: props.selectedVersion?.version ?? '',
          }),
);

const panelSubtitle = computed(() => {
    const predecessor = props.predecessor;
    const selected = props.selectedVersion;
    if (!predecessor || !selected) return msg.value.diff.subInitialVersion;
    return props.statusOf(selected) === 'draft'
        ? msg.value.diff.subOnPublish
        : formatMessage(msg.value.diff.subChanges, {
              from: predecessor.version,
              to: selected.version,
          });
});

const kindWords = computed<Record<DiffRow['kind'], string>>(() => ({
    add: msg.value.diff.kindAdded,
    rm: msg.value.diff.kindRemoved,
    mod: msg.value.diff.kindChanged,
    renamed: msg.value.diff.kindRenamed,
}));

const featuresChanged = computed(() =>
    formatMessage(msg.value.diff.chipFeaturesChanged, {
        added: props.diff.featuresAdded.length,
        removed: props.diff.featuresRemoved.length,
    }),
);
const featuresCounted = computed(() =>
    formatMessage(msg.value.diff.chipFeatures, {
        count: props.selectedVersion?.features.length ?? 0,
    }),
);
function quotasCounted(count: number): string {
    return formatMessage(msg.value.diff.chipQuotas, { count });
}

const emptyText = computed(() =>
    formatMessage(msg.value.diff.emptyText, {
        predecessor: props.predecessor?.version ?? '',
    }),
);
</script>
