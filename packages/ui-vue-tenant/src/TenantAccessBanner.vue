<template>
    <div
        v-if="held"
        class="sp-access-banner"
        :class="{ 'sp-access-banner--stopped': held.state !== 'read-only' }"
        role="status"
        :aria-labelledby="stateId"
    >
        <p :id="stateId" class="sp-access-banner__state">{{ stateSentence }}</p>
        <ul class="sp-access-banner__reasons">
            <li v-for="(line, index) in reasonLines" :key="index" class="sp-access-banner__reason">
                {{ line }}
            </li>
        </ul>
        <template v-if="keptLines.length > 0">
            <p :id="keepId" class="sp-access-banner__keep-heading">
                {{ i18n.accessKeepHeading }}
            </p>
            <ul class="sp-access-banner__keep" :aria-labelledby="keepId">
                <li
                    v-for="(line, index) in keptLines"
                    :key="index"
                    class="sp-access-banner__keep-line"
                >
                    {{ line }}
                </li>
            </ul>
        </template>
        <div v-if="payable || exportable || returnable" class="sp-access-banner__actions">
            <TenantButton v-if="payable" :loading="account.paying.value" @click="account.payNow()">
                {{ i18n.accountPayNow }}
            </TenantButton>
            <TenantButton v-if="exportable" :loading="exportBusy" @click="takeExport">
                {{ i18n.accessExport }}
            </TenantButton>
            <TenantButton v-if="returnable" @click="returnOpen = true">
                {{ i18n.returnAction }}
            </TenantButton>
        </div>
        <template v-if="payable">
            <p v-if="onlyUnpaid" class="sp-access-banner__hint">{{ hint }}</p>
            <p v-if="account.payError.value" class="sp-access-banner__error" role="alert">
                {{ i18n.accountPayFailed }}
            </p>
            <p v-else-if="startedMessage" class="sp-access-banner__hint">{{ startedMessage }}</p>
        </template>
        <p v-else-if="askBilling" class="sp-access-banner__hint">
            {{ i18n.accessAskBilling }}
        </p>
        <p v-if="returnHeldUp" class="sp-access-banner__hint">{{ returnHeldUp }}</p>
        <p v-if="exportFailure" class="sp-access-banner__error" role="alert">
            {{ exportFailure }}
        </p>
        <TenantReturnDialog
            v-model="returnOpen"
            :http="http"
            :api-prefix="apiPrefix"
            :format-date="formatDate"
            :format-currency="formatCurrency"
            :quota-label="quotaLabel"
            :format-quota-value="formatQuotaValue"
            :holds-billing-permission="held.holdsBillingPermission"
            :unpaid-stays="unpaid"
        />
    </div>
</template>

<script setup lang="ts">
import {
    useSuperAdminI18n,
    useTenantAccessState,
    useTenantAccount,
    useTenantExport,
    useTenantKeep,
    type HttpClient,
} from '@saasicat/ui-vue';
import { computed, ref, useId, watch } from 'vue';

import { payNowHint, paymentStartedMessage } from './tenant-billing-section/payment-started.js';
import {
    accessReasonLine,
    accessStateSentence,
    exportFailureSentence,
    heldBackView,
    keepLines,
} from './tenant-access/access-lines.js';
import { returnHeldUpSentence } from './tenant-access/return-terms.js';
import TenantReturnDialog from './tenant-access/TenantReturnDialog.vue';
import { useTenantI18n } from './tenant-i18n.js';
import TenantButton from './ui/TenantButton.vue';
import './ui/tenant-ui.css';

