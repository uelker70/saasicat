// `<app> subscribers join` with the invoices written off: the preview names each
// one of the earlier subscriber with its amount, its day, what it owes beside
// it and the reason an earlier join kept it, and those the subscriber joined
// brings; without `--keep-written-off` every one is taken back, and the output
// says so; `--keep-written-off <number>="<reason>"`, repeated, keeps each it
// names. What the command line can tell before the platform answers it refuses
// itself, with the code and the sentence the platform refuses it with.
//
// The join is stood in for, as in `subscriber-join-cli-flow.test.js`; what it
// takes back and keeps is decided by core's own rule.

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { INVOICE_WRITE_OFF_REASON_MAX_LENGTH, planSubscriberJoin } from '@saasicat/core';

import { SubscriberJoinCliFlow, SubscribersJoinCommand } from '../dist/index.js';
import { cliErrorOf, printed, recordingContext } from './helpers/operator-cli.js';

const OPTIONS = { from: '10234', into: '10045', reason: 'Returning customer, confirmed by phone' };

/** A side as the plan reads it: a subscriber with nothing to replace or correct. */
function sideOf(id, customerNumber, live) {
    return {
        subscriber: {
            id,
            customerNumber,
            legalName: 'Muster GmbH',
            addressLine1: null,
            invoiceEmail: null,
            business: null,
            vatId: null,
            taxNumber: null,
            country: 'DE',
        },
        links: [
            { tenantId: `t-${id}`, linkedAt: new Date(), unlinkedAt: live ? null : new Date() },
        ],
        joinedIntoId: null,
        countingVatIdCheck: null,
        paymentMethodsInUse: 1,
        deletionsUnderWay: 0,
        reductionUnderWay: false,
    };
}

const SUBSCRIBERS = {
    10234: sideOf('subscriber-new', '10234', true).subscriber,
    10045: sideOf('subscriber-old', '10045', false).subscriber,
};

/** Written off in full, never kept. */
const R412 = {
    invoiceId: 'invoice-412',
    number: 'R-2026-00412',
    currency: 'EUR',
    amount: 59,
    on: '2026-12-10',
    stillOwed: 0,
    keptBefore: null,
};
/** 39 written off, 20 a reversal opened again beside it, kept at a join that fell on New Year's Eve in New York. */
const R413 = {
    invoiceId: 'invoice-413',
    number: 'R-2026-00413',
    currency: 'EUR',
    amount: 39,
    on: '2026-11-02',
    stillOwed: 20,
    keptBefore: {
        reason: 'Discharge granted, AG Köln',
        joinedAt: new Date('2027-01-01T03:00:00.000Z'),
    },
};
/** Brought by the subscriber joined, kept at the join before. */
const R300 = {
    invoiceId: 'invoice-300',
    number: 'R-2025-00300',
    currency: 'EUR',
    amount: 12,
    on: '2025-05-01',
    stillOwed: 0,
    keptBefore: { reason: 'Waived as goodwill', joinedAt: new Date('2026-06-01T08:00:00.000Z') },
};

function stateOf({ writtenOff = [R412, R413], writtenOffMoving = [R300] } = {}) {
    return {
        from: sideOf('subscriber-new', '10234', true),
        into: sideOf('subscriber-old', '10045', false),
        moving: { subscription_invoices: 2 },
        writtenOff,
        writtenOffMoving,
    };
}

/** The join stood in for: previews with nothing kept, joins keeping what it is asked to. */
function setUp(written) {
    const calls = [];
    const state = stateOf(written);
    const decisionOf = (keep = []) => ({
        state,
        plan: planSubscriberJoin(state, keep),
        digest: 'f'.repeat(64),
    });
    const joins = {
        async subscriberNumbered(customerNumber) {
            return SUBSCRIBERS[customerNumber] ?? null;
        },
        async preview(fromId, intoId) {
            calls.push(['preview', fromId, intoId]);
            return decisionOf();
        },
        async join(fromId, intoId, request) {
            calls.push(['join', request]);
            const decision = decisionOf(request.keepWrittenOff);
            return {
                ...decision,
                join: {
                    id: 'join-1',
                    fromSubscriberId: fromId,
                    intoSubscriberId: intoId,
                    reason: request.reason,
                    moved: decision.plan.moving,
                },
                joinedOn: '2027-03-01',
            };
        },
    };
    const ctx = recordingContext();
    const flow = new SubscriberJoinCliFlow(ctx, joins, { timeZone: 'America/New_York' });
    return { ctx, calls, flow };
}

const TAKEN_BACK =
    '    taken back: owed again, collected with the payment method in use, ' +
    'and holds the tenant back until it is paid';

const WITHOUT_THE_OPTION =
    'Without --keep-written-off every invoice written off is taken back; keep one with ' +
    '--keep-written-off <number>="<reason>".';

/** The lines between the first and the last of `text` that name what is written off. */
const writtenOffPart = (text) =>
    text.slice(text.indexOf('Written off at'), text.indexOf('Joining declares')).trimEnd();

