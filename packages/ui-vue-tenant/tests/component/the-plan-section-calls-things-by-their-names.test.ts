// "Plan & usage" knows what a plan and an add-on are called from the catalogue
// and from the bookings, and hands those names to everything it shows. Where
// neither names an add-on, it is an add-on: the number of a version or a
// booking means nothing to a tenant.

import type { HttpClient } from '@saasicat/ui-vue';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';

import { reply, seatsV1 } from './support/add-on-bookings.js';
import {
    PREMIUM,
    aSectionOver,
    aServerBesidePremium,
    panel,
    premiumPreview,
    storeAsks,
} from './support/add-ons-beside-a-booking.js';
import { AHEAD, aRunningSubscription } from './support/running-subscription.js';

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

const aPlan = (id: string, name: string) => ({
    id,
    name,
    monthlyNet: 29,
    yearlyNet: null,
    quotas: {},
    features: [],
});

/** `http` with a catalogue selling `plans`. */
const sellingPlans =
    (http: HttpClient, plans: unknown[]): HttpClient =>
    async (url, init) =>
        url.endsWith('/plans') ? reply(200, plans) : http(url, init);

describe('the plan a change is scheduled to', () => {
    const { http } = aServerBesidePremium({});
    const scheduled: HttpClient = async (url, init) =>
        url.endsWith('/usage')
            ? reply(
                  200,
                  aRunningSubscription({
                      pendingPlan: 'BASIC',
                      pendingBillingCycle: 'MONTHLY',
                      pendingEffectiveAt: AHEAD,
                  }),
              )
            : http(url, init);
    const changeTo = async (plans: unknown[]) =>
        (await aSectionOver(sellingPlans(scheduled, plans), mounted))
            .find('.sp-plan-section__sub strong')
            .text();

    test('goes by its name, and by its key where the catalogue no longer sells it', async () => {
        expect(await changeTo([aPlan('BASIC', 'Einsteiger')])).toBe('Einsteiger');
        expect(await changeTo([])).toBe('BASIC');
    });
});

describe('what includes a feature already, in the preview of a booking', () => {
    test('goes by the name the catalogue gives the plan and the booking gives the add-on', async () => {
        const preview = {
            ...premiumPreview({}),
            redundantFeatures: [
                { featureKey: 'export', coveredBy: 'PLAN', coveredByKey: 'PRO' },
                { featureKey: 'audit', coveredBy: 'BUNDLE', coveredByKey: 'SEATS' },
            ],
        };
        const server = aServerBesidePremium({
            bookings: () => [seatsV1({ label: 'Arbeitsplätze' })],
            previews: [preview],
        });
        const wrapper = await aSectionOver(
            sellingPlans(server.http, [aPlan('PRO', 'Professional')]),
            mounted,
        );

        await storeAsks(wrapper, 'buy', PREMIUM.bundleVersionId, 'MONTHLY');

        const said = panel()?.textContent?.replace(/\s+/g, ' ') ?? '';
        expect(said).toContain('export — schon in Ihrem Paket „Professional“');
        expect(said).toContain('audit — schon im Zusatzpaket „Arbeitsplätze“');
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a booking neither the server nor the catalogue names', () => {
    const NAMELESS = seatsV1({ label: null, bundleKey: null });

    test('is an add-on in the store, not the number of its version', async () => {
        const { http } = aServerBesidePremium({ bookings: () => [NAMELESS] });
        const wrapper = await aSectionOver(http, mounted);

        const booked = wrapper.find('.sp-bundle-store__booked').text();
        expect(booked).toContain('Zusatzpaket');
        expect(booked).not.toContain(NAMELESS.bundleVersionId);
    });

    test('is an add-on in the note that its version was switched', async () => {
        const { http } = aServerBesidePremium({ bookings: () => [NAMELESS] });
        const wrapper = await aSectionOver(http, mounted);

        await storeAsks(wrapper, 'switch', NAMELESS.id, 'bv-2');
        await flushPromises();

        const note = wrapper.find('[role="status"].sp-plan-section__note').text();
        expect(note).toMatch(/^Zusatzpaket /);
        expect(note).not.toContain(NAMELESS.bundleVersionId);
    });
});
