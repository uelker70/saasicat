<template>
    <div class="sa-plan-list">
        <!-- List wrapper -->
        <div class="sa-plan-list-wrap">
            <div class="sa-plan-list-toolbar">
                <q-input
                    v-model="search"
                    dense
                    outlined
                    clearable
                    :placeholder="msg.list.searchPlaceholder"
                >
                    <template #prepend><q-icon name="search" /></template>
                </q-input>
                <div class="sa-plan-list-sortinfo">{{ msg.list.sortedBy }}</div>
            </div>

            <!-- The names of the columns, for the eye alone: every value carries its
                 own, which is what assistive technology reads. -->
            <div class="sa-plan-list-list-head" aria-hidden="true">
                <div>{{ msg.list.columnPlan }}</div>
                <div class="sa-plan-list-state">
                    <div>{{ common.status }}</div>
                    <div>{{ msg.list.columnVersion }}</div>
                </div>
                <div>{{ msg.list.columnPrice }}</div>
                <div>{{ msg.list.columnTenants }}</div>
            </div>

            <div v-if="filteredPlans.length === 0" class="sa-plan-list-empty">
                {{ emptyText }}
            </div>

            <ul v-else class="sa-plan-list-list" role="list">
                <li v-for="p in filteredPlans" :key="p.plan.id" class="sa-plan-list-plan">
                    <!-- The plan with the version on sale, else the next one, else none -->
                    <div
                        :class="[
                            'sa-plan-list-row',
                            { 'sa-plan-list-row--new': highlightPlanKey === p.planKey },
                        ]"
                        @click="$emit('openPlan', p.plan)"
                    >
                        <div class="sa-plan-list-cell sa-plan-list-cell--name">
                            <div
                                class="sa-plan-list-plan-mark"
                                :style="identityChipStyle(planAccent(p.planKey))"
                            >
                                {{ p.planKey.slice(0, 3) }}
                            </div>
                            <div class="sa-plan-list-plan-title">
                                {{ p.label }}
                                <span
                                    v-if="highlightPlanKey === p.planKey"
                                    class="sa-plan-list-chip sa-plan-list-chip--new"
                                    >{{ msg.list.badgeNew }}</span
                                >
                            </div>
                            <div
                                v-if="p.description"
                                class="sa-plan-list-plan-desc"
                                :title="p.description"
                            >
                                {{ p.description }}
                            </div>
                        </div>

                        <div class="sa-plan-list-state">
                            <div class="sa-plan-list-cell">
                                <span class="sa-plan-list-label">{{ common.status }}</span>
                                <div class="sa-plan-list-value sa-plan-list-value--status">
                                    <template v-if="p.onSale">
                                        <span
                                            class="sa-plan-list-chip sa-plan-list-chip--live sa-plan-list-chip--dot"
                                            >{{ saleText(p.onSale) }}</span
                                        >
                                        <span
                                            v-if="!p.onSale.marketed"
                                            class="sa-plan-list-chip sa-plan-list-chip--supersed sa-plan-list-chip--tiny"
                                            >{{ msg.list.chipPrivate }}</span
                                        >
                                    </template>
                                    <span
                                        v-else-if="p.primary && p.primary.publishedAt"
                                        class="sa-plan-list-chip sa-plan-list-chip--scheduled sa-plan-list-chip--dot"
                                        >{{ saleText(p.primary) }}</span
                                    >
                                    <span
                                        v-else
                                        class="sa-plan-list-chip sa-plan-list-chip--supersed sa-plan-list-chip--dot"
                                        >{{
                                            p.versionsKnown
                                                ? msg.list.chipNothingOnSale
                                                : msg.page.versionsUnknown
                                        }}</span
                                    >
                                </div>
                            </div>

                            <div class="sa-plan-list-cell">
                                <span class="sa-plan-list-label">{{ msg.list.columnVersion }}</span>
                                <div class="sa-plan-list-value">
                                    <div class="sa-plan-list-version-num">
                                        {{ p.primary ? `v${p.primary.version}` : '—' }}
                                    </div>
                                    <div
                                        v-if="p.primary?.validFrom"
                                        class="sa-plan-list-version-sub"
                                    >
                                        {{
                                            validityRange(
                                                p.onSale ? msg.list.since : msg.list.from,
                                                p.primary.validFrom,
                                                p.primary.validUntil,
                                            )
                                        }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="sa-plan-list-cell">
                            <span class="sa-plan-list-label">{{ msg.list.columnPrice }}</span>
                            <div class="sa-plan-list-value">
                                <span v-if="!p.primary" class="sa-plan-list-price-text">—</span>
                                <span
                                    v-else-if="isFree(p.primary)"
                                    class="sa-plan-list-price-text"
                                    >{{ msg.list.priceFree }}</span
                                >
                                <template v-else>
                                    <div>
                                        <span class="sa-plan-list-price-big">{{
                                            formatMoney(p.primary.monthlyNet)
                                        }}</span>
                                        <span class="sa-plan-list-price-unit">{{
                                            ' ' + msg.list.perMonthShort
                                        }}</span>
                                    </div>
                                    <div class="sa-plan-list-price-sub">
                                        {{ formatMoney(p.primary.yearlyNet) }}
                                        <span class="sa-plan-list-price-unit">{{
                                            msg.list.perYearShort
                                        }}</span>
                                    </div>
                                </template>
                            </div>
                        </div>

                        <div class="sa-plan-list-cell">
                            <span class="sa-plan-list-label">{{ msg.list.columnTenants }}</span>
                            <div class="sa-plan-list-value sa-plan-list-value--tenants">
                                <span class="sa-plan-list-tenant-num">{{
                                    p.tenantCount.toLocaleString(intlLocale)
                                }}</span>
                                <div class="sa-plan-list-tenant-bar">
                                    <div
                                        class="sa-plan-list-tenant-bar-fill"
                                        :style="{
                                            width: tenantBarWidth(p.tenantCount),
                                            background: planAccent(p.planKey),
                                        }"
                                    />
                                </div>
                            </div>
                        </div>

                        <div class="sa-plan-list-actions" @click.stop>
                            <!-- What can be done with a plan hangs on its versions, so
                                 one whose versions were not read can only be opened. -->
                            <template v-if="p.versionsKnown">
                                <q-btn
                                    v-if="hasAnyPublished(p)"
                                    flat
                                    dense
                                    no-caps
                                    disable
                                    :title="msg.list.actionDeleteBlocked"
                                >
                                    <q-icon name="lock" />
                                </q-btn>
                                <q-btn
                                    v-else
                                    flat
                                    dense
                                    no-caps
                                    color="negative"
                                    :title="msg.list.actionDeletePlan"
                                    @click="$emit('archivePlan', p.plan, false)"
                                >
                                    <q-icon name="delete" />
                                </q-btn>
                                <q-btn
                                    flat
                                    dense
                                    no-caps
                                    :title="msg.list.actionClonePlan"
                                    @click="$emit('clonePlan', p.plan)"
                                >
                                    <q-icon name="content_copy" />
                                </q-btn>
                                <q-btn
                                    flat
                                    dense
                                    no-caps
                                    :title="
                                        p.onSale
                                            ? msg.list.actionNewVersion
                                            : msg.list.actionOpenPlan
                                    "
                                    :disable="!!p.draft"
                                    @click="onNewVersion(p)"
                                >
                                    <q-icon name="edit" />
                                </q-btn>
                            </template>
                            <q-btn
                                flat
                                dense
                                no-caps
                                :title="msg.list.actionOpenPlan"
                                @click="$emit('openPlan', p.plan)"
                            >
                                <q-icon name="chevron_right" />
                            </q-btn>
                        </div>
                    </div>

                    <!-- Drafts and versions on sale from a later day, as part of their plan -->
                    <div
                        v-for="sub in p.subRows"
                        :key="sub.id"
                        class="sa-plan-list-row sa-plan-list-row--sub"
                        @click="$emit('openPlan', p.plan)"
                    >
                        <div class="sa-plan-list-cell sa-plan-list-cell--sub-name">
                            <span class="sa-plan-list-sub-elbow" aria-hidden="true" />
                            <div class="sa-plan-list-sub-desc" :title="sub.changeNote ?? undefined">
                                {{ sub.changeNote || msg.list.noChangeNote }}
                            </div>
                        </div>

                        <div class="sa-plan-list-state">
                            <div class="sa-plan-list-cell">
                                <span class="sa-plan-list-label">{{ common.status }}</span>
                                <div class="sa-plan-list-value sa-plan-list-value--status">
                                    <span
                                        :class="[
                                            'sa-plan-list-chip',
                                            sub.publishedAt === null
                                                ? 'sa-plan-list-chip--draft'
                                                : 'sa-plan-list-chip--scheduled',
                                            'sa-plan-list-chip--dot',
                                            'sa-plan-list-chip--tiny',
                                        ]"
                                        >{{ saleText(sub) }}</span
                                    >
                                </div>
                            </div>

                            <div class="sa-plan-list-cell">
                                <span class="sa-plan-list-label">{{ msg.list.columnVersion }}</span>
                                <div class="sa-plan-list-value">
                                    <div
                                        class="sa-plan-list-version-num sa-plan-list-version-num--sub"
                                    >
                                        v{{ sub.version }}
                                    </div>
                                    <div v-if="sub.validFrom" class="sa-plan-list-version-sub">
                                        {{
                                            validityRange(
                                                msg.list.from,
                                                sub.validFrom,
                                                sub.validUntil,
                                            )
                                        }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="sa-plan-list-cell">
                            <span class="sa-plan-list-label">{{ msg.list.columnPrice }}</span>
                            <div class="sa-plan-list-value">
                                <span v-if="isFree(sub)" class="sa-plan-list-price-text">{{
                                    msg.list.priceFree
                                }}</span>
                                <template v-else>
                                    <div>
                                        <span class="sa-plan-list-price-big">{{
                                            formatMoney(sub.monthlyNet)
                                        }}</span>
                                        <span class="sa-plan-list-price-unit">{{
                                            ' ' + msg.list.perMonthShort
                                        }}</span>
                                    </div>
                                    <div class="sa-plan-list-price-sub">
                                        {{ formatMoney(sub.yearlyNet) }}
                                        <span class="sa-plan-list-price-unit">{{
                                            msg.list.perYearShort
                                        }}</span>
                                    </div>
                                </template>
                            </div>
                        </div>

                        <div class="sa-plan-list-actions" @click.stop>
                            <q-btn
                                v-if="sub.publishedAt === null"
                                flat
                                dense
                                no-caps
                                color="negative"
                                :title="discardDraftTitle(sub.version)"
                                @click="$emit('discardDraft', p.plan, sub)"
                            >
                                <q-icon name="delete" />
                            </q-btn>
                            <q-btn
                                v-if="sub.publishedAt === null"
                                flat
                                dense
                                no-caps
                                :title="msg.list.actionEditDraft"
                                @click="$emit('editDraft', p.plan, sub)"
                            >
                                <q-icon name="edit" />
                            </q-btn>
                            <q-btn
                                flat
                                dense
                                no-caps
                                :title="msg.list.actionOpenPlan"
                                @click="$emit('openPlan', p.plan)"
                            >
                                <q-icon name="chevron_right" />
                            </q-btn>
                        </div>
                    </div>
                </li>
            </ul>
        </div>
    </div>
</template>

<script setup lang="ts">
import { resolvePlans, type ResolvedPlan } from '../../client/resolve-plans.js';
import { computed, ref } from 'vue';
import type { PlanRow, PlanVersionRow } from '@saasicat/core';
import { identityAccentFor, identityChipStyle } from '../../client/identity-accents.js';
import { formatMessage } from '../../client/i18n/format.js';
import { formatStoredDay } from '../../client/installation-day.js';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import { useVersionSaleText } from '../../vue/use-version-sale-text.js';

// The plans of the platform, the first thing PlansPage shows. Each plan stands
// with the version on sale; its scheduled versions and its drafts follow below
// it as part of the same entry, each with its own values and actions.

const props = withDefaults(
    defineProps<{
        plans: PlanRow[];
        versionsByPlanId: Record<string, PlanVersionRow[]>;
        tenantCountsByPlanKey?: Record<string, number>;
        planAccents?: Record<string, string>;
        /** Plan key that was last created/updated — gets the "NEW" badge and the row flash. */
        highlightPlanKey?: string | null;
    }>(),
    {
        tenantCountsByPlanKey: () => ({}),
        planAccents: () => ({}),
        highlightPlanKey: null,
    },
);

const emit = defineEmits<{
    (e: 'openPlan', plan: PlanRow): void;
    (e: 'clonePlan', plan: PlanRow): void;
    (e: 'newVersion', plan: PlanRow, basis: PlanVersionRow): void;
    (e: 'editDraft', plan: PlanRow, draft: PlanVersionRow): void;
    (e: 'discardDraft', plan: PlanRow, draft: PlanVersionRow): void;
    (e: 'archivePlan', plan: PlanRow, hasLive: boolean): void;
}>();

const msg = useSaMessages('plans');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();
const common = useSaMessages('common');
const saleText = useVersionSaleText();

// `clearable` emits null, not '' — see Quasar's use-field clearValue().
const search = ref<string | null>('');

function planAccent(planKey: string): string {
    return identityAccentFor(
        planKey,
        props.planAccents,
        props.plans.findIndex((p) => p.planKey === planKey),
    );
}

const resolvedPlans = computed(() =>
    resolvePlans({
        plans: props.plans,
        versionsByPlanId: props.versionsByPlanId,
        tenantCountsByPlanKey: props.tenantCountsByPlanKey,
    }),
);

// A plan with nothing on sale, nothing scheduled and no draft is hidden —
// the admin listing shows what is sold now or will be.
const listedPlans = computed(() => resolvedPlans.value.filter((p) => !p.allExpired));
const filteredPlans = computed(() => {
    const q = (search.value ?? '').trim().toLocaleLowerCase(intlLocale.value);
    if (!q) return listedPlans.value;
    return listedPlans.value.filter(
        (p) =>
            p.planKey.toLocaleLowerCase(intlLocale.value).includes(q) ||
            p.label.toLocaleLowerCase(intlLocale.value).includes(q),
    );
});

const emptyText = computed(() => {
    const { emptyNoPlans, emptyAllOffSale, emptyNoMatch } = msg.value.list;
    if (resolvedPlans.value.length === 0) return emptyNoPlans;
    if (listedPlans.value.length === 0) return emptyAllOffSale;
    return formatMessage(emptyNoMatch, { query: (search.value ?? '').trim() });
});

function validityRange(prefix: string, validFrom: string, validUntil: string | null): string {
    const range = `${prefix} ${formatStoredDay(validFrom, intlLocale.value)}`;
    if (!validUntil) return range;
    return `${range} ${msg.value.list.until} ${formatStoredDay(validUntil, intlLocale.value)}`;
}

function discardDraftTitle(version: number): string {
    return formatMessage(msg.value.list.actionDiscardDraft, { version });
}

function isFree(version: PlanVersionRow): boolean {
    return Number(version.monthlyNet) === 0 && Number(version.yearlyNet) === 0;
}

function formatMoney(raw: string | number): string {
    const num = typeof raw === 'string' ? Number(raw) : raw;
    if (!Number.isFinite(num)) return String(raw);
    return currency.money(num);
}

function tenantBarWidth(count: number): string {
    if (count <= 0) return '0%';
    return `${Math.min(100, count / 1.5)}%`;
}

function onNewVersion(row: ResolvedPlan<PlanRow, PlanVersionRow>): void {
    if (row.draft) return; // already an open draft → no new one
    const basis = row.onSale;
    if (!basis) {
        // nothing on sale: via the cockpit path
        emit('openPlan', row.plan);
        return;
    }
    emit('newVersion', row.plan, basis);
}

function hasAnyPublished(row: ResolvedPlan<PlanRow, PlanVersionRow>): boolean {
    // Superseded or expired counts too — the plan root stays in the DB
    // forever for contract-protection P1 reasons.
    const versions = props.versionsByPlanId[row.plan.id] ?? [];
    return versions.some((v) => v.publishedAt !== null);
}
</script>

<style scoped>
/* The list reflows on ITS OWN width, not the window's: the menu, the page and
 * the section around it take their share first. The base is the widest form, a
 * table; the `@container` rules at the end of this block take over from there. */
.sa-plan-list {
    container: plan-list / inline-size;
    background: var(--sa-color-bg-surface);
    color: var(--sa-color-fg-heading);
    font-family: var(--sa-font-body);
}

.sa-plan-list-wrap {
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-tile);
    /* For the corners of the tinted bands inside; nothing is wider than this. */
    overflow: hidden;
}
.sa-plan-list-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sa-space-3) var(--sa-space-4);
    padding: var(--sa-space-4) var(--sa-space-5);
    border-bottom: 1px solid var(--sa-color-border);
    background: var(--sa-color-bg-sunken);
}
/* The search takes the row; the sort hint keeps its content width, or stands
 * below where the two do not fit side by side. */
