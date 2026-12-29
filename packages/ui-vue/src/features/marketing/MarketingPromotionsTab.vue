<template>
    <div class="mc-promo">
        <!-- Head -->
        <div class="mc-promo-head">
            <div class="mc-promo-head-text">
                <div class="mc-promo-title">{{ msg.promotionsTab.title }}</div>
                <div class="mc-promo-subtitle">{{ msg.promotionsTab.subtitle }}</div>
            </div>
            <div class="mc-promo-stats">
                <span class="mc-promo-stat active">
                    {{ counts.active }} {{ msg.promotionsTab.statusActive }}
                </span>
                <span class="mc-promo-stat scheduled">
                    {{ counts.scheduled }} {{ msg.promotionsTab.statusScheduled }}
                </span>
                <span class="mc-promo-stat expired">
                    {{ counts.expired }} {{ msg.promotionsTab.statusExpired }}
                </span>
            </div>
            <q-btn
                unelevated
                no-caps
                color="primary"
                :label="msg.promotionsTab.add"
                :disable="busy"
                @click="onAdd"
            />
        </div>

        <!-- Timeline -->
        <div v-if="promotions.length > 0" class="mc-promo-timeline">
            <div class="mc-promo-timeline-head">{{ msg.promotionsTab.timelineHead }}</div>
            <div class="mc-promo-timeline-chart" :style="{ height: `${timelineHeight}px` }">
                <div
                    v-for="t in ticks"
                    :key="t.label + t.x"
                    class="mc-promo-tick"
                    :style="{ left: `${t.x}%` }"
                >
                    <span class="mc-promo-tick-label">{{ t.label }}</span>
                </div>
                <div class="mc-promo-today" :style="{ left: `${todayX}%` }">
                    <span>{{ msg.promotionsTab.today }}</span>
                </div>
                <!-- @optionSurface
                     A bar in a timeline chart. It is clickable because the bar IS the target;
                     its width and colour carry the data. -->
                <button
                    v-for="bar in bars"
                    :key="bar.id"
                    type="button"
                    class="mc-promo-bar"
                    :class="bar.status"
                    :style="{
                        left: `${bar.left}%`,
                        width: `${bar.width}%`,
                        top: `${bar.top}px`,
                        background: bar.color,
                    }"
                    :title="`${bar.label} · ${bar.period}`"
                    :aria-expanded="expandedId === bar.id"
                    @click="toggleExpanded(bar.id)"
                >
                    <span class="mc-promo-bar-label">{{ bar.label }}</span>
                </button>
            </div>
        </div>

        <div v-if="promotions.length === 0" class="mc-promo-empty">
            {{ msg.promotionsTab.emptyBefore }} <strong>{{ msg.promotionsTab.add }}</strong>
            {{ msg.promotionsTab.emptyAfter }}
        </div>

        <!-- List -->
        <div class="mc-promo-list">
            <AdminAccordion
                v-for="p in sortedPromotions"
                :key="p.id"
                :open="expandedId === p.id"
                @update:open="toggleExpanded(p.id)"
            >
                <template #header>
                    <div class="mc-promo-row">
                        <span class="mc-promo-color" :style="{ background: p.color }" />
                        <div class="mc-promo-row-main">
                            <div class="mc-promo-row-title">{{ p.internalLabel }}</div>
                            <div class="mc-promo-row-sub">
                                <span class="mc-promo-typechip">{{ typeChip(p) }}</span>
                                <span v-if="p.appliesTo.length === 0" class="mc-promo-muted">
                                    {{ msg.promotionsTab.noPlans }}
                                </span>
                                <span v-for="k in p.appliesTo" :key="k" class="mc-promo-planchip">
                                    {{ k }}
                                </span>
                            </div>
                        </div>
                        <div class="mc-promo-row-when">
                            {{ periodOf(p) }}
                            <span class="mc-promo-cycle">
                                {{ cycleLabel(p.billingCycle) }}
                                <template v-if="p.onlyLocales">
                                    · {{ msg.promotionsTab.onlyPrefix }}
                                    {{ p.onlyLocales.join(', ').toUpperCase() }}
                                </template>
                            </span>
                        </div>
                        <span class="mc-promo-status" :class="statusOf(p)">
                            {{ statusLabel(statusOf(p)) }}
                        </span>
                    </div>
                </template>

                <!-- Editor -->
                <div class="mc-promo-editor-grid">
                    <div class="mc-promo-editor-col">
                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.internalLabelLabel }}
                        </label>
                        <q-input
                            outlined
                            dense
                            :debounce="SAVE_AFTER_TYPING_MS"
                            :model-value="p.internalLabel"
                            @update:model-value="patch(p, { internalLabel: String($event ?? '') })"
                        />

                        <label class="mc-promo-label">{{ common.type }}</label>
                        <div class="mc-promo-typegrid">
                            <q-btn
                                v-for="t in typeOptions"
                                :key="t.id"
                                class="mc-promo-typeopt"
                                flat
                                dense
                                no-caps
                                :label="t.label"
                                :class="{ active: p.type === t.id }"
                                @click="changeType(p, t.id)"
                            />
                        </div>

                        <label class="mc-promo-label">{{ msg.promotionsTab.valueLabel }}</label>
                        <p v-if="p.value === null" class="mc-promo-muted" role="alert">
                            {{ msg.promotionsTab.valueDamagedHint }}
                        </p>
                        <div v-else class="mc-promo-valrow">
                            <template v-if="p.type === 'percent' || p.type === 'amount'">
                                <q-input
                                    outlined
                                    dense
                                    :debounce="SAVE_AFTER_TYPING_MS"
                                    type="number"
                                    class="mc-promo-input--sm"
                                    :model-value="numValue(p)"
                                    @update:model-value="
                                        ifNumber($event, (value) => patch(p, { value }))
                                    "
                                />
                                <span class="mc-promo-muted">
                                    {{
                                        p.type === 'percent'
                                            ? msg.promotionsTab.percentUnit
                                            : amountUnit(msg.promotionsTab.amountUnit)
                                    }}
                                </span>
                            </template>
                            <template v-else-if="p.type === 'intro'">
                                <span class="mc-promo-muted">
                                    {{ msg.promotionsTab.introForPrefix }}
                                </span>
                                <q-input
                                    outlined
                                    dense
                                    :debounce="SAVE_AFTER_TYPING_MS"
                                    type="number"
                                    class="mc-promo-input--sm"
                                    :model-value="introMonths(p)"
                                    @update:model-value="
                                        ifNumber($event, (months) => patchIntro(p, { months }))
                                    "
                                />
                                <span class="mc-promo-muted">
                                    {{ msg.promotionsTab.introMonthsUnit }}
                                </span>
                                <q-input
                                    outlined
                                    dense
                                    :debounce="SAVE_AFTER_TYPING_MS"
                                    type="number"
                                    class="mc-promo-input--sm"
                                    :model-value="introPrice(p)"
                                    @update:model-value="
                                        ifNumber($event, (price) => patchIntro(p, { price }))
                                    "
                                />
                                <span class="mc-promo-muted">
                                    {{ amountUnit(msg.promotionsTab.introPriceUnit) }}
                                </span>
                            </template>
                            <template v-else>
                                <span class="mc-promo-muted">
                                    {{ msg.promotionsTab.freeMonthsPrefix }}
                                </span>
                                <q-input
                                    outlined
                                    dense
                                    :debounce="SAVE_AFTER_TYPING_MS"
                                    type="number"
                                    class="mc-promo-input--sm"
                                    :model-value="numValue(p)"
                                    @update:model-value="
                                        ifNumber($event, (value) => patch(p, { value }))
                                    "
                                />
                                <span class="mc-promo-muted">
                                    {{ msg.promotionsTab.freeMonthsUnit }}
                                </span>
                            </template>
                        </div>

                        <label class="mc-promo-label">
                            {{ common.validity }}
                        </label>
                        <div class="mc-promo-valrow">
                            <q-input
                                outlined
                                dense
                                :debounce="SAVE_AFTER_TYPING_MS"
                                type="date"
                                :model-value="p.validFrom"
                                @update:model-value="
                                    ifFilled($event, (validFrom) => patch(p, { validFrom }))
                                "
                            />
                            <span class="mc-promo-muted">→</span>
                            <q-input
                                outlined
                                dense
                                :debounce="SAVE_AFTER_TYPING_MS"
                                type="date"
                                :model-value="p.validTo"
                                @update:model-value="
                                    ifFilled($event, (validTo) => patch(p, { validTo }))
                                "
                            />
                        </div>

                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.billingCycleLabel }}
                        </label>
                        <div class="mc-promo-typegrid">
                            <q-btn
                                v-for="c in cycleOptions"
                                :key="c.id"
                                class="mc-promo-typeopt"
                                flat
                                dense
                                no-caps
                                :label="c.label"
                                :class="{ active: p.billingCycle === c.id }"
                                @click="patch(p, { billingCycle: c.id })"
                            />
                        </div>

                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.priorityLabel }}
                        </label>
                        <q-input
                            outlined
                            dense
                            :debounce="SAVE_AFTER_TYPING_MS"
                            type="number"
                            class="mc-promo-input--sm"
                            :model-value="p.priority"
                            @update:model-value="
                                ifNumber($event, (priority) => patch(p, { priority }))
                            "
                        />
                    </div>

                    <div class="mc-promo-editor-col">
                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.appliesToLabel }}
                        </label>
                        <div class="mc-promo-planlist">
                            <!-- @optionSurface
                                 A plan chip in a multi-select: label, key and selected state in one
                                 surface, repeated per plan. -->
                            <button
                                v-for="pl in plans"
                                :key="pl.key"
                                type="button"
                                class="mc-promo-planopt"
                                :class="{ active: p.appliesTo.includes(pl.key) }"
                                @click="toggleApply(p, pl.key)"
                            >
                                {{ pl.label }}
                                <code>{{ pl.key }}</code>
                            </button>
                        </div>

                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.localeRestrictionLabel }}
                        </label>
                        <div class="mc-promo-typegrid">
                            <q-btn
                                class="mc-promo-typeopt"
                                flat
                                dense
                                no-caps
                                :label="msg.promotionsTab.allLocales"
                                :class="{ active: !p.onlyLocales }"
                                @click="patch(p, { onlyLocales: null })"
                            />
                            <!-- @optionSurface
                                 A locale chip in a multi-select, same shape as the plan chips above it. -->
                            <button
                                v-for="l in activeLocales"
                                :key="l"
                                type="button"
                                class="mc-promo-typeopt"
                                :class="{ active: p.onlyLocales?.includes(l) }"
                                @click="toggleLocale(p, l)"
                            >
                                {{ msg.promotionsTab.onlyPrefix }} {{ l.toUpperCase() }}
                            </button>
                        </div>

                        <label class="mc-promo-label">
                            {{ msg.promotionsTab.translationsLabel }}
                        </label>
                        <div v-for="l in activeLocales" :key="l" class="mc-promo-i18n-block">
                            <span class="mc-promo-i18n-code">{{ l.toUpperCase() }}</span>
                            <span class="mc-promo-label">{{ msg.promotionsTab.badgeLabel }}</span>
                            <q-input
                                outlined
                                dense
                                :debounce="SAVE_AFTER_TYPING_MS"
                                :aria-label="`${msg.promotionsTab.badgeLabel} · ${l.toUpperCase()}`"
                                :placeholder="hintOfAnEmptyText(l)"
                                :model-value="p.i18n?.[l]?.badge || ''"
                                @update:model-value="patchI18n(p, l, 'badge', String($event ?? ''))"
                            />
                            <span class="mc-promo-label">
                                {{ msg.promotionsTab.fineprintLabel }}
                            </span>
                            <q-input
                                outlined
                                dense
                                :debounce="SAVE_AFTER_TYPING_MS"
                                :aria-label="`${msg.promotionsTab.fineprintLabel} · ${l.toUpperCase()}`"
                                :placeholder="hintOfAnEmptyText(l)"
                                :model-value="p.i18n?.[l]?.fineprint || ''"
                                @update:model-value="
                                    patchI18n(p, l, 'fineprint', String($event ?? ''))
                                "
                            />
                        </div>

                        <label class="mc-promo-label">{{ msg.promotionsTab.colorLabel }}</label>
                        <div class="mc-promo-colors">
                            <!-- @optionSurface
                                 A colour swatch that opens the picker — the button IS the colour, so a
                                 button chrome around it would hide what it shows. -->
                            <button
                                v-for="c in COLORS"
                                :key="c"
                                type="button"
                                class="mc-promo-colorbtn"
                                :class="{ active: p.color === c }"
                                :style="{ background: c }"
                                @click="patch(p, { color: c })"
                            />
                        </div>

                        <q-btn
                            class="mc-promo-delete"
                            flat
                            dense
                            no-caps
                            color="negative"
                            :label="msg.promotionsTab.delete"
                            :loading="deletingIds.includes(p.id)"
                            @click="remove(p)"
                        />
                    </div>
                </div>
            </AdminAccordion>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
    addDaysToDay,
    PROMOTION_FALLBACK_LOCALE,
    promoStatus,
    type CreatePromotionData,
    type PromotionBillingCycle,
    type PromotionI18n,
    type PromotionRow,
    type PromotionStatus,
    type PromotionType,
    type PromotionValue,
    type UpdatePromotionData,
} from '@saasicat/core';
import AdminAccordion from '../../ui/page/AdminAccordion.vue';
import { currencySign, formatCurrency } from '../../client/i18n/currency.js';
import { formatDay, formatMessage } from '../../client/i18n/format.js';
import { promotionTypeNames } from '../../client/promotion-type-names.js';
import { useInstallationDays } from '../../vue/use-installation-days.js';
import { useSuperAdminNotify } from '../../quasar/notify.js';
import {
    useAdminErrorText,
    useSaMessages,
    useSuperAdminI18n,
} from '../../vue/use-super-admin-i18n.js';

