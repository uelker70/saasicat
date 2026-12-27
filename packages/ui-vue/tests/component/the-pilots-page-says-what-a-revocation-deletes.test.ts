// An operator who revokes a pilot from the pilots page is told in the dialog
// they confirm what becomes of the tenant's deletion. Which sentence applies is
// `tests/a-hold-is-released-knowing-what-is-deleted.test.js`; here the page is
// mounted against a stubbed registry and the platform's own dialog is read and
// pressed as the operator does: when it opens, what it says, and what is sent.

// @requirement SC-ADM-071 — Taking away what holds a deletion says first what becomes of it

import type { AdminTenantDeletion } from '@saasicat/core';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createApp, ref } from 'vue';
import { Dialog, Quasar } from 'quasar';

import { AdminError } from '../../src/client/admin-error.js';
import PilotsPage from '../../src/pages/PilotsPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { enterTheCode, settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const PILOT = {
    id: 'pilot-1',
    tenant: { id: 't-1', slug: 'wien', name: 'Wien' },
    plan: 'PRO',
    pilotEndsAt: null,
    pilotNote: null,
    grantedBy: 'admin@example.com',
};

/** Due since 1 December, and held by the pilot alone. */
const HELD_BY_THE_PILOT: AdminTenantDeletion = {
    tenantId: 't-1',
    status: { kind: 'halted', deletesOn: '2026-12-01', heldBy: [{ reason: 'pilot' }] },
    record: null,
};

const NEXT_RUN_EN =
    "Remove pilot status. The deletion has been due since 12/01/2026: once the pilot is revoked, the next run deletes the tenant's data for good, without another reminder.";
const NEXT_RUN_DE =
    'Der Mandant ist danach kein Pilot mehr. Die Löschung ist seit 01.12.2026 fällig: Nach dem Widerruf löscht der nächste Lauf die Daten des Mandanten endgültig, ohne weitere Erinnerung.';
const AS_BEFORE = 'Remove pilot status. The subscription remains.';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

// The page asks through the port; `createSuperAdminApp()` installs the dialog
// plugin the platform's implementation calls, which a bare mount does not.
beforeAll(() => {
    createApp({ render: () => null }).use(Quasar, { plugins: { Dialog } });
});

interface PageOptions {
    deletion?: () => Promise<AdminTenantDeletion | null>;
    capabilities?: Record<string, boolean>;
    locale?: string;
    requireMfaForRevoke?: boolean;
}

