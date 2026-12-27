// A page's dialog belongs to the page, not to a table row.
//
// `UsersPage`'s one-time-password dialog sat inside the status cell's slot,
// which a table instantiates once for every rendered row. The password is page
// state, so when a reset filled it, every row's copy of the dialog
// opened at once: N stacked overlays, N focus traps competing, and a value the
// operator gets exactly one chance to read hidden behind the rest.
//
// The defect is invisible with one row, which is what a fixture reaches for by
// default. This one renders four.

// @requirement SC-A11Y-011 — A dialog does not stack on top of itself
// @requirement SC-UI-010 — An action sits with the object it acts on

import { afterEach, describe, expect, test } from 'vitest';

import UsersPage from '../../src/pages/UsersPage.vue';
import { SUPER_ADMIN_CONFIRM_KEY } from '../../src/vue/ui-confirm.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';

const USERS = ['ada', 'grace', 'alan', 'edsger'].map((name, index) => ({
    id: `u-${index}`,
    email: `${name}@example.com`,
    displayName: name,
    tenantSlug: 'demo',
    tenantName: 'Demo',
    isActive: true,
    invitationStatus: 'ACCEPTED' as const,
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
}));

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

function mountUsers() {
    // SAFETY: the key is the symbol the page injects under, typed as Vue's
    // injection key rather than as a symbol.
    const confirmKey = SUPER_ADMIN_CONFIRM_KEY as symbol;
    const wrapper = mountWithQuasar(UsersPage, {
        props: { options: { enableResetPassword: true } },
        global: {
            provide: {
                ...provideStubResources({
                    users: {
                        list: async () => USERS,
                        resetPassword: async () => ({ oneTimePassword: 'hunter2' }),
                        deactivate: async () => undefined,
                    },
                }),
                [confirmKey]: async () => ({ ok: true, value: 'Lost it' }),
            },
        },
    });
    mounted.push(wrapper);
    return wrapper;
}

describe('the one-time-password dialog is one dialog', () => {
    test('the fixture renders several rows — without that this proves nothing', async () => {
        const wrapper = mountUsers();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await wrapper.vm.$nextTick();
        expect(wrapper.findAll('tbody tr').length).toBeGreaterThan(1);
    });

    test('one instance exists, however many rows there are', async () => {
        const wrapper = mountUsers();
        await settle();

        await wrapper.findAll('button[title="Reset password"]')[1]?.trigger('click');
        await settle();

        // Dialogs teleport out of the component, so they are counted in the
        // document rather than in the wrapper.
        const shown = [...document.querySelectorAll('.sa-issued-password__secret')];
        expect(
            shown.map((secret) => secret.textContent),
            'one dialog per rendered row is the defect this file exists for',
        ).toEqual(['hunter2']);
    });
});
