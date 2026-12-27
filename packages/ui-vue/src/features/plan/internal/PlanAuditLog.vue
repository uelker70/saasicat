<template>
    <AdminSection
        :title="msg.auditLog.title"
        :subtitle="msg.auditLog.subtitle"
        class="pd-panel pd-audit"
    >
        <div class="pd-audit-body">
            <div v-if="loadingAudit" class="pd-diff-empty">{{ msg.auditLog.loading }}</div>
            <div v-else-if="unreadable" class="pd-diff-empty" role="status">
                {{ msg.auditLog.unreadable }}
            </div>
            <div v-for="a in auditRows" :key="a.id" class="pd-audit-row">
                <span :class="['pd-audit-dot', `pd-audit-${auditKind(a.action)}`]" />
                <span class="pd-audit-when">{{ formatAuditDate(a.createdAt) }}</span>
                <span class="pd-audit-avatar">{{ auditInitial(a) }}</span>
                <span class="pd-audit-who">{{ auditWho(a) }}</span>
                <span class="pd-audit-what">{{ auditWhat(a) }}</span>
            </div>
        </div>
    </AdminSection>
</template>

<script setup lang="ts">
import type { PlanVersionRow } from '@saasicat/core';
import { formatMessage } from '../../../client/i18n/format.js';
import AdminSection from '../../../ui/page/AdminSection.vue';
import { useActorName } from '../../../vue/use-actor-name.js';
import { useSaMessages, useSuperAdminI18n } from '../../../vue/use-super-admin-i18n.js';
import type { AuditRow } from './plan-detail.types.js';

const props = defineProps<{
    auditRows: AuditRow[];
    /** The versions of the plan, for the number an entry about one is read by. */
    versions: PlanVersionRow[];
    loadingAudit: boolean;
    unreadable: boolean;
}>();

const msg = useSaMessages('planDetail');
const { intlLocale } = useSuperAdminI18n();
const nameOf = useActorName();

/** What the platform writes about a plan's version; an application names its own actions. */
const ACTION_TEXTS: ReadonlyMap<string, 'actionPublish' | 'actionTerminate' | 'actionRetire'> =
    new Map([
        ['PLAN_VERSION_PUBLISH', 'actionPublish'],
        ['PLAN_VERSION_TERMINATE', 'actionTerminate'],
        ['PLAN_VERSION_RETIRE', 'actionRetire'],
    ]);

function auditWhat({ action, entityId }: AuditRow): string {
    const text = ACTION_TEXTS.get(action);
    if (!text) return action;
    const version = props.versions.find(({ id }) => id === entityId)?.version ?? '?';
    return formatMessage(msg.value.auditLog[text], { version });
}

function auditKind(action: string): string {
    const a = action.toLowerCase();
    if (a.includes('publish')) return 'publish';
    if (a.includes('create') && a.includes('draft')) return 'draft';
    if (a.includes('create')) return 'add';
    if (a.includes('delete')) return 'remove';
    return 'change';
}

function auditWho(a: AuditRow): string {
    if (a.user?.firstName || a.user?.lastName) {
        return `${a.user.firstName ?? ''} ${a.user.lastName ?? ''}`.trim();
    }
    if (a.user?.email) return a.user.email;
    if (a.actorTag) return nameOf(a.actorTag);
    return a.userEmail ?? msg.value.auditLog.system;
}

function auditInitial(a: AuditRow): string {
    return auditWho(a)[0]?.toUpperCase() ?? '?';
}

/**
 * A moment with its time of day, as the reader's clock shows it and with the
 * zone named — today's by its time alone.
 */
function formatAuditDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const isToday = d.toDateString() === new Date().toDateString();
    const time = d.toLocaleTimeString(intlLocale.value, {
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short',
    });
    if (isToday) return formatMessage(msg.value.auditLog.today, { time });
    const day = d.toLocaleString(intlLocale.value, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
    return `${day} · ${time}`;
}
</script>
