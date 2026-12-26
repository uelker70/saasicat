// A mail the server could not hand over is said in the interface's language,
// and the mail server's own answer stands below it: that is a diagnosis the
// operator may need word for word, not the sentence that says what happened.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { ref, type App, type Component } from 'vue';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { SA_MESSAGES } from '../../src/client/i18n/index.js';
import type {
    EmailHistoryResendResult,
    EmailHistoryRow,
} from '../../src/client/resources/email-history.types.js';
import type {
    PlatformEmailProvider,
    PlatformEmailTestResult,
} from '../../src/client/resources/platform-email.types.js';
import EmailHistoryPage from '../../src/pages/EmailHistoryPage.vue';
import PlatformEmailPage from '../../src/pages/PlatformEmailPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_NOTIFY_KEY, type UiNotify } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { dialog, settle } from './support/dialog-flow.js';
import { provideStubResources, type ResourceStubs } from './support/stub-resources.js';

const LOCALES = ['de', 'en'] as const;
type Locale = (typeof LOCALES)[number];
const REFUSED = '550 5.1.1 mailbox unavailable';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

async function open(page: Component, locale: Locale, stubs: ResourceStubs) {
    const notify = vi.fn<UiNotify>();
    const wrapper = mountWithQuasar(page, {
        attachTo: document.body,
        global: {
            provide: provideStubResources(stubs),
            plugins: [
                (app: App) => {
                    app.provide(
                        SUPER_ADMIN_I18N_KEY,
                        createSuperAdminI18n({ locale: ref(locale) }),
                    );
                    app.provide(SUPER_ADMIN_NOTIFY_KEY, notify);
                },
            ],
        },
    });
    mounted.push(wrapper);
    await settle();
    return { wrapper, notify };
}

const MAIL: EmailHistoryRow = {
    id: 'm-1',
    fromEmail: 'noreply@example.com',
    toEmail: 'anna@example.com',
    subject: 'Welcome',
    status: 'FAILED',
    createdAt: '2026-03-01T10:00:00Z',
};
const SENDER: PlatformEmailProvider = {
    id: 'p-1',
    name: 'Main',
    smtpHost: 'smtp.example.com',
    smtpPort: 587,
    smtpUser: 'noreply',
    encryption: 'TLS',
    fromEmail: 'noreply@example.com',
    isDefault: true,
    active: true,
};

describe.each(LOCALES)('a mail sent again (%s)', (locale) => {
    const { history } = SA_MESSAGES[locale].email;

    async function resentWith(result: EmailHistoryResendResult) {
        const { wrapper, notify } = await open(EmailHistoryPage, locale, {
            emailHistory: {
                list: () => Promise.resolve({ rows: [MAIL], total: 1 }),
                resend: () => Promise.resolve(result),
            },
        });
        await wrapper.find(`button[title="${history.resend}"]`).trigger('click');
        await settle();
        return notify.mock.calls;
    }

    test('names the failure, and the mail server’s answer below it', async () => {
        expect(await resentWith({ success: false, message: REFUSED })).toEqual([
            ['negative', history.sendFailed, { caption: REFUSED }],
        ]);
    });

    test('names the failure alone where the mail server said nothing', async () => {
        const [[kind, message, options]] = await resentWith({ success: false });
        expect([kind, message]).toEqual(['negative', history.sendFailed]);
        expect(options?.caption).toBeUndefined();
    });

    test('says that it was sent where it was', async () => {
        expect(await resentWith({ success: true, message: 'queued as 4F2' })).toEqual([
            ['positive', history.resendSuccess],
        ]);
    });
});

describe.each(LOCALES)('a test mail (%s)', (locale) => {
    const { provider, history } = SA_MESSAGES[locale].email;

    async function triedWith(send: () => Promise<PlatformEmailTestResult>) {
        const { wrapper } = await open(PlatformEmailPage, locale, {
            platformEmail: { list: () => Promise.resolve([SENDER]), test: send },
        });
        await wrapper.find(`button[title="${provider.sendTestMail}"]`).trigger('click');
        await settle();
        dialog().submit?.click();
        await settle();
        const banner = dialog().node?.querySelector('.sa-banner');
        return {
            title: banner?.querySelector('.sa-banner__title')?.textContent,
            below: banner?.querySelector('.sa-banner__body')?.textContent?.trim(),
        };
    }

    test('that was sent says so, and nothing the server wrote', async () => {
        const said = await triedWith(() => Promise.resolve({ success: true, message: 'OK' }));
        expect(said).toEqual({ title: provider.testSucceeded, below: undefined });
    });

    test('that was not says so, with the mail server’s answer below', async () => {
        const said = await triedWith(() => Promise.resolve({ success: false, message: REFUSED }));
        expect(said).toEqual({ title: history.sendFailed, below: REFUSED });
    });

    test('that was refused before it was tried says why, in the page’s language', async () => {
        const said = await triedWith(() =>
            Promise.reject({ response: { status: 403, data: { message: '' } } }),
        );
        expect(said).toEqual({
            title: history.sendFailed,
            below: SA_MESSAGES[locale].errors.forbidden,
        });
    });
});
