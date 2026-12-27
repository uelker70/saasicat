<template>
    <AdminPage class="sa-pilots">
        <AdminHero
            :title="nav.pages.pilots"
            :subtitle="
                loaded ? formatMessage(msg.subtitleCount, { count: loaded.length }) : undefined
            "
        >
            <template #actions>
                <slot name="head-options?.actions">
                    <q-btn
                        v-if="options?.enableCreate"
                        ref="createButton"
                        unelevated
                        no-caps
                        color="primary"
                        icon="add"
                        :label="resolvedCreateLabel"
                        @click="showCreate = true"
                    />
                </slot>
            </template>
        </AdminHero>

        <AdminBody>
            <AdminErrorBanner :error="error" :title="common.errorLoadFailed" :retry="reload" />

            <AdminStatistics :label="nav.pages.pilots">
                <AdminKpi
                    v-for="tile in statTiles"
                    :key="tile.id"
                    :label="tile.label"
                    :value="tile.count"
                    :sub="tile.hint"
                    :tone="tile.tone"
                    :selected="filter === tile.id"
                    :action="() => (filter = tile.id)"
                />
            </AdminStatistics>

            <AdminBanner v-if="reviewSoon.length" tone="warning" icon="event">
                {{ formatMessage(msg.list.reviewSoonBanner, { count: reviewSoon.length }) }}
            </AdminBanner>

            <AdminSection class="sa-pilots__card">
                <AdminTable
                    v-if="loaded || !error"
                    :rows="filteredRows"
                    :columns="effectiveColumns"
                    :loading="loading || release.reading.value"
                    storage-key="pilots"
                >
                    <template #row-actions="{ row }">
                        <slot name="row-actions" :row="row">
                            <q-btn
                                v-for="action in visibleActions(row)"
                                :key="action.id"
                                flat
                                dense
                                round
                                class="sa-icon-btn"
                                :color="action.color === 'negative' ? 'negative' : undefined"
                                :icon="action.icon"
                                :title="action.label"
                                @click="action.handler(row)"
                            />
                        </slot>
                    </template>
                </AdminTable>
            </AdminSection>
        </AdminBody>

        <PilotCreateDialog
            v-if="options?.enableCreate"
            v-model="showCreate"
            :plan-options="effectiveCreatePlanOptions"
            :default-plan="defaultPlan"
            :copy="options?.copy"
            :require-mfa="options?.requireMfa"
            :mfa-setup-hint="options?.mfaSetupHint"
            :submit="pilots.create"
            @created="onCreated"
        />

        <IssuedPasswordDialog
            :issued="issuedPassword"
            :title="msg.list.createdPasswordTitle"
            @acknowledge="issuedPassword = null"
            @hidden="returnFocus"
        />

        <PilotEditDialog
            v-if="options?.enableEdit"
            v-model="showEdit"
            :row="editRow"
            :plan-options="bakedPlanOptions"
            :copy="options?.copy"
            :require-mfa="options?.requireMfa"
            :mfa-setup-hint="options?.mfaSetupHint"
            :submit="pilots.update"
            @updated="onUpdated"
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
import IssuedPasswordDialog from '../internal/dialogs/IssuedPasswordDialog.vue';
import type { IssuedPassword, PilotRow } from '../internal/dialogs/types.js';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { pilotsResource } from '../client/resources/pilots.resource.js';
import type { plansResource } from '../client/resources/plans.resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import AdminBanner from '../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import { computed, onMounted, ref, type ComponentPublicInstance } from 'vue';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import { useAsyncData } from '../vue/use-async-data.js';
import { useDeletionHoldRelease } from '../vue/use-deletion-hold-release.js';
import { useSuperAdminManifest } from '../vue/use-super-admin-context.js';
import { formatMessage, formatShortDay } from '../client/i18n/format.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import {
    useAdminErrorText,
    useSaMessages,
    useSuperAdminI18n,
} from '../vue/use-super-admin-i18n.js';
import { useSuperAdminNotify } from '../quasar/notify.js';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminKpi from '../ui/data/AdminKpi.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import AdminStatistics from '../ui/data/AdminStatistics.vue';
import PilotCreateDialog from '../internal/dialogs/PilotCreateDialog.vue';
import PilotEditDialog from '../internal/dialogs/PilotEditDialog.vue';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import { useSuperAdminConfirm } from '../quasar/confirm.js';
import type { PilotCopy, PilotCreateResult, PilotEditResult } from '../internal/dialogs/types.js';

// Platform standard page: pilot tenants. Data-agnostic.
//
// Optional baked-in flows: consumers can set `enableCreate/Edit/Extend/Revoke`
// + provide the matching `submit*` callbacks, then the page mounts the
// dialogs itself and appends the default actions to the `actions` prop.
// Anyone needing more control (e.g. MFA flows) omits enable* and provides
// the actions/dialogs themselves as before — no behavior change.

