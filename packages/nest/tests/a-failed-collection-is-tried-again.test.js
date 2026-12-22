// What follows a collection that failed, and an invoice whose payment method
// was replaced: the subscriber told, with the day the tenant is read-only from;
// the same payment method charged once more where the reason can pass and that
// falls on or before the due date, and otherwise nothing until the subscriber
// starts it again; a direct debit announced before it is debited; and the
// replacement collecting what is still open.
//
// Every case goes through `InvoiceCollectionService.collectDue` over the
// installation in memory of `an-invoice-is-collected.test.js`, on a clock the
// test runs: the service stamps a failure, a hold and an announcement with it,
// and the day of a second charge counts from the day the failure was recorded.

// @requirement SC-PRIC-101 — After a failure, nothing is tried past the due date, and read-only is told

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { INVOICE_ERROR_CODES } from '@saasicat/core';

import { FakeTenantAccessHoldRepository } from '../dist/testing/index.js';

import {
    FIRST_RUN,
    ISSUED,
    after,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    entriesOf,
    paymentMethodOf,
    quietLog,
} from './helpers/invoice-collection.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { lostAfter } from './helpers/payments.js';

/** A card or an account short of funds: a reason that can pass. */
const FUNDS_SHORT = {
    status: 'failed',
    paymentRef: 'pi_short',
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
};

/** A card reported stolen: a reason that cannot pass. */
const UNUSABLE = {
    status: 'failed',
    paymentRef: 'pi_stolen',
    reason: 'payment-method-unusable',
    gatewayCode: 'stolen_card',
};

/** Midnight in Berlin at the start of `day`, `YYYY-MM-DD` in winter time. */
const berlinMidnight = (day) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 3_600_000);

/** One minute before midnight in Berlin at the start of `day`. */
const justBefore = (day) => new Date(berlinMidnight(day).getTime() - 60_000);

/** What the subscriber was told, by kind. */
const toldOf = (mail, kind) =>
    mail.told.filter((each) => each.notice.kind === kind).map((each) => each.notice);

/** The attempts of the installation, as status and the payment method they charge. */
const attemptsOf = (collections) =>
    collections.attempts.map((each) => [each.attempt, each.status, each.paymentMethodRef]);

describe('a card that failed for a reason that can pass', () => {
    clockFrom(FIRST_RUN);

    test('is told to the subscriber once, at their invoice email, with the day it is charged again', async () => {
        quietLog();
        const { collect, gateway, mail, notices, invoice, subscriber } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);

        const run = await collect(FIRST_RUN);
        await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));
        await collect(clockAt(after(FIRST_RUN, { minutes: 30 })));

        assert.deepEqual([run.failed, run.planned, run.told], [1, 1, 1]);
        assert.equal(notices.recordedIn.length, 1, 'what follows the failure was decided again');
        assert.deepEqual(mail.told, [
            {
                to: 'billing@t1.example',
                notice: {
                    kind: 'collection-failed',
                    tenantId: 't1',
                    subscriptionId: invoice.subscriptionId,
                    subscriberId: subscriber.id,
                    invoiceId: invoice.id,
                    invoiceNumber: invoice.number,
                    amount: invoice.totalGross,
                    currency: 'EUR',
                    paymentMethodType: 'card',
                    reason: 'insufficient-funds',
                    next: { action: 'charged-again', on: '2026-02-08' },
                    readOnlyFrom: null,
                },
            },
        ]);
    });

    test('is charged once more with the same card seven days after the failure, not the minute before', async () => {
        quietLog();
        const { collect, gateway, audits, invoice, method } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        await collect(FIRST_RUN);

        await collect(clockAt(justBefore('2026-02-08')));
        assert.equal(gateway.collections.length, 1, 'charged again before the seventh day');

        const run = await collect(clockAt(berlinMidnight('2026-02-08')));

        assert.equal(run.collected, 1);
        assert.deepEqual(
            gateway.collections.map((each) => [each.attemptKey, each.paymentMethodRef]),
            [
                [`saasicat:collect:${invoice.id}:1`, method.paymentMethodRef],
                [`saasicat:collect:${invoice.id}:2`, method.paymentMethodRef],
            ],
        );
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_PLANNED'), [
            {
                number: invoice.number,
                attempt: 2,
                paymentMethodType: 'card',
                collectOn: '2026-02-08',
                because: 'retry',
            },
        ]);
    });

    test('that fails again is told so, and not tried a third time: the subscriber is asked to pay it with the card', async () => {
        quietLog();
        const { collect, gateway, collections, mail } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT, FUNDS_SHORT);
        await collect(FIRST_RUN);
        await collect(clockAt(berlinMidnight('2026-02-08')));

        await collect(clockAt(berlinMidnight('2026-03-31')));

        assert.equal(gateway.collections.length, 2);
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.next),
            [{ action: 'charged-again', on: '2026-02-08' }, { action: 'pay-now' }],
        );
        assert.deepEqual(
            collections.attempts.map((each) => each.status),
            ['FAILED', 'FAILED'],
        );
    });
});