describe('the preview names what is written off', () => {
    test('without --keep-written-off: each invoice taken back, an earlier keeping with its day in the zone, and that nothing is kept', async () => {
        const { flow } = setUp();

        const decision = await flow.preview(OPTIONS);

        assert.equal(
            writtenOffPart(flow.formatPreview(decision)),
            [
                'Written off at 10045:',
                '  R-2026-00412: 59.00 EUR written off on 2026-12-10',
                TAKEN_BACK,
                '  R-2026-00413: 39.00 EUR written off on 2026-11-02, beside 20.00 EUR still owed',
                // 03:00 UTC on 1 January is New Year's Eve in New York.
                '    kept written off at the join on 2026-12-31: Discharge granted, AG Köln',
                TAKEN_BACK,
                WITHOUT_THE_OPTION,
                'Brought by 10234, staying written off:',
                '  R-2025-00300: 12.00 EUR written off on 2025-05-01, kept at the join on 2026-06-01: Waived as goodwill',
            ].join('\n'),
        );
        assert.deepEqual(decision.plan.keptWrittenOff, []);
        assert.deepEqual(
            decision.plan.takenBack.map(({ invoiceId }) => invoiceId),
            ['invoice-412', 'invoice-413'],
        );
    });

    test('with --keep-written-off: that one stays written off with its reason, the other is taken back', async () => {
        const { flow } = setUp();

        const decision = await flow.preview({
            ...OPTIONS,
            keepWrittenOff: ['R-2026-00413=  Discharge granted again  '],
        });
        const text = flow.formatPreview(decision);

        assert.ok(
            text.includes(`  R-2026-00412: 59.00 EUR written off on 2026-12-10\n${TAKEN_BACK}`),
        );
        assert.ok(text.includes('    stays written off: Discharge granted again\n'));
        assert.ok(!text.includes('Without --keep-written-off'), 'it said nothing was kept');
        // `--output json` prints the decision: it carries the keeping as well.
        assert.deepEqual(decision.plan.keptWrittenOff, [
            { invoiceId: 'invoice-413', reason: 'Discharge granted again' },
        ]);
        assert.deepEqual(decision.plan.takenBack, [{ invoiceId: 'invoice-412', amount: 59 }]);
    });

    test('says nothing of it where nothing is written off on either side', async () => {
        const { flow } = setUp({ writtenOff: [], writtenOffMoving: [] });

        const text = flow.formatPreview(await flow.preview(OPTIONS));

        assert.ok(!text.includes('written off'), text);
        assert.ok(!text.includes('--keep-written-off'), text);
    });

    test('names what the subscriber joined brings where the earlier one has nothing written off', async () => {
        const { flow } = setUp({ writtenOff: [] });

        const text = flow.formatPreview(await flow.preview(OPTIONS));

        assert.ok(!text.includes('Written off at'), text);
        assert.ok(
            text.includes('Brought by 10234, staying written off:\n  R-2025-00300: 12.00 EUR'),
        );
    });
});

describe('the join keeps what --keep-written-off names', () => {
    test('repeated, it keeps each invoice it names and takes the rest back, and says so after', async () => {
        const { flow, calls } = setUp({
            writtenOff: [R412, R413, { ...R412, invoiceId: 'invoice-414', number: 'R-2026-00414' }],
        });

        const joined = await flow.apply({
            ...OPTIONS,
            yes: true,
            keepWrittenOff: ['R-2026-00412=Discharge granted', 'R-2026-00414=Settled in court'],
        });

        assert.deepEqual(calls.at(-1), [
            'join',
            {
                kind: 'same-entity',
                reason: OPTIONS.reason,
                keepWrittenOff: [
                    { invoiceId: 'invoice-412', reason: 'Discharge granted' },
                    { invoiceId: 'invoice-414', reason: 'Settled in court' },
                ],
            },
        ]);
        const text = flow.formatJoined(joined);
        assert.ok(
            text.includes(
                '  R-2026-00412: 59.00 EUR written off on 2026-12-10\n    stays written off: Discharge granted',
            ),
        );
        assert.ok(text.includes('    stays written off: Settled in court'));
        assert.ok(
            text.includes(
                `beside 20.00 EUR still owed\n    kept written off at the join on 2026-12-31: Discharge granted, AG Köln\n${TAKEN_BACK}`,
            ),
        );
        assert.ok(
            !text.includes('Without --keep-written-off'),
            'the join is made: nothing is left to keep',
        );
    });

    test('without it, the join is asked to keep nothing, and reads no preview first', async () => {
        const { flow, calls } = setUp();

        const joined = await flow.apply({ ...OPTIONS, yes: true });

        assert.deepEqual(calls, [
            ['join', { kind: 'same-entity', reason: OPTIONS.reason, keepWrittenOff: [] }],
        ]);
        assert.equal(flow.formatJoined(joined).split(TAKEN_BACK).length - 1, 2);
    });

    test('the command takes the option once per invoice', async () => {
        const { flow, calls } = setUp();
        const command = new SubscribersJoinCommand(flow);
        const given = ['R-2026-00412=Discharge granted', 'R-2026-00413=Settled'].reduce(
            (previous, value) => command.parseKeepWrittenOff(value, previous),
            undefined,
        );

        await printed(command, { ...OPTIONS, apply: true, yes: true, keepWrittenOff: given });

        assert.deepEqual(
            calls.at(-1)[1].keepWrittenOff.map(({ invoiceId }) => invoiceId),
            ['invoice-412', 'invoice-413'],
        );
    });
});

