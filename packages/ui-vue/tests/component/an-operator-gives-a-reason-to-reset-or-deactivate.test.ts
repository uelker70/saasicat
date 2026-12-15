// An operator who resets somebody's password or deactivates a user from the
// users page writes why first: the page asks for the reason with its
// confirmation and sends nothing until one is written, and the reason goes to
// the application with the request. The application serves both routes; the
// request each operation makes is pinned in `tests/app-served-resources.test.js`.
//
// Mounted against a stubbed registry, once with a confirmation that answers as
// the test says — what is in question is what the page does with the answer —
// and once with the platform's own dialog, which is what the operator presses.

import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { Dialog, Quasar } from 'quasar';

import UsersPage from '../../src/pages/UsersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_CONFIRM_KEY,
    isWrittenAnswer,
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

const MISSING = 'Nothing changed: please give a reason.';

/** Each action: what it calls, the row's button, and the dialog's confirming button. */
const ACTIONS = [
    { op: 'resetPassword', label: 'Reset password', confirmLabel: 'Reset' },
    { op: 'deactivate', label: 'Deactivate', confirmLabel: 'Deactivate' },
] as const;

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/**
 * The users page with both actions offered, asking through `confirm` — through
 * the platform's own dialog where none is given.
 */
async function usersPage(confirm?: UiConfirm) {
    const sent: unknown[][] = [];
    const notified: string[] = [];
    const said: string[] = [];
    const notify: UiNotify = (kind, message) => {
        notified.push(kind);
        said.push(message);
    };
    const ports = {
        install(app: App) {
            if (confirm) app.provide(SUPER_ADMIN_CONFIRM_KEY, confirm);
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
    return { click, sent, notified, said };
}

/** The users page, its confirmation answering `answer`. */
async function usersPageAnswering(answer: UiConfirmResult) {
    const asked: UiConfirmRequest[] = [];
    const page = await usersPage(async (request) => {
        asked.push(request);
        return answer;
    });
    return { ...page, asked };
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
                prompt: { type: 'text', required: true },
            });
            expect(page.sent).toEqual([]);
            expect(page.notified).toEqual([]);
        });

        for (const [what, value] of [
            ['nothing', ''],
            ['only blanks', ' \t '],
            ['no value at all', undefined],
        ] as const) {
            test(`${label}: confirmed with ${what} as the reason, nothing is sent, and the operator is told why`, async () => {
                const page = await usersPageAnswering({ ok: true, value });

                await page.click(label);

                expect(page.asked).toHaveLength(1);
                expect(page.sent).toEqual([]);
                expect(page.notified).toEqual(['warning']);
                expect(page.said).toEqual([MISSING]);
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

/** The platform's own dialog on screen: its field, and its button labelled `confirmLabel`. */
function platformDialog(confirmLabel: string) {
    const card = document.querySelector<HTMLElement>('.q-dialog-plugin');
    const field = card?.querySelector<HTMLInputElement>('input');
    const confirm = [...(card?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (button) => button.textContent?.trim() === confirmLabel,
    );
    if (!field || !confirm) throw new Error(`no dialog confirmed by ${confirmLabel}`);
    return { field, confirm };
}

async function write(field: HTMLInputElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await nextTick();
}

async function pressEnter(field: HTMLInputElement): Promise<void> {
    field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', keyCode: 13 }));
    await settle();
}

// The page asks through the port; `createSuperAdminApp()` installs the dialog
// plugin the platform's implementation calls, which a bare mount does not.
beforeAll(() => {
    createApp({ render: () => null }).use(Quasar, { plugins: { Dialog } });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe("the platform's own dialog asks for the reason", () => {
    for (const { op, label, confirmLabel } of ACTIONS) {
        test(`${label}: cannot be confirmed with nothing or only blanks, by button or by Enter`, async () => {
            const page = await usersPage();

            await page.click(label);
            const { field, confirm } = platformDialog(confirmLabel);

            expect(confirm.disabled, 'with nothing written').toBe(true);
            await write(field, ' \t ');
            expect(confirm.disabled, 'with only blanks').toBe(true);
            await pressEnter(field);
            expect(document.querySelector('.q-dialog-plugin'), 'Enter confirmed it').toBeTruthy();
            expect(page.sent).toEqual([]);
            expect(page.notified).toEqual([]);
        });

        test(`${label}: once a reason is written, confirming sends it`, async () => {
            const page = await usersPage();

            await page.click(label);
            const { field, confirm } = platformDialog(confirmLabel);
            await write(field, REASON);
            expect(confirm.disabled).toBe(false);
            confirm.click();
            await settle();

            expect(page.sent).toEqual([[op, ANNA.id, REASON, '']]);
        });
    }

    test('a reason counts as written with anything but blanks in it', () => {
        const blank = ['', ' ', ' \t\n ', '\u00a0', undefined, null, 42];
        expect(blank.filter((value) => isWrittenAnswer(value))).toEqual([]);
        expect(isWrittenAnswer(' ticket 42 ')).toBe(true);
    });
});