describe('a card whose failure is learned late', () => {
    clockFrom(FIRST_RUN);

    /** The card's first charge answered later, as failed for funds short, learned on `day` at 09:00 in Berlin. */
    async function aFailureLearnedOn(day, options = {}) {
        const installation = await anInvoiceToCollect('card', options);
        installation.gateway.answers.push({ status: 'pending', paymentRef: 'pi_wait' });
        await installation.collect(FIRST_RUN);
        const [attempt] = installation.collections.attempts;
        installation.gateway.held.set(attempt.attemptKey, FUNDS_SHORT);
        const learned = new Date(berlinMidnight(day).getTime() + 9 * 3_600_000);
        const run = await installation.collect(clockAt(learned));
        assert.equal(run.failed, 1, 'the premise: the failure is learned then');
        return installation;
    }

    for (const [learned, charged] of [
        ['2026-02-08', '2026-02-15'],
        ['2026-02-09', null],
    ]) {
        test(`on ${learned} is charged again ${charged ? `on its due date, ${charged}` : 'never: seven days after falls past the due date'}`, async () => {
            quietLog();
            const { collections, mail } = await aFailureLearnedOn(learned);

            assert.deepEqual(
                collections.attempts.slice(1).map((each) => [each.status, each.collectOn]),
                charged ? [['SCHEDULED', charged]] : [],
            );
            assert.deepEqual(
                toldOf(mail, 'collection-failed').map((each) => each.next),
                [charged ? { action: 'charged-again', on: charged } : { action: 'pay-now' }],
            );
        });
    }

    test('past the due date tells the day the tenant is read-only from, where tenants are held back', async () => {
        quietLog();
        const { mail } = await aFailureLearnedOn('2026-02-16', {
            holds: new FakeTenantAccessHoldRepository(),
        });

        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.readOnlyFrom),
            ['2026-02-16'],
            'read-only from the day the failure was learned, after the due date',
        );
    });

    test('before the due date, with nothing that follows, tells the due date as the day the tenant is read-only from', async () => {
        quietLog();
        const { collect, gateway, mail } = await anInvoiceToCollect('card', {
            holds: new FakeTenantAccessHoldRepository(),
        });
        gateway.answers.push(UNUSABLE);

        await collect(FIRST_RUN);

        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => [each.next, each.readOnlyFrom]),
            [[{ action: 'replace-payment-method' }, '2026-02-15']],
        );
    });

    test('tells no day where no tenant is held back', async () => {
        quietLog();
        const { mail } = await aFailureLearnedOn('2026-02-16');

        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.readOnlyFrom),
            [null],
        );
    });
});

