<template>
    <AdminPage class="sa-users">
        <AdminHero :title="resolvedTitle" :subtitle="options?.subtitle" />

        <AdminBody>
            <AdminErrorBanner :error="error" :title="common.errorLoadFailed" :retry="reload" />

            <AdminSection>
                <AdminStatistics :label="resolvedTitle">
                    <AdminKpi
                        v-for="tile in statTiles"
                        :key="tile.id"
                        :label="tile.label"
                        :value="tile.count"
                        :tone="tile.tone"
                        :selected="statusFilter === tile.id"
                        :action="() => (statusFilter = tile.id)"
                    />
                </AdminStatistics>
            </AdminSection>

            <AdminSection
                ref="usersSection"
                :title="common.results"
                class="sa-users__card"
                tabindex="-1"
            >
                <AdminFilters class="q-mb-lg">
                    <q-input
                        v-model="filter.q"
                        outlined
                        dense
                        :label="msg.filterQuery"
                        clearable
                        debounce="250"
                    />
                    <q-input
                        v-model="filter.tenant"
                        outlined
                        dense
                        :label="msg.filterTenant"
                        clearable
                        debounce="250"
                    />
                    <slot name="filters-extra" />
                </AdminFilters>

                <AdminTable
                    v-if="loaded || !error"
                    :rows="filteredRows"
                    :columns="effectiveColumns"
                    :loading="loading"
                    storage-key="users"
                >
                    <template #body-cell-status="{ row }">
                        <q-td>
                            <q-badge
                                :color="row.isActive ? 'positive' : 'grey'"
                                :label="row.isActive ? msg.statusActive : msg.statusDeactivated"
                            />
                            <q-badge
                                v-if="row.invitationStatus === 'PENDING'"
                                color="warning"
                                :label="msg.badgePending"
                                class="q-ml-xs"
                            />
                        </q-td>
                    </template>
                    <template #row-actions="{ row }">
                        <slot name="row-actions" :row="row">
                            <q-btn
                                v-for="action in visibleActions(row)"
                                :key="action.id"
                                flat
                                dense
                                :icon="action.icon"
                                :title="action.label"
                                :color="action.color ?? 'grey-7'"
                                @click="action.handler(row)"
                            />
                        </slot>
                    </template>
                </AdminTable>
            </AdminSection>
        </AdminBody>

        <!-- One dialog, owned by the page. It used to sit in the status cell's
             slot, which is instantiated once per rendered row: a password reset
             opened as many stacked overlays as there were users, each with its
             own focus trap. -->
        <IssuedPasswordDialog
            :issued="issuedPassword"
            :title="msg.resetPassword.otpTitle"
            @acknowledge="issuedPassword = null"
            @hidden="returnFocus"
        />

        <MfaPromptDialog
            v-if="needsMfaDialog"
            :model-value="mfa.show.value"
            :description="mfa.description.value"
            :error="mfa.error.value"
            :setup-hint="options?.mfaSetupHint"
            @update:model-value="mfa.onVisibility"
            @confirm="mfa.onConfirm"
        />
    </AdminPage>
</template>

<script setup lang="ts">
import AdminTable from '../ui/data/AdminTable.vue';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { usersResource } from '../client/resources/users.resource.js';
import { computed, reactive, ref, type ComponentPublicInstance } from 'vue';
import { useAsyncData } from '../vue/use-async-data.js';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import { useSuperAdminNotify } from '../quasar/notify.js';
import { useSuperAdminConfirm } from '../quasar/confirm.js';
import { isWrittenAnswer, type UiConfirmTone } from '../vue/ui-confirm.js';
import IssuedPasswordDialog from '../internal/dialogs/IssuedPasswordDialog.vue';
import { useStayWhile } from '../internal/dialogs/stay-while.js';
import type { IssuedPassword } from '../internal/dialogs/types.js';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminFilters from '../ui/page/AdminFilters.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminKpi from '../ui/data/AdminKpi.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminStatistics from '../ui/data/AdminStatistics.vue';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import { formatMessage, formatShortDay } from '../client/i18n/format.js';
import { nameOfValue } from '../client/value-names.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import {
    useAdminErrorText,
    useSaMessages,
    useSuperAdminI18n,
} from '../vue/use-super-admin-i18n.js';

