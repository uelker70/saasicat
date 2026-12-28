<template>
    <AdminSection :title="msg.versions.title" class="pd-panel">
        <template #subtitle>
            {{ msg.versions.subtitle }}
        </template>
        <template #actions>
            <div class="pd-panel-head-right">
                <q-btn
                    v-if="!draftVersion"
                    class="btn btn--sm primary"
                    flat
                    dense
                    no-caps
                    :label="newDraftButtonLabel"
                    @click="$emit('createDraft')"
                />
            </div>
        </template>

        <AdminBanner v-if="retirementsError" tone="warning" class="q-mb-sm">
            {{ formatMessage(msg.versions.retirementsUnreadable, { error: retirementsError }) }}
        </AdminBanner>

        <div v-if="chronological.length > 0" class="pd-timeline">
            <div class="pd-timeline-hint">
                <span aria-hidden="true">
                    <q-icon name="bolt" size="12px" />
                </span>
                {{ msg.versions.timelineHint }}
            </div>
            <div class="pd-timeline-bar">
                <div
                    v-for="v in chronological"
                    :key="v.id"
                    :class="[
                        'pd-timeline-seg',
                        statusChip(v),
                        v.id === selectedId ? 'is-selected' : '',
                    ]"
                    :style="{ flex: statusOf(v) === 'draft' ? 1.4 : 1 }"
                    :title="timelineSelectTitle(v)"
                    @click="$emit('update:selectedId', v.id)"
                >
                    v{{ v.version
                    }}<template v-if="statusOf(v) === 'draft'">{{
                        msg.versions.timelineDraftSuffix
                    }}</template>
                </div>
            </div>
            <div class="pd-timeline-ticks">
                <span v-for="(t, i) in timelineTicks" :key="i">{{ t }}</span>
            </div>
        </div>

        <div class="pd-versions">
            <div class="pd-versions-tbl">
                <div class="pd-versions-head">
                    <div>{{ msg.versions.colVersion }}</div>
                    <div>{{ msg.versions.colValidity }}</div>
                    <div>{{ msg.versions.colPrice }}</div>
                    <div>{{ msg.versions.colChangeNote }}</div>
                </div>

                <div
                    v-for="v in tableRows"
                    :key="v.id"
                    :class="[
                        'pd-vrow',
                        statusOf(v) === 'draft' ? 'is-draft' : '',
                        v.id === selectedId ? 'is-selected' : '',
                    ]"
                    @click="$emit('update:selectedId', v.id)"
                >
                    <div>
                        <div class="pd-vcol">
                            <span class="pd-v-num">v{{ v.version }}</span>
                            <span
                                :class="['chip dot', statusChip(v)]"
                                style="font-size: var(--sa-text-2xs)"
                            >
                                {{ saleText(v) }}
                            </span>
                        </div>
                    </div>
                    <div>
                        <div class="pd-validity">
                            <div class="pd-validity-line">
                                <span class="pd-validity-date">
                                    {{ formatDate(v.validFrom) }}
                                </span>
                                <span class="pd-arrow-inf">→</span>
                                <span v-if="v.validUntil" class="pd-validity-date">
                                    {{ formatDate(v.validUntil) }}
                                </span>
                                <span v-else class="pd-arrow-inf">∞</span>
                            </div>
                            <span
                                class="pd-validity-sub"
                                :title="
                                    editabilityOf(v).reason === 'pre-active'
                                        ? msg.versions.preActiveTitle
                                        : undefined
                                "
                            >
                                {{ validityText(v) }}
                            </span>
                            <span
                                v-if="statusOf(v) === 'on-sale' && v.endsAt"
                                class="pd-endsat-badge"
                                :title="endsAtTitle(v.endsAt)"
                            >
                                {{ endsAtBadge(v.endsAt) }}
                            </span>
                            <div v-if="retirementOf?.(v)" class="pd-retirement">
                                <span
                                    class="pd-endsat-badge"
                                    :title="retiredTitle(retirementOf(v)!)"
                                >
                                    {{ retiredChip(retirementOf(v)!) }}
                                </span>
                                <RetirementProgressPills :progress="retirementOf(v)!.progress" />
                            </div>
                        </div>
                    </div>
                    <div>
                        <div>
                            <div class="pd-pricing-m">
                                {{ formatMoney(v.monthlyNet) }} {{ msg.versions.perMonthUnit }}
                            </div>
                            <div class="pd-pricing-y">
                                {{ formatMoney(v.yearlyNet) }} {{ msg.versions.perYearUnit }}
                            </div>
                        </div>
                    </div>
                    <div>
                        <span class="pd-change-note" :title="v.changeNote ?? ''">
                            {{ v.changeNote || '—' }}
                        </span>
                    </div>
                    <div class="pd-row-actions" @click.stop>
                        <template v-if="statusOf(v) === 'draft'">
                            <q-btn
                                class="btn btn--sm primary"
                                flat
                                dense
                                no-caps
                                :title="msg.versions.publishDraftTitle"
                                @click="$emit('publish', v)"
                            >
                                <q-icon name="bolt" size="12px" />
                            </q-btn>
                        </template>
                        <template v-if="editabilityOf(v).editable">
                            <q-btn
                                class="btn btn--sm"
                                flat
                                dense
                                no-caps
                                :title="
                                    editabilityOf(v).reason === 'pre-active'
                                        ? msg.versions.editFutureVersionTitle
                                        : msg.versions.editDraftTitle
                                "
                                @click="$emit('editDraft', v)"
                            >
                                <q-icon name="edit" size="12px" />
                            </q-btn>
                        </template>
                        <!-- A version that follows ends the sale of this one by
                             itself, and the server takes no other day then. -->
                        <q-btn
                            v-if="statusOf(v) === 'on-sale' && v.supersededAt === null"
                            class="btn btn--sm"
                            flat
                            dense
                            no-caps
                            :label="
                                v.endsAt
                                    ? msg.versions.changeEndDateAction
                                    : msg.versions.terminateAction
                            "
                            :title="
                                v.endsAt
                                    ? msg.terminateDialog.titleChangeEndDate
                                    : msg.terminateDialog.titleTerminate
                            "
                            @click="$emit('openTerminate', v)"
                        />
                        <q-btn
                            v-if="canRetire?.(v)"
                            class="btn btn--sm"
                            flat
                            dense
                            no-caps
                            :label="msg.versions.retireAction"
                            :title="msg.versions.retireTitle"
                            @click="$emit('openRetire', v)"
                        />
                    </div>
                </div>
            </div>
        </div>
    </AdminSection>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AdminBanner from '../../../ui/feedback/AdminBanner.vue';
