// The tax a tenant is told an amount is charged at, before confirming it: the
// treatment the tax adapter decides for the tenant's own subscriber over the
// period the invoice will cover, the file's rate without an adapter, and what
// stands in the way where nothing can be decided yet. Never the adapter's note,
// which is the document's sentence.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { TaxTreatments } from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { FakeSubscriberRepository } from '../dist/testing/index.js';
import { invoicingAdapter } from './helpers/invoice-run.js';
import { TAX_SETTINGS, TEST_TAX_ADAPTER } from './helpers/tax-adapter.js';

const SETTINGS = { ...TAX_SETTINGS, app: { name: 'Test App' } };
const WITHOUT_ADAPTER = { ...SETTINGS, tax: undefined, vatRate: 19 };

const AN_ADDRESS = {
    addressLine1: 'Main Street 1',
    postalCode: '10115',
    city: 'Berlin',
    country: 'DE',
};

/** June 2026, a month the test adapter charges 19 % in. */
const JUNE = {
    from: new Date('2026-06-01T00:00:00.000+02:00'),
    until: new Date('2026-07-01T00:00:00.000+02:00'),
};

/** The day before `until` in Berlin: the last day of a period, which tax-de reads its rate on. */
function lastDayOf(period) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Berlin',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(period.until.getTime() - 1));
}

/** Midnight of `day` in Berlin, summer time from April to October, as the days below need. */
function berlinMidnight(day) {
    const month = Number(day.slice(5, 7));
    return new Date(`${day}T00:00:00.000${month >= 4 && month <= 10 ? '+02:00' : '+01:00'}`);
}

/** The test adapter, with Germany's rate of the second half of 2020 read on the last day. */
const CUT_IN_2020 = {
    ...TEST_TAX_ADAPTER,
    decide(request) {
        const decision = TEST_TAX_ADAPTER.decide(request);
        if (!decision.supported || decision.treatment.kind !== 'standard') return decision;
        const day = lastDayOf(request.period);
        const rate = day >= '2020-07-01' && day <= '2020-12-31' ? 16 : 19;
        return { supported: true, treatment: { ...decision.treatment, rate } };
    },
};

/** The test adapter, with a note on every treatment it decides. */
const NOTING = {
    ...TEST_TAX_ADAPTER,
    decide(request) {
        const decision = TEST_TAX_ADAPTER.decide(request);
        return decision.supported
            ? {
                  supported: true,
                  treatment: {
                      ...decision.treatment,
                      note: 'Steuerschuldnerschaft des Leistungsempfängers',
                  },
              }
            : decision;
    },
};

/**
 * The subscribers of an installation, with one for `tenant-1` of `details`,
 * its VAT number validated where `validated` names it.
 */