.sa-plan-list-toolbar > .q-field {
    flex: 1 1 200px;
    min-width: 0;
}
.sa-plan-list-sortinfo {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
}
.sa-plan-list-empty {
    padding: var(--sa-space-8) var(--sa-space-7);
    text-align: center;
    color: var(--sa-color-fg-subtle);
    font-style: italic;
    font-size: var(--sa-text-md);
    overflow-wrap: anywhere;
}

/* ── The table ──────────────────────────────────────────────────────
 * Every row is a grid of its own. The columns line up because no track asks
 * its content for a width. */
.sa-plan-list-list {
    list-style: none;
    margin: 0;
    padding: 0;
}
.sa-plan-list-list-head,
.sa-plan-list-row {
    display: grid;
    grid-template-columns:
        minmax(0, 2.25fr) minmax(0, 1.95fr) minmax(0, 1.15fr) minmax(0, 1.35fr) minmax(0, 1fr)
        124px;
    column-gap: var(--sa-space-5);
    align-items: center;
    padding: var(--sa-space-4) var(--sa-space-5);
}
.sa-plan-list-list-head {
    padding-block: var(--sa-space-3);
    background: var(--sa-color-bg-surface-raised);
    color: var(--sa-color-fg-secondary);
    border-bottom: 1px solid var(--sa-color-border);
}
.sa-plan-list-list-head,
.sa-plan-list-label {
    font-size: var(--sa-text-xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    font-weight: 700;
}
/* Status and version are two columns here and one below the widest form. */
.sa-plan-list-state {
    display: contents;
}
.sa-plan-list-row {
    cursor: pointer;
    transition: background 0.12s;
}
.sa-plan-list-plan + .sa-plan-list-plan > .sa-plan-list-row:first-child,
.sa-plan-list-row--sub {
    border-top: 1px solid var(--sa-color-border-soft);
}
/* The soft line is the colour of this surface in the dark theme. */
.sa-plan-list-row--sub {
    border-top-color: var(--sa-color-border);
}
.sa-plan-list-row:hover {
    background: var(--sa-color-bg-surface-raised);
}
.sa-plan-list-row--sub {
    background: var(--sa-color-bg-surface-raised);
    padding-block: var(--sa-space-3);
}
.sa-plan-list-row--sub:hover {
    background: var(--sa-color-border-soft);
}
.sa-plan-list-row--new,
.sa-plan-list-row--new:hover {
    background: var(--sa-color-positive-surface);
    animation: sa-plan-list-flashNew 2.4s ease-out;
}
@keyframes sa-plan-list-flashNew {
    0% {
        background: var(--sa-color-positive-surface-strong);
    }
}

/* A long word, or an amount with more digits than its column, breaks inside
 * the column rather than leaving it. */
.sa-plan-list-cell {
    min-width: 0;
    overflow-wrap: anywhere;
}
/* Read, not seen: the column says it. */
.sa-plan-list-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    color: var(--sa-color-fg-muted);
}

