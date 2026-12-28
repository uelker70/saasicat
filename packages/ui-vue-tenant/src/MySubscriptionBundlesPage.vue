<template>
    <div class="msb">
        <header class="msb-head">
            <div>
                <h2 class="msb-title">{{ effectiveI18n.myBundlesTitle }}</h2>
                <p class="msb-sub">{{ effectiveI18n.myBundlesSubtitle }}</p>
            </div>
            <TenantButton
                v-if="mayChangeSubscription"
                variant="solid"
                tone="accent"
                @click="openAddDialog"
            >
                <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                >
                    <path d="M12 5v14M5 12h14" />
                </svg>
                <span>{{ effectiveI18n.bundleBookAction }}</span>
            </TenantButton>
        </header>

        <div v-if="error" class="msb-error" role="alert">
            <template v-if="bundles.length > 0">{{ effectiveI18n.shownMayBeOutdated }}</template>
            <template v-else>
                <strong>{{ effectiveI18n.errorLabel }}:</strong>
                {{ refusalMessage(error, effectiveI18n, formatDate, formatAmount) }}
            </template>
        </div>
        <div v-if="changeError" class="msb-error" role="alert">{{ changeError }}</div>
        <p v-if="changeNote" class="msb-note" role="status">{{ changeNote }}</p>
        <p v-if="!mayChangeSubscription" class="msb-note" role="note">
            {{ effectiveI18n.subscriptionChangesByAdministration }}
        </p>

        <!-- A feature a booking grants is withdrawn, and what may end at once. -->
        <FeatureWithdrawnNotices
            :http="http"
            :api-prefix="`${billingEndpoint}/billing`"
            :format-currency="formatAmount"
            :format-date="formatDate"
        />

        <div v-if="loading && bundles.length === 0" class="msb-loading">
            {{ effectiveI18n.loading }}
        </div>

        <div v-else-if="bundles.length === 0" class="msb-empty">
            <template v-if="mayChangeSubscription">
                {{ effectiveI18n.myBundlesEmptyPrefix }}
                <TenantButton variant="quiet" tone="accent" @click="openAddDialog">
                    {{ effectiveI18n.bundleBookAction }}
                </TenantButton>
                {{ effectiveI18n.myBundlesEmptySuffix }}
            </template>
            <template v-else>{{ effectiveI18n.myBundlesEmpty }}</template>
        </div>

        <div v-else class="msb-list">
            <article v-for="b in bundles" :key="b.id" class="msb-card" :class="cardStatusClass(b)">
                <header class="msb-card-head">
                    <div>
                        <div class="msb-card-title">
                            <span class="msb-card-name">{{ nameOfBooking(b) }}</span>
                            <span class="msb-chip" :class="`msb-chip--${statusOf(b)}`">
                                {{ statusLabel(b) }}
                            </span>
                        </div>
                        <div class="msb-card-meta">
                            {{ effectiveI18n.myBundlesBookedSince }}
                            {{ writeDay(formatDate, b.startedDays?.from) }}
                            <template v-if="b.minimumTermEndsAt">
                                · {{ effectiveI18n.bundleMinimumTermUntil }}
                                {{ writeDay(formatDate, b.minimumTermEndsDays?.until) }}
                            </template>
                        </div>
                    </div>
                    <TenantButton
                        v-if="b.canceledAt === null && mayChangeSubscription"
                        tone="danger"
                        :loading="cancellingId === b.id"
                        @click="onCancel(b)"
                    >
                        {{
                            cancellingId === b.id
                                ? effectiveI18n.myBundlesCancelInProgress
                                : effectiveI18n.bundleCancelAction
                        }}
                    </TenantButton>
                </header>
                <div v-if="b.canceledAt !== null" class="msb-cancel-info">
                    {{ effectiveI18n.myBundlesCanceledAt }}
                    {{ writeDay(formatDate, b.canceledDays?.from) }} ·
                    {{ effectiveI18n.myBundlesRunsUntil }}
                    <strong>{{ writeDay(formatDate, lastDayOf(b)) }}</strong>
                </div>
                <BundleRetiredNotice
                    v-if="b.retirement"
                    class="msb-retired"
                    :notice="b.retirement"
                    :label="nameOfBooking(b)"
                    :switch-terms="b.retirementSwitch ?? null"
                    :busy="switchingId === b.id"
                    :next-period-start-day="b.currentPeriodEndDays?.from ?? null"
                    :format-currency="formatAmount"
                    :format-date="formatDate"
                    :quota-label="quotaLabelOf"
                    :feature-label="featureLabelOf"
                    :format-quota-value="quotaValueOf"
                    @switch="(bundleVersionId) => onSwitch(b, bundleVersionId)"
                />
                <p
                    v-if="b.pendingVersion != null && b.pendingVersionEffectiveAt"
                    class="msb-pending"
                >
                    {{
                        effectiveI18n.bundleOfferSwitchScheduled
                            .replace('{bundle}', nameOfBooking(b))
                            .replace('{version}', String(b.pendingVersion))
                            .replace(
                                '{date}',
                                writeDay(formatDate, b.pendingVersionEffectiveDays?.from),
                            )
                    }}
                </p>
                <VersionOfferCard
                    v-if="b.offer"
                    class="msb-offer"
                    :offer="b.offer"
                    :bundle-label="nameOfBooking(b)"
                    :busy="offeringId === b.id"
                    :format-currency="formatAmount"
                    :format-date="formatDate"
                    :quota-label="quotaLabelOf"
                    :feature-label="featureLabelOf"
                    :format-quota-value="quotaValueOf"
                    @take="(bundleVersionId) => onTakeOffer(b, bundleVersionId)"
                />
            </article>
        </div>

        <!-- What the application hands over to book, or that there is nothing. -->
        <TenantDialog
            v-model="addOpen"
            :title="effectiveI18n.bundleBookAction"
            :close-label="effectiveI18n.wizardClose"
            size="md"
        >
            <div class="msb-dialog-form">
                <template v-if="bookable.length > 0">
                    <label class="msb-field">
                        <span class="msb-field-label">
                            {{ effectiveI18n.myBundlesAddBundleLabel }}
                        </span>
                        <select v-model="addForm.bundleVersionId" class="msb-input">
                            <option value="">
                                {{ effectiveI18n.myBundlesAddSelectPlaceholder }}
                            </option>
                            <option
                                v-for="b in bookable"
                                :key="b.bundleVersionId"
                                :value="b.bundleVersionId"
                            >
                                {{ b.label }}
                                <template v-if="b.monthlyNet !== null">
                                    — {{ formatAmount(b.monthlyNet) }}
                                    {{ effectiveI18n.myBundlesPricePerMonthShort }}
                                </template>
                            </option>
                        </select>
                        <span v-if="hiddenText" class="msb-field-hint">{{ hiddenText }}</span>
                    </label>
                    <label class="msb-field">
                        <span class="msb-field-label">
                            {{ effectiveI18n.myBundlesMinimumTermLabel }}
                        </span>
                        <input
                            v-model.number="addForm.minimumTermMonths"
                            type="number"
                            min="0"
                            max="120"
                            class="msb-input"
                            :placeholder="effectiveI18n.myBundlesMinimumTermPlaceholder"
                        />
                    </label>
                </template>
                <template v-else>
                    <p class="msb-nothing">{{ effectiveI18n.bundlesAvailableEmpty }}</p>
                    <p v-if="hiddenText" class="msb-nothing msb-field-hint">{{ hiddenText }}</p>
                </template>
                <div v-if="addError" class="msb-error">{{ addError }}</div>
            </div>

            <template #footer>
                <TenantButton @click="closeAddDialog">
                    {{
                        bookable.length > 0
                            ? effectiveI18n.bundlePreviewClose
                            : effectiveI18n.wizardClose
                    }}
                </TenantButton>
                <TenantButton
                    v-if="bookable.length > 0"
                    variant="solid"
                    tone="accent"
                    :loading="adding"
                    :disabled="!canSubmit"
                    @click="submitAdd"
                >
                    {{
                        adding
                            ? effectiveI18n.myBundlesBookInProgress
                            : effectiveI18n.bundleBookAction
                    }}
                </TenantButton>
            </template>
        </TenantDialog>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import type { FeatureUiRegistry, SubscriptionBundleRecord } from '@saasicat/core';
