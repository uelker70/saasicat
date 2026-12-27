<template>
    <div v-if="error != null || worded.length > 0" class="sa-changes-not-made q-mb-md">
        <AdminErrorBanner
            :error="error"
            :title="msg.detail.changesNotMade.loadFailed"
            :retry="retry"
        />
        <AdminBanner
            v-for="change in worded"
            :key="change.title"
            tone="warning"
            :title="change.title"
        >
            <div class="sa-changes-not-made__body">
                <p v-if="change.charging">{{ change.charging }}</p>
                <component
                    :is="change.reasons.length > 1 ? 'ul' : 'div'"
                    v-if="change.reasons.length > 0"
                    class="sa-changes-not-made__reasons"
                >
                    <component
                        :is="change.reasons.length > 1 ? 'li' : 'div'"
                        v-for="reason in change.reasons"
                        :key="reason.text"
                    >
                        <p>{{ reason.text }}</p>
                        <p v-if="reason.recorded" class="sa-changes-not-made__recorded">
                            {{ reason.recorded }}
                        </p>
                    </component>
                </component>
                <p v-for="advice in change.whatHelps" :key="advice">{{ advice }}</p>
                <p v-if="change.nextRun">{{ change.nextRun }}</p>
            </div>
        </AdminBanner>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AdminChangeNotMade } from '@saasicat/core';

import { errorWordingOf, refusalSentence } from '../../client/admin-error.js';
import { changeNotMadeWording } from '../../client/change-not-made-lines.js';
import { formatDay } from '../../client/i18n/format.js';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import { useInstallationDays } from '../../vue/use-installation-days.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

// Each change of the tenant's plan that is due and was not made (`SC-ADM-076`),
// and nothing at all where none is: a tenant whose changes are made has nothing
// to be told of. Pure presentation: worded in `client/change-not-made-lines`.
const props = defineProps<{
    changes: readonly AdminChangeNotMade[];
    error: unknown | null;
    retry: () => void | Promise<void>;
}>();

const msg = useSaMessages('tenants');
const { messages, intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();

const worded = computed(() => {
    // A failed reload leaves the last answer standing; what it said may be over.
    if (props.error != null) return [];
    const wording = errorWordingOf(messages.value);
    return props.changes.map((change) =>
        changeNotMadeWording(change, msg.value, {
            day: (iso) => formatDay(days.ofMoment(iso), intlLocale.value),
            refusal: (code, params, sentences) =>
                refusalSentence(
                    code,
                    { params },
                    sentences ? { ...wording, codes: sentences } : wording,
                    intlLocale.value,
                ),
        }),
    );
});
</script>

<style scoped>
.sa-changes-not-made,
.sa-changes-not-made__body,
.sa-changes-not-made__reasons {
    display: grid;
    gap: var(--sa-space-3);
}
.sa-changes-not-made__body p,
ul.sa-changes-not-made__reasons {
    margin: 0;
}
ul.sa-changes-not-made__reasons {
    padding-inline-start: var(--sa-space-5);
}
.sa-changes-not-made__recorded {
    font-size: var(--sa-text-sm);
}
</style>
