// What a join does with what stands written off of the earlier subscriber's
// invoices: it takes each back in full, unless the operator keeps one written
// off with a reason of one line; what a reversal opened again beside it stays
// owed either way. The digest the operator confirms covers each, so a
// write-off moved after the preview refuses the join. The invoices are
// R-1 written off in full (59.00), R-2 paid in part and its rest written off
// (39.00 of 59.00), and R-3 written off and then opened again by a reversal of
// 20.00 (39.00 written off, 20.00 owed).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    SUBSCRIBER_ERROR_CODES,
    planSubscriberJoin,
    subscriberJoinDigestInput,
    subscriberJoinRefusal,
} from '../dist/index.js';

const AT = new Date('2027-03-02T10:00:00.000Z');

const UNKNOWN_DETAILS = Object.fromEntries(
    [
        'tenantId',
        'vatId',
        'taxNumber',
        'addressLine1',
        'addressLine2',
        'postalCode',
        'city',
        'country',
        'invoiceEmail',
        'business',
    ].map((field) => [field, null]),
);

/** A side of the join: Autohaus Müller GmbH, with nothing but its name and number known. */
const side = (id, customerNumber, live) => ({
    subscriber: {
        ...UNKNOWN_DETAILS,
        id,
        customerNumber,
        legalName: 'Autohaus Müller GmbH',
        migrated: false,
        createdAt: AT,
        updatedAt: AT,
    },
    links: [{ tenantId: `t-${id}`, linkedAt: AT, unlinkedAt: live ? null : AT }],
    joinedIntoId: null,
    countingVatIdCheck: null,
    paymentMethodsInUse: 0,
    deletionsUnderWay: 0,
    reductionUnderWay: false,
});

const R1 = writtenOffInvoice('inv-1', 'R-2026-00412', 59);
const R2 = writtenOffInvoice('inv-2', 'R-2026-00413', 39);
const R3 = writtenOffInvoice('inv-3', 'R-2026-00414', 39, { stillOwed: 20 });

function writtenOffInvoice(invoiceId, number, amount, { stillOwed = 0, keptBefore = null } = {}) {
    return { invoiceId, number, currency: 'EUR', amount, on: '2026-12-10', stillOwed, keptBefore };
}

/**
 * Joining K-10577, the customer's new subscriber, into K-10023, which has
 * `writtenOff`; K-10577 brings `writtenOffMoving` with it.
 */
function stateOf(writtenOff, { intoLive = false, writtenOffMoving = [] } = {}) {
    return {
        from: side('new', 'K-10577', true),
        into: side('old', 'K-10023', intoLive),
        moving: { subscriber_tenants: 1 },
        writtenOff,
        writtenOffMoving,
    };
}

const REQUEST = { kind: 'same-entity', reason: 'Returning customer, same legal entity' };
const DISCHARGE = 'Restschuldbefreiung, AG Köln, 12 IN 345/27';

const takenBackOf = (plan) => plan.takenBack.map(({ invoiceId, amount }) => [invoiceId, amount]);

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a join takes back what stands written off of the earlier subscriber', () => {
    test('all of an invoice written off in full', () => {
        const plan = planSubscriberJoin(stateOf([R1]));

        assert.deepEqual(takenBackOf(plan), [['inv-1', 59]]);
        assert.deepEqual(plan.keptWrittenOff, []);
    });

    test('what was written off of an invoice paid in part, and no more', () => {
        assert.deepEqual(takenBackOf(planSubscriberJoin(stateOf([R2]))), [['inv-2', 39]]);
    });

    test('what was written off of an invoice a reversal opened again, the reopened part left owed', () => {
        assert.deepEqual(takenBackOf(planSubscriberJoin(stateOf([R3]))), [['inv-3', 39]]);
    });

    test('each such invoice, in the order the join read them', () => {
        assert.deepEqual(takenBackOf(planSubscriberJoin(stateOf([R1, R2, R3]))), [
            ['inv-1', 59],
            ['inv-2', 39],
            ['inv-3', 39],
        ]);
    });

    test('nothing where nothing stands written off', () => {
        assert.deepEqual(planSubscriberJoin(stateOf([])).takenBack, []);
    });
});