// Platform standard page: user search. Data-agnostic.
//
// Optional baked-in flows: enableResetPassword/Deactivate + submit* callbacks.
// Default actions are APPENDED to consumer actions.

export interface UserRow {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    isActive: boolean;
    invitationStatus?: string;
    tenantSlug?: string | null;
    lastLoginAt?: string | null;
    [extra: string]: unknown;
}

export interface UserListFilter {
    q?: string;
    tenant?: string;
    [extra: string]: unknown;
}

/**
 * What an app may change about this page.
 *
 * One object rather than nine props, per AP3 §3.2: a page's contract is
 * `resources`, `params` and `options`, whatever the number of knobs behind the
 * last one. A consumer then reads three slots instead of a list that grows
 * every time a page learns something.
 */
export interface UsersPageOptions {
    title?: string;
    subtitle?: string;
    actions?: readonly UserRowAction[];
    /** Offer the reset-password flow. The endpoint is the app's to serve. */
    enableResetPassword?: boolean;
    /** Offer the deactivate flow. */
    enableDeactivate?: boolean;
    /** Per-flow MFA for reset password — the prompt follows the reason. */
    requireMfaForResetPassword?: boolean;
    /** Per-flow MFA for deactivate. */
    requireMfaForDeactivate?: boolean;
    /** Markup shown under the MFA input, e.g. a link to your setup docs. */
    mfaSetupHint?: string;
}

export interface UserRowAction {
    id: string;
    label: string;
    icon: string;
    color?: string;
    condition?: (row: UserRow) => boolean;
    handler: (row: UserRow) => void;
}

const props = defineProps<{
    /**
     * Override the users resource for this page only — a different host, or
     * one operation wrapped. Layered over the app's own override; see
     * AP3 §3.2.
     */
    resources?: ResourceOverride<(typeof usersResource)['ops']>;
    /** Presentation and capability. Never data, never a callback. */
    options?: UsersPageOptions;
}>();

const notify = useSuperAdminNotify();
// `confirm` is taken — `window.confirm` shadows it.
const askConfirm = useSuperAdminConfirm();

// The data layer, reached by name. `resetPassword` and `deactivate` are served
// by the consuming app rather than by the platform — the descriptor records the
// paths every consumer already calls, so the page needs no callbacks for them.
const users = useResource('users', props.resources);

