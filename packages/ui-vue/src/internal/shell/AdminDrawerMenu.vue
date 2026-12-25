<template>
    <nav class="sa-admin-drawer__list" :aria-label="msg.drawer.menu">
        <template v-for="(section, index) in sections" :key="index">
            <!-- @optionSurface
                 The disclosure trigger of a section: it owns `aria-expanded`,
                 `aria-controls` and `aria-current`. -->
            <button
                v-if="folds(section)"
                type="button"
                class="sa-admin-drawer__section"
                :class="{ 'sa-admin-drawer__section--current': isCurrentAndClosed(section) }"
                :aria-expanded="section === open"
                :aria-controls="`${menuId}-${index}`"
                :aria-current="isCurrentAndClosed(section) ? 'true' : undefined"
                @click="toggle(section)"
            >
                <span class="sa-admin-drawer__section-title">{{ section.title }}</span>
                <q-icon :name="section === open ? 'expand_more' : 'chevron_right'" size="18px" />
            </button>
            <ul
                v-show="!folds(section) || section === open"
                :id="`${menuId}-${index}`"
                class="sa-admin-drawer__entries"
                :class="{ 'sa-admin-drawer__entries--headed': folds(section) }"
            >
                <li v-for="item in section.items" :key="item.to">
                    <q-item
                        v-ripple
                        clickable
                        :to="item.to"
                        :active="item === place?.entry"
                        :aria-current="currentMark(item)"
                        active-class="sa-admin-drawer__item--active"
                    >
                        <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
                        <q-item-section>{{ item.label }}</q-item-section>
                    </q-item>
                </li>
            </ul>
        </template>
    </nav>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import { useRoute } from 'vue-router';

import { useOpenNavSection } from '../../vue/use-open-nav-section.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import type { DrawerItem, DrawerSection } from './types.js';

// The menu in the shell's drawer: sections that fold, one of them open.
//
// sa-disclosure-exempt(writes `aria-expanded`):
// the head stands on the dark drawer and has to carry `aria-current` itself,
// which `AdminAccordion` keeps on its frame.
//
// A section that is closed stays in the document (`v-show`), so the head's
// `aria-controls` always names an element that exists.

const props = defineProps<{
    /** The menu from top to bottom, no section of it empty. */
    sections: readonly DrawerSection[];
}>();

const route = useRoute();
const msg = useSaMessages('shell');
const menuId = useId();
const { place, open, toggle } = useOpenNavSection(
    () => props.sections,
    () => route.fullPath,
);

/** A head over a single entry only costs a click, and one without a name says nothing. */
function folds(section: DrawerSection): boolean {
    return Boolean(section.title) && section.items.length > 1;
}

/** The page shown is in this section and its entry is not in sight. */
function isCurrentAndClosed(section: DrawerSection): boolean {
    return section === place.value?.section && section !== open.value;
}

function currentMark(item: DrawerItem): 'page' | 'true' | undefined {
    if (item !== place.value?.entry) return undefined;
    return place.value.below ? 'true' : 'page';
}
</script>

<style scoped>
.sa-admin-drawer__list {
    flex: 1;
    padding: var(--sa-space-2) var(--sa-space-2);
}
.sa-admin-drawer__entries {
    list-style: none;
    margin: 0;
    padding: 0;
}
/* One rule for both, so a head is never the smaller target. */
.sa-admin-drawer__section,
.sa-admin-drawer__list :deep(.q-item) {
    min-height: 36px;
    margin: var(--sa-space-0) var(--sa-space-2);
    padding: var(--sa-space-2) var(--sa-space-4);
    border-radius: var(--sa-radius-control);
    font-size: var(--sa-text-md);
}
.sa-admin-drawer__section {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: calc(100% - 2 * var(--sa-space-2));
    border: 0;
    background: none;
    font-family: inherit;
    font-weight: var(--sa-weight-semibold);
    text-align: left;
    color: var(--sa-admin-drawer-section-fg, var(--sa-color-inverse-fg-muted));
    cursor: pointer;
}
/* The edge says "the page shown is in here" without colour. Only this head has
 * one: forced colours paint a transparent border as well. The padding gives
 * back its width, so every title stands at the same place. */
.sa-admin-drawer__section--current {
    border-left: 2px solid currentColor;
    padding-left: calc(var(--sa-space-4) - var(--sa-space-1));
    color: var(--sa-admin-drawer-active-fg, var(--sa-color-inverse-accent));
}
.sa-admin-drawer__list :deep(.q-item) {
    color: var(--sa-admin-drawer-item-fg, var(--sa-color-inverse-fg-muted));
    font-weight: var(--sa-weight-medium);
}
/* An entry without a head stands flush with the heads, so it does not read as
 * the last one of the open section above it. */
.sa-admin-drawer__entries--headed :deep(.q-item) {
    padding-left: calc(var(--sa-space-4) + var(--sa-space-4));
}
.sa-admin-drawer__list :deep(.q-item__section--avatar) {
    min-width: 28px;
    padding-right: var(--sa-space-3);
}
.sa-admin-drawer__list :deep(.q-item .q-icon) {
    color: var(--sa-color-inverse-fg-subtle);
}
.sa-admin-drawer__section:hover,
.sa-admin-drawer__list :deep(.q-item:hover) {
    background: var(--sa-admin-drawer-hover-bg, var(--sa-color-inverse-accent-surface));
    color: var(--sa-admin-drawer-hover-fg, var(--sa-color-inverse-accent));
}
.sa-admin-drawer__list :deep(.q-item:hover .q-icon) {
    color: var(--sa-admin-drawer-hover-fg, var(--sa-color-inverse-accent));
}
/* The theme's focus ring follows the brand and does not show on the drawer,
 * which is dark in both themes. */
.sa-admin-drawer__section:focus-visible,
.sa-admin-drawer__list :deep(.q-item:focus-visible) {
    outline: 2px solid var(--sa-color-inverse-accent);
    outline-offset: -2px;
}
.sa-admin-drawer__list :deep(.sa-admin-drawer__item--active) {
    background: var(
        --sa-admin-drawer-active-bg,
        var(--sa-color-inverse-accent-surface-strong)
    ) !important;
    color: var(--sa-admin-drawer-active-fg, var(--sa-color-inverse-accent)) !important;
    font-weight: var(--sa-weight-semibold);
}
.sa-admin-drawer__list :deep(.sa-admin-drawer__item--active .q-icon) {
    color: var(--sa-admin-drawer-active-fg, var(--sa-color-inverse-accent));
}
</style>
