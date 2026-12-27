<template>
    <AdminPage class="sa-pemail">
        <AdminHero :title="resolvedTitle" :subtitle="msg.provider.subtitle">
            <template #actions>
                <q-btn
                    v-if="loaded?.length === 0"
                    unelevated
                    no-caps
                    color="primary"
                    icon="add"
                    :label="msg.sender"
                    @click="openCreate"
                />
                <AdminRefreshBtn :loading="loading" @refresh="reload" />
            </template>
        </AdminHero>

        <AdminBody>
            <AdminErrorBanner :error="error" :title="common.errorLoadFailed" :retry="reload" />

            <AdminSection class="sa-pemail__card">
                <AdminTable
                    v-if="loaded || !error"
                    :rows="loaded ?? []"
                    :columns="columns"
                    :loading="loading"
                    storage-key="platform-email"
                >
                    <template #body-cell-active="{ row }">
                        <q-td>
                            <q-badge
                                :color="row.active ? 'positive' : 'grey'"
                                :label="
                                    row.active
                                        ? msg.provider.statusActive
                                        : msg.provider.statusInactive
                                "
                            />
                        </q-td>
                    </template>
                    <template #row-actions="{ row }">
                        <q-btn
                            flat
                            dense
                            round
                            icon="send"
                            class="sa-icon-btn"
                            :title="msg.provider.sendTestMail"
                            @click="openTest(row)"
                        />
                        <q-btn
                            flat
                            dense
                            round
                            icon="edit"
                            class="sa-icon-btn"
                            :title="common.edit"
                            @click="openEdit(row)"
                        />
                        <q-btn
                            flat
                            dense
                            round
                            color="negative"
                            icon="delete"
                            class="sa-icon-btn"
                            :title="common.delete"
                            @click="onDelete(row)"
                        />
                    </template>
                </AdminTable>
            </AdminSection>
        </AdminBody>

        <AdminDialog
            v-model="showForm"
            :title="editing ? msg.provider.dialogEditTitle : msg.provider.dialogCreateTitle"
            size="md"
            persistent
        >
            <div class="q-gutter-sm">
                <q-input v-model="form.name" outlined dense :label="common.name" />
                <q-input
                    v-model="form.smtpHost"
                    outlined
                    dense
                    :label="msg.provider.fieldSmtpHost"
                />
                <q-input
                    v-model.number="form.smtpPort"
                    outlined
                    dense
                    type="number"
                    :label="msg.provider.fieldSmtpPort"
                />
                <q-input
                    v-model="form.smtpUser"
                    outlined
                    dense
                    :label="msg.provider.fieldSmtpUser"
                />
                <q-input
                    v-model="form.smtpPassword"
                    outlined
                    dense
                    type="password"
                    :label="
                        editing
                            ? msg.provider.fieldSmtpPasswordEdit
                            : msg.provider.fieldSmtpPassword
                    "
                />
                <q-select
                    v-model="form.encryption"
                    outlined
                    dense
                    :label="msg.provider.fieldEncryption"
                    :options="encryptionOptions"
                />
                <q-input
                    v-model="form.fromEmail"
                    outlined
                    dense
                    :label="msg.provider.fieldFromEmail"
                />
                <q-input
                    v-model="form.fromName"
                    outlined
                    dense
                    :label="msg.provider.fieldFromName"
                />
                <q-toggle v-if="editing" v-model="form.active" :label="common.active" />
            </div>
            <template #footer>
                <div class="sa-dialog__actions">
                    <q-btn flat :label="common.cancel" @click="showForm = false" />
                    <q-btn
                        unelevated
                        color="primary"
                        :label="editing ? common.save : common.create"
                        @click="onSubmit"
                    />
                </div>
            </template>
        </AdminDialog>

        <AdminDialog
            v-model="showTest"
            :title="msg.provider.sendTestMail"
            :subtitle="testTarget?.name"
            size="md"
            persistent
        >
            <div class="q-gutter-sm">
                <q-input
                    v-model="testForm.toEmail"
                    outlined
                    dense
                    :label="msg.recipient"
                    type="email"
                />
                <q-input
                    v-model="testForm.subject"
                    outlined
                    dense
                    :label="msg.provider.fieldSubject"
                />
                <AdminBanner
                    v-if="testOutcome"
                    :tone="testOutcome.sent ? 'positive' : 'negative'"
                    :title="testOutcome.sent ? msg.provider.testSucceeded : msg.history.sendFailed"
                >
                    <template v-if="testOutcome.why" #default>{{ testOutcome.why }}</template>
                </AdminBanner>
            </div>
            <template #footer>
                <div class="sa-dialog__actions">
                    <q-btn flat :label="common.close" @click="showTest = false" />
                    <q-btn
                        unelevated
                        color="primary"
                        :label="msg.provider.send"
                        :loading="testing"
                        @click="onTest"
                    />
                </div>
            </template>
        </AdminDialog>

        <MfaPromptDialog
            v-if="requireMfaForWrite"
            :model-value="mfa.show.value"
            :description="mfa.description.value"
            :error="mfa.error.value"
            :setup-hint="mfaSetupHint"
            @update:model-value="mfa.onVisibility"
            @confirm="mfa.onConfirm"
        />
    </AdminPage>
