<template>
    <div class="sa-trans">
        <!-- Default locale: editable source -->
        <div class="sa-trans-lang sa-trans-lang--source">
            <div class="sa-trans-lang__head">
                <span class="sa-trans-lang__code">{{ defaultLocale.toUpperCase() }}</span>
                <span class="sa-trans-lang__name">{{ localeFull(defaultLocale) }}</span>
                <span class="sa-trans-lang__badge">{{ msg.trans.sourceBadge }}</span>
            </div>
            <div class="sa-trans-fields">
                <div v-for="f in fields" :key="f" class="sa-trans-field">
                    <label class="sa-trans-field__cap">{{ i18nFieldLabel(f, msg, common) }}</label>
                    <q-input
                        v-if="f !== 'unit'"
                        dense
                        outlined
                        :type="f === 'description' ? 'textarea' : 'text'"
                        :autogrow="f === 'description'"
                        :model-value="baseValue(f)"
                        @update:model-value="(v) => onBase(f, String(v ?? ''))"
                    />
                    <div v-else class="sa-trans-locked">
                        {{ entry.unit || '—' }}
                        <span class="sa-trans-locked__hint">{{ msg.trans.unitFromCode }}</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Target languages -->
        <div v-for="lng in targetLocales" :key="lng" class="sa-trans-lang">
            <div class="sa-trans-lang__head">
                <span class="sa-trans-lang__code">{{ localeShort(lng) }}</span>
                <span class="sa-trans-lang__name">{{ localeFull(lng) }}</span>
                <q-btn
                    flat
                    dense
                    no-caps
                    size="sm"
                    icon="content_copy"
                    :label="msg.trans.copyFromDefault"
                    class="sa-trans-lang__copy"
                    @click="copyFromDefault(lng)"
                >
                    <q-tooltip>{{ msg.trans.copyFromDefaultHint }}</q-tooltip>
                </q-btn>
            </div>
            <div class="sa-trans-fields">
                <div v-for="f in fields" :key="f" class="sa-trans-field">
                    <label class="sa-trans-field__cap">{{ i18nFieldLabel(f, msg, common) }}</label>
                    <q-input
                        dense
                        outlined
                        :type="f === 'description' ? 'textarea' : 'text'"
                        :autogrow="f === 'description'"
                        :model-value="localeValue(lng, f)"
                        :placeholder="fallbackPlaceholder(f)"
                        @update:model-value="(v) => onLocale(lng, f, String(v ?? ''))"
                    />
                </div>
            </div>
        </div>

        <div v-if="targetLocales.length === 0" class="sa-trans__empty">
            {{ msg.trans.noOtherLocales }}
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import type { CatalogEntryI18nFields } from '@saasicat/core';
import { formatMessage } from '../../client/i18n/format.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import {
    DISCOVERY_DEFAULT_LOCALE,
    i18nFieldLabel,
    localeFull,
    localeShort,
    type I18nField,
    type TransEntry,
} from './discovery-ui.js';
import { dropRefusedDrafts, fieldId, type RefusedFields } from './unsaved-edits.js';

// Translation block of a single catalog entry (feature / quota) —
// embedded in the collapsible card (#20, Sim `TransPanel`). Default-
// locale fields are editable (source of truth), target languages carry
// overrides; empty fields fall back to the default locale in the consumer.

const props = withDefaults(
    defineProps<{
        entry: TransEntry;
        /** Fields to translate; order = display order. */
        fields: I18nField[];
        /** All active locales incl. default. */
        activeLocales: string[];
        /** The fields whose save the server refused; their text goes back to what is stored. */
        refused?: RefusedFields;
        defaultLocale?: string;
    }>(),
    { defaultLocale: DISCOVERY_DEFAULT_LOCALE, refused: undefined },
);

const emit = defineEmits<{
    /** Default-locale base field changed (`label`/`description`). */
    'update:base': [patch: { label?: string; description?: string }];
    /** Target-locale override changed. */
    'update:locale': [locale: string, patch: CatalogEntryI18nFields];
}>();

