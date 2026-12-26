// Whether the operator may delete a tenant with their own hand: before its day,
// on an order or at the customer's wish, or past it where only the platform
// holds it itself. The deletion cannot be taken back, so the dialog, the command
// and the server ask one rule, and each refusal says which of its conditions did
// not hold.
//
// The installation's days are read in its zone: `Europe/Berlin` begins
// 30 November at 23:00 UTC on 29 November.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    OPERATOR_DELETION_CATEGORIES,
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    commercialBaselineOf,
    commercialRecordLost,
    operatorDeletionCategoryRefusal,
    operatorDeletionRefusal,
    operatorDeletionRefusalOf,
    operatorReasonLength,
    operatorReasonRefusal,
    tenantDeletionStatusOf,
    typedNameMatches,
} from '../dist/index.js';

const ZONE = 'Europe/Berlin';
const END = { deletesOn: '2026-11-30' };
const LAST_MOMENT_BEFORE = new Date('2026-11-29T22:59:59.999Z');
const FIRST_MOMENT_OF_THE_DAY = new Date('2026-11-29T23:00:00.000Z');
const LONG_BEFORE = new Date('2026-11-05T10:00:00.000Z');
const LONG_AFTER = new Date('2026-12-15T10:00:00.000Z');

const UNMARKED = { kind: 'unmarked', expected: 'ahp-prod' };
const DIFFERS = { kind: 'differs', expected: 'ahp-prod', marked: 'ahp-staging' };
const NOTHING_HOLDS = {
    verdict: { kind: 'matches', identifier: 'ahp-prod' },
    hasSubscriber: true,
    contractRunsPastEnd: false,
    isPilot: false,
    suspended: false,
    planChangeDue: false,
    accountUnreadable: false,
};

/** The holds the operator's deletion does not go past, each alone, in the order they are asked. */
const REFUSING_HOLDS = [
    { refusal: 'installation-unmarked', holds: { verdict: UNMARKED } },
    { refusal: 'installation-differs', holds: { verdict: DIFFERS } },
    { refusal: 'no-subscriber', holds: { hasSubscriber: false } },
    { refusal: 'contract-runs-past-end', holds: { contractRunsPastEnd: true } },
];

/** The holds the platform keeps itself, alone and together. */
const PLATFORM_HOLDS = [
    { name: 'a pilot', holds: { isPilot: true } },
    { name: 'a tenant that may be a pilot', holds: { isPilot: null } },
    { name: 'a suspended tenant', holds: { suspended: true } },
    { name: 'a suspended pilot', holds: { isPilot: true, suspended: true } },
    { name: 'a tenant whose change of plan is due', holds: { planChangeDue: true } },
    { name: 'a tenant whose account cannot be read', holds: { accountUnreadable: true } },
    {
        name: 'a pilot whose change of plan is due',
        holds: { isPilot: true, planChangeDue: true },
    },
];

