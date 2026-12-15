<template>
    <AdminSection
        v-if="error || deletion"
        ref="section"
        :title="msg.detail.deletion.title"
        class="sa-tenant-deletion q-mb-md"
        tabindex="-1"
    >
        <template v-if="(recordLink || offer) && !error" #actions>
            <q-btn
                v-if="offer"
                ref="deleteButton"
                flat
                no-caps
                icon="delete_forever"
                :label="msg.detail.deletion.byOperator.action[offer]"
                @click="emit('delete')"
            />
            <q-btn
                v-if="recordLink"
                flat
                no-caps
                icon="history"
                :label="msg.detail.deletion.openRecord"
                :to="recordLink"
            />
        </template>
        <AdminErrorBanner :error="error" :title="msg.detail.deletion.loadFailed" :retry="retry" />
        <TenantDeletionStatus v-if="!error && deletion" :deletion="deletion" />
    </AdminSection>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, type ComponentPublicInstance } from 'vue';
import type { AdminTenantDeletion } from '@saasicat/core';
import type { RouteLocationRaw } from 'vue-router';

import type { OperatorDeletionOffer } from '../../client/tenant-deletion-by-operator.js';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminSection from '../../ui/page/AdminSection.vue';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import TenantDeletionStatus from './TenantDeletionStatus.vue';

// Where the tenant's deletion stands, as the operator reads it on the tenant's
// page (`SC-ADM-063`). Absent where no deletion is to come. Once the deletion
// has begun, what each store counted and erased is in the subscriber's
// record, and the section leads there. Where the operator can delete the tenant
// now, the section offers it (`SC-ADM-061`); where they cannot, the lines say
// what is in the way.
const props = defineProps<{
    deletion: AdminTenantDeletion | null;
    error: unknown | null;
    retry: () => void | Promise<void>;
    /** The subscriber the deletion's record is kept with; `null` where none is known. */
    subscriberId: string | null;
    /** Where a subscriber's record answers. */
    recordRoute: (subscriberId: string) => RouteLocationRaw;
    /** How the operator can delete the tenant now; `null` where they cannot. */
    offer: OperatorDeletionOffer | null;
}>();

const emit = defineEmits<{ (e: 'delete'): void }>();

const msg = useSaMessages('tenants');

const recordLink = computed(() =>
    props.deletion?.record && props.subscriberId ? props.recordRoute(props.subscriberId) : null,
);

// The button goes as soon as the deletion has begun or is refused, and whoever
// works with the keyboard would be thrown back to the top of the page with it.
// Focus then goes to the section, which says what stands now.
const section = ref<ComponentPublicInstance | null>(null);
const deleteButton = ref<ComponentPublicInstance | null>(null);

const elementOf = (instance: ComponentPublicInstance | null): HTMLElement | null =>
    instance?.$el instanceof HTMLElement ? instance.$el : null;

const focus = (): void => elementOf(section.value)?.focus();

watch(
    () => props.offer,
    async (offer) => {
        if (offer || !elementOf(deleteButton.value)?.contains(document.activeElement)) return;
        await nextTick();
        focus();
    },
);

defineExpose({ focus });
</script>