describe('a collection that failed for a reason that cannot pass', () => {
    clockFrom(FIRST_RUN);

    test('is told, and not tried again until the payment method is replaced', async () => {
        quietLog();
        const { collect, gateway, collections, mail } = await anInvoiceToCollect();
        gateway.answers.push(UNUSABLE);
        await collect(FIRST_RUN);

        await collect(clockAt(berlinMidnight('2026-02-09')));

        assert.equal(gateway.collections.length, 1);
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => [each.reason, each.next]),
            [['payment-method-unusable', { action: 'replace-payment-method' }]],
        );
        assert.equal(collections.attempts.length, 1);
    });
});

describe('a direct debit that failed for a reason that can pass', () => {
    /** 09:00 in Berlin on the day the invoice announced. */
    const COLLECTED = new Date('2026-02-15T08:00:00.000Z');
    clockFrom(COLLECTED);

    test('is not announced again past its due date: the subscriber is asked to pay it, read-only until then', async () => {
        quietLog();
        const { collect, gateway, mail, collections } = await anInvoiceToCollect('sepa_debit', {
            holds: new FakeTenantAccessHoldRepository(),
        });
        gateway.answers.push(FUNDS_SHORT);

        const run = await collect(COLLECTED);
        await collect(clockAt(berlinMidnight('2026-03-31')));

        assert.deepEqual([run.failed, run.planned, run.announced, run.told], [1, 0, 0, 1]);
        assert.equal(collections.attempts.length, 1, 'tried again of its own');
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => [each.next, each.readOnlyFrom]),
            [[{ action: 'pay-now' }, '2026-02-15']],
        );
        assert.equal(gateway.collections.length, 1);
    });
});

// @requirement SC-PRIC-028 — A direct debit is announced before it is collected
describe('a direct debit announced again, its invoice having reached the subscriber too late', () => {
    /** 09:00 in Berlin on the day the invoice announced. */
    const COLLECTED = new Date('2026-02-15T08:00:00.000Z');
    clockFrom(COLLECTED);

    /** Handed to the mail on 10 February, less than the lead time before the 15th it announced. */
    const LATE = { mailedAt: new Date('2026-02-10T08:00:00.000Z') };

    test('is announced under its mandate for the lead time after, and debited on that day, not the minute before', async () => {
        quietLog();
        const { collect, gateway, mail, invoice, subscriber, method } = await anInvoiceToCollect(
            'sepa_debit',
            LATE,
        );

        const run = await collect(COLLECTED);

        assert.deepEqual([run.planned, run.announced, run.told], [1, 1, 0]);
        assert.deepEqual(toldOf(mail, 'collection-announced'), [
            {
                kind: 'collection-announced',
                tenantId: 't1',
                subscriptionId: invoice.subscriptionId,
                subscriberId: subscriber.id,
                invoiceId: invoice.id,
                invoiceNumber: invoice.number,
                amount: invoice.totalGross,
                currency: 'EUR',
                // Fourteen days after the day it is announced.
                collectOn: '2026-03-01',
                mandateReference: method.mandateReference,
                last4: '3000',
            },
        ]);

        await collect(clockAt(justBefore('2026-03-01')));
        assert.equal(gateway.collections.length, 0, 'debited before the day it announced');

        await collect(clockAt(berlinMidnight('2026-03-01')));

        assert.deepEqual(
            gateway.collections.map((each) => [each.attemptKey, each.type]),
            [[`saasicat:collect:${invoice.id}:1`, 'sepa_debit']],
        );
    });

    test('whose announcement the mail refused is announced the next day, for the lead time after that day', async () => {
        quietLog();
        const { collect, collections, mail } = await anInvoiceToCollect('sepa_debit', {
            ...LATE,
            mail: aMailbox({ tellFailures: 1, tellFailing: 'collection-announced' }),
        });
        await collect(COLLECTED);
        assert.deepEqual(toldOf(mail, 'collection-announced'), []);

        await collect(clockAt(new Date('2026-02-16T08:00:00.000Z')));

        assert.deepEqual(
            toldOf(mail, 'collection-announced').map((each) => each.collectOn),
            ['2026-03-02'],
        );
        assert.equal(collections.attempts[0].collectOn, '2026-03-02');
    });

    test('that was announced without the announcement being recorded keeps the day it was told, and is not announced twice', async () => {
        quietLog();
        const { collect, collections, mail } = await anInvoiceToCollect('sepa_debit', LATE);
        collections.failNextAnnounce = new Error('database unreachable');
        await collect(COLLECTED);
        assert.equal(collections.attempts[0].announcedAt, null);

        await collect(clockAt(new Date('2026-02-16T08:00:00.000Z')));

        assert.deepEqual(
            toldOf(mail, 'collection-announced').map((each) => each.collectOn),
            ['2026-03-01'],
        );
        assert.equal(collections.attempts[0].collectOn, '2026-03-01');
        assert.deepEqual(collections.attempts[0].announcedAt, COLLECTED);
    });
});

