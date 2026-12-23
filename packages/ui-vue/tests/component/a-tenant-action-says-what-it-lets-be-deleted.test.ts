// An operator who lifts a suspension is told in the dialog they confirm what
// becomes of the tenant's deletion, in the tenant list and on the tenant's
// page. Which sentence applies is
// `tests/a-hold-is-released-knowing-what-is-deleted.test.js`; here both pages
// are mounted against a stubbed registry, and the dialog is read, filled in and
// pressed as the operator does.

// @requirement SC-ADM-071 — Taking away what holds a deletion says first what becomes of it

import type { AdminManifest, AdminTenantDeletion } from '@saasicat/core';
import { QBtn } from 'quasar';
import { afterEach, describe, expect, test } from 'vitest';
import { ref, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import { AdminError } from '../../src/client/admin-error.js';
import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import TenantsPage from '../../src/pages/TenantsPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_ACTIONS_KEY } from '../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { dialog, settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const WIEN = {
    id: 't-1',
    slug: 'wien',
    name: 'Wien',
    isActive: true,
    deletedAt: null,
    access: 'suspended',
};
const GRAZ = { ...WIEN, id: 't-2', slug: 'graz', name: 'Graz' };
const LINZ = { ...WIEN, id: 't-3', slug: 'linz', name: 'Linz', access: 'open' };

const action = (actionKey: string, label: string) => ({
    id: `platform.${actionKey}`,
    label,
    actionKey,
    requiresMfa: false,
    confirmType: 'simple' as const,
});
const ACTIONS = [
    action('tenants.suspend', 'Suspend tenant'),
    action('tenants.reactivate', 'Reactivate tenant'),
    action('pilots.revoke', 'Revoke pilot status'),
    action('myapp.tenants.reactivate', 'Archive tenant'),
];

/** Due since 1 December, and held by `reasons`. */
const dueHeldBy = (...reasons: ('pilot' | 'suspended')[]): AdminTenantDeletion => ({
    tenantId: 't-1',
    status: {
        kind: 'halted',
        deletesOn: '2026-12-01',
        heldBy: reasons.map((reason) => ({ reason })),
    },
    record: null,
});

const NEXT_RUN_EN =
    "The tenant's deletion has been due since 12/01/2026: once the suspension is lifted, the next run deletes its data for good, without another reminder.";
const NEXT_RUN_DE =
    'Die Löschung des Mandanten ist seit 01.12.2026 fällig: Nach dem Aufheben der Sperre löscht der nächste Lauf seine Daten endgültig, ohne weitere Erinnerung.';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

interface PageOptions {
    deletion?: (slug: string) => Promise<AdminTenantDeletion | null>;
    capabilities?: Record<string, boolean>;
    locale?: string;
    tenant?: typeof WIEN;
}

/** A page with the tenant actions, and what reached the server from it. */
async function pageOf(
    component: Component,
    {
        deletion = async () => dueHeldBy('suspended'),
        capabilities = { 'deletions.read': true },
        locale = 'en',
        tenant = WIEN,
    }: PageOptions = {},
) {
    const read: string[] = [];
    const sent: unknown[][] = [];
    // SAFETY: the pages read the capabilities and the tenant actions, no more.
    const manifest = { capabilities, tenants: { actions: ACTIONS } } as AdminManifest;
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/tenants/:slug', component: { template: '<div />' } }],
    });
    await router.push(`/tenants/${tenant.slug}`);
    // SAFETY: each key is the symbol the page injects under, typed as Vue's
    // injection key rather than as a symbol.
    const actionsKey = SUPER_ADMIN_ACTIONS_KEY as symbol;
    // SAFETY: as above, for the notify port.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    // SAFETY: as above, for the language.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const wrapper = mountWithQuasar(component, {
        attachTo: document.body,
        props: { options: { manifest } },
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    tenants: {
                        list: async () => ({ items: [tenant, GRAZ, LINZ], total: 3 }),
                        detail: async () => tenant,
                        deletion: (slug: string) => {
                            read.push(slug);
                            return deletion(slug);
                        },
                    },
                }),
                [actionsKey]: Object.fromEntries(
                    ACTIONS.map(({ actionKey }) => [
                        actionKey,
                        async ({ row, reason }: { row: { slug: string }; reason: string | null }) =>
                            sent.push([actionKey, row.slug, reason]),
                    ]),
                ),
                [notifyKey]: () => {},
                [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    // The page's own section reads the deletion too; what counts here is what
    // the dialog reads.
    read.length = 0;
    return { wrapper, read, sent };
}