export type { PilotRow } from '../internal/dialogs/types.js';

/**
 * What an app may change about this page.
 *
 * One object rather than 21 props, per AP3 §3.2: a page's contract is
 * `resources`, `params` and `options`, whatever the number of knobs behind
 * the last one.
 */
export interface PilotsPageOptions {
    actions?: readonly PilotRowAction[];
    enableCreate?: boolean;
    enableEdit?: boolean;
    enableExtend?: boolean;
    enableRevoke?: boolean;
    /** Tenant vocabulary for the create/edit dialog (neutral defaults otherwise). */
    copy?: PilotCopy;
    /** Static plan options (alternative to loadPlanOptions). */
    createPlanOptions?: readonly (string | PilotPlanOption)[];
    defaultCreatePlan?: string;
    /** MFA requirement for the create/edit dialog (passed through to sub-dialogs). */
    requireMfa?: boolean;
    /** Per-flow MFA for Extend — shows MfaPromptDialog after the date prompt. */
    requireMfaForExtend?: boolean;
    /** Per-flow MFA for Revoke — shows MfaPromptDialog after the confirm prompt. */
    requireMfaForRevoke?: boolean;
    mfaSetupHint?: string;
    createLabel?: string;
    defaultActions?: readonly PilotDefaultActionId[];
}

export interface PilotRowAction {
    id: string;
    label: string;
    icon: string;
    color?: string;
    condition?: (row: PilotRow) => boolean;
    handler: (row: PilotRow) => void;
}

/** Plan option for the built-in create/edit dialog. */
export interface PilotPlanOption {
    label: string;
    value: string;
    color?: string;
}

export type PilotDefaultActionId = 'edit' | 'extend' | 'revoke';

/** The row actions a page offers when the app names none. */
const DEFAULT_PILOT_ACTIONS: readonly PilotDefaultActionId[] = ['edit', 'extend', 'revoke'];

const props = defineProps<{
    /**
     * Override the pilots, plans or tenants resource for this page only.
     * Layered over the app's own override; see AP3 §3.2.
     */
    resources?: {
        pilots?: ResourceOverride<(typeof pilotsResource)['ops']>;
        plans?: ResourceOverride<(typeof plansResource)['ops']>;
        tenants?: ResourceOverride<(typeof tenantsResource)['ops']>;
    };
    /** Presentation and capability. Never data, never a callback. */
    options?: PilotsPageOptions;
}>();

const msg = useSaMessages('pilots');
const nav = useSaMessages('nav');
const errorText = useAdminErrorText();
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();
const resolvedCreateLabel = computed(() => props.options?.createLabel ?? msg.value.createAction);

const notify = useSuperAdminNotify();
// `confirm` is taken — `window.confirm` shadows it and the typechecker says so.
const askConfirm = useSuperAdminConfirm();

// The data layer, reached by name. Pilots are served by the consuming app, not
// by the platform — the descriptor records the paths every consumer already
// calls, so the page needs none of the seven callbacks it used to take.
const pilots = useResource('pilots', props.resources?.pilots);
const plansOps = useResource('plans', props.resources?.plans);
const tenants = useResource('tenants', props.resources?.tenants);
const shellManifest = useSuperAdminManifest();
const release = useDeletionHoldRelease(
    computed(() => shellManifest),
    tenants,
);
// `null` until the pilots were read: no pilot is something else than none read.
const list = useAsyncData<PilotRow[] | null>(() => pilots.list(), {
    initial: null,
    immediate: false,
});
const review = useAsyncData<PilotRow[]>(() => pilots.reviewSoon(), {
    initial: [],
    immediate: false,
});
const loaded = list.data;
const rows = computed(() => loaded.value ?? []);
const reviewSoon = review.data;
const loading = computed(() => list.pending.value || review.pending.value);
const error = computed(() => list.error.value ?? review.error.value);

const showCreate = ref(false);
/** The password generated for a pilot just created, until the operator says they have it. */
const issuedPassword = ref<IssuedPassword | null>(null);
const createButton = ref<ComponentPublicInstance | null>(null);
const showEdit = ref(false);
const editRow = ref<PilotRow | null>(null);
const bakedPlanOptions = ref<PilotPlanOption[]>([]);

// Per-flow MFA for extend/revoke: `runWithMfa` awaits `mfa.prompt`, which
// resolves with the code or with null when the user closes the dialog.
const mfa = useMfaPrompt();
const needsMfaDialog = computed(
    () => props.options?.requireMfaForExtend || props.options?.requireMfaForRevoke,
);

