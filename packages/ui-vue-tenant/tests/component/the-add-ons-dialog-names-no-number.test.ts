// "My add-ons" names an add-on and a plan by their names. What identifies them
// in the store means nothing to a tenant, and nobody can type the number of a
// version: where there is nothing to book, the dialog says that.

import { flushPromises, mount } from '@vue/test-utils';
import { SUPER_ADMIN_I18N_KEY, createSuperAdminI18n, type HttpClient } from '@saasicat/ui-vue';
import { afterEach, describe, expect, test } from 'vitest';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { aServer, confirmation, reply, seatsV1 } from './support/add-on-bookings.js';

const REPORTS = {
    bundleKey: 'REPORTS_KEY',
    label: 'Berichte',
    bundleVersionId: 'bv-r1',
    monthlyNet: 10,
    compatiblePlanKeys: ['PRO'],
};
const ARCHIVE = {
    bundleKey: 'ARCHIVE_KEY',
    label: 'Archiv',
    bundleVersionId: 'bv-a1',
    monthlyNet: null,
    compatiblePlanKeys: ['ENTERPRISE_KEY'],
};
const SEATS = {
    bundleKey: 'SEATS',
    label: 'Seats',
    bundleVersionId: 'bv-1',
    monthlyNet: 9,
    compatiblePlanKeys: [],
};

/** What an application hands over that knows an add-on by its key alone. */
const KEY_ALONE = { bundleKey: 'REPORTS_KEY' };

type PageProps = Partial<InstanceType<typeof MySubscriptionBundlesPage>['$props']>;

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** The page over `bookings`, its dialog to book an add-on opened. */
async function theDialog(
    props: PageProps,
    bookings: unknown[] = [seatsV1()],
    locale: 'de' | 'en' = 'de',
    refused?: { status: number; body: unknown },
) {
    const booked: string[] = [];
    const reads = aServer(
        () => bookings,
        '/nothing',
        () => ({ status: 404, body: null }),
    );
    const http: HttpClient = async (url, init) => {
        if (init?.method !== 'POST') return reads(url, init);
        booked.push(init.body ?? '');
        if (refused) return reply(refused.status, refused.body);
        const { label: _label, bundleKey: _key, ...booking } = seatsV1();
        return reply(200, { ...booking, id: 'sb-2', bundleVersionId: 'bv-r1' });
    };
    const wrapper = mount(MySubscriptionBundlesPage, {
        attachTo: document.body,
        global: {
            provide: { [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale, persist: false }) },
        },
        props: { billingEndpoint: '/api', http, ...props },
    });
    mounted.push(wrapper);
    await flushPromises();
    await wrapper.find('.msb-head .sp-btn').trigger('click');
    const panel = document.body.querySelector('.sp-dialog__panel');
    if (!panel) throw new Error('the dialog did not open');
    return {
        wrapper,
        booked,
        panel,
        text: () => panel.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        fields: () => [...panel.querySelectorAll('input, select')],
        options: () =>
            [...panel.querySelectorAll('option')].map((o) =>
                o.textContent?.replace(/\s+/g, ' ').trim(),
            ),
        choose: async (bundleVersionId: string) => {
            const select = panel.querySelector('select');
            if (!select) throw new Error('no add-on to choose');
            select.value = bundleVersionId;
            select.dispatchEvent(new Event('change'));
            await flushPromises();
        },
        typeTerm: async (text: string) => {
            const field = panel.querySelector('input');
            if (!field) throw new Error('no field for the minimum term');
            field.value = text;
            field.dispatchEvent(new Event('input'));
            await flushPromises();
        },
        book: async () => {
            confirmation().button(DEFAULT_I18N_DE.bundleBookAction)?.click();
            await flushPromises();
        },
    };
}

const NOTHING_TO_BOOK = 'Zurzeit sind keine weiteren Zusatzpakete verfügbar.';