// Promotions tab of the Marketing Catalog. Standalone child
// component — the MarketingCatalogPage wires `usePromotions` and passes the
// list + CRUD callbacks through.

const props = defineProps<{
    promotions: PromotionRow[];
    /** Plan list for the `appliesTo` selection. */
    plans: Array<{ key: string; label: string }>;
    activeLocales: string[];
    /** Every language the catalogue may be written in, switched on or not. */
    availableLocales: string[];
    /** ISO 4217, as the prices of the page are written in. */
    currency: string;
    busy?: boolean;
    create: (data: CreatePromotionData) => Promise<PromotionRow>;
    update: (id: string, data: UpdatePromotionData) => Promise<PromotionRow>;
    /** Asks first, and says so where the server refuses. */
    remove: (promotion: PromotionRow) => Promise<void>;
    /** The promotions the server is deleting right now. */
    deletingIds: readonly string[];
}>();

const msg = useSaMessages('marketing');
const common = useSaMessages('common');
const days = useInstallationDays();
/** How long a new promotion runs unless the operator says otherwise. */
const PROMOTION_DEFAULT_DAYS = 30;
const { locale, intlLocale, messagesFor } = useSuperAdminI18n();
const notify = useSuperAdminNotify();
const errorText = useAdminErrorText();

const busy = computed(() => props.busy ?? false);
const expandedId = ref<string | null>(null);