// @requirement SC-PRIC-127 — An invoice is collected as it says, and no other way while a page can still pay it
describe('a payment method that replaced the one an invoice named, or the one that failed', () => {
    clockFrom(FIRST_RUN);

    test('before the invoice is collected, a card in use instead of its direct debit is charged on the day it named', async () => {
        const { collect, collections, audits, invoice, paymentMethods, subscriber } =
            await anInvoiceToCollect('sepa_debit');
        const { method: card } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', { confirmedAt: new Date('2026-02-03') }),
        );

        const run = await collect(clockAt(new Date('2026-02-15T08:00:00.000Z')));

        assert.deepEqual([run.planned, run.collected], [1, 1]);
        assert.deepEqual(attemptsOf(collections), [[1, 'SUCCEEDED', card.paymentMethodRef]]);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_PLANNED'), [
            {
                number: invoice.number,
                attempt: 1,
                paymentMethodType: 'card',
                collectOn: '2026-02-15',
                because: 'payment-method-replaced',
            },
        ]);
    });

    test('before the invoice is collected, a direct debit in use instead of its card is announced and debited the lead time after', async () => {
        const { collect, gateway, mail, paymentMethods, subscriber } = await anInvoiceToCollect();
        const { method: debit } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'sepa_debit', { confirmedAt: new Date('2026-01-31') }),
        );

        await collect(FIRST_RUN);
        await collect(clockAt(justBefore('2026-02-15')));
        assert.deepEqual(gateway.collections, []);

        await collect(clockAt(berlinMidnight('2026-02-15')));

        assert.deepEqual(
            toldOf(mail, 'collection-announced').map((each) => [
                each.collectOn,
                each.mandateReference,
            ]),
            [['2026-02-15', debit.mandateReference]],
        );
        assert.deepEqual(
            gateway.collections.map((each) => [each.type, each.paymentMethodRef]),
            [['sepa_debit', debit.paymentMethodRef]],
        );
    });

    test('after a failure that cannot pass, the replacement collects the invoice', async () => {
        quietLog();
        const { collect, gateway, collections, paymentMethods, subscriber, method } =
            await anInvoiceToCollect();
        gateway.answers.push(UNUSABLE);
        await collect(FIRST_RUN);
        const { method: card } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_new',
                confirmedAt: new Date('2026-02-02'),
            }),
        );

        await collect(clockAt(after(FIRST_RUN, { days: 1 })));

        assert.deepEqual(attemptsOf(collections), [
            [1, 'FAILED', method.paymentMethodRef],
            [2, 'SUCCEEDED', card.paymentMethodRef],
        ]);
    });

    test('a failure learned after the payment method was replaced is followed by the replacement at once, as the subscriber is told', async () => {
        quietLog();
        const { collect, gateway, collections, mail, paymentMethods, subscriber, method } =
            await anInvoiceToCollect();
        gateway.answers.push(lostAfter(FUNDS_SHORT));
        await collect(FIRST_RUN);
        const { method: card } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_new',
                confirmedAt: new Date('2026-02-01T05:35:00.000Z'),
            }),
        );

        // After the lease the gateway is asked, and says the charge failed.
        await collect(clockAt(after(FIRST_RUN, { minutes: 16 })));

        assert.deepEqual(attemptsOf(collections), [
            [1, 'FAILED', method.paymentMethodRef],
            [2, 'SUCCEEDED', card.paymentMethodRef],
        ]);
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.next),
            [{ action: 'charged-again', on: '2026-02-01' }],
        );
    });

    test('past the due date, one entered before the refusal was learned collects nothing of its own, and one entered after it was told does', async () => {
        quietLog();
        const { collect, gateway, collections, mail, paymentMethods, subscriber } =
            await anInvoiceToCollect('sepa_debit');
        gateway.answers.push({ status: 'pending', paymentRef: 'pi_wait' });
        await collect(clockAt(new Date('2026-02-15T08:00:00.000Z')));
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_before',
                confirmedAt: new Date('2026-02-16T08:00:00.000Z'),
            }),
        );
        gateway.held.set(collections.attempts[0].attemptKey, FUNDS_SHORT);
        await collect(clockAt(new Date('2026-02-18T08:00:00.000Z')));
        await collect(clockAt(new Date('2026-02-19T08:00:00.000Z')));

        assert.equal(collections.attempts.length, 1, 'collected of its own past the due date');
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.next),
            [{ action: 'pay-now' }],
        );

        const { method: entered } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_after',
                confirmedAt: new Date('2026-02-20T08:00:00.000Z'),
            }),
        );
        await collect(clockAt(new Date('2026-02-20T08:15:00.000Z')));

        assert.deepEqual(attemptsOf(collections).at(-1), [
            2,
            'SUCCEEDED',
            entered.paymentMethodRef,
        ]);
    });

    test('while a second charge is planned, the plan is withdrawn and the replacement charged instead', async () => {
        quietLog();
        const {
            collect,
            gateway,
            collections,
            audits,
            invoice,
            paymentMethods,
            subscriber,
            method,
        } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        await collect(FIRST_RUN);
        const { method: card } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_new',
                confirmedAt: new Date('2026-02-03'),
            }),
        );

        await collect(clockAt(new Date('2026-02-03T08:00:00.000Z')));
        await collect(clockAt(new Date('2026-02-03T08:15:00.000Z')));

        assert.deepEqual(attemptsOf(collections), [
            [1, 'FAILED', method.paymentMethodRef],
            [2, 'WITHDRAWN', method.paymentMethodRef],
            [3, 'SUCCEEDED', card.paymentMethodRef],
        ]);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WITHDRAWN'), [
            {
                number: invoice.number,
                attempt: 2,
                paymentMethodId: method.id,
                because: 'payment-method-replaced',
            },
        ]);
    });

    test('no payment method in use: the invoice waits, and the audit log says so once', async () => {
        quietLog();
        const { collect, gateway, audits, invoice, paymentMethods, subscriber } =
            await anInvoiceToCollect();
        paymentMethods.rows = [];

        const run = await collect(FIRST_RUN);
        await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));

        assert.equal(run.waiting, 1);
        assert.deepEqual(gateway.collections, []);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING'), [
            {
                number: invoice.number,
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD,
                params: { subscriberId: subscriber.id },
            },
        ]);
    });

    test('a direct debit without a mandate reference is not announced, and waits', async () => {
        quietLog();
        const { collect, gateway, mail, audits, paymentMethods, subscriber } =
            await anInvoiceToCollect();
        const { method: debit } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'sepa_debit', {
                mandateReference: null,
                confirmedAt: new Date('2026-01-31'),
            }),
        );

        const run = await collect(FIRST_RUN);

        assert.equal(run.waiting, 1);
        assert.deepEqual([mail.told, gateway.collections], [[], []]);
        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING').map((each) => [
                each.code,
                each.params,
            ]),
            [
                [
                    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_MANDATE_MISSING,
                    { paymentMethodId: debit.id },
                ],
            ],
        );
    });
});

