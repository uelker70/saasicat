// How long a payment can still be reversed is the operator's to say, for each
// payment method, in `config/saas.yaml#payments.reversalDays`: SaaSiCat cannot
// observe it, and a deleted tenant's subscriber keeps its contact data until
// its payments are past it. There is no default, so the file is refused for a
// period that is no whole number of days, and a start for a payment method it
// takes — offered for new payment methods, or still in use — without one. Each
// refusal names the key to write.

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { PlanCatalogValidationError, loadPlanCatalogFromString } from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { FakeSubscriberRepository } from '../dist/testing/index.js';
import {
    MAIN_ACCOUNT,
    MemoryPaymentMethods,
    closePaymentsApps,
    confirmation,
    paymentsApp,
    paymentsCatalog,
} from './helpers/payments.js';

afterEach(closePaymentsApps);

const FILE = `
schemaVersion: 1
app: { name: Demo App }
currency: EUR
vatRate: 19
tenantBilling:
  cancellationNoticeDays: { monthly: 0, yearly: 0 }
  selfServiceBlockedPlans: { asTarget: [], asSource: [] }
  orderlyRetirement: { termsConfirmed: false }
  endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] }
issuer: { legalName: Example GmbH, country: DE, vatId: DE123456789 }
plans:
  - { id: BASIC, name: Basic, monthlyNet: 10, yearlyNet: 100, features: [], quotas: { users: 1 } }
payments:
  newPaymentMethods: main
  returnUrlOrigins: ['https://app.example.com']
  accounts: { main: { provider: stripe, methods: [card, sepa_debit] } }
`;

const fileWith = (reversalDays) =>
    reversalDays === undefined ? FILE : `${FILE}  reversalDays: ${reversalDays}\n`;

const load = (reversalDays) =>
    loadPlanCatalogFromString(fileWith(reversalDays), { source: 'saas.yaml' });

/** The message a refused file is refused with. */
function refusal(reversalDays) {
    try {
        load(reversalDays);
    } catch (error) {
        assert.ok(error instanceof PlanCatalogValidationError, String(error));
        return error.message;
    }
    assert.fail('the file loaded');
}

// @requirement SC-CFG-039 — A start is refused while a payment method it takes has no reversal period
describe('the file', () => {
    test('is refused without a reversal period, naming the key', () => {
        assert.match(refusal(undefined), /payments\.reversalDays/);
    });

    for (const [what, value, named] of [
        ['a period of no days', '{ card: 0 }', /payments\.reversalDays\.card/],
        ['part of a day', '{ card: 1.5 }', /payments\.reversalDays\.card/],
        ['days written as text', "{ card: '120' }", /payments\.reversalDays\.card/],
        ['a payment method SaaSiCat does not take', '{ paypal: 10 }', /paypal/],
    ]) {
        test(`is refused for ${what}`, () => {
            assert.match(refusal(value), named);
        });
    }

    for (const [what, value, expected] of [
        ['a period of one day', '{ card: 1, sepa_debit: 397 }', { card: 1, sepa_debit: 397 }],
        ['no period at all, which the start decides on', '{}', {}],
    ]) {
        test(`takes ${what}`, () => {
            assert.deepEqual(load(value).payments.reversalDays, expected);
        });
    }
});

const BOTH = {
    newPaymentMethods: MAIN_ACCOUNT,
    accounts: { [MAIN_ACCOUNT]: { provider: 'stripe', methods: ['card', 'sepa_debit'] } },
};