// sa-disclosure-exempt(toggles `expandedId`, writes `aria-expanded`):
// the timeline bar is a second trigger for the accordion below it
//
// The disclosure itself IS an `AdminAccordion` — one per promotion, in the list
// below, with the `<button>` and the `aria-expanded` that come with it. What
// this file adds is a second way into the same row: the bar that charts it on
// the timeline. A Gantt segment positioned by date cannot be an accordion
// header, so there is nothing here to migrate onto one.
//
// The rule sees the click write `expandedId` and the accordion's `:open` read
// it, and from the source it cannot tell a second trigger from a hand-rolled
// disclosure. What its story is actually about — "four of the eight were a
// `<div>` with a click handler" — is fixed rather than exempted here: the bar
// is a `<button>` that reports whether the row it charts is open. It carries no
// `aria-controls`, because the body's id is generated inside `AdminAccordion`
// and never leaves it; the row's own header owns that relationship.

// One expression for "open this one, close whatever was open". The row and the
// timeline bar above it both open the same editor, and they used to say so in
// two copies of the same ternary.
function toggleExpanded(id: string): void {
    expandedId.value = expandedId.value === id ? null : id;
}

const PROMOTION_TYPES: readonly PromotionType[] = ['percent', 'amount', 'intro', 'freeMonths'];
const typeOptions = computed<Array<{ id: PromotionType; label: string }>>(() => {
    const names = promotionTypeNames(msg.value.promotionsTab);
    return PROMOTION_TYPES.map((id) => ({ id, label: names[id] }));
});
const cycleOptions = computed<Array<{ id: PromotionBillingCycle; label: string }>>(() => [
    { id: 'monthly', label: common.value.monthly },
    { id: 'yearly', label: common.value.yearly },
    { id: 'both', label: common.value.both },
]);
import { IDENTITY_ACCENT_VALUES } from '../../client/identity-accents.js';

