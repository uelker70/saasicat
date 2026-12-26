// What the subscriber's record says of who moved a tenant's deletion, when and
// why, in sentences a reader understands years later without the system: a
// run or the operator began it — the operator before the day announced or once
// it had come — the platform held it on that day or after it, and the operator
// resumed it after a halt, accepting a loss or finding the commercial record
// whole again. Roles, never a person. And what a deletion halted for a lost
// commercial record waits for: the operator's command, with the tenant's id.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PLATFORM_DELETION_HOLDS } from '@saasicat/core';

import {
    SA_MESSAGES,
    tenantDeletionCourse,
    tenantDeletionRecordWording,
    tenantDeletionWording,
} from '../dist/index.js';

const MESSAGES = {
    en: {
        deletion: SA_MESSAGES.en.tenants.detail.deletion,
        record: SA_MESSAGES.en.subscribers.record.deletions,
    },
    de: {
        deletion: SA_MESSAGES.de.tenants.detail.deletion,
        record: SA_MESSAGES.de.subscribers.record.deletions,
    },
};
const WRITE = {
    day: (day) => `[${day}]`,
    moment: (iso) => `<${iso}>`,
    size: (bytes) => `${bytes} B`,
};

const DELETES_ON = '2026-12-01';
const STARTED = '2026-11-20T13:04:00.000Z';

const COMMERCIAL = {
    subscriber: 1,
    contracts: 2,
    charges: 26,
    invoices: 14,
    payments: 13,
    credits: 1,
};

/** A moment and the days around it in the installation's zone, as the server hands them out. */
function daysOf(from, until = from) {
    return { until, from };
}

/** A record of a begun deletion, every part empty unless `overrides` says otherwise. */
function recordOf(overrides = {}) {
    return {
        exportOfferedFrom: '2026-10-31T09:00:00.000Z',
        exportBlockedBySuspension: false,
        announcedOn: null,
        keep: [],
        stores: [],
        commercialBefore: null,
        commercialAfter: null,
        startedAt: STARTED,
        closedAt: null,
        attempts: 0,
        lastFailure: null,
        byOperator: null,
        heldPastDay: null,
        resumptions: [],
        reminders: [],
        downloads: [],
        ...overrides,
    };
}

/** The operator's deletion, confirmed on the installation's day `day`. */
function byOperator(day, category = 'abuse', reason = 'Mass mailing reported by the provider.') {
    return {
        category,
        reason,
        confirmedAt: `${day}T13:04:00.000Z`,
        confirmedDays: daysOf(day),
    };
}

/** What held it past its day, first found on the installation's day `day`. */
function heldPastDay(day, by) {
    return { from: `${day}T00:15:00.000Z`, fromDays: daysOf(day), by };
}

/** A resumption on the installation's day `day`, accepting `counts` with `reason`, or none. */
function resumption(day, accepted = null) {
    return { at: `${day}T09:30:00.000Z`, atDays: daysOf(day), lossAccepted: accepted };
}

const course = (record, locale = 'en') =>
    tenantDeletionCourse(record, DELETES_ON, MESSAGES[locale], WRITE);

