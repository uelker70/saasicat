// Whether a subscriber with no live tenant still keeps its contact data and
// payment methods: decided once from what is left between it and the
// operator — a charge not yet on an invoice, an invoice that still owes, an
// amount still to be refunded, a refund the gateway has not settled, a payment
// that can still be reversed — for the run that reduces the subscriber and for
// the record that shows why it has not.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    SHRUNK_CONTACT_FIELDS,
    SUBSCRIBER_CONTACT_FIELDS,
    invoiceStandingsOf,
    reversalPeriodOf,
    subscriberClaimsOf,
    subscriberShrinkStatusOf,
    subscriberShrinkVerdict,
} from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const CLOCK = { today: '2026-11-01', timeZone: BERLIN };
const NOW = new Date('2026-11-01T12:00:00.000Z');
const at = (iso) => new Date(iso);

function charge(id, amountNet, { bookedAt = '2026-10-01T00:00:00Z', contractId = 'c-1' } = {}) {
    return {
        id,
        subscriberId: 's-1',
        tenantId: 't-1',
        subscriptionId: `sub-of-${contractId}`,
        contractId,
        contractLineItemId: `line-${id}`,
        origin: 'plan',
        source: 'plan',
        sourceRef: 'sub-1',
        periodStart: at('2026-10-01T00:00:00Z'),
        periodEnd: at('2026-11-01T00:00:00Z'),
        currency: 'EUR',
        amountNet,
        bookedAt: at(bookedAt),
        correction: null,
        createdAt: at(bookedAt),
    };
}

function invoice(id, totalGross, { correction = null } = {}) {
    return {
        id,
        number: `R-${id}`,
        totalGross,
        dueDate: '2026-11-15',
        correction,
        currency: 'EUR',
    };
}

function correcting(kind, of) {
    return { kind, of: { invoiceId: of, number: `R-${of}`, issueDate: '2026-10-01' }, reason: 'x' };
}

function settlement(invoiceId, kind, amount, recordedAt = '2026-10-05T08:00:00Z') {
    return { invoiceId, kind, amount, recordedAt: at(recordedAt), payment: { id: 'pay-1' } };
}

function credit(id, open, origin = { kind: 'payment', paymentId: 'pay-1' }) {
    return {
        credit: {
            id,
            subscriberId: 's-1',
            tenantId: 't-1',
            amount: open,
            currency: 'EUR',
            origin,
            createdAt: at('2026-10-05T08:00:00Z'),
        },
        entries: [],
        open,
    };
}

function refund(id, amount, status = 'PENDING') {
    return { id, amount, currency: 'EUR', status };
}

function payment(id, reversibleUntil) {
    return { id, reversibleUntil: at(reversibleUntil) };
}