// TenantAccessBanner — why the tenant is held back, above the application for
// every one of its users (`SC-ADM-054`). It says the state in the words a
// refused request uses for it, and beneath it each reason from its day in the
// installation. Under an invoice unpaid on its due date, a user who holds the
// billing permission reads the invoice by its number and can pay it from here,
// told before pressing when the account opens again by card and by direct
// debit (`SC-PRIC-128`); anybody else is told who can pay it.
//
// The state is read on mount and again every minute, so a hold begun or lifted
// while the page is open shows without a reload.
//
// Paying is offered, and a user without the permission told who can pay, only
// while the tenant is read-only: a suspension and a deletion under way let no
// payment through, and paying would be refused.
//
// Once its subscription has ended, every user reads the last day the tenant
// can still read and the day its data is deleted on (`SC-CANC-037`), and its
// administrator can take the tenant's full export from here where the server
// says they may (`SC-PRIV-020`): downloaded from the platform, or, where the
// server says the application delivers it, started through the application's
// `take-export` listener. A download that fails says why beneath and leaves
// the banner as it was.
//
// Where the server says they may (`mayReturn`, `SC-CANC-039`), the tenant's
// administrator can subscribe again from here: a dialog of its own states what
// the new subscription costs and that the deletion is lifted, and once it is
// taken out the state is read again — the banner goes, or stays for an invoice
// still unpaid. Where a contract of the tenant still runs, which only the
// operator can end, the banner says so in its place.
//
// While an end holds the tenant to reading, every user also reads what the
// tenant keeps for obligations of its own (`SC-PRIV-022`), in the reader's
// language. The application is asked for it once per page, not with each read
// of the state; where it cannot be read, the banner stays as it was.
//
// While the state is being read, where the tenant is open, and where it cannot
// be read, the banner shows nothing — a refused request still says why on its
// own, and a banner announcing that it failed would sit above every page.

/** What the console says where the application delivers the export and nothing starts it. */
const EXPORT_NOT_LISTENED_TO =
    "TenantAccessBanner: the server says the application delivers the tenant's export " +
    "(exportDeliveredBy: 'application'), and nothing listens to take-export, so the export " +
    "button cannot start it. Bind @take-export to the application's own download.";

const props = defineProps<{
    http?: HttpClient;
    /** The prefix the billing routes sit under. Default `/billing`. */
    apiPrefix?: string;
    /** A day, as the application writes days. */
    formatDate: (iso: string) => string;
    /**
     * A net amount in the installation's currency, as the application writes
     * amounts: the prices of the plans a tenant can subscribe to again.
     */
    formatCurrency: (amount: number) => string;
    /** A quota's label in those plans, and where a plan is refused for it. Default: its key. */
    quotaLabel?: (key: string) => string;
    /** A quota's value in those plans. Default: unlimited as ∞, storage in GB, a count in the reader's locale. */
    formatQuotaValue?: (key: string, value: number) => string;
    /**
     * Starts the application's own download of the tenant's export — bound as
     * `@take-export` — where the server says the application delivers it
     * (`exportDeliveredBy`); never called where the platform serves it. The
     * button is busy until what it returns settles, and a rejection is told
     * beneath it as a failed download is. Where the application delivers and
     * nothing listens, the banner says so in the console as soon as the export
     * is offered, and pressing the button says the export did not arrive.
     */
    onTakeExport?: () => Promise<void> | void;
}>();

const i18n = useTenantI18n();
const stateId = useId();
const access = useTenantAccessState({ http: props.http, apiPrefix: props.apiPrefix });
const account = useTenantAccount({
    http: props.http,
    apiPrefix: props.apiPrefix,
    autoLoad: false,
});
const tenantExport = useTenantExport({ http: props.http, apiPrefix: props.apiPrefix });
const keep = useTenantKeep({ view: access.view, http: props.http, apiPrefix: props.apiPrefix });
const { locale, intlLocale } = useSuperAdminI18n();
const keepId = useId();
const exportFailure = ref<string | null>(null);
const startingApplicationExport = ref(false);
const returnOpen = ref(false);