async function quoting(
    details,
    { settings = SETTINGS, adapter = TEST_TAX_ADAPTER, validated = null, others = {} } = {},
) {
    const repo = new FakeSubscriberRepository();
    // Created without the adapter, as an operator's import may have: the
    // address a sign-up requires is not what this reads.
    const writer = new SubscriberService(repo, settings);
    const subscriber = await writer.createForTenant('tenant-1', {
        legalName: 'Customer GmbH',
        ...AN_ADDRESS,
        ...details,
    });
    if (validated) {
        await repo.recordVatIdCheck(subscriber.id, {
            vatId: validated,
            checkedAt: new Date('2026-05-30T10:00:00.000Z'),
            valid: true,
            service: 'VIES',
            confirmation: { requestIdentifier: 'R1' },
        });
    }
    for (const [tenantId, theirs] of Object.entries(others)) {
        await writer.createForTenant(tenantId, {
            legalName: `Customer of ${tenantId}`,
            ...AN_ADDRESS,
            ...theirs,
        });
    }
    const taxes = new TaxTreatments(settings, settings.tax ? adapter : null);
    return new SubscriberService(repo, settings, taxes);
}

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the tax a tenant is told, where a tax adapter decides', () => {
    test('a subscriber in Germany: the standard treatment at 19 %', async () => {
        const subscribers = await quoting({});

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'decided',
            kind: 'standard',
            rate: 19,
        });
    });

    test('a business in Austria with a validated number: reverse charge at 0 %', async () => {
        const subscribers = await quoting(
            { country: 'AT', business: true, vatId: 'ATU12345678' },
            { validated: 'ATU12345678' },
        );

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'decided',
            kind: 'reverse-charge',
            rate: 0,
        });
    });

    test('a business in Switzerland: not taxable, at 0 %', async () => {
        const subscribers = await quoting({ country: 'CH', business: true });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'decided',
            kind: 'not-taxable',
            rate: 0,
        });
    });

    test('a small business issuer: the kind the adapter decides, at 0 %', async () => {
        const smallBusiness = {
            ...TEST_TAX_ADAPTER,
            decide: () => ({
                supported: true,
                treatment: {
                    kind: 'small-business',
                    rate: 0,
                    note: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
                    adapter: { name: 'test-tax', version: '3.0.0' },
                },
            }),
        };
        const subscribers = await quoting({}, { adapter: smallBusiness });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'decided',
            kind: 'small-business',
            rate: 0,
        });
    });

    test('the adapter’s note is the document’s, and is not part of the answer', async () => {
        const subscribers = await quoting(
            { country: 'AT', business: true, vatId: 'ATU12345678' },
            { adapter: NOTING, validated: 'ATU12345678' },
        );

        const quoted = await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE);

        assert.deepEqual(Object.keys(quoted).sort(), ['basis', 'kind', 'rate']);
    });

    test('a business in Austria whose number is not validated: undecided, with the adapter’s sentence', async () => {
        const subscribers = await quoting({ country: 'AT', business: true, vatId: 'ATU12345678' });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'undecided',
            missing: [],
            refusal: 'No validated VAT number.',
        });
    });

    test('a consumer in France: undecided, with the adapter’s sentence', async () => {
        const subscribers = await quoting({ country: 'FR' });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'undecided',
            missing: [],
            refusal: 'A consumer outside Germany is not supported.',
        });
    });

    test('an address with gaps: undecided, the gaps named, and the adapter not asked', async () => {
        let asked = 0;
        const counting = {
            ...TEST_TAX_ADAPTER,
            decide(request) {
                asked += 1;
                return TEST_TAX_ADAPTER.decide(request);
            },
        };
        const subscribers = await quoting({ postalCode: null, city: null }, { adapter: counting });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'undecided',
            missing: ['postalCode', 'city'],
            refusal: null,
        });
        assert.equal(asked, 0);
    });

    test('a tenant without a subscriber: undecided, with nothing to name — not an error', async () => {
        const subscribers = await quoting({});

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-without' }, JUNE), {
            basis: 'undecided',
            missing: [],
            refusal: null,
        });
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails, rather than refuses, fails the answer', async () => {
        const failing = {
            ...TEST_TAX_ADAPTER,
            decide() {
                throw new Error('rate table unreadable');
            },
        };
        const subscribers = await quoting({}, { adapter: failing });

        await assert.rejects(
            () => subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE),
            /rate table unreadable/,
        );
    });

    test('each tenant is told the tax of its own subscriber', async () => {
        const subscribers = await quoting(
            {},
            { others: { 'tenant-2': { country: 'CH', business: true } } },
        );

        assert.equal(
            (await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE)).kind,
            'standard',
        );
        assert.equal(
            (await subscribers.quotedTaxFor({ tenantId: 'tenant-2' }, JUNE)).kind,
            'not-taxable',
        );
    });
});

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the rate is the one of the period asked about, read on its last day', () => {
    const SECOND_HALF_OF_2020 = [
        ['ends on 2020-06-30', '2020-06-01', '2020-07-01', 19],
        ['ends on 2020-07-01', '2020-06-02', '2020-07-02', 16],
        ['ends on 2020-12-31', '2020-12-01', '2021-01-01', 16],
        ['ends on 2021-01-01', '2020-12-02', '2021-01-02', 19],
    ];
    for (const [name, from, until, rate] of SECOND_HALF_OF_2020) {
        test(`a period that ${name}: ${rate} %`, async () => {
            const subscribers = await quoting({}, { adapter: CUT_IN_2020 });
            const period = { from: berlinMidnight(from), until: berlinMidnight(until) };

            assert.equal(
                (await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, period)).rate,
                rate,
            );
        });
    }
});

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the tax a tenant is told, without a tax adapter', () => {
    test('the file’s rate, for every subscriber, the record not read', async () => {
        const subscribers = await quoting({ country: 'FR' }, { settings: WITHOUT_ADAPTER });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'file',
            rate: 19,
        });
        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-without' }, JUNE), {
            basis: 'file',
            rate: 19,
        });
    });

    test('a file rate of 0 is said as 0', async () => {
        const subscribers = await quoting({}, { settings: { ...WITHOUT_ADAPTER, vatRate: 0 } });

        assert.deepEqual(await subscribers.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE), {
            basis: 'file',
            rate: 0,
        });
    });
});

