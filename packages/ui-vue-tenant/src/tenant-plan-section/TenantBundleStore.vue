<template>
    <TenantCardSection>
        <div class="sp-plan-section__usage-title">{{ i18n.bundlesStoreTitle }}</div>

        <!-- Booked bundles -->
        <div v-if="bookedRows.length > 0" class="sp-bundle-store__booked">
            <div class="sp-bundle-store__subtitle">{{ i18n.bundlesBookedTitle }}</div>
            <ul class="sp-plan-section__item-list">
                <template v-for="row in bookedRows" :key="row.id">
                    <li class="sp-plan-section__item">
                        <div>
                            <span class="sp-plan-section__item-label">{{ row.label }}</span>
                            <span v-if="row.canceledAt" class="sp-plan-section__item-canceled">
                                {{ i18n.bundleCanceledAt }}
                                {{ writeDay(formatDate, row.canceledUntilDay) }}
                            </span>
                            <span
                                v-else-if="row.minimumTermLastDay"
                                class="sp-plan-section__item-price"
                            >
                                {{ i18n.bundleMinimumTermUntil }}
                                {{ writeDay(formatDate, row.minimumTermLastDay) }}
                            </span>
                        </div>
                        <div class="sp-bundle-store__booked-actions">
                            <span v-if="row.priceNet !== null" class="sp-plan-section__item-price">
                                {{ formatCurrency(row.priceNet) }} {{ unitFor(row.billingCycle) }}
                            </span>
                            <TenantButton
                                v-if="!row.canceledAt"
                                variant="quiet"
                                tone="danger"
                                :loading="cancelingId === row.id"
                                @click="emit('cancel', row.id)"
                            >
                                {{ i18n.bundleCancelAction }}
                            </TenantButton>
                            <TenantButton
                                v-else-if="mayChange"
                                variant="quiet"
                                tone="accent"
                                :loading="reactivatingId === row.id"
                                @click="emit('reactivate', row.id)"
                            >
                                {{ i18n.bundleReactivateAction }}
                            </TenantButton>
                        </div>
                    </li>
                    <!-- Beside the add-on it is about: the version booked is being retired. -->
                    <li v-if="row.retirement" class="sp-bundle-store__retired">
                        <BundleRetiredNotice
                            :notice="row.retirement"
                            :label="row.label"
                            :switch-terms="row.retirementSwitch"
                            :busy="switchingId === row.id"
                            :next-period-start-day="row.nextPeriodStartDay"
                            :format-currency="formatCurrency"
                            :format-date="formatDate"
                            :quota-label="quotaLabel"
                            :feature-label="featureLabel"
                            :format-quota-value="formatQuotaValue"
                            @switch="(bundleVersionId) => emit('switch', row.id, bundleVersionId)"
                        />
                    </li>
                    <!-- A newer version taken for the end of the booking's term. -->
                    <li
                        v-if="row.pendingVersion !== null && row.pendingVersionDay"
                        class="sp-bundle-store__pending"
                    >
                        {{
                            i18n.bundleOfferSwitchScheduled
                                .replace('{bundle}', row.label)
                                .replace('{version}', String(row.pendingVersion))
                                .replace('{date}', writeDay(formatDate, row.pendingVersionDay))
                        }}
                    </li>
                    <!-- Beside the add-on, and beside its retirement where one stands. -->
                    <li v-if="row.offer" class="sp-bundle-store__offer">
                        <VersionOfferCard
                            :offer="row.offer"
                            :bundle-label="row.label"
                            :busy="offeringId === row.id"
                            :format-currency="formatCurrency"
                            :format-date="formatDate"
                            :quota-label="quotaLabel"
                            :feature-label="featureLabel"
                            :format-quota-value="formatQuotaValue"
                            @take="(bundleVersionId) => emit('takeOffer', row.id, bundleVersionId)"
                        />
                    </li>
                </template>
            </ul>
        </div>

        <!-- Available bundles -->
        <div class="sp-bundle-store__available">
            <div class="sp-bundle-store__subtitle">{{ i18n.bundlesAvailableTitle }}</div>

            <!-- Only where there is something to choose. A monthly plan sells
                 monthly add-ons and nothing else, so a control with one option
                 would be a question with one answer. -->
            <div v-if="offersCycleChoice" class="sp-bundle-store__cycle">
                <span class="sp-bundle-store__cycle-legend">{{ i18n.bundleCycleLegend }}</span>
                <PlanCycleToggle
                    :model-value="selectedCycle"
                    :i18n="cycleI18n"
                    @update:model-value="chooseCycle"
                />
            </div>
            <div v-if="availableRows.length === 0" class="sp-bundle-store__empty">
                {{ i18n.bundlesAvailableEmpty }}
            </div>
            <div v-else class="sp-bundle-store__grid">
                <TenantCard
                    v-for="row in availableRows"
                    :key="row.bundle.bundleVersionId"
                    class="sp-bundle-store__card"
                    :class="{ 'sp-bundle-store__card--disabled': !offersBooking(row.state) }"
                >
                    <div class="sp-bundle-store__card-head">
                        <span class="sp-bundle-store__card-name">{{ row.bundle.label }}</span>
                        <span v-if="row.priceNet !== null" class="sp-bundle-store__card-price">
                            {{ formatCurrency(row.priceNet) }}
                            <small>{{ unitFor(selectedCycle) }}</small>
                        </span>
                    </div>

                    <span
                        v-if="row.state === 'booked'"
                        class="sp-badge sp-badge--positive sp-bundle-store__card-badge"
                    >
                        {{ i18n.bundleAlreadyBooked }}
                    </span>
                    <span
                        v-else-if="row.state === 'covered'"
                        class="sp-badge sp-badge--neutral sp-bundle-store__card-badge"
                    >
                        {{ i18n.bundleCovered }}
                    </span>
                    <span
                        v-else-if="row.state === 'not-priced-for-cycle'"
                        class="sp-badge sp-badge--neutral sp-bundle-store__card-badge"
                    >
                        {{ i18n.bundleNotPricedForCycle }}
                    </span>
                    <span
                        v-else-if="row.state === 'missing-requires'"
                        class="sp-badge sp-badge--neutral sp-bundle-store__card-badge"
                    >
                        {{ i18n.bundleMissingRequires }}:
                        {{ missingRequiresOf(row.bundle).map(featureLabel).join(', ') }}
                    </span>

                    <!-- The reason as text, not only as the badge's tone or a missing button. -->
                    <p v-if="row.reason" class="sp-bundle-store__card-reason">
                        {{ row.reason }}
                    </p>

                    <p v-if="row.bundle.description" class="sp-bundle-store__card-desc">
                        {{ row.bundle.description }}
                    </p>
                    <div v-if="row.bundle.features.length > 0" class="sp-bundle-store__card-feats">
                        <div class="sp-bundle-store__card-feats-label">
                            {{ i18n.bundleIncludesLabel }}:
                        </div>
                        <ul>
                            <li v-for="f in row.bundle.features" :key="f">
                                {{ featureLabel(f) }}
                                <WithdrawnFeatureMark :feature-key="f" />
                            </li>
                        </ul>
                    </div>
                    <TenantButton
                        v-if="offersBooking(row.state)"
                        variant="solid"
                        tone="accent"
                        class="sp-bundle-store__card-action"
                        :loading="buyingId === row.bundle.bundleVersionId"
                        :disabled="buyingId !== null"
                        @click="emit('buy', row.bundle.bundleVersionId, selectedCycle)"
                    >
                        {{
                            buyingId === row.bundle.bundleVersionId
                                ? i18n.bundleBookInProgress
                                : i18n.bundleBookAction
                        }}
                    </TenantButton>
                </TenantCard>
            </div>
        </div>

        <div v-if="error" class="sp-plan-section__error">{{ error }}</div>
        <p v-if="note" class="sp-plan-section__note" role="status">{{ note }}</p>
    </TenantCardSection>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useTenantI18n } from '../tenant-i18n.js';
