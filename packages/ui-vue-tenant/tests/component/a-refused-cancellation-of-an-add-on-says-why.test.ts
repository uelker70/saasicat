// Cancelling an add-on on "My add-ons" either ends it or says why not. A
// refusal that shows nothing leaves the tenant believing the add-on is
// cancelled, and paying for it — and one that outlives the tenant's next step
// reads as the refusal of that step.

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { HttpClient } from '@saasicat/ui-vue';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { aServer, confirmation, reply, seatsV1 } from './support/add-on-bookings.js';

type Answer = { status: number; body: unknown };

const ALREADY_CANCELLED: Answer = {
    status: 422,
    body: { code: 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED', message: 'Already cancelled.' },
};
const CANCELLED = seatsV1({
    canceledAt: '2026-06-01T00:00:00.000Z',
    canceledEffectiveAt: '2099-01-01T00:00:00.000Z',
});

const REPORTS = {
    bundleKey: 'REPORTS_KEY',
    label: 'Berichte',
    bundleVersionId: 'bv-r1',
    monthlyNet: 10,
    compatiblePlanKeys: [],
};
const BOOKED = seatsV1({ id: 'sb-2', bundleVersionId: 'bv-r1' });

const mounted: Array<{ unmount(): void }> = [];
let confirming: ReturnType<typeof vi.fn>;
beforeEach(() => {
    confirming = vi.fn(() => true);
    vi.stubGlobal('confirm', confirming);
});
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

/** The page over one booking, its server answering a cancellation with what `answers` holds next. */
async function aPage(answers: Array<Answer | Promise<Answer>>) {
    let booked: unknown[] = [seatsV1()];
    const reads = aServer(
        () => booked,
        '/nothing',
        () => ({ status: 404, body: null }),
    );
    const cancellations: string[] = [];
    const http: HttpClient = async (url, init) => {
        if (init?.method === 'POST') return reply(200, BOOKED);
        if (init?.method !== 'DELETE') return reads(url, init);
        cancellations.push(url);
        const { status, body } = (await answers.shift()) ?? { status: 500, body: null };
        return reply(status, body);
    };
    const wrapper = mount(MySubscriptionBundlesPage, {
        attachTo: document.body,
        props: {
            billingEndpoint: '/api',
            http,
            i18n: DEFAULT_I18N_DE,
            availableBundles: [REPORTS],
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    return {
        wrapper,
        cancellations,
        nowBooked: (bookings: unknown[]) => {
            booked = bookings;
        },
        listed: () => reads.asked.filter((it) => it === 'GET /api/billing/subscription-bundles'),
    };
}

const cancelButton = (wrapper: VueWrapper) => {
    const button = wrapper.find('.msb-card .sp-btn--danger');
    expect(button.exists(), 'the add-on offers its cancellation').toBe(true);
    return button;
};
const refusals = (wrapper: VueWrapper) =>
    wrapper.findAll('[role="alert"]').map((alert) => alert.text());

describe('an add-on the tenant cancels', () => {
    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    // @requirement SC-LANG-013 — A message says what to do next, not only what went wrong
    test('is said to be refused, with the reason, and is read again as it stands', async () => {
        const page = await aPage([ALREADY_CANCELLED]);
        page.nowBooked([CANCELLED]);

        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();

        expect(refusals(page.wrapper)).toEqual([
            DEFAULT_I18N_DE.issueMessages.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED,
        ]);
        expect(page.listed()).toHaveLength(2);
        expect(page.wrapper.find('.msb-card .sp-btn--danger').exists()).toBe(false);
    });

    // @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
    test('is said not to have ended where its next month was opened meanwhile, and ends once asked again', async () => {
        const MOVED = {
            status: 409,
            body: { code: 'SUBSCRIPTION_CHANGED', message: 'This subscription changed.' },
        };
        const page = await aPage([MOVED, { status: 200, body: CANCELLED }]);

        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();

        expect(refusals(page.wrapper)).toEqual([
            DEFAULT_I18N_DE.issueMessages.SUBSCRIPTION_CHANGED,
        ]);
        expect(page.listed()).toHaveLength(2);

        page.nowBooked([CANCELLED]);
        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();

        expect(refusals(page.wrapper)).toEqual([]);
        expect(page.wrapper.find('.msb-card').text()).toContain(DEFAULT_I18N_DE.myBundlesRunsUntil);
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    // @requirement SC-LANG-013 — A message says what to do next, not only what went wrong
    test('is said to have failed where the server names no reason, and can be tried again', async () => {
        const page = await aPage([{ status: 500, body: null }, ALREADY_CANCELLED]);

        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();
        expect(refusals(page.wrapper)).toEqual([DEFAULT_I18N_DE.requestFailed]);
        expect(cancelButton(page.wrapper).attributes('disabled')).toBeUndefined();

        // The next attempt answers for itself: the sentence before it goes.
        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();
        expect(refusals(page.wrapper)).toEqual([
            DEFAULT_I18N_DE.issueMessages.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED,
        ]);
    });

    test('ends without a refusal, and keeps the name it is listed by', async () => {
        // The answer to a cancellation is the booking alone; the name comes
        // with the list.
        const { label: _label, bundleKey: _key, ...booking } = CANCELLED;
        const page = await aPage([{ status: 200, body: booking }]);

        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();

        expect(refusals(page.wrapper)).toEqual([]);
        const card = page.wrapper.find('.msb-card').text();
        expect(card).toContain('Seats');
        expect(card).toContain(DEFAULT_I18N_DE.myBundlesRunsUntil);
    });

    test('is no longer said to be refused once another add-on is booked', async () => {
        const page = await aPage([{ status: 500, body: null }]);
        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();
        expect(refusals(page.wrapper)).toEqual([DEFAULT_I18N_DE.requestFailed]);

        await page.wrapper.find('.msb-head .sp-btn').trigger('click');
        const select = document.body.querySelector<HTMLSelectElement>('.sp-dialog__panel select');
        if (!select) throw new Error('no add-on to choose');
        select.value = REPORTS.bundleVersionId;
        select.dispatchEvent(new Event('change'));
        await flushPromises();
        confirmation().button(DEFAULT_I18N_DE.bundleBookAction)?.click();
        await flushPromises();

        expect(page.wrapper.findAll('.msb-card')).toHaveLength(2);
        expect(refusals(page.wrapper)).toEqual([]);
    });

    test('is cancelled once, however often the button is pressed', async () => {
        let answer: (value: Answer) => void = () => {};
        const pending = new Promise<Answer>((resolve) => (answer = resolve));
        const page = await aPage([pending]);

        await cancelButton(page.wrapper).trigger('click');
        await cancelButton(page.wrapper).trigger('click');
        answer({ status: 200, body: CANCELLED });
        await flushPromises();

        expect(page.cancellations).toHaveLength(1);
        expect(refusals(page.wrapper)).toEqual([]);
    });

    test('is left as it is where the tenant thinks better of it', async () => {
        confirming.mockReturnValue(false);
        const page = await aPage([]);

        await cancelButton(page.wrapper).trigger('click');
        await flushPromises();

        expect(page.cancellations).toEqual([]);
        expect(page.listed()).toHaveLength(1);
        expect(refusals(page.wrapper)).toEqual([]);
    });
});
