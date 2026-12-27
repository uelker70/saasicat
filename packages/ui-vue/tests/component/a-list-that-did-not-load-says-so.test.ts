// A page that lists something says so when the list did not load.
//
// "No entries" and "the entries could not be read" are different answers, and an
// operator acts on the first one. So a page that could not read shows the
// failure and offers to try again, counts nothing it has not read, and keeps
// the rows it already has when only the refresh failed.

// @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import type { Component, ComponentPublicInstance } from 'vue';

import { AdminError } from '../../src/client/admin-error.js';
import { SA_MESSAGES } from '../../src/client/i18n/index.js';
import AuditPage from '../../src/pages/AuditPage.vue';
import DiscoveryPage from '../../src/pages/DiscoveryPage.vue';
import EmailHistoryPage from '../../src/pages/EmailHistoryPage.vue';
import PilotsPage from '../../src/pages/PilotsPage.vue';
import PlatformEmailPage from '../../src/pages/PlatformEmailPage.vue';
import PromoCodeDetailPage from '../../src/pages/PromoCodeDetailPage.vue';
import PromoCodesPage from '../../src/pages/PromoCodesPage.vue';
import SubscriptionsPage from '../../src/pages/SubscriptionsPage.vue';
import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import TenantsPage from '../../src/pages/TenantsPage.vue';
import UsersPage from '../../src/pages/UsersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import AdminKpi from '../../src/ui/data/AdminKpi.vue';
import AdminErrorBanner from '../../src/ui/feedback/AdminErrorBanner.vue';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources, type ResourceStubs } from './support/stub-resources.js';

const FAILED = 'Failed to load';
const NOTHING = 'No data available';

type Read = (...args: never[]) => Promise<unknown>;

interface PageCase {
    page: Component;
    props?: object;
    /** The registry of the page, with `read` as the operation that loads it. */
    stubs: (read: Read) => ResourceStubs;
    /** An answer holding one entry, and what the page then shows of it. */
    filled: unknown;
    shows: string;
    /** What the banner is headed with, where that is not the heading of every page. */
    heading?: string;
    /** How often the list was read once a second try succeeded, where that is not twice. */
    readsAfterRetry?: number;
    /** An answer without any entry, and what the page then says. */
    empty: unknown;
    says: string;
}