// Concrete values, not tokens: every swatch here is PATCHed to
// `/catalog/promotions` and stored, and the DTO caps `color` at 16 characters.
const COLORS = IDENTITY_ACCENT_VALUES;

const today = new Date();

function statusOf(p: PromotionRow): PromotionStatus {
    return promoStatus(p, today);
}
function statusLabel(s: PromotionStatus): string {
    if (s === 'active') return msg.value.promotionsTab.statusActive;
    if (s === 'scheduled') return msg.value.promotionsTab.statusScheduled;
    return msg.value.promotionsTab.statusExpired;
}

const counts = computed(() => ({
    active: props.promotions.filter((p) => statusOf(p) === 'active').length,
    scheduled: props.promotions.filter((p) => statusOf(p) === 'scheduled').length,
    expired: props.promotions.filter((p) => statusOf(p) === 'expired').length,
}));

const sortedPromotions = computed(() => {
    const order: Record<PromotionStatus, number> = { active: 0, scheduled: 1, expired: 2 };
    return [...props.promotions].sort((a, b) => {
        const d = order[statusOf(a)] - order[statusOf(b)];
        if (d !== 0) return d;
        return new Date(a.validFrom).getTime() - new Date(b.validFrom).getTime();
    });
});

function amount(value: number): string {
    return formatCurrency(value, locale.value, props.currency);
}
/** The words beside a field that takes an amount. */
function amountUnit(text: string): string {
    return formatMessage(text, { currency: currencySign(locale.value, props.currency) });
}
/** What prospects of `language` read where the field stays empty (`promotionTextsFor`). */
function hintOfAnEmptyText(language: string): string | undefined {
    return language === PROMOTION_FALLBACK_LOCALE
        ? undefined
        : msg.value.promotionsTab.emptyTextHint;
}
function typeChip(p: PromotionRow): string {
    if (p.value === null) return msg.value.promotionsTab.chipDamaged;
    if (p.type === 'percent' && typeof p.value === 'number') return `−${p.value}%`;
    if (p.type === 'amount' && typeof p.value === 'number') return `−${amount(p.value)}`;
    if (p.type === 'intro' && typeof p.value === 'object') {
        return formatMessage(msg.value.promotionsTab.chipIntro, {
            price: amount(p.value.price),
            months: p.value.months,
        });
    }
    if (p.type === 'freeMonths' && typeof p.value === 'number') {
        return formatMessage(msg.value.promotionsTab.chipFreeMonths, { months: p.value });
    }
    return p.type;
}
/** The first and the last day it runs, as the reader writes a day. */
function periodOf({ validFrom, validTo }: PromotionRow): string {
    return `${formatDay(validFrom, intlLocale.value)} → ${formatDay(validTo, intlLocale.value)}`;
}
function cycleLabel(c: PromotionBillingCycle): string {
    if (c === 'both') return msg.value.promotionsTab.cycleBothShort;
    if (c === 'monthly') return msg.value.promotionsTab.cycleMonthlyShort;
    return msg.value.promotionsTab.cycleYearlyShort;
}

