<template>
    <AdminPage class="sa-promo-detail">
        <AdminHero :title="data?.promo?.code ?? labels.promoCode">
            <template #before-title>
                <q-btn
                    flat
                    dense
                    icon="arrow_back"
                    :label="labels.back"
                    :to="options?.backRoute"
                    class="sa-promo-detail__back"
                />
            </template>
            <template #subtitle>
                <template v-if="data">
                    {{ [discountType, discount].filter(Boolean).join(' · ') }}
                    <template v-if="status">
                        ·
                        <AdminStatusPill :tone="promoStatusTone(status)" :label="statusName" />
                    </template>
                </template>
                <template v-else>—</template>
            </template>
            <template #actions>
                <q-btn
                    v-if="data"
                    unelevated
                    no-caps
                    color="primary"
                    icon="edit"
                    :label="labels.edit"
                    @click="openEdit"
                />
                <slot name="header-actions" />
            </template>
        </AdminHero>

        <AdminBody
            :loading="loading"
            :empty="!data && !error"
            :loading-text="msg.detail.loading"
            :empty-text="labels.empty"
        >
            <AdminErrorBanner :error="error" :title="common.errorLoadFailed" :retry="reload" />

            <template v-if="data">
                <AdminSection :title="labels.config">
                    <slot name="config" :promo="data.promo">
                        <PromoCodeSettings
                            :code="data.promo"
                            :discount-type="discountType"
                            :discount="discount"
                            :plans="options?.editPlans ?? []"
                        />
                    </slot>
                </AdminSection>

                <AdminSection :title="labels.stats">
                    <slot name="stats" :stats="data.stats">
                        <PromoCodeStatistics :stats="data.stats" />
                    </slot>
                </AdminSection>

                <AdminSection :title="`${labels.redemptions} (${data.redemptions.length})`">
                    <slot name="redemptions" :redemptions="data.redemptions">
                        <AdminTable
                            :rows="redemptionRows"
                            :columns="options?.redemptionsColumns ?? defaultColumns"
                            storage-key="promo-code-redemptions"
                        />
                    </slot>
                </AdminSection>

                <slot name="extra-sections" :data="data" />
            </template>
        </AdminBody>

        <PromoCodeEditDialog
            v-model="editOpen"
            :row="editRow"
            :plans="options?.editPlans ?? []"
            :submit="promos.update"
            @updated="onEditUpdated"
        />
    </AdminPage>
</template>

<script setup lang="ts">
import AdminTable from '../ui/data/AdminTable.vue';
import { useRoute } from 'vue-router';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { promoCodesResource } from '../client/resources/promo-codes.resource.js';
import type { PromoDetail as PromoDetailData } from '../client/resources/promo-codes.resource.js';
import { promoStatusTone } from '../vue/status.js';
import { useAsyncData } from '../vue/use-async-data.js';
import type {
    PromoCodeRedemptionStatus,
    PromoCodeStatus,
    PromoCodeValueType,
} from '@saasicat/core';
import { computed, ref } from 'vue';
import AdminStatusPill from '../ui/data/AdminStatusPill.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import type { RouteLocationRaw } from 'vue-router';
import type { QTableColumn } from 'quasar';
import PromoCodeEditDialog, {
    type PromoCodeEditRow,
} from '../internal/dialogs/PromoCodeEditDialog.vue';
import type { PromoCodePlanOption } from '../internal/dialogs/types.js';
import PromoCodeSettings from '../internal/promo-code-detail/PromoCodeSettings.vue';
import PromoCodeStatistics from '../internal/promo-code-detail/PromoCodeStatistics.vue';
import { useSaMessages, useSuperAdminI18n } from '../vue/use-super-admin-i18n.js';
import { useInstallationCurrency } from '../vue/use-installation-currency.js';
import { useSuperAdminPromoCodes } from '../vue/use-super-admin-context.js';
import { httpStatusOf } from '../client/admin-error.js';
import { formatShortDay } from '../client/i18n/format.js';
import { promoDayOf, promoMomentOf } from '../client/promo-days.js';
import { amountOf, promoDiscountText } from '../client/promo-discount.js';
import { nameOfValue } from '../client/value-names.js';