// @requirement SC-PRIC-028 — A direct debit is announced before it is collected
// @requirement SC-PRIC-127 — An invoice is collected as it says, and no other way while a page can still pay it
describe('a direct debit whose invoice reached the subscriber too late for its day', () => {
    clockFrom(ISSUED);

    test('is announced again for the lead time after, and debited then rather than on the day it named', async () => {
        // Mailed on the 2nd: the 14 days end on the 16th, after the 15th it announced.
        const { collect, gateway, mail, audits, invoice } = await anInvoiceToCollect('sepa_debit', {
            mailedAt: new Date('2026-02-02T09:00:00.000Z'),
        });

        await collect(clockAt(new Date('2026-02-15T08:00:00.000Z')));
        await collect(clockAt(justBefore('2026-03-01')));
        assert.deepEqual(gateway.collections, []);

        await collect(clockAt(berlinMidnight('2026-03-01')));

        assert.equal(gateway.collections.length, 1);
        assert.deepEqual(
            toldOf(mail, 'collection-announced').map((each) => each.collectOn),
            ['2026-03-01'],
        );
        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_PLANNED').map((each) => [
                each.because,
                each.attempt,
            ]),
            [['announced-too-late', 1]],
        );
        assert.equal(invoice.collectionDate, '2026-02-15', 'the invoice changed');
    });
});