/* ── Plan and version ───────────────────────────────────────────── */
.sa-plan-list-cell--name {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: var(--sa-space-4);
    align-items: center;
}
.sa-plan-list-plan-mark {
    grid-row: 1 / 3;
    width: 36px;
    height: 36px;
    border-radius: var(--sa-radius-field);
    display: grid;
    place-items: center;
    font: 700 var(--sa-text-xs) var(--sa-font-mono);
    letter-spacing: var(--sa-tracking-wide);
    border: 1px solid;
}
.sa-plan-list-plan-title {
    font-size: var(--sa-text-lg);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
}
/* Without a description the name stands beside the middle of the mark. */
.sa-plan-list-plan-title:last-child {
    grid-row: 1 / 3;
}
.sa-plan-list-plan-title > .sa-plan-list-chip {
    margin-left: var(--sa-space-2);
}
.sa-plan-list-plan-desc,
.sa-plan-list-sub-desc {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    /* Two lines, with the whole text in the title. A description also stands in
     * full on the page of its plan; a note does not, so a card, read by a finger
     * that opens no title, shows it in full. */
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
}
.sa-plan-list-plan-desc {
    margin-top: var(--sa-space-1);
}
/* The elbow stands under the mark of the plan, the text under its name. */
.sa-plan-list-cell--sub-name {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr);
    column-gap: var(--sa-space-4);
    align-items: center;
}
.sa-plan-list-sub-elbow {
    justify-self: end;
    width: 14px;
    height: 14px;
    margin-top: calc(-1 * var(--sa-space-4));
    border-left: 1.5px solid var(--sa-color-border-strong);
    border-bottom: 1.5px solid var(--sa-color-border-strong);
    border-bottom-left-radius: var(--sa-radius-badge);
}

