// Undoing the cancellation of an add-on that includes, with the plan, every
// feature of one running beside it ends that one, and the question the tenant
// confirms it in says so first: each add-on that ends with what of its paid
// period is credited — nothing is charged again, so the credit goes to the
// account — and each one cancelled for later that runs on until its last day.
// The tenant booked nothing, so nothing here speaks of a booking. Where the
// add-ons it ends moved by the time it is confirmed, nothing is undone and the
// question shows what undoing it does now.

import { afterEach, describe, expect, test } from 'vitest';
import type { VueWrapper } from '@vue/test-utils';
import type { AddOnsOfAChangeView } from '@saasicat/core';
import type { AddOnsOfAChangeShape } from '@saasicat/ui-vue';

import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { seatsV1 } from './support/add-on-bookings.js';
import { NO_ADD_ONS, SAID, addOnsSaidIn } from './support/add-ons-of-a-switch.js';
import {
    DMS_ENDS_UNCREDITED,
    DMS_OVERLAPS_PREMIUM,
    SAID_ON_CONFIRMING,
    SUBSCRIPTION_CHANGED,
    aSectionOver,
    aServerBesidePremium,
    clickInPanel,
    countingReads,
    dmsEndsBesidePremium,
    endsBesidePremium,
    panel,
    storeAsks,
} from './support/add-ons-beside-a-booking.js';
import { AHEAD } from './support/running-subscription.js';

const i18n = DEFAULT_I18N_DE;

/** Premium, cancelled for a day to come, with what undoing that does now. */
const cancelledPremium = (reactivation: AddOnsOfAChangeShape | null) =>
    seatsV1({
        id: 'sb-premium',
        bundleVersionId: 'bv-premium',
        bundleKey: 'PREMIUM',
        label: 'Premium',
        canceledAt: '2026-11-01T00:00:00.000Z',
        canceledEffectiveAt: AHEAD,
        reactivation,
    });

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** The section over `server`, with the undoing of Premium's cancellation asked. */
async function undoingPremiumsCancellation(server: ReturnType<typeof aServerBesidePremium>) {
    const wrapper = await aSectionOver(server.http, mounted);
    await storeAsks(wrapper, 'reactivate', 'sb-premium');
    return wrapper;
}

/** A server listing Premium cancelled, undoing which does `reactivation`. */
const aServerUndoing = (reactivation: AddOnsOfAChangeView | null) =>
    aServerBesidePremium({ bookings: () => [cancelledPremium(reactivation)] });

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('the question before undoing a cancellation names the add-ons it ends', () => {
    test('names an add-on that ends with what it credits, all of it to the account, and never a booking', async () => {
        await undoingPremiumsCancellation(aServerUndoing(dmsEndsBesidePremium(0, 7.5)));

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.ends('DMS', '€ 7.50')],
            total: SAID.toAccount('€ 7.50'),
        });
        expect(panel()!.textContent).toContain(i18n.bundleReactivateConfirmBody);
        expect(panel()!.textContent).not.toContain('Buchung');
    });

    test('names an add-on that ends with nothing to credit, and no sum', async () => {
        await undoingPremiumsCancellation(aServerUndoing(DMS_ENDS_UNCREDITED));

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.endsUncredited],
            total: null,
        });
    });

    test('names the last day of one cancelled for later that runs on beside it', async () => {
        await undoingPremiumsCancellation(aServerUndoing(DMS_OVERLAPS_PREMIUM));

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.overlaps],
            total: null,
        });
    });

    test('says nothing of add-ons where undoing it touches none', async () => {
        await undoingPremiumsCancellation(aServerUndoing(NO_ADD_ONS));

        expect(panel()!.textContent).toContain(i18n.bundleReactivateConfirmBody);
        expect(panel()!.querySelector('.sp-addon-credits')).toBeNull();
    });

    test('asks as it did where the server names nothing beside it', async () => {
        const server = aServerUndoing(null);
        await undoingPremiumsCancellation(server);

        expect(panel()!.textContent).toContain(i18n.bundleReactivateConfirmBody);
        expect(panel()!.querySelector('.sp-addon-credits')).toBeNull();

        await clickInPanel(i18n.bundleReactivateAction);

        expect(server.sent).toEqual([['/subscription-bundles/sb-premium/reactivate', {}]]);
        expect(panel()).toBeNull();
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('undoing a cancellation names the add-ons its question said end', () => {
    test('sends their ids, for the server to check, also where it said none', async () => {
        const ending = aServerUndoing(dmsEndsBesidePremium(0, 7.5));
        await undoingPremiumsCancellation(ending);
        await clickInPanel(i18n.bundleReactivateAction);
        const none = aServerUndoing(NO_ADD_ONS);
        await undoingPremiumsCancellation(none);
        await clickInPanel(i18n.bundleReactivateAction);

        expect(ending.sent).toEqual([
            ['/subscription-bundles/sb-premium/reactivate', { addOnsEnding: ['booking-dms'] }],
        ]);
        expect(none.sent).toEqual([
            ['/subscription-bundles/sb-premium/reactivate', { addOnsEnding: [] }],
        ]);
    });

    test('refused because it ends other add-ons by now, undoes nothing and asks again with what it ends now', async () => {
        let reactivation: AddOnsOfAChangeView = dmsEndsBesidePremium(0, 7.5);
        const server = aServerBesidePremium({
            bookings: () => [cancelledPremium(reactivation)],
            refusals: [SUBSCRIPTION_CHANGED],
        });
        await undoingPremiumsCancellation(server);
        reactivation = {
            ...reactivation,
            addOnsEnding: [endsBesidePremium('DMS', 7.5), endsBesidePremium('Calendar', 5)],
            creditToAccountNet: 12.5,
        };

        await clickInPanel(i18n.bundleReactivateAction);

        expect(panel()!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
            i18n.subscriptionChangedBeforeConfirming,
        );
        expect(addOnsSaidIn(panel())).toEqual({
            lines: [
                SAID_ON_CONFIRMING.ends('DMS', '€ 7.50'),
                SAID_ON_CONFIRMING.ends('Calendar', '€ 5.00'),
            ],
            total: SAID.toAccount('€ 12.50'),
        });

        await clickInPanel(i18n.bundleReactivateAction);

        expect(server.sent.map(([, body]) => body)).toEqual([
            { addOnsEnding: ['booking-dms'] },
            { addOnsEnding: ['booking-dms', 'booking-calendar'] },
        ]);
        expect(panel()).toBeNull();
    });
});

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('a cancellation of an add-on undone', () => {
    test('reads the plan and its add-ons again, each once', async () => {
        const server = aServerUndoing(null);
        const reads = countingReads(server.http);
        const wrapper = await aSectionOver(reads.http, mounted);
        await storeAsks(wrapper, 'reactivate', 'sb-premium');
        reads.forget();

        await clickInPanel(i18n.bundleReactivateAction);

        expect(server.sent).toHaveLength(1);
        expect(reads.of('/usage')).toBe(1);
        expect(reads.of('/subscription-bundles')).toBe(1);
    });
});