const LISTS: Record<string, PageCase> = {
    'the audit trail': {
        page: AuditPage,
        stubs: (list) => ({ audit: { list } }),
        filled: [
            {
                id: 'a-1',
                timestamp: '2026-10-05T15:44:35.000Z',
                actorType: 'USER',
                actorEmail: 'meier@example.com',
                action: 'PLAN_PUBLISH',
                entity: 'Plan',
                entityId: 'p-1',
            },
        ],
        shows: 'PLAN_PUBLISH',
        empty: [],
        says: NOTHING,
    },
    'the promo codes': {
        page: PromoCodesPage,
        stubs: (list) => ({ promoCodes: { list } }),
        filled: [
            {
                id: 'c-1',
                code: 'SPRING',
                status: 'ACTIVE',
                valueType: 'PERCENT',
                value: 20,
                maxRedemptions: null,
                redemptionsCount: 0,
                heldCount: 0,
                validUntil: null,
            },
        ],
        shows: 'SPRING',
        empty: [],
        says: NOTHING,
    },
    'the pilots': {
        page: PilotsPage,
        stubs: (list) => ({
            pilots: { list, reviewSoon: async () => [] },
            plans: { list: async () => [] },
            tenants: {},
        }),
        filled: [
            {
                id: 'p-1',
                tenant: { id: 't-1', slug: 'meier', name: 'Meier GmbH' },
                plan: 'PRO',
                status: 'ACTIVE',
                pilotUntil: '2099-12-31T00:00:00.000Z',
                pilotNote: null,
            },
        ],
        shows: 'Meier GmbH',
        empty: [],
        says: NOTHING,
    },
    'the users': {
        page: UsersPage,
        stubs: (list) => ({ users: { list } }),
        filled: [
            {
                id: 'u-1',
                email: 'meier@example.com',
                firstName: null,
                lastName: null,
                role: 'SUPER_ADMIN',
                isActive: true,
                lastLoginAt: null,
                tenant: null,
            },
        ],
        shows: 'meier@example.com',
        empty: [],
        says: NOTHING,
    },
    'the subscriptions': {
        page: SubscriptionsPage,
        heading: 'The subscriptions could not be loaded.',
        stubs: (list) => ({ subscriptions: { list }, tenants: {} }),
        filled: [
            {
                id: 's-1',
                tenant: { slug: 'meier', name: 'Meier GmbH' },
                plan: 'PRO',
                status: 'ACTIVE',
            },
        ],
        shows: 'Meier GmbH',
        empty: [],
        says: NOTHING,
    },
    'the tenants': {
        page: TenantsPage,
        stubs: (list) => ({ tenants: { list } }),
        filled: {
            items: [{ id: 't-1', slug: 'meier', name: 'Meier GmbH', status: 'ACTIVE' }],
            total: 1,
        },
        shows: 'Meier GmbH',
        empty: { items: [], total: 0 },
        says: SA_MESSAGES.en.tenants.list.empty,
    },
    'the mails the platform sent': {
        page: EmailHistoryPage,
        stubs: (list) => ({ emailHistory: { list } }),
        filled: {
            rows: [
                {
                    id: 'm-1',
                    fromEmail: 'noreply@example.com',
                    toEmail: 'meier@example.com',
                    subject: 'Welcome',
                    status: 'SENT',
                    createdAt: '2026-03-01T10:00:00Z',
                },
            ],
            total: 1,
        },
        shows: 'meier@example.com',
        empty: { rows: [], total: 0 },
        says: SA_MESSAGES.en.email.history.empty,
    },
    'the senders of the platform': {
        page: PlatformEmailPage,
        stubs: (list) => ({ platformEmail: { list } }),
        filled: [
            {
                id: 'p-1',
                name: 'Main',
                smtpHost: 'smtp.example.com',
                smtpPort: 587,
                smtpUser: 'noreply',
                encryption: 'TLS',
                fromEmail: 'noreply@example.com',
                isDefault: true,
                active: true,
            },
        ],
        shows: 'smtp.example.com',
        empty: [],
        says: NOTHING,
    },
};

const CATALOGUE: Record<string, PageCase> = {
    'the catalogue of features': {
        page: DiscoveryPage,
        props: { activeLocales: ['de'] },
        stubs: (features) => ({
            catalog: { capabilities: async () => [], features, quotas: async () => [] },
            discovery: {
                read: async () => ({ status: 'unchanged' }),
                rescan: async () => ({ snapshot: null }),
            },
        }),
        filled: [
            {
                featureKey: 'EXPORT',
                label: 'Export',
                description: null,
                icon: null,
                tier: null,
                discoveryStatus: 'approved',
                replaces: [],
                successorKey: null,
                approvedAt: null,
                i18n: {},
            },
        ],
        shows: 'EXPORT',
        // The stub holds no capability, so the first scan follows, and reads the list after it.
        readsAfterRetry: 3,
        empty: [],
        says: 'No features match the filters.',
    },
};

const DETAILS: Record<string, PageCase> = {
    'a promo code': {
        page: PromoCodeDetailPage,
        props: { id: 'SPRING' },
        stubs: (detail) => ({ promoCodes: { detail } }),
        filled: {
            promo: { id: 'c-1', code: 'SPRING', status: 'ACTIVE', valueType: 'PERCENT', value: 20 },
            redemptions: [],
        },
        shows: 'SPRING',
        empty: null,
        says: 'Code not found.',
    },
    'a tenant': {
        page: TenantDetailPage,
        props: { slug: 'meier' },
        stubs: (detail) => ({ tenants: { detail } }),
        filled: { id: 't-1', slug: 'meier', name: 'Meier GmbH', subscription: null, users: [] },
        shows: 'Meier GmbH',
        empty: null,
        says: NOTHING,
    },
};

/** What can go wrong, as the client hands it to a page, and what the page then says about it. */
const FAILURES: Record<string, { error: AdminError; says: string }> = {
    'the server failed': {
        error: new AdminError({ status: 500, detail: 'Internal server error' }),
        says: 'Internal server error',
    },
    'the operator may not': {
        error: new AdminError({ status: 403, code: 'FORBIDDEN' }),
        says: 'You do not have permission',
    },
    'the connection broke off': {
        error: new AdminError({ transportFailure: true }),
        says: 'could not',
    },
};
const SERVER_FAILED = FAILURES['the server failed'].error;