/* ── Status ─────────────────────────────────────────────────────── */
.sa-plan-list-value--status {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-1) var(--sa-space-2);
}
.sa-plan-list-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
    font-size: var(--sa-text-xs);
    font-weight: 600;
    text-align: left;
    background: var(--sa-color-bg-sunken);
    color: var(--sa-color-fg-secondary);
    border: 1px solid var(--sa-color-border);
}
.sa-plan-list-chip--tiny {
    padding: var(--sa-space-0) var(--sa-space-2);
    font-size: var(--sa-text-2xs);
}
.sa-plan-list-chip--new {
    background: var(--sa-color-info-surface-strong);
    color: var(--sa-color-info-fg);
    border-color: var(--sa-color-info-border);
    font-size: var(--sa-text-2xs);
}
.sa-plan-list-chip--live {
    background: var(--sa-color-positive-surface);
    color: var(--sa-color-positive-fg);
    border-color: var(--sa-color-positive-border);
}
.sa-plan-list-chip--draft {
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning-fg);
    border-color: var(--sa-color-warning-border);
}
.sa-plan-list-chip--supersed {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-secondary);
    border-color: var(--sa-color-border-strong);
}
.sa-plan-list-chip--scheduled {
    background: var(--sa-color-scheduled-surface);
    color: var(--sa-color-scheduled-fg);
    border-color: var(--sa-color-scheduled-border);
}
.sa-plan-list-chip--dot::before {
    content: '';
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
}