// @requirement SC-PRIC-111 — A gross amount due is quoted only where it is the total of its invoice
describe('the gross of an amount charged as one invoice', () => {
    test('is the net plus the tax the invoice computes, rounded once: 11.50 at 19 % is 13.69', async () => {
        const subscribers = await quoting({}, { adapter: invoicingAdapter() });
        const tax = { basis: 'decided', kind: 'standard', rate: 19 };

        assert.equal(subscribers.grossOfOneInvoice(tax, 11.5), 13.69);
    });

    test('is not stated where nothing is added, nothing is charged, or no adapter decided', async () => {
        const subscribers = await quoting({});

        assert.equal(
            subscribers.grossOfOneInvoice(
                { basis: 'decided', kind: 'reverse-charge', rate: 0 },
                50,
            ),
            null,
        );
        assert.equal(
            subscribers.grossOfOneInvoice({ basis: 'decided', kind: 'standard', rate: 19 }, 0),
            null,
        );
        assert.equal(subscribers.grossOfOneInvoice({ basis: 'file', rate: 19 }, 50), null);
        assert.equal(
            subscribers.grossOfOneInvoice(
                { basis: 'undecided', missing: [], refusal: 'No validated VAT number.' },
                50,
            ),
            null,
        );
    });
});

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the taxes of amounts a page lists side by side', () => {
    const SECOND_HALF_OF_2020 = {
        from: berlinMidnight('2020-07-01'),
        until: berlinMidnight('2021-01-01'),
    };
    const FIRST_HALF_OF_2021 = {
        from: berlinMidnight('2021-01-01'),
        until: berlinMidnight('2021-07-01'),
    };

    test('each period is decided on its own, for the tenant’s own subscriber', async () => {
        const subscribers = await quoting(
            {},
            { adapter: CUT_IN_2020, others: { 'tenant-2': { country: 'FR' } } },
        );

        const taxes = await subscribers.quotedTaxesFor({ tenantId: 'tenant-1' }, [
            SECOND_HALF_OF_2020,
            FIRST_HALF_OF_2021,
        ]);

        assert.deepEqual(taxes, [
            { basis: 'decided', kind: 'standard', rate: 16 },
            { basis: 'decided', kind: 'standard', rate: 19 },
        ]);
    });

    test('a refusal and a gap are answered as a confirmation answers them', async () => {
        const refused = await quoting({ country: 'FR' });
        const gaps = await quoting({ city: null });

        assert.deepEqual(await refused.quotedTaxesFor({ tenantId: 'tenant-1' }, [JUNE]), [
            await refused.quotedTaxFor({ tenantId: 'tenant-1' }, JUNE),
        ]);
        assert.deepEqual(await gaps.quotedTaxesFor({ tenantId: 'tenant-1' }, [JUNE]), [
            { basis: 'undecided', missing: ['city'], refusal: null },
        ]);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails leaves the tax out and is logged, rather than failing the list or saying net', async (t) => {
        const failing = {
            ...TEST_TAX_ADAPTER,
            decide() {
                throw new Error('rate table unreadable');
            },
        };
        const subscribers = await quoting({}, { adapter: failing });
        const logged = t.mock.method(Logger.prototype, 'error', () => {});

        const taxes = await subscribers.quotedTaxesFor({ tenantId: 'tenant-1' }, [JUNE]);

        assert.deepEqual(taxes, [undefined]);
        assert.notEqual(logged.mock.calls.length, 0);
        assert.match(logged.mock.calls[0].arguments[0], /tenant-1/);
        assert.match(logged.mock.calls[0].arguments[1], /rate table unreadable/);
    });
});