// The generated one-time password. Deliberately not the confirm port: that port
// asks a question, and this dialog asks nothing — it shows a value the operator
// gets exactly one chance to read. A cancel button, or a backdrop that closes
// it, would throw that value away.
/** The password a reset answered with, until the operator says they have it. */
const issuedPassword = ref<IssuedPassword | null>(null);
const msg = useSaMessages('users');
const nav = useSaMessages('nav');
const errorText = useAdminErrorText();
const common = useSaMessages('common');
const shell = useSaMessages('shell');
const { intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();

const resolvedTitle = computed(() => props.options?.title ?? nav.value.pages.users);
const filter = reactive({ q: '', tenant: '' });
// `null` until the users were read: nobody found is something else than nobody read.
const {
    data: loaded,
    pending: loading,
    error,
    refresh: reload,
} = useAsyncData<UserRow[] | null>(
    () => users.list({ q: filter.q || undefined, tenant: filter.tenant || undefined }),
    { initial: null, watch: [() => ({ ...filter })] },
);
const rows = computed(() => loaded.value ?? []);

// Per-flow MFA for reset/deactivate: the action handler awaits `mfa.prompt`,
// which resolves with the code or with null when the user closes the dialog.
const mfa = useMfaPrompt();
const needsMfaDialog = computed(
    () => props.options?.requireMfaForResetPassword || props.options?.requireMfaForDeactivate,
);

// Stat-pill filter (analogous to plan simulation users.jsx):
//   all | active | blocked | never-logged-in | super-admin.
type StatusFilter = 'all' | 'active' | 'blocked' | 'never' | 'super';
const statusFilter = ref<StatusFilter>('all');

function isSuperAdmin(row: UserRow): boolean {
    return (
        row.role === 'SUPER_ADMIN' ||
        row.role === 'PLATFORM_ADMIN' ||
        String(row.role).toLowerCase().includes('super')
    );
}

const filteredRows = computed(() => {
    const f = statusFilter.value;
    if (f === 'all') return rows.value;
    return rows.value.filter((r) => {
        if (f === 'active') return r.isActive;
        if (f === 'blocked') return !r.isActive;
        if (f === 'never') return !r.lastLoginAt;
        if (f === 'super') return isSuperAdmin(r);
        return true;
    });
});

const statTiles = computed<
    Array<{
        id: StatusFilter;
        label: string;
        /** `null` where no user was read; the tile then shows a dash. */
        count: number | null;
        tone?: 'positive' | 'warn' | 'muted' | 'purple';
    }>
>(() => {
    const counted = (count: number) => (loaded.value ? count : null);
    let active = 0;
    let blocked = 0;
    let never = 0;
    let supr = 0;
    for (const r of rows.value) {
        if (r.isActive) active++;
        else blocked++;
        if (!r.lastLoginAt) never++;
        if (isSuperAdmin(r)) supr++;
    }
    return [
        { id: 'all', label: common.value.all, count: counted(rows.value.length) },
        { id: 'active', label: common.value.active, count: counted(active), tone: 'positive' },
        { id: 'blocked', label: msg.value.tiles.blocked, count: counted(blocked), tone: 'muted' },
        { id: 'never', label: msg.value.tiles.neverLoggedIn, count: counted(never), tone: 'warn' },
        { id: 'super', label: msg.value.tiles.superAdmins, count: counted(supr), tone: 'purple' },
    ];
});

const baseColumns = computed(() => [
    {
        name: 'email',
        label: msg.value.columns.email,
        field: 'email',
        align: 'left' as const,
        sortable: true,
    },
    {
        name: 'name',
        label: common.value.name,
        field: (r: UserRow) => `${r.firstName} ${r.lastName}`,
        align: 'left' as const,
    },
    {
        name: 'tenant',
        label: msg.value.columns.tenant,
        field: (r: UserRow) => r.tenantSlug ?? msg.value.tenantFallback,
        align: 'left' as const,
    },
    {
        name: 'role',
        label: msg.value.columns.role,
        field: (r: UserRow) => nameOfValue(msg.value.roles, r.role),
        align: 'left' as const,
    },
    { name: 'status', label: common.value.status, field: 'isActive', align: 'left' as const },
    {
        name: 'lastLogin',
        label: msg.value.columns.lastLogin,
        field: (r: UserRow) =>
            r.lastLoginAt ? formatShortDay(days.ofMoment(r.lastLoginAt), intlLocale.value) : '—',
        align: 'left' as const,
    },
]);

// Built-in default actions — APPENDED to consumer actions, not replaced.
const bakedActions = computed<UserRowAction[]>(() => {
    const out: UserRowAction[] = [];
    if (props.options?.enableResetPassword) {
        out.push({
            id: 'reset-password',
            label: msg.value.resetPassword.action,
            icon: 'lock_reset',
            color: 'primary',
            handler: (row) => onResetPasswordClick(row),
        });
    }
    if (props.options?.enableDeactivate) {
        out.push({
            id: 'deactivate',
            label: msg.value.deactivate.action,
            icon: 'block',
            color: 'negative',
            condition: (row) => (row as UserRow & { status?: string }).status !== 'suspended',
            handler: (row) => onDeactivateClick(row),
        });
    }
    return out;
});

const mergedActions = computed<readonly UserRowAction[]>(() => [
    ...(props.options?.actions ?? []),
    ...bakedActions.value,
]);

const effectiveColumns = computed(() => {
    const cols = [...baseColumns.value];
    return cols;
});

function visibleActions(row: UserRow): UserRowAction[] {
    return mergedActions.value.filter((a) => !a.condition || a.condition(row));
}

defineExpose({ reload });

// MFA loop analogous to PilotsPage: on 401 the dialog stays open.
// `invoke` must accept the code (empty when requireMfa=false) and deliver
// the `oneTimePassword` result optionally returned by the server.
async function runAction<R>(
    actionLabel: string,
    requireMfa: boolean,
    invoke: (code: string) => Promise<R>,
    onSuccess: (result: R) => void,
): Promise<void> {
    if (!requireMfa) {
        try {
            const result = await invoke('');
            onSuccess(result);
        } catch (err) {
            notify('negative', errorText(err));
        }
        return;
    }
    try {
        const outcome = await mfa.run(actionLabel, shell.value.mfa.invalidCode, invoke);
        if (outcome.done) onSuccess(outcome.value);
    } catch (err) {
        notify('negative', errorText(err));
    }
}

/**
 * Asks for the reason with the confirmation (`SC-ADM-020`): the reason as
 * written, or `null` where the operator cancelled, or where a confirm port of
 * the app's own let a blank answer through — which they are told.
 */
async function askForReason(
    title: string,
    confirmLabel: string,
    tone?: UiConfirmTone,
): Promise<string | null> {
    const { ok: confirmed, value: reason } = await askConfirm({
        title,
        message: msg.value.reasonPrompt,
        confirmLabel,
        cancelLabel: common.value.cancel,
        tone,
        prompt: { type: 'text', required: true },
    });
    if (!confirmed) return null;
    if (!isWrittenAnswer(reason)) {
        notify('warning', msg.value.reasonMissing);
        return null;
    }
    return reason;
}

// The answer may carry the password, and a page gone by then takes no answer.
const resetting = ref(false);
useStayWhile(() => resetting.value);

async function resetPassword(row: UserRow, reason: string, code: string): Promise<unknown> {
    resetting.value = true;
    try {
        return await users.resetPassword(row.id, reason, code);
    } finally {
        resetting.value = false;
    }
}

const usersSection = ref<ComponentPublicInstance | null>(null);

/**
 * The password's dialog opened from another that asked for the reason or the
 * code, and is gone when it closes: focus is nowhere then, and the users take it.
 */
function returnFocus(): void {
    const section: unknown = usersSection.value?.$el;
    if (document.activeElement === document.body && section instanceof HTMLElement) section.focus();
}

/** The password the application answered a reset with; `null` where it answered none. */
function oneTimePasswordOf(answer: unknown): string | null {
    if (!answer || typeof answer !== 'object' || !('oneTimePassword' in answer)) return null;
    return typeof answer.oneTimePassword === 'string' ? answer.oneTimePassword || null : null;
}

async function onResetPasswordClick(row: UserRow): Promise<void> {
    const reason = await askForReason(
        formatMessage(msg.value.resetPassword.dialogTitle, { email: row.email }),
        common.value.reset,
    );
    if (reason === null) return;
    await runAction(
        formatMessage(msg.value.resetPassword.mfaDescription, {
            email: row.email,
            reason: reason.trim(),
        }),
        !!props.options?.requireMfaForResetPassword,
        (code) => resetPassword(row, reason, code),
        (data) => {
            // An application that sends the password itself answers without one.
            const password = oneTimePasswordOf(data);
            if (password) issuedPassword.value = { password, email: row.email };
            else notify('positive', msg.value.resetPassword.success);
            void reload();
        },
    );
}

async function onDeactivateClick(row: UserRow): Promise<void> {
    const reason = await askForReason(
        formatMessage(msg.value.deactivate.dialogTitle, { email: row.email }),
        msg.value.deactivate.action,
        'negative',
    );
    if (reason === null) return;
    await runAction(
        formatMessage(msg.value.deactivate.mfaDescription, {
            email: row.email,
            reason: reason.trim(),
        }),
        !!props.options?.requireMfaForDeactivate,
        (code) => users.deactivate(row.id, reason, code),
        () => {
            notify('positive', formatMessage(msg.value.deactivate.success, { email: row.email }));
            void reload();
        },
    );
}
</script>

<style scoped></style>