/* ── Version, price, tenants ────────────────────────────────────── */
.sa-plan-list-version-num {
    font-size: var(--sa-text-md);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
}
.sa-plan-list-version-num--sub {
    font-weight: 600;
    color: var(--sa-color-fg-secondary);
}
.sa-plan-list-version-sub,
.sa-plan-list-price-unit,
.sa-plan-list-price-sub {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-muted);
}
/* The rhythm goes to the next line whole, not in the middle. */
.sa-plan-list-price-unit {
    white-space: nowrap;
}
.sa-plan-list-price-big,
.sa-plan-list-tenant-num {
    font-size: var(--sa-text-lg);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
}
.sa-plan-list-price-text {
    font-size: var(--sa-text-md);
    font-weight: 600;
    color: var(--sa-color-fg-heading);
}
.sa-plan-list-value--tenants {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}
.sa-plan-list-tenant-bar {
    flex: 1;
    height: 6px;
    background: var(--sa-color-border-soft);
    border-radius: var(--sa-radius-pill);
    overflow: hidden;
}
.sa-plan-list-tenant-bar-fill {
    height: 100%;
}

/* ── Actions ──────────────────────────────────────────────────────
 * In the last column whatever stands before them: the tenants are the plan's,
 * and a further version names none. */
.sa-plan-list-actions {
    grid-column: -2 / -1;
    display: flex;
    justify-content: flex-end;
    gap: var(--sa-space-2);
}
.sa-plan-list-actions > .q-btn {
    width: 28px;
    height: 28px;
    min-height: 0;
    font-size: var(--sa-text-lg);
}
.sa-plan-list-actions .q-icon {
    font-size: var(--sa-text-lg);
}