export type { PromoDetail as PromoDetailData } from '../client/resources/promo-codes.resource.js';

/**
 * What an app may change about this page.
 *
 * One object rather than 15 props, per AP3 §3.2: a page's contract is
 * `resources`, `params` and `options`, whatever the number of knobs behind
 * the last one.
 */
export interface PromoCodeDetailPageOptions {
    backRoute: RouteLocationRaw;
    backLabel?: string;
    promoCodeLabel?: string;
    configLabel?: string;
    statsLabel?: string;
    redemptionsLabel?: string;
    emptyLabel?: string;
    redemptionsColumns?: QTableColumn[];
    editLabel?: string;
    /**
     * Plan list for the plan picker in the edit dialog. When empty, the
     * dialog hides the plan selection.
     */
    editPlans?: readonly PromoCodePlanOption[];
}

const props = defineProps<{
    /**
     * Which promo code. Defaults to the route's `id` param — an app only passes
     * this when it mounts the page outside a detail route.
     */
    id?: string;
    /**
     * Override the promo-code resource for this page only. Layered over the
     * app's own override; see AP3 §3.2.
     */
    resources?: ResourceOverride<(typeof promoCodesResource)['ops']>;
    /** Presentation and capability. Never data, never a callback. */
    options?: PromoCodeDetailPageOptions;
}>();

