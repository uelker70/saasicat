// The subscriber's record lists beside each invoice what of it was written off
// and taken back, and writes off what an invoice still owes once no tenant of
// the subscriber lives: the amount it is confirmed against, what holds
// afterwards, the credit still held open and the reason, behind the second
// factor. The record is read again after every answer; a refusal shows what the
// invoice owes since, and the next confirmation is made against that, or none is
// offered where nothing is left to write off.
//
// Mounted through a router, the way an app mounts the page, against a stubbed
// registry: the test says what the server answers and reads what the operator
// is shown and what is sent.

import { afterEach, describe, expect, test } from 'vitest';
import {
    INVOICE_ERROR_CODES,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    PAYMENT_ERROR_CODES,
    type AdminSubscriberInvoice,
} from '@saasicat/core';

import { AdminError } from '../../src/client/admin-error.js';
import { dialog, enterTheCode, fieldOf, settle, typeInto } from './support/dialog-flow.js';
import { RECORD, mountRecord } from './support/subscriber-record.js';

const CODE = '123456';
const REASON = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';

const invoice = (number: string, overrides: Partial<AdminSubscriberInvoice> = {}) => ({
    id: `invoice-${number.slice(-3)}`,
    number,
    issuedAt: '2026-11-01T05:15:00.000Z',
    dueDate: '2026-11-15',
    totalGross: 59,
    currency: 'EUR',
    owed: 0,
    writeOffs: [],
    paymentLinks: [],
    paymentPages: [],
    correction: null,
    cancelledBy: null,
    replacedBy: null,
    payment: null,
    testOperation: false,
    documentArchived: true,
    ...overrides,
});

const writtenOff = (id: string, amount: number, day: string) => ({
    id,
    kind: 'WRITE_OFF' as const,
    amount,
    day,
    reason: REASON,
    occasion: null,
});

/**
 * One invoice that owes 39.00 of its 59.00; one written off in full; and one
 * written off in full whose 20.00 the gateway brought afterwards, which owes
 * less than nothing until what was written off is taken back.
 */
const PAYMENTS = {
    invoices: [
        invoice('R-2026-00412', {
            owed: 39,
            payment: { kind: 'open', owed: 39, overdue: true },
        }),
        invoice('R-2026-00411', {
            writeOffs: [writtenOff('wo-1', 59, '2026-12-10')],
            payment: { kind: 'written-off', on: '2026-12-10', amount: 59 },
        }),
        invoice('R-2026-00410', {
            owed: -20,
            writeOffs: [writtenOff('wo-2', 59, '2026-12-10')],
            payment: { kind: 'written-off', on: '2026-12-10', amount: 59 },
        }),
    ],
    openCases: [],
};

/** The subscriber's tenant, deleted on 30 November: no tenant of it lives. */
const FORMER_CUSTOMER = {
    ...RECORD,
    tenants: RECORD.tenants.map((tenant) => ({
        ...tenant,
        unlinkedAt: '2026-11-30T09:00:00.000Z',
        deletedAt: '2026-11-30T09:00:00.000Z',
    })),
};

const WRITTEN = {
    invoiceId: 'invoice-412',
    number: 'R-2026-00412',
    entry: writtenOff('wo-3', 39, '2026-12-21'),
    withdrawnCollections: 0,
};

const WRITING_OFF = {
    'payments.read': true,
    'invoices.write-off': true,
    'credits.read': true,
};

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

type Call = [string, ...unknown[]];
type Payments = { invoices: ReturnType<typeof invoice>[]; openCases: never[] };