import { useMayChangeSubscription } from '../may-change-subscription.js';
import TenantButton from '../ui/TenantButton.vue';
import TenantCard from '../ui/TenantCard.vue';
import TenantCardSection from '../ui/TenantCardSection.vue';
import '../ui/tenant-ui.css';
import { missingRequiresFor } from '@saasicat/core';
import type { BillingCycleStr, CatalogBundle } from '@saasicat/ui-vue';
import PlanCycleToggle from '../plan/PlanCycleToggle.vue';
import type { SubscriptionBundleShape } from '@saasicat/ui-vue';
import type {
    BundleRetirementSwitchTerms,
    BundleStanding,
    BundleVersionOfferWithDays,
    BundleVersionRetiredNoticeWithDays,
    CalendarDay,
    QuotedTaxBlockersView,
} from '@saasicat/core';
import { writeDay } from '../day-as-instant.js';
import {
    bundleStoreState,
    offersBooking,
    standingSentence,
    type BundleStoreState,
} from './bundle-store-state.js';
import BundleRetiredNotice from './BundleRetiredNotice.vue';
import VersionOfferCard from './VersionOfferCard.vue';
import WithdrawnFeatureMark from '../WithdrawnFeatureMark.vue';

// TenantBundleStore — bundle sales on the "Plan & usage" section (#15):
// lists booked (cancelable) and available (bookable) catalog bundles.
// Source: `/billing/subscription-bundles` (booked) + `/billing/bundles`
// (catalog). Price/label of booked bundles are joined against the
// catalog via `bundleVersionId`.