type Page = Awaited<ReturnType<typeof pageOf>>;

/** Presses `label` for the tenant `name`, in its row of the list. */
async function pressInTheList({ wrapper }: Page, label: string, name = 'Wien'): Promise<void> {
    const row = wrapper.findAll('tbody tr').find((candidate) => candidate.text().includes(name));
    await row?.get(`button[title="${label}"]`).trigger('click');
    await settle();
}

/** Presses `label` in the head of the tenant's page. */
async function pressOnThePage({ wrapper }: Page, label: string): Promise<void> {
    const button = wrapper.findAll('button').find((candidate) => candidate.text().includes(label));
    if (!button) throw new Error(`the page offers no ${label}`);
    await button.trigger('click');
    await settle();
}

const notice = () => dialog().node?.querySelector<HTMLElement>('.sa-banner');
const said = () => notice()?.querySelector('.sa-banner__body')?.textContent?.trim() ?? null;
const reasonField = () => dialog().node?.querySelector<HTMLTextAreaElement>('textarea');

async function giveAReason(reason = 'Paid by bank transfer'): Promise<void> {
    const field = reasonField();
    if (!field) throw new Error('the dialog asks for no reason');
    field.value = reason;
    field.dispatchEvent(new Event('input'));
    await settle();
}

async function confirm(): Promise<void> {
    dialog().submit?.click();
    await settle();
}

async function cancel(): Promise<void> {
    dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
    await settle();
}

/** An answer of the server the test gives when it chooses to. */
function heldAnswer() {
    let answer: (deletion: AdminTenantDeletion | null) => void = () => {};
    const promise = new Promise<AdminTenantDeletion | null>((resolve) => {
        answer = resolve;
    });
    return { promise, answer };
}

const PLACES = [
    { place: 'the tenant list', component: TenantsPage, press: pressInTheList },
    { place: "the tenant's page", component: TenantDetailPage, press: pressOnThePage },
];

for (const { place, component, press } of PLACES) {
    describe(`lifting a suspension in ${place}`, () => {
        for (const [locale, sentence] of [
            ['en', NEXT_RUN_EN],
            ['de', NEXT_RUN_DE],
        ]) {
            test(`${locale}: the dialog says above the reason that the next run deletes the tenant`, async () => {
                const page = await pageOf(component, { locale });

                await press(page, 'Reactivate tenant');

                expect(page.read).toEqual(['wien']);
                expect(said()).toBe(sentence);
                const field = reasonField();
                expect(field && notice()?.compareDocumentPosition(field)).toBe(
                    Node.DOCUMENT_POSITION_FOLLOWING,
                );
                expect(page.sent).toEqual([]);
            });
        }

        test('it cannot be confirmed until the deletion is read, and then it can', async () => {
            const { promise, answer } = heldAnswer();
            const page = await pageOf(component, { deletion: () => promise });

            await press(page, 'Reactivate tenant');
            await giveAReason();
            expect(dialog().submit?.disabled).toBe(true);
            await confirm();
            expect(page.sent).toEqual([]);
            // Nor by a way to it that does not ask whether the button is off.
            const button = page.wrapper
                .findAllComponents(QBtn)
                .find(({ element }) => element === dialog().submit);
            expect(button).toBeDefined();
            button?.vm.$emit('click');
            await settle();
            expect(page.sent).toEqual([]);

            answer(dueHeldBy('suspended'));
            await settle();
            expect(said()).toBe(NEXT_RUN_EN);
            await confirm();
            expect(page.sent).toEqual([['tenants.reactivate', 'wien', 'Paid by bank transfer']]);
        });

        test('where the deletion cannot be read, it says so and can be confirmed', async () => {
            const page = await pageOf(component, {
                deletion: async () => {
                    throw new AdminError({ status: 500, url: '/x', method: 'GET' });
                },
            });

            await press(page, 'Reactivate tenant');
            expect(said()).toContain(
                "Whether lifting the suspension lets the tenant's deletion go on could not be loaded.",
            );
            await giveAReason();
            await confirm();

            expect(page.sent).toHaveLength(1);
        });

        test('where the subscription runs, the dialog says nothing of a deletion', async () => {
            const page = await pageOf(component, { deletion: async () => null });

            await press(page, 'Reactivate tenant');
            expect(notice()).toBeNull();
            await giveAReason();
            await confirm();

            expect(page.sent).toHaveLength(1);
        });

        test('where the platform does not serve the deletion, none is read', async () => {
            const page = await pageOf(component, { capabilities: {} });

            await press(page, 'Reactivate tenant');
            expect(page.read).toEqual([]);
            expect(notice()).toBeNull();
            await giveAReason();
            await confirm();

            expect(page.sent).toHaveLength(1);
        });

        test('suspending one reads and says nothing', async () => {
            const page = await pageOf(component, { tenant: { ...WIEN, access: 'open' } });

            await press(page, 'Suspend tenant');

            expect(dialog().node?.textContent).toContain('Suspend tenant');
            expect(page.read).toEqual([]);
            expect(notice()).toBeNull();
        });
    });
}

