// The subscriber's record sends a former customer a link to pay an invoice by,
// and lists beside the invoice each link sent and each page opened for it, with
// what became of them. Before anything is sent the dialog says what is asked
// for, whom the mail goes to and who can pay by the link; afterwards the record
// is read again, whatever the server answered.
//
// Mounted through a router, the way an app mounts the page, against a stubbed
// registry: the test says what the server answers and reads what the operator is
// shown and what is sent.

import { afterEach, describe, expect, test } from 'vitest';
import {
    INVOICE_ERROR_CODES,
    type AdminInvoicePaymentLink,
    type AdminInvoicePaymentPage,
    type AdminSubscriberInvoice,
} from '@saasicat/core';

import { AdminError } from '../../src/client/admin-error.js';
import { dialog, settle } from './support/dialog-flow.js';
import { RECORD, mountRecord } from './support/subscriber-record.js';

const NUMBER = 'R-2026-00412';
const DAY_MS = 24 * 60 * 60 * 1000;

/** The moment `ms` from now, ISO 8601: what a page still open or being opened is told by. */
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

const invoice = (
    number: string,
    overrides: Partial<AdminSubscriberInvoice> = {},
): AdminSubscriberInvoice => ({
    id: `invoice-${number.slice(-3)}`,
    number,
    issuedAt: '2026-11-01T05:15:00.000Z',
    dueDate: '2026-11-15',
    totalGross: 59,
    currency: 'EUR',
    owed: 59,
    writeOffs: [],
    paymentLinks: [],
    paymentPages: [],
    correction: null,
    cancelledBy: null,
    replacedBy: null,
    payment: { kind: 'open', owed: 59, overdue: true },
    testOperation: false,
    documentArchived: true,
    ...overrides,
});

const link = (id: string, overrides: Partial<AdminInvoicePaymentLink> = {}) => ({
    id,
    sentAt: '2026-12-15T09:00:00.000Z',
    usableThrough: '2026-12-29',
    delivered: true,
    ...overrides,
});

const page = (
    id: string,
    overrides: Partial<AdminInvoicePaymentPage> = {},
): AdminInvoicePaymentPage => ({
    id,
    status: 'ENDED',
    amount: 59,
    currency: 'EUR',
    paymentMethodType: null,
    openedAt: '2026-12-18T13:02:00.000Z',
    payableUntil: '2026-12-19T13:02:00.000Z',
    resolvedAt: null,
    ...overrides,
});

/** The subscriber's tenant, deleted on 30 November: no tenant of it lives. */
const FORMER_CUSTOMER = {
    ...RECORD,
    tenants: RECORD.tenants.map((tenant) => ({
        ...tenant,
        unlinkedAt: '2026-11-30T09:00:00.000Z',
        deletedAt: '2026-11-30T09:00:00.000Z',
    })),
};

const SENT = {
    id: 'link-9',
    sentAt: '2026-12-18T14:00:00.000Z',
    usableThrough: '2027-01-01',
    delivered: true,
};

const SENDING = { 'payments.read': true, 'invoices.payment-link': true };

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/**
 * The record of a former customer. `invoices` is what its payments read, in
 * turn, the last one from then on; `answer` answers each sending.
 */
