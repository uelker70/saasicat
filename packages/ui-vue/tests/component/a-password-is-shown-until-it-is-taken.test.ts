// A password the server generated is shown once: nothing can read it back. It
// stays on screen until the operator says they have it, whether it belongs to
// the first administrator of a new pilot or to a user whose password was reset,
// and no message, which others may read over a shoulder or in a list, repeats it.
//
// The pages are mounted against a stubbed registry and driven as the operator
// drives them: the form filled in, the row's action pressed, the dialog read.

// @requirement SC-ADM-008 — A password that cannot be retrieved again is shown without a way to dismiss it

import { afterEach, describe, expect, test, vi } from 'vitest';
import { ref, type Component } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';

import type { PilotCreateResult } from '../../src/client/resources/pilots.types.js';
import PilotsPage from '../../src/pages/PilotsPage.vue';
import UsersPage from '../../src/pages/UsersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_CONFIRM_KEY, type UiConfirm } from '../../src/vue/ui-confirm.js';
import { SUPER_ADMIN_NOTIFY_KEY, type UiNotify } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { enterTheCode, settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const GENERATED = 'x0Ol1I-qB7_kZ9';
const ANOTHER = 'second-R4nd0m';

const mounted: { unmount: () => void }[] = [];
const clipboardBefore = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
    if (clipboardBefore) Object.defineProperty(navigator, 'clipboard', clipboardBefore);
    else Reflect.deleteProperty(navigator, 'clipboard');
});

/** The browser's clipboard, answering as `writeText` does. */
function withClipboard(writeText: (text: string) => Promise<void>): void {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
}

/** What the page reported, every word of it. */
function reports() {
    const said: string[] = [];
    const notify: UiNotify = (kind, message, options) => {
        said.push([kind, message, options?.caption].filter(Boolean).join(' | '));
    };
    return { said, notify };
}

/** Every question a page asks is answered yes, with a reason. */
const confirm: UiConfirm = async () => ({ ok: true, value: 'Lost it' });

function provideShell(notify: UiNotify, locale: 'de' | 'en') {
    // SAFETY: each key is the symbol the page injects under, typed as Vue's
    // injection key rather than as a symbol.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    // SAFETY: as above, for the language.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    // SAFETY: as above, for the confirmation.
    const confirmKey = SUPER_ADMIN_CONFIRM_KEY as symbol;
    return {
        [notifyKey]: notify,
        [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
        [confirmKey]: confirm,
    };
}

/** `page` as the shell shows it: on a route of its own, come to from another. */
async function onItsRoute(page: Component, options: object) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/before', component: { render: () => null } },
            { path: '/page', component: page, props: { options } },
        ],
    });
    await router.push('/before');
    await router.push('/page');
    /** The browser's way back, and where it led. */
    const goBack = async () => {
        router.back();
        await settle();
        return router.currentRoute.value.path;
    };
    return { router, goBack };
}

/** Whether the browser asks before it reloads the page or closes the tab. */
function asksBeforeUnload(): boolean {
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented;
}

/** An answer of the server that is given when the test gives it. */
function answeredLater<T>() {
    let answer: (value: T) => void = () => undefined;
    let refuse: (error: Error) => void = () => undefined;
    const answered = new Promise<T>((resolve, reject) => {
        answer = resolve;
        refuse = reject;
    });
    return { answered, answer, refuse };
}

const passwordDialog = () => document.querySelector<HTMLElement>('.sa-issued-password');
const passwordShown = () =>
    document.querySelector('.sa-issued-password__secret')?.textContent ?? null;
const factsShown = () =>
    [...document.querySelectorAll('.sa-issued-password__facts > div')].map((fact) =>
        [...fact.children].map((part) => part.textContent?.trim()),
    );

/** A button's label, without the name of the icon in front of it. */
const labelOf = (button: Element) => button.querySelector('.block')?.textContent?.trim();

function buttonNamed(label: string): HTMLButtonElement {
    const button = [...document.querySelectorAll<HTMLButtonElement>('.sa-dialog button')].find(
        (candidate) => labelOf(candidate) === label,
    );
    if (!button) throw new Error(`no dialog with a button ${label}`);
    return button;
}