import AdminSection from '../../../ui/page/AdminSection.vue';
import RetirementProgressPills from '../../retirement/RetirementProgressPills.vue';
import type { PlanVersionRow, VersionRetirementView } from '@saasicat/core';
import { formatMessage } from '../../../client/i18n/format.js';
import { useActorName } from '../../../vue/use-actor-name.js';
import { useInstallationDays } from '../../../vue/use-installation-days.js';
import { useSaMessages } from '../../../vue/use-super-admin-i18n.js';
import { useVersionSaleText } from '../../../vue/use-version-sale-text.js';
import type { EditabilityOf, StatusChipOf, StatusOf } from './plan-detail.types.js';

const props = defineProps<{
    chronological: PlanVersionRow[];
    tableRows: PlanVersionRow[];
    selectedId: string | null;
    draftVersion: PlanVersionRow | null;
    nextDraftVersion: number;
    timelineTicks: string[];
    statusOf: StatusOf;
    statusChip: StatusChipOf;
    editabilityOf: EditabilityOf;
    formatMoney: (raw: string | number) => string;
    /**
     * The page's way of writing a day somebody picked, or a calendar day. A
     * moment is turned into its day first (`SC-ADM-048`).
     */
    formatDate: (iso: string | null | undefined) => string;
    /** Whether `version` is offered for retiring; absent where retiring is not served. */
    canRetire?: (version: PlanVersionRow) => boolean;
    /** The most recent announcement that retired `version`, or null. */
    retirementOf?: (version: PlanVersionRow) => VersionRetirementView | null;
    /** Why the announcements could not be read, where they could not. */
    retirementsError?: string | null;
}>();

defineEmits<{
    (e: 'update:selectedId', value: string | null): void;
    (e: 'createDraft'): void;
    (e: 'publish', version: PlanVersionRow): void;
    (e: 'editDraft', version: PlanVersionRow): void;
    (e: 'openTerminate', version: PlanVersionRow): void;
    (e: 'openRetire', version: PlanVersionRow): void;
}>();

const msg = useSaMessages('planDetail');
const days = useInstallationDays();
const nameOf = useActorName();
const saleText = useVersionSaleText();

const newDraftButtonLabel = computed(() =>
    formatMessage(msg.value.versions.newDraftButton, { version: props.nextDraftVersion }),
);

function timelineSelectTitle(version: PlanVersionRow): string {
    return formatMessage(msg.value.versions.timelineSelectTitle, {
        version: version.version,
        status: saleText(version),
    });
}

function validityLabel(version: PlanVersionRow): string {
    const status = props.statusOf(version);
    if (status === 'draft' || status === 'scheduled') return msg.value.versions.validityPlanned;
    if (status === 'on-sale') return msg.value.versions.validityActive;
    return msg.value.versions.validityHistoric;
}

/** Where the version stands, and whether it can still be edited although it is published. */
function validityText(version: PlanVersionRow): string {
    const stands = validityLabel(version);
    return props.editabilityOf(version).reason === 'pre-active'
        ? `${stands} · ${msg.value.versions.preActiveChip}`
        : stands;
}

function endsAtTitle(endsAt: string): string {
    return formatMessage(msg.value.versions.endsAtTitle, { date: props.formatDate(endsAt) });
}

function retiredChip(record: VersionRetirementView): string {
    return formatMessage(msg.value.versions.retiredChip, {
        planKey: record.replacement.planKey,
        version: record.replacement.version,
    });
}

function retiredTitle(record: VersionRetirementView): string {
    return formatMessage(msg.value.versions.retiredTitle, {
        date: props.formatDate(days.ofMoment(String(record.announcedAt))),
        by: nameOf(record.announcedBy),
    });
}

function endsAtBadge(endsAt: string): string {
    return formatMessage(msg.value.versions.endsAtBadge, { date: props.formatDate(endsAt) });
}
</script>