const i18n = useTenantI18n();
const mayChange = useMayChangeSubscription();

const props = defineProps<{
    /** Booked SubscriptionBundles (incl. canceled). */
    booked: SubscriptionBundleShape[];
    /** Full bundle catalog (unfiltered — also used for joining booked bundles). */
    available: CatalogBundle[];
    /**
     * What the tenant is granted now, read for the `requires` check only.
     * Whether an add-on is already held is the server's to say (`standings`).
     */
    planFeatures: string[];
    /**
     * The server's judgement of each add-on shown, by bundle version: how much
     * of it the plan booked and the add-ons running hold already. An add-on
     * missing from it reads as bookable, and the booking's preview says what
     * it would meet.
     */
    standings: Readonly<Record<string, BundleStanding>>;
    /**
     * The rhythm the plan itself is billed in.
     *
     * It decides two things: which rhythms an add-on may be sold in at all — a
     * bundle may never outlast the plan it hangs on, so a yearly add-on beside
     * a monthly plan is refused — and which one is preselected, so a tenant who
     * touches nothing gets what they got before this control existed.
     */
    planCycle: BillingCycleStr;
    formatCurrency: (n: number) => string;
    formatDate: (iso: string) => string;
    featureLabel: (key: string) => string;
    quotaLabel: (key: string) => string;
    formatQuotaValue: (key: string, value: number) => string;
    /** bundleVersionId currently being booked (spinner). */
    buyingId: string | null;
    /** SubscriptionBundle id currently being canceled (spinner). */
    cancelingId: string | null;
    /** SubscriptionBundle id currently being reactivated (spinner). */
    reactivatingId: string | null;
    /** SubscriptionBundle id currently being switched to its replacement (spinner). */
    switchingId?: string | null;
    /** SubscriptionBundle id whose offer is currently being taken (spinner). */
    offeringId?: string | null;
    error: string | null;
    /** What the last action did, where it says something: a switch that went through. */
    note?: string | null;
}>();