async function mountPage({
    capabilities = WRITING_OFF,
    record = FORMER_CUSTOMER,
    payments = PAYMENTS,
    readsAgain = payments,
    failsToRead = () => false,
    writeOffWith,
}: {
    capabilities?: Record<string, boolean>;
    record?: typeof RECORD | typeof FORMER_CUSTOMER;
    payments?: Payments;
    /** What the payments read from the second time on. */
    readsAgain?: Payments;
    /** Whether reading `what` fails, at its `time`th time. */
    failsToRead?: (what: 'record' | 'payments' | 'credits', time: number) => boolean;
    writeOffWith?: () => unknown;
} = {}) {
    const calls: Call[] = [];
    const notices: Array<[string, string]> = [];
    const times = { record: 0, payments: 0, credits: 0 };
    const reading = (what: keyof typeof times) => {
        times[what] += 1;
        if (failsToRead(what, times[what])) throw new AdminError({ status: 503 });
    };
    const page = await mountRecord({
        capabilities,
        attach: true,
        notices,
        subscribers: {
            record: async () => {
                reading('record');
                return record;
            },
            payments: async (...args: unknown[]) => {
                const isFirst = calls.every(([what]) => what !== 'payments');
                calls.push(['payments', ...args]);
                reading('payments');
                return isFirst ? payments : readsAgain;
            },
            credits: async () => {
                reading('credits');
                return {
                    credits: [
                        {
                            id: 'credit-1',
                            amount: 11,
                            currency: 'EUR',
                            origin: { kind: 'invoice', invoiceNumber: null },
                            createdAt: '2026-11-20T09:00:00.000Z',
                            open: 11,
                            entries: [],
                        },
                    ],
                    timeZone: 'Europe/Berlin',
                };
            },
            writeOffInvoice: async (...args: unknown[]) => {
                calls.push(['write-off', ...args]);
                return writeOffWith ? writeOffWith() : WRITTEN;
            },
        },
    });
    mounted.push(page.wrapper);
    await settle();
    return { ...page, calls, notices };
}

type Mounted = Awaited<ReturnType<typeof mountPage>>['wrapper'];

/** The rows of the invoice table: number, what it owes, its payment, and whether it offers a write-off. */
function invoiceRows(wrapper: Mounted): [string, string, string, boolean][] {
    const section = wrapper
        .findAll('section')
        .find((element) => element.find('h2').exists() && element.find('h2').text() === 'Payments');
    const table = section?.findAll('.sa-table')[0];
    expect(table, 'no invoice table').toBeTruthy();
    return (table?.findAll('tbody tr') ?? []).map((row) => {
        const cells = row.findAll('td').map((cell) => cell.text());
        return [
            cells[0] ?? '',
            cells[5] ?? '',
            cells[6] ?? '',
            row.find('button[aria-label^="Write off invoice"]').exists(),
        ];
    });
}

/** The write-off button at the invoice numbered `number`. */
function writeOffAt(wrapper: Mounted, number: string) {
    const button = wrapper.find(`button[aria-label="Write off invoice ${number}"]`);
    expect(button.exists(), `no write-off at ${number}`).toBe(true);
    return button;
}