function refusalOf({ begun = false, end = END, holds = {}, now = LONG_BEFORE } = {}) {
    return operatorDeletionRefusal({
        begun,
        end,
        holds: { ...NOTHING_HOLDS, ...holds },
        now,
        timeZone: ZONE,
    });
}

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('before its day, the operator deletes a tenant early', () => {
    test('up to the last moment before the day in the installation', () => {
        assert.equal(refusalOf({ now: LAST_MOMENT_BEFORE }), null);
    });

    test('from the first moment of the day the run takes it, and the operator does not', () => {
        assert.equal(refusalOf({ now: FIRST_MOMENT_OF_THE_DAY }), 'not-early');
        assert.equal(refusalOf({ now: LONG_AFTER }), 'not-early');
    });

    for (const { name, holds } of PLATFORM_HOLDS) {
        test(`${name} is deleted early like any other`, () => {
            assert.equal(refusalOf({ holds }), null);
        });
    }

    for (const { refusal, holds } of REFUSING_HOLDS) {
        test(`${refusal} refuses it`, () => {
            assert.equal(refusalOf({ holds }), refusal);
        });
    }

    test('without a recorded end there is no day to be earlier than', () => {
        assert.equal(refusalOf({ end: null }), 'no-end');
    });

    test('a deletion that has begun is not begun again', () => {
        assert.equal(refusalOf({ begun: true }), 'deletion-begun');
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('from its day on, the operator deletes only what the platform holds', () => {
    for (const { name, holds } of PLATFORM_HOLDS) {
        test(`${name}: from the first moment of the day, and as long as that holds`, () => {
            assert.equal(refusalOf({ holds, now: FIRST_MOMENT_OF_THE_DAY }), null);
            assert.equal(refusalOf({ holds, now: LONG_AFTER }), null);
        });

        for (const { refusal, holds: refusing } of REFUSING_HOLDS) {
            test(`${name}, held by ${refusal} as well, is refused for that`, () => {
                assert.equal(
                    refusalOf({ holds: { ...holds, ...refusing }, now: LONG_AFTER }),
                    refusal,
                );
            });
        }
    }

    for (const { refusal, holds } of REFUSING_HOLDS) {
        test(`${refusal} alone refuses it by its own name, not as one the run takes`, () => {
            assert.equal(refusalOf({ holds, now: LONG_AFTER }), refusal);
        });
    }
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('where several conditions fail, the first the rule asks is the answer', () => {
    const EVERYTHING = {
        verdict: UNMARKED,
        hasSubscriber: false,
        contractRunsPastEnd: true,
        isPilot: true,
        suspended: true,
        planChangeDue: true,
        accountUnreadable: true,
    };

    for (const { refusal, state } of [
        { refusal: 'deletion-begun', state: { begun: true, end: null, holds: EVERYTHING } },
        { refusal: 'no-end', state: { end: null, holds: EVERYTHING } },
        { refusal: 'installation-unmarked', state: { holds: EVERYTHING } },
        {
            refusal: 'no-subscriber',
            state: { holds: { ...EVERYTHING, verdict: NOTHING_HOLDS.verdict } },
        },
        {
            refusal: 'contract-runs-past-end',
            state: {
                holds: { ...EVERYTHING, verdict: NOTHING_HOLDS.verdict, hasSubscriber: true },
            },
        },
    ]) {
        test(`${refusal}, before the day and after it`, () => {
            assert.equal(refusalOf({ ...state, now: LONG_BEFORE }), refusal);
            assert.equal(refusalOf({ ...state, now: LONG_AFTER }), refusal);
        });
    }
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('a page asks the rule of where the deletion stands, and is answered as the server is', () => {
    const LEASE_MS = 60_000;
    const VERDICTS = [NOTHING_HOLDS.verdict, UNMARKED, DIFFERS];
    const MOMENTS = [LONG_BEFORE, LAST_MOMENT_BEFORE, FIRST_MOMENT_OF_THE_DAY, LONG_AFTER];

    /** Every combination of what may hold a deletion. */
    const EVERY_HOLDING = VERDICTS.flatMap((verdict) =>
        [true, false].flatMap((hasSubscriber) =>
            [true, false].flatMap((contractRunsPastEnd) =>
                [true, false, null].flatMap((isPilot) =>
                    [true, false].flatMap((suspended) =>
                        [true, false].flatMap((planChangeDue) =>
                            [true, false].map((accountUnreadable) => ({
                                verdict,
                                hasSubscriber,
                                contractRunsPastEnd,
                                isPilot,
                                suspended,
                                planChangeDue,
                                accountUnreadable,
                            })),
                        ),
                    ),
                ),
            ),
        ),
    );

    const COUNTS = {
        subscriber: 1,
        contracts: 2,
        charges: 5,
        invoices: 3,
        payments: 3,
        credits: 0,
    };
    const BEGUN = {
        deletesOn: END.deletesOn,
        startedAt: LONG_BEFORE,
        closedAt: null,
        halt: null,
        claimedAt: null,
        attempts: 0,
        lastFailure: null,
        commercialBefore: COUNTS,
        commercialAfter: COUNTS,
        resumptions: [],
        stores: [],
    };
    const FAILURE = { step: 'erase', store: 'files', code: 'timeout', at: LONG_BEFORE };
    const RECORDS = [
        ['not begun', null],
        ['under way', BEGUN],
        ['being retried', { ...BEGUN, attempts: 1, lastFailure: FAILURE }],
        [
            'halted over a lost commercial record',
            {
                ...BEGUN,
                halt: 'commercial-record-lost',
                commercialAfter: { ...COUNTS, invoices: 2 },
            },
        ],
        ['closed', { ...BEGUN, closedAt: LONG_BEFORE }],
    ];

    for (const [what, record] of RECORDS) {
        for (const end of [END, null]) {
            test(`${what}, ${end ? 'with' : 'without'} a recorded end: in every state and at every moment`, () => {
                let asked = 0;
                for (const holds of EVERY_HOLDING) {
                    for (const now of MOMENTS) {
                        const status = tenantDeletionStatusOf({
                            end,
                            record,
                            holds,
                            now,
                            timeZone: ZONE,
                            leaseMs: LEASE_MS,
                        });
                        const shown = status && { status, record };
                        const asTheServer = operatorDeletionRefusal({
                            begun: record !== null,
                            end,
                            holds,
                            now,
                            timeZone: ZONE,
                        });
                        assert.equal(
                            operatorDeletionRefusalOf(shown),
                            asTheServer,
                            JSON.stringify({ holds, now }),
                        );
                        asked += 1;
                    }
                }
                assert.equal(asked, 3 * 2 * 2 * 3 * 2 * 2 * 2 * MOMENTS.length);
            });
        }
    }
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('that the deletion was due is a reason only from its day on', () => {
    const categoryRefusalAt = (category, now) =>
        operatorDeletionCategoryRefusal(category, { end: END, now, timeZone: ZONE });

    test('it is one of five kinds of reason', () => {
        assert.deepEqual(OPERATOR_DELETION_CATEGORIES, [
            'abuse',
            'authority-order',
            'tenant-request',
            'other-legal',
            'due',
        ]);
    });

    test('refused up to the last moment before the day, taken from its first', () => {
        assert.equal(categoryRefusalAt('due', LAST_MOMENT_BEFORE), 'not-due-yet');
        assert.equal(categoryRefusalAt('due', FIRST_MOMENT_OF_THE_DAY), null);
        assert.equal(categoryRefusalAt('due', LONG_AFTER), null);
    });

    for (const category of OPERATOR_DELETION_CATEGORIES.filter((kind) => kind !== 'due')) {
        test(`${category} holds before the day and after it`, () => {
            assert.equal(categoryRefusalAt(category, LAST_MOMENT_BEFORE), null);
            assert.equal(categoryRefusalAt(category, FIRST_MOMENT_OF_THE_DAY), null);
        });
    }
});

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
describe('the operator types the name of the tenant to delete', () => {
    // `ü` as one character, and as a `u` with the dots set on it.
    const COMPOSED = 'Fahrschule Müller';
    const DECOMPOSED = 'Fahrschule Müller';

    for (const { name, typed, tenant, matches } of [
        { name: 'as it is written', typed: 'Acme', tenant: 'Acme', matches: true },
        { name: 'with spaces around it', typed: '  Acme\t', tenant: 'Acme', matches: true },
        {
            name: 'of a tenant kept with a space around it',
            typed: 'Acme',
            tenant: ' Acme ',
            matches: true,
        },
        {
            name: 'with an accent the keyboard composes otherwise than the record',
            typed: DECOMPOSED,
            tenant: COMPOSED,
            matches: true,
        },
        {
            name: 'with an accent the record keeps otherwise than the keyboard',
            typed: COMPOSED,
            tenant: DECOMPOSED,
            matches: true,
        },
        {
            name: 'copied from the page, which shows two spaces inside it as one',
            typed: 'Auto Haus Nord',
            tenant: 'Auto  Haus\u00a0Nord',
            matches: true,
        },
        {
            name: 'with a tab and more spaces inside it than the record keeps',
            typed: 'Auto\t Haus \u00a0 Nord',
            tenant: 'Auto Haus Nord',
            matches: true,
        },
        { name: 'in other capitals', typed: 'ACME', tenant: 'Acme', matches: false },
        { name: 'only in part', typed: 'Acm', tenant: 'Acme', matches: false },
        { name: 'without its accent', typed: 'Muller', tenant: 'Müller', matches: false },
        {
            name: 'without the space inside it',
            typed: 'AcmeNord',
            tenant: 'Acme Nord',
            matches: false,
        },
        { name: 'left empty', typed: '', tenant: 'Acme', matches: false },
        {
            name: 'left empty for a tenant without a name',
            typed: ' ',
            tenant: ' ',
            matches: false,
        },
    ]) {
        test(`${name}: ${matches ? 'taken' : 'not taken'}`, () => {
            assert.equal(typedNameMatches(typed, tenant), matches);
        });
    }
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('what a commercial record is counted against', () => {
    const BEFORE = {
        subscriber: 1,
        contracts: 2,
        charges: 5,
        invoices: 3,
        payments: 3,
        credits: 0,
    };
    const ONE_INVOICE_LOST = { ...BEFORE, invoices: 2 };

    const BOTH_INVOICES_LOST = { ...BEFORE, invoices: 1 };
    const resumed = (day, counts) => ({
        at: new Date(`2026-12-${day}T09:00:00.000Z`),
        lossAccepted: counts && { reason: 'Agreed with the auditor', counts },
    });

    for (const [what, resumptions] of [
        ['where nobody resumed it', []],
        ['where it was resumed with no loss accepted', [resumed('02', null)]],
    ]) {
        test(`until a loss is accepted, what it was before the first store erased: ${what}`, () => {
            const baseline = commercialBaselineOf({ commercialBefore: BEFORE, resumptions });
            assert.deepEqual(baseline, BEFORE);
            assert.deepEqual(commercialRecordLost(baseline, ONE_INVOICE_LOST), ['invoices']);
        });
    }

    for (const [what, resumptions, accepted] of [
        ['the one accepted', [resumed('02', ONE_INVOICE_LOST)], ONE_INVOICE_LOST],
        [
            'the last of two',
            [resumed('02', ONE_INVOICE_LOST), resumed('05', BOTH_INVOICES_LOST)],
            BOTH_INVOICES_LOST,
        ],
        [
            'the one accepted before it was resumed whole again',
            [resumed('02', ONE_INVOICE_LOST), resumed('05', null)],
            ONE_INVOICE_LOST,
        ],
    ]) {
        test(`once it is, what the operator accepted: that loss holds nothing, a further one does: ${what}`, () => {
            const baseline = commercialBaselineOf({ commercialBefore: BEFORE, resumptions });
            assert.deepEqual(baseline, accepted);
            assert.deepEqual(commercialRecordLost(baseline, accepted), []);
            assert.deepEqual(commercialRecordLost(baseline, { ...accepted, invoices: 0 }), [
                'invoices',
            ]);
        });
    }

    test('nothing, where no store has been asked to erase yet', () => {
        assert.equal(commercialBaselineOf({ commercialBefore: null, resumptions: [] }), null);
    });
});

describe('the reason an operator writes', () => {
    test('is as long as its characters of Unicode, whatever the browser counts', () => {
        for (const [reason, length] of [
            ['', 0],
            ['Abuse', 5],
            ['\u{1F5D1}', 1],
            ['\u2764\uFE0F', 2],
            ['ü', 1],
            ['a\nb ', 4],
        ]) {
            assert.equal(operatorReasonLength(reason), length, JSON.stringify(reason));
        }
    });

    test('is bounded as every other written reason is', () => {
        assert.equal(OPERATOR_DELETION_REASON_MAX_LENGTH, 500);
    });

    // An emoji is one character to the database and two units to `.length`, and
    // a heart with its variation selector is two and three. Counted otherwise
    // here, a reason would pass and the database refuse it, or the reverse.
    const MAX = OPERATOR_DELETION_REASON_MAX_LENGTH;
    for (const [what, reason, refusal] of [
        ['one letter', 'a', null],
        ['as many letters as are kept', 'a'.repeat(MAX), null],
        ['one letter more', 'a'.repeat(MAX + 1), 'too-long'],
        ['as many emoji as are kept', '\u{1F5D1}'.repeat(MAX), null],
        ['one emoji more', '\u{1F5D1}'.repeat(MAX + 1), 'too-long'],
        ['emoji of two characters, as many as are kept', '\u2764\uFE0F'.repeat(MAX / 2), null],
        ['such emoji and one letter more', `${'\u2764\uFE0F'.repeat(MAX / 2)}a`, 'too-long'],
        ['spaces around it that make it too long', `a${' '.repeat(MAX)}`, 'too-long'],
        ['nothing', '', 'empty'],
        ['nothing but spaces, a line break and a no-break space', ' \t\n\u00a0', 'empty'],
        ['a NUL character, which the database refuses', 'Chargeback\u0000', 'invalid-character'],
        ['nothing but a NUL character', '\u0000', 'invalid-character'],
        ['a NUL character past the bound', `${'a'.repeat(MAX)}\u0000`, 'too-long'],
    ]) {
        test(`${what}: ${refusal ?? 'taken'}`, () => {
            assert.equal(operatorReasonRefusal(reason), refusal);
        });
    }
});