const emit = defineEmits<{
    /** The second argument is the rhythm the tenant chose to be billed in. */
    buy: [bundleVersionId: string, billingCycle?: BillingCycleStr];
    cancel: [subscriptionBundleId: string];
    reactivate: [subscriptionBundleId: string];
    /** The early switch to the replacement a retirement names, the version as the notice showed it. */
    switch: [subscriptionBundleId: string, bundleVersionId: string];
    /** A newer version offered beside the booking, taken: the version as the offer showed it. */
    takeOffer: [subscriptionBundleId: string, bundleVersionId: string];
}>();

const catalogByVersion = computed(
    () => new Map(props.available.map((b) => [b.bundleVersionId, b])),
);

interface BookedRow {
    id: string;
    bundleVersionId: string;
    label: string;
    /**
     * List price in the rhythm this booking is billed in, or `null` where none
     * resolves — which is a statement, not a missing value, and is shown as
     * nothing rather than as a figure from somewhere else.
     */
    priceNet: number | null;
    billingCycle: string | null;
    /** The last day of the minimum term; null where there is none. */
    minimumTermLastDay: CalendarDay | null;
    canceledAt: string | null;
    /** The last day a cancelled booking runs; null while it is not cancelled. */
    canceledUntilDay: CalendarDay | null;
    /** The retirement of the version booked, as the subscriber was told it; null where none stands. */
    retirement: BundleVersionRetiredNoticeWithDays | null;
    /** What switching to its replacement now costs, and its tax, where the booking may; null where it may not. */
    retirementSwitch: (BundleRetirementSwitchTerms & QuotedTaxBlockersView) | null;
    /** The day the booking's next period starts: when a price that is not held applies. */
    nextPeriodStartDay: CalendarDay | null;
    /** A newer version offered beside the booking, and its tax; null where there is none it could take. */
    offer: (BundleVersionOfferWithDays & QuotedTaxBlockersView) | null;
    /** The version a switch taken for the end of its term moves it to, and from which day; null where none. */
    pendingVersion: number | null;
    pendingVersionDay: CalendarDay | null;
}

const bookedRows = computed<BookedRow[]>(() =>
    props.booked.map((b) => {
        const cat = catalogByVersion.value.get(b.bundleVersionId);
        return {
            id: b.id,
            bundleVersionId: b.bundleVersionId,
            // The server's name first, then the catalogue's, which lists only what is on sale.
            label: b.label ?? cat?.label ?? i18n.value.myBundlesAddBundleLabel,
            // The server resolves the price for the rhythm the booking is in,
            // including the plan's override. The catalogue join is the fallback
            // and has to pick the same rhythm — and for a booking from before
            // the column existed, that rhythm is the plan's.
            //
            // `undefined` and `null` are different answers, and only the first
            // one may fall back. An adapter that does not send the field leaves
            // it `undefined`; a server that resolved it and found no price for
            // this plan and rhythm sends `null`, and answering that with the
            // catalogue's base figure states a price the tenant is not charged.
            priceNet:
                b.priceNet !== undefined
                    ? b.priceNet
                    : (((b.billingCycle ?? props.planCycle) === 'YEARLY'
                          ? cat?.yearlyNet
                          : cat?.monthlyNet) ?? null),
            billingCycle: b.billingCycle ?? null,
            minimumTermLastDay: b.minimumTermEndsDays?.until ?? null,
            canceledAt: b.canceledAt,
            // A booking written before the two fields separated carries the
            // effective date in `canceledAt` alone.
            canceledUntilDay: (b.canceledEffectiveDays ?? b.canceledDays)?.until ?? null,
            retirement: b.retirement ?? null,
            retirementSwitch: b.retirementSwitch ?? null,
            nextPeriodStartDay: b.currentPeriodEndDays?.from ?? null,
            offer: b.offer ?? null,
            pendingVersion: b.pendingVersion ?? null,
            pendingVersionDay: b.pendingVersionEffectiveDays?.from ?? null,
        };
    }),
);

/**
 * Bookings still running: not cancelled, or cancelled for a day still to come.
 * Until that day the add-on is the tenant's, and the server refuses to book it
 * again (`SC-BUN-027`).
 */