import type { HttpClient } from '@saasicat/ui-vue';

import { useSuperAdminI18n } from '@saasicat/ui-vue';
import { useTenantSubscriptionBundles, type TenantSubscriptionBundle } from '@saasicat/ui-vue';
import { writeDay } from './day-as-instant.js';
import { defaultTenantPlanSectionI18n, type TenantPlanSectionI18n } from './default-i18n.js';
import { messageText } from './message-parts.js';
import { defaultQuotaValue } from './plan/quota-value.js';
import { refusalMessage, withIssueNames } from './refusal-of.js';
import { provideTenantI18n } from './tenant-i18n.js';
import BundleRetiredNotice from './tenant-plan-section/BundleRetiredNotice.vue';
import FeatureWithdrawnNotices from './tenant-plan-section/FeatureWithdrawnNotices.vue';
import VersionOfferCard from './tenant-plan-section/VersionOfferCard.vue';
import TenantButton from './ui/TenantButton.vue';
import TenantDialog from './ui/TenantDialog.vue';
import { provideWithdrawnFeatures } from './withdrawn-features.js';
import { provideMayChangeSubscription } from './may-change-subscription.js';

// MySubscriptionBundlesPage — tenant self-service page "My add-ons".
// The hosting app embeds the page
// via route and passes the `billingEndpoint` through. The composable calls
// `/billing/subscription-bundles`, which names each booking; the app can name
// an add-on itself (`bundleLabels`).

