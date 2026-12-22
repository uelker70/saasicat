// The operator joins a returning customer's subscriber into the one it had, in
// the record of the subscriber with the live tenant: finds the earlier one,
// sees both side by side with what moves and what changes, gives a reason,
// declares both one legal entity, and confirms with the second factor — and the
// record of a subscriber joined says where everything went.

// @requirement SC-ADM-027 — An operator joins a returning customer's new tenant to the subscriber it had

import { afterEach, describe, expect, test } from 'vitest';
import type {
    AdminSubscriberJoinPreview,
    AdminSubscriberJoinPreviewChanged,
    AdminSubscriberRecord,
} from '@saasicat/core';

import { AdminError } from '../../src/client/admin-error.js';
import type { SubscriberJoinInput } from '../../src/client/resources/subscribers.resource.js';
import { dialog, enterTheCode, settle, typeInto } from './support/dialog-flow.js';
import { RECORD, SUBSCRIBER, mountRecord } from './support/subscriber-record.js';

const CODE = '123456';
const JOINS = { 'subscribers.join': true, 'subscribers.correct': true };

const EARLIER = {
    ...SUBSCRIBER,
    id: 's-old',
    customerNumber: 'K-10045',
    legalName: 'Northwind Handel GmbH',
    addressLine1: 'Alte Straße 2',
    postalCode: '28195',
    city: 'Bremen',
    vatId: null,
    vatIdValidated: false,
    business: null,
};

const PREVIEW: AdminSubscriberJoinPreview = {
    from: { subscriber: SUBSCRIBER, tenants: RECORD.tenants },
    into: {
        subscriber: EARLIER,
        tenants: [
            {
                tenantId: 't-old',
                linkedAt: '2024-02-01T09:00:00.000Z',
                unlinkedAt: '2026-03-31T00:00:00.000Z',
                known: false,
                slug: null,
                name: null,
                deletedAt: null,
            },
        ],
    },
    moving: { subscriber_tenants: 1, subscription_invoices: 2, subscriber_payments: 1 },
    replaced: [
        { field: 'addressLine1', previous: 'Alte Straße 2', next: 'Hafenstraße 1' },
        { field: 'postalCode', previous: '28195', next: '20457' },
        { field: 'city', previous: 'Bremen', next: 'Hamburg' },
        { field: 'business', previous: null, next: true },
    ],
    corrected: {
        previous: { legalName: 'Northwind Handel GmbH', vatId: null },
        corrected: { legalName: 'Northwind GmbH', vatId: 'DE123456789' },
    },
    vatIdCheck: 'adopted',
    paymentMethodsOutOfUse: 1,
    paymentMethodsTakenOver: 1,
    writtenOff: [],
    writtenOffMoving: [],
    digest: 'a'.repeat(64),
};

afterEach(() => {
    document.body.innerHTML = '';
});

/** The record of the subscriber with the live tenant, every join call recorded. */
async function mountJoinable(
    record: AdminSubscriberRecord = RECORD,
    capabilities: Record<string, boolean> = JOINS,
    preview: AdminSubscriberJoinPreview | AdminError = PREVIEW,
    joinRefusals: AdminError[] = [],
) {
    const calls: unknown[][] = [];
    const mounted = await mountRecord({
        attach: true,
        capabilities,
        subscribers: {
            record: async () => record,
            history: async () => [],
            list: async (request: unknown) => {
                calls.push(['list', request]);
                return {
                    subscribers: [
                        { ...EARLIER, liveTenant: null, joinedInto: null },
                        { ...SUBSCRIBER, liveTenant: null, joinedInto: null },
                    ],
                    next: null,
                };
            },
            previewJoin: async (from: string, into: string) => {
                calls.push(['preview', from, into]);
                if (preview instanceof AdminError) throw preview;
                return preview;
            },
            join: async (from: string, input: SubscriberJoinInput, code?: string) => {
                calls.push(['join', from, input, code]);
                const refused = joinRefusals.shift();
                if (refused) throw refused;
                return {
                    joinedInto: {
                        subscriberId: 's-old',
                        customerNumber: 'K-10045',
                        legalName: 'Northwind GmbH',
                        joinedAt: '2026-11-03T09:00:00.000Z',
                        joinedBy: 'web:anna@ops.example:admin',
                        reason: input.reason,
                    },
                };
            },
        },
    });
    return { ...mounted, calls };
}