describe('what the subscriber is told of a failure', () => {
    clockFrom(FIRST_RUN);

    test('a run that stops after it planned records the notice the next time, saying what was planned, once', async () => {
        quietLog();
        const { collect, gateway, collections, mail, notices } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        const record = notices.record;
        notices.record = async () => {
            notices.record = record;
            throw new Error('database unreachable');
        };

        await collect(FIRST_RUN);
        assert.deepEqual(
            collections.attempts.map((each) => [each.status, each.followedUpAt]),
            [
                ['FAILED', null],
                ['SCHEDULED', null],
            ],
        );
        await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));
        await collect(clockAt(after(FIRST_RUN, { minutes: 30 })));

        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.next),
            [{ action: 'charged-again', on: '2026-02-08' }],
        );
        assert.equal(collections.attempts.length, 2, 'what follows was planned twice');
    });

    test('a plan whose card was replaced before the failure was told is not told: its replacement is, and charged', async () => {
        quietLog();
        const { collect, gateway, collections, mail, notices, paymentMethods, subscriber, method } =
            await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        const record = notices.record;
        notices.record = async () => {
            notices.record = record;
            throw new Error('database unreachable');
        };
        await collect(FIRST_RUN);
        const { method: card } = await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_new',
                confirmedAt: new Date('2026-02-01T05:35:00.000Z'),
            }),
        );

        await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));
        await collect(clockAt(after(FIRST_RUN, { minutes: 30 })));

        assert.deepEqual(attemptsOf(collections), [
            [1, 'FAILED', method.paymentMethodRef],
            [2, 'WITHDRAWN', method.paymentMethodRef],
            [3, 'SUCCEEDED', card.paymentMethodRef],
        ]);
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => each.next),
            [{ action: 'charged-again', on: '2026-02-01' }],
        );
    });

    test('a notice that cannot be read holds up no planned collection', async () => {
        quietLog();
        const { collect, gateway, notices } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        await collect(FIRST_RUN);
        await notices.record(
            [
                {
                    tenantId: 't9',
                    subscriptionId: 'subscription-9',
                    kind: 'collection-failed',
                    subject: 'saasicat:collect:invoice-9:1',
                    content: { kind: 'collection-failed' },
                },
            ],
            FIRST_RUN,
        );

        await collect(clockAt(berlinMidnight('2026-02-08')));

        assert.equal(gateway.collections.length, 2);
    });

    test('is sent by the next run where the mail refused it', async () => {
        quietLog();
        const { collect, gateway, mail, notices } = await anInvoiceToCollect('card', {
            mail: aMailbox({ tellFailures: 1 }),
        });
        gateway.answers.push(UNUSABLE);

        const first = await collect(FIRST_RUN);
        const second = await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));

        assert.deepEqual([first.told, second.told], [0, 1]);
        assert.equal(toldOf(mail, 'collection-failed').length, 1);
        assert.ok([...notices.rows.values()].every((row) => row.deliveredAt !== null));
    });

    test('a run that stops before it planned what follows plans it the next time, from the day it failed, and tells it once', async () => {
        quietLog();
        const { collect, gateway, collections, mail } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        collections.failNextPlan = new Error('database unreachable');

        await collect(FIRST_RUN);
        assert.equal(collections.attempts.length, 1);
        // Two days later: the second charge still counts from the 1st.
        await collect(clockAt(after(FIRST_RUN, { days: 2 })));

        assert.equal(toldOf(mail, 'collection-failed').length, 1);
        assert.deepEqual(
            collections.attempts.map((each) => [each.status, each.collectOn]),
            [
                ['FAILED', null],
                ['SCHEDULED', '2026-02-08'],
            ],
        );
        assert.ok(
            collections.attempts[0].followedUpAt,
            'the failure was not marked as followed up',
        );
    });

    test('a run that follows a failure up only past the due date charges nothing of its own, though the second charge counted from it fell before', async () => {
        quietLog();
        const { collect, gateway, collections, mail } = await anInvoiceToCollect('card', {
            holds: new FakeTenantAccessHoldRepository(),
        });
        gateway.answers.push(FUNDS_SHORT);
        collections.failNextPlan = new Error('database unreachable');
        await collect(FIRST_RUN);

        // The runs stop until the 16th: the second charge would have been due on the 8th.
        await collect(clockAt(new Date(berlinMidnight('2026-02-16').getTime() + 9 * 3_600_000)));

        assert.deepEqual(
            collections.attempts.map((each) => each.status),
            ['FAILED'],
            'charged of its own past the due date',
        );
        assert.deepEqual(
            toldOf(mail, 'collection-failed').map((each) => [each.next, each.readOnlyFrom]),
            [[{ action: 'pay-now' }, '2026-02-16']],
        );
        assert.equal(gateway.collections.length, 1);
    });
});