describe('the other actions of the tenant list', () => {
    test("revoking a pilot says what becomes of the deletion the pilot's mark holds", async () => {
        const page = await pageOf(TenantsPage, { deletion: async () => dueHeldBy('pilot') });

        await pressInTheList(page, 'Revoke pilot status');

        expect(page.read).toEqual(['wien']);
        expect(said()).toBe(
            "The deletion has been due since 12/01/2026: once the pilot is revoked, the next run deletes the tenant's data for good, without another reminder.",
        );
    });

    test("an application's own action reads and says nothing", async () => {
        const page = await pageOf(TenantsPage);

        await pressInTheList(page, 'Archive tenant');
        expect(notice()).toBeNull();
        await giveAReason();
        await confirm();

        expect(page.read).toEqual([]);
        expect(page.sent).toEqual([['myapp.tenants.reactivate', 'wien', 'Paid by bank transfer']]);
    });
});

// @requirement SC-UI-018 — Where two answers are outstanding, the current question's answer wins
describe('a dialog closed before the deletion was read', () => {
    test('says of the next tenant what is so for that one', async () => {
        const wien = heldAnswer();
        const graz = heldAnswer();
        const page = await pageOf(TenantsPage, {
            deletion: (slug) => (slug === 'wien' ? wien.promise : graz.promise),
        });

        await pressInTheList(page, 'Reactivate tenant');
        await cancel();
        await pressInTheList(page, 'Reactivate tenant', 'Graz');
        await giveAReason();
        wien.answer(dueHeldBy('suspended'));
        await settle();
        expect(said()).toBeNull();
        expect(dialog().submit?.disabled, "Graz's deletion is still being read").toBe(true);

        graz.answer(null);
        await settle();
        expect(notice()).toBeNull();
        expect(dialog().submit?.disabled).toBe(false);
    });

    test('says nothing in the dialog of an action that takes no hold away', async () => {
        const wien = heldAnswer();
        const page = await pageOf(TenantsPage, { deletion: () => wien.promise });

        await pressInTheList(page, 'Reactivate tenant');
        await cancel();
        await pressInTheList(page, 'Suspend tenant', 'Linz');
        await giveAReason();
        expect(dialog().submit?.disabled).toBe(false);
        wien.answer(dueHeldBy('suspended'));
        await settle();

        expect(notice()).toBeNull();
    });
});

test("on the tenant's page, the deletion shown is read again once the suspension is lifted", async () => {
    let suspended = true;
    const page = await pageOf(TenantDetailPage, {
        deletion: async () =>
            suspended
                ? dueHeldBy('suspended')
                : { ...dueHeldBy(), status: { kind: 'due', deletesOn: '2026-12-01' } },
    });
    expect(page.wrapper.text()).toContain('The tenant is suspended.');

    await pressOnThePage(page, 'Reactivate tenant');
    await giveAReason();
    suspended = false;
    await confirm();

    expect(page.wrapper.text()).not.toContain('The tenant is suspended.');
});
