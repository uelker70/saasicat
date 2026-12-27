<template>
    <div class="sa-kv-grid">
        <KvBlock v-for="fact in facts" :key="fact.label" :label="fact.label" :value="fact.value" />
    </div>
</template>

<script setup lang="ts">
import type { BillingCycle, PromoCodeDurationType } from '@saasicat/core';
import { computed } from 'vue';

import { formatMessage, formatShortDay } from '../../client/i18n/format.js';
import { promoDayOf } from '../../client/promo-days.js';
import { amountOf, promoCountText } from '../../client/promo-discount.js';
import type { PromoDetail } from '../../client/resources/promo-codes.resource.js';
import { asSent, nameOfValue } from '../../client/value-names.js';
import KvBlock from '../../ui/data/KvBlock.vue';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSuperAdminPromoCodes } from '../../vue/use-super-admin-context.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import type { PromoCodePlanOption } from '../dialogs/types.js';

// What a promo code was set up to do, in the words of the dialog that sets it.
// The route is the application's: `null` means that nothing is set, a setting it
// does not send shows a dash, and a value nobody here knows reads as it was sent.

const props = defineProps<{
    code: PromoDetail['promo'];
    /** What the kind of discount is called, and the discount itself, as the page writes them. */
    discountType: string;
    discount: string;
    /** Names the plans the code is limited to; a plan it does not hold reads as its key. */
    plans: readonly PromoCodePlanOption[];
}>();

const msg = useSaMessages('promos');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();
const promoCodes = useSuperAdminPromoCodes();

const facts = computed<Array<{ label: string; value: string }>>(() => {
    const { form, list, detail } = msg.value;
    const { code } = props;
    return [
        { label: form.valueTypeLabel, value: asSent(props.discountType) },
        { label: list.columnValue, value: props.discount },
        { label: form.durationLabel, value: durationText.value },
        { label: form.validFromLabel, value: dayText(code.validFrom) },
        { label: form.validUntilLabel, value: dayText(code.validUntil) },
        {
            label: form.maxRedemptionsLabel,
            value: code.maxRedemptions === null ? detail.unlimited : count(code.maxRedemptions),
        },
        { label: form.plansLabel, value: plansText.value },
        { label: form.billingCycleLabel, value: billingText.value },
        { label: currency.named(form.minAmountLabel), value: amount(code.minimumPlanAmountGross) },
        { label: form.firstTimeOnly, value: yesOrNo(code.firstTimeCustomersOnly) },
        {
            label: formatMessage(form.allowZeroInvoice, { amount: currency.money(0) }),
            value: yesOrNo(code.allowZeroInvoice),
        },
        { label: form.revenueAccountLabel, value: asSent(code.revenueDeductionAccount) },
        { label: list.columnCampaign, value: asSent(code.campaignTag) },
        { label: form.noteLabel, value: asSent(code.description) },
    ];
});

const durationText = computed(() => {
    const { durationOnce, previewMonths, previewCycles } = msg.value.form;
    const length = { count: count(props.code.durationValue) };
    const names: Record<PromoCodeDurationType, string> = {
        ONCE: durationOnce,
        MONTHS: formatMessage(previewMonths, length),
        BILLING_CYCLES: formatMessage(previewCycles, length),
    };
    return nameOfValue(names, asSent(props.code.durationType));
});

const plansText = computed(() => {
    const keys = props.code.appliesToPlans;
    if (keys === null) return msg.value.detail.allPlans;
    if (!Array.isArray(keys)) return asSent(keys);
    if (keys.length === 0) return msg.value.detail.allPlans;
    return keys
        .map((key: unknown) => props.plans.find((plan) => plan.key === key)?.label ?? asSent(key))
        .join(', ');
});

const billingText = computed(() => {
    const { monthly, yearly } = common.value;
    if (props.code.appliesToBilling === null) return msg.value.form.billingCycleAny;
    const names: Record<BillingCycle, string> = { MONTHLY: monthly, YEARLY: yearly };
    return nameOfValue(names, asSent(props.code.appliesToBilling));
});

/** A day of the code in the zone the application names for them, as every list writes a day. */
function dayText(value: unknown): string {
    const day = typeof value === 'string' ? promoDayOf(value, promoCodes.timeZone) : '';
    return day ? formatShortDay(day, intlLocale.value) : asSent(value);
}

function count(value: unknown): string {
    return promoCountText(value, intlLocale.value);
}

function amount(value: unknown): string {
    const gross = amountOf(value);
    return gross === null ? asSent(value) : currency.money(gross);
}

function yesOrNo(value: unknown): string {
    if (typeof value !== 'boolean') return asSent(value);
    return value ? common.value.yes : common.value.no;
}
</script>