/** The dialog's confirming button. */
function confirmButton(): HTMLButtonElement {
    const button = dialog().submit;
    if (!button) throw new Error('no confirming button');
    return button;
}

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('the invoices in the record of a former customer', () => {
    test('list beside each what was written off and why, and offer a write-off only where something is owed', async () => {
        const { wrapper } = await mountPage();

        expect(invoiceRows(wrapper)).toEqual([
            ['R-2026-00412', '€39', 'Overdue: €39 of €59', true],
            ['R-2026-00411', '€0', `€59 written off on 2026-12-10: ${REASON}`, false],
            ['R-2026-00410', '-€20', `€59 written off on 2026-12-10: ${REASON}`, false],
        ]);
    });

    test('list each entry beside an invoice written off by more than one', async () => {
        const second = {
            ...writtenOff('wo-4', 20, '2026-12-22'),
            reason: 'The bank took the 20.00 back.',
        };
        const { wrapper } = await mountPage({
            payments: {
                invoices: [
                    invoice('R-2026-00412', {
                        writeOffs: [writtenOff('wo-1', 39, '2026-12-10'), second],
                        payment: { kind: 'written-off', on: '2026-12-22', amount: 59 },
                    }),
                ],
                openCases: [],
            },
        });

        expect(invoiceRows(wrapper)[0]?.[2]).toContain('€59 written off on 2026-12-22');
        expect(
            wrapper
                .findAll('ul[aria-label="Entries of invoice R-2026-00412"] li')
                .map((entry) => entry.text()),
        ).toEqual([
            `€39 written off on 2026-12-10: ${REASON}`,
            '€20 written off on 2026-12-22: The bank took the 20.00 back.',
        ]);
    });

    test('offer no cancellation of an invoice of which something stands written off', async () => {
        const { wrapper } = await mountPage({
            capabilities: { ...WRITING_OFF, 'invoices.cancel': true },
        });

        const cancelled = (number: string) =>
            wrapper.find(`button[aria-label="Cancel invoice ${number}"]`).exists();
        expect(['R-2026-00412', 'R-2026-00411', 'R-2026-00410'].map(cancelled)).toEqual([
            true,
            false,
            false,
        ]);
    });

    // @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
    test('offer no write-off while a tenant of the subscriber lives', async () => {
        const { wrapper } = await mountPage({ record: RECORD });

        expect(invoiceRows(wrapper).some(([, , , offered]) => offered)).toBe(false);
    });

    // @requirement SC-ADM-015 — The administration only offers what the application actually has
    test('offer no write-off where the platform does not serve it', async () => {
        const { wrapper } = await mountPage({
            capabilities: { 'payments.read': true, 'credits.read': true },
        });

        expect(invoiceRows(wrapper).some(([, , , offered]) => offered)).toBe(false);
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
// @requirement SC-UI-009 — A destructive action says what it will destroy, by name
describe('an invoice written off from the subscriber’s record', () => {
    test('names the invoice, the amount, what holds afterwards and the credit held open, and asks for a reason first', async () => {
        const { wrapper, calls } = await mountPage();

        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();

        const shown = dialog().node?.textContent ?? '';
        for (const text of [
            'Write off invoice R-2026-00412',
            'To write off€39',
            'The amount is no longer collected',
            'Open credit€11. Writing off does not offset it',
            'If the invoice is wrong, cancel it instead of writing it off',
            'write no personal data beyond what is needed',
        ]) {
            expect(shown).toContain(text);
        }
        expect(fieldOf('Reason').getAttribute('maxlength')).toBe(
            String(INVOICE_WRITE_OFF_REASON_MAX_LENGTH),
        );
        expect(confirmButton().disabled).toBe(true);
        await typeInto('Reason', '   ');
        expect(confirmButton().disabled).toBe(true);
        expect(calls.filter(([what]) => what === 'write-off')).toEqual([]);
    });

    test('gives its reason an accessible name and description', async () => {
        const { wrapper } = await mountPage();
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();

        const input = fieldOf('Reason');
        const named = input.getAttribute('aria-labelledby') ?? input.id;
        const described = input.getAttribute('aria-describedby') ?? '';

        expect(named).not.toBe('');
        expect(document.getElementById(described)?.textContent).toContain('One line.');
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('is confirmed behind the second factor against the amount shown, announced, and the invoices read again', async () => {
        const { wrapper, calls, notices } = await mountPage();
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();
        await typeInto('Reason', ` ${REASON} `);

        confirmButton().click();
        await enterTheCode(CODE);

        expect(calls.filter(([what]) => what === 'write-off')).toEqual([
            ['write-off', 'invoice-412', { reason: REASON, shownOwed: 39 }, CODE],
        ]);
        expect(notices).toEqual([['positive', '€39 of invoice R-2026-00412 written off.']]);
        expect(calls.filter(([what]) => what === 'payments')).toHaveLength(2);
        expect(document.querySelector('.sa-dialog')).toBeNull();
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('refused because the amount moved, says so, shows what it owes now and confirms against that', async () => {
        let refusals = 1;
        const { wrapper, calls } = await mountPage({
            readsAgain: { ...PAYMENTS, invoices: [invoice('R-2026-00412', { owed: 19 })] },
            writeOffWith: () => {
                if (refusals-- > 0) {
                    throw new AdminError({
                        status: 409,
                        code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
                        body: {
                            params: { number: 'R-2026-00412', owed: 19, currency: 'EUR' },
                            moneyParams: ['owed'],
                        },
                    });
                }
                return WRITTEN;
            },
        });
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();
        await typeInto('Reason', REASON);

        confirmButton().click();
        await enterTheCode(CODE);

        const shown = dialog().node?.textContent ?? '';
        expect(shown).toContain('Invoice R-2026-00412 owes €19 now, not what was shown.');
        expect(shown).toContain('To write off€19');

        confirmButton().click();
        await enterTheCode(CODE);

        expect(calls.filter(([what]) => what === 'write-off').map((call) => call[2])).toEqual([
            { reason: REASON, shownOwed: 39 },
            { reason: REASON, shownOwed: 19 },
        ]);
        expect(document.querySelector('.sa-dialog')).toBeNull();
    });

    for (const [what, status, code, said] of [
        [
            'because a payment was found',
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
            'Invoice R-2026-00412 owes nothing that is still pursued',
        ],
        [
            'because the gateway did not answer, a payment recorded before',
            502,
            PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED,
            'The payment provider did not answer as expected.',
        ],
    ] satisfies [string, number, string, string][]) {
        // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
        // @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
        test(`refused ${what}: the record shows the payment, and the dialog offers nothing to confirm`, async () => {
            const { wrapper, calls } = await mountPage({
                readsAgain: {
                    invoices: [
                        invoice('R-2026-00412', { payment: { kind: 'paid', on: '2026-12-22' } }),
                    ],
                    openCases: [],
                },
                writeOffWith: () => {
                    throw new AdminError({
                        status,
                        code,
                        body: { code, params: { number: 'R-2026-00412' } },
                    });
                },
            });
            await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
            await settle();
            await typeInto('Reason', REASON);

            confirmButton().click();
            await enterTheCode(CODE);

            const shown = dialog().node?.textContent ?? '';
            expect(shown).toContain(said);
            expect(shown).toContain('To write off€0');
            expect(shown).toContain('This invoice cannot be written off now');
            expect(confirmButton().disabled).toBe(true);
            expect(invoiceRows(wrapper)).toEqual([
                ['R-2026-00412', '€0', 'Paid on 2026-12-22', false],
            ]);
            expect(calls.filter(([asked]) => asked === 'payments')).toHaveLength(2);
            expect(calls.filter(([asked]) => asked === 'write-off')).toHaveLength(1);

            dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
            await new Promise((resolve) => setTimeout(resolve, 700));

            expect(document.querySelector('.sa-dialog')).toBeNull();
            expect(document.activeElement).toBe(wrapper.get('#sa-subscriber-invoices').element);
        });
    }

    const NOT_READ_AGAIN =
        'The record could not be read again in full. You see what was read last.';

    // @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen
    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('without an answer, and the record out of reach too: the dialog keeps its sentence, its reason and the last amount, and follows once it is read', async () => {
        let isOffline = true;
        const { wrapper, calls } = await mountPage({
            readsAgain: { ...PAYMENTS, invoices: [invoice('R-2026-00412', { owed: 19 })] },
            failsToRead: (_what, time) => time > 1 && isOffline,
            writeOffWith: () => {
                if (isOffline) throw new AdminError({ status: 503 });
                return WRITTEN;
            },
        });
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();
        await typeInto('Reason', REASON);

        confirmButton().click();
        await enterTheCode(CODE);

        const text = () => dialog().node?.textContent ?? '';
        expect(text()).toContain(NOT_READ_AGAIN);
        expect(text()).toContain('To write off€39');
        expect(text()).toContain('Open credit€11.');
        expect(dialog().node?.querySelector('.sa-dialog__footer .sa-banner')).toBeTruthy();
        expect(fieldOf('Reason').value).toBe(REASON);
        expect(wrapper.find('h1').text()).toContain('Northwind GmbH');
        expect(wrapper.text()).toContain(NOT_READ_AGAIN);

        const retry = () =>
            [...(dialog().node?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
                (button) => button.textContent?.trim() === 'Retry',
            );
        retry()?.click();
        await settle();
        expect(text(), 'failed again').toContain(NOT_READ_AGAIN);
        expect(fieldOf('Reason').value).toBe(REASON);

        isOffline = false;
        retry()?.click();
        await settle();

        expect(text()).not.toContain(NOT_READ_AGAIN);
        expect(text()).toContain('To write off€19');
        expect(wrapper.text()).not.toContain(NOT_READ_AGAIN);
        expect(fieldOf('Reason').value).toBe(REASON);
        confirmButton().click();
        await enterTheCode(CODE);
        expect(calls.filter(([what]) => what === 'write-off').at(-1)?.[2]).toEqual({
            reason: REASON,
            shownOwed: 19,
        });
    });

    for (const unread of ['record', 'payments', 'credits'] as const) {
        // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
        test(`refused, and only the ${unread} not read again: the dialog says so, and still names the open credit`, async () => {
            const { wrapper } = await mountPage({
                failsToRead: (what, time) => what === unread && time > 1,
                writeOffWith: () => {
                    throw new AdminError({
                        status: 502,
                        code: PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED,
                        body: {},
                    });
                },
            });
            await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
            await settle();
            await typeInto('Reason', REASON);

            confirmButton().click();
            await enterTheCode(CODE);

            const shown = dialog().node?.textContent ?? '';
            expect(shown).toContain('The payment provider did not answer as expected.');
            expect(shown).toContain(NOT_READ_AGAIN);
            expect(shown).toContain('To write off€39');
            expect(shown).toContain('Open credit€11.');
            expect(fieldOf('Reason').value).toBe(REASON);
        });
    }

    test('is no longer asked for once another subscriber is on screen, and nothing of the one before is shown', async () => {
        const { wrapper, router } = await mountPage({
            failsToRead: (what, time) => what === 'record' && time > 1,
        });
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();

        await router.push('/admin/subscribers/s-2');
        await settle();

        expect(wrapper.text()).not.toContain('Northwind');
        expect(wrapper.text()).toContain('The subscriber record could not be loaded.');
        [...wrapper.findAll('button')].find((button) => button.text() === 'Retry')?.element.click();
        await settle();
        expect(wrapper.text()).not.toContain('Northwind');
    });

    test('is closed with the subscriber it was opened on, and does not open again on the next', async () => {
        const { wrapper, router } = await mountPage();
        await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
        await settle();

        await router.push('/admin/subscribers/s-2');
        await settle();
        await new Promise((resolve) => setTimeout(resolve, 700));

        expect(document.querySelector('.sa-dialog')).toBeNull();
    });

    for (const [code, status, params, said] of [
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
            409,
            { through: '2027-01-01' },
            'can be used to the end of 01/01/2027. Write the invoice off after that day.',
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
            409,
            { through: '2027-01-01', until: '2027-01-01T13:02:00.000Z' },
            'can still be paid on through 01/01/2027. Write the invoice off once the page has ended.',
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY,
            409,
            {},
            'is on its way. Write it off only if the gateway answers that the payment failed.',
        ],
        [
            PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED,
            502,
            {},
            'The payment provider did not answer as expected. Please try again in a few minutes.',
        ],
    ] satisfies [string, number, Record<string, string>, string][]) {
        // @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
        test(`refused with ${code} says why and until when, and keeps the dialog and its reason`, async () => {
            const { wrapper, calls } = await mountPage({
                writeOffWith: () => {
                    throw new AdminError({
                        status,
                        code,
                        body: {
                            code,
                            params: { number: 'R-2026-00412', ...params },
                            dayParams: ['through'],
                        },
                    });
                },
            });
            await writeOffAt(wrapper, 'R-2026-00412').trigger('click');
            await settle();
            await typeInto('Reason', REASON);

            confirmButton().click();
            await enterTheCode(CODE);

            expect(dialog().node?.textContent).toContain(said);
            expect(fieldOf('Reason').value).toBe(REASON);
            expect(dialog().node?.textContent).toContain('To write off€39');
            expect(confirmButton().disabled).toBe(false);
            expect(calls.filter(([what]) => what === 'payments')).toHaveLength(2);
        });
    }
});
