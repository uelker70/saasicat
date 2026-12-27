<template>
    <div class="sa-marketing-window">
        <div class="sa-marketing-chrome">
            <!-- The window controls of the browser this mock-up draws. Their hue
                 is fixed by what they depict rather than by what they mean, and
                 the `-strong` rungs are exactly that hue — the three replaced
                 the same three literals byte for byte. Only the amber differs
                 between themes, and it lifts one rung in the dark one. -->
            <span
                class="sa-marketing-chrome-dot"
                style="background: var(--sa-color-negative-strong)"
            />
            <span
                class="sa-marketing-chrome-dot"
                style="background: var(--sa-color-warning-strong)"
            />
            <span
                class="sa-marketing-chrome-dot"
                style="background: var(--sa-color-positive-strong)"
            />
            <div class="sa-marketing-chrome-url">{{ previewUrl }}</div>
        </div>
        <div class="sa-marketing-canvas">
            <div class="sa-marketing-eyebrow">{{ msg.preview.eyebrow }}</div>
            <!-- Not a heading element: this is a picture of the public landing
                 page inside a browser mock-up, and assistive technology cannot
                 tell a mock-up from the document it is embedded in — a real
                 <h1> here would be a second page heading. -->
            <div class="sa-marketing-hero">{{ msg.preview.hero }}</div>
            <p class="sa-marketing-sub">{{ msg.preview.sub }}</p>

            <div
                v-if="visibleRows.length === 0"
                class="sa-marketing-banner sa-marketing-banner--info"
            >
                {{ msg.preview.emptyBefore }} <strong>{{ msg.tabs.admin }}</strong
                >{{ msg.preview.emptyAfter }}
            </div>

            <div v-else class="sa-marketing-grid">
                <div
                    v-for="row in visibleRows"
                    :key="row.plan.id"
                    class="sa-marketing-card"
                    :class="{
                        featured: row.plan.id === recommendedPlanId,
                        'has-promo': !!promoOf(row),
                    }"
                >
                    <template v-if="promoOf(row)">
                        <div
                            v-if="promoTextsOf(row).badge"
                            class="sa-marketing-promo-ribbon"
                            :style="{ background: promoColorOf(row) }"
                        >
                            {{ promoTextsOf(row).badge }}
                        </div>
                    </template>
                    <span v-else-if="row.m.badge" class="sa-marketing-card-badge">{{
                        row.m.badge
                    }}</span>
                    <div class="sa-marketing-card-key">{{ row.plan.planKey }}</div>
                    <div class="sa-marketing-card-name">
                        {{ row.m.displayLabel || row.plan.label }}
                    </div>
                    <div class="sa-marketing-card-desc">
                        {{ row.m.description || row.plan.description || '—' }}
                    </div>

                    <div class="sa-marketing-card-price">
                        <template v-if="row.m.priceTag">
                            <span
                                class="sa-marketing-card-price-big"
                                style="font-size: var(--sa-text-2xl)"
                            >
                                {{ row.m.priceTag }}
                            </span>
                        </template>
                        <template v-else-if="!row.liveVersion">
                            <span
                                class="sa-marketing-card-price-big"
                                style="font-size: var(--sa-text-2xl)"
                            >
                                {{ msg.preview.priceOnRequest }}
                            </span>
                        </template>
                        <template v-else-if="promoResultOf(row)">
                            <span class="sa-marketing-card-price-big">
                                {{ formatPrice(promoResultOf(row)?.discounted ?? 0) }}
                            </span>
                            <span class="sa-marketing-card-price-unit">{{
                                msg.preview.perMonth
                            }}</span>
                        </template>
                        <template v-else>
                            <span class="sa-marketing-card-price-big">
                                {{ formatPrice(monthlyOf(row)) }}
                            </span>
                            <span class="sa-marketing-card-price-unit">{{
                                msg.preview.perMonth
                            }}</span>
                        </template>
                    </div>
                    <div v-if="promoResultOf(row)" class="sa-marketing-card-price-strike">
                        <s>{{ formatPrice(promoResultOf(row)?.original ?? 0) }}</s>
                        <span class="sa-marketing-price-regular">{{
                            msg.preview.regularPrice
                        }}</span>
                    </div>
                    <div
                        v-else-if="row.liveVersion && yearlyOf(row) > 0 && !row.m.priceTag"
                        class="sa-marketing-card-price-y"
                    >
                        {{
                            formatMessage(msg.preview.orYearly, {
                                price: formatPrice(yearlyOf(row)),
                            })
                        }}
                    </div>

                    <q-btn class="sa-marketing-card-cta" flat dense no-caps :label="ctaText(row)" />
                    <div
                        v-if="showTrialNote(row) && !promoOf(row)"
                        class="sa-marketing-card-trialnote"
                    >
                        {{ trialNoteText(msg.preview, row.m.trialDays) }}
                    </div>
                    <div v-if="promoTextsOf(row).fineprint" class="sa-marketing-card-fineprint">
                        {{ promoTextsOf(row).fineprint }}
                    </div>

                    <div class="sa-marketing-card-includes">{{ msg.topFeatures }}</div>
                    <ul v-if="row.m.topFeatures.length > 0" class="sa-marketing-card-features">
                        <li v-for="(f, i) in row.m.topFeatures" :key="i">
                            <span class="sa-marketing-tick">
                                <q-icon name="check" size="14px" />
                            </span>
                            <span>
                                {{ topFeatureLabel(f) }}<template v-if="f.strong"> · </template>
                                <b v-if="f.strong">{{ f.strong }}</b>
                            </span>
                        </li>
                    </ul>
                    <div v-else class="sa-marketing-card-features-empty">
                        {{ msg.preview.noTopFeatures }}
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type {
    MarketingTopFeature,
    PromotionI18nFields,
    PromotionResult,
    PromotionRow,
} from '@saasicat/core';
import { keepOneRecommended } from '@saasicat/core';
import { formatMessage } from '../../client/i18n/format.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import { trialNoteText } from './trial-words.js';
import type { MarketingRow } from './types.js';

const props = defineProps<{
    visibleRows: MarketingRow[];
    previewUrl: string;
    monthlyOf: (row: MarketingRow) => number;
    yearlyOf: (row: MarketingRow) => number;
    formatPrice: (value: number) => string;
    promoOf: (row: MarketingRow) => PromotionRow | null;
    promoResultOf: (row: MarketingRow) => PromotionResult | null;
    promoTextsOf: (row: MarketingRow) => Required<PromotionI18nFields>;
    promoColorOf: (row: MarketingRow) => string;
    ctaText: (row: MarketingRow) => string;
    showTrialNote: (row: MarketingRow) => boolean;
    topFeatureLabel: (feature: MarketingTopFeature) => string;
}>();

const msg = useSaMessages('marketing');

/**
 * The plan this page would actually mark as recommended.
 *
 * The toggle in the editor is per row, so an operator can switch two on. The
 * published catalogue leaves the mark on one of them, and a mock-up that
 * showed both would be previewing a page nobody will see. Same rule, from
 * `@saasicat/core`, over a copy — the rows this component is given belong to
 * the editor beside it.
 */
const recommendedPlanId = computed<string | null>(() => {
    const cards = props.visibleRows.map((row) => ({
        planKey: row.plan.id,
        highlight: row.m.highlight,
    }));
    return keepOneRecommended(cards, new Set())?.planKey ?? null;
});
</script>