/** A subscriber with a payment method of `type` at `account`, confirmed at `at`. */
async function holding(stores, { type, ref, at, account = 'stripe-old' }) {
    const subscriber =
        stores.subscriber ??
        (await new SubscriberService(stores.subscribers, paymentsCatalog()).createForTenant(
            'tenant-1',
            { legalName: 'Meier GmbH' },
        ));
    stores.subscriber = subscriber;
    const card = confirmation({ eventId: ref, sessionRef: ref, subject: {} }).paymentMethod;
    const method =
        type === 'card'
            ? { ...card, paymentMethodRef: ref }
            : {
                  ...card,
                  paymentMethodRef: ref,
                  type: 'sepa_debit',
                  brand: null,
                  expiryMonth: null,
                  expiryYear: null,
                  bankCode: '37040044',
                  mandateReference: `MANDATE-${ref}`,
              };
    await stores.methods.recordConfirmed({
        ...method,
        subscriberId: subscriber.id,
        gatewayAccount: account,
        provider: 'stripe',
        confirmedAt: new Date(at),
    });
}

/** An old account that takes no new payment methods, beside the one that offers cards only. */
const WITH_AN_OLD_ACCOUNT = (reversalDays) =>
    paymentsCatalog({
        newPaymentMethods: MAIN_ACCOUNT,
        reversalDays,
        accounts: {
            [MAIN_ACCOUNT]: { provider: 'stripe', methods: ['card'] },
            'stripe-old': { provider: 'stripe' },
        },
    });

// @requirement SC-CFG-039 — A start is refused while a payment method it takes has no reversal period
describe('the start', () => {
    test('is refused while a method offered for new payment methods has no period, naming it', async () => {
        await assert.rejects(
            paymentsApp({ catalog: paymentsCatalog({ ...BOTH, reversalDays: { card: 120 } }) }),
            (error) =>
                /'stripe-main' offers 'sepa_debit' for new payment methods, and config\/saas\.yaml#payments\.reversalDays\.sepa_debit does not say/.test(
                    error.message,
                ) && !/reversalDays\.card/.test(error.message),
        );
    });

    test('names every offered method without a period at once', async () => {
        await assert.rejects(
            paymentsApp({ catalog: paymentsCatalog({ ...BOTH, reversalDays: {} }) }),
            (error) =>
                /reversalDays\.card/.test(error.message) &&
                /reversalDays\.sepa_debit/.test(error.message),
        );
    });

    test('is refused for a catalogue handed over in code with no periods at all', async () => {
        const catalog = paymentsCatalog(BOTH);
        delete catalog.payments.reversalDays;
        await assert.rejects(
            paymentsApp({ catalog }),
            (error) =>
                /reversalDays\.card/.test(error.message) &&
                /reversalDays\.sepa_debit/.test(error.message),
        );
    });

    test('is refused while a direct debit is in use at an account that offers none, naming it', async () => {
        const stores = {
            methods: new MemoryPaymentMethods(),
            subscribers: new FakeSubscriberRepository(),
        };
        await holding(stores, { type: 'sepa_debit', ref: 'pm_debit', at: '2026-09-01T08:00:00Z' });

        await assert.rejects(
            paymentsApp({ ...stores, catalog: WITH_AN_OLD_ACCOUNT({ card: 120 }) }),
            /Payment methods in use are 'sepa_debit', and config\/saas\.yaml#payments\.reversalDays\.sepa_debit does not say/,
        );
    });

    test('goes ahead once that direct debit was replaced by a card', async () => {
        const stores = {
            methods: new MemoryPaymentMethods(),
            subscribers: new FakeSubscriberRepository(),
        };
        await holding(stores, { type: 'sepa_debit', ref: 'pm_debit', at: '2026-09-01T08:00:00Z' });
        await holding(stores, { type: 'card', ref: 'pm_card', at: '2026-09-02T08:00:00Z' });

        await paymentsApp({ ...stores, catalog: WITH_AN_OLD_ACCOUNT({ card: 120 }) });
    });

    test('goes ahead with a period of one day for every method it takes', async () => {
        await paymentsApp({
            catalog: paymentsCatalog({ ...BOTH, reversalDays: { card: 1, sepa_debit: 397 } }),
        });
    });

    test('goes ahead with no period where it takes no payment method and none is in use', async () => {
        await paymentsApp({
            catalog: paymentsCatalog({
                reversalDays: {},
                accounts: { [MAIN_ACCOUNT]: { provider: 'stripe' } },
            }),
        });
    });
});