const actionOf = (wrapper: Awaited<ReturnType<typeof mountJoinable>>['wrapper']) =>
    // The icon's ligature stands before the label in the button's text.
    wrapper
        .findAll('button')
        .find((button) => button.text().endsWith('Belongs to an earlier subscriber …'));

function buttonInDialog(text: string): HTMLButtonElement {
    const button = [...(dialog().node?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (each) => each.textContent?.trim() === text,
    );
    expect(button, `no "${text}" in the dialog`).toBeTruthy();
    return button!;
}

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe("joining a returning customer's subscriber into the one it had", () => {
    test('is offered on a subscriber with a live tenant where joins are served, and nowhere else', async () => {
        const served = await mountJoinable();
        expect(actionOf(served.wrapper)).toBeTruthy();
        served.wrapper.unmount();

        const notServed = await mountJoinable(RECORD, { 'subscribers.correct': true });
        expect(actionOf(notServed.wrapper)).toBeUndefined();
        notServed.wrapper.unmount();

        const withoutTenant = await mountJoinable({
            ...RECORD,
            tenants: [{ ...RECORD.tenants[0]!, unlinkedAt: '2026-03-31T00:00:00.000Z' }],
        });
        expect(actionOf(withoutTenant.wrapper)).toBeUndefined();
    });

    test('finds the earlier subscriber, shows both with what moves and changes, and joins them as confirmed', async () => {
        const { wrapper, calls, router } = await mountJoinable();

        await actionOf(wrapper)!.trigger('click');
        await settle();
        await typeInto('Earlier subscriber', 'Northwind');
        await new Promise((resolve) => setTimeout(resolve, 350));
        await settle();
        expect(calls[0]).toEqual(['list', { query: 'Northwind', withoutLiveTenant: true }]);
        // The subscriber on screen is no candidate of its own.
        expect(dialog().node?.textContent).not.toContain('K-10001 · Northwind GmbH');
        buttonInDialog('K-10045 · Northwind Handel GmbH').click();
        await settle();

        expect(calls[1]).toEqual(['preview', 's-1', 's-old']);
        const text = dialog().node?.textContent ?? '';
        expect(text).toContain('This subscriber');
        expect(text).toContain('Earlier subscriber');
        expect(text).toContain('formerly tenant t-old');
        expect(text).toContain('Invoices2');
        expect(text).toContain(
            'Billing address: Alte Straße 2, 28195 Bremen, DE → Hafenstraße 1, 20457 Hamburg, DE',
        );
        expect(text).toContain('Acts as: not stated → Business');
        expect(text).toContain(
            'VAT ID (as a correction of the same legal entity): not stated → DE123456789',
        );
        expect(text).toContain('The check of the VAT number made for this subscriber counts');
        expect(text).toContain(
            "The earlier subscriber's payment method goes out of use; this subscriber's is used.",
        );

        // Nothing is sent before a reason and the declaration.
        expect(dialog().submit?.disabled).toBe(true);
        await typeInto('Reason', 'Returning customer, confirmed by phone');
        expect(dialog().submit?.disabled).toBe(true);
        dialog().node?.querySelector<HTMLElement>('.q-checkbox')?.click();
        await settle();
        expect(dialog().submit?.disabled).toBe(false);

        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(calls.at(-1)).toEqual([
            'join',
            's-1',
            {
                intoSubscriberId: 's-old',
                reason: 'Returning customer, confirmed by phone',
                previewDigest: PREVIEW.digest,
                keepWrittenOff: [],
            },
            CODE,
        ]);
        expect(router.currentRoute.value.path).toBe('/admin/subscribers/s-old');
    });

    test('says where this subscriber brings no payment method that none is in use afterwards', async () => {
        const { wrapper } = await mountJoinable(RECORD, JOINS, {
            ...PREVIEW,
            paymentMethodsTakenOver: 0,
        });

        await actionOf(wrapper)!.trigger('click');
        await settle();
        await typeInto('Earlier subscriber', 'Northwind');
        await new Promise((resolve) => setTimeout(resolve, 350));
        await settle();
        buttonInDialog('K-10045 · Northwind Handel GmbH').click();
        await settle();

        expect(dialog().node?.textContent).toContain(
            "The earlier subscriber's payment method goes out of use, and this subscriber brings none: none is in use until one is given.",
        );
    });

    test('a join refused while a tenant of either subscriber is being deleted says so in words', async () => {
        const { wrapper } = await mountJoinable(
            RECORD,
            JOINS,
            new AdminError({
                status: 409,
                code: 'SUBSCRIBER_JOIN_DELETION_UNDER_WAY',
                body: {
                    code: 'SUBSCRIBER_JOIN_DELETION_UNDER_WAY',
                    params: { customerNumber: 'K-10045' },
                },
                url: '/api/v1/admin/subscribers/s-1/join/preview',
                method: 'GET',
            }),
        );

        await actionOf(wrapper)?.trigger('click');
        await settle();
        await typeInto('Earlier subscriber', 'Northwind');
        await new Promise((resolve) => setTimeout(resolve, 350));
        await settle();
        buttonInDialog('K-10045 · Northwind Handel GmbH').click();
        await settle();

        const text = dialog().node?.textContent ?? '';
        expect(text).toContain(
            'A tenant of subscriber K-10045 is being deleted. The subscriber can be joined once that deletion has closed.',
        );
        expect(text).not.toContain('SUBSCRIBER_JOIN_DELETION_UNDER_WAY');
    });

    test('a record joined into another says where everything went, leads there, and takes no correction', async () => {
        const { wrapper } = await mountJoinable({
            ...RECORD,
            tenants: [],
            joins: {
                into: {
                    subscriberId: 's-old',
                    customerNumber: 'K-10045',
                    legalName: 'Northwind GmbH',
                    joinedAt: '2026-11-03T09:00:00.000Z',
                    joinedBy: 'web:anna@ops.example:admin',
                    reason: 'Returning customer',
                },
                from: [],
            },
        });

        expect(wrapper.text()).toContain(
            'Joined into K-10045 · Northwind GmbH on 11/03/2026, by web:anna@ops.example:admin: Returning customer',
        );
        expect(wrapper.text()).toContain('This record stays as it is and takes no change.');
        expect(wrapper.find('a[href="/admin/subscribers/s-old"]').exists()).toBe(true);
        expect(wrapper.text()).not.toContain('Correct identity');
        expect(actionOf(wrapper)).toBeUndefined();
    });

    test('the earlier record names the subscribers joined into it, leading to each', async () => {
        const { wrapper } = await mountJoinable({
            ...RECORD,
            joins: {
                into: null,
                from: [
                    {
                        subscriberId: 's-new',
                        customerNumber: 'K-10234',
                        legalName: 'Northwind GmbH',
                        joinedAt: '2026-11-03T09:00:00.000Z',
                        joinedBy: 'web:anna@ops.example:admin',
                        reason: 'Returning customer',
                    },
                ],
            },
        });

        expect(wrapper.text()).toContain('Joined into this one');
        expect(wrapper.text()).toContain(
            'K-10234 · Northwind GmbH on 11/03/2026, by web:anna@ops.example:admin: Returning customer',
        );
        expect(wrapper.find('a[href="/admin/subscribers/s-new"]').exists()).toBe(true);
    });
});

/** Written off in full, never kept. */
const R412 = {
    invoiceId: 'inv-412',
    number: 'R-2026-00412',
    currency: 'EUR',
    amount: 59,
    on: '2026-12-10',
    stillOwed: 0,
    keptBefore: null,
};
/** 39 written off beside 20 still owed, kept at an earlier join. */
const R413 = {
    invoiceId: 'inv-413',
    number: 'R-2026-00413',
    currency: 'EUR',
    amount: 39,
    on: '2026-11-02',
    stillOwed: 20,
    keptBefore: { reason: 'Discharge granted, AG Köln', joinedAt: '2026-09-01T10:00:00.000Z' },
};
/** Brought by this subscriber, kept at the join before. */
const R300 = {
    invoiceId: 'inv-300',
    number: 'R-2025-00300',
    currency: 'EUR',
    amount: 12,
    on: '2025-05-01',
    stillOwed: 0,
    keptBefore: { reason: 'Waived as goodwill', joinedAt: '2026-06-01T08:00:00.000Z' },
};

/** The record with the join's preview open on the earlier subscriber. */
async function previewOpen(preview: AdminSubscriberJoinPreview, joinRefusals: AdminError[] = []) {
    const mounted = await mountJoinable(RECORD, JOINS, preview, joinRefusals);
    await actionOf(mounted.wrapper)!.trigger('click');
    await settle();
    await typeInto('Earlier subscriber', 'Northwind');
    await new Promise((resolve) => setTimeout(resolve, 350));
    await settle();
    buttonInDialog('K-10045 · Northwind Handel GmbH').click();
    await settle();
    return mounted;
}

/** The group of the invoice numbered `number`, as a screen reader finds it. */
function invoiceGroup(number: string): HTMLFieldSetElement {
    const group = [...(dialog().node?.querySelectorAll('fieldset') ?? [])].find((each) =>
        each.querySelector('legend')?.textContent?.includes(number),
    );
    expect(group, `no group of invoice ${number}`).toBeTruthy();
    return group!;
}

/** The radio of `group` labelled `label`. */
function radioOf(group: HTMLElement, label: string): HTMLElement {
    const radio = [...group.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) =>
        each.textContent?.includes(label),
    );
    expect(radio, `no "${label}" in the group`).toBeTruthy();
    return radio!;
}