interface BookableBundle {
    bundleKey: string;
    label: string;
    bundleVersionId: string;
    monthlyNet: number | null;
    description?: string;
    /** Plan keys the bundle is compatible with. Empty = universal. */
    compatiblePlanKeys: string[];
}

const props = withDefaults(
    defineProps<{
        billingEndpoint: string;
        /**
         * App-specific HTTP adapter, as every other tenant-facing component
         * takes. Without it this page fell through to `defaultHttpClient()`,
         * so an app using axios with an auth interceptor got a bare `fetch()`
         * here and nowhere else — and no fixture could reach it either.
         */
        http?: HttpClient;
        /**
         * What the application calls an add-on, by the version booked. Without
         * a `label` a booking goes by the name in `availableBundles`, then by
         * the one the server lists it under. The key is never shown: it means
         * nothing to a tenant.
         */
        bundleLabels?: Record<string, { bundleKey?: string; label?: string }>;
        /**
         * Bookable bundles for the add dialog — come from the consumer via
         * `PublicMarketingCatalogResponse.bundles`. Without one that can be
         * booked the dialog says that there is none.
         */
        availableBundles?: BookableBundle[];
        /**
         * Current plan key of the tenant — for the plan-compat preselection
         * in the dropdown. If not set: no filtering.
         */
        currentPlanKey?: string | null;
        /** What the application calls that plan; its key without it. */
        currentPlanName?: string | null;
        /** i18n overrides — missing keys fall back to the active locale's map. */
        i18n?: Partial<TenantPlanSectionI18n>;
        /**
         * The app's money formatter, for every price this page shows.
         * Without one an amount is shown in the reader's locale with no currency,
         * which this page has no way to know.
         */
        formatCurrency?: (n: number) => string;
        /** The app's names for quotas and features; the keys without them. */
        quotaLabel?: (key: string) => string;
        featureLabel?: (key: string) => string;
        formatQuotaValue?: (key: string, value: number) => string;
        /**
         * The feature registry from `/billing/feature-registry`, where the app
         * has it: a feature withdrawn now or from a date ahead is then marked
         * wherever this page names it.
         */
        featureRegistry?: FeatureUiRegistry | null;
    }>(),
    {
        bundleLabels: () => ({}),
        availableBundles: () => [],
        currentPlanKey: null,
    },
);

const { locale, intlLocale } = useSuperAdminI18n();
provideWithdrawnFeatures(
    () => props.featureRegistry,
    (iso) => formatDate(iso),
);