// Consumers can set `createPlanOptions` instead of `loadPlanOptions`
// (e.g. apps with a hard-coded plan list).
const effectiveCreatePlanOptions = computed<readonly (string | PilotPlanOption)[]>(() => {
    if (props.options?.createPlanOptions && props.options?.createPlanOptions.length > 0) {
        return props.options?.createPlanOptions;
    }
    return bakedPlanOptions.value;
});
const defaultPlan = computed<string | undefined>(() => {
    if (props.options?.defaultCreatePlan) return props.options?.defaultCreatePlan;
    const first = effectiveCreatePlanOptions.value[0];
    if (!first) return undefined;
    return typeof first === 'string' ? first : first.value;
});

// Stat pill filter — analogous to the plan-simulation pilots.jsx:
//   all | active | expiring (≤14 days) | expired.
const EXPIRING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
type StatusFilter = 'all' | 'active' | 'expiring' | 'expired';
const filter = ref<StatusFilter>('all');

function classifyRow(row: PilotRow): Exclude<StatusFilter, 'all'> {
    if (!row.pilotEndsAt) return 'active';
    const t = new Date(row.pilotEndsAt).getTime();
    if (Number.isNaN(t)) return 'active';
    const now = Date.now();
    if (t <= now) return 'expired';
    if (t - now <= EXPIRING_WINDOW_MS) return 'expiring';
    return 'active';
}

const filteredRows = computed(() => {
    if (filter.value === 'all') return rows.value;
    return rows.value.filter((r) => classifyRow(r) === filter.value);
});

const statTiles = computed<
    Array<{
        id: StatusFilter;
        label: string;
        /** `null` where no pilot was read; the tile then shows a dash. */
        count: number | null;
        tone?: 'positive' | 'warn' | 'danger';
        hint?: string;
    }>
>(() => {
    const counts = { all: rows.value.length, active: 0, expiring: 0, expired: 0 };
    for (const r of rows.value) counts[classifyRow(r)]++;
    const counted = (count: number) => (loaded.value ? count : null);
    return [
        { id: 'all', label: common.value.all, count: counted(counts.all) },
        {
            id: 'active',
            label: common.value.active,
            count: counted(counts.active),
            tone: 'positive',
        },
        {
            id: 'expiring',
            label: msg.value.list.tileExpiring,
            count: counted(counts.expiring),
            tone: 'warn',
            hint: msg.value.list.tileExpiringHint,
        },
        {
            id: 'expired',
            label: common.value.expired,
            count: counted(counts.expired),
            tone: 'danger',
        },
    ];
});

const baseColumns = computed(() => [
    {
        name: 'slug',
        label: msg.value.list.columnSlug,
        field: (r: PilotRow) => r.tenant.slug,
        align: 'left' as const,
        sortable: true,
    },
    {
        name: 'name',
        label: common.value.name,
        field: (r: PilotRow) => r.tenant.name,
        align: 'left' as const,
    },
    { name: 'plan', label: msg.value.list.columnPlan, field: 'plan', align: 'left' as const },
    {
        name: 'note',
        label: msg.value.list.columnNote,
        field: (r: PilotRow) => r.pilotNote ?? '—',
        align: 'left' as const,
    },
    {
        name: 'grantedBy',
        label: msg.value.list.columnGrantedBy,
        field: (r: PilotRow) => r.grantedBy ?? '—',
        align: 'left' as const,
    },
    {
        name: 'pilotEndsAt',
        label: msg.value.list.columnEndsAt,
        field: (r: PilotRow) => formatDate(r.pilotEndsAt) ?? '∞',
        align: 'left' as const,
    },
]);

// Built-in default actions (edit/extend/revoke) — are APPENDED to the
// consumer `actions`, not replaced. Order follows the `defaultActions` prop.
const bakedActions = computed<PilotRowAction[]>(() => {
    const out: PilotRowAction[] = [];
    for (const id of props.options?.defaultActions ?? DEFAULT_PILOT_ACTIONS) {
        if (id === 'edit' && props.options?.enableEdit) {
            out.push({
                id: 'edit',
                label: common.value.edit,
                icon: 'edit',
                color: 'primary',
                handler: (row) => onEditClick(row),
            });
        } else if (id === 'extend' && props.options?.enableExtend) {
            out.push({
                id: 'extend',
                label: msg.value.list.actionExtend,
                icon: 'event_repeat',
                color: 'primary',
                handler: (row) => onExtendClick(row),
            });
        } else if (id === 'revoke' && props.options?.enableRevoke) {
            out.push({
                id: 'revoke',
                label: msg.value.list.actionRevoke,
                icon: 'block',
                color: 'negative',
                handler: (row) => onRevokeClick(row),
            });
        }
    }
    return out;
});

const mergedActions = computed<readonly PilotRowAction[]>(() => [
    ...(props.options?.actions ?? []),
    ...bakedActions.value,
]);

const effectiveColumns = computed(() => {
    const cols = [...baseColumns.value];
    return cols;
});

