<template>
    <TenantCard class="sp-package-snapshot">
        <TenantCardSection class="sp-package-snapshot__head">
            <div>
                <div class="sp-package-snapshot__eyebrow">{{ i18n.packageSnapshotTitle }}</div>
                <p class="sp-package-snapshot__sub">{{ i18n.packageSnapshotSubtitle }}</p>
            </div>
            <span v-if="snapshot && capturedAtIso" class="sp-badge sp-badge--neutral">
                {{ i18n.packageSnapshotCapturedAt }}: {{ writeDay(formatDate, capturedDays?.from) }}
            </span>
        </TenantCardSection>

        <hr class="sp-divider" />

        <TenantCardSection v-if="!snapshot" class="sp-package-snapshot__empty">
            {{ i18n.packageSnapshotNone }}
        </TenantCardSection>

        <TenantCardSection v-else>
            <dl class="sp-package-snapshot__list">
                <template v-if="planConcluded">
                    <dt>{{ i18n.packageSnapshotName }}</dt>
                    <dd>{{ planConcluded }}</dd>
                </template>

                <template v-if="cycleLabel">
                    <dt>{{ i18n.packageSnapshotCycleLabel }}</dt>
                    <dd>{{ cycleLabel }}</dd>
                </template>

                <template v-if="snapshot.priceMonthlyNet != null">
                    <dt>{{ i18n.packageSnapshotPriceMonthly }}</dt>
                    <dd>{{ formatCurrency(snapshot.priceMonthlyNet) }}</dd>
                </template>

                <template v-if="snapshot.priceYearlyNet != null">
                    <dt>{{ i18n.packageSnapshotPriceYearly }}</dt>
                    <dd>{{ formatCurrency(snapshot.priceYearlyNet) }}</dd>
                </template>

                <template v-if="totalNet !== null">
                    <dt>{{ i18n.packageSnapshotPriceTotal }}</dt>
                    <dd>
                        <strong>{{ formatCurrency(totalNet) }}</strong>
                    </dd>
                </template>

                <template v-if="addOns">
                    <dt>{{ i18n.packageSnapshotBundlesLabel }}</dt>
                    <dd>
                        <span
                            v-if="addOns.names.length === 0 && addOns.unnamed === 0"
                            class="sp-package-snapshot__muted"
                        >
                            {{ i18n.packageSnapshotBundlesEmpty }}
                        </span>
                        <ul v-else class="sp-package-snapshot__bundles">
                            <li v-for="(name, index) in addOns.names" :key="index">{{ name }}</li>
                            <li v-if="addOns.unnamed > 0" class="sp-package-snapshot__muted">
                                {{
                                    i18n.packageSnapshotBundlesUnknown.replace(
                                        '{count}',
                                        String(addOns.unnamed),
                                    )
                                }}
                            </li>
                        </ul>
                    </dd>
                </template>
            </dl>
        </TenantCardSection>
    </TenantCard>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { writeDay } from './day-as-instant.js';
import {
    concludedAddOns,
    concludedCycle,
    concludedPlanName,
    concludedTotalNet,
} from './package-snapshot.js';
import { useTenantI18n } from './tenant-i18n.js';
import TenantCard from './ui/TenantCard.vue';
import TenantCardSection from './ui/TenantCardSection.vue';
import './ui/tenant-ui.css';
import type { DaysAround } from '@saasicat/core';
import type { PackageSnapshotShape } from '@saasicat/ui-vue';

// PackageSnapshotPanel — P11.4:
// Read-only display of `Subscription.packageSnapshot`: the plan, the add-ons
// and the prices the tenant concluded, as they were offered. No actions, no
// comparison with the subscription of today. What the snapshot does not say is
// left out, because its fields keep growing and older subscriptions hold fewer.

const i18n = useTenantI18n();

interface Props {
    snapshot: PackageSnapshotShape | null;
    /** The days of when the snapshot was captured, as `GET /billing/usage` names them. */
    capturedDays?: DaysAround | null;
    /** What a plan is called, by its key, where the snapshot does not say; the key without it. */
    planName?: (planKey: string) => string;
    /**
     * What an add-on is called, by the version concluded, where the snapshot
     * does not say; nothing for one without a name, which is only counted.
     */
    bundleName?: (bundleVersionId: string) => string | null | undefined;
    /** Handed noon of a day the server named, which it writes in the viewer's zone. */
    formatDate: (iso: string | Date) => string;
    formatCurrency: (n: number) => string;
}

const props = defineProps<Props>();

const capturedAtIso = computed(() => {
    if (!props.snapshot) return null;
    return typeof props.snapshot.capturedAt === 'string' ? props.snapshot.capturedAt : null;
});

const planConcluded = computed(
    () =>
        props.snapshot && concludedPlanName(props.snapshot, (key) => props.planName?.(key) ?? key),
);

const addOns = computed(
    () => props.snapshot && concludedAddOns(props.snapshot, (id) => props.bundleName?.(id)),
);

const totalNet = computed(() => props.snapshot && concludedTotalNet(props.snapshot));

const cycleLabel = computed(() => {
    const cycle = props.snapshot && concludedCycle(props.snapshot);
    if (!cycle) return null;
    return cycle === 'YEARLY' ? i18n.value.cycleYearly : i18n.value.cycleMonthly;
});
</script>

<style scoped>
.sp-package-snapshot {
    --sp-text-muted: var(--sa-color-fg-muted);
    --sp-text-strong: var(--sa-color-fg-heading);
}
.sp-package-snapshot__head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: var(--sa-space-5);
    flex-wrap: wrap;
}
.sp-package-snapshot__eyebrow {
    font-size: var(--sa-text-sm);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sp-text-muted);
    margin-bottom: var(--sa-space-2);
    font-weight: 600;
}
.sp-package-snapshot__sub {
    margin: 0;
    color: var(--sp-text-muted);
    font-size: var(--sa-text-md);
}
.sp-package-snapshot__empty {
    color: var(--sp-text-muted);
    font-size: var(--sa-text-md);
    font-style: italic;
}
.sp-package-snapshot__list {
    display: grid;
    grid-template-columns: max-content 1fr;
    column-gap: var(--sa-space-7);
    row-gap: var(--sa-space-3);
    margin: 0;
}
.sp-package-snapshot__list dt {
    font-weight: 600;
    color: var(--sp-text-strong);
}
.sp-package-snapshot__list dd {
    margin: 0;
    color: var(--sp-text-strong);
}
.sp-package-snapshot__muted {
    color: var(--sp-text-muted);
    font-size: var(--sa-text-md);
}
.sp-package-snapshot__bundles {
    margin: 0;
    padding-left: var(--sa-space-5);
    list-style: disc;
}
</style>