const runningBookings = computed(() => {
    const now = Date.now();
    return props.booked.filter(
        (b) =>
            !b.canceledAt ||
            (b.canceledEffectiveAt !== null && Date.parse(b.canceledEffectiveAt) > now),
    );
});

const runningVersionIds = computed(
    () => new Set(runningBookings.value.map((b) => b.bundleVersionId)),
);

/**
 * The add-ons those bookings are of, by key. A newer version the catalogue now
 * sells is the same add-on as the version booked, so it is not offered again.
 */
const runningAddOnKeys = computed(
    () =>
        new Set(
            runningBookings.value.map(
                (b) => b.bundleKey ?? catalogByVersion.value.get(b.bundleVersionId)?.bundleKey,
            ),
        ),
);

interface AvailableRow {
    bundle: CatalogBundle;
    state: BundleStoreState;
    /** List price in the selected rhythm; null when none is maintained. */
    priceNet: number | null;
    /** What already holds its features, where the card says so; null where it does not. */
    reason: string | null;
}

/**
 * A bundle's term may not outlast the plan's, so a yearly add-on beside a
 * monthly plan is refused — by `bundleCycleFitsPlan` on the server, and here so
 * the tenant is not offered something that would be rejected.
 */
const cyclesFor = (planCycle: BillingCycleStr): BillingCycleStr[] =>
    planCycle === 'YEARLY' ? ['MONTHLY', 'YEARLY'] : ['MONTHLY'];

const selectedCycle = ref<BillingCycleStr>(props.planCycle);
/**
 * Whether the tenant has said anything about the rhythm.
 *
 * Without it there is no telling "monthly, because the plan was monthly" from
 * "monthly, because I chose it" — and the two want opposite things when the
 * plan turns yearly: the first should follow, the second should stay. The
 * distinction is not derivable from the selection, so it needs its own word.
 */
const cycleChosen = ref(false);

function chooseCycle(cycle: BillingCycleStr): void {
    cycleChosen.value = true;
    selectedCycle.value = cycle;
}

// The plan's rhythm can change under the section (a plan change lands, the
// usage reloads). An untouched control follows it, so "do nothing and get the
// plan's rhythm" keeps holding after an upgrade; a chosen one is left alone
// unless the new plan no longer offers it.
watch(
    () => props.planCycle,
    (cycle) => {
        if (cyclesFor(cycle).includes(selectedCycle.value) && cycleChosen.value) return;
        // Either nothing was chosen, or what was chosen is no longer on offer.
        // The second case replaces the selection, and a replacement is not a
        // choice: leaving the marker set would let a forced monthly survive a
        // later return to a yearly plan as though the tenant had asked for it,
        // when their last actual answer was yearly.
        cycleChosen.value = false;
        selectedCycle.value = cycle;
    },
);

const offersCycleChoice = computed(() => cyclesFor(props.planCycle).length > 1);

const cycleI18n = computed(() => ({
    ariaLabel: i18n.value.bundleCycleLegend,
    monthly: i18n.value.cycleMonthly,
    yearly: i18n.value.cycleYearly,
}));

/**
 * The unit for a rhythm, with the plan's as the fallback.
 *
 * A booking made before the rhythm was recorded took the plan's, because that
 * was the only thing it could take — so on a yearly plan such a row is yearly,
 * and reading it as monthly misstates what the tenant pays.
 */
const unitFor = (cycle: string | null | undefined): string =>
    (cycle ?? props.planCycle) === 'YEARLY'
        ? i18n.value.bundlesPerYear
        : i18n.value.bundlesPerMonth;

/**
 * What the bundle costs in a rhythm, or null when no price is maintained for
 * that combination.
 *
 * Null is not free: `resolveBundlePriceNet` on the server answers the same way
 * and the booking is refused with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`. Offering
 * the card anyway would put a button in front of a tenant that cannot work.
 */
function priceFor(bundle: CatalogBundle, cycle: BillingCycleStr): number | null {
    return cycle === 'YEARLY' ? bundle.yearlyNet : bundle.monthlyNet;
}