function visibleActions(row: PilotRow): PilotRowAction[] {
    return mergedActions.value.filter((a) => !a.condition || a.condition(row));
}

async function reload(): Promise<void> {
    await list.refresh();
    // Which pilots end soon is a question about the list, and the banner says one failure.
    if (!list.error.value) await review.refresh();
}

defineExpose({ reload });

/**
 * The plans a pilot can be put on, from the platform's plan list.
 *
 * A failure leaves the list empty rather than propagating: the create dialog
 * degrades to a free-text plan key, which is worse than a picker and much
 * better than a page that will not open.
 */
async function reloadPlanOptions(): Promise<void> {
    try {
        const plans = await plansOps.list();
        bakedPlanOptions.value = plans.map((plan) => ({
            label: plan.label ?? plan.planKey,
            value: plan.planKey,
        }));
    } catch {
        bakedPlanOptions.value = [];
    }
}

onMounted(() => {
    void reload();
    void reloadPlanOptions();
});

function onEditClick(row: PilotRow): void {
    editRow.value = row;
    showEdit.value = true;
}

function onUpdated(result: PilotEditResult): void {
    notify('positive', formatMessage(msg.value.list.updatedNotice, { slug: result.slug }), {
        caption: result.changed?.length
            ? formatMessage(msg.value.list.updatedChangedCaption, {
                  fields: result.changed.join(', '),
              })
            : undefined,
    });
    void reload();
}

/**
 * The password's dialog opened from the form that sent the pilot, which is gone
 * when it closes: focus is nowhere then, and the button that began it takes it.
 */
function returnFocus(): void {
    const button: unknown = createButton.value?.$el;
    if (document.activeElement === document.body && button instanceof HTMLElement) button.focus();
}

function onCreated(result: PilotCreateResult, adminEmail: string): void {
    notify('positive', formatMessage(msg.value.list.createdNotice, { slug: result.slug }));
    issuedPassword.value = result.initialPassword
        ? { password: result.initialPassword, tenant: result.slug, email: adminEmail }
        : null;
    void reload();
}

// Called by the MFA submit — a refused code keeps the MFA dialog open
// so the user can correct it. Otherwise notify+close+reload.
async function runAction(
    actionLabel: string,
    successMessage: string,
    requireMfa: boolean,
    invoke: (code: string) => Promise<void>,
): Promise<void> {
    if (!requireMfa) {
        try {
            await invoke('');
            notify('positive', successMessage);
            await reload();
        } catch (err) {
            notify('negative', errorText(err));
        }
        return;
    }
    try {
        const outcome = await mfa.run(actionLabel, msg.value.mfa.invalidCode, invoke);
        if (!outcome.done) return;
        notify('positive', successMessage);
        await reload();
    } catch (err) {
        notify('negative', errorText(err));
    }
}

async function onExtendClick(row: PilotRow): Promise<void> {
    const { ok, value: until } = await askConfirm({
        title: formatMessage(msg.value.list.extendTitle, { slug: row.tenant.slug }),
        message: msg.value.list.extendMessage,
        confirmLabel: msg.value.list.actionExtend,
        cancelLabel: common.value.cancel,
        prompt: { initial: row.pilotEndsAt ? days.stored(row.pilotEndsAt) : '', type: 'date' },
    });
    if (!ok || !until) return;

    const written = formatShortDay(until, intlLocale.value);
    await runAction(
        formatMessage(msg.value.list.extendMfaDescription, {
            slug: row.tenant.slug,
            until: written,
        }),
        formatMessage(msg.value.list.extendSuccess, { until: written }),
        !!props.options?.requireMfaForExtend,
        (code) => pilots.extend(row.tenant.slug, until, code),
    );
}

async function onRevokeClick(row: PilotRow): Promise<void> {
    const notice = await release.read(row.tenant.slug, 'pilot');
    if (!notice) return;
    const { ok } = await askConfirm({
        title: formatMessage(msg.value.list.revokeTitle, { slug: row.tenant.slug }),
        message: notice.sentence
            ? `${msg.value.list.revokeLead} ${notice.sentence}`
            : msg.value.list.revokeMessage,
        confirmLabel: msg.value.list.actionRevoke,
        cancelLabel: common.value.cancel,
        tone: 'negative',
    });
    if (!ok) return;

    await runAction(
        formatMessage(msg.value.list.revokeMfaDescription, { slug: row.tenant.slug }),
        msg.value.list.revokeSuccess,
        !!props.options?.requireMfaForRevoke,
        (code) => pilots.revoke(row.tenant.slug, code),
    );
}

/** The day picked as a pilot's end, in the short form the list writes. */
function formatDate(iso: string | null | undefined): string | null {
    return iso ? formatShortDay(days.stored(iso), intlLocale.value) : null;
}
</script>

<style scoped></style>
