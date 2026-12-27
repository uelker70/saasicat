<template>
    <aside class="sp-summary">
        <div class="sp-summary__head">
            <div class="sp-summary__title">{{ planName ?? i18n.noPlan }}</div>
            <div class="sp-summary__cycle">
                {{ pricing.cycle === 'YEARLY' ? i18n.cycleYearly : i18n.cycleMonthly }}
            </div>
        </div>

        <div class="sp-summary__body">
            <div v-if="pricing.breakdown.plan" class="sp-summary__group">
                <div class="sp-summary__group-head">{{ i18n.sectionPlan }}</div>
                <div class="sp-summary__line">
                    <div>
                        <strong>{{ pricing.breakdown.plan.label }}</strong>
                        <small v-if="planFeatures">{{ planFeatures }}</small>
                    </div>
                    <div class="sp-summary__price">
                        {{ formatCurrency(pricing.breakdown.plan.net) }}
                    </div>
                </div>
            </div>

            <div v-if="pricing.breakdown.bundles.length > 0" class="sp-summary__group">
                <div class="sp-summary__group-head">
                    {{ i18n.sectionBundles }} ({{ pricing.breakdown.bundles.length }})
                </div>
                <div
                    v-for="item in pricing.breakdown.bundles"
                    :key="item.key"
                    class="sp-summary__line"
                >
                    <div>
                        <strong>{{ item.label }}</strong>
                    </div>
                    <div class="sp-summary__price">{{ formatCurrency(item.net) }}</div>
                </div>
            </div>

            <div v-if="pricing.breakdown.bundles.length === 0" class="sp-summary__empty">
                {{ i18n.empty }}
            </div>
        </div>

        <div class="sp-summary__foot">
            <div class="sp-summary__row">
                <span>{{ i18n.subtotal }}</span>
                <span>{{ formatCurrency(pricing.subtotalNet) }}</span>
            </div>
            <div v-if="pricing.discountNet > 0" class="sp-summary__row sp-summary__row--discount">
                <span>{{ i18n.discount }}</span>
                <span>−{{ formatCurrency(pricing.discountNet) }}</span>
            </div>

            <slot name="promo-input" />

            <div class="sp-summary__total">
                <div class="sp-summary__total-l">
                    {{ i18n.total }}
                    <small>{{
                        pricing.cycle === 'YEARLY' ? i18n.totalUnitYearly : i18n.totalUnitMonthly
                    }}</small>
                </div>
                <div class="sp-summary__total-r">{{ formatCurrency(pricing.totalNet) }}</div>
            </div>

            <div
                v-if="pricing.cycle === 'YEARLY' && pricing.yearSavings > 0.5"
                class="sp-summary__savings"
            >
                {{ i18n.yearSavings.replace('{amount}', formatCurrency(pricing.yearSavings)) }}
            </div>

            <slot name="cta">
                <button
                    type="button"
                    class="sp-summary__cta"
                    :disabled="ctaDisabled || pricing.subtotalNet <= 0"
                    @click="emit('submit')"
                >
                    {{ ctaLabel }}
                </button>
            </slot>

            <div v-if="i18n.disclaimer" class="sp-summary__disclaimer">{{ i18n.disclaimer }}</div>
        </div>
    </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DraftPricing } from '@saasicat/ui-vue';
import { useTenantI18n } from '../tenant-i18n.js';

interface I18n {
    noPlan: string;
    cycleMonthly: string;
    cycleYearly: string;
    sectionPlan: string;
    sectionBundles: string;
    empty: string;
    subtotal: string;
    discount: string;
    total: string;
    totalUnitMonthly: string;
    totalUnitYearly: string;
    /** With the placeholder `{amount}`, such as "You save {amount} a year". */
    yearSavings: string;
    /** Optional: a disclaimer below the confirming button. */
    disclaimer?: string;
}

const props = defineProps<{
    pricing: DraftPricing;
    planName: string | null;
    formatCurrency: (n: number) => string;
    ctaLabel: string;
    ctaDisabled?: boolean;
    i18n: I18n;
}>();

const emit = defineEmits<{
    submit: [];
}>();

const words = useTenantI18n();

/** How many features the plan includes; nothing for a plan that names none. */
const planFeatures = computed(() => {
    const count = props.pricing.breakdown.plan?.featureCount ?? 0;
    if (count === 0) return null;
    return count === 1
        ? words.value.priceSummaryOneFeature
        : words.value.priceSummaryFeatures.replace('{count}', String(count));
});
</script>

