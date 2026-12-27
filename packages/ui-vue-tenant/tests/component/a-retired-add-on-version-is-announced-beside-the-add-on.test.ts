// The version of an add-on a tenant has booked is being retired, and both
// places that list the tenant's add-ons say so beside the add-on: when the
// booking continues on the replacement, what changes at the prices for its
// plan, and until when it may be cancelled without its minimum term. What it
// says is the notice the subscriber was told, read off the bookings the server
// answers. A booking whose reinstatement the platform refuses is told why in
// the reader's language.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { HttpClient, SubscriptionBundleShape } from '@saasicat/ui-vue';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import TenantPlanSection from '../../src/TenantPlanSection.vue';
import { DEFAULT_I18N_DE, DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import {
    aServer,
    confirmation,
    seatsV1,
    storeWith as storeKeptIn,
} from './support/add-on-bookings.js';
import { answered } from './support/server-days.js';

const side = (bundleVersionId: string, version: number, monthlyNet: number, seats: number) => ({
    bundleVersionId,
    bundleKey: 'SEATS',
    label: 'Seats',
    version,
    features: ['SEATS'],
    quotas: { seats },
    monthlyNet,
    yearlyNet: 90,
});

const RETIREMENT = answered(
    {
        kind: 'bundle-version-retired' as const,
        tenantId: 't-1',
        subscriptionId: 'sub-1',
        subscriptionBundleId: 'sb-1',
        retirementId: 'r-1',
        planKey: 'STANDARD',
        retired: side('bv-1', 1, 9, 5),
        replacement: side('bv-2', 2, 11, 10),
        changes: [],
        billingCycle: 'MONTHLY',
        effectiveAt: '2027-02-01T00:00:00.000Z',
        lastDayToCancel: '2027-01-31',
    },
    ['effectiveAt'],
);

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

const storeWith = (booked: SubscriptionBundleShape[]) => storeKeptIn(booked, mounted);

const notices = (root: ParentNode) => [...root.querySelectorAll('.sp-bundle-retired')];

const tableRows = (notice: Element) =>
    [...notice.querySelectorAll('tbody tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent?.trim()),
    );

// @requirement SC-BUN-046 — A tenant sees the retirement of an add-on's version beside the add-on
describe('a retired add-on version, in the add-on store', () => {
    test('says when the booking moves on, to which version, at what price, and until when it may go', () => {
        const wrapper = storeWith([seatsV1({ retirement: RETIREMENT })]);

        const [notice] = notices(wrapper.element);
        expect(notice, 'no notice beside the booking').toBeTruthy();
        const text = notice!.textContent ?? '';
        expect(text).toContain('Version 1 of Seats is being retired');
        expect(text).toContain('From 2027-02-01, Seats continues on version 2');
        expect(tableRows(notice!)).toEqual([
            [DEFAULT_I18N_EN.versionOfferPriceMonthly, '9.00 EUR', '11.00 EUR'],
            [DEFAULT_I18N_EN.versionOfferPriceYearly, '90.00 EUR', '90.00 EUR'],
            ['seats', '5', '10'],
        ]);
        expect(text).toContain(
            'Up to and including 2027-01-31, you may cancel Seats without its minimum term',
        );
    });

    test('sits directly after the booking it is about', () => {
        const wrapper = storeWith([
            seatsV1({ retirement: RETIREMENT }),
            seatsV1({ id: 'sb-2', bundleVersionId: 'bv-r1', label: 'Reports', retirement: null }),
        ]);

        const items = [...wrapper.element.querySelectorAll('.sp-bundle-store__booked li')];
        expect(items.map((item) => item.classList.contains('sp-bundle-store__retired'))).toEqual([
            false,
            true,
            false,
        ]);
        expect(items[0]!.textContent).toContain('Seats');
        expect(items[2]!.textContent).toContain('Reports');
    });

    test('is not shown where the version booked is not being retired', () => {
        const wrapper = storeWith([seatsV1(), seatsV1({ id: 'sb-2', retirement: null })]);

        expect(notices(wrapper.element)).toEqual([]);
    });
});

/** A server answering the tenant's bookings list with `bookings`. */
function aBookingsServer(bookings: unknown[]): HttpClient {
    return async () => ({
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => bookings,
        text: async () => JSON.stringify(bookings),
    });
}

// @requirement SC-BUN-046 — A tenant sees the retirement of an add-on's version beside the add-on
describe('a retired add-on version, on the page of the tenant’s add-ons', () => {
    test('is said on the booking it is about, in the app’s money where the app gives it', async () => {
        const wrapper = mount(MySubscriptionBundlesPage, {
            props: {
                billingEndpoint: '/api',
                http: aBookingsServer([{ ...seatsV1(), retirement: RETIREMENT }]),
                formatCurrency: (n: number) => `${n.toFixed(2)} CHF`,
            },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        const [notice] = notices(wrapper.element);
        expect(notice, 'no notice on the booking').toBeTruthy();
        expect(notice!.closest('.msb-card')).not.toBeNull();
        expect(tableRows(notice!)[0]!.slice(1)).toEqual(['9.00 CHF', '11.00 CHF']);
    });

    test('guesses no currency where the app gives no formatter', async () => {
        const wrapper = mount(MySubscriptionBundlesPage, {
            props: {
                billingEndpoint: '/api',
                http: aBookingsServer([{ ...seatsV1(), retirement: RETIREMENT }]),
            },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        const [notice] = notices(wrapper.element);
        const [, retired, replacement] = tableRows(notice!)[0]!;
        expect(retired).toMatch(/^9[.,]00$/);
        expect(replacement).toMatch(/^11[.,]00$/);
    });

    test('is not shown on a booking whose version is not being retired', async () => {
        const wrapper = mount(MySubscriptionBundlesPage, {
            props: { billingEndpoint: '/api', http: aBookingsServer([seatsV1()]) },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        expect(wrapper.element.querySelector('.msb-card')).not.toBeNull();
        expect(notices(wrapper.element)).toEqual([]);
    });
});

/** A moment `days` from now: a cancellation is reinstated only before it takes effect. */
const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/**
 * The plan section of a subscription holding a cancelled booking of Seats
 * version 1, whose reinstatement the server refuses with `refusal`.
 */
function aRefusingServer(refusal: { code: string; message: string; params: object }): HttpClient {
    return aServer(
        () => [
            seatsV1({
                canceledAt: daysFromNow(-30),
                canceledEffectiveAt: daysFromNow(30),
            }),
        ],
        '/reactivate',
        () => ({ status: 422, body: refusal }),
    );
}

/** The plan section, in German, after the tenant confirmed reinstating the booking the server refuses with `refusal`. */
async function reinstatingRefusedWith(refusal: { code: string; message: string; params: object }) {
    const wrapper = mount(TenantPlanSection, {
        attachTo: document.body,
        props: {
            http: aRefusingServer(refusal),
            formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
            formatDate: (value: string | Date) => String(value).slice(0, 10),
            i18n: DEFAULT_I18N_DE,
            showBundleStore: true,
        },
    });
    // SAFETY: `mount` types a wrapper by its component's props; the list
    // holds wrappers of any component and only ever unmounts them.
    mounted.push(wrapper as VueWrapper);
    await flushPromises();

    const reactivate = wrapper
        .findAll('button')
        .find((button) => button.text() === DEFAULT_I18N_DE.bundleReactivateAction);
    expect(reactivate, 'no reactivate button on the cancelled booking').toBeTruthy();
    await reactivate!.trigger('click');
    await flushPromises();
    const confirm = confirmation().button(DEFAULT_I18N_DE.bundleReactivateAction);
    expect(confirm, 'no confirmation').toBeTruthy();
    confirm!.click();
    await flushPromises();
    return wrapper;
}

describe('a booking the platform will not reinstate', () => {
    // @requirement SC-BUN-078 — A booking a retirement did not reach is not reinstated on the retired version
    test('is told why in the reader’s language', async () => {
        const wrapper = await reinstatingRefusedWith({
            code: 'BUNDLE_RETIREMENT_REINSTATE_REFUSED',
            message: 'Version 1 of SEATS is being retired.',
            params: {
                bundleKey: 'SEATS',
                version: 1,
                replacementVersion: 2,
                bookableFrom: '2026-11-01',
            },
        });

        expect(wrapper.text()).toContain(
            'Version 1 von SEATS wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Buchen Sie Version 2 ab dem 2026-11-01, wenn diese Buchung beendet ist.',
        );
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('is told, where the plan and add-ons already include the replacement, that they do', async () => {
        const wrapper = await reinstatingRefusedWith({
            code: 'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED',
            message: 'the server’s sentence',
            params: { bundleKey: 'SEATS', version: 1, replacementVersion: 2 },
        });

        expect(wrapper.text()).toContain(
            'Version 1 von SEATS wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Ihr Paket und Ihre Zusatzpakete enthalten schon alle Funktionen von Version 2, die sie ersetzt.',
        );
        expect(wrapper.text()).not.toContain('the server’s sentence');
    });
});

/** What switching Seats now costs: 9 a month held until 31 January, 11 from 1 February. */
const HELD = {
    priceNet: 11,
    held: { priceNet: 9, amountNet: 2, lastDay: '2027-01-31' },
    billingCycle: 'MONTHLY',
};

/** The booking of Seats version 1, told of its retirement, as the server lists it while it may switch. */
const switchable = (fields: Partial<SubscriptionBundleShape> = {}) =>
    seatsV1({ retirement: RETIREMENT, retirementSwitch: HELD, ...fields });

/** The day an instant falls on where the viewer is, written the way a German page writes it. */
function germanDay(value: string | Date): string {
    const at = new Date(value);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(at.getDate())}.${pad(at.getMonth() + 1)}.${at.getFullYear()}`;
}

/** Clicks the notice's switch, and the confirmation's. */
async function switchAndConfirm(wrapper: VueWrapper, i18n = DEFAULT_I18N_EN) {
    const button = wrapper
        .findAll('.sp-bundle-retired button')
        .find((candidate) => candidate.text() === i18n.versionRetiredSwitch);
    expect(button, 'no switch beside the notice').toBeTruthy();
    await button!.trigger('click');
    await flushPromises();
    const confirm = confirmation().button(i18n.versionRetiredSwitchConfirm);
    expect(confirm, 'no confirmation').toBeTruthy();
    confirm!.click();
    await flushPromises();
}

// @requirement SC-BUN-054 — A booking may switch to the replacement before its date, at no more than it paid
describe('the switch beside a retired add-on version', () => {
    test('says before it is taken what it holds until the day, and what it gives up', async () => {
        const wrapper = storeWith([switchable()]);

        const button = wrapper
            .findAll('.sp-bundle-retired button')
            .find((candidate) => candidate.text() === DEFAULT_I18N_EN.versionRetiredSwitch);
        await button!.trigger('click');
        await flushPromises();
        const { text } = confirmation();

        const unit = DEFAULT_I18N_EN.wizardPriceUnitMonthly;
        expect(text).toContain(
            `Seats runs on version 2 from now on. Up to and including 2027-01-31 you keep paying 9.00 EUR ${unit} for it, from 2027-02-01 11.00 EUR ${unit}.`,
        );
        expect(text).toContain(DEFAULT_I18N_EN.bundleRetiredSwitchCancelLapses);
    });

    test('names the next period where nothing is held, and switches to the version shown', async () => {
        const wrapper = storeWith([
            switchable({
                retirementSwitch: { priceNet: 8, held: null, billingCycle: 'MONTHLY' },
                currentPeriodEnd: '2026-11-01T00:00:00.000Z',
            }),
        ]);

        const button = wrapper
            .findAll('.sp-bundle-retired button')
            .find((candidate) => candidate.text() === DEFAULT_I18N_EN.versionRetiredSwitch);
        await button!.trigger('click');
        await flushPromises();
        expect(confirmation().text).toContain(
            `From its next billing period on 2026-11-01, you pay 8.00 EUR ${DEFAULT_I18N_EN.wizardPriceUnitMonthly} for it.`,
        );
        confirmation().button(DEFAULT_I18N_EN.versionRetiredSwitchConfirm)!.click();
        await flushPromises();

        expect(wrapper.emitted('switch')).toEqual([['sb-1', 'bv-2']]);
    });

    test('names the rhythm the booking is billed in now, where its notice was told in another', async () => {
        const wrapper = storeWith([
            switchable({ retirementSwitch: { ...HELD, billingCycle: 'YEARLY' } }),
        ]);

        const button = wrapper
            .findAll('.sp-bundle-retired button')
            .find((candidate) => candidate.text() === DEFAULT_I18N_EN.versionRetiredSwitch);
        await button!.trigger('click');
        await flushPromises();

        const unit = DEFAULT_I18N_EN.wizardPriceUnitYearly;
        expect(confirmation().text).toContain(
            `you keep paying 9.00 EUR ${unit} for it, from 2027-02-01 11.00 EUR ${unit}.`,
        );
    });

    test('is not offered where the booking may not switch', () => {
        const wrapper = storeWith([switchable({ retirementSwitch: null })]);

        expect(notices(wrapper.element)).toHaveLength(1);
        expect(
            wrapper
                .findAll('.sp-bundle-retired button')
                .some((candidate) => candidate.text() === DEFAULT_I18N_EN.versionRetiredSwitch),
        ).toBe(false);
    });

    test('is written from the plan section, which says it went through', async () => {
        let switched = false;
        const http = aServer(
            () => [switched ? seatsV1({ bundleVersionId: 'bv-2' }) : switchable()],
            '/sb-1/retirement/switch',
            () => {
                switched = true;
                return { status: 200, body: { heldUntilDay: '2027-01-31' } };
            },
        );
        const wrapper = mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http,
                formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
                formatDate: (value: string | Date) => String(value).slice(0, 10),
                showBundleStore: true,
            },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        await switchAndConfirm(wrapper as VueWrapper);

        expect(http.asked).toContain(
            'POST /billing/subscription-bundles/sb-1/retirement/switch {"bundleVersionId":"bv-2"}',
        );
        expect(wrapper.text()).toContain('Seats runs on version 2 now.');
        expect(notices(wrapper.element)).toEqual([]);
    });

    test('is refused in the reader’s language where the plan changes before the date', async () => {
        const wrapper = mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http: aServer(
                    () => [switchable()],
                    '/sb-1/retirement/switch',
                    () => ({
                        status: 422,
                        body: {
                            code: 'BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES',
                            message: 'Seats moves to its new version on 2027-02-01.',
                            params: { bundleName: 'Seats', date: '2027-02-01' },
                        },
                    }),
                ),
                formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
                formatDate: (value: string | Date) => String(value).slice(0, 10),
                i18n: DEFAULT_I18N_DE,
                showBundleStore: true,
            },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        await switchAndConfirm(wrapper as VueWrapper, DEFAULT_I18N_DE);

        expect(wrapper.text()).toContain(
            'Seats zieht am 2027-02-01 auf seine neue Version um, und Ihr Paket ändert sich vorher.',
        );
    });

    /** A refusal of the switch because the plan and add-ons beside it already include the replacement. */
    const COVERED = {
        status: 422,
        body: {
            code: 'BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED',
            message: 'the server’s sentence',
            params: { bundleName: 'Seats', coveredBy: 'Professional', date: '2027-02-01' },
            dayParams: ['date'],
        },
    };

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    test('is refused in the reader’s language where the plan and add-ons already include the replacement, with the day as the app writes it', async () => {
        const wrapper = mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http: aServer(
                    () => [switchable()],
                    '/sb-1/retirement/switch',
                    () => COVERED,
                ),
                formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
                formatDate: germanDay,
                i18n: DEFAULT_I18N_DE,
                showBundleStore: true,
            },
        });
        // SAFETY: as in the cases around — the list only unmounts it, and the
        // switch reads its DOM only.
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        // SAFETY: as above.
        await switchAndConfirm(wrapper as VueWrapper, DEFAULT_I18N_DE);

        expect(wrapper.text()).toContain(
            'Alle Funktionen der neuen Version von Seats sind schon in Professional enthalten; mit dem Wechsel würden Sie sie doppelt bezahlen. Sie müssen nichts tun: Am 01.02.2027 wird das neu geprüft, und Seats endet dann, statt umzuziehen, sofern Ihr Paket und Ihre anderen Zusatzpakete es weiterhin enthalten. Sie können es auch früher kündigen.',
        );
        expect(notices(wrapper.element), 'the notice, as the server still lists it').toHaveLength(
            1,
        );
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    // @requirement SC-BUN-095 — An add-on booking ends on its date where the plan already holds its next version
    test('is refused on the page of the tenant’s add-ons in its words too', async () => {
        const wrapper = mount(MySubscriptionBundlesPage, {
            attachTo: document.body,
            props: {
                billingEndpoint: '/api',
                http: aServer(
                    () => [switchable()],
                    '/sb-1/retirement/switch',
                    () => COVERED,
                ),
            },
        });
        // SAFETY: as above.
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        // SAFETY: as above.
        await switchAndConfirm(wrapper as VueWrapper);

        expect(wrapper.text()).toContain(
            'Every feature of the new version of Seats is already included in Professional, so switching to it would mean paying for them twice. You need not do anything: on 02/01/2027 this is looked at again, and Seats ends then instead of moving where your plan and your other add-ons still include it. You can cancel it sooner.',
        );
    });

    test('is written from the page of the tenant’s add-ons too', async () => {
        let switched = false;
        const http = aServer(
            () => [switched ? seatsV1({ bundleVersionId: 'bv-2' }) : switchable()],
            '/sb-1/retirement/switch',
            () => {
                switched = true;
                return { status: 200, body: { heldUntilDay: '2027-01-31' } };
            },
        );
        const wrapper = mount(MySubscriptionBundlesPage, {
            attachTo: document.body,
            props: { billingEndpoint: '/api', http },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        await switchAndConfirm(wrapper as VueWrapper);

        expect(http.asked).toContain(
            'POST /api/billing/subscription-bundles/sb-1/retirement/switch {"bundleVersionId":"bv-2"}',
        );
        expect(wrapper.text()).toContain('runs on version 2 now.');
    });
});

/** The buttons of `wrapper` by their words. */
const buttonsOf = (wrapper: VueWrapper) => wrapper.findAll('button').map((button) => button.text());

// @requirement SC-ADM-026 — The administrator changes what the tenant pays; billing needs the billing permission
describe('the add-ons, read by a user who may not change the subscription', () => {
    /** The plan section over a cancelled booking and a retired one that may switch. */
    async function aSectionReadBy(mayChange: boolean) {
        const wrapper = mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http: aServer(
                    () => [
                        seatsV1({
                            canceledAt: daysFromNow(-30),
                            canceledEffectiveAt: daysFromNow(30),
                        }),
                        switchable({ id: 'sb-2' }),
                    ],
                    '/reactivate',
                    () => ({ status: 500, body: null }),
                    { mayChange },
                ),
                formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
                formatDate: (value: string | Date) => String(value).slice(0, 10),
                showBundleStore: true,
            },
        });
        // SAFETY: `mount` types a wrapper by its component's props; the list
        // holds wrappers of any component and only ever unmounts them.
        mounted.push(wrapper as VueWrapper);
        await flushPromises();
        // SAFETY: as above — the cases read the wrapper's DOM only.
        return wrapper as VueWrapper;
    }

    test('in the plan section, offer neither reinstating nor switching, and say why', async () => {
        const wrapper = await aSectionReadBy(false);

        expect(notices(wrapper.element)).toHaveLength(1);
        expect(buttonsOf(wrapper)).not.toContain(DEFAULT_I18N_EN.bundleReactivateAction);
        expect(buttonsOf(wrapper)).not.toContain(DEFAULT_I18N_EN.versionRetiredSwitch);
        expect(buttonsOf(wrapper), 'the cancellation, which has its preview').toContain(
            DEFAULT_I18N_EN.bundleCancelAction,
        );
        expect(wrapper.text()).toContain(DEFAULT_I18N_EN.subscriptionChangesByAdministration);
    });

    test('in the plan section, read by the administrator, offer both', async () => {
        const wrapper = await aSectionReadBy(true);

        expect(buttonsOf(wrapper)).toContain(DEFAULT_I18N_EN.bundleReactivateAction);
        expect(buttonsOf(wrapper)).toContain(DEFAULT_I18N_EN.versionRetiredSwitch);
        expect(wrapper.text()).not.toContain(DEFAULT_I18N_EN.subscriptionChangesByAdministration);
    });

    /** The page of the tenant's add-ons over `bookings`, its subscription saying `subscription`. */
    async function thePageReadBy(subscription: { mayChange?: boolean }, bookings: unknown[]) {
        const wrapper = mount(MySubscriptionBundlesPage, {
            props: {
                billingEndpoint: '/api',
                http: aServer(
                    () => bookings,
                    '/none',
                    () => ({ status: 500, body: null }),
                    subscription,
                ),
            },
        });
        // SAFETY: as above.
        mounted.push(wrapper as VueWrapper);
        await flushPromises();
        // SAFETY: as above.
        return wrapper as VueWrapper;
    }

    test('on the add-ons page, offer neither booking, cancelling nor switching, and say why', async () => {
        const wrapper = await thePageReadBy({ mayChange: false }, [switchable()]);

        expect(notices(wrapper.element)).toHaveLength(1);
        for (const action of [
            DEFAULT_I18N_EN.bundleBookAction,
            DEFAULT_I18N_EN.bundleCancelAction,
            DEFAULT_I18N_EN.versionRetiredSwitch,
        ]) {
            expect(buttonsOf(wrapper), action).not.toContain(action);
        }
        expect(wrapper.text()).toContain(DEFAULT_I18N_EN.subscriptionChangesByAdministration);
    });

    test('on the add-ons page with nothing booked, say so without the way to book', async () => {
        const wrapper = await thePageReadBy({ mayChange: false }, []);

        expect(wrapper.find('.msb-empty').text()).toBe(DEFAULT_I18N_EN.myBundlesEmpty);
        expect(buttonsOf(wrapper)).not.toContain(DEFAULT_I18N_EN.bundleBookAction);
    });

    test('on the add-ons page, from a server that does not say, offer all three as before', async () => {
        const wrapper = await thePageReadBy({}, [switchable()]);

        for (const action of [
            DEFAULT_I18N_EN.bundleBookAction,
            DEFAULT_I18N_EN.bundleCancelAction,
            DEFAULT_I18N_EN.versionRetiredSwitch,
        ]) {
            expect(buttonsOf(wrapper), action).toContain(action);
        }
        expect(wrapper.text()).not.toContain(DEFAULT_I18N_EN.subscriptionChangesByAdministration);
    });
});
