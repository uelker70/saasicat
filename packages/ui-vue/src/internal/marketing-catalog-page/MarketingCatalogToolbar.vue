<template>
    <div class="sa-marketing-toolbar">
        <div class="sa-marketing-tabbar">
            <q-btn
                class="sa-marketing-tab"
                flat
                dense
                no-caps
                :label="msg.tabs.preview"
                :class="{ active: tab === 'preview' }"
                @click="$emit('update:tab', 'preview')"
            />
            <q-btn
                class="sa-marketing-tab"
                flat
                dense
                no-caps
                :label="msg.tabs.admin"
                :class="{ active: tab === 'admin' }"
                @click="$emit('update:tab', 'admin')"
            />
            <!-- @optionSurface
                 A tab with a count badge; the tabbar draws the selected state. -->
            <button
                type="button"
                class="sa-marketing-tab"
                :class="{ active: tab === 'promos' }"
                @click="$emit('update:tab', 'promos')"
            >
                {{ msg.tabs.promos }}
                <span v-if="activePromoCount > 0" class="sa-marketing-tab-count">
                    {{ activePromoCount }}
                </span>
            </button>
        </div>
        <div class="sa-marketing-meta">
            <span
                >{{ msg.toolbar.version }} <code>{{ catalogVersion }}</code></span
            >
            <span>·</span>
            <span
                >{{ msg.toolbar.language }} <code>{{ activeLocale }}</code></span
            >
            <span>·</span>
            <span
                >{{ msg.toolbar.currency }} <code>{{ currency }}</code></span
            >
        </div>
    </div>
</template>

<script setup lang="ts">
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import type { MarketingCatalogTab } from './types.js';

defineProps<{
    tab: MarketingCatalogTab;
    activePromoCount: number;
    catalogVersion: string;
    activeLocale: string;
    /** ISO 4217, as the prices of the page are written in. */
    currency: string;
}>();

defineEmits<{
    (e: 'update:tab', tab: MarketingCatalogTab): void;
}>();

const msg = useSaMessages('marketing');
</script>