async function mountPage({
    capabilities = SENDING,
    records = [FORMER_CUSTOMER],
    invoices = [[invoice(NUMBER)]],
    answer = () => SENT,
    failsToRead = () => false,
}: {
    capabilities?: Record<string, boolean>;
    records?: (typeof RECORD | typeof FORMER_CUSTOMER)[];
    invoices?: AdminSubscriberInvoice[][];
    answer?: () => unknown;
    /** Whether reading `what` fails, at its `time`th time. */
    failsToRead?: (what: string, time: number) => boolean;
} = {}) {
    const calls: unknown[][] = [];
    const notices: Array<[string, string]> = [];
    const inTurn =
        <T>(what: string, answers: T[]) =>
        async () => {
            const at = calls.filter(([called]) => called === what).length;
            calls.push([what]);
            if (failsToRead(what, at + 1)) throw new AdminError({ status: 503 });
            return answers[Math.min(at, answers.length - 1)];
        };
    const { wrapper } = await mountRecord({
        capabilities,
        attach: true,
        notices,
        timeZone: 'Europe/Berlin',
        subscribers: {
            record: inTurn('record', records),
            payments: inTurn(
                'payments',
                invoices.map((each) => ({ invoices: each, openCases: [] })),
            ),
            sendInvoicePaymentLink: async (...args: unknown[]) => {
                calls.push(['send', ...args]);
                return answer();
            },
        },
    });
    mounted.push(wrapper);
    await settle();

    const sendAt = (number: string) =>
        wrapper.find<HTMLButtonElement>(
            `button[aria-label="Send payment link for invoice ${number}"]`,
        );
    return {
        wrapper,
        calls,
        notices,
        sendAt,
        /** How often each thing was asked of the server. */
        asked: (what: string) => calls.filter(([called]) => called === what).length,
        /** The list beside an invoice named `label`, entry by entry; `null` where there is none. */
        listed: (label: string) => {
            const list = wrapper.find(`ul[aria-label="${label}"]`);
            return list.exists()
                ? list.findAll('li').map((entry) => entry.text().replace(/\s+/g, ' '))
                : null;
        },
        /** Opens the dialog at `number` as the keyboard does: the button focused, then pressed. */
        open: async (number = NUMBER) => {
            const button = sendAt(number);
            expect(button.exists(), `no sending at ${number}`).toBe(true);
            button.element.focus();
            await button.trigger('click');
            await settle();
            return button.element;
        },
    };
}

const shownInTheDialog = () => dialog().node?.textContent ?? '';

async function confirm(): Promise<void> {
    dialog().submit?.click();
    await settle();
}

/** Lets the dialog's leaving transition end, after which it gives focus back. */
const dialogGone = () => new Promise((resolve) => setTimeout(resolve, 700));

const refusal = (code: string, status = 409, params: Record<string, string | number> = {}) =>
    new AdminError({
        status,
        code,
        body: { code, params: { number: NUMBER, ...params } },
    });

