// What the sign-in and the first-run wizard say when they fail: a sentence of
// the interface's language where the platform knows what happened, the
// application's own words where only it does, and never a bare code or a line
// the HTTP client wrote for a developer.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
// @requirement SC-LANG-008 — A refusal is identified by a stable code; only its wording may change

import { flushPromises } from '@vue/test-utils';
import { ref, type App } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, describe, expect, test } from 'vitest';

import SuperAdminLoginPage from '../../src/auth/SuperAdminLoginPage.vue';
import SuperAdminSetupWizard from '../../src/auth/SuperAdminSetupWizard.vue';
import { SA_MESSAGES } from '../../src/client/i18n/index.js';
import type { HttpClient } from '../../src/client/types.js';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_BRAND_KEY,
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
    SUPER_ADMIN_LOGIN_ADAPTER_KEY,
    type SuperAdminLoginAdapter,
} from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';

const LOCALES = ['de', 'en'] as const;
type Locale = (typeof LOCALES)[number];

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const answer = (status: number, body: unknown): Awaited<ReturnType<HttpClient>> => ({
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
});

/** What `createSuperAdminApp` provides, as far as the two screens read it. */
function shell(locale: Locale, http: HttpClient, login: SuperAdminLoginAdapter['login']) {
    return {
        plugins: [
            createRouter({
                history: createMemoryHistory(),
                routes: [
                    { path: '/', component: { template: '<div />' } },
                    { path: '/admin/dashboard', component: { template: '<div />' } },
                ],
            }),
            (app: App) => {
                app.provide(SUPER_ADMIN_I18N_KEY, createSuperAdminI18n({ locale: ref(locale) }));
                app.provide(SUPER_ADMIN_BRAND_KEY, { tag: 'Admin', name: 'Test', logoText: 'T' });
                app.provide(SUPER_ADMIN_ENDPOINTS_KEY, {
                    apiBase: '/api/admin',
                    publicBootEndpoint: '/api/admin/boot',
                    manifestEndpoint: '/api/admin/manifest',
                });
                app.provide(SUPER_ADMIN_HTTP_KEY, http);
                app.provide(SUPER_ADMIN_LOGIN_ADAPTER_KEY, { login });
            },
        ],
    };
}

/** Fills the fields in their order, submits, and reads what the banner says. */
async function submitted(
    wrapper: ReturnType<typeof mountWithQuasar>,
    values: readonly string[],
): Promise<string> {
    await flushPromises();
    const inputs = wrapper.findAll('input');
    for (const [index, value] of values.entries()) await inputs[index].setValue(value);
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    return wrapper.find('.sa-banner').exists() ? wrapper.find('.sa-banner__body').text() : '';
}

/** What the sign-in says after `login` answered or failed. */
async function saidBySigningIn(
    locale: Locale,
    login: SuperAdminLoginAdapter['login'],
): Promise<string> {
    const wrapper = mountWithQuasar(SuperAdminLoginPage, {
        global: shell(locale, () => Promise.resolve(answer(200, { needsSetup: false })), login),
    });
    mounted.push(wrapper);
    return submitted(wrapper, ['admin@example.com', 'secret']);
}