<style scoped>
.sp-summary {
    background: var(--sa-color-bg-surface);
    border: 1.5px solid var(--sa-color-inverse-bg);
    border-radius: var(--sa-radius-hero);
    overflow: hidden;
    box-shadow: 0 24px 80px var(--sa-shadow-tint-2);
    position: sticky;
    top: var(--sa-space-7);
}
.sp-summary__head {
    padding: var(--sa-space-5) var(--sa-space-6) var(--sa-space-4);
    background: var(--sa-color-bg-overlay);
    color: var(--sa-color-fg-on-accent);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sa-space-3);
}
.sp-summary__title {
    font-size: var(--sa-text-xl);
    font-weight: 700;
}
.sp-summary__cycle {
    font-family: 'SF Mono', Consolas, monospace;
    font-size: var(--sa-text-2xs);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    background: var(--sa-color-inverse-border-strong);
    padding: var(--sa-space-2) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
}
.sp-summary__body {
    padding: var(--sa-space-5) var(--sa-space-6) var(--sa-space-2);
    max-height: 50vh;
    overflow-y: auto;
}
.sp-summary__group {
    margin-bottom: var(--sa-space-4);
}
.sp-summary__group-head {
    font-family: 'SF Mono', Consolas, monospace;
    font-size: var(--sa-text-2xs);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    color: var(--sa-color-fg-subtle);
    font-weight: 700;
    padding-bottom: var(--sa-space-2);
    border-bottom: 1px solid var(--sa-color-border);
    margin-bottom: var(--sa-space-2);
}
.sp-summary__line {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--sa-space-3);
    align-items: baseline;
    padding: var(--sa-space-2) 0;
    font-size: var(--sa-text-md);
}
.sp-summary__line strong {
    font-weight: 600;
}
.sp-summary__line small {
    display: block;
    font-family: 'SF Mono', Consolas, monospace;
    font-size: var(--sa-text-2xs);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    color: var(--sa-color-fg-subtle);
    margin-top: var(--sa-space-1);
}
.sp-summary__price {
    white-space: nowrap;
    font-weight: 600;
    font-size: var(--sa-text-lg);
}
.sp-summary__empty {
    padding: var(--sa-space-6) var(--sa-space-3);
    text-align: center;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
    line-height: 1.5;
    font-style: italic;
}
.sp-summary__foot {
    border-top: 1px solid var(--sa-color-border);
    padding: var(--sa-space-5) var(--sa-space-6) var(--sa-space-5);
    background: var(--sa-color-accent-surface-soft);
}
.sp-summary__row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    margin-bottom: var(--sa-space-2);
}
.sp-summary__row--discount {
    color: var(--sa-color-positive-fg);
}
.sp-summary__total {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: var(--sa-space-2);
}
.sp-summary__total-l {
    font-size: var(--sa-text-lg);
    font-weight: 700;
}
.sp-summary__total-l small {
    display: block;
    font-family: 'SF Mono', Consolas, monospace;
    font-size: var(--sa-text-2xs);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    color: var(--sa-color-fg-subtle);
    font-weight: 500;
    margin-top: var(--sa-space-1);
}
.sp-summary__total-r {
    font-size: var(--sa-text-4xl);
    font-weight: 800;
    color: var(--sa-color-accent);
    letter-spacing: var(--sa-tracking-tight);
    line-height: 1;
}
.sp-summary__savings {
    margin-top: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-3);
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
    border-radius: var(--sa-radius-field);
    font-size: var(--sa-text-sm);
    font-weight: 600;
}
.sp-summary__cta {
    display: block;
    width: 100%;
    margin-top: var(--sa-space-4);
    padding: var(--sa-space-4) var(--sa-space-5);
    background: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
    border: none;
    border-radius: var(--sa-radius-section);
    font-family: inherit;
    font-size: var(--sa-text-lg);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-normal);
    cursor: pointer;
    transition: all 200ms;
}
.sp-summary__cta:hover:not(:disabled) {
    transform: translateY(-1px);
}
.sp-summary__cta:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
.sp-summary__disclaimer {
    margin-top: var(--sa-space-4);
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
    line-height: 1.5;
    text-align: center;
}
</style>