// ─── Timeline ───
const axisStart = computed(() => {
    const dates = props.promotions.flatMap((p) => [
        new Date(p.validFrom).getTime(),
        new Date(p.validTo).getTime(),
    ]);
    const min = Math.min(today.getTime(), ...dates);
    return new Date(min - 30 * 86400000);
});
const axisEnd = computed(() => {
    const dates = props.promotions.flatMap((p) => [
        new Date(p.validFrom).getTime(),
        new Date(p.validTo).getTime(),
    ]);
    const max = Math.max(today.getTime(), ...dates);
    return new Date(max + 30 * 86400000);
});
function pct(d: Date | string): number {
    const span = axisEnd.value.getTime() - axisStart.value.getTime();
    if (span <= 0) return 0;
    const v = ((new Date(d).getTime() - axisStart.value.getTime()) / span) * 100;
    return Math.max(0, Math.min(100, v));
}
const todayX = computed(() => pct(today));
function tickLabel(d: Date): string {
    // The month of the tick as the axis built it, written from its UTC midnight in UTC.
    const month = new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1)).toLocaleDateString(
        intlLocale.value,
        { month: 'short', timeZone: 'UTC' },
    );
    return `${month} ${d.getFullYear()}`;
}
const ticks = computed(() => {
    const out: Array<{ x: number; label: string }> = [];
    const start = axisStart.value;
    const end = axisEnd.value;
    const d = new Date(Date.UTC(start.getFullYear(), start.getMonth(), 1));
    while (d <= end) {
        if (d.getMonth() % 3 === 0) {
            out.push({ x: pct(d), label: tickLabel(d) });
        }
        d.setMonth(d.getMonth() + 1);
    }
    return out;
});
const ROW_H = 26;
const bars = computed(() => {
    const rows: Array<Array<{ from: number; to: number }>> = [];
    return sortedPromotions.value.map((p) => {
        const left = pct(p.validFrom);
        const right = pct(p.validTo);
        let rowIdx = rows.findIndex(
            (r) => !r.some((b) => !(b.to < left - 1 || b.from > right + 1)),
        );
        if (rowIdx === -1) {
            rowIdx = rows.length;
            rows.push([]);
        }
        rows[rowIdx].push({ from: left, to: right });
        return {
            id: p.id,
            label: p.internalLabel,
            color: p.color,
            status: statusOf(p),
            period: periodOf(p),
            left,
            width: Math.max(2, right - left),
            top: 8 + rowIdx * ROW_H,
        };
    });
});
const timelineHeight = computed(() => {
    const rowCount = Math.max(1, ...bars.value.map((b) => (b.top - 8) / ROW_H + 1));
    return 16 + rowCount * ROW_H + 22;
});