/* ── Less room ──────────────────────────────────────────────────── */

/* The table, closer: the version stands below the status, the tenants are a
 * number without a bar. */
@container plan-list (max-width: 999.98px) {
    .sa-plan-list-list-head,
    .sa-plan-list-row {
        grid-template-columns:
            minmax(0, 2fr) minmax(0, 1.75fr) minmax(0, 1.1fr) minmax(0, 0.9fr)
            124px;
    }
    .sa-plan-list-state {
        display: grid;
        gap: var(--sa-space-2);
        min-width: 0;
    }
    .sa-plan-list-list-head > .sa-plan-list-state {
        display: flex;
        flex-wrap: wrap;
        gap: 0 var(--sa-space-2);
    }
    .sa-plan-list-list-head > .sa-plan-list-state > div + div::before {
        content: '· ';
    }
    .sa-plan-list-tenant-bar {
        display: none;
    }
}

/* A card for each plan, its further versions inside it. The values stand side
 * by side below the name, each under its own label. */
@container plan-list (max-width: 799.98px) {
    .sa-plan-list-wrap {
        border: 0;
        border-radius: 0;
        overflow: visible;
    }
    .sa-plan-list-toolbar {
        padding: 0 0 var(--sa-space-4);
        border-bottom: 0;
        background: none;
    }
    .sa-plan-list-list-head {
        display: none;
    }
    .sa-plan-list-list {
        display: grid;
        gap: var(--sa-space-4);
    }
    .sa-plan-list-plan {
        border: 1px solid var(--sa-color-border);
        border-radius: var(--sa-radius-tile);
        overflow: hidden;
    }
    .sa-plan-list-plan + .sa-plan-list-plan > .sa-plan-list-row:first-child {
        border-top: 0;
    }
    .sa-plan-list-row {
        grid-template-columns:
            minmax(0, 1.85fr) minmax(0, 0.95fr) minmax(0, 1.2fr)
            minmax(0, 0.95fr);
        gap: var(--sa-space-3) var(--sa-space-4);
        align-items: start;
        padding-bottom: var(--sa-space-2);
    }
    .sa-plan-list-cell--name,
    .sa-plan-list-cell--sub-name,
    .sa-plan-list-actions {
        grid-column: 1 / -1;
    }
    .sa-plan-list-state {
        display: contents;
    }
    .sa-plan-list-label {
        position: static;
        display: block;
        width: auto;
        height: auto;
        clip-path: none;
        margin-bottom: var(--sa-space-1);
        font-size: var(--sa-text-2xs);
    }
    .sa-plan-list-sub-desc {
        display: block;
        -webkit-line-clamp: none;
    }
    /* A finger's width each, at the lower edge of the card; the last glyph
     * stands at the edge of the text above it. No wider than the buttons: the
     * room beside them opens the plan, as the rest of the card does. */
    .sa-plan-list-actions {
        justify-self: end;
        gap: 0;
        margin-right: calc(-1 * var(--sa-space-4));
    }
    .sa-plan-list-actions > .q-btn {
        width: var(--sa-touch-target);
        height: var(--sa-touch-target);
    }
    /* What cannot be pressed says why in a tooltip, which a finger never opens:
     * a card offers what it can do. */
    .sa-plan-list-actions > .q-btn:disabled {
        display: none;
    }
    .sa-plan-list-actions .q-icon {
        font-size: var(--sa-text-xl);
    }
}