/** Lets the leaving transition end, after which a dialog gives focus back. */
const dialogsLeft = (count: number) =>
    vi.waitFor(() => expect(document.querySelectorAll('.q-dialog')).toHaveLength(count), {
        timeout: 2000,
    });

async function press(label: string): Promise<void> {
    buttonNamed(label).click();
    await settle();
}

interface PilotsOptions {
    results?: PilotCreateResult[];
    requireMfa?: boolean;
    locale?: 'de' | 'en';
    /** Answers the list, the first time and every time after. */
    list?: () => Promise<never[]>;
    /** Answers the creation itself, in place of `results`. */
    answered?: Promise<PilotCreateResult>;
}

/** The pilots page, whose route answers each creation with the next of `results`. */
async function pilotsPage({
    results = [{ slug: 'schulz', initialPassword: GENERATED }],
    requireMfa = false,
    locale = 'en',
    list = async () => [],
    answered,
}: PilotsOptions = {}) {
    const { said, notify } = reports();
    const answers = [...results];
    const sent: unknown[][] = [];
    const { router, goBack } = await onItsRoute(PilotsPage, {
        enableCreate: true,
        requireMfa,
        createPlanOptions: ['PRO'],
    });
    const wrapper = mountWithQuasar(RouterView, {
        attachTo: document.body,
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    pilots: {
                        list,
                        reviewSoon: async () => [],
                        create: async (...args: unknown[]) => {
                            sent.push(args);
                            return answered ?? answers.shift();
                        },
                    },
                    plans: { list: async () => [] },
                    tenants: {},
                }),
                ...provideShell(notify, locale),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    const words = createSuperAdminI18n({ locale: ref(locale) }).messages.value;
    const type = async (placeholder: string, value: string) => {
        const field = document.querySelector<HTMLInputElement>(
            `.sa-dialog input[placeholder="${placeholder}"]`,
        );
        if (!field) throw new Error(`no field ${placeholder}`);
        field.value = value;
        field.dispatchEvent(new Event('input'));
        await settle();
    };
    /** Opens the form, fills it in and sends it, as the operator does. */
    const create = async (password?: string) => {
        const open = wrapper
            .findAll('button')
            .find((button) => button.text() === `add${words.pilots.createAction}`);
        if (!open) throw new Error('the page offers no pilot to create');
        await open.trigger('click');
        await settle();
        await type(words.pilots.copyDefaults.tenantNamePlaceholder, 'Schulz');
        await type(words.pilots.copyDefaults.adminEmailPlaceholder, 'owner@schulz.example');
        await type(words.pilots.createDialog.firstNamePlaceholder, 'Eva');
        await type(words.pilots.createDialog.lastNamePlaceholder, 'Schulz');
        if (password) await type(words.pilots.createDialog.initialPasswordPlaceholder, password);
        await press(words.pilots.createAction);
        if (requireMfa) await enterTheCode('123456');
    };
    return { create, said, sent, goBack };
}