const held = computed(() => heldBackView(access.view.value));
const stateSentence = computed(() =>
    held.value ? accessStateSentence(held.value.state, i18n.value) : '',
);
const keptLines = computed(() =>
    keepLines(
        keep.lines.value ?? [],
        { locale: locale.value, intlLocale: intlLocale.value },
        i18n.value,
    ),
);
const reasonLines = computed(() => {
    const view = held.value;
    if (!view) return [];
    return view.reasons.map((reason) =>
        accessReasonLine(reason, view.state, i18n.value, props.formatDate),
    );
});
// An unpaid invoice can be paid now only while the tenant is read-only: a
// suspension and a deletion under way let no payment through. Both what is
// offered to a user who may pay and what anybody else is told follow from it.
const unpaid = computed(
    () => held.value?.reasons.some((reason) => reason.kind === 'overdue') ?? false,
);
const payableNow = computed(() => held.value?.state === 'read-only' && unpaid.value);
const payable = computed(() => payableNow.value && held.value?.mayPay === true);
const askBilling = computed(() => payableNow.value && held.value?.holdsBillingPermission === false);
// The server says it only to the tenant's administrator, and only where the
// export would be delivered — and says by whom.
const exportable = computed(() => held.value?.mayExport === true);
const deliveredByTheApplication = computed(() => held.value?.exportDeliveredBy === 'application');
// The server says it only to whoever may take a subscription out, and only
// while the tenant can come back.
const returnable = computed(() => held.value?.mayReturn === true);
const returnHeldUp = computed(() => returnHeldUpSentence(held.value, i18n.value));
const exportBusy = computed(
    () => tenantExport.downloading.value || startingApplicationExport.value,
);

// The server and the application each declare one half of the application's
// own export, and a button that does nothing is what a missing half would
// look like. So it is said where a developer looks, once the export is offered
// and before anybody presses, rather than found by a tenant.
watch(
    () => exportable.value && deliveredByTheApplication.value && !props.onTakeExport,
    (unwired) => {
        if (unwired) console.error(EXPORT_NOT_LISTENED_TO);
    },
    { immediate: true },
);

// Paying opens the account again only where nothing but unpaid invoices holds
// it back; an ended subscription keeps it read-only after the payment.
const onlyUnpaid = computed(
    () => held.value?.reasons.every((reason) => reason.kind === 'overdue') ?? false,
);

// The day a direct debit is collected on is the account's to say, read only
// where paying is offered.
watch(
    payable,
    (offered) => {
        if (offered) void account.reload();
    },
    { immediate: true },
);

const hint = computed(() =>
    payNowHint(i18n.value, props.formatDate, account.directDebitCollectedOn.value),
);
const startedMessage = computed(() =>
    account.started.value ? paymentStartedMessage(account.started.value, i18n.value) : null,
);

async function takeExport(): Promise<void> {
    exportFailure.value = null;
    try {
        if (deliveredByTheApplication.value) await startApplicationExport();
        else await tenantExport.download();
    } catch (err) {
        exportFailure.value = exportFailureSentence(err, i18n.value, i18n.value.accessExportFailed);
    }
}

/**
 * Starts the application's own download. One at a time: the button is busy, and
 * so disabled, until what the listener returns settles.
 */
async function startApplicationExport(): Promise<void> {
    const start = props.onTakeExport;
    if (!start) {
        console.error(EXPORT_NOT_LISTENED_TO);
        throw new Error(EXPORT_NOT_LISTENED_TO);
    }
    startingApplicationExport.value = true;
    try {
        await start();
    } finally {
        startingApplicationExport.value = false;
    }
}
</script>

<style scoped>
.sp-access-banner {
    padding: var(--sa-space-2) var(--sa-space-4);
    border-bottom: 1px solid var(--sa-color-warning-border);
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning-fg);
    font-size: var(--sa-text-sm);
}
.sp-access-banner--stopped {
    border-bottom-color: var(--sa-color-negative-border);
    background: var(--sa-color-negative-surface);
    color: var(--sa-color-negative-fg);
}
.sp-access-banner__state,
.sp-access-banner__keep-heading {
    margin: 0;
    font-weight: var(--sa-weight-semibold);
}
.sp-access-banner__reasons,
.sp-access-banner__keep {
    margin: 0;
    padding: 0;
    list-style: none;
}
.sp-access-banner__reasons,
.sp-access-banner__keep-heading {
    margin-top: var(--sa-space-1);
}
.sp-access-banner__reason,
.sp-access-banner__hint,
.sp-access-banner__error {
    margin: 0;
}
.sp-access-banner__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-2);
    margin-top: var(--sa-space-2);
}
.sp-access-banner__hint,
.sp-access-banner__error {
    margin-top: var(--sa-space-1);
}
</style>
