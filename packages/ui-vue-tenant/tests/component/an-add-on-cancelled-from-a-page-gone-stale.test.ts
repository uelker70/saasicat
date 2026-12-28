// An add-on cancelled on the page of the plan while its next month is opened —
// by a change of plan in another tab, or by the renewal — is not ended on the
// day the dialog named: nothing is written, and the dialog asks for the day
// again, says why, and ends the add-on on that one once the tenant confirms it.

import { afterEach, expect, test } from 'vitest';
import type { BundleCancelPreviewShape, HttpClient } from '@saasicat/ui-vue';

import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { reply } from './support/add-on-bookings.js';
import {
    SUBSCRIPTION_CHANGED,
    aSectionOver,
    aServerBesidePremium,
    clickInPanel,
    panel,
    storeAsks,
} from './support/add-ons-beside-a-booking.js';
import { answered } from './support/server-days.js';

const BOOKING = 'booking-dms';
const { bundlePreviewConfirmCancel: CONFIRM, subscriptionChangedBeforeConfirming: CHANGED } =
    DEFAULT_I18N_DE;

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** The preview of ending DMS, on `effectiveAt`, a midnight in Berlin. */
const endingOn = (effectiveAt: string): BundleCancelPreviewShape =>
    answered(
        {
            action: 'cancel' as const,
            subscriptionBundleId: BOOKING,
            bundle: {
                bundleVersionId: 'bv-dms',
                bundleKey: 'DMS',
                label: 'DMS',
                features: ['DMS'],
                quotas: {},
            },
            billingCycle: 'MONTHLY',
            effectiveAt,
            nextPeriodSavingsNet: 15,
            blockers: [],
            warnings: [],
        },
        ['effectiveAt'],
    );

// @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
// @requirement SC-BUN-105 — An add-on ends on the day its page showed, or the tenant is asked again
// @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
test('refused because the add-on went on to its next month: the dialog names the new day, and confirming it ends the add-on', async () => {
    const previews = [endingOn('2026-11-30T23:00:00.000Z'), endingOn('2026-12-31T23:00:00.000Z')];
    const answers = [SUBSCRIPTION_CHANGED, { status: 200, body: {} }];
    const confirmed: unknown[] = [];
    const rest = aServerBesidePremium({}).http;
    const http: HttpClient = async (url, init) => {
        if (url.endsWith('/subscription-bundles/preview')) return reply(200, previews.shift());
        if (init?.method !== 'DELETE') return rest(url, init);
        confirmed.push(JSON.parse(String(init.body)));
        const { status, body } = answers.shift() ?? { status: 500, body: null };
        return reply(status, body);
    };
    const wrapper = await aSectionOver(http, mounted);
    await storeAsks(wrapper, 'cancel', BOOKING);
    expect(panel()?.textContent).toContain('2026-11-30');
    expect(panel()?.textContent).not.toContain(CHANGED);

    await clickInPanel(CONFIRM);

    expect(panel()?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(CHANGED);
    expect(panel()?.textContent).toContain('2026-12-31');
    expect(panel()?.textContent).not.toContain('2026-11-30');

    await clickInPanel(CONFIRM);

    // Each confirmation says which day it was asked for.
    expect(confirmed).toEqual([
        { expectedEffectiveAt: '2026-11-30T23:00:00.000Z' },
        { expectedEffectiveAt: '2026-12-31T23:00:00.000Z' },
    ]);
    expect(panel()).toBeNull();
});