function formatAmount(n: number): string {
    return (
        props.formatCurrency?.(n) ??
        n.toLocaleString(intlLocale.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
}
const planNameOf = (key: string): string =>
    (key === props.currentPlanKey && props.currentPlanName) || key;
const quotaLabelOf = (key: string): string => props.quotaLabel?.(key) ?? key;
const featureLabelOf = (key: string): string => props.featureLabel?.(key) ?? key;
const quotaValueOf = (key: string, value: number): string =>
    props.formatQuotaValue?.(key, value) ?? defaultQuotaValue(key, value, intlLocale.value);

const effectiveI18n = computed<TenantPlanSectionI18n>(() =>
    withIssueNames(
        { ...defaultTenantPlanSectionI18n(locale.value), ...props.i18n },
        { plan: planNameOf, quota: quotaLabelOf, feature: featureLabelOf },
    ),
);
// The notices and the card of a newer version on this page say a refusal
// themselves, in the words the page says its own.
provideTenantI18n(effectiveI18n);

const {
    bundles,
    loading,
    error,
    mayChange,
    load,
    readMayChange,
    add,
    cancel,
    switchToReplacement,
    acceptVersionOffer,
} = useTenantSubscriptionBundles({
    billingEndpoint: props.billingEndpoint,
    http: props.http,
});
const mayChangeSubscription = provideMayChangeSubscription(() => mayChange.value);

onMounted(() => {
    void load();
    void readMayChange();
});

// ─── Add dialog ─────────────────────────────────────────────
const addOpen = ref(false);
const adding = ref(false);
const addError = ref<string | null>(null);
// `v-model.number` leaves an empty text in a field that was typed in and emptied.
const addForm = reactive<{ bundleVersionId: string; minimumTermMonths: number | '' | null }>({
    bundleVersionId: '',
    minimumTermMonths: null,
});

const canSubmit = computed(() => addForm.bundleVersionId !== '');

/**
 * Filters `availableBundles` down to those compatible with the current
 * plan. Empty `compatiblePlanKeys` = universal.
 * Already-booked bundles (same `bundleVersionId`, not canceled) are
 * hidden — idempotency protection complementing the backend.
 */
const bookable = computed<BookableBundle[]>(() => {
    const bookedActive = new Set(
        bundles.value.filter((b) => b.canceledAt === null).map((b) => b.bundleVersionId),
    );
    return props.availableBundles.filter((b) => {
        if (bookedActive.has(b.bundleVersionId)) return false;
        if (b.compatiblePlanKeys.length === 0) return true;
        if (!props.currentPlanKey) return true;
        return b.compatiblePlanKeys.includes(props.currentPlanKey);
    });
});

const hiddenBecauseIncompatible = computed(() => {
    if (!props.currentPlanKey) return 0;
    return props.availableBundles.filter(
        (b) =>
            b.compatiblePlanKeys.length > 0 &&
            !b.compatiblePlanKeys.includes(props.currentPlanKey!),
    ).length;
});

/** How many add-ons the list leaves out for not going with the tenant's plan, as a sentence. */
const hiddenText = computed(() =>
    hiddenBecauseIncompatible.value > 0 && props.currentPlanKey
        ? messageText(effectiveI18n.value.myBundlesHiddenIncompatible, {
              count: String(hiddenBecauseIncompatible.value),
              plan: planNameOf(props.currentPlanKey),
          })
        : null,
);

function openAddDialog(): void {
    addForm.bundleVersionId = '';
    addForm.minimumTermMonths = null;
    addError.value = null;
    addOpen.value = true;
}

function closeAddDialog(): void {
    addOpen.value = false;
}

async function submitAdd(): Promise<void> {
    if (!canSubmit.value || adding.value) return;
    adding.value = true;
    addError.value = null;
    changeError.value = null;
    changeNote.value = null;
    try {
        await add({
            bundleVersionId: addForm.bundleVersionId,
            minimumTermMonths:
                typeof addForm.minimumTermMonths === 'number'
                    ? addForm.minimumTermMonths
                    : undefined,
        });
        addOpen.value = false;
    } catch (err) {
        addError.value = refusalMessage(err, effectiveI18n.value, formatDate, formatAmount);
    } finally {
        adding.value = false;
    }
}

/** What the last change of a booking did, or why it was refused, said above the list. */
const changeError = ref<string | null>(null);
const changeNote = ref<string | null>(null);

// ─── Cancel ─────────────────────────────────────────────────
const cancellingId = ref<string | null>(null);

async function onCancel(b: TenantSubscriptionBundle): Promise<void> {
    const ok = window.confirm(effectiveI18n.value.myBundlesCancelConfirm);
    if (!ok) return;
    cancellingId.value = b.id;
    changeError.value = null;
    changeNote.value = null;
    try {
        await cancel(b.id);
    } catch (err) {
        changeError.value = refusalMessage(err, effectiveI18n.value, formatDate, formatAmount);
        await load();
    } finally {
        cancellingId.value = null;
    }
}

// ─── Switch to a retirement's replacement ───────────────────
const switchingId = ref<string | null>(null);

// The notice confirmed the switch with the tenant; this writes it, and says
// what happened — or, refused, why, reloading the retirement as it stands.
async function onSwitch(b: TenantSubscriptionBundle, bundleVersionId: string): Promise<void> {
    const label = nameOfBooking(b);
    const version = String(b.retirement?.replacement.version ?? '');
    switchingId.value = b.id;
    changeError.value = null;
    changeNote.value = null;
    try {
        await switchToReplacement(b.id, bundleVersionId);
        changeNote.value = effectiveI18n.value.bundleRetiredSwitched
            .replace('{bundle}', label)
            .replace('{version}', version);
    } catch (err) {
        changeError.value = refusalMessage(err, effectiveI18n.value, formatDate, formatAmount);
        await load();
    } finally {
        switchingId.value = null;
    }
}

// ─── Take a newer version offered ───────────────────────────
const offeringId = ref<string | null>(null);

// The card confirmed what asks to be confirmed; this writes it, and says what
// happened — or, refused, why, reloading the offer as it stands.
async function onTakeOffer(b: TenantSubscriptionBundle, bundleVersionId: string): Promise<void> {
    const label = nameOfBooking(b);
    const version = String(b.offer?.offered.version ?? '');
    offeringId.value = b.id;
    changeError.value = null;
    changeNote.value = null;
    try {
        const result = await acceptVersionOffer(b.id, bundleVersionId, b.offer?.class);
        const words = effectiveI18n.value;
        const said = result.immediate
            ? words.bundleRetiredSwitched
            : words.bundleOfferSwitchScheduled.replace(
                  '{date}',
                  writeDay(formatDate, result.takesEffectDays?.from),
              );
        changeNote.value = said.replace('{bundle}', label).replace('{version}', version);
    } catch (err) {
        changeError.value = refusalMessage(err, effectiveI18n.value, formatDate, formatAmount);
        await load();
    } finally {
        offeringId.value = null;
    }
}

// ─── Display helpers ────────────────────────────────────────
function nameOfBooking(b: TenantSubscriptionBundle): string {
    const sold = props.availableBundles.find((it) => it.bundleVersionId === b.bundleVersionId);
    return (
        props.bundleLabels[b.bundleVersionId]?.label ||
        sold?.label ||
        b.label ||
        effectiveI18n.value.myBundlesAddBundleLabel
    );
}

function statusOf(b: SubscriptionBundleRecord): 'active' | 'canceled-pending' | 'canceled' {
    if (b.canceledAt === null) return 'active';
    if (b.canceledEffectiveAt && b.canceledEffectiveAt.getTime() > Date.now()) {
        return 'canceled-pending';
    }
    return 'canceled';
}

function statusLabel(b: SubscriptionBundleRecord): string {
    const s = statusOf(b);
    if (s === 'active') return effectiveI18n.value.statusActive;
    if (s === 'canceled-pending') return effectiveI18n.value.myBundlesStatusCanceledPending;
    return effectiveI18n.value.myBundlesStatusEnded;
}

/**
 * The last day a cancelled booking runs. A booking written before the two
 * fields separated carries the effective date in `canceledAt` alone.
 */
function lastDayOf(b: TenantSubscriptionBundle): string | undefined {
    return (b.canceledEffectiveDays ?? b.canceledDays)?.until;
}

function cardStatusClass(b: SubscriptionBundleRecord): string {
    return `msb-card--${statusOf(b)}`;
}

/**
 * How this page writes a day: it is handed the instants `dayAsInstant` makes
 * of the days the server named, which the viewer's zone reads as those days.
 */
function formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(intlLocale.value, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
}
</script>

<style scoped>
.msb {
    padding: var(--sa-space-5);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-5);
    font-family:
        'Inter',
        -apple-system,
        BlinkMacSystemFont,
        system-ui,
        sans-serif;
    color: var(--sa-color-fg-heading);
}
.msb-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--sa-space-5);
}
.msb-title {
    margin: 0;
    font-size: var(--sa-text-xl);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-normal);
}
.msb-sub {
    margin: var(--sa-space-2) 0 0;
    color: var(--sa-color-fg-muted);
    font-size: var(--sa-text-md);
    max-width: 580px;
    line-height: 1.5;
}
.msb-loading {
    padding: var(--sa-space-8);
    text-align: center;
    color: var(--sa-color-fg-muted);
}
.msb-empty {
    padding: var(--sa-space-8) var(--sa-space-7);
    text-align: center;
    background: var(--sa-color-bg-surface);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-card);
    color: var(--sa-color-fg-secondary);
}
.msb-error {
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-negative-surface);
    border: 1px solid var(--sa-color-negative-border);
    border-radius: var(--sa-radius-field);
    color: var(--sa-color-negative-fg);
    font-size: var(--sa-text-md);
}
.msb-list {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.msb-card {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-card);
    padding: var(--sa-space-4) var(--sa-space-5);
}
.msb-card--canceled-pending {
    border-color: var(--sa-color-warning-border);
    background: var(--sa-color-warning-surface);
}
.msb-card--canceled {
    opacity: 0.65;
}
.msb-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--sa-space-4);
}
/* Beside less than this the button goes below the text instead of being squeezed. */
.msb-head > div,
.msb-card-head > div {
    flex: 1 1 200px;
    min-width: 0;
}
.msb-card-title {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    flex-wrap: wrap;
}
.msb-card-name {
    font-size: var(--sa-text-md);
    font-weight: 700;
}
.msb-card-meta {
    margin-top: var(--sa-space-2);
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-muted);
}
.msb-chip {
    font-size: var(--sa-text-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
}
.msb-chip--active {
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
}
.msb-chip--canceled-pending {
    background: var(--sa-color-warning-surface-strong);
    color: var(--sa-color-warning-fg);
}
.msb-chip--canceled {
    background: var(--sa-color-border);
    color: var(--sa-color-fg-secondary);
}
.msb-retired,
.msb-offer {
    margin-top: var(--sa-space-3);
}
.msb-pending {
    margin: var(--sa-space-3) 0 0;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-secondary);
}
.msb-note {
    margin: 0 0 var(--sa-space-4);
    color: var(--sa-color-fg-secondary);
}
.msb-cancel-info {
    margin-top: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-warning-surface);
    border: 1px solid var(--sa-color-warning-border);
    border-radius: var(--sa-radius-badge);
    color: var(--sa-color-warning-fg);
    font-size: var(--sa-text-md);
}

/* The dialog fields keep a column gap the shell's body cannot give them: the
 * body pads a block, and this one is a stack of three labelled controls. */
.msb-dialog-form {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.msb-field {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.msb-field-label {
    font-size: var(--sa-text-sm);
    font-weight: 600;
    color: var(--sa-color-fg-secondary);
}
.msb-field-hint {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
.msb-nothing {
    margin: 0;
    color: var(--sa-color-fg-secondary);
}
.msb-input {
    padding: var(--sa-space-3) var(--sa-space-3);
    border: 1px solid var(--sa-color-border-strong);
    border-radius: var(--sa-radius-badge);
    font-family: inherit;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
    background: var(--sa-color-bg-surface);
}
</style>