describe('the password generated for the first administrator of a pilot', () => {
    for (const requireMfa of [false, true]) {
        test(`stays in a dialog with whom it is for, ${requireMfa ? 'with' : 'without'} a second factor`, async () => {
            const page = await pilotsPage({ requireMfa });

            await page.create();

            expect(passwordShown()).toBe(GENERATED);
            expect(factsShown().slice(0, 2)).toEqual([
                ['Tenant', 'schulz'],
                ['Email', 'owner@schulz.example'],
            ]);
            expect(passwordDialog()?.textContent).toContain('will not be shown again');
            expect(page.said).toEqual(['positive | Pilot schulz created.']);
        });
    }

    test('is asked to be handed over in German likewise', async () => {
        const page = await pilotsPage({ locale: 'de' });

        await page.create();

        expect(passwordDialog()?.textContent).toContain('wird das Passwort nicht mehr angezeigt');
        expect(factsShown()[0]).toEqual(['Mandant', 'schulz']);
        expect(page.said).toEqual(['positive | Pilot schulz angelegt.']);
    });

    test('is not dismissed by Escape, a click beside it, or a button to cancel', async () => {
        const page = await pilotsPage();
        await page.create();

        document.dispatchEvent(new KeyboardEvent('keyup', { keyCode: 27, bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27 }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', keyCode: 27 }));
        for (const backdrop of document.querySelectorAll<HTMLElement>('.q-dialog__backdrop')) {
            backdrop.click();
        }
        await settle();

        expect(passwordShown()).toBe(GENERATED);
        const buttons = [
            ...(passwordDialog()?.closest('.sa-dialog')?.querySelectorAll('button') ?? []),
        ].map(labelOf);
        expect(buttons).toEqual(['Copy', 'Understood']);
    });

    test('is gone from the page once the operator confirms having it', async () => {
        const page = await pilotsPage();
        await page.create();

        await press('Understood');

        expect(document.body.innerHTML).not.toContain(GENERATED);
        expect(passwordDialog()).toBeNull();
    });

    test('keeps the page it stands on, and lets go of it once confirmed', async () => {
        const page = await pilotsPage();
        await page.create();

        expect(await page.goBack()).toBe('/page');
        expect(passwordShown()).toBe(GENERATED);
        expect(asksBeforeUnload()).toBe(true);

        await press('Understood');

        expect(asksBeforeUnload()).toBe(false);
        expect(await page.goBack()).toBe('/before');
    });

    test('is waited for on the page that asked for it', async () => {
        const { answered, answer } = answeredLater<PilotCreateResult>();
        const page = await pilotsPage({ answered });
        await page.create();

        expect(await page.goBack()).toBe('/page');
        expect(asksBeforeUnload()).toBe(true);

        answer({ slug: 'schulz', initialPassword: GENERATED });
        await settle();
        expect(passwordShown()).toBe(GENERATED);
    });

    test('holds nobody where the pilot was refused', async () => {
        const { answered, refuse } = answeredLater<PilotCreateResult>();
        const page = await pilotsPage({ answered });
        await page.create();

        refuse(new Error('down'));
        await settle();

        expect(asksBeforeUnload()).toBe(false);
        expect(await page.goBack()).toBe('/before');
    });

    test('is no longer asked about by the browser once its page is gone', async () => {
        const page = await pilotsPage();
        await page.create();

        mounted.pop()?.unmount();

        expect(asksBeforeUnload()).toBe(false);
    });

    // @requirement SC-A11Y-004 — Every control can be reached and operated from the keyboard
    test('gives focus back to the button that began it, the form being gone', async () => {
        const page = await pilotsPage({ requireMfa: true });
        await page.create();
        await dialogsLeft(1);

        await press('Understood');
        await dialogsLeft(0);

        expect(document.activeElement).toBe(document.querySelector('.sa-page-head button'));
    });

    test('is left standing where the list fails to load again', async () => {
        let read = 0;
        const page = await pilotsPage({
            list: async () => {
                read += 1;
                if (read > 1) throw new Error('down');
                return [];
            },
        });

        await page.create();

        expect(read, 'the list was not read again').toBe(2);
        expect(passwordShown()).toBe(GENERATED);
    });

    test('gives way to the next one, which is the only one left', async () => {
        const page = await pilotsPage({
            results: [
                { slug: 'schulz', initialPassword: GENERATED },
                { slug: 'schulz-2', initialPassword: ANOTHER },
            ],
        });

        await page.create();
        await press('Understood');
        await page.create();

        expect(passwordShown()).toBe(ANOTHER);
        expect(factsShown()[0]).toEqual(['Tenant', 'schulz-2']);
        expect(document.body.innerHTML).not.toContain(GENERATED);
    });

    for (const [what, answer] of [
        ['none', { slug: 'schulz' }],
        ['an empty one', { slug: 'schulz', initialPassword: '' }],
    ] as const) {
        test(`opens nothing where the operator chose one and the server answers ${what}`, async () => {
            const page = await pilotsPage({ results: [answer] });

            await page.create('chosen-by-hand');

            expect(page.sent).toHaveLength(1);
            expect(passwordDialog()).toBeNull();
            expect(page.said).toEqual(['positive | Pilot schulz created.']);
            expect(page.said.join()).not.toContain('chosen-by-hand');
        });
    }

    test('is copied without a message that repeats it', async () => {
        const written: string[] = [];
        withClipboard(async (text) => {
            written.push(text);
        });
        const page = await pilotsPage();
        await page.create();

        await press('Copy');

        expect(written).toEqual([GENERATED]);
        expect(page.said).toEqual([
            'positive | Pilot schulz created.',
            'positive | Password copied',
        ]);
        expect(passwordShown()).toBe(GENERATED);
    });

    test('stays readable where the browser refuses the clipboard, and the refusal does not repeat it', async () => {
        withClipboard(async () => Promise.reject(new Error(`cannot write ${GENERATED}`)));
        const page = await pilotsPage();
        await page.create();

        await press('Copy');

        expect(page.said.at(-1)).toMatch(/^negative \| Could not copy/);
        expect(page.said.join()).not.toContain(GENERATED);
        expect(passwordShown()).toBe(GENERATED);
    });

    test('is promised no email the platform does not send', async () => {
        await pilotsPage({ locale: 'de', results: [] });
        const open = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
            button.textContent?.includes('Pilot anlegen'),
        );
        open?.click();
        await settle();

        const form = document.querySelector('.sa-dialog')?.textContent ?? '';
        expect(form).toContain(
            'Meldet sich mit diesem Passwort an. Bitte selbst weitergeben, es geht keine E-Mail hinaus.',
        );
        expect(form).not.toContain('Einladung');
    });
});

describe('the one-time password of a user', () => {
    const ANNA = {
        id: 'u-anna',
        email: 'anna@example.com',
        firstName: 'Anna',
        lastName: 'Weber',
        role: 'MEMBER',
        isActive: true,
        tenantSlug: 'demo',
    };

    type ResetAnswer = { oneTimePassword?: string } | null;

    async function usersPage(answer: ResetAnswer | Promise<ResetAnswer>) {
        const { said, notify } = reports();
        const { router, goBack } = await onItsRoute(UsersPage, { enableResetPassword: true });
        const wrapper = mountWithQuasar(RouterView, {
            attachTo: document.body,
            global: {
                plugins: [router],
                provide: {
                    ...provideStubResources({
                        users: { list: async () => [ANNA], resetPassword: async () => answer },
                    }),
                    ...provideShell(notify, 'en'),
                },
            },
        });
        mounted.push(wrapper);
        await settle();
        await wrapper.get('button[title="Reset password"]').trigger('click');
        await settle();
        return { said, goBack };
    }

    test('stands in the same dialog, with the address it is for and a way to copy it', async () => {
        const written: string[] = [];
        withClipboard(async (text) => {
            written.push(text);
        });
        const page = await usersPage({ oneTimePassword: GENERATED });

        expect(passwordShown()).toBe(GENERATED);
        expect(factsShown()[0]).toEqual(['Email', 'anna@example.com']);
        await press('Copy');
        expect(written).toEqual([GENERATED]);
        expect(page.said).toEqual(['positive | Password copied']);

        await dialogsLeft(1);
        await press('Understood');
        expect(document.body.innerHTML).not.toContain(GENERATED);
        await dialogsLeft(0);
        expect(document.activeElement, 'focus is nowhere').not.toBe(document.body);
    });

    test('is waited for on the page, and keeps it until it is confirmed', async () => {
        const { answered, answer } = answeredLater<ResetAnswer>();
        const page = await usersPage(answered);
        expect(await page.goBack()).toBe('/page');

        answer({ oneTimePassword: GENERATED });
        await settle();
        expect(await page.goBack()).toBe('/page');
        expect(passwordShown()).toBe(GENERATED);

        await press('Understood');
        expect(await page.goBack()).toBe('/before');
    });

    for (const [what, answer] of [
        ['nothing', null],
        ['an answer without one', {}],
        ['an empty one', { oneTimePassword: '' }],
    ] as const) {
        test(`is none where the application answers ${what}: the reset is reported`, async () => {
            const page = await usersPage(answer);

            expect(passwordDialog()).toBeNull();
            expect(page.said).toEqual(['positive | Password reset triggered.']);
        });
    }
});
