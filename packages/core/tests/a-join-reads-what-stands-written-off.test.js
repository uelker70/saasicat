// What a join reads of what stands written off of the subscribers' invoices,
// from the rows a store hands it: each invoice with something still written
// off, what is pursued beside it, and the reason the latest join that kept it
// so gave. The invoices are of 59.00 each: R-1 written off in full, R-2 paid
// 20.00 and its rest written off, R-3 written off and opened again by a
// reversal of 20.00.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    keptWriteOffsOf,
    subscriberJoinReadsWriteOffs,
    subscriberJoinWrittenOffOf,
} from '../dist/index.js';

const DISCHARGE = 'Restschuldbefreiung, AG Köln, 12 IN 345/27';
const FIRST_JOIN = new Date('2026-12-15T09:00:00.000Z');
const SECOND_JOIN = new Date('2027-04-01T09:00:00.000Z');

const invoiceOf = (id, number, subscriberId = 'old') => ({
    id,
    subscriberId,
    number,
    currency: 'EUR',
});
/** An entry of `invoiceId`, recorded at `at` where the test asks when, and else at noon of its day. */
const entryOf = (kind, invoiceId, amount, day, at = `${day}T12:00:00.000Z`) => ({
    id: `${kind}-${invoiceId}-${at}`,
    invoiceId,
    kind,
    amount,
    day,
    recordedAt: new Date(at),
});
const writeOff = (invoiceId, amount, day = '2026-12-10', at) =>
    entryOf('WRITE_OFF', invoiceId, amount, day, at);
const takenBack = (invoiceId, amount, day = '2026-12-20', at) =>
    entryOf('TAKEN_BACK', invoiceId, amount, day, at);
const keeping = (id, joinedAt, kept) => ({ id, joinedAt, keptWriteOffs: kept });

/** A reading of the three invoices of `old`, the entries and keepings as given. */
const readingOf = ({ entries, keepings = [], invoices, owed } = {}) => ({
    invoices: invoices ?? [
        invoiceOf('inv-3', 'R-2026-00414'),
        invoiceOf('inv-1', 'R-2026-00412'),
        invoiceOf('inv-2', 'R-2026-00413'),
    ],
    owed: owed ?? [
        { invoiceId: 'inv-1', owed: 59 },
        { invoiceId: 'inv-2', owed: 39 },
        { invoiceId: 'inv-3', owed: 59 },
    ],
    entries: entries ?? [writeOff('inv-1', 59), writeOff('inv-2', 39), writeOff('inv-3', 39)],
    keepings,
});