describe('--keep-written-off is refused', () => {
    const sentence = {
        twice: 'The join names invoice R-2026-00412 twice to keep written off. Name each invoice once, with one reason.',
        reason: (number) =>
            `Keeping invoice ${number} written off at the join needs a reason of one line and at most ` +
            `${INVOICE_WRITE_OFF_REASON_MAX_LENGTH} characters, which the join's record keeps.`,
    };

    for (const [given, why] of [
        ['R-2026-00412', 'without an equals sign'],
        ['=Discharge granted', 'without a number'],
        ['R-2026-00412="Discharge granted"', 'with the quotes kept around the reason'],
        ["R-2026-00412='Discharge granted'", 'with single quotes kept around the reason'],
        ['"R-2026-00412=Discharge granted"', 'with the quotes kept around the whole of it'],
    ]) {
        test(`${why}, before anything is asked`, async () => {
            const { flow, ctx, calls } = setUp();

            const previewed = await cliErrorOf(() =>
                flow.preview({ ...OPTIONS, keepWrittenOff: [given] }),
            );
            const applied = await cliErrorOf(() =>
                flow.apply({ ...OPTIONS, yes: true, keepWrittenOff: [given] }),
            );

            for (const error of [previewed, applied]) {
                assert.deepEqual([error.code, error.exitCode], ['KEEP_WRITTEN_OFF_INVALID', 1]);
                assert.ok(error.message.includes(given), error.message);
                assert.ok(
                    error.message.includes('R-2026-00412="Discharge granted"'),
                    error.message,
                );
            }
            assert.deepEqual([ctx.asked, calls], [[], []]);
        });
    }

    test('naming an invoice twice, as the platform refuses it', async () => {
        const { flow, ctx } = setUp();

        const error = await cliErrorOf(() =>
            flow.apply({
                ...OPTIONS,
                keepWrittenOff: ['R-2026-00412=Discharge granted', 'R-2026-00412=Again'],
            }),
        );

        assert.deepEqual(
            [error.code, error.message, error.exitCode],
            ['SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE', sentence.twice, 1],
        );
        assert.deepEqual(ctx.asked, []);
    });

    for (const [reason, why] of [
        ['', 'no reason'],
        ['   ', 'a reason of blanks'],
        ['Discharge\tgranted', 'a reason with a tab'],
        ['x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH + 1), 'a reason one character too long'],
    ]) {
        test(`with ${why}, as the platform refuses it`, async () => {
            const { flow, ctx } = setUp();

            const error = await cliErrorOf(() =>
                flow.apply({ ...OPTIONS, keepWrittenOff: [`R-2026-00412=${reason}`] }),
            );

            assert.deepEqual(
                [error.code, error.message, error.exitCode],
                ['SUBSCRIBER_JOIN_KEEP_REASON_INVALID', sentence.reason('R-2026-00412'), 1],
            );
            assert.deepEqual(ctx.asked, []);
        });
    }

    test('a reason of the longest length is kept', async () => {
        const { flow } = setUp();
        const longest = 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH);

        const decision = await flow.preview({
            ...OPTIONS,
            keepWrittenOff: [`R-2026-00412=${longest}`],
        });

        assert.deepEqual(decision.plan.keptWrittenOff, [
            { invoiceId: 'invoice-412', reason: longest },
        ]);
    });

    test('naming an invoice the earlier subscriber has nothing written off of, before the second factor', async () => {
        const { flow, ctx, calls } = setUp();
        const unknown = 'R-2025-00300=It came along';

        const previewed = await cliErrorOf(() =>
            flow.preview({ ...OPTIONS, keepWrittenOff: [unknown] }),
        );
        const applied = await cliErrorOf(() =>
            flow.apply({ ...OPTIONS, yes: true, keepWrittenOff: [unknown] }),
        );

        for (const error of [previewed, applied]) {
            assert.deepEqual(
                [error.code, error.message, error.exitCode],
                [
                    'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
                    'The join keeps an invoice (R-2025-00300) written off of which nothing stands ' +
                        'written off at the earlier subscriber. Look at the join again.',
                    1,
                ],
            );
        }
        assert.ok(!ctx.asked.some((step) => step.startsWith('second factor')), ctx.asked.join());
        assert.ok(!calls.some(([call]) => call === 'join'), 'it joined anyway');
    });
});
