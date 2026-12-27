// The audit log names who acted the way every page does, and an entry's details
// say through what as well: the source, the address, and the session, host or job.

// @requirement SC-AUD-001 — Every administrative action records who did it, from where, and when

import { afterEach, describe, expect, test } from 'vitest';

import AuditPage, { type AuditRow } from '../../src/pages/AuditPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

const ENTRY: AuditRow = {
    id: 'a-1',
    createdAt: '2026-01-10T08:30:00.000Z',
    action: 'TENANT_SUSPEND',
    entity: 'Tenant',
    entityId: 't-0001',
    changes: null,
};

async function openLog(row: Partial<AuditRow>) {
    // SAFETY: the key is the symbol the page injects under, typed as Vue's
    // injection key rather than as a symbol.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const wrapper = mountWithQuasar(AuditPage, {
        attachTo: document.body,
        global: {
            provide: {
                [i18nKey]: createSuperAdminI18n({ locale: 'en' }),
                ...provideStubResources({ audit: { list: async () => [{ ...ENTRY, ...row }] } }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    return wrapper;
}

describe('who acted, in the audit log', () => {
    for (const { what, row, name, inDetail } of [
        {
            what: 'a person on the web, by their address',
            row: { actorTag: 'web:ops@example.com:session-1', userEmail: 'ops@example.com' },
            name: 'ops@example.com',
            inDetail: 'web:ops@example.com:session-1',
        },
        {
            what: 'a person at the command line, with its host',
            row: { actorTag: 'cli:ops@example.com:deploy-host', userEmail: 'ops@example.com' },
            name: 'ops@example.com (command line)',
            inDetail: 'cli:ops@example.com:deploy-host',
        },
        {
            what: 'the platform, with the name of its job',
            row: { actorTag: 'job:platform:renewals', userEmail: 'platform' },
            name: 'Platform',
            inDetail: 'job:platform:renewals',
        },
        {
            what: "a value of the application's own, as it is",
            row: { actorTag: 'nightly-import', userEmail: null },
            name: 'nightly-import',
            inDetail: 'nightly-import',
        },
        {
            what: 'an address, where a route of the application names no tag',
            row: { user: { email: 'ops@example.com' } },
            name: 'ops@example.com',
            inDetail: 'ops@example.com',
        },
        {
            what: 'a dash, where nobody is named',
            row: { actorTag: null, userEmail: null },
            name: '—',
            inDetail: '—',
        },
    ] satisfies { what: string; row: Partial<AuditRow>; name: string; inDetail: string }[]) {
        test(`is ${what}`, async () => {
            const page = await openLog(row);

            expect(page.findAll('tbody td')[1]?.text()).toBe(name);

            await page.get('tbody button').trigger('click');
            await settle();
            expect(document.querySelector('.sa-dialog__sub')?.textContent).toContain(inDetail);
        });
    }
});