/** The claims left by `inputs`, everything not named empty, read at `NOW`. */
function claimsOf({
    charges = [],
    invoices = [],
    settlements = [],
    credits = [],
    refunds = [],
    payments = [],
    now = NOW,
} = {}) {
    return subscriberClaimsOf({
        uninvoicedCharges: charges,
        invoices: invoiceStandingsOf({ invoices, settlements, credits, writeOffs: [] }, CLOCK),
        credits,
        refunds,
        payments,
        now,
    });
}

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what is left between a subscriber and the operator', () => {
    test('is nothing where nothing is left', () => {
        assert.deepEqual(claimsOf(), []);
    });

    describe('a charge not yet on an invoice', () => {
        test('is a claim until an invoice names it', () => {
            assert.deepEqual(claimsOf({ charges: [charge('ch-1', 49)] }), [
                {
                    kind: 'charge-to-invoice',
                    subscriptionId: 'sub-of-c-1',
                    bookedAt: at('2026-10-01T00:00:00Z'),
                },
            ]);
        });

        test('of nothing at all is none: a free plan never invoices it', () => {
            const charges = [charge('ch-1', 0), charge('ch-2', 0)];
            assert.deepEqual(claimsOf({ charges }), []);
        });

        test('of nothing beside one of 49 € is one claim, for the invoice they share', () => {
            const charges = [charge('ch-1', 0), charge('ch-2', 49)];
            assert.equal(claimsOf({ charges }).length, 1);
        });

        test('booked at two moments is two claims, one per invoice to come', () => {
            const charges = [
                charge('ch-1', 49),
                charge('ch-2', 10, { bookedAt: '2026-10-15T09:00:00Z' }),
            ];
            assert.deepEqual(
                claimsOf({ charges }).map(({ bookedAt }) => bookedAt),
                [at('2026-10-01T00:00:00Z'), at('2026-10-15T09:00:00Z')],
            );
        });
    });

    describe('an invoice', () => {
        test('open is owed by its total', () => {
            assert.deepEqual(claimsOf({ invoices: [invoice('1', 59)] }), [
                { kind: 'invoice-owed', invoiceId: '1', number: 'R-1', owed: 59, currency: 'EUR' },
            ]);
        });

        test('paid in part is owed by what is left', () => {
            const settlements = [settlement('1', 'PAYMENT', 39)];
            assert.deepEqual(
                claimsOf({ invoices: [invoice('1', 59)], settlements }).map(({ owed }) => owed),
                [20],
            );
        });

        test('whose payment was reversed is owed again', () => {
            const settlements = [
                settlement('1', 'PAYMENT', 59),
                settlement('1', 'REVERSAL', 59, '2026-10-20T08:00:00Z'),
            ];
            assert.deepEqual(claimsOf({ invoices: [invoice('1', 59)], settlements }), [
                { kind: 'invoice-owed', invoiceId: '1', number: 'R-1', owed: 59, currency: 'EUR' },
            ]);
        });

        test('paid is none', () => {
            const settlements = [settlement('1', 'PAYMENT', 59)];
            assert.deepEqual(claimsOf({ invoices: [invoice('1', 59)], settlements }), []);
        });

        test('of nothing is none', () => {
            assert.deepEqual(claimsOf({ invoices: [invoice('1', 0)] }), []);
        });

        test('cancelled is none, its cancellation invoice too, and its open replacement owes', () => {
            const invoices = [
                invoice('1', 59),
                invoice('2', -59, { correction: correcting('cancellation', '1') }),
                invoice('3', 59, { correction: correcting('replacement', '1') }),
            ];
            assert.deepEqual(claimsOf({ invoices }), [
                { kind: 'invoice-owed', invoiceId: '3', number: 'R-3', owed: 59, currency: 'EUR' },
            ]);
        });

        for (const [owed, claims] of [
            [0.01, 1],
            [0, 0],
        ]) {
            test(`open and owing ${owed} is ${claims} claim(s)`, () => {
                const standing = {
                    cancelledBy: null,
                    replacedBy: null,
                    payment: { kind: 'open', owed, overdue: false },
                };
                const read = subscriberClaimsOf({
                    uninvoicedCharges: [],
                    invoices: [{ invoice: invoice('1', 59), standing }],
                    credits: [],
                    refunds: [],
                    payments: [],
                    now: NOW,
                });
                assert.equal(read.length, claims);
            });
        }
    });

    describe('an amount the subscriber is owed', () => {
        test('by an invoice whose total is negative is to be refunded before its credit exists', () => {
            assert.deepEqual(claimsOf({ invoices: [invoice('1', -20)] }), [
                { kind: 'invoice-to-refund', invoiceId: '1', number: 'R-1' },
            ]);
        });

        test('by that invoice’s credit is the credit’s, never both', () => {
            const credits = [credit('cr-1', 20, { kind: 'invoice', invoiceId: '1' })];
            assert.deepEqual(claimsOf({ invoices: [invoice('1', -20)], credits }), [
                { kind: 'credit-to-refund', creditId: 'cr-1', open: 20, currency: 'EUR' },
            ]);
        });

        for (const [open, claims] of [
            [0.01, 1],
            [0, 0],
        ]) {
            test(`as a credit with ${open} open is ${claims} claim(s)`, () => {
                assert.equal(claimsOf({ credits: [credit('cr-1', open)] }).length, claims);
            });
        }
    });

    describe('a refund', () => {
        // A refund pays its credits out when it is reported, whatever its
        // status, and gives them back when it fails or is canceled: while the
        // gateway has not settled it, nothing open on a credit shows it.
        for (const [status, claims] of [
            ['PENDING', 1],
            ['SUCCEEDED', 0],
            ['FAILED', 0],
            ['CANCELED', 0],
        ]) {
            test(`${status.toLowerCase()} at the gateway is ${claims} claim(s)`, () => {
                assert.equal(claimsOf({ refunds: [refund('re-1', 40, status)] }).length, claims);
            });
        }

        test('not yet settled is a claim of its whole amount', () => {
            assert.deepEqual(claimsOf({ refunds: [refund('re-1', 40)] }), [
                { kind: 'refund-pending', refundId: 're-1', amount: 40, currency: 'EUR' },
            ]);
        });

        test('that failed holds by the credit it opened again, and by nothing else', () => {
            const read = claimsOf({
                credits: [credit('cr-1', 40)],
                refunds: [refund('re-1', 40, 'FAILED')],
            });
            assert.deepEqual(read, [
                { kind: 'credit-to-refund', creditId: 'cr-1', open: 40, currency: 'EUR' },
            ]);
        });

        test('of a credit already refunded once holds while it is not settled, the first not', () => {
            const read = claimsOf({
                refunds: [refund('re-1', 25, 'SUCCEEDED'), refund('re-2', 15)],
            });
            assert.deepEqual(
                read.map(({ kind, refundId }) => [kind, refundId]),
                [['refund-pending', 're-2']],
            );
        });

        test('of part of a credit holds beside what is still open of it', () => {
            const read = claimsOf({
                credits: [credit('cr-1', 10)],
                refunds: [refund('re-1', 30)],
            });
            assert.deepEqual(read, [
                { kind: 'credit-to-refund', creditId: 'cr-1', open: 10, currency: 'EUR' },
                { kind: 'refund-pending', refundId: 're-1', amount: 30, currency: 'EUR' },
            ]);
        });
    });

    describe('a payment', () => {
        // The last day is 30 October in Berlin, which ends at 23:00 UTC.
        const { reversibleUntil } = reversalPeriodOf(at('2026-07-01T22:30:00.000Z'), 120, BERLIN);
        const payments = [{ id: 'pay-1', reversibleUntil }];
        const moment = (offsetMs) => new Date(reversibleUntil.getTime() + offsetMs);

        test('is a claim through the last moment of its last day', () => {
            assert.deepEqual(claimsOf({ payments, now: moment(-1) }), [
                { kind: 'payment-reversible', paymentId: 'pay-1', until: reversibleUntil },
            ]);
        });

        for (const [what, offsetMs] of [
            ['at midnight after its last day', 0],
            ['a millisecond later', 1],
        ]) {
            test(`is none ${what}`, () => {
                assert.deepEqual(claimsOf({ payments, now: moment(offsetMs) }), []);
            });
        }

        test('made long ago by direct debit holds after a newer card payment has ended', () => {
            const debit = reversalPeriodOf(at('2026-03-01T10:00:00.000Z'), 397, BERLIN);
            const card = reversalPeriodOf(at('2026-07-01T10:00:00.000Z'), 120, BERLIN);
            const read = claimsOf({
                payments: [
                    { id: 'debit', reversibleUntil: debit.reversibleUntil },
                    { id: 'card', reversibleUntil: card.reversibleUntil },
                ],
            });
            assert.deepEqual(read, [
                { kind: 'payment-reversible', paymentId: 'debit', until: debit.reversibleUntil },
            ]);
        });
    });

    test('is named charges first, then invoices, credits, refunds and payments', () => {
        const read = claimsOf({
            payments: [payment('pay-9', '2027-01-01T00:00:00Z')],
            refunds: [refund('re-1', 5)],
            credits: [credit('cr-1', 5)],
            invoices: [invoice('1', 59)],
            charges: [charge('ch-1', 49)],
        });
        assert.deepEqual(
            read.map(({ kind }) => kind),
            [
                'charge-to-invoice',
                'invoice-owed',
                'credit-to-refund',
                'refund-pending',
                'payment-reversible',
            ],
        );
    });
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('whether a subscriber is to be reduced', () => {
    const claim = { kind: 'payment-reversible', paymentId: 'pay-1', until: at('2027-01-01') };

    for (const [hasLiveTenant, holdsSomething, claims, expected] of [
        [true, true, [], { kind: 'live' }],
        [true, true, [claim], { kind: 'live' }],
        [true, false, [], { kind: 'live' }],
        [false, true, [], { kind: 'due' }],
        [false, true, [claim], { kind: 'held', claims: [claim] }],
        [false, false, [], { kind: 'nothing-to-forget' }],
        [false, false, [claim], { kind: 'nothing-to-forget' }],
    ]) {
        const state = `${hasLiveTenant ? 'a live tenant' : 'no live tenant'}, ${
            holdsSomething ? 'something to forget' : 'nothing to forget'
        }, ${claims.length} claim(s)`;
        test(`with ${state}: ${expected.kind}`, () => {
            assert.deepEqual(
                subscriberShrinkVerdict({ hasLiveTenant, holdsSomething, claims }),
                expected,
            );
        });
    }
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('where a subscriber’s reduction stands', () => {
    const MATCHES = { kind: 'matches', identifier: 'prod' };
    const UNMARKED = { kind: 'unmarked', expected: 'prod' };
    const DIFFERS = { kind: 'differs', expected: 'prod', marked: 'staging' };
    const claim = { kind: 'payment-reversible', paymentId: 'pay-1', until: at('2027-01-01') };
    const FORGOTTEN = {
        contact: [...SHRUNK_CONTACT_FIELDS],
        paymentMethods: 1,
        paymentMethodSetups: 0,
        notices: 3,
        gatewayCustomers: [{ gatewayAccount: 'main', count: 1 }],
    };

    function record(overrides = {}) {
        return {
            id: 'shrink-1',
            subscriberId: 's-1',
            startedAt: at('2026-12-05T23:15:00Z'),
            closedAt: null,
            outcome: null,
            abandonedBecause: null,
            customers: [
                {
                    gatewayAccount: 'main',
                    customerRef: 'cus_1',
                    paymentMethodRefs: ['pm_1'],
                    forgottenAt: at('2026-12-05T23:15:01Z'),
                },
                {
                    gatewayAccount: 'main',
                    customerRef: 'cus_2',
                    paymentMethodRefs: [],
                    forgottenAt: null,
                },
            ],
            forgotten: null,
            attempts: 1,
            claimedAt: at('2026-12-05T23:15:00Z'),
            lastFailure: null,
            ...overrides,
        };
    }
    const SHRUNK = record({
        closedAt: at('2026-12-05T23:15:02Z'),
        outcome: 'shrunk',
        customers: [],
        forgotten: FORGOTTEN,
        claimedAt: null,
    });
    const ABANDONED = record({
        closedAt: at('2026-12-05T23:15:02Z'),
        outcome: 'abandoned',
        abandonedBecause: 'claim-arose',
        customers: [],
        claimedAt: null,
    });

    function statusOf({
        verdict,
        open = null,
        latest = null,
        mark = MATCHES,
        unconfigured = false,
    }) {
        return subscriberShrinkStatusOf({ verdict, open, latest, mark, unconfigured });
    }

    test('a subscriber with a live tenant is live, whatever the mark says', () => {
        assert.deepEqual(statusOf({ verdict: { kind: 'live' }, mark: UNMARKED }), {
            kind: 'live',
        });
    });

    test('a reduced subscriber says what it lost, whatever the mark says now', () => {
        assert.deepEqual(
            statusOf({ verdict: { kind: 'nothing-to-forget' }, latest: SHRUNK, mark: UNMARKED }),
            { kind: 'shrunk', closedAt: SHRUNK.closedAt, forgotten: FORGOTTEN },
        );
    });

    for (const [what, latest] of [
        ['never reduced', null],
        ['whose last reduction was abandoned', ABANDONED],
    ]) {
        test(`one with nothing to forget, ${what}, holds nothing`, () => {
            assert.deepEqual(statusOf({ verdict: { kind: 'nothing-to-forget' }, latest }), {
                kind: 'nothing-held',
            });
        });
    }

    test('one reduced before that holds something again is due again', () => {
        assert.deepEqual(statusOf({ verdict: { kind: 'due' }, latest: SHRUNK }), { kind: 'due' });
    });

    test('a claim holds it, and names itself', () => {
        assert.deepEqual(statusOf({ verdict: { kind: 'held', claims: [claim] } }), {
            kind: 'held',
            claims: [claim],
        });
    });

    test('with no claim left it is due', () => {
        assert.deepEqual(statusOf({ verdict: { kind: 'due' } }), { kind: 'due' });
    });

    for (const [what, mark, halt] of [
        ['unmarked', UNMARKED, 'installation-unmarked'],
        ['marked for another installation', DIFFERS, 'installation-differs'],
    ]) {
        for (const verdict of [{ kind: 'due' }, { kind: 'held', claims: [claim] }]) {
            test(`in a database ${what}, one ${verdict.kind} is halted`, () => {
                assert.deepEqual(statusOf({ verdict, mark }), { kind: 'halted', halt });
            });
        }
    }

    test('a gateway account the file no longer names halts it', () => {
        assert.deepEqual(statusOf({ verdict: { kind: 'due' }, unconfigured: true }), {
            kind: 'halted',
            halt: 'gateway-account-unconfigured',
        });
    });

    test('the mark is named before the gateway account', () => {
        assert.deepEqual(
            statusOf({ verdict: { kind: 'due' }, unconfigured: true, mark: UNMARKED }),
            { kind: 'halted', halt: 'installation-unmarked' },
        );
    });

    describe('a begun reduction', () => {
        test('runs, with the customers still to be forgotten at the gateway', () => {
            assert.deepEqual(statusOf({ verdict: { kind: 'due' }, open: record() }), {
                kind: 'running',
                startedAt: at('2026-12-05T23:15:00Z'),
                customersLeft: 1,
                lastFailure: null,
            });
        });

        test('a run let go after a failure still runs, and names the failure', () => {
            const lastFailure = { code: 'gateway-timeout', at: at('2026-12-05T23:16:00Z') };
            const open = record({ claimedAt: null, attempts: 2, lastFailure });
            assert.deepEqual(statusOf({ verdict: { kind: 'due' }, open }), {
                kind: 'running',
                startedAt: at('2026-12-05T23:15:00Z'),
                customersLeft: 1,
                lastFailure,
            });
        });

        test('runs on though a tenant was linked since: its close abandons it', () => {
            assert.equal(statusOf({ verdict: { kind: 'live' }, open: record() }).kind, 'running');
        });

        for (const [what, input, halt] of [
            ['the mark', { mark: UNMARKED }, 'installation-unmarked'],
            ['another installation’s mark', { mark: DIFFERS }, 'installation-differs'],
            ['an unnamed gateway account', { unconfigured: true }, 'gateway-account-unconfigured'],
        ]) {
            test(`is halted by ${what}`, () => {
                assert.deepEqual(statusOf({ verdict: { kind: 'due' }, open: record(), ...input }), {
                    kind: 'halted',
                    halt,
                });
            });
        }
    });
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what a reduced subscriber loses of its contact data', () => {
    test('is every contact field but the country, which its tax origin needs', () => {
        assert.deepEqual(
            [...SHRUNK_CONTACT_FIELDS],
            SUBSCRIBER_CONTACT_FIELDS.filter((field) => field !== 'country'),
        );
    });
});