// ─── Mutations ───
/** A typed field saves once the typing pauses or the field is left, not with every key. */
const SAVE_AFTER_TYPING_MS = 600;

/**
 * Hands `save` what a field holds that cannot be left empty. A number or a date
 * being retyped is empty in between, a day half typed included, and saves
 * nothing then.
 */
function ifFilled(typed: string | number | null, save: (text: string) => void): void {
    const text = String(typed ?? '');
    if (text !== '') save(text);
}
function ifNumber(typed: string | number | null, save: (value: number) => void): void {
    ifFilled(typed, (text) => {
        const value = Number(text);
        if (Number.isFinite(value)) save(value);
    });
}
function numValue(p: PromotionRow): number {
    return typeof p.value === 'number' ? p.value : 0;
}
function introPrice(p: PromotionRow): number {
    return typeof p.value === 'object' && p.value !== null ? p.value.price : 0;
}
function introMonths(p: PromotionRow): number {
    return typeof p.value === 'object' && p.value !== null ? p.value.months : 0;
}

async function patch(p: PromotionRow, data: UpdatePromotionData): Promise<void> {
    try {
        await props.update(p.id, data);
    } catch (err) {
        notify('negative', errorText(err));
    }
}
function patchIntro(p: PromotionRow, changed: { price?: number; months?: number }): void {
    const base =
        typeof p.value === 'object' && p.value !== null ? p.value : { price: 0, months: 3 };
    patch(p, { value: { ...base, ...changed } });
}
function changeType(p: PromotionRow, type: PromotionType): void {
    let value: PromotionValue = 10;
    if (type === 'intro') value = { price: 9, months: 3 };
    if (type === 'freeMonths') value = 2;
    patch(p, { type, value });
}
function toggleApply(p: PromotionRow, planKey: string): void {
    const has = p.appliesTo.includes(planKey);
    patch(p, {
        appliesTo: has ? p.appliesTo.filter((k) => k !== planKey) : [...p.appliesTo, planKey],
    });
}
function toggleLocale(p: PromotionRow, locale: string): void {
    const cur = p.onlyLocales ?? [];
    const next = cur.includes(locale) ? cur.filter((l) => l !== locale) : [...cur, locale];
    patch(p, { onlyLocales: next.length === 0 ? null : next });
}
function patchI18n(
    p: PromotionRow,
    locale: string,
    field: 'badge' | 'fineprint',
    value: string,
): void {
    const i18n = { ...p.i18n };
    const entry = { ...i18n[locale] };
    if (value) entry[field] = value;
    else delete entry[field];
    i18n[locale] = entry;
    patch(p, { i18n });
}