const throwing = (failure: Error) => () => {
    throw failure;
};

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('where the record offers to send a payment link', () => {
    test('at an invoice that owes, and at no other', async () => {
        const { sendAt } = await mountPage({
            invoices: [
                [
                    invoice(NUMBER),
                    invoice('R-2026-00411', {
                        owed: 0,
                        payment: { kind: 'paid', on: '2026-12-01' },
                    }),
                    invoice('R-2026-00410', { paymentPages: [page('p-1', { status: 'PENDING' })] }),
                ],
            ],
        });

        expect(
            [NUMBER, 'R-2026-00411', 'R-2026-00410'].map((number) => sendAt(number).exists()),
        ).toEqual([true, false, false]);
    });

    test('at none while a tenant of the subscriber lives, or its deletion is not complete', async () => {
        const { sendAt } = await mountPage({ records: [RECORD] });

        expect(sendAt(NUMBER).exists()).toBe(false);
    });

    // @requirement SC-ADM-015 — The administration only offers what the application actually has
    test('at none where the platform does not serve it', async () => {
        const { sendAt } = await mountPage({
            capabilities: { 'payments.read': true, 'invoices.write-off': true },
        });

        expect(sendAt(NUMBER).exists()).toBe(false);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('what the record lists beside an invoice', () => {
    test('is nothing where no link was sent and no page opened', async () => {
        const { wrapper, listed } = await mountPage();

        expect(listed(`Payment links of invoice ${NUMBER}`)).toBeNull();
        expect(listed(`Payment pages of invoice ${NUMBER}`)).toBeNull();
        expect(wrapper.text()).not.toContain('Show all');
    });

    test('is each link with its day, its last day and whether its mail went out, the latest first', async () => {
        const { listed } = await mountPage({
            invoices: [
                [
                    invoice(NUMBER, {
                        paymentLinks: [
                            link('l-1'),
                            link('l-2', {
                                // 00:30 on 18 December in Berlin.
                                sentAt: '2026-12-17T23:30:00.000Z',
                                usableThrough: '2027-01-01',
                                delivered: false,
                            }),
                        ],
                    }),
                ],
            ],
        });

        expect(listed(`Payment links of invoice ${NUMBER}`)).toEqual([
            'Payment link of 12/18/2026, valid through 01/01/2027 Email not sent',
            'Payment link of 12/15/2026, valid through 12/29/2026 Email sent',
        ]);
        expect(listed(`Payment pages of invoice ${NUMBER}`)).toBeNull();
    });

    for (const [what, overrides, said] of [
        [
            'being opened',
            { status: 'OPENING', openedAt: fromNow(-1000), payableUntil: null },
            'Being opened',
        ],
        [
            'whose opening nobody answered',
            { status: 'OPENING', payableUntil: null, openedAt: fromNow(-DAY_MS) },
            'Could not be opened',
        ],
        [
            'the gateway did not open',
            { status: 'FAILED', payableUntil: null },
            'Could not be opened',
        ],
        [
            'whose time is over, before the gateway answered',
            { status: 'OPEN', payableUntil: fromNow(-DAY_MS) },
            'Time is over, the payment provider has not answered yet',
        ],
        [
            'with a payment on its way',
            { status: 'PENDING', paymentMethodType: 'sepa_debit' },
            'Payment on its way (direct debit)',
        ],
        [
            'paid by card',
            {
                status: 'PAID',
                paymentMethodType: 'card',
                resolvedAt: '2026-12-18T13:09:00.000Z',
            },
            'Paid on 12/18/2026 (card)',
        ],
        [
            'paid by a method the platform does not know',
            { status: 'PAID', resolvedAt: '2026-12-18T13:09:00.000Z' },
            'Paid on 12/18/2026',
        ],
        ['that ran out', { status: 'ENDED' }, 'Ended, no payment received'],
        [
            'whose payment failed',
            {
                status: 'ENDED',
                paymentMethodType: 'sepa_debit',
                resolvedAt: '2026-12-22T09:00:00.000Z',
            },
            'Payment failed on 12/22/2026 (direct debit)',
        ],
    ] satisfies [string, Partial<AdminInvoicePaymentPage>, string][]) {
        // @requirement SC-A11Y-006 — Information is never carried by colour alone
        test(`says of a page ${what}: ${said}`, async () => {
            const { listed } = await mountPage({
                invoices: [[invoice(NUMBER, { paymentPages: [page('p-1', overrides)] })]],
            });

            const [entry] = listed(`Payment pages of invoice ${NUMBER}`) ?? [];
            expect(entry).toMatch(/^Payment page of \d\d\/\d\d\/\d{4} for €59 /);
            expect(entry?.endsWith(`€59 ${said}`), entry).toBe(true);
        });
    }

    test('names the last day a page can be paid on, not the day it ends at midnight', async () => {
        const { listed } = await mountPage({
            invoices: [
                [
                    invoice(NUMBER, {
                        // Midnight between 1 and 2 January 2100 in Berlin.
                        paymentPages: [
                            page('p-1', {
                                status: 'OPEN',
                                payableUntil: '2100-01-01T23:00:00.000Z',
                            }),
                        ],
                    }),
                ],
            ],
        });

        expect(listed(`Payment pages of invoice ${NUMBER}`)?.[0]).toContain(
            'Open through 01/01/2100',
        );
    });

    test('is only the latest of many, and all of them in a dialog that gives focus back', async () => {
        const ids = Array.from({ length: 12 }, (_, index) => index + 1);
        const { wrapper, listed } = await mountPage({
            invoices: [
                [
                    invoice(NUMBER, {
                        paymentLinks: ids.map((id) =>
                            link(`l-${id}`, {
                                sentAt: `2026-12-${String(id).padStart(2, '0')}T09:00:00.000Z`,
                            }),
                        ),
                        paymentPages: [page('p-1')],
                    }),
                ],
            ],
        });
        const label = `Payment links of invoice ${NUMBER}`;

        expect(listed(label)?.map((entry) => entry.slice(0, 26))).toEqual([
            'Payment link of 12/12/2026',
            'Payment link of 12/11/2026',
            'Payment link of 12/10/2026',
        ]);

        const all = wrapper.get<HTMLButtonElement>(
            `button[aria-label="Show all 13: payment links and payment pages of invoice ${NUMBER}"]`,
        );
        expect(all.text()).toBe('Show all 13');
        all.element.focus();
        await all.trigger('click');
        await settle();

        const { node } = dialog();
        expect(node?.querySelectorAll(`ul[aria-label="${label}"] li`)).toHaveLength(12);
        expect(node?.textContent).toContain('a mail program that checks links opens one too');
        [...(node?.querySelectorAll<HTMLButtonElement>('button') ?? [])].at(-1)?.click();
        await dialogGone();

        expect(document.querySelector('.sa-dialog')).toBeNull();
        expect(document.activeElement).toBe(all.element);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link sent from the subscriber’s record', () => {
    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('is not sent before the operator read what it asks for, whom it goes to and who can pay', async () => {
        const { open, asked } = await mountPage();

        await open();

        for (const text of [
            `Send payment link for invoice ${NUMBER}`,
            'The former customer receives an email with a link',
            'To pay€59.',
            'Goes toinvoices@northwind.example, the invoice email',
            'To the end of day 14 after it is sent. Earlier links stay valid',
            'Anyone who has the link, without signing in.',
            'you cannot write the invoice off',
        ]) {
            expect(shownInTheDialog()).toContain(text);
        }
        expect(asked('send')).toBe(0);
    });

    test('of a replacement goes to the address its cancellation gave, and the dialog says so', async () => {
        const { open } = await mountPage({
            invoices: [
                [
                    invoice(NUMBER, {
                        correction: {
                            kind: 'replacement',
                            of: {
                                invoiceId: 'invoice-409',
                                number: 'R-2026-00409',
                                issueDate: '2026-10-01',
                            },
                        },
                    }),
                ],
            ],
        });

        await open();

        expect(shownInTheDialog()).toContain(
            'the address given with the cancellation; without one',
        );
    });

    // @requirement SC-A11Y-004 — Every control can be reached and operated from the keyboard
    test('is announced with its last day, listed, and focus is back at its button', async () => {
        const { open, calls, notices, listed, asked } = await mountPage({
            invoices: [[invoice(NUMBER)], [invoice(NUMBER, { paymentLinks: [{ ...SENT }] })]],
        });
        const button = await open();

        await confirm();
        await dialogGone();

        expect(calls.filter(([what]) => what === 'send')).toEqual([['send', 'invoice-412']]);
        expect(notices).toEqual([
            [
                'positive',
                `Payment link for invoice ${NUMBER} sent. It is valid through 01/01/2027.`,
            ],
        ]);
        expect([asked('payments'), asked('record')]).toEqual([2, 2]);
        expect(listed(`Payment links of invoice ${NUMBER}`)).toEqual([
            'Payment link of 12/18/2026, valid through 01/01/2027 Email sent',
        ]);
        expect(document.querySelector('.sa-dialog')).toBeNull();
        expect(document.querySelector('.mfa-card')).toBeNull();
        expect(document.activeElement).toBe(button);
    });

    test('clicked twice is sent once', async () => {
        const { open, asked } = await mountPage();
        await open();

        dialog().submit?.click();
        dialog().submit?.click();
        await settle();

        expect(asked('send')).toBe(1);
    });

    test('whose mail did not go out: the dialog says that nothing tries again, and sends a new one', async () => {
        const failures = [refusal(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)];
        const { open, asked, listed, notices } = await mountPage({
            invoices: [
                [invoice(NUMBER)],
                [invoice(NUMBER, { paymentLinks: [link('l-1', { delivered: false })] })],
            ],
            answer: () => {
                const failure = failures.shift();
                if (failure) throw failure;
                return SENT;
            },
        });
        await open();

        await confirm();

        expect(shownInTheDialog()).toContain(
            `The payment link of invoice ${NUMBER} could not be sent. Send it again`,
        );
        expect(shownInTheDialog()).toContain('Nothing is tried again by itself.');
        expect(dialog().submit?.textContent).toContain('Send a new link');
        expect(asked('payments')).toBe(2);
        expect(listed(`Payment links of invoice ${NUMBER}`)?.[0]).toContain('Email not sent');

        await confirm();

        expect(asked('send')).toBe(2);
        expect(document.querySelector('.sa-dialog')).toBeNull();
        expect(notices.at(-1)?.[0]).toBe('positive');
    });

    for (const [code, said, params] of [
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
            'owes nothing that is still pursued',
            {},
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE,
            'has a live tenant',
            {},
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY,
            'Continue the deletion to its end',
            {},
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY,
            'is on its way',
            {},
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS,
            'Write to the subscriber at the address on the invoice instead',
            {},
        ],
        [
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY,
            'is in CHF, and the payment gateway account takes EUR',
            { currency: 'CHF', accountCurrency: 'EUR' },
        ],
    ] satisfies [string, string, Record<string, string>][]) {
        test(`refused with ${code} says why in the dialog, and the record is read again`, async () => {
            const { open, asked } = await mountPage({
                answer: throwing(refusal(code, 409, params)),
            });
            await open();

            await confirm();

            expect(shownInTheDialog()).toContain(said);
            expect(shownInTheDialog()).not.toContain('Nothing is tried again by itself.');
            expect([asked('payments'), asked('record')]).toEqual([2, 2]);
        });
    }

    test('refused for a tenant that lives again is offered no more, and focus goes to the section', async () => {
        const { open, sendAt, wrapper } = await mountPage({
            records: [FORMER_CUSTOMER, RECORD],
            answer: throwing(
                refusal(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE),
            ),
        });
        await open();
        await confirm();

        expect(sendAt(NUMBER).exists()).toBe(false);
        dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
        await dialogGone();

        expect(document.activeElement).toBe(wrapper.get('#sa-subscriber-invoices').element);
    });

    // @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen
    test('whose mail did not go out, and the record out of reach: the dialog stays with what was read last, and follows once it is read', async () => {
        const notReadAgain = 'The record could not be read again in full.';
        const { open, wrapper } = await mountPage({
            invoices: [[invoice(NUMBER)], [invoice(NUMBER, { owed: 39 })]],
            failsToRead: (_what, time) => time === 2,
            answer: throwing(refusal(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)),
        });
        await open();

        await confirm();

        for (const text of [
            notReadAgain,
            'Nothing is tried again by itself.',
            'To pay€59.',
            'Goes toinvoices@northwind.example',
        ]) {
            expect(shownInTheDialog()).toContain(text);
        }
        expect(wrapper.find('h1').text()).toContain('Northwind GmbH');

        [...(dialog().node?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
            .find((button) => button.textContent?.trim() === 'Retry')
            ?.click();
        await settle();

        expect(shownInTheDialog()).not.toContain(notReadAgain);
        expect(shownInTheDialog()).toContain('To pay€39.');
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('shows what the invoice owes once the record is read again behind the dialog', async () => {
        const { open } = await mountPage({
            invoices: [[invoice(NUMBER)], [invoice(NUMBER, { owed: 39 })]],
            answer: throwing(refusal(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)),
        });
        await open();
        expect(shownInTheDialog()).toContain('To pay€59.');

        await confirm();

        expect(shownInTheDialog()).toContain('To pay€39.');
    });

    // @requirement SC-A11Y-008 — Each screen has one heading that names it, and every section is labelled
    test('is asked for in a dialog named by its heading', async () => {
        const { open } = await mountPage();
        await open();

        const { node } = dialog();
        expect(node?.getAttribute('role')).toBe('dialog');
        expect(
            document.getElementById(node?.getAttribute('aria-labelledby') ?? '')?.textContent,
        ).toBe(`Send payment link for invoice ${NUMBER}`);
    });
});
