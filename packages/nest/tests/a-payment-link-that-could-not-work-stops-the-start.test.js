// The start of an installation whose `payments.invoicePaymentLink` describes a
// link that could not work. The subscriber it is mailed to has no other way to
// pay, so a wrong address is found at the start and named by its key.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { PlanCatalogValidationError, loadPlanCatalogFromString } from '../dist/billing/index.js';
import { PaymentGatewayRegistry } from '../dist/payments/index.js';
import { COLLECTING_SETTINGS } from './helpers/invoice-collection.js';
import { MAIN_ACCOUNT, ScriptedGateway } from './helpers/payments.js';

const LINK = {
    url: 'https://app.example.com/api/v1/public/payment-links',
    returnUrl: 'https://app.example.com/zahlung',
};

/** The start of an installation with `link` configured, its form returning to `app.example.com`. */
const start =
    (link, payments = {}) =>
    () =>
        new PaymentGatewayRegistry(
            {
                ...COLLECTING_SETTINGS,
                payments: {
                    ...COLLECTING_SETTINGS.payments,
                    returnUrlOrigins: ['https://app.example.com', 'http://localhost:9000'],
                    invoicePaymentLink: link && { ...LINK, ...link },
                    ...payments,
                },
            },
            { [MAIN_ACCOUNT]: new ScriptedGateway('stripe') },
        );

/** The sentences a start is refused with. */
function refusalOf(starting) {
    let sentences = [];
    assert.throws(starting, (error) => {
        const [title, ...rest] = error.message.split('\n- ');
        assert.equal(title, 'Payments cannot start:');
        sentences = rest;
        return true;
    });
    return sentences;
}

describe('an installation starts', () => {
    for (const [what, link] of [
        ['without payment links', undefined],
        ['with the address of the route behind its prefix', {}],
        [
            'with the address of the route at its origin',
            { url: 'https://a.example/public/payment-links' },
        ],
        ['over http: on localhost', { url: 'http://localhost:3000/public/payment-links' }],
        ['over http: on 127.0.0.1', { url: 'http://127.0.0.1:3000/public/payment-links' }],
        [
            'with a return page over http: whose origin it names',
            { returnUrl: 'http://localhost:9000/' },
        ],
        [
            'with a return page of a hash router',
            { returnUrl: 'https://app.example.com/?a=1#/zahlung' },
        ],
        [
            'with a return page whose origin names its default port',
            { returnUrl: 'https://app.example.com:443/zahlung' },
        ],
    ]) {
        test(what, () => {
            assert.doesNotThrow(start(link));
        });
    }
});

describe('a start is refused where a payment link could not work', () => {
    for (const [what, link, names] of [
        [
            'over http: on another host',
            { url: 'http://app.example.com/public/payment-links' },
            'url is at',
        ],
        [
            'over http: on a host that begins as localhost does',
            { url: 'http://localhost.evil.test/public/payment-links' },
            'url is at',
        ],
        ['whose address is a path alone', { url: '/public/payment-links' }, 'url is no absolute'],
        [
            'whose address is of another scheme',
            { url: 'ftp://app.example.com/public/payment-links' },
            'url is no absolute',
        ],
        [
            'whose address holds a line break',
            { url: 'https://app.example\n.com/public/payment-links' },
            'url is no absolute',
        ],
        ['whose address has a query', { url: `${LINK.url}?token=` }, 'url names a query'],
        ['whose address has an empty query', { url: `${LINK.url}?` }, 'url names a query'],
        ['whose address has a fragment', { url: `${LINK.url}#x` }, 'url names a query'],
        [
            'whose address has credentials',
            { url: 'https://user:pw@app.example.com/public/payment-links' },
            'url names a query',
        ],
        [
            'whose address lacks the route',
            { url: 'https://app.example.com/api/v1' },
            "url leads to '/api/v1'",
        ],
        ['whose address ends with a slash', { url: `${LINK.url}/` }, 'url leads to'],
        [
            'whose address ends as the route does, without its first slash',
            { url: 'https://app.example.com/xpublic/payment-links' },
            'url leads to',
        ],
        [
            'whose return page is a path alone',
            { returnUrl: '/zahlung' },
            'returnUrl is no absolute',
        ],
        [
            'whose return page is no web address',
            { returnUrl: 'javascript:alert(1)' },
            'returnUrl is no absolute',
        ],
        [
            'whose return page is at an origin that only begins with a named one',
            { returnUrl: 'https://app.example.com.evil.test/zahlung' },
            "returnUrl is at 'https://app.example.com.evil.test'",
        ],
        [
            'whose return page is at another port',
            { returnUrl: 'https://app.example.com:8443/zahlung' },
            'returnUrl is at',
        ],
        [
            'whose return page is over another scheme',
            { returnUrl: 'http://app.example.com/zahlung' },
            'returnUrl is at',
        ],
    ]) {
        test(what, () => {
            const [sentence, ...others] = refusalOf(start(link));
            assert.deepEqual(others, []);
            assert.ok(
                sentence.startsWith(`config/saas.yaml#payments.invoicePaymentLink.${names}`),
                sentence,
            );
        });
    }

    test('without an account its page could be opened at', () => {
        assert.deepEqual(refusalOf(start({}, { newPaymentMethods: undefined })), [
            'config/saas.yaml#payments.invoicePaymentLink is given, and ' +
                'config/saas.yaml#payments.newPaymentMethods names no account: a payment link ' +
                'opens its page at that account.',
        ]);
    });

    test('with every reason at once, and no credentials among them', () => {
        const sentences = refusalOf(
            start({ url: 'http://user:secret@app.example.com/api?x=1', returnUrl: 'nowhere' }),
        );
        assert.equal(sentences.length, 4);
        assert.doesNotMatch(sentences.join('\n'), /secret/);
    });
});

describe('the file', () => {
    const load = (block) =>
        loadPlanCatalogFromString(
            `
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
  accounts: { main: { provider: stripe, methods: [card] } }
  reversalDays: { card: 120 }
  invoicePaymentLink: ${block}
`,
            { source: 'saas.yaml' },
        );

    test('names both addresses of a payment link', () => {
        const { payments } = load(`{ url: '${LINK.url}', returnUrl: '${LINK.returnUrl}' }`);
        assert.deepEqual(payments.invoicePaymentLink, LINK);
    });

    test('leaves an address without the route to the start, which says what it lacks', () => {
        assert.doesNotThrow(() =>
            load(`{ url: 'https://a.example/', returnUrl: '${LINK.returnUrl}' }`),
        );
    });

    for (const [what, block, named] of [
        ['the return page', `{ url: '${LINK.url}' }`, /invoicePaymentLink.*returnUrl/s],
        [
            'the address of the route',
            `{ returnUrl: '${LINK.returnUrl}' }`,
            /invoicePaymentLink.*url/s,
        ],
    ]) {
        test(`is refused without ${what}`, () => {
            assert.throws(
                () => load(block),
                (error) => error instanceof PlanCatalogValidationError && named.test(error.message),
            );
        });
    }

    test('is refused for a key a payment link does not have', () => {
        assert.throws(
            () => load(`{ url: '${LINK.url}', returnUrl: '${LINK.returnUrl}', usableDays: 30 }`),
            /usableDays/,
        );
    });
});
