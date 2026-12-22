// A former customer of an installation that collects its invoices, with the
// run that reduces it — the fixture of the suites about what a subscriber
// keeps once its tenants are gone.

import { gatewayCustomersToForget } from '@saasicat/core';

import {
    InstallationMarkService,
    SubscriberClaimsReadingService,
    SubscriberShrinkService,
} from '../../dist/billing/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriberShrinkRepository,
    FakeTransactionRunner,
} from '../../dist/testing/index.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    ISSUED,
    aCollectingInstallation,
    after,
    clockAt,
    paymentMethodOf,
} from './invoice-collection.js';
import { succeeded } from './money-events.js';
import { MAIN_ACCOUNT } from './payments.js';
import { aQuietLogger } from './tenant-deletion.js';

/** When the tenant of the subscriber was deleted and its link ended. */
export const UNLINKED = new Date('2026-03-31T22:00:00.000Z');
/** A moment long after every reversal period of a payment made in February 2026. */
export const LATER = new Date('2027-06-01T08:00:00.000Z');
/** An account from before, which the installation still names. */
export const OLD_ACCOUNT = 'stripe-old';

/** The payment methods in memory as a reduction's store reads and deletes them. */
const gatewayCustomersIn = (paymentMethods) => ({
    customersOf: (subscriberId) =>
        gatewayCustomersToForget(
            paymentMethods.rows.filter((row) => row.subscriberId === subscriberId),
            paymentMethods.setups.filter((setup) => setup.subscriberId === subscriberId),
        ),
    forget(subscriberId, customers) {
        const theirs = (row) =>
            row.subscriberId === subscriberId &&
            customers.some(
                (customer) =>
                    customer.gatewayAccount === row.gatewayAccount &&
                    customer.customerRef === row.customerRef,
            );
        const deleted = {
            paymentMethods: paymentMethods.rows.filter(theirs).length,
            paymentMethodSetups: paymentMethods.setups.filter(theirs).length,
        };
        paymentMethods.rows = paymentMethods.rows.filter((row) => !theirs(row));
        paymentMethods.setups = paymentMethods.setups.filter((setup) => !theirs(setup));
        return deleted;
    },
});

/** A gateway that notes each customer it is asked to forget, and answers as `answer` says. */
function aGateway(asked, name, answer = async () => {}) {
    return {
        provider: 'stripe',
        async forgetCustomer(input) {
            asked.push([name, input.customerRef, [...input.paymentMethodRefs]]);
            await answer(input);
        },
    };
}

/**
 * An installation with one former customer: charged its February by card,
 * paid at the first run, its tenant deleted since, a notice it was sent kept
 * with its recipients — and the run over its stores, in a database marked as
 * this installation's unless `marked` says otherwise. `answers` are what the
 * gateways answer, by account; `accounts` the accounts the installation names.
 * `brings` is what the payment brings where it is not all the invoice owes.
 */
export async function aFormerCustomer({
    marked = true,
    answers = {},
    accounts = [MAIN_ACCOUNT, OLD_ACCOUNT],
    audits = [],
    paid = true,
    brings = null,
} = {}) {
    const installation = aCollectingInstallation();
    const { subscriber } = await installation.aPayingSubscriber('t1', 'card');
    const invoice = await installation.anInvoiceMailed(subscriber.id, ISSUED);
    if (paid) {
        clockAt(FIRST_RUN);
        if (brings !== null) installation.gateway.answers.push(succeeded(invoice, 'pi_1', brings));
        await installation.collect(FIRST_RUN);
        await installation.collect(clockAt(after(FIRST_RUN, { minutes: 15 })));
    }
    const [payment = null] = await installation.payments.listPaymentsByInvoice(invoice.id);
    const key = {
        tenantId: 't1',
        subscriptionId: 'sub-t1',
        kind: 'version-offered',
        subject: 'v2',
    };
    const notice = await installation.notices.claim(key, {}, FIRST_RUN, FIRST_RUN);
    await installation.notices.confirm(
        notice.id,
        notice.claimedAt,
        { recipients: ['owner@t1.example', 'billing@t1.example'], channel: 'email' },
        FIRST_RUN,
    );
    await installation.subscriberRepository.unlinkTenant('t1', UNLINKED);

    const marks = new FakeInstallationMarkRepository();
    if (marked) {
        await marks.markIfUnmarked({
            identifier: THIS_INSTALLATION,
            markedAt: UNLINKED,
            markedBy: 'cli:ops',
        });
    }
    const asked = [];
    const gateways = Object.fromEntries(
        accounts.map((name) => [name, aGateway(asked, name, answers[name])]),
    );
    const registry = {
        account: (name) =>
            gateways[name] ? { name, provider: 'stripe', gateway: gateways[name] } : null,
    };
    const shrinks = new FakeSubscriberShrinkRepository(
        installation.subscriberRepository,
        gatewayCustomersIn(installation.paymentMethods),
    );
    const ledger = {
        listBySubscriber: async (subscriberId) =>
            installation.journal.filter((charge) => charge.subscriberId === subscriberId),
    };
    const claims = new SubscriberClaimsReadingService(
        installation.subscriberRepository,
        shrinks,
        ledger,
        installation.store,
        installation.payments,
        COLLECTING_SETTINGS,
    );
    /** A run over these stores, as one instance makes it. */
    const anInstance = (reading = claims, transactions = new FakeTransactionRunner()) => {
        const service = new SubscriberShrinkService(
            shrinks,
            reading,
            installation.subscriberRepository,
            transactions,
            installation.notices,
            new InstallationMarkService(marks, THIS_INSTALLATION, null),
            COLLECTING_SETTINGS,
            registry,
            null,
            { log: async (entry) => audits.push(entry) },
        );
        service.logger = aQuietLogger();
        return service;
    };
    const service = anInstance();
    const id = subscriber.id;
    return {
        ...installation,
        subscriber,
        invoice,
        payment,
        id,
        marks,
        registry,
        asked,
        shrinks,
        claims,
        audits,
        service,
        anInstance,
        said: service.logger.said,
        /** The run at `now`, with the clock there. */
        run: (now = LATER) => service.shrinkDue(clockAt(now)),
        kept: () => installation.subscriberRepository.findById(id),
        methods: () => installation.paymentMethods.rows.filter((row) => row.subscriberId === id),
        reductions: () => shrinks.listFor(id),
        /** A payment method of the subscriber's at the account from before. */
        async anOlderMethod() {
            await installation.paymentMethods.recordConfirmed({
                ...paymentMethodOf(id, 'sepa_debit'),
                gatewayAccount: OLD_ACCOUNT,
                customerRef: 'cus_old',
                paymentMethodRef: 'pm_old',
            });
        },
    };
}