describe('a failure the subscriber has not heard of yet', () => {
    /** 09:00 in Berlin on the day the invoice announced. */
    const COLLECTED = new Date('2026-02-15T08:00:00.000Z');
    clockFrom(COLLECTED);

    /** The subscriber pays now, `minutes` after `from`, with the direct debit in use. */
    const payNowAfter = (installation, from, minutes) =>
        installation.collection.payNow('t1', clockAt(after(from, { minutes })));

    test('holds back the direct debit the subscriber starts after it until it is told, and the audit log says why', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit', {
            mail: aMailbox({ tellFailures: 1, tellFailing: 'collection-failed' }),
        });
        const { collect, gateway, mail, collections, audits, invoice } = installation;
        gateway.answers.push(FUNDS_SHORT);
        await collect(COLLECTED);

        const started = await payNowAfter(installation, COLLECTED, 5);

        assert.equal(started.waiting, 1);
        assert.deepEqual(mail.told, [], 'the debit was announced before the failure was told');
        assert.equal(collections.attempts[1].announcedAt, null);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING'), [
            {
                number: invoice.number,
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD,
                params: { attemptKey: collections.attempts[0].attemptKey },
            },
        ]);

        await collect(clockAt(after(COLLECTED, { minutes: 15 })));

        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-failed', 'collection-announced'],
        );
        assert.equal(collections.attempts[1].collectOn, '2026-03-01');
    });

    test('a debit held behind each of two failures is audited for each', async () => {
        quietLog();
        // The first notice of each failure is refused, the second goes out.
        let failureNotices = 0;
        const mail = aMailbox({
            tellRefuses: (notice) => {
                if (notice.kind !== 'collection-failed') return false;
                failureNotices += 1;
                return failureNotices === 1 || failureNotices === 3;
            },
        });
        const installation = await anInvoiceToCollect('sepa_debit', { mail });
        const { collect, gateway, collections, audits } = installation;
        gateway.answers.push(FUNDS_SHORT, FUNDS_SHORT);
        const firstOfMarch = new Date(berlinMidnight('2026-03-01').getTime() + 9 * 3_600_000);
        await collect(COLLECTED);
        await payNowAfter(installation, COLLECTED, 5);
        await collect(clockAt(after(COLLECTED, { minutes: 15 })));
        await collect(clockAt(firstOfMarch));
        assert.equal(collections.attempts[1].status, 'FAILED', 'the premise: failed again');

        await payNowAfter(installation, firstOfMarch, 5);

        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING').map(
                (each) => each.params.attemptKey,
            ),
            [collections.attempts[0].attemptKey, collections.attempts[1].attemptKey],
        );
    });

    test('never announces a debit before a failure another run follows up while the debit is weighed', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit', {
            mail: aMailbox({ tellFailures: 1, tellFailing: 'collection-failed' }),
        });
        const { collect, gateway, mail, collections, notices } = installation;
        gateway.answers.push(FUNDS_SHORT);
        const record = notices.record;
        notices.record = async () => {
            notices.record = record;
            throw new Error('database unreachable');
        };
        await collect(COLLECTED);
        assert.equal(collections.attempts[0].followedUpAt, null, 'the premise: not followed up');
        // The other run records the notice and marks the failure once the
        // notices were read, so what was read of them predates the record.
        const list = notices.listForSubscription;
        notices.listForSubscription = async (subscriptionId) => {
            notices.listForSubscription = list;
            const before = await notices.listForSubscription(subscriptionId);
            await collect(clockAt(after(COLLECTED, { minutes: 5 })));
            return before;
        };

        await payNowAfter(installation, COLLECTED, 5);

        assert.ok(collections.attempts[0].followedUpAt, 'the premise: followed up in between');
        assert.deepEqual(mail.told, [], 'the debit was announced before its failure was told');
        await collect(clockAt(after(COLLECTED, { minutes: 15 })));
        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-failed', 'collection-announced'],
        );
    });

    test('holds back the direct debit the subscriber starts while the run that learned the failure stopped before recording it', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit');
        const { collect, gateway, mail, collections, notices } = installation;
        gateway.answers.push(FUNDS_SHORT);
        const record = notices.record;
        notices.record = async () => {
            notices.record = record;
            throw new Error('database unreachable');
        };
        await collect(COLLECTED);

        await payNowAfter(installation, COLLECTED, 5);
        assert.deepEqual(
            [collections.attempts[1].status, collections.attempts[1].announcedAt, mail.told],
            ['SCHEDULED', null, []],
            'the debit was announced before its failure was even recorded',
        );

        await collect(clockAt(after(COLLECTED, { minutes: 15 })));

        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-failed', 'collection-announced'],
        );
    });
});

describe('runs side by side', () => {
    clockFrom(FIRST_RUN);

    test('two runs that both see a failure tell it once and plan one second charge', async () => {
        quietLog();
        const { collect, gateway, collections, mail } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);

        await Promise.all([collect(FIRST_RUN), collect(FIRST_RUN)]);

        assert.equal(toldOf(mail, 'collection-failed').length, 1);
        assert.deepEqual(
            collections.attempts.map((each) => each.status),
            ['FAILED', 'SCHEDULED'],
        );
    });

    test('two runs on the day a second charge is due send it once', async () => {
        quietLog();
        const { collect, gateway } = await anInvoiceToCollect();
        gateway.answers.push(FUNDS_SHORT);
        await collect(FIRST_RUN);
        const due = clockAt(berlinMidnight('2026-02-08'));

        await Promise.all([collect(due), collect(due)]);

        assert.equal(gateway.collections.length, 2);
    });
});