/** Types `value` into the reason field of `group`. */
async function reasonInto(group: HTMLElement, value: string): Promise<void> {
    const input = group.querySelector<HTMLInputElement>('.sa-field input');
    expect(input, 'the group asks for no reason').toBeTruthy();
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    await settle();
}

/** The join's own reason and declaration, as the operator gives them. */
async function giveReasonAndDeclare(): Promise<void> {
    const fields = [...(dialog().node?.querySelectorAll<HTMLElement>('.sa-field') ?? [])];
    const own = fields.filter((field) => !field.closest('fieldset')).at(-1);
    const input = own?.querySelector<HTMLTextAreaElement>('textarea');
    expect(input, "no field for the join's reason").toBeTruthy();
    input!.value = 'Returning customer, confirmed by phone';
    input!.dispatchEvent(new Event('input'));
    dialog().node?.querySelector<HTMLElement>('.sa-dialog .q-checkbox:not(fieldset *)')?.click();
    await settle();
}

const sentInput = (calls: unknown[][]) =>
    // SAFETY: the stand-in records a join as ['join', subscriber, input, code].
    calls.at(-1)?.[2] as SubscriberJoinInput;

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('a join names what was written off, and the operator may keep an invoice written off', () => {
    test('names no invoice written off where there is none', async () => {
        await previewOpen(PREVIEW);

        expect(dialog().node?.textContent).not.toContain('Invoices written off');
        expect(dialog().node?.querySelector('fieldset')).toBeNull();
    });

    test('one invoice is owed again by default, named with its amount and day, and the join keeps nothing', async () => {
        const { calls } = await previewOpen({ ...PREVIEW, writtenOff: [R412] });

        const group = invoiceGroup('R-2026-00412');
        expect(group.querySelector('legend')?.textContent?.trim()).toBe(
            'Invoice R-2026-00412: €59 written off on 12/10/2026',
        );
        expect(dialog().node?.textContent).toContain(
            'With the join, each of these invoices is owed again',
        );
        expect(radioOf(group, 'Is owed again').getAttribute('aria-checked')).toBe('true');
        expect(radioOf(group, 'Keep written off').getAttribute('aria-checked')).toBe('false');
        expect(group.querySelector('.sa-field input')).toBeNull();

        await giveReasonAndDeclare();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(sentInput(calls).keepWrittenOff).toEqual([]);
    });

    test('keeping one written off asks for its reason at the field, and sends it', async () => {
        const { calls } = await previewOpen({ ...PREVIEW, writtenOff: [R412, R413] });
        await giveReasonAndDeclare();
        // An invoice kept at an earlier join comes kept, with its reason: the
        // form can be sent as it is.
        expect(dialog().submit?.disabled).toBe(false);

        const group = invoiceGroup('R-2026-00412');
        radioOf(group, 'Keep written off').click();
        await settle();

        const input = group.querySelector<HTMLInputElement>('.sa-field input');
        const error = group.querySelector('[role="alert"]');
        expect(error?.textContent).toBe('Give a reason to keep the invoice written off.');
        expect(input?.getAttribute('aria-describedby')).toBe(error?.id);
        expect(input?.getAttribute('aria-invalid')).toBe('true');
        expect(dialog().submit?.disabled).toBe(true);

        await reasonInto(group, '  Settled in court  ');
        expect(group.querySelector('[role="alert"]')).toBeNull();
        expect(dialog().submit?.disabled).toBe(false);

        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(sentInput(calls).keepWrittenOff).toEqual([
            { invoiceId: 'inv-412', reason: 'Settled in court' },
            { invoiceId: 'inv-413', reason: 'Discharge granted, AG Köln' },
        ]);
    });

    test('one an earlier join kept comes kept, with the reason and the day of then, and what it owes beside it', async () => {
        const { calls } = await previewOpen({ ...PREVIEW, writtenOff: [R413] });

        const group = invoiceGroup('R-2026-00413');
        expect(group.textContent).toContain('Owed beside it, in any case: €20');
        expect(group.textContent).toContain(
            'Kept written off at the join on 09/01/2026: Discharge granted, AG Köln',
        );
        expect(radioOf(group, 'Keep written off').getAttribute('aria-checked')).toBe('true');
        expect(group.querySelector<HTMLInputElement>('.sa-field input')?.value).toBe(
            'Discharge granted, AG Köln',
        );

        // The operator decides anew: owed again after all.
        radioOf(group, 'Is owed again').click();
        await settle();
        await giveReasonAndDeclare();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(sentInput(calls).keepWrittenOff).toEqual([]);
    });

    test('what this subscriber brings kept written off is only named', async () => {
        await previewOpen({ ...PREVIEW, writtenOffMoving: [R300] });

        const text = dialog().node?.textContent ?? '';
        expect(text).toContain('Staying written off, and moving with the rest');
        expect(text).toContain('Invoice R-2025-00300: €12 written off on 05/01/2025');
        expect(text).toContain('Kept written off at the join on 06/01/2026: Waived as goodwill');
        expect(text).not.toContain('Invoices written off');
        expect(dialog().node?.querySelector('fieldset')).toBeNull();
    });

    test('each invoice is a group of its own, named for a screen reader', async () => {
        await previewOpen({ ...PREVIEW, writtenOff: [R412, R413] });

        const groups = [...(dialog().node?.querySelectorAll('[role="radiogroup"]') ?? [])];
        expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
            'What happens to invoice R-2026-00412',
            'What happens to invoice R-2026-00413',
        ]);
        const section = dialog().node?.querySelector('section[aria-labelledby]:has(fieldset)');
        const heading =
            section && document.getElementById(section.getAttribute('aria-labelledby')!);
        expect(heading?.textContent).toBe('Invoices written off');
    });

    test('a preview that changed before the join is shown anew, keeping what was chosen, and the join goes with its digest and is made', async () => {
        const changed = {
            ...PREVIEW,
            writtenOff: [R412, { ...R412, invoiceId: 'inv-414', number: 'R-2026-00414' }],
            digest: 'b'.repeat(64),
        };
        const body: AdminSubscriberJoinPreviewChanged = {
            code: 'SUBSCRIBER_JOIN_PREVIEW_CHANGED',
            message: 'What the join would do changed since it was shown.',
            preview: changed,
        };
        // R-2026-00413 was paid since, and R-2026-00414 written off.
        const { calls, router } = await previewOpen({ ...PREVIEW, writtenOff: [R412, R413] }, [
            new AdminError({
                status: 409,
                code: body.code,
                body,
                url: '/api/v1/admin/subscribers/s-1/join',
                method: 'POST',
            }),
        ]);
        const first = invoiceGroup('R-2026-00412');
        radioOf(first, 'Keep written off').click();
        await settle();
        await reasonInto(first, 'Settled in court');
        await giveReasonAndDeclare();

        dialog().submit?.click();
        await enterTheCode(CODE);

        const text = dialog().node?.textContent ?? '';
        expect(text).toContain(
            'Something changed since the preview, such as an invoice written off.',
        );
        expect(text).not.toContain('SUBSCRIBER_JOIN_PREVIEW_CHANGED');
        expect(text).not.toContain('R-2026-00413');
        const kept = invoiceGroup('R-2026-00412');
        expect(radioOf(kept, 'Keep written off').getAttribute('aria-checked')).toBe('true');
        expect(kept.querySelector<HTMLInputElement>('.sa-field input')?.value).toBe(
            'Settled in court',
        );
        expect(
            radioOf(invoiceGroup('R-2026-00414'), 'Is owed again').getAttribute('aria-checked'),
        ).toBe('true');

        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(sentInput(calls)).toMatchObject({
            previewDigest: changed.digest,
            keepWrittenOff: [{ invoiceId: 'inv-412', reason: 'Settled in court' }],
        });
        expect(router.currentRoute.value.path).toBe('/admin/subscribers/s-old');
    });
});