/** The pilots page with one pilot, whose revocation the operator may ask for. */
async function pilotsPage({
    deletion = async () => HELD_BY_THE_PILOT,
    capabilities = { 'deletions.read': true },
    locale = 'en',
    requireMfaForRevoke = false,
}: PageOptions = {}) {
    const read: string[] = [];
    const revoked: unknown[][] = [];
    // SAFETY: each key is the symbol the page injects under, typed as Vue's
    // injection key rather than as a symbol.
    const manifestKey = SUPER_ADMIN_MANIFEST_KEY as symbol;
    // SAFETY: as above, for the notify port.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    // SAFETY: as above, for the language.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const wrapper = mountWithQuasar(PilotsPage, {
        attachTo: document.body,
        props: { options: { enableRevoke: true, requireMfaForRevoke } },
        global: {
            provide: {
                ...provideStubResources({
                    pilots: {
                        list: async () => [PILOT],
                        reviewSoon: async () => [],
                        revoke: async (...args: unknown[]) => {
                            revoked.push(args);
                        },
                    },
                    plans: { list: async () => [] },
                    tenants: {
                        deletion: (slug: string) => {
                            read.push(slug);
                            return deletion();
                        },
                    },
                }),
                [manifestKey]: () => ({ capabilities }),
                [notifyKey]: () => {},
                [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    const revoke = async () => {
        await wrapper
            .get(`button[title="${locale === 'de' ? 'Widerrufen' : 'Revoke'}"]`)
            .trigger('click');
        await settle();
    };
    return { wrapper, read, revoked, revoke };
}

/** The dialogs on screen. */
const dialogs = () => [...document.querySelectorAll<HTMLElement>('.q-dialog-plugin')];
const said = () =>
    dialogs().map((dialog) => dialog.querySelector('.q-dialog__message')?.textContent);
async function press(label: string): Promise<void> {
    const button = dialogs()
        .flatMap((dialog) => [...dialog.querySelectorAll<HTMLButtonElement>('button')])
        .find((candidate) => candidate.textContent?.trim() === label);
    if (!button) throw new Error(`no dialog with a button ${label}`);
    button.click();
    await settle();
}

describe('revoking a pilot whose tenant is due to be deleted', () => {
    for (const [locale, sentence] of [
        ['en', NEXT_RUN_EN],
        ['de', NEXT_RUN_DE],
    ]) {
        test(`${locale}: the dialog says the next run deletes it, and since when it is due`, async () => {
            const page = await pilotsPage({ locale });

            await page.revoke();

            expect(page.read).toEqual(['wien']);
            expect(said()).toEqual([sentence]);
            expect(page.revoked).toEqual([]);
        });
    }

    test('nothing is asked until the deletion is read', async () => {
        let answer: (deletion: AdminTenantDeletion) => void = () => {};
        const page = await pilotsPage({
            deletion: () =>
                new Promise((resolve) => {
                    answer = resolve;
                }),
        });

        await page.revoke();
        expect(said()).toEqual([]);
        expect(page.wrapper.find('.q-table__progress').exists(), 'the page shows it reads').toBe(
            true,
        );

        answer(HELD_BY_THE_PILOT);
        await settle();
        expect(said()).toEqual([NEXT_RUN_EN]);
        expect(page.wrapper.find('.q-table__progress').exists()).toBe(false);
    });

    test('pressed twice before the deletion is read, it is asked once', async () => {
        const answers: ((deletion: AdminTenantDeletion) => void)[] = [];
        const page = await pilotsPage({
            deletion: () =>
                new Promise((resolve) => {
                    answers.push(resolve);
                }),
        });

        await page.revoke();
        await page.revoke();
        for (const answer of answers) answer(HELD_BY_THE_PILOT);
        await settle();

        expect(said()).toEqual([NEXT_RUN_EN]);
    });

    test('where the deletion cannot be read, the dialog opens and says so', async () => {
        const page = await pilotsPage({
            deletion: async () => {
                throw new AdminError({ status: 500, url: '/x', method: 'GET' });
            },
        });

        await page.revoke();

        expect(said()).toHaveLength(1);
        expect(said()[0]).toContain(
            "Whether this lets the tenant's deletion go on could not be loaded.",
        );
    });

    test('cancelled, nothing is sent', async () => {
        const page = await pilotsPage();

        await page.revoke();
        await press('Cancel');

        expect(page.revoked).toEqual([]);
    });

    test('confirmed without a second factor, the pilot is revoked', async () => {
        const page = await pilotsPage();

        await page.revoke();
        await press('Revoke');

        expect(page.revoked).toEqual([['wien', '']]);
    });

    test('with the second factor, the dialog says it before the code is asked for', async () => {
        const page = await pilotsPage({ requireMfaForRevoke: true });

        await page.revoke();
        expect(said()).toEqual([NEXT_RUN_EN]);
        expect(document.querySelector('.mfa-card')).toBeNull();
        await press('Revoke');
        expect(page.revoked).toEqual([]);
        await enterTheCode('123456');

        expect(page.revoked).toEqual([['wien', '123456']]);
    });
});

describe('revoking any other pilot', () => {
    test('where no deletion is to come, the dialog says the subscription remains', async () => {
        const page = await pilotsPage({ deletion: async () => null });

        await page.revoke();

        expect(said()).toEqual([AS_BEFORE]);
    });

    test('where the platform does not serve the deletion, none is read and the dialog is as before', async () => {
        const page = await pilotsPage({ capabilities: {} });

        await page.revoke();

        expect(page.read).toEqual([]);
        expect(said()).toEqual([AS_BEFORE]);
    });
});