const msg = useSaMessages('promos');
const promoCodes = useSuperAdminPromoCodes();
const common = useSaMessages('common');
const { locale, intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();

const labels = computed(() => ({
    back: props.options?.backLabel ?? common.value.back,
    promoCode: props.options?.promoCodeLabel ?? msg.value.detail.promoCodeLabel,
    config: props.options?.configLabel ?? msg.value.detail.configLabel,
    stats: props.options?.statsLabel ?? msg.value.detail.statsLabel,
    redemptions: props.options?.redemptionsLabel ?? msg.value.detail.redemptionsLabel,
    empty: props.options?.emptyLabel ?? msg.value.detail.emptyLabel,
    edit: props.options?.editLabel ?? common.value.edit,
}));

const editOpen = ref(false);

// The data layer, reached by name. The page used to take a pre-bound
// `loadDetail`, so every consumer wrote a closure over the route param.
const promos = useResource('promoCodes', props.resources);
const route = useRoute();
// `promo-codes/:code` is what `pages/index.ts` declares, so `code` is what the
// router puts in `params`. Reading `id` here — the name the page carried before
// it became a standard route — left every navigation asking the server for
// `/promo-codes/`, which is the list, not the code the operator clicked.
const promoId = computed(() => props.id ?? String(route.params.code ?? ''));

/**
 * The code, or `null` for one that is not there: mistyped, or deleted between
 * the list and the click. The server says so with a 404, or with a body that
 * holds no promo. Anything else that goes wrong says nothing about the code.
 */
async function readCode(): Promise<PromoDetailData | null> {
    try {
        const detail = await promos.detail(promoId.value);
        return detail?.promo ? detail : null;
    } catch (err) {
        if (httpStatusOf(err) === 404) return null;
        throw err;
    }
}

// Vue Router reuses this component between `promo-codes/:code` URLs, so the code
// is the subject: the first one's data under the second URL would let an edit
// write to the wrong promo.
const {
    data,
    pending: loading,
    error,
    refresh: reload,
} = useAsyncData<PromoDetailData | null>(readCode, { initial: null, subject: promoId });

const discountType = computed(() =>
    nameOfValue<PromoCodeValueType>(
        msg.value.valueTypes,
        String(data.value?.promo.valueType ?? ''),
    ),
);
const discount = computed(() =>
    promoDiscountText(data.value?.promo.valueType, data.value?.promo.value, {
        locale: locale.value,
        intlLocale: intlLocale.value,
        currency: currency.code,
    }),
);
const status = computed(() => String(data.value?.promo.status ?? ''));
const statusName = computed(() => nameOfValue<PromoCodeStatus>(msg.value.status, status.value));

/**
 * The code's settings as the edit dialog takes them, whatever shape the server
 * sent them in. A change is written under the code's id, so one sent without it
 * is only shown.
 */
const editRow = computed<PromoCodeEditRow | null>(() => {
    if (!data.value) return null;
    const p = data.value.promo;
    const id = typeof p.id === 'string' ? p.id : '';
    if (!id) return null;
    const plans = Array.isArray(p.appliesToPlans)
        ? (p.appliesToPlans as unknown[]).filter((k): k is string => typeof k === 'string')
        : [];
    const billing = p.appliesToBilling;
    return {
        id,
        code: String(p.code ?? ''),
        status: String(p.status ?? 'ACTIVE'),
        valueType: p.valueType === 'ABSOLUTE' ? 'ABSOLUTE' : 'PERCENT',
        value: amountOf(p.value) ?? 0,
        durationType:
            p.durationType === 'MONTHS' || p.durationType === 'BILLING_CYCLES'
                ? p.durationType
                : 'ONCE',
        durationValue: amountOf(p.durationValue),
        validFrom: typeof p.validFrom === 'string' ? p.validFrom : null,
        validUntil: typeof p.validUntil === 'string' ? p.validUntil : null,
        maxRedemptions: amountOf(p.maxRedemptions),
        redemptionsCount: typeof p.redemptionsCount === 'number' ? p.redemptionsCount : 0,
        appliesToPlans: plans,
        appliesToBilling: billing === 'MONTHLY' || billing === 'YEARLY' ? billing : null,
        firstTimeCustomersOnly:
            typeof p.firstTimeCustomersOnly === 'boolean' ? p.firstTimeCustomersOnly : false,
        minimumPlanAmountGross: amountOf(p.minimumPlanAmountGross),
        allowZeroInvoice: typeof p.allowZeroInvoice === 'boolean' ? p.allowZeroInvoice : false,
        campaignTag: typeof p.campaignTag === 'string' ? p.campaignTag : null,
        revenueDeductionAccount:
            typeof p.revenueDeductionAccount === 'string' ? p.revenueDeductionAccount : null,
        description: typeof p.description === 'string' ? p.description : null,
    };
});

function openEdit() {
    if (!editRow.value) return;
    editOpen.value = true;
}

async function onEditUpdated() {
    await reload();
}

/** A redemption as a column reads it. */
interface RedemptionCells {
    tenant?: { slug?: string } | null;
    status?: string;
    startsAt?: string | null;
    endsAt?: string | null;
    redeemedAt?: string | null;
}

/** A day of a redemption in the zone promo days are read in, as every list writes a day. */
function dayText(iso: string | null | undefined): string {
    const day = promoDayOf(iso, promoCodes.timeZone);
    return day ? formatShortDay(day, intlLocale.value) : '';
}

const defaultColumns = computed<QTableColumn[]>(() => [
    {
        name: 'tenant',
        label: msg.value.detail.columnTenant,
        field: (r: RedemptionCells) => r.tenant?.slug ?? '—',
        align: 'left',
    },
    {
        name: 'status',
        label: common.value.status,
        field: (r: RedemptionCells) =>
            nameOfValue<PromoCodeRedemptionStatus>(msg.value.redemptionStatus, r.status ?? ''),
        align: 'left',
    },
    {
        name: 'startsAt',
        label: msg.value.detail.columnStart,
        field: (r: RedemptionCells) => dayText(r.startsAt),
        align: 'left',
    },
    {
        name: 'endsAt',
        label: msg.value.detail.columnEnd,
        field: (r: RedemptionCells) => (r.endsAt ? dayText(r.endsAt) : '∞'),
        align: 'left',
    },
    {
        name: 'redeemedAt',
        label: msg.value.detail.columnRedeemedAt,
        field: (r: RedemptionCells) =>
            promoMomentOf(r.redeemedAt, promoCodes.timeZone, intlLocale.value),
        align: 'left',
    },
]);

const redemptionRows = computed(() => data.value?.redemptions ?? []);
</script>

<style scoped>
.sa-promo-detail__back {
    margin-bottom: var(--sa-space-2);
}
</style>
