// A page whose tenant moved reads again, and that may fail: after a booking
// that went through, the tenant still sees its plan and its add-ons, with a
// word that they may be out of date. That word says nothing of the booking —
// "that did not work, try again" would have somebody buy twice.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { announceTenantAccessChanged, type HttpClient } from '@saasicat/ui-vue';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import TenantPlanSection from '../../src/TenantPlanSection.vue';
import { DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import { aServer, day, reply, seatsV1 } from './support/add-on-bookings.js';

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** A server with one add-on booked, whose paths ending in `down` a proxy answers once it is set. */
function aServerThatGoesDown() {
    const up = aServer(
        () => [seatsV1()],
        '/nothing',
        () => ({ status: 404, body: {} }),
    );
    const http: HttpClient = async (url, init) =>
        server.down !== null && url.endsWith(server.down) ? reply(502, null) : up(url, init);
    const server: { down: string | null; http: HttpClient } = { down: null, http };
    return server;
}

const PAGES: Array<{ name: string; shown: string; open: (http: HttpClient) => VueWrapper }> = [
    {
        name: 'the plan section',
        shown: DEFAULT_I18N_EN.activePlan,
        open: (http) =>
            mount(TenantPlanSection, {
                attachTo: document.body,
                props: {
                    http,
                    formatCurrency: (value: number) => `${value.toFixed(2)} EUR`,
                    formatDate: (value: string | Date) => day(String(value)),
                    i18n: DEFAULT_I18N_EN,
                },
            }),
    },
    {
        name: 'the page of the add-ons',
        shown: 'Seats',
        open: (http) =>
            mount(MySubscriptionBundlesPage, {
                attachTo: document.body,
                props: { billingEndpoint: '/api', http },
            }),
    },
];

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('a page whose tenant moved and that cannot be read again', () => {
    for (const { name, shown, open } of PAGES) {
        test(`${name} keeps what it showed and says it may be out of date`, async () => {
            const server = aServerThatGoesDown();
            const wrapper = open(server.http);
            mounted.push(wrapper);
            await flushPromises();
            expect(wrapper.text()).toContain(shown);
            expect(wrapper.text()).not.toContain(DEFAULT_I18N_EN.shownMayBeOutdated);

            server.down = '';
            announceTenantAccessChanged();
            await flushPromises();

            expect(wrapper.text()).toContain(shown);
            expect(wrapper.text()).toContain(DEFAULT_I18N_EN.shownMayBeOutdated);
            expect(wrapper.text()).not.toContain(DEFAULT_I18N_EN.requestFailed);
        });

        test(`${name} says so too where its add-ons alone cannot be read again`, async () => {
            const server = aServerThatGoesDown();
            const wrapper = open(server.http);
            mounted.push(wrapper);
            await flushPromises();

            server.down = '/subscription-bundles';
            announceTenantAccessChanged();
            await flushPromises();

            expect(wrapper.text()).toContain(shown);
            expect(wrapper.text()).toContain(DEFAULT_I18N_EN.shownMayBeOutdated);
        });

        test(`${name} says that it failed where there is nothing to show`, async () => {
            const server = aServerThatGoesDown();
            server.down = '';
            const wrapper = open(server.http);
            mounted.push(wrapper);
            await flushPromises();

            expect(wrapper.text()).toContain(DEFAULT_I18N_EN.requestFailed);
            expect(wrapper.text()).not.toContain(DEFAULT_I18N_EN.shownMayBeOutdated);
        });
    }
});