const msg = useSaMessages('discovery');
// Renamed: `locale` is the catalog-entry data locale everywhere else in this file.
const common = useSaMessages('common');

const targetLocales = computed(() => props.activeLocales.filter((l) => l !== props.defaultLocale));

// Local input buffer: once a field has been edited, the draft wins over
// the prop value. Persistence is debounced — without this buffer, a late-
// returning PATCH response would reset the field to a stale state and
// swallow the most recently typed characters.
const drafts = reactive<Record<string, string>>({});
dropRefusedDrafts(drafts, () => props.refused);

function baseValue(f: I18nField): string {
    if (f === 'unit') return props.entry.unit ?? '';
    const dk = fieldId({ field: f, locale: null });
    if (dk in drafts) return drafts[dk];
    return (f === 'label' ? props.entry.label : props.entry.description) ?? '';
}

function localeValue(locale: string, f: I18nField): string {
    const dk = fieldId({ field: f, locale });
    if (dk in drafts) return drafts[dk];
    return props.entry.i18n?.[locale]?.[f] ?? '';
}

/** Shows the default-locale value that a blank target field falls back to. */
function fallbackPlaceholder(f: I18nField): string {
    const base = baseValue(f);
    return base ? formatMessage(msg.value.trans.fallbackPlaceholder, { value: base }) : '—';
}

function onBase(f: I18nField, value: string): void {
    if (f === 'unit') return;
    drafts[fieldId({ field: f, locale: null })] = value;
    emit('update:base', { [f]: value });
}

function onLocale(locale: string, f: I18nField, value: string): void {
    drafts[fieldId({ field: f, locale })] = value;
    emit('update:locale', locale, { [f]: value });
}

/** Fills empty target fields from the default locale. */
function copyFromDefault(locale: string): void {
    const patch: CatalogEntryI18nFields = {};
    for (const f of props.fields) {
        if (!localeValue(locale, f).trim()) {
            const base = baseValue(f).trim();
            if (base) patch[f] = base;
        }
    }
    if (Object.keys(patch).length === 0) return;
    for (const [f, value] of Object.entries(patch)) {
        drafts[fieldId({ field: f, locale })] = value ?? '';
    }
    emit('update:locale', locale, patch);
}
</script>

<style scoped>
.sa-trans {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: var(--sa-space-4);
}
.sa-trans-lang {
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-tile);
    background: var(--sa-color-bg-surface);
    padding: var(--sa-space-3) var(--sa-space-4);
}
.sa-trans-lang--source {
    background: var(--sa-color-bg-sunken);
    border-color: var(--sa-color-border-strong);
}
.sa-trans-lang__head {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    margin-bottom: var(--sa-space-3);
}
.sa-trans-lang__code {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    background: var(--sa-color-inverse-bg);
    color: var(--sa-color-fg-on-accent);
    padding: var(--sa-space-1) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
}
.sa-trans-lang__name {
    font-size: var(--sa-text-sm);
    font-weight: 600;
    color: var(--sa-color-fg-body);
    flex: 1;
}
.sa-trans-lang__badge {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
    color: var(--sa-color-fg-secondary);
    background: var(--sa-color-border);
    padding: var(--sa-space-1) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
}
.sa-trans-lang__copy {
    color: var(--sa-color-fg-secondary);
}
.sa-trans-fields {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.sa-trans-field {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-1);
}
.sa-trans-field__cap {
    font-size: var(--sa-text-2xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
    color: var(--sa-color-fg-subtle);
}
.sa-trans-locked {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-body);
    background: var(--sa-color-border-soft);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-badge);
    padding: var(--sa-space-2) var(--sa-space-3);
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}
.sa-trans-locked__hint {
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-fg-subtle);
    text-transform: uppercase;
}
.sa-trans__empty {
    grid-column: 1 / -1;
    padding: var(--sa-space-5);
    text-align: center;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-tile);
}
</style>
