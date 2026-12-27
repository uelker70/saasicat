<template>
    <AdminDialog
        :model-value="issued !== null"
        :title="title"
        size="sm"
        persistent
        @update:model-value="emit('acknowledge')"
        @hide="emit('hidden')"
    >
        <div v-if="issued" class="sa-issued-password">
            <p class="sa-dialog__message">{{ common.issuedPassword.handOver }}</p>
            <div class="sa-issued-password__facts">
                <KvBlock
                    v-if="issued.tenant"
                    :label="common.issuedPassword.tenant"
                    :value="issued.tenant"
                />
                <KvBlock
                    v-if="issued.email"
                    :label="common.issuedPassword.email"
                    :value="issued.email"
                />
            </div>
            <div class="sa-issued-password__field">
                <code class="sa-issued-password__secret">{{ issued.password }}</code>
                <q-btn
                    flat
                    dense
                    no-caps
                    icon="content_copy"
                    :label="common.copy"
                    @click="copy.copySecret(issued.password)"
                />
            </div>
            <p class="sa-dialog__message">{{ common.issuedPassword.shownOnce }}</p>
        </div>
        <template #footer>
            <div class="sa-dialog__actions">
                <q-btn
                    unelevated
                    color="primary"
                    no-caps
                    :label="common.issuedPassword.acknowledge"
                    @click="emit('acknowledge')"
                />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
import { useSuperAdminNotify } from '../../quasar/notify.js';
import KvBlock from '../../ui/data/KvBlock.vue';
import AdminDialog from '../../ui/overlay/AdminDialog.vue';
import { useCopyText } from '../../vue/use-copy-text.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import { useStayWhile } from './stay-while.js';
import type { IssuedPassword } from './types.js';

// A password the server generated, which nothing can read back: it stays until
// the operator says they have it (`SC-ADM-008`), so there is one button and no
// way around it, leaving the page included. The page holds the password and
// forgets it on `acknowledge`, and it stands here alone, never in a notification.
const props = defineProps<{
    /** The password and whom it is for; `null` while there is none to hand over. */
    issued: IssuedPassword | null;
    title: string;
}>();

const emit = defineEmits<{
    (e: 'acknowledge'): void;
    /** The dialog left the screen, and gave focus back where that still stands. */
    (e: 'hidden'): void;
}>();

const common = useSaMessages('common');
useStayWhile(() => props.issued !== null);
const copy = useCopyText({ notify: useSuperAdminNotify() });
</script>

<style scoped>
.sa-issued-password {
    display: grid;
    gap: var(--sa-space-4);
}
.sa-issued-password__facts {
    display: grid;
    gap: var(--sa-space-3);
}
.sa-issued-password__field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-4);
    border: 1px solid var(--sa-color-border-strong);
    border-radius: var(--sa-radius-tile);
}
.sa-issued-password__secret {
    /* A zero is told from an O, and one click takes the whole of it. */
    font-family: var(--sa-font-mono);
    font-variant-numeric: slashed-zero;
    font-size: var(--sa-text-xl);
    color: var(--sa-color-fg-heading);
    overflow-wrap: anywhere;
    user-select: all;
}
</style>