/* A phone: the values below one another, each beside its label. */
@container plan-list (max-width: 519.98px) {
    .sa-plan-list-row {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        justify-content: flex-start;
        padding: var(--sa-space-4) var(--sa-space-4) var(--sa-space-2);
    }
    .sa-plan-list-actions {
        align-self: flex-end;
    }
    .sa-plan-list-plan-mark {
        grid-row: 1;
    }
    .sa-plan-list-plan-desc {
        grid-column: 1 / -1;
        margin-top: var(--sa-space-3);
    }
    .sa-plan-list-cell--sub-name {
        grid-template-columns: auto minmax(0, 1fr);
        column-gap: var(--sa-space-3);
    }
    .sa-plan-list-state > .sa-plan-list-cell,
    .sa-plan-list-state ~ .sa-plan-list-cell {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--sa-space-3);
    }
    .sa-plan-list-label {
        flex: none;
        margin: 0;
    }
    .sa-plan-list-value {
        flex: 1;
        text-align: right;
        justify-content: flex-end;
    }
}

/* The narrowest room, where a label and an amount do not fit side by side:
 * every value below its label, and the name below its mark. */
@container plan-list (max-width: 199.98px) {
    .sa-plan-list-cell--name {
        grid-template-columns: minmax(0, 1fr);
        row-gap: var(--sa-space-3);
    }
    .sa-plan-list-plan-mark {
        justify-self: start;
    }
    .sa-plan-list-cell--name > .sa-plan-list-plan-title {
        grid-row: auto;
    }
    .sa-plan-list-state > .sa-plan-list-cell,
    .sa-plan-list-state ~ .sa-plan-list-cell {
        display: block;
    }
    .sa-plan-list-value {
        text-align: left;
        justify-content: flex-start;
    }
    .sa-plan-list-actions {
        margin-left: calc(-1 * var(--sa-space-4));
    }
}
</style>