// requires coverage (#35): plan features ∪ features of the actively booked
// bundles. On an active booking `planFeatures` usually already contains the
// bundle features (EntitlementSnapshot); the catalog join is the fallback
// for freshly booked bundles before the usage reload.
const coveredFeatureSet = computed(() => {
    const covered = new Set(props.planFeatures);
    for (const versionId of runningVersionIds.value) {
        for (const f of catalogByVersion.value.get(versionId)?.features ?? []) {
            covered.add(f);
        }
    }
    return covered;
});

function missingRequiresOf(b: CatalogBundle): string[] {
    return missingRequiresFor(b, coveredFeatureSet.value);
}

// Every catalogue bundle is shown, marked where it cannot be booked (#22, #35)
// rather than hidden.
const availableRows = computed<AvailableRow[]>(() =>
    props.available.map((b) => {
        const priceNet = priceFor(b, selectedCycle.value);
        const standing = props.standings[b.bundleVersionId];
        const state = bundleStoreState({
            held: runningAddOnKeys.value.has(b.bundleKey),
            standing,
            missingRequires: missingRequiresOf(b),
            priceNet,
        });
        const reason =
            state === 'covered' || state === 'overlaps'
                ? standingSentence(
                      standing,
                      {
                          covered: i18n.value.bundleCoveredBy,
                          overlaps: i18n.value.bundleOverlapsWith,
                      },
                      props.featureLabel,
                  )
                : null;
        return { bundle: b, state, priceNet, reason };
    }),
);
</script>

<style scoped>
.sp-bundle-store__subtitle {
    font-size: var(--sa-text-md);
    font-weight: 600;
    color: var(--sp-text-strong, var(--sa-color-fg-body));
    margin: var(--sa-space-2) 0 var(--sa-space-3);
}
.sp-bundle-store__available {
    margin-top: var(--sa-space-5);
}
.sp-bundle-store__cycle {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sa-space-3);
    margin-bottom: var(--sa-space-4);
}
.sp-bundle-store__cycle-legend {
    font-size: var(--sa-text-sm);
    color: var(--sp-text-muted, var(--sa-color-fg-muted));
}
.sp-bundle-store__booked-actions {
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
}
.sp-bundle-store__empty,
.sp-bundle-store__pending {
    color: var(--sp-text-muted, var(--sa-color-fg-muted));
    font-size: var(--sa-text-md);
}
.sp-bundle-store__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: var(--sa-space-5);
}
.sp-bundle-store__card {
    padding: var(--sa-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.sp-bundle-store__card--disabled {
    opacity: 0.6;
}
.sp-bundle-store__card-badge {
    align-self: flex-start;
}
.sp-bundle-store__card-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sa-space-3);
}
.sp-bundle-store__card-name {
    font-weight: 600;
    font-size: var(--sa-text-lg);
}
.sp-bundle-store__card-price {
    font-weight: 600;
    white-space: nowrap;
}
.sp-bundle-store__card-price small {
    font-weight: 400;
    color: var(--sp-text-muted, var(--sa-color-fg-muted));
}
.sp-bundle-store__card-reason {
    margin: 0;
    font-size: var(--sa-text-sm);
    color: var(--sp-text-secondary, var(--sa-color-fg-secondary));
}
.sp-bundle-store__card-desc {
    margin: 0;
    font-size: var(--sa-text-md);
    color: var(--sp-text-secondary, var(--sa-color-fg-secondary));
}
.sp-bundle-store__card-feats {
    font-size: var(--sa-text-sm);
    color: var(--sp-text-muted, var(--sa-color-fg-muted));
}
.sp-bundle-store__card-feats-label {
    font-weight: 500;
    margin-bottom: var(--sa-space-1);
}
.sp-bundle-store__card-feats ul {
    list-style: disc;
    padding-left: var(--sa-space-5);
    margin: 0;
}
.sp-bundle-store__card-action {
    margin-top: auto;
}
</style>