// @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen
describe('the dialog of a tenant with no add-on to book, which asks for nothing', () => {
    test.each([
        ['the application hands over no list', {}],
        ['every add-on is booked already', { availableBundles: [SEATS] }],
        ['none fits the plan', { availableBundles: [ARCHIVE], currentPlanKey: 'PRO' }],
    ] satisfies Array<[string, PageProps]>)('says so where %s', async (_case, props) => {
        const dialog = await theDialog(props);

        expect(dialog.text()).toContain(NOTHING_TO_BOOK);
        expect(dialog.fields()).toEqual([]);
        expect(confirmation().button(DEFAULT_I18N_DE.bundleBookAction)).toBeUndefined();
        expect(confirmation().button(DEFAULT_I18N_DE.wizardClose)).toBeDefined();
        expect(dialog.text()).not.toMatch(/marketing catalog|availableBundles|UUID|BundleVersion/);
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('an add-on that does not fit the plan', () => {
    const props = { availableBundles: [REPORTS, ARCHIVE], currentPlanKey: 'PRO' };

    test('is counted in a sentence that names the plan', async () => {
        const dialog = await theDialog({ ...props, currentPlanName: 'Professional' });
        expect(dialog.options()).toHaveLength(2);
        expect(dialog.text()).toContain(
            'Nicht zu Ihrem Paket Professional buchbar und deshalb nicht angezeigt: 1',
        );
    });

    test('is counted beside the empty dialog too', async () => {
        const dialog = await theDialog({
            availableBundles: [ARCHIVE],
            currentPlanKey: 'PRO',
            currentPlanName: 'Professional',
        });
        expect(dialog.text()).toContain('Paket Professional buchbar');
    });

    test('is told in English with the plan’s key where the application gives no name', async () => {
        const dialog = await theDialog(props, [seatsV1()], 'en');
        expect(dialog.text()).toContain(
            'Not available with your plan PRO and therefore not shown: 1',
        );
    });

    test('is offered where the application does not say which plan the tenant is on', async () => {
        const dialog = await theDialog({ availableBundles: [REPORTS, ARCHIVE] });
        expect(dialog.options()).toHaveLength(3);
        expect(dialog.text()).not.toContain('nicht angezeigt');
    });
});

describe('an add-on is called by its name', () => {
    test('in the list to choose from, without its key', async () => {
        const dialog = await theDialog({ availableBundles: [REPORTS] });
        expect(dialog.options()[1]).toMatch(/^Berichte — /);
        expect(dialog.text()).not.toContain('REPORTS_KEY');
    });

    // The answer to a booking carries no name, so the page has to know it.
    test.each([
        ['where the application lists it for sale alone', {}],
        ['where it gives the key of the version, and no name', { 'bv-r1': KEY_ALONE }],
    ])('and booked, stands under that name, %s', async (_case, bundleLabels) => {
        const dialog = await theDialog({ availableBundles: [REPORTS], bundleLabels }, []);
        await dialog.choose('bv-r1');
        await dialog.book();

        expect(dialog.booked).toEqual([JSON.stringify({ bundleVersionId: 'bv-r1' })]);
        expect(dialog.wrapper.find('.msb-card-name').text()).toBe('Berichte');
    });

    const nameOf = async (props: PageProps, booking: unknown) =>
        (await theDialog(props, [booking])).wrapper.find('.msb-card-name').text();
    const NAMELESS = seatsV1({ label: null, bundleKey: 'SEATS' });

    test('the application’s, then the one it sells it under, then the server’s', async () => {
        const labels = { 'bv-1': { bundleKey: 'SEATS', label: 'Arbeitsplätze' } };
        const sold = [{ ...SEATS, label: 'Sitze' }];
        expect(await nameOf({ bundleLabels: labels, availableBundles: sold }, seatsV1())).toBe(
            'Arbeitsplätze',
        );
        expect(await nameOf({ availableBundles: sold }, seatsV1())).toBe('Sitze');
        expect(await nameOf({}, seatsV1())).toBe('Seats');
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('and is an add-on where nobody names it, never its key or the number of its version', async () => {
        expect(await nameOf({}, NAMELESS)).toBe('Zusatzpaket');
        expect(await nameOf({ bundleLabels: { 'bv-1': KEY_ALONE } }, NAMELESS)).toBe('Zusatzpaket');
    });

    test('and the plan by its own, where an add-on is refused beside it', async () => {
        const dialog = await theDialog(
            {
                availableBundles: [REPORTS],
                currentPlanKey: 'PRO',
                currentPlanName: 'Professional',
            },
            [],
            'de',
            {
                status: 422,
                body: {
                    code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
                    message: 'This bundle cannot be booked on the PRO plan.',
                    params: { planKey: 'PRO', allowedPlanKeys: 'ENTERPRISE_KEY' },
                },
            },
        );
        await dialog.choose('bv-r1');
        await dialog.book();

        const refusal = dialog.panel.querySelector('.msb-error')?.textContent ?? '';
        expect(refusal).toContain('Professional');
        expect(refusal).not.toContain('PRO ');
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('the price in the list to choose from', () => {
    const priced = (monthlyNet: number) => ({ availableBundles: [{ ...REPORTS, monthlyNet }] });

    test.each([
        ['de', 9.9, 'Berichte — 9,90 im Monat'],
        ['de', 1250.5, 'Berichte — 1.250,50 im Monat'],
        ['en', 9.9, 'Berichte — 9.90 / mo'],
    ] as const)('is written as %s writes %d', async (locale, monthlyNet, said) => {
        const dialog = await theDialog(priced(monthlyNet), [], locale);
        expect(dialog.options()[1]).toBe(said);
    });

    test('is written with the currency the application writes, and no other', async () => {
        const formatCurrency = (value: number): string => `CHF ${value.toFixed(2)}`;
        const dialog = await theDialog({ ...priced(9.9), formatCurrency }, []);
        expect(dialog.options()[1]).toBe('Berichte — CHF 9.90 im Monat');
    });

    test('is left out where the add-on has none a month', async () => {
        const dialog = await theDialog({ availableBundles: [ARCHIVE] }, []);
        expect(dialog.options()[1]).toBe('Archiv');
    });
});

describe('the minimum term', () => {
    test.each([
        ['is sent as it is typed', ['12'], { minimumTermMonths: 12 }],
        ['is sent as none where the tenant types a nought', ['0'], { minimumTermMonths: 0 }],
        ['is the provider’s default where it is typed and emptied', ['12', ''], {}],
    ])('%s', async (_case, typed, sent) => {
        const dialog = await theDialog({ availableBundles: [REPORTS] }, []);
        await dialog.choose('bv-r1');
        for (const text of typed) await dialog.typeTerm(text);
        await dialog.book();

        expect(dialog.booked).toEqual([JSON.stringify({ bundleVersionId: 'bv-r1', ...sent })]);
    });
});