</template>

<script setup lang="ts">
import AdminTable from '../ui/data/AdminTable.vue';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { platformEmailResource } from '../client/resources/platform-email.resource.js';
import AdminBanner from '../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminDialog from '../ui/overlay/AdminDialog.vue';
import { computed, reactive, ref } from 'vue';
import { useAsyncData } from '../vue/use-async-data.js';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import AdminRefreshBtn from '../ui/feedback/AdminRefreshBtn.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import { useSuperAdminNotify } from '../quasar/notify.js';
import { useSuperAdminConfirm } from '../quasar/confirm.js';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import { formatMessage } from '../client/i18n/format.js';
import { useAdminErrorText, useSaMessages } from '../vue/use-super-admin-i18n.js';
import type {
    PlatformEmailProvider,
    PlatformEmailWriteInput,
    PlatformEmailTestInput,
} from '../internal/platform-email/platform-email.types';

// Platform standard page: system/platform email sender. Like all standard
// pages, data-agnostic — the app passes the API calls in as props (with its
// own auth/MFA wiring). Create/update/delete require MFA, the test send does
// not.

const props = withDefaults(
    defineProps<{
        /**
         * Override the platform-email resource for this page only. Layered over
         * the app's own override; see AP3 §3.2.
         */
        resources?: ResourceOverride<(typeof platformEmailResource)['ops']>;
        title?: string;
        requireMfaForWrite?: boolean;
        mfaSetupHint?: string;
    }>(),
    {
        requireMfaForWrite: false,
    },
);

const notify = useSuperAdminNotify();

// The data layer, reached by name. SMTP providers are served by the consuming
// app rather than the platform; the descriptor records the path every consumer
// already calls.
const providers = useResource('platformEmail', props.resources);
// `confirm` is taken — `window.confirm` shadows it.
const askConfirm = useSuperAdminConfirm();
const msg = useSaMessages('email');
const nav = useSaMessages('nav');
const errorText = useAdminErrorText();
const common = useSaMessages('common');
const shell = useSaMessages('shell');

// `null` until the senders were read: none set up is something else than none read.
const {
    data: loaded,
    pending: loading,
    error,
    refresh: reload,
} = useAsyncData<PlatformEmailProvider[] | null>(() => providers.list(), { initial: null });
defineExpose({ reload });

const resolvedTitle = computed(() => props.title ?? nav.value.pages.platformEmail);

const encryptionOptions = ['NONE', 'SSL', 'TLS', 'STARTTLS'];

const columns = computed(() => [
    { name: 'name', label: common.value.name, field: 'name', align: 'left' as const },
    {
        name: 'host',
        label: msg.value.provider.columnHost,
        field: (r: PlatformEmailProvider) => `${r.smtpHost}:${r.smtpPort}`,
        align: 'left' as const,
    },
    { name: 'fromEmail', label: msg.value.sender, field: 'fromEmail', align: 'left' as const },
    {
        name: 'encryption',
        label: msg.value.provider.columnEncryption,
        field: 'encryption',
        align: 'left' as const,
    },
    { name: 'active', label: common.value.status, field: 'active', align: 'left' as const },
]);

const showForm = ref(false);
const editing = ref<PlatformEmailProvider | null>(null);
const form = reactive<PlatformEmailWriteInput>(emptyForm());