// @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
describe('who moved a deletion, in the record', () => {
    test('begun by a run, with nothing held and nothing resumed: who began it and when, and nothing else', () => {
        assert.deepEqual(course(recordOf()), [`A run began the deletion on <${STARTED}>.`]);
    });

    test('begun early by the operator: the day they confirmed, the day announced, the kind of reason and the reason as written', () => {
        assert.deepEqual(course(recordOf({ byOperator: byOperator('2026-11-20') })), [
            'The operator confirmed the deletion on [2026-11-20], beginning it before the announced deletion day [2026-12-01]. Kind of reason: Abuse. Reason as written: “Mass mailing reported by the provider.”',
        ]);
    });

    for (const { confirmed, early } of [
        { confirmed: '2026-11-30', early: true },
        { confirmed: '2026-12-01', early: false },
        { confirmed: '2026-12-02', early: false },
    ]) {
        test(`confirmed on ${confirmed} against the deletion day ${DELETES_ON} reads as ${early ? 'early' : 'once the day had come'}`, () => {
            const [line] = course(recordOf({ byOperator: byOperator(confirmed, 'due', 'Due.') }));

            assert.equal(line.includes('before the announced deletion day'), early);
            assert.equal(line.includes('once the announced deletion day'), !early);
        });
    }

    test('held past its day by a pilot and a suspension, then deleted by the operator: what held it and since when, then their deletion', () => {
        const record = recordOf({
            heldPastDay: heldPastDay('2026-12-01', ['pilot', 'suspended']),
            byOperator: byOperator('2026-12-14', 'due', 'Pilot ended without a contract.'),
        });

        assert.deepEqual(course(record), [
            'On its deletion day or after it, the platform held the deletion, first found on [2026-12-01], by: Pilot, Suspension.',
            'The operator confirmed the deletion on [2026-12-14], beginning it once the announced deletion day [2026-12-01] had come. Kind of reason: Deletion day has come. Reason as written: “Pilot ended without a contract.”',
        ]);
    });

    test('held only because nobody could tell whether it was a pilot: no hold is kept, and the operator still deleted it after the day', () => {
        const record = recordOf({ byOperator: byOperator('2026-12-14', 'due', 'Unclear pilot.') });

        const lines = course(record);

        assert.equal(lines.length, 1);
        assert.match(
            lines[0],
            /^The operator confirmed the deletion on \[2026-12-14\], beginning it once/,
        );
    });

    test('held past its day and begun by a run once nothing held it any more', () => {
        const record = recordOf({ heldPastDay: heldPastDay('2026-12-01', ['suspended']) });

        assert.deepEqual(course(record), [
            'On its deletion day or after it, the platform held the deletion, first found on [2026-12-01], by: Suspension.',
            `A run began the deletion on <${STARTED}>.`,
        ]);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('resumed once the commercial record was whole again: the day, and that nothing was accepted', () => {
        const record = recordOf({ resumptions: [resumption('2026-12-03')] });

        assert.deepEqual(course(record).slice(1), [
            'On [2026-12-03] the operator resumed the halted deletion; the commercial record was whole again.',
        ]);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('resumed accepting a loss: the day, each part that fell from before to what was accepted, and the reason as written', () => {
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            resumptions: [
                resumption('2026-12-03', {
                    reason: 'Invoice moved to the archive by hand.',
                    counts: { ...COMMERCIAL, invoices: 13, payments: 12 },
                }),
            ],
        });

        assert.deepEqual(course(record).slice(1), [
            'On [2026-12-03] the operator resumed the halted deletion and accepted the loss (Invoices 14 → 13, Payments 13 → 12). Reason as written: “Invoice moved to the archive by hand.”',
        ]);
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('two losses accepted one after the other: the second counted from the first, each with its own reason', () => {
        const first = { ...COMMERCIAL, invoices: 13 };
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            resumptions: [
                resumption('2026-12-03', { reason: 'First.', counts: first }),
                resumption('2026-12-04'),
                resumption('2026-12-05', { reason: 'Second.', counts: { ...first, invoices: 12 } }),
            ],
        });

        assert.deepEqual(course(record).slice(1), [
            'On [2026-12-03] the operator resumed the halted deletion and accepted the loss (Invoices 14 → 13). Reason as written: “First.”',
            'On [2026-12-04] the operator resumed the halted deletion; the commercial record was whole again.',
            'On [2026-12-05] the operator resumed the halted deletion and accepted the loss (Invoices 13 → 12). Reason as written: “Second.”',
        ]);
    });

    test('in the order it happened: the hold, the beginning, then each resumption', () => {
        const record = recordOf({
            heldPastDay: heldPastDay('2026-12-01', ['pilot']),
            byOperator: byOperator('2026-12-02', 'due', 'Due.'),
            resumptions: [resumption('2026-12-03')],
        });

        const lines = course(record);

        assert.match(lines[0], /^On its deletion day or after it, the platform held/);
        assert.match(lines[1], /^The operator confirmed/);
        assert.match(lines[2], /^On \[2026-12-03\] the operator resumed/);
    });

    test('every kind of reason and every hold is worded, in English and in German', () => {
        for (const locale of ['en', 'de']) {
            const { byOperator: words } = MESSAGES[locale].deletion;
            for (const category of [
                'abuse',
                'authority-order',
                'tenant-request',
                'other-legal',
                'due',
            ]) {
                const [line] = course(
                    recordOf({ byOperator: byOperator('2026-11-20', category, 'R.') }),
                    locale,
                );
                assert.ok(line.includes(words.categories[category]), `${locale} ${category}`);
            }
            for (const hold of PLATFORM_DELETION_HOLDS) {
                const [line] = course(
                    recordOf({ heldPastDay: heldPastDay('2026-12-01', [hold]) }),
                    locale,
                );
                assert.ok(line.endsWith(`${words.heldBy[hold]}.`), `${locale} ${hold}`);
            }
        }
    });

    test('in German, the same course in German, naming roles alone', () => {
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            heldPastDay: heldPastDay('2026-12-01', ['pilot']),
            byOperator: byOperator('2026-12-14', 'due', 'Pilot ohne Vertrag beendet.'),
            resumptions: [
                resumption('2026-12-15'),
                resumption('2026-12-16', {
                    reason: 'Bekannt.',
                    counts: { ...COMMERCIAL, invoices: 13 },
                }),
            ],
        });

        assert.deepEqual(course(record, 'de'), [
            'Am Löschtag oder danach hat die Plattform die Löschung angehalten, zuerst festgestellt am [2026-12-01], durch: Pilot.',
            'Der Betreiber hat die Löschung am [2026-12-14] bestätigt und damit begonnen, nachdem der angekündigte Löschtag [2026-12-01] erreicht war. Art des Grundes: Löschtag ist erreicht. Grund im Wortlaut: „Pilot ohne Vertrag beendet.“',
            'Am [2026-12-15] hat der Betreiber die angehaltene Löschung fortgesetzt; der kaufmännische Datensatz war wieder vollständig.',
            'Am [2026-12-16] hat der Betreiber die angehaltene Löschung fortgesetzt und den Verlust angenommen (Rechnungen 14 → 13). Grund im Wortlaut: „Bekannt.“',
        ]);
        assert.deepEqual(course(recordOf({ byOperator: byOperator('2026-11-20') }), 'de'), [
            'Der Betreiber hat die Löschung am [2026-11-20] bestätigt und damit vor dem angekündigten Löschtag [2026-12-01] begonnen. Art des Grundes: Missbrauch. Grund im Wortlaut: „Mass mailing reported by the provider.“',
        ]);
        assert.deepEqual(course(recordOf(), 'de'), [
            `Ein Lauf hat die Löschung am <${STARTED}> begonnen.`,
        ]);
    });
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('the commercial record before, as accepted, and after', () => {
    const wordingOf = (resumptions, commercialAfter = COMMERCIAL) =>
        tenantDeletionRecordWording(
            recordOf({ commercialBefore: COMMERCIAL, commercialAfter, resumptions }),
            MESSAGES.en,
            WRITE,
        );

    test('with no loss accepted, there is no column of what was accepted', () => {
        const wording = wordingOf([resumption('2026-12-03')]);

        assert.deepEqual(wording.acceptedColumns, []);
        assert.deepEqual(wording.commercial[3], {
            part: 'Invoices',
            before: 14,
            accepted: [],
            after: 14,
            lost: false,
        });
    });

    test('each loss accepted is a column of its own, in the order accepted, between before and after', () => {
        const first = { ...COMMERCIAL, invoices: 13 };
        const second = { ...first, invoices: 12 };
        const wording = wordingOf(
            [
                resumption('2026-12-03', { reason: 'First.', counts: first }),
                resumption('2026-12-04'),
                resumption('2026-12-05', { reason: 'Second.', counts: second }),
            ],
            { ...second, invoices: 11 },
        );

        assert.deepEqual(wording.acceptedColumns, [
            'Accepted on [2026-12-03]',
            'Accepted on [2026-12-05]',
        ]);
        assert.deepEqual(wording.commercial[3], {
            part: 'Invoices',
            before: 14,
            accepted: [13, 12],
            after: 11,
            lost: true,
        });
        assert.deepEqual(wording.commercial[0], {
            part: 'Subscriber',
            before: 1,
            accepted: [1, 1],
            after: 1,
            lost: false,
        });
    });

    test('in German, the column of what was accepted in German', () => {
        const wording = tenantDeletionRecordWording(
            recordOf({
                commercialBefore: COMMERCIAL,
                commercialAfter: COMMERCIAL,
                resumptions: [resumption('2026-12-03', { reason: 'R.', counts: COMMERCIAL })],
            }),
            MESSAGES.de,
            WRITE,
        );

        assert.deepEqual(wording.acceptedColumns, ['Angenommen am [2026-12-03]']);
    });
});

/** A deletion halted because `store` took `lost` along, of the tenant `tenantId`. */
function haltedForLoss(tenantId, store) {
    return {
        tenantId,
        status: {
            kind: 'halted',
            deletesOn: DELETES_ON,
            heldBy: [{ reason: 'commercial-record-lost', store, lost: ['invoices'] }],
        },
        record: recordOf({
            commercialBefore: COMMERCIAL,
            commercialAfter: { ...COMMERCIAL, invoices: 13 },
        }),
    };
}

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a deletion halted for a lost commercial record names what resumes it', () => {
    test('the command on the application’s command line, with the tenant’s id, after the store and what fell', () => {
        const { reasons } = tenantDeletionWording(
            haltedForLoss('t-0009', 'notes-data'),
            MESSAGES.en.deletion,
            WRITE,
        );

        assert.deepEqual(reasons, [
            "Store “notes-data” took parts of the commercial record with it (Invoices 14 → 13). No further store erases until the operator resumes the deletion: “tenants resume-deletion t-0009” on the application's command line shows what is missing.",
        ]);
    });

    test('found short with no store to lay it at, the same command', () => {
        const { reasons } = tenantDeletionWording(
            haltedForLoss('t-0009', null),
            MESSAGES.en.deletion,
            WRITE,
        );

        assert.deepEqual(reasons, [
            "Parts of the commercial record are missing (Invoices 14 → 13). No further store erases until the operator resumes the deletion: “tenants resume-deletion t-0009” on the application's command line shows what is missing.",
        ]);
    });

    test('in German, the same command', () => {
        const { reasons } = tenantDeletionWording(
            haltedForLoss('t-0009', 'notes-data'),
            MESSAGES.de.deletion,
            WRITE,
        );

        assert.deepEqual(reasons, [
            'Speicher „notes-data“ hat Teile des kaufmännischen Datensatzes mitgenommen (Rechnungen 14 → 13). Kein weiterer Speicher löscht, bis der Betreiber die Löschung fortsetzt: „tenants resume-deletion t-0009“ in der Kommandozeile der Anwendung zeigt, was fehlt.',
        ]);
    });

    test('beside the installation’s mark, both are named, and only the lost record names the command', () => {
        const halted = haltedForLoss('t-0009', 'notes-data');
        const marked = {
            ...halted,
            status: {
                ...halted.status,
                heldBy: [
                    { reason: 'installation-unmarked', expected: 'prod' },
                    ...halted.status.heldBy,
                ],
            },
        };

        const { reasons } = tenantDeletionWording(marked, MESSAGES.en.deletion, WRITE);

        assert.equal(reasons.length, 2);
        assert.equal(reasons[0].includes('resume-deletion'), false);
        assert.equal(reasons[1].includes('tenants resume-deletion t-0009'), true);
    });

    test('no other reason names it, in either language', () => {
        const others = [
            { reason: 'installation-differs', expected: 'prod', marked: 'staging' },
            { reason: 'no-subscriber' },
            { reason: 'contract-runs-past-end' },
            { reason: 'pilot' },
            { reason: 'pilot-unknown' },
            { reason: 'suspended' },
        ];
        for (const locale of ['en', 'de']) {
            const { reasons } = tenantDeletionWording(
                {
                    tenantId: 't-0009',
                    status: { kind: 'halted', deletesOn: DELETES_ON, heldBy: others },
                    record: null,
                },
                MESSAGES[locale].deletion,
                WRITE,
            );
            assert.equal(reasons.length, others.length);
            for (const reason of reasons)
                assert.equal(reason.includes('resume-deletion'), false, reason);
        }
    });
});