const mounted: VueWrapper[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** Mounts a page whose read gives `answers` one after the other, an `Error` as a refusal. */
async function open(
    { page, props, stubs }: Pick<PageCase, 'page' | 'props' | 'stubs'>,
    answers: unknown[],
): Promise<{ wrapper: VueWrapper; reads: () => number }> {
    let reads = 0;
    const read: Read = async () => {
        const answer = answers[Math.min(reads, answers.length - 1)];
        reads += 1;
        if (answer instanceof Error) throw answer;
        return answer;
    };
    const wrapper = mountWithQuasar(page, {
        props,
        global: { provide: provideStubResources(stubs(read)) },
    });
    mounted.push(wrapper);
    await settle();
    return { wrapper, reads: () => reads };
}

const bannerOf = (wrapper: VueWrapper) =>
    wrapper
        .findAllComponents(AdminErrorBanner)
        .map((banner) => banner.text())
        .filter(Boolean)
        .join(' ');

/** Reads the list again, as a page does after every action on one of its rows. */
async function reloadOf(wrapper: VueWrapper): Promise<void> {
    // SAFETY: every page of this file names the function its rows and buttons call `reload`.
    const page = wrapper.vm as ComponentPublicInstance & { reload: () => Promise<void> };
    await page.reload();
}

async function tryAgain(wrapper: VueWrapper): Promise<void> {
    const retry = wrapper.findAll('button').find((button) => button.text() === 'Retry');
    expect(retry, 'the page offers no way to try again').toBeDefined();
    await retry?.trigger('click');
    await settle();
}

describe.each(Object.entries({ ...LISTS, ...CATALOGUE, ...DETAILS }))('%s', (_name, page) => {
    test('that loads is shown without a word about failure', async () => {
        const { wrapper } = await open(page, [page.filled]);

        expect(wrapper.text()).toContain(page.shows);
        expect(bannerOf(wrapper)).toBe('');
    });

    test('that holds nothing says that it holds nothing', async () => {
        const { wrapper } = await open(page, [page.empty]);

        expect(wrapper.text()).toContain(page.says);
        expect(bannerOf(wrapper)).toBe('');
    });

    test.each(Object.entries(FAILURES))(
        'that did not load because %s says that, and not that there is nothing',
        async (_why, { error, says }) => {
            const { wrapper } = await open(page, [error]);

            expect(bannerOf(wrapper)).toContain(page.heading ?? FAILED);
            expect(bannerOf(wrapper)).toContain(says);
            expect(wrapper.text()).not.toContain(page.says);
        },
    );

    test('is read again on request, and then says nothing about the failure', async () => {
        const { wrapper, reads } = await open(page, [SERVER_FAILED, page.filled]);

        await tryAgain(wrapper);

        expect(reads()).toBe(page.readsAfterRetry ?? 2);
        expect(wrapper.text()).toContain(page.shows);
        expect(bannerOf(wrapper)).toBe('');
    });
});

describe.each(['the promo codes', 'the pilots', 'the users', 'the catalogue of features'])(
    'the tiles above %s',
    (name) => {
        const page = { ...LISTS, ...CATALOGUE }[name];
        const tilesOf = (wrapper: VueWrapper) =>
            wrapper.findAllComponents(AdminKpi).map((tile) => tile.find('.sa-kpi__value').text());

        test('count nothing where nothing was read', async () => {
            const { wrapper } = await open(page, [SERVER_FAILED]);

            const tiles = tilesOf(wrapper);
            expect(tiles.length).toBeGreaterThan(0);
            expect(new Set(tiles)).toEqual(new Set(['—']));
        });

        test('count nought where the list is empty', async () => {
            const { wrapper } = await open(page, [[]]);

            expect(new Set(tilesOf(wrapper))).toEqual(new Set(['0']));
        });
    },
);

describe.each([
    'the audit trail',
    'the promo codes',
    'the pilots',
    'the users',
    'the senders of the platform',
])('%s already on the screen', (name) => {
    test('stays there when only the refresh fails', async () => {
        const { wrapper } = await open(LISTS[name], [LISTS[name].filled, SERVER_FAILED]);

        await reloadOf(wrapper);
        await settle();

        expect(bannerOf(wrapper)).toContain(FAILED);
        expect(wrapper.text()).toContain(LISTS[name].shows);
    });
});

describe('the one sender a platform has', () => {
    const { page, stubs, filled, empty } = LISTS['the senders of the platform'];
    const offersToAddOne = (wrapper: VueWrapper) =>
        wrapper.findAll('button').some((button) => button.text().includes('Sender'));

    test.each([
        ['is offered to be set up where there is none', empty, true],
        ['is not offered a second time', filled, false],
        ['is not offered where nobody knows whether there is one', SERVER_FAILED, false],
    ])('%s', async (_what, answer, offered) => {
        const { wrapper } = await open({ page, stubs }, [answer]);

        expect(offersToAddOne(wrapper)).toBe(offered);
    });
});

test('a failure to read is said once, in the page and not beside it', async () => {
    const said: string[] = [];
    for (const name of ['the mails the platform sent', 'the senders of the platform']) {
        const { page, stubs } = LISTS[name];
        const wrapper = mountWithQuasar(page, {
            global: {
                provide: {
                    ...provideStubResources(stubs(() => Promise.reject(SERVER_FAILED))),
                    // SAFETY: an injection key is a symbol; Vue types it as its own interface.
                    [SUPER_ADMIN_NOTIFY_KEY as symbol]: (_kind: string, text: string) => {
                        said.push(text);
                    },
                },
            },
        });
        mounted.push(wrapper);
        await settle();
        expect(bannerOf(wrapper)).toContain(FAILED);
    }

    expect(said).toEqual([]);
});

describe('a detail page reached under another address', () => {
    test.each([
        ['a promo code', { id: 'SUMMER' }, SERVER_FAILED],
        ['a tenant', { slug: 'schulze' }, SERVER_FAILED],
    ])('forgets what went wrong with %s before', async (name, props, error) => {
        const page = DETAILS[name];
        const { wrapper } = await open(page, [error, page.filled]);
        expect(bannerOf(wrapper)).toContain(FAILED);

        await wrapper.setProps(props);
        await settle();

        expect(bannerOf(wrapper)).toBe('');
        expect(wrapper.text()).toContain(page.shows);
    });

    test('does not leave the first code under the address of the second that did not load', async () => {
        const page = DETAILS['a promo code'];
        const { wrapper } = await open(page, [page.filled, SERVER_FAILED]);

        await wrapper.setProps({ id: 'SUMMER' });
        await settle();

        expect(bannerOf(wrapper)).toContain(FAILED);
        expect(wrapper.text()).not.toContain('SPRING');
    });
});

test('a promo code the server does not know is not there, which is no failure', async () => {
    const page = DETAILS['a promo code'];
    const { wrapper } = await open(page, [
        new AdminError({ status: 404, code: 'PROMO_CODE_NOT_FOUND' }),
    ]);

    expect(wrapper.text()).toContain('Code not found.');
    expect(bannerOf(wrapper)).toBe('');
});

describe('the pilots that end soon', () => {
    const { page, filled } = LISTS['the pilots'];
    const pilotsWith = (reviewSoon: Read): Pick<PageCase, 'page' | 'stubs'> => ({
        page,
        stubs: (list) => ({
            pilots: { list, reviewSoon },
            plans: { list: async () => [] },
            tenants: {},
        }),
    });

    test('could not be read: the page says so, and the pilots stay', async () => {
        const { wrapper } = await open(
            pilotsWith(async () => {
                throw SERVER_FAILED;
            }),
            [filled],
        );

        expect(bannerOf(wrapper)).toContain(FAILED);
        expect(wrapper.text()).toContain('Meier GmbH');
    });

    test('are not asked for while the pilots themselves cannot be read', async () => {
        let asked = 0;
        await open(
            pilotsWith(async () => {
                asked += 1;
                return [];
            }),
            [SERVER_FAILED],
        );

        expect(asked).toBe(0);
    });
});

describe('the scan of the catalogue', () => {
    const { page, props, filled } = CATALOGUE['the catalogue of features'];
    /** The page, each scan answering with the next of `scans`, an `Error` as a refusal. */
    async function openScanned(answers: unknown[], scans: unknown[], capabilities: unknown[]) {
        let scanned = 0;
        const { wrapper } = await open(
            {
                page,
                props,
                stubs: (features) => ({
                    catalog: {
                        capabilities: async () => capabilities,
                        features,
                        quotas: async () => [],
                    },
                    discovery: {
                        read: async () => ({ status: 'unchanged' }),
                        rescan: async () => {
                            const answer = scans[Math.min(scanned, scans.length - 1)];
                            scanned += 1;
                            if (answer instanceof Error) throw answer;
                            return answer;
                        },
                    },
                }),
            },
            answers,
        );
        return { wrapper, scans: () => scanned };
    }
    const FOUND_NOTHING_NEW = { snapshot: null };
    const CAPABILITY = {
        capabilityKey: 'export.csv',
        featureKey: 'EXPORT',
        codeStatus: 'active',
        owner: null,
    };

    test('that failed is told apart from the lists that did not load, and both go with a second try', async () => {
        const { wrapper } = await openScanned(
            [SERVER_FAILED, filled],
            [SERVER_FAILED, FOUND_NOTHING_NEW],
            [CAPABILITY],
        );
        wrapper.findComponent({ name: 'AdminRefreshBtn' }).vm.$emit('refresh');
        await settle();
        expect(bannerOf(wrapper)).toContain(FAILED);
        expect(bannerOf(wrapper)).toContain('Scan failed');

        await tryAgain(wrapper);

        expect(bannerOf(wrapper)).toBe('');
        expect(wrapper.text()).toContain('EXPORT');
    });

    test('follows a second try that finds a project nobody scanned, once', async () => {
        const { wrapper, scans } = await openScanned([SERVER_FAILED, []], [FOUND_NOTHING_NEW], []);
        expect(scans()).toBe(0);

        await tryAgain(wrapper);

        expect(scans()).toBe(1);
    });

    test('is not run by a second try that finds a scanned project', async () => {
        const { wrapper, scans } = await openScanned(
            [SERVER_FAILED, filled],
            [FOUND_NOTHING_NEW],
            [CAPABILITY],
        );

        await tryAgain(wrapper);

        expect(scans()).toBe(0);
    });
});

describe.each([
    {
        name: 'the audit trail',
        label: 'Actor (email)',
        typed: 'meier',
        asks: { actor: 'meier' },
        tiles: 0,
    },
    {
        name: 'the users',
        label: 'Tenant slug',
        typed: 'meier',
        asks: { tenant: 'meier' },
        tiles: 5,
    },
])('a filter over $name', ({ name, label, typed, asks, tiles }) => {
    const { page, stubs, filled, shows } = LISTS[name];

    async function openFiltered(...answers: unknown[]) {
        const asked: unknown[] = [];
        const { wrapper } = await open(
            {
                page,
                stubs: (read) =>
                    stubs(async (...args) => {
                        asked.push(args[0]);
                        return read(...args);
                    }),
            },
            answers,
        );
        const field = wrapper
            .findAllComponents({ name: 'QInput' })
            .find((input) => input.props('label') === label);
        if (!field) throw new Error(`no filter ${label}`);
        const type = async (text: string) => {
            field.vm.$emit('update:modelValue', text);
            await settle();
        };
        return { wrapper, asked, type };
    }

    test('reads the list again for what was typed, and for all once it is empty', async () => {
        const { asked, type } = await openFiltered(filled);

        await type(typed);
        await type('');

        expect(asked).toHaveLength(3);
        expect(asked[1]).toMatchObject(asks);
        expect(asked[2]).toEqual(asked[0]);
    });

    test('that cannot be read leaves nothing of the list before it', async () => {
        const { wrapper, type } = await openFiltered(filled, SERVER_FAILED, filled);

        await type(typed);

        expect(bannerOf(wrapper)).toContain(FAILED);
        expect(wrapper.text()).not.toContain(shows);
        expect(
            wrapper.findAllComponents(AdminKpi).map((tile) => tile.find('.sa-kpi__value').text()),
        ).toEqual(Array.from({ length: tiles }, () => '—'));

        await type(`${typed}er`);

        expect(bannerOf(wrapper)).toBe('');
        expect(wrapper.text()).toContain(shows);
    });
});
