// Booking an add-on that includes, with the plan, every feature of one running
// beside it ends that one, and the dialog the tenant confirms the booking in
// says so before they agree: each add-on that ends with what of its paid
// period is credited, what is then left to pay or goes to the account, and
// each one cancelled for later that runs on until its last day. Where the
// booking ends other add-ons by the time it is confirmed, nothing is booked
// and the dialog shows the booking as it now stands.

import { afterEach, describe, expect, test } from 'vitest';
import type { VueWrapper } from '@vue/test-utils';
import { BILLING_ERROR_CODES, ERROR_MESSAGES_DE } from '@saasicat/core';

import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { SAID, addOnsSaidIn } from './support/add-ons-of-a-switch.js';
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
    premiumPreview,
    storeAsks,
} from './support/add-ons-beside-a-booking.js';

const i18n = DEFAULT_I18N_DE;

/** The hint the server gives beside an add-on the booking ends with a credit. */
const DMS_ENDS_HINT = {
    code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING,
    message:
        'Premium includes every feature of DMS. DMS ends with this booking, and 7.5 EUR of what you paid for it is credited.',
    params: { bundleName: 'DMS', coveredBy: 'Premium', creditNet: 7.5, currency: 'EUR' },
};

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** The section over `server`, with Premium's booking asked for and its dialog open. */
async function bookingPremium(server: ReturnType<typeof aServerBesidePremium>) {
    const wrapper = await aSectionOver(server.http, mounted);
    await storeAsks(wrapper, 'buy', 'bv-premium', 'MONTHLY');
    return wrapper;
}

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
// @requirement SC-BUN-074 — A tenant reads what a booking commits to before confirming it
describe('the booking’s dialog names the add-ons the booking ends', () => {
    test('names an add-on that ends with what it credits, and what is left to pay (Example L)', async () => {
        await bookingPremium(
            aServerBesidePremium({ previews: [premiumPreview(dmsEndsBesidePremium(5, 0))] }),
        );

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.ends('DMS', '€ 7.50')],
            total: SAID.due('€ 5.00'),
        });
    });

    test('says what the credit leaves over goes to the account', async () => {
        await bookingPremium(
            aServerBesidePremium({ previews: [premiumPreview(dmsEndsBesidePremium(0, 4.5))] }),
        );

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.ends('DMS', '€ 7.50')],
            total: SAID.toAccount('€ 4.50'),
        });
    });

    test('names an add-on that ends with nothing to credit, and no sum', async () => {
        await bookingPremium(
            aServerBesidePremium({ previews: [premiumPreview(DMS_ENDS_UNCREDITED)] }),
        );

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.endsUncredited],
            total: null,
        });
    });

    test('names the last day of one cancelled for later that runs on beside it', async () => {
        await bookingPremium(
            aServerBesidePremium({ previews: [premiumPreview(DMS_OVERLAPS_PREMIUM)] }),
        );

        expect(addOnsSaidIn(panel())).toEqual({
            lines: [SAID_ON_CONFIRMING.overlaps],
            total: null,
        });
    });

    test('says the ending once, in its lines, and not again among the warnings', async () => {
        await bookingPremium(
            aServerBesidePremium({
                previews: [premiumPreview(dmsEndsBesidePremium(5, 0), [DMS_ENDS_HINT])],
            }),
        );

        expect(addOnsSaidIn(panel()).lines).toEqual([SAID_ON_CONFIRMING.ends('DMS', '€ 7.50')]);
        expect(panel()!.querySelector('.sp-bundle-preview__warnings')).toBeNull();
    });

    test('says nothing of add-ons where the booking touches none, or the server names none', async () => {
        await bookingPremium(aServerBesidePremium({ previews: [premiumPreview({})] }));

        expect(panel()!.textContent).toContain(i18n.bundlePreviewConfirmAdd);
        expect(panel()!.querySelector('.sp-addon-credits')).toBeNull();
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('the booking names the add-ons its dialog said end', () => {
    test('sends their ids, for the server to check', async () => {
        const server = aServerBesidePremium({
            previews: [premiumPreview(dmsEndsBesidePremium(5, 0))],
        });
        await bookingPremium(server);

        await clickInPanel(i18n.bundlePreviewConfirmAdd);

        expect(server.sent).toEqual([
            [
                '/subscription-bundles',
                {
                    bundleVersionId: 'bv-premium',
                    billingCycle: 'MONTHLY',
                    addOnsEnding: ['booking-dms'],
                },
            ],
        ]);
        expect(panel()).toBeNull();
    });

    test('sends none where the server named none, as a booking did before', async () => {
        const server = aServerBesidePremium({ previews: [premiumPreview({})] });
        await bookingPremium(server);

        await clickInPanel(i18n.bundlePreviewConfirmAdd);

        expect(server.sent).toEqual([
            ['/subscription-bundles', { bundleVersionId: 'bv-premium', billingCycle: 'MONTHLY' }],
        ]);
    });

    test('refused because it ends other add-ons by now, books nothing and shows the booking as it now stands', async () => {
        const now = {
            ...dmsEndsBesidePremium(0, 0),
            addOnsEnding: [endsBesidePremium('DMS', 7.5), endsBesidePremium('Calendar', 5)],
            creditToAccountNet: 0,
        };
        const server = aServerBesidePremium({
            previews: [premiumPreview(dmsEndsBesidePremium(5, 0)), premiumPreview(now)],
            refusals: [SUBSCRIPTION_CHANGED],
        });
        await bookingPremium(server);

        await clickInPanel(i18n.bundlePreviewConfirmAdd);

        expect(panel()!.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
            i18n.subscriptionChangedBeforeConfirming,
        );
        expect(panel()!.textContent).not.toContain(ERROR_MESSAGES_DE.SUBSCRIPTION_CHANGED);
        expect(addOnsSaidIn(panel())).toEqual({
            lines: [
                SAID_ON_CONFIRMING.ends('DMS', '€ 7.50'),
                SAID_ON_CONFIRMING.ends('Calendar', '€ 5.00'),
            ],
            total: SAID.due('€ 0.00'),
        });

        await clickInPanel(i18n.bundlePreviewConfirmAdd);

        expect(server.sent.map(([, body]) => body)).toEqual([
            {
                bundleVersionId: 'bv-premium',
                billingCycle: 'MONTHLY',
                addOnsEnding: ['booking-dms'],
            },
            {
                bundleVersionId: 'bv-premium',
                billingCycle: 'MONTHLY',
                addOnsEnding: ['booking-dms', 'booking-calendar'],
            },
        ]);
        expect(panel()).toBeNull();
    });
});

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('a booking confirmed', () => {
    test('reads the plan and its add-ons again, each once', async () => {
        const server = aServerBesidePremium({ previews: [premiumPreview({})] });
        const reads = countingReads(server.http);
        const wrapper = await aSectionOver(reads.http, mounted);
        await storeAsks(wrapper, 'buy', 'bv-premium', 'MONTHLY');
        reads.forget();

        await clickInPanel(i18n.bundlePreviewConfirmAdd);

        expect(server.sent).toHaveLength(1);
        expect(reads.of('/usage')).toBe(1);
        expect(reads.of('/subscription-bundles')).toBe(1);
    });
});
