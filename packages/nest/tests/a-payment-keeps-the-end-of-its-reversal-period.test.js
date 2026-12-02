// A payment can be taken back for a while — a card payment charged back, a
// direct debit returned — and until then its subscriber keeps the contact data
// a reversal needs. How long is the operator's to say, for each payment method
// (`config/saas.yaml#payments.reversalDays`). The end is decided when the
// payment is recorded, in calendar days of the installation's zone, and kept
// with the payment: midnight after the last of those days, so a page that
// names the day names a day on which the payment can still be reversed at any
// hour.

import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { PaymentGatewayRegistry } from '../dist/payments/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    ISSUED,
    aCollectingInstallation,
    after,
    clockAt,
    clockFrom,
} from './helpers/invoice-collection.js';
import { MAIN_ACCOUNT, REVERSAL_DAYS, ScriptedGateway } from './helpers/payments.js';

/** The day a direct debit mailed at the first run is collected from: 15 February, 00:00 in Berlin. */
const DEBIT_DAY = new Date('2026-02-14T23:00:00.000Z');

/**
 * The settings of the collecting installation with its reversal periods, its
 * zone and what its account offers changed. An account that offers a method
 * needs that method's period to start at all, so an installation that lacks
 * one for direct debits offers cards alone — and may still hold direct debits.
 */
const settingsWith = ({
    reversalDays,
    timeZone = COLLECTING_SETTINGS.timeZone,
    methods = ['card', 'sepa_debit'],
    takesNew = true,
}) => ({
    ...COLLECTING_SETTINGS,
    // `null` for an installation that names no zone.
    timeZone: timeZone ?? undefined,
    payments: {
        ...COLLECTING_SETTINGS.payments,
        newPaymentMethods: takesNew ? COLLECTING_SETTINGS.payments.newPaymentMethods : undefined,
        accounts: { [MAIN_ACCOUNT]: { provider: 'stripe', methods } },
        reversalDays,
    },
});

/** An installation that offers cards alone and names a period for them alone. */
const CARDS_ALONE = settingsWith({ reversalDays: { card: 120 }, methods: ['card'] });

/** The registry of an installation with `settings`, its one account bound. */
const registryOf = (settings) =>
    new PaymentGatewayRegistry(settings, { [MAIN_ACCOUNT]: new ScriptedGateway('stripe') });

/**
 * An installation whose subscriber pays by `method`, its invoice collected and
 * paid: a card at the first run, a direct debit on the day it announced.
 */
