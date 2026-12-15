// An operator who resets somebody's password or deactivates a user from the
// users page writes why first: the page asks for the reason with its
// confirmation and sends nothing until one is written, and the reason goes to
// the application with the request. The application serves both routes; the
// request each operation makes is pinned in `tests/app-served-resources.test.js`.
//
// Mounted against a stubbed registry and a confirmation that answers as the
// test says: what is in question is what the page does with the answer.

import { afterEach, describe, expect, test } from 'vitest';
import type { App } from 'vue';

import UsersPage from '../../src/pages/UsersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_CONFIRM_KEY,
    type UiConfirm,
    type UiConfirmRequest,
    type UiConfirmResult,
} from '../../src/vue/ui-confirm.js';
import { SUPER_ADMIN_NOTIFY_KEY, type UiNotify } from '../../src/vue/ui-notify.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const ANNA = {
    id: 'u-anna',
    email: 'anna@example.com',
    firstName: 'Anna',
    lastName: 'Weber',
    role: 'MEMBER',
    isActive: true,
    tenantSlug: 'demo',
};

const REASON = 'Locked out after a phone change, ticket 42';

const ACTIONS = [
    { op: 'resetPassword', label: 'Reset password' },
    { op: 'deactivate', label: 'Deactivate' },
] as const;

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** The users page with both actions offered, its confirmation answering `answer`. */
async function usersPageAnswering(answer: UiConfirmResult) {
    const asked: UiConfirmRequest[] = [];
    const sent: unknown[][] = [];
    const notified: string[] = [];
    const confirm: UiConfirm = async (request) => {
        asked.push(request);
        return answer;
    };
    const notify: UiNotify = (kind) => {
        notified.push(kind);
    };
    const ports = {
        install(app: App) {
            app.provide(SUPER_ADMIN_CONFIRM_KEY, confirm);
            app.provide(SUPER_ADMIN_NOTIFY_KEY, notify);
        },
    };
    const wrapper = mountWithQuasar(UsersPage, {
        props: { options: { enableResetPassword: true, enableDeactivate: true } },
        global: {
            plugins: [ports],
            provide: provideStubResources({
                users: {
                    list: async () => [ANNA],
                    resetPassword: async (...args: unknown[]) => {
                        sent.push(['resetPassword', ...args]);
                        return null;
                    },
                    deactivate: async (...args: unknown[]) => {
                        sent.push(['deactivate', ...args]);
                    },
                },
            }),
        },
    });
    mounted.push(wrapper);
    await settle();
    const click = async (label: string) => {
        const button = wrapper.find(`button[title="${label}"]`);
        expect(button.exists(), `the row offers ${label}`).toBe(true);
        await button.trigger('click');
        await settle();
    };
    return { click, asked, sent, notified };
}

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('a password reset and a deactivation from the users page', () => {
    for (const { op, label } of ACTIONS) {
        test(`${label}: the reason is asked for with the confirmation`, async () => {
            const page = await usersPageAnswering({ ok: false });

            await page.click(label);

            expect(page.asked).toHaveLength(1);
            expect(page.asked[0]).toMatchObject({
                message: 'Reason for the audit trail (required):',
                prompt: { type: 'text' },
            });
            expect(page.sent).toEqual([]);
        });

        for (const [what, value] of [
            ['nothing', ''],
            ['only blanks', ' \t '],
            ['no value at all', undefined],
        ] as const) {
            test(`${label}: confirmed with ${what} as the reason, nothing is sent`, async () => {
                const page = await usersPageAnswering({ ok: true, value });

                await page.click(label);

                expect(page.asked).toHaveLength(1);
                expect(page.sent).toEqual([]);
                expect(page.notified).toEqual([]);
            });
        }

        test(`${label}: confirmed with a reason, it goes to the application with the request`, async () => {
            const page = await usersPageAnswering({ ok: true, value: REASON });

            await page.click(label);

            expect(page.sent).toEqual([[op, ANNA.id, REASON, '']]);
            expect(page.notified).toEqual(['positive']);
        });
    }
});