const showTest = ref(false);
const testTarget = ref<PlatformEmailProvider | null>(null);
const testForm = reactive<PlatformEmailTestInput>({ toEmail: '', subject: '' });
/**
 * How the test went, and why it failed: the mail server's own answer, or what
 * the request was refused for.
 */
const testOutcome = ref<{ sent: boolean; why?: string } | null>(null);
const testing = ref(false);

// MFA loop analogous to UsersPage (promise-resolver pattern).
const mfa = useMfaPrompt();

function emptyForm(): PlatformEmailWriteInput {
    return {
        name: '',
        smtpHost: '',
        smtpPort: 587,
        smtpUser: '',
        smtpPassword: '',
        encryption: 'TLS',
        fromEmail: '',
        fromName: '',
        active: true,
    };
}

function openCreate(): void {
    editing.value = null;
    Object.assign(form, emptyForm());
    showForm.value = true;
}

function openEdit(row: PlatformEmailProvider): void {
    editing.value = row;
    Object.assign(form, {
        name: row.name,
        smtpHost: row.smtpHost,
        smtpPort: row.smtpPort,
        smtpUser: row.smtpUser,
        smtpPassword: '',
        encryption: row.encryption,
        fromEmail: row.fromEmail,
        fromName: row.fromName ?? '',
        active: row.active,
    });
    showForm.value = true;
}

// MFA loop: on 401 the dialog stays open and asks again.
async function runWrite(
    label: string,
    invoke: (code: string) => Promise<unknown>,
): Promise<boolean> {
    if (!props.requireMfaForWrite) {
        try {
            await invoke('');
            return true;
        } catch (err) {
            notify('negative', errorText(err));
            return false;
        }
    }
    try {
        return (await mfa.run(label, shell.value.mfa.invalidCode, invoke)).done;
    } catch (err) {
        notify('negative', errorText(err));
        return false;
    }
}

function buildWriteInput(): PlatformEmailWriteInput {
    const input: PlatformEmailWriteInput = {
        name: form.name,
        smtpHost: form.smtpHost,
        smtpPort: form.smtpPort,
        smtpUser: form.smtpUser,
        encryption: form.encryption,
        fromEmail: form.fromEmail,
        fromName: form.fromName || undefined,
    };
    // Only send the password when set — on update, empty means "unchanged".
    if (form.smtpPassword && form.smtpPassword.length > 0) {
        input.smtpPassword = form.smtpPassword;
    }
    if (editing.value) {
        input.active = form.active;
    }
    return input;
}

async function onSubmit(): Promise<void> {
    const current = editing.value;
    const input = buildWriteInput();
    const ok = await runWrite(
        formatMessage(current ? msg.value.provider.mfaSave : msg.value.provider.mfaCreate, {
            name: input.name,
        }),
        (code) =>
            current
                ? providers.update(current.id, input, code || undefined)
                : providers.create(input, code || undefined),
    );
    if (ok) {
        showForm.value = false;
        notify('positive', msg.value.provider.saved);
        void reload();
    }
}

async function onDelete(row: PlatformEmailProvider): Promise<void> {
    const { ok: confirmed } = await askConfirm({
        title: msg.value.provider.deleteDialogTitle,
        message: formatMessage(msg.value.provider.deleteDialogMessage, { name: row.name }),
        confirmLabel: common.value.delete,
        cancelLabel: common.value.cancel,
        tone: 'negative',
    });
    if (confirmed) {
        const ok = await runWrite(
            formatMessage(msg.value.provider.mfaDelete, { name: row.name }),
            (code) => providers.remove(row.id, code || undefined),
        );
        if (ok) {
            notify('positive', msg.value.provider.deleted);
            void reload();
        }
    }
}

function openTest(row: PlatformEmailProvider): void {
    testTarget.value = row;
    testForm.toEmail = '';
    testForm.subject = '';
    testOutcome.value = null;
    showTest.value = true;
}

async function onTest(): Promise<void> {
    const target = testTarget.value;
    if (!target) return;
    testing.value = true;
    testOutcome.value = null;
    try {
        const { success, message } = await providers.test(target.id, {
            toEmail: testForm.toEmail,
            subject: testForm.subject || undefined,
        });
        testOutcome.value = { sent: success, why: success ? undefined : message };
    } catch (err) {
        testOutcome.value = { sent: false, why: errorText(err) };
    } finally {
        testing.value = false;
    }
}
</script>

<style scoped></style>