async function aPaymentBy(method, settings = COLLECTING_SETTINGS) {
    const installation = aCollectingInstallation({ settings });
    const paying = await installation.aPayingSubscriber('t1', method);
    const invoice = await installation.anInvoiceMailed(paying.subscriber.id, ISSUED);
    const paidAt = method === 'card' ? FIRST_RUN : DEBIT_DAY;
    clockAt(paidAt);
    await installation.collect(paidAt);
    await installation.collect(clockAt(after(paidAt, { minutes: 15 })));
    const [payment] = await installation.payments.listPaymentsByInvoice(invoice.id);
    assert.ok(payment, 'the invoice was not paid');
    return { ...installation, ...paying, invoice, payment };
}

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a payment recorded in an installation in Berlin', () => {
    // 06:30 on 1 February 2026 in Berlin.
    clockFrom(FIRST_RUN);

    test('by card keeps midnight after the last of its 120 days there', async () => {
        const { payment } = await aPaymentBy('card');

        // 1 February + 120 days is 1 June; midnight after it in Berlin, in
        // summer time, is 22:00 UTC that day.
        assert.equal(REVERSAL_DAYS.card, 120);
        assert.deepEqual(payment.reversibleUntil, new Date('2026-06-01T22:00:00.000Z'));
    });

    test('by direct debit keeps midnight after the last of its 397 days there', async () => {
        const { payment } = await aPaymentBy('sepa_debit');

        // Collected on 15 February 2026; + 397 days is 19 March 2027; midnight
        // after it in Berlin, in winter time, is 23:00 UTC that day.
        assert.equal(REVERSAL_DAYS.sepa_debit, 397);
        assert.deepEqual(payment.reversibleUntil, new Date('2027-03-19T23:00:00.000Z'));
    });

    test('keeps its end where the operator shortens the period afterwards', async () => {
        const { payment, payments, invoice } = await aPaymentBy('card');

        // The same payments, read by an installation that now says 60 days.
        const shortened = registryOf(settingsWith({ reversalDays: { card: 60, sepa_debit: 60 } }));
        assert.deepEqual(
            shortened.reversalPeriodEndOf('card', payment.recordedAt).reversibleUntil,
            new Date('2026-04-02T22:00:00.000Z'),
            'the shortened period would end earlier',
        );
        const [kept] = await payments.listPaymentsByInvoice(invoice.id);
        assert.deepEqual(kept.reversibleUntil, new Date('2026-06-01T22:00:00.000Z'));
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the end of a reversal period', () => {
    const berlin = registryOf(settingsWith({ reversalDays: REVERSAL_DAYS }));
    const endOf = (registry, type, recordedAt) =>
        registry.reversalPeriodEndOf(type, new Date(recordedAt)).reversibleUntil.toISOString();

    test('is counted from the day the payment was recorded on in the installation’s zone', () => {
        // Half past midnight on 2 July in Berlin is still 1 July in UTC:
        // 2 July + 120 days is 30 October, and midnight after it is in winter
        // time.
        assert.equal(endOf(berlin, 'card', '2026-07-01T22:30:00.000Z'), '2026-10-30T23:00:00.000Z');
    });

    test('is midnight there whatever the clocks did in between', () => {
        // Recorded in winter time, ending in summer time, and the other way.
        assert.equal(endOf(berlin, 'card', '2026-01-15T10:00:00.000Z'), '2026-05-15T22:00:00.000Z');
        assert.equal(endOf(berlin, 'card', '2026-08-15T10:00:00.000Z'), '2026-12-13T23:00:00.000Z');
    });

    test('ends at midnight after a day the clocks made shorter or longer', () => {
        const thirty = registryOf(settingsWith({ reversalDays: { card: 30, sepa_debit: 30 } }));

        // 27 February + 30 days is 29 March, a day of 23 hours in Berlin;
        // midnight after it is in summer time.
        assert.equal(endOf(thirty, 'card', '2026-02-27T12:00:00.000Z'), '2026-03-29T22:00:00.000Z');
        // 25 September + 30 days is 25 October, a day of 25 hours; midnight
        // after it is in winter time.
        assert.equal(endOf(thirty, 'card', '2026-09-25T08:00:00.000Z'), '2026-10-25T23:00:00.000Z');
    });

    test('is counted in UTC where the installation names no zone', () => {
        const utc = registryOf(settingsWith({ reversalDays: REVERSAL_DAYS, timeZone: null }));

        // 1 July in UTC + 120 days is 29 October.
        assert.equal(endOf(utc, 'card', '2026-07-01T22:30:00.000Z'), '2026-10-30T00:00:00.000Z');
    });

    test('is the same for every moment of the day the payment was recorded on', () => {
        // The first and the last millisecond of 1 February 2026 in Berlin.
        assert.equal(endOf(berlin, 'card', '2026-01-31T23:00:00.000Z'), '2026-06-01T22:00:00.000Z');
        assert.equal(endOf(berlin, 'card', '2026-02-01T22:59:59.999Z'), '2026-06-01T22:00:00.000Z');
        // And the first of the next day ends a day later.
        assert.equal(endOf(berlin, 'card', '2026-02-01T23:00:00.000Z'), '2026-06-02T22:00:00.000Z');
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a payment by a method the installation names no period for', () => {
    clockFrom(FIRST_RUN);

    test('keeps the longest period the installation names, and the log names the key', async () => {
        const warnings = [];
        mock.method(Logger.prototype, 'warn', (message) => warnings.push(String(message)));
        const { payment } = await aPaymentBy('sepa_debit', CARDS_ALONE);
        mock.restoreAll();

        // Collected on 15 February; + 120 days is 15 June.
        assert.deepEqual(payment.reversibleUntil, new Date('2026-06-15T22:00:00.000Z'));
        const named = warnings.filter((message) =>
            message.includes('payments.reversalDays.sepa_debit'),
        );
        assert.equal(named.length, 1, warnings.join('\n'));
        assert.match(named[0], /120 days/);
    });

    test('is never given a shorter period than another method’s', () => {
        const registry = registryOf(CARDS_ALONE);

        assert.deepEqual(registry.reversalPeriodEndOf('sepa_debit', FIRST_RUN).period, {
            days: 120,
            source: 'longest-configured',
        });
        assert.deepEqual(registry.reversalPeriodEndOf('card', FIRST_RUN).period, {
            days: 120,
            source: 'configured',
        });
    });

    test('keeps the longest period known where the installation names none at all', () => {
        // An installation that takes no new payment methods offers none.
        const registry = registryOf(settingsWith({ reversalDays: {}, takesNew: false }));
        const { period, reversibleUntil } = registry.reversalPeriodEndOf('card', FIRST_RUN);

        assert.deepEqual(period, { days: 397, source: 'longest-known' });
        assert.deepEqual(reversibleUntil, new Date('2027-03-05T23:00:00.000Z'));
    });
});

// @requirement SC-CFG-039 — A start is refused while a payment method it takes has no reversal period
describe('a start', () => {
    clockFrom(FIRST_RUN);

    /** An installation whose direct debit was sent on its day and is not settled. */
    async function aDebitOnItsWay(settings) {
        const installation = aCollectingInstallation({ settings });
        const paying = await installation.aPayingSubscriber('t1', 'sepa_debit');
        await installation.anInvoiceMailed(paying.subscriber.id, ISSUED);
        installation.gateway.answers.push({ status: 'pending', paymentRef: 'pi_1' });
        clockAt(DEBIT_DAY);
        await installation.collect(DEBIT_DAY);
        assert.deepEqual(await installation.collections.typesInUse(), ['sepa_debit']);
        return installation;
    }

    test('is refused while an attempt that is open collects by a method without a period, naming the key', async () => {
        const { collection } = await aDebitOnItsWay(CARDS_ALONE);

        await assert.rejects(
            () => collection.onApplicationBootstrap(),
            (error) => {
                assert.match(error.message, /payments\.reversalDays\.sepa_debit/);
                assert.match(error.message, /Collections that are open collect by 'sepa_debit'/);
                return true;
            },
        );
    });

    test('is refused for an attempt that is planned and not sent yet as well', async () => {
        // An installation that offers direct debits alone, and a card from before.
        const installation = aCollectingInstallation({
            settings: settingsWith({ reversalDays: { sepa_debit: 397 }, methods: ['sepa_debit'] }),
        });
        const paying = await installation.aPayingSubscriber('t1', 'card');
        await installation.anInvoiceMailed(paying.subscriber.id, ISSUED);
        // The card has no funds: a second attempt is planned for a later day.
        installation.gateway.answers.push({
            status: 'failed',
            paymentRef: 'pi_1',
            reason: 'insufficient-funds',
            gatewayCode: 'insufficient_funds',
        });
        mock.method(Logger.prototype, 'warn', () => {});
        await installation.collect(FIRST_RUN);
        mock.restoreAll();
        assert.deepEqual(
            installation.collections.attempts.map((each) => each.status),
            ['FAILED', 'SCHEDULED'],
            'the premise: a second attempt planned for a later day',
        );

        await assert.rejects(
            () => installation.collection.onApplicationBootstrap(),
            /Collections that are open collect by 'card', and config\/saas\.yaml#payments\.reversalDays\.card/,
        );
    });

    test('names an account the file no longer names and the missing period in one message', async () => {
        const { collection, collections } = await aDebitOnItsWay(CARDS_ALONE);
        collections.attempts[0].gatewayAccount = 'stripe-old';

        await assert.rejects(
            () => collection.onApplicationBootstrap(),
            (error) => {
                assert.match(error.message, /Collections not settled are held at 'stripe-old'/);
                assert.match(error.message, /payments\.reversalDays\.sepa_debit/);
                return true;
            },
        );
    });

    test('goes ahead where that method has its period', async () => {
        const { collection } = await aDebitOnItsWay(COLLECTING_SETTINGS);

        await collection.onApplicationBootstrap();
    });

    test('goes ahead once the attempt is settled, though the method has no period', async () => {
        mock.method(Logger.prototype, 'warn', () => {});
        const { collection, collections } = await aPaymentBy('sepa_debit', CARDS_ALONE);
        mock.restoreAll();
        assert.deepEqual(await collections.typesInUse(), []);

        await collection.onApplicationBootstrap();
    });
});