const standing = (invoiceId, number, amount, over = {}) => ({
    invoiceId,
    number,
    currency: 'EUR',
    amount,
    on: '2026-12-10',
    stillOwed: 0,
    keptBefore: null,
    ...over,
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what a join reads as written off of a subscriber’s invoices', () => {
    test('nothing where no invoice of it holds an entry', () => {
        assert.deepEqual(subscriberJoinWrittenOffOf(readingOf({ entries: [] }), 'old'), []);
        assert.deepEqual(
            subscriberJoinWrittenOffOf(
                { invoices: [], owed: [], entries: [], keepings: [] },
                'old',
            ),
            [],
        );
    });

    test('each invoice by its number, what stands and what is pursued beside it', () => {
        assert.deepEqual(subscriberJoinWrittenOffOf(readingOf(), 'old'), [
            standing('inv-1', 'R-2026-00412', 59),
            standing('inv-2', 'R-2026-00413', 39),
            standing('inv-3', 'R-2026-00414', 39, { stillOwed: 20 }),
        ]);
    });

    test('one invoice alone, where only it holds an entry', () => {
        const reading = readingOf({ entries: [writeOff('inv-2', 39)] });

        assert.deepEqual(subscriberJoinWrittenOffOf(reading, 'old'), [
            standing('inv-2', 'R-2026-00413', 39),
        ]);
    });

    test('only the invoices of the subscriber asked for', () => {
        const reading = readingOf({
            invoices: [
                invoiceOf('inv-1', 'R-2026-00412'),
                invoiceOf('inv-8', 'R-2026-00398', 'new'),
            ],
            owed: [
                { invoiceId: 'inv-1', owed: 59 },
                { invoiceId: 'inv-8', owed: 59 },
            ],
            entries: [writeOff('inv-1', 59), writeOff('inv-8', 59)],
        });

        assert.deepEqual(
            subscriberJoinWrittenOffOf(reading, 'new').map(({ invoiceId }) => invoiceId),
            ['inv-8'],
        );
        assert.deepEqual(
            subscriberJoinWrittenOffOf(reading, 'old').map(({ invoiceId }) => invoiceId),
            ['inv-1'],
        );
    });

    test('what stands after a taking back in part, and none of an invoice taken back in full', () => {
        const reading = readingOf({
            entries: [
                writeOff('inv-1', 59),
                takenBack('inv-1', 20),
                writeOff('inv-2', 39),
                takenBack('inv-2', 39),
            ],
            owed: [
                { invoiceId: 'inv-1', owed: 39 },
                { invoiceId: 'inv-2', owed: 0 },
                { invoiceId: 'inv-3', owed: 59 },
            ],
        });

        assert.deepEqual(subscriberJoinWrittenOffOf(reading, 'old'), [
            standing('inv-1', 'R-2026-00412', 39),
        ]);
    });

    test('the day of the latest write-off where it was written off twice', () => {
        const reading = readingOf({
            entries: [writeOff('inv-1', 39, '2026-12-10'), writeOff('inv-1', 20, '2027-01-05')],
        });

        assert.deepEqual(subscriberJoinWrittenOffOf(reading, 'old'), [
            standing('inv-1', 'R-2026-00412', 59, { on: '2027-01-05' }),
        ]);
    });

    test('in the order of their numbers whatever a store reads, by code points', () => {
        const reading = readingOf({
            invoices: [invoiceOf('inv-a', 'r-2026-1'), invoiceOf('inv-b', 'R-2026-2')],
            owed: [
                { invoiceId: 'inv-a', owed: 1 },
                { invoiceId: 'inv-b', owed: 1 },
            ],
            entries: [writeOff('inv-a', 1), writeOff('inv-b', 1)],
        });

        assert.deepEqual(
            subscriberJoinWrittenOffOf(reading, 'old').map(({ number }) => number),
            ['R-2026-2', 'r-2026-1'],
        );
    });

    test('refuses to name one whose debt it did not read', () => {
        assert.throws(
            () => subscriberJoinWrittenOffOf(readingOf({ owed: [] }), 'old'),
            /What invoice 'inv-3' owes was not read beside its write-offs/,
        );
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('what an earlier join kept written off', () => {
    test('carries the reason and the moment of the join that kept it', () => {
        const reading = readingOf({
            keepings: [keeping('join-1', FIRST_JOIN, [{ invoiceId: 'inv-2', reason: DISCHARGE }])],
        });

        const read = subscriberJoinWrittenOffOf(reading, 'old');

        assert.deepEqual(read[1].keptBefore, { reason: DISCHARGE, joinedAt: FIRST_JOIN });
        assert.deepEqual([read[0].keptBefore, read[2].keptBefore], [null, null]);
    });

    test('kept twice: the reason of the later join, whatever order they are read in', () => {
        const kept = (reason) => [{ invoiceId: 'inv-2', reason }];
        for (const keepings of [
            [
                keeping('join-1', FIRST_JOIN, kept(DISCHARGE)),
                keeping('join-2', SECOND_JOIN, kept('Still waived')),
            ],
            [
                keeping('join-2', SECOND_JOIN, kept('Still waived')),
                keeping('join-1', FIRST_JOIN, kept(DISCHARGE)),
            ],
        ]) {
            assert.deepEqual(
                subscriberJoinWrittenOffOf(readingOf({ keepings }), 'old')[1].keptBefore,
                {
                    reason: 'Still waived',
                    joinedAt: SECOND_JOIN,
                },
            );
        }
    });

    describe('and what became of the write-off since', () => {
        const KEPT = keeping('join-1', FIRST_JOIN, [{ invoiceId: 'inv-1', reason: DISCHARGE }]);
        const SHOWN = { reason: DISCHARGE, joinedAt: FIRST_JOIN };
        const AT_THE_JOIN = FIRST_JOIN.toISOString();
        const A_MOMENT_LATER = new Date(FIRST_JOIN.getTime() + 1).toISOString();

        /** What of `inv-1` stands written off after `entries`, and the keeping shown with it. */
        const afterwards = (entries, owed = 59, keepings = [KEPT]) => {
            const [read] = subscriberJoinWrittenOffOf(
                readingOf({ entries, keepings, owed: [{ invoiceId: 'inv-1', owed }] }),
                'old',
            );
            return [read.amount, read.keptBefore];
        };

        test('nothing: the reason given then is shown', () => {
            assert.deepEqual(afterwards([writeOff('inv-1', 59)]), [59, SHOWN]);
        });

        test('part of it taken back by money: still shown, for the rest', () => {
            assert.deepEqual(afterwards([writeOff('inv-1', 59), takenBack('inv-1', 58.99)], 0.01), [
                0.01,
                SHOWN,
            ]);
        });

        test('another part written off: still shown', () => {
            assert.deepEqual(
                afterwards([writeOff('inv-1', 39), writeOff('inv-1', 20, '2027-01-05')]),
                [59, SHOWN],
            );
        });

        test('taken back in full, by money or by a join, and written off again: not shown, whatever order a store reads the entries in', () => {
            const entries = [
                writeOff('inv-1', 59),
                takenBack('inv-1', 59),
                writeOff('inv-1', 59, '2027-02-01'),
            ];

            assert.deepEqual(afterwards(entries), [59, null]);
            assert.deepEqual(afterwards(entries.toReversed()), [59, null]);
        });

        test('taken back in full and written off again before the join that kept it: shown', () => {
            const entries = [
                writeOff('inv-1', 59, '2026-12-01'),
                takenBack('inv-1', 59, '2026-12-05'),
                writeOff('inv-1', 59, '2026-12-10'),
            ];

            assert.deepEqual(afterwards(entries), [59, SHOWN]);
        });

        test('kept again once it was written off again: the later reason, and none where that one is over too', () => {
            const later = keeping('join-2', SECOND_JOIN, [
                { invoiceId: 'inv-1', reason: 'Still waived' },
            ]);
            const entries = [
                writeOff('inv-1', 59),
                takenBack('inv-1', 59),
                writeOff('inv-1', 59, '2027-02-01'),
            ];

            assert.deepEqual(afterwards(entries, 59, [later, KEPT]), [
                59,
                { reason: 'Still waived', joinedAt: SECOND_JOIN },
            ]);
            assert.deepEqual(
                afterwards(
                    [
                        ...entries,
                        takenBack('inv-1', 59, '2027-05-01'),
                        writeOff('inv-1', 59, '2027-06-01'),
                    ],
                    59,
                    [later, KEPT],
                ),
                [59, null],
            );
        });

        test('written off at the moment of the join is what the join kept; a moment later is not', () => {
            assert.deepEqual(afterwards([writeOff('inv-1', 59, '2026-12-15', AT_THE_JOIN)]), [
                59,
                SHOWN,
            ]);
            assert.deepEqual(afterwards([writeOff('inv-1', 59, '2026-12-15', A_MOMENT_LATER)]), [
                59,
                null,
            ]);
        });

        test('entries of one moment count in the order a store lists them, by their ids', () => {
            const at = '2027-02-01T12:00:00.000Z';
            const first = { ...takenBack('inv-1', 59, '2027-02-01', at), id: 'a' };
            const then = { ...writeOff('inv-1', 59, '2027-02-01', at), id: 'b' };
            for (const together of [
                [first, then],
                [then, first],
            ]) {
                assert.deepEqual(afterwards([writeOff('inv-1', 59), ...together]), [59, null]);
            }
        });

        test('cents add up without a remainder: taken back in three parts is taken back in full', () => {
            const entries = [
                writeOff('inv-1', 0.3),
                takenBack('inv-1', 0.1, '2026-12-20'),
                takenBack('inv-1', 0.1, '2026-12-21'),
                takenBack('inv-1', 0.1, '2026-12-22'),
                writeOff('inv-1', 0.3, '2027-02-01'),
            ];

            assert.deepEqual(afterwards(entries, 0.3), [0.3, null]);
        });
    });

    test('none for an invoice a join did not keep, though it kept others', () => {
        const reading = readingOf({
            keepings: [keeping('join-1', FIRST_JOIN, [{ invoiceId: 'inv-9', reason: DISCHARGE }])],
        });

        assert.ok(
            subscriberJoinWrittenOffOf(reading, 'old').every((each) => each.keptBefore === null),
        );
    });

    test('a join that kept nothing is read as keeping nothing', () => {
        assert.deepEqual(keptWriteOffsOf([], 'join-1'), []);
    });

    test('each invoice kept with its reason, read back as written', () => {
        const kept = [
            { invoiceId: 'inv-1', reason: DISCHARGE },
            { invoiceId: 'inv-2', reason: 'Still waived' },
        ];

        assert.deepEqual(keptWriteOffsOf(structuredClone(kept), 'join-1'), kept);
    });

    for (const [what, value] of [
        ['not a list', { invoiceId: 'inv-1', reason: DISCHARGE }],
        ['nothing at all', null],
        ['an entry that is not an object', ['inv-1']],
        ['an entry without its invoice', [{ reason: DISCHARGE }]],
        ['an invoice that is not text', [{ invoiceId: 7, reason: DISCHARGE }]],
        ['an entry without its reason', [{ invoiceId: 'inv-1' }]],
        ['an empty reason', [{ invoiceId: 'inv-1', reason: '' }]],
    ]) {
        test(`stops the read at ${what}, naming the join`, () => {
            assert.throws(
                () => keptWriteOffsOf(value, 'join-7'),
                /subscriber_joins row 'join-7' keeps written off what is not a list/,
            );
        });
    }
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('whether a join reads what stands written off', () => {
    test('where the schema keeps the invoices, what settles and corrects them, and the entries', () => {
        assert.equal(subscriberJoinReadsWriteOffs(), true);
        assert.equal(subscriberJoinReadsWriteOffs(['SubscriberShrink', 'TermsVersion']), true);
    });

    for (const model of [
        'SubscriptionInvoice',
        'SubscriptionInvoiceSettlement',
        'SubscriptionInvoiceCancellation',
        'SubscriptionInvoiceWriteOff',
    ]) {
        test(`not where it leaves out ${model}`, () => {
            assert.equal(subscriberJoinReadsWriteOffs([model]), false);
        });
    }
});