describe.each(LOCALES)('signing in (%s)', (locale) => {
    const { shell: words, errors } = SA_MESSAGES[locale];

    test.each([
        [
            'a wrong password, whatever the application wrote beside the code',
            { code: 'BAD_CREDENTIALS', message: 'Invalid credentials' },
            words.login.errorBadCredentials,
        ],
        [
            'an account without the role',
            { code: 'NOT_SUPER_ADMIN' },
            words.login.errorNotSuperAdmin,
        ],
        [
            'a code of the application, in its words',
            { code: 'RATE_LIMITED', message: 'Bitte in 30 Sekunden erneut.' },
            'Bitte in 30 Sekunden erneut.',
        ],
        ['a code nobody worded', { code: 'LOCKED_BY_POLICY' }, words.login.errorFailed],
        ['an empty message', { code: 'LOCKED_BY_POLICY', message: '' }, words.login.errorFailed],
        ['nothing but no', {}, words.login.errorFailed],
    ])('refused for %s', async (_what, refusal, sentence) => {
        const said = await saidBySigningIn(locale, () =>
            Promise.resolve({ ok: false, ...refusal }),
        );
        expect(said).toBe(sentence);
    });

    const rejected = (status: number, data: unknown) => ({ response: { status, data } });
    test.each([
        [
            'a code the page knows, not in the message beside it',
            rejected(401, { code: 'BAD_CREDENTIALS', message: 'Unauthorized' }),
            words.login.errorBadCredentials,
        ],
        [
            'a code of the platform with its values',
            rejected(429, {
                code: 'RATE_LIMITED',
                message: 'Too many attempts.',
                params: { retryAfterSeconds: 30 },
            }),
            errors.codes.RATE_LIMITED.replace('{retryAfterSeconds}', '30'),
        ],
        [
            'a code nobody worded, never as the bare code',
            rejected(403, { code: 'LOCKED_BY_POLICY' }),
            errors.forbidden,
        ],
        [
            'a 401 without a word: no session has run out',
            rejected(401, {}),
            words.login.errorFailed,
        ],
        [
            'the 401 a framework words itself',
            rejected(401, { statusCode: 401, message: 'Unauthorized' }),
            words.login.errorFailed,
        ],
        [
            'a 401 whose code nobody worded',
            rejected(401, { code: 'LOCKED_BY_POLICY' }),
            words.login.errorFailed,
        ],
        ['a line a client wrote for a developer', new Error('HTTP 500'), words.login.errorFailed],
        [
            'what the browser says of a request that failed',
            new TypeError('Failed to fetch'),
            words.login.errorFailed,
        ],
        [
            'a connection that broke',
            Object.assign(new Error('Network Error'), { isAxiosError: true, request: {} }),
            errors.network,
        ],
    ])('failing with %s', async (_what, failure, sentence) => {
        expect(await saidBySigningIn(locale, () => Promise.reject(failure))).toBe(sentence);
    });
});

describe.each(LOCALES)('the first-run wizard (%s)', (locale) => {
    const { setup } = SA_MESSAGES[locale].shell;
    const FIRST_ACCOUNT = ['setup-token', 'admin@example.com', 'long enough'];
    const CREATED = {
        userId: 'u-1',
        email: 'admin@example.com',
        secret: 'ABC',
        otpauthUri: 'otpauth://totp/x',
        qrDataUrl: null,
        generatedPassword: null,
    };

    /** The wizard over a server that answers the step under test with `respond`. */
    function wizard(respond: HttpClient) {
        const wrapper = mountWithQuasar(SuperAdminSetupWizard, {
            global: shell(locale, respond, () => Promise.resolve({ ok: true })),
        });
        mounted.push(wrapper);
        return wrapper;
    }

    const FAILURES: ReadonlyArray<[string, HttpClient, (unanswered: string) => string]> = [
        [
            'a code it knows',
            () => Promise.resolve(answer(409, { code: 'EMAIL_EXISTS', message: 'exists' })),
            () => setup.errorEmailExists,
        ],
        [
            'the same code from a client that rejects',
            () => Promise.reject({ response: { status: 409, data: { code: 'EMAIL_EXISTS' } } }),
            () => setup.errorEmailExists,
        ],
        [
            'a code it does not know',
            () => Promise.resolve(answer(503, { code: 'constructor', message: 'upstream down' })),
            () => setup.errorHttp.replace('{status}', '503'),
        ],
        [
            'no answer, without what the client says of it',
            () => Promise.reject(new TypeError('Failed to fetch')),
            (unanswered) => unanswered,
        ],
        [
            'a client that resolves without a status',
            () => Promise.resolve(answer(0, null)),
            (unanswered) => unanswered,
        ],
    ];

    test.each(FAILURES)('creating the account fails with %s', async (_what, http, sentence) => {
        expect(await submitted(wizard(http), FIRST_ACCOUNT)).toBe(sentence(setup.errorFailed));
    });

    test.each(FAILURES)('confirming the code fails with %s', async (_what, http, sentence) => {
        const wrapper = wizard((url, init) =>
            url.endsWith('/confirm-mfa') ? http(url, init) : Promise.resolve(answer(200, CREATED)),
        );
        await submitted(wrapper, FIRST_ACCOUNT);
        expect(await submitted(wrapper, ['123456'])).toBe(sentence(setup.errorConfirmFailed));
    });
});