/**
 * Prospects read it, so each language gets its own word and not the operator's.
 * Languages switched off get theirs too: one switched on later is read at once,
 * and a badge missing there would be missing on the price page.
 */
function badgesOfANewPromotion(): PromotionI18n {
    return Object.fromEntries(
        props.availableLocales.map((language) => [
            language,
            { badge: messagesFor(language).marketing.preview.promoBadgeFallback },
        ]),
    );
}

async function onAdd(): Promise<void> {
    try {
        const created = await props.create({
            internalLabel: msg.value.promotionsTab.newPromotionLabel,
            type: 'percent',
            value: 10,
            appliesTo: [],
            billingCycle: 'both',
            validFrom: days.today(),
            validTo: addDaysToDay(days.today(), PROMOTION_DEFAULT_DAYS),
            priority: 5,
            color: IDENTITY_ACCENT_VALUES[0],
            i18n: badgesOfANewPromotion(),
        });
        expandedId.value = created.id;
    } catch (err) {
        notify('negative', errorText(err));
    }
}
</script>

<style scoped>
.mc-promo {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.mc-promo-head {
    display: flex;
    align-items: center;
    gap: var(--sa-space-5);
}
.mc-promo-head-text {
    flex: 1;
}
.mc-promo-title {
    font-size: var(--sa-text-lg);
    font-weight: 700;
}
.mc-promo-subtitle {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
}
.mc-promo-stats {
    display: flex;
    gap: var(--sa-space-3);
}
.mc-promo-stat {
    font-size: var(--sa-text-xs);
    font-weight: 600;
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-secondary);
}
.mc-promo-stat.active {
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
}
.mc-promo-stat.scheduled {
    background: var(--sa-color-scheduled-surface);
    color: var(--sa-color-scheduled-fg);
}
.mc-promo-stat.expired {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-subtle);
}
.mc-promo-timeline {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-tile);
    padding: var(--sa-space-4) var(--sa-space-4);
}
.mc-promo-timeline-head {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-muted);
    margin-bottom: var(--sa-space-2);
}
.mc-promo-timeline-chart {
    position: relative;
    border-left: 1px solid var(--sa-color-border);
}
.mc-promo-tick {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--sa-color-border-soft);
}
.mc-promo-tick-label {
    position: absolute;
    bottom: 0;
    left: var(--sa-space-1);
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-fg-subtle);
    white-space: nowrap;
}
.mc-promo-today {
    position: absolute;
    top: 0;
    bottom: var(--sa-space-5);
    width: 0;
    border-left: 2px dashed var(--sa-color-negative-strong);
}
.mc-promo-today span {
    position: absolute;
    top: calc(-1 * var(--sa-space-1));
    left: var(--sa-space-1);
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-negative-strong);
    font-weight: 700;
}
/* A `<button>` wearing a bar: the browser's own button chrome would draw a
 * border and a background over the promotion colour the row is identified by. */
