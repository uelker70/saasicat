<template>
    <AdminBanner
        v-if="warnings.length > 0 && putAway !== warnings"
        tone="warning"
        :title="title"
        :dismissible="dismissible"
        @dismiss="putAway = warnings"
    >
        <ul class="strict-mode-hints">
            <li v-for="(hint, index) in hints" :key="index">{{ hint }}</li>
        </ul>
    </AdminBanner>
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import type { StrictModeWarning } from '@saasicat/core';

import { formatMessage } from '../../client/i18n/format.js';
import { describeStrictModeHint, type HintLabels } from '../../client/strict-mode-hints.js';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';

// What the check of a version found, one sentence each. Whether that kept the
// version from being saved or published is said by the refusal, not here.

const props = withDefaults(
    defineProps<{
        warnings: readonly StrictModeWarning[];
        /** Names for the features, quotas and plans the hints are about. */
        labels?: HintLabels;
        dismissible?: boolean;
    }>(),
    { labels: () => ({}), dismissible: false },
);

/** The findings the operator has read and closed; the next check brings its own. */
const putAway = shallowRef<readonly StrictModeWarning[] | null>(null);

const msg = useSaMessages('versionDraft');

const title = computed(() => formatMessage(msg.value.hintsTitle, { count: props.warnings.length }));
const hints = computed(() =>
    props.warnings.map((warning) => describeStrictModeHint(warning, msg.value.hints, props.labels)),
);
</script>

<style scoped>
.strict-mode-hints {
    margin: 0;
    padding-left: var(--sa-space-6);
}
.strict-mode-hints li + li {
    margin-top: var(--sa-space-2);
}
</style>