/** R-2026-00398 of K-10577, kept written off at the join that gave K-10577 its live tenant. */
const KEPT_MOVING = writtenOffInvoice('inv-8', 'R-2026-00398', 59, {
    keptBefore: { reason: DISCHARGE, joinedAt: new Date('2026-12-15T09:00:00Z') },
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what the subscriber joined brings written off', () => {
    test('moves with it and stays written off: the join takes nothing of it back', () => {
        const plan = planSubscriberJoin(stateOf([R1], { writtenOffMoving: [KEPT_MOVING] }));

        assert.deepEqual(takenBackOf(plan), [['inv-1', 59]]);
        assert.deepEqual(plan.keptWrittenOff, []);
    });

    test('is not the operator’s to keep: naming it refuses the join', () => {
        const state = stateOf([R1], { writtenOffMoving: [KEPT_MOVING] });

        assert.deepEqual(
            subscriberJoinRefusal(state, {
                ...REQUEST,
                keepWrittenOff: [{ invoiceId: 'inv-8', reason: DISCHARGE }],
            }),
            {
                code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE,
                params: { invoiceId: 'inv-8' },
            },
        );
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('the operator keeps an invoice written off at a join', () => {
    test('with the reason given, trimmed; the others are taken back', () => {
        const plan = planSubscriberJoin(stateOf([R1, R2]), [
            { invoiceId: 'inv-1', reason: `  ${DISCHARGE} ` },
        ]);

        assert.deepEqual(plan.keptWrittenOff, [{ invoiceId: 'inv-1', reason: DISCHARGE }]);
        assert.deepEqual(takenBackOf(plan), [['inv-2', 39]]);
    });

    test('what a reversal opened beside it is not the keeping’s, and stays owed', () => {
        const plan = planSubscriberJoin(stateOf([R3]), [{ invoiceId: 'inv-3', reason: DISCHARGE }]);

        assert.deepEqual(plan.keptWrittenOff, [{ invoiceId: 'inv-3', reason: DISCHARGE }]);
        assert.deepEqual(plan.takenBack, []);
    });

    test('one kept at an earlier join is taken back unless it is kept again', () => {
        const kept = writtenOffInvoice('inv-1', 'R-2026-00412', 59, {
            keptBefore: { reason: DISCHARGE, joinedAt: new Date('2026-12-15T09:00:00Z') },
        });

        assert.deepEqual(takenBackOf(planSubscriberJoin(stateOf([kept]))), [['inv-1', 59]]);
        assert.deepEqual(
            planSubscriberJoin(stateOf([kept]), [{ invoiceId: 'inv-1', reason: 'Still waived' }])
                .keptWrittenOff,
            [{ invoiceId: 'inv-1', reason: 'Still waived' }],
        );
    });
});

/** The refusal of a join that keeps `keep` written off, with the operator's request otherwise as given. */
const refusalKeeping = (keep, state = stateOf([R1, R2]), request = REQUEST) =>
    subscriberJoinRefusal(state, { ...request, keepWrittenOff: keep });

const reasonInvalid = (number) => ({
    code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_REASON_INVALID,
    params: { number, max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH },
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('a join that keeps an invoice written off is refused', () => {
    for (const [what, reason] of [
        ['without a reason', undefined],
        ['with a blank one', '   '],
        ['with one that is not text', 42],
        ['with one a character too long', 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH + 1)],
        ['with one of two lines', 'Discharged\nby the court'],
        ['with one holding a tab', 'Discharged\tby the court'],
    ]) {
        test(`${what}, naming the invoice and the longest reason`, () => {
            assert.deepEqual(
                refusalKeeping([{ invoiceId: 'inv-2', reason }]),
                reasonInvalid('R-2026-00413'),
            );
        });
    }

    test('not for a reason of the longest length', () => {
        const reason = 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH);

        assert.equal(refusalKeeping([{ invoiceId: 'inv-2', reason }]), null);
    });

    test('for an invoice of which nothing stands written off, naming it as given', () => {
        assert.deepEqual(refusalKeeping([{ invoiceId: 'inv-9', reason: DISCHARGE }]), {
            code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE,
            params: { invoiceId: 'inv-9' },
        });
    });

    for (const [what, keep, invoiceId] of [
        ['one keeping, well-formed', { invoiceId: 'inv-1', reason: DISCHARGE }, 'inv-1'],
        ['an object naming no invoice', {}, 'undefined'],
        ['a text', 'inv-1', 'inv-1'],
        ['a number', 7, '7'],
        ['false', false, 'false'],
    ]) {
        test(`for ${what} given instead of a list, naming what was given`, () => {
            assert.deepEqual(refusalKeeping(keep), {
                code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE,
                params: { invoiceId },
            });
        });
    }

    test('for an invoice named twice, even with the same reason', () => {
        const twice = { invoiceId: 'inv-1', reason: DISCHARGE };

        assert.deepEqual(refusalKeeping([twice, { ...twice }]), {
            code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE,
            params: { number: 'R-2026-00412' },
        });
    });

    test('by the first in the list that does not hold', () => {
        const keep = [
            { invoiceId: 'inv-1', reason: DISCHARGE },
            { invoiceId: 'inv-9', reason: DISCHARGE },
            { invoiceId: 'inv-2', reason: '' },
        ];

        assert.equal(refusalKeeping(keep).code, 'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE');
    });

    test('only after what the operator declared and what the subscribers are', () => {
        const unknown = [{ invoiceId: 'inv-9', reason: DISCHARGE }];

        assert.equal(
            refusalKeeping(unknown, stateOf([R1]), { ...REQUEST, reason: ' ' }).code,
            'SUBSCRIBER_JOIN_REASON_REQUIRED',
        );
        assert.equal(
            refusalKeeping(unknown, stateOf([R1], { intoLive: true })).code,
            'SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT',
        );
    });

    test('not where it keeps nothing, or each named once with its reason', () => {
        assert.equal(refusalKeeping(undefined), null);
        assert.equal(refusalKeeping([]), null);
        assert.equal(
            refusalKeeping([
                { invoiceId: 'inv-2', reason: DISCHARGE },
                { invoiceId: 'inv-1', reason: DISCHARGE },
            ]),
            null,
        );
    });
});

const digestOf = (state) => JSON.stringify(subscriberJoinDigestInput(state));

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe('the digest a join is held to', () => {
    const shown = digestOf(stateOf([R1, R2]));

    for (const [what, writtenOff] of [
        ['an invoice written off after the preview', [R1, R2, R3]],
        ['a write-off taken back in part since', [R1, { ...R2, amount: 19 }]],
        ['a reversal that opened one again since', [R1, { ...R2, stillOwed: 20 }]],
        ['a later write-off of one', [R1, { ...R2, on: '2027-01-05' }]],
        [
            'one kept at a join since',
            [R1, { ...R2, keptBefore: { reason: DISCHARGE, joinedAt: AT } }],
        ],
    ]) {
        test(`moves with ${what}`, () => {
            assert.notEqual(digestOf(stateOf(writtenOff)), shown);
        });
    }

    test('stays whatever order a store reads the invoices in', () => {
        assert.equal(digestOf(stateOf([R2, R1])), shown);
    });

    test('moves with what the subscriber joined brings written off, and stays whatever its order', () => {
        const other = writtenOffInvoice('inv-7', 'R-2026-00397', 12);
        const bringing = digestOf(stateOf([R1, R2], { writtenOffMoving: [KEPT_MOVING, other] }));

        assert.notEqual(digestOf(stateOf([R1, R2], { writtenOffMoving: [KEPT_MOVING] })), shown);
        assert.notEqual(
            digestOf(stateOf([R1, R2], { writtenOffMoving: [{ ...KEPT_MOVING, amount: 40 }] })),
            digestOf(stateOf([R1, R2], { writtenOffMoving: [KEPT_MOVING] })),
        );
        assert.equal(
            digestOf(stateOf([R1, R2], { writtenOffMoving: [other, KEPT_MOVING] })),
            bringing,
        );
    });

    test('tells what the earlier subscriber has from what the one joined brings', () => {
        assert.notEqual(
            digestOf(stateOf([R1], { writtenOffMoving: [R2] })),
            digestOf(stateOf([R1, R2])),
        );
    });
});