.mc-promo-bar {
    position: absolute;
    height: 20px;
    border: 0;
    padding: 0;
    border-radius: var(--sa-radius-badge);
    cursor: pointer;
    display: flex;
    align-items: center;
    overflow: hidden;
    opacity: 0.92;
    font: inherit;
    text-align: left;
}
.mc-promo-bar.expired {
    opacity: 0.45;
}
.mc-promo-bar-label {
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-fg-on-accent);
    font-weight: 600;
    padding: 0 var(--sa-space-2);
    white-space: nowrap;
}
.mc-promo-empty {
    padding: var(--sa-space-7);
    text-align: center;
    color: var(--sa-color-fg-subtle);
    font-size: var(--sa-text-md);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-tile);
}
.mc-promo-list {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
/* Only what a PROMOTION puts in the header. The surface, border, radius, the
 * padding, the open border and the hover feedback are `AdminAccordion`'s — this
 * row used to state its own, and the editor below it stated a second, matching
 * set so the two would read as one block. They were separated by the list's 6px
 * gap all along. */
.mc-promo-row {
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
}
.mc-promo-color {
    width: 10px;
    height: 28px;
    border-radius: var(--sa-radius-badge);
    flex-shrink: 0;
}
.mc-promo-row-main {
    flex: 1;
    min-width: 0;
}
.mc-promo-row-title {
    font-size: var(--sa-text-md);
    font-weight: 600;
}
.mc-promo-row-sub {
    display: flex;
    gap: var(--sa-space-2);
    align-items: center;
    flex-wrap: wrap;
    margin-top: var(--sa-space-1);
}
.mc-promo-typechip {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-accent-strong);
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
}
.mc-promo-planchip {
    font-size: var(--sa-text-2xs);
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-secondary);
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
}
.mc-promo-muted {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
.mc-promo-row-when {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-muted);
    text-align: right;
}
.mc-promo-cycle {
    display: block;
    color: var(--sa-color-fg-subtle);
}
.mc-promo-status {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    text-transform: uppercase;
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-badge);
}
.mc-promo-status.active {
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
}
.mc-promo-status.scheduled {
    background: var(--sa-color-scheduled-surface);
    color: var(--sa-color-scheduled-fg);
}
.mc-promo-status.expired {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-subtle);
}
.mc-promo-editor-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--sa-space-5);
}
.mc-promo-editor-col {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.mc-promo-label {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
    color: var(--sa-color-fg-secondary);
    margin-top: var(--sa-space-2);
}
/* A width, not a look: the look comes from the theme's `field.css`. */
.mc-promo-input--sm {
    max-width: 90px;
}
.mc-promo-valrow {
    display: flex;
    gap: var(--sa-space-3);
    align-items: center;
}
.mc-promo-typegrid {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-2);
}
.mc-promo-typeopt {
    border: 1px solid var(--sa-color-border-strong);
    background: var(--sa-color-bg-surface);
    color: var(--sa-color-fg-body);
    border-radius: var(--sa-radius-badge);
    padding: var(--sa-space-2) var(--sa-space-3);
    font-size: var(--sa-text-sm);
    cursor: pointer;
}
.mc-promo-typeopt.active {
    border-color: var(--sa-color-accent);
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-accent-strong);
    font-weight: 600;
}
.mc-promo-planlist {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.mc-promo-planopt {
    display: flex;
    justify-content: space-between;
    border: 1px solid var(--sa-color-border-strong);
    background: var(--sa-color-bg-surface);
    color: var(--sa-color-fg-body);
    border-radius: var(--sa-radius-badge);
    padding: var(--sa-space-2) var(--sa-space-3);
    font-size: var(--sa-text-sm);
    cursor: pointer;
}
.mc-promo-planopt.active {
    border-color: var(--sa-color-accent);
    background: var(--sa-color-accent-surface-strong);
}
.mc-promo-planopt code {
    color: var(--sa-color-fg-secondary);
    font-size: var(--sa-text-2xs);
}
.mc-promo-i18n-block {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
    padding: var(--sa-space-3);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    background: var(--sa-color-bg-surface);
}
.mc-promo-i18n-code {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    background: var(--sa-color-border-soft);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-badge);
    align-self: flex-start;
}
.mc-promo-colors {
    display: flex;
    gap: var(--sa-space-2);
}
.mc-promo-colorbtn {
    width: 24px;
    height: 24px;
    border-radius: var(--sa-radius-badge);
    border: 2px solid transparent;
    cursor: pointer;
}
.mc-promo-colorbtn.active {
    border-color: var(--sa-color-fg-heading);
}
.mc-promo-delete {
    margin-top: var(--sa-space-4);
    align-self: flex-start;
    border: 1px solid var(--sa-color-negative-border);
    background: var(--sa-color-negative-surface);
    color: var(--sa-color-negative-fg);
    font-weight: 600;
    font-size: var(--sa-text-sm);
    padding: var(--sa-space-2) var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    cursor: pointer;
}

@media (max-width: 1023.98px) {
    .mc-promo-head,
    .mc-promo-valrow {
        flex-wrap: wrap;
    }
    .mc-promo-editor-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

@media (max-width: 599.98px) {
    .mc-promo-head-text {
        flex-basis: 100%;
    }
    /* What a promotion is stands on the first line, when it runs below it. */
    .mc-promo-row {
        flex-wrap: wrap;
    }
    .mc-promo-row-main {
        flex-basis: calc(100% - var(--sa-space-7));
    }
    .mc-promo-row-when {
        flex: 1;
        text-align: left;
    }
}
</style>
