// Where a tenant's deletion stands, in the catalogue's words: the state for its
// pill, what the state says with its day or moment, every reason that holds the
// deletion with what it names, the last failure with its code, and what the
// subscriber's record keeps of it. The platform decides the state
// (`tenantDeletionStatusOf` in core); these only word it, with the page's own
// way of writing a day, a moment and a size.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { COMMERCIAL_RECORD_FIELDS, TENANT_DELETION_PLATFORM_FAILURE_CODES } from '@saasicat/core';

import {
    SA_MESSAGES,
    TENANT_DELETION_STATE_TONE,
    formatFileSize,
    tenantDeletionRecordWording,
    tenantDeletionWording,
} from '../dist/index.js';

const EN = SA_MESSAGES.en.tenants.detail.deletion;
const DE = SA_MESSAGES.de.tenants.detail.deletion;
const RECORD_EN = { deletion: EN, record: SA_MESSAGES.en.subscribers.record.deletions };
const WRITE = {
    day: (day) => `[${day}]`,
    moment: (iso) => `<${iso}>`,
    size: (bytes) => `${bytes} B`,
};

const DAY = '2026-12-01';
const STARTED = '2026-11-30T23:15:00.000Z';
const FAILED = '2026-11-30T23:38:00.000Z';
/** The installation's days around `FAILED`, as the server hands them out beside it. */
const FAILED_DAYS = { until: '2026-12-01', from: '2026-12-01' };

const COMMERCIAL = {
    subscriber: 1,
    contracts: 2,
    charges: 9,
    invoices: 3,
    payments: 3,
    credits: 0,
};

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

function deletionOf(status, record = null) {
    return { tenantId: 't-1', status, record };
}

const UNMARKED = { reason: 'installation-unmarked', expected: 'ahp-prod' };
const DIFFERS = { reason: 'installation-differs', expected: 'ahp-prod', marked: 'ahp-staging' };
const NO_SUBSCRIBER = { reason: 'no-subscriber' };
const CONTRACT = { reason: 'contract-runs-past-end' };
const PILOT = { reason: 'pilot' };
const PILOT_UNKNOWN = { reason: 'pilot-unknown' };
const SUSPENDED = { reason: 'suspended' };
const PLAN_CHANGE_DUE = { reason: 'plan-change-due' };
const ACCOUNT_UNREADABLE = { reason: 'account-unreadable' };

const UNMARKED_EN =
    "The database is not marked as installation “ahp-prod”. Once it is the one to delete in: “installation mark ahp-prod” on the application's command line.";
const NO_SUBSCRIBER_EN = 'The tenant has no subscriber to keep the record of its deletion with.';
const CONTRACT_EN = 'A contract of the tenant runs past the end of its subscription.';

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('where a deletion stands, by state', () => {
    test('scheduled, with nothing that would hold it, names its day', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy: [] }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Scheduled',
            lines: ["The tenant's data is deleted on [2026-12-01]."],
            reasons: [],
        });
    });

    test('due names the day it has been due since', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'due', deletesOn: DAY }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Due',
            lines: ['Due since [2026-12-01]. The next run begins the deletion.'],
            reasons: [],
        });
    });

    test('under way names when it began and how many stores have erased', () => {
        const wording = tenantDeletionWording(
            deletionOf(
                {
                    kind: 'running',
                    deletesOn: DAY,
                    startedAt: STARTED,
                    storesErased: 1,
                    storesTotal: 2,
                    lastFailure: null,
                },
                recordOf(),
            ),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Under way',
            lines: [`Under way since <${STARTED}>; 1 of 2 stores erased.`],
            reasons: [],
        });
    });

    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    describe('begun by the operator', () => {
        const BY_OPERATOR = { category: 'abuse', reason: 'Spam', confirmedAt: STARTED };
        const storeOf = (countedAt) => ({
            store: 'files',
            position: 0,
            countedAt,
            counts: [],
            erasedAt: null,
        });
        const linesOf = (messages, record, lastFailure = null) =>
            tenantDeletionWording(
                deletionOf(
                    {
                        kind: 'running',
                        deletesOn: DAY,
                        startedAt: STARTED,
                        storesErased: 0,
                        storesTotal: 1,
                        lastFailure,
                    },
                    recordOf({ lastFailure, ...record }),
                ),
                messages,
                WRITE,
            ).lines;
        const UNDER_WAY = `Under way since <${STARTED}>; 0 of 1 stores erased.`;

        test('and reached by no run yet: that the next run erases the data', () => {
            const record = { byOperator: BY_OPERATOR, stores: [storeOf(null)] };

            assert.deepEqual(linesOf(EN, record), [
                `Begun by the operator on <${STARTED}>. The next run erases the tenant's data.`,
            ]);
            assert.deepEqual(linesOf(DE, record), [
                `Vom Betreiber begonnen am <${STARTED}>. Der nächste Lauf löscht die Daten des Mandanten.`,
            ]);
        });

        test('and reached by a run: how far it got, as any other', () => {
            assert.deepEqual(linesOf(EN, { byOperator: BY_OPERATOR, stores: [storeOf(STARTED)] }), [
                UNDER_WAY,
            ]);
        });

        test('and failed before any store was counted: how far it got, and the failure', () => {
            const failure = { step: 'count', store: 'files', code: 'timeout', at: FAILED };

            assert.equal(
                linesOf(EN, { byOperator: BY_OPERATOR, stores: [storeOf(null)] }, failure)[0],
                UNDER_WAY,
            );
        });

        test('begun by its day and not counted yet: how far it got, not the operator', () => {
            assert.deepEqual(linesOf(EN, { stores: [storeOf(null)] }), [UNDER_WAY]);
        });
    });

    test('under way past a store that did not answer names the failure and explains it', () => {
        const lastFailure = { step: 'erase', store: 'files', code: 'timeout', at: FAILED };

        const wording = tenantDeletionWording(
            deletionOf(
                {
                    kind: 'running',
                    deletesOn: DAY,
                    startedAt: STARTED,
                    storesErased: 0,
                    storesTotal: 2,
                    lastFailure,
                },
                recordOf({ lastFailure, attempts: 1 }),
            ),
            EN,
            WRITE,
        );

        assert.deepEqual(wording.lines, [
            `Under way since <${STARTED}>; 0 of 2 stores erased.`,
            `Last, on <${FAILED}>: store “files”, step “Erasing”, code “timeout”.`,
            'The store did not answer in time.',
        ]);
    });

    test("retried after an application's failure names the attempts and the code as it was kept", () => {
        const lastFailure = { step: 'erase', store: 'files', code: 'ECONNRESET', at: FAILED };

        const wording = tenantDeletionWording(
            deletionOf(
                {
                    kind: 'retrying',
                    deletesOn: DAY,
                    startedAt: STARTED,
                    attempts: 3,
                    lastFailure,
                },
                recordOf({ lastFailure, attempts: 3 }),
            ),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Being retried',
            lines: [
                `Begun on <${STARTED}>; failed attempts so far: 3. The next run tries again.`,
                `Last, on <${FAILED}>: store “files”, step “Erasing”, code “ECONNRESET”.`,
            ],
            reasons: [],
        });
    });

    test('retried because the stores changed says that it does not pass by itself, and what to do', () => {
        const lastFailure = { step: 'count', store: null, code: 'stores-changed', at: FAILED };

        const wording = tenantDeletionWording(
            deletionOf(
                {
                    kind: 'retrying',
                    deletesOn: DAY,
                    startedAt: STARTED,
                    attempts: 1,
                    lastFailure,
                },
                recordOf({ lastFailure, attempts: 1 }),
            ),
            EN,
            WRITE,
        );

        assert.deepEqual(wording.lines.slice(1), [
            `Last, on <${FAILED}>: step “Counting”, code “stores-changed”.`,
            "The application lists other stores than the deletion began with. This does not pass by itself: the application's list of erasers has to name the same stores again.",
        ]);
    });

    test('deleted names the moment it closed', () => {
        const closedAt = '2026-11-30T23:41:00.000Z';

        const wording = tenantDeletionWording(
            deletionOf({ kind: 'deleted', deletesOn: DAY, closedAt }, recordOf({ closedAt })),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Deleted',
            lines: [`Deleted on <${closedAt}>.`],
            reasons: [],
        });
    });

    test('every state has a label in both languages and a tone, and none says another state', () => {
        const kinds = Object.keys(TENANT_DELETION_STATE_TONE);
        assert.deepEqual(kinds.toSorted(), [
            'deleted',
            'due',
            'halted',
            'retrying',
            'running',
            'scheduled',
        ]);
        for (const messages of [EN, DE]) {
            const labels = kinds.map((kind) => messages.states[kind]);
            assert.ok(labels.every((label) => typeof label === 'string' && label !== ''));
            assert.equal(new Set(labels).size, kinds.length);
        }
    });
});

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
// @requirement SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own
describe('every reason that holds a deletion, with what it names', () => {
    test('a deletion due on an unmarked database says how to mark it, with its identifier', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [UNMARKED] }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Halted',
            lines: ['Due since [2026-12-01], halted:'],
            reasons: [UNMARKED_EN],
        });
    });

    test('a database marked as another installation names both identifiers', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [DIFFERS] }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording.reasons, [
            "The database is marked as installation “ahp-staging”, and this process runs as “ahp-prod”. Where it is the database of “ahp-prod”, as after restoring a backup: “installation mark ahp-prod --replace” on the application's command line.",
        ]);
    });

    test('three reasons at once are three sentences, in the order the run asks them', () => {
        const wording = tenantDeletionWording(
            deletionOf({
                kind: 'halted',
                deletesOn: DAY,
                heldBy: [UNMARKED, NO_SUBSCRIBER, CONTRACT],
            }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording.reasons, [UNMARKED_EN, NO_SUBSCRIBER_EN, CONTRACT_EN]);
    });

    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    test('a pilot, a suspension, and that a pilot cannot be told say from the day on what the next run does once they are gone', () => {
        const held = {
            kind: 'halted',
            deletesOn: DAY,
            heldBy: [PILOT, PILOT_UNKNOWN, SUSPENDED],
        };

        assert.deepEqual(tenantDeletionWording(deletionOf(held), EN, WRITE).reasons, [
            "The tenant's subscription is a pilot. Once it is one no longer, the next run deletes the tenant without another reminder, unless something else holds the deletion.",
            "Whether the tenant's subscription is a pilot is not known; the server log says why. Once it is known to be none, the next run deletes the tenant without another reminder, unless something else holds the deletion.",
            'The tenant is suspended. Once the suspension is lifted, the next run deletes the tenant without another reminder, unless something else holds the deletion.',
        ]);
        assert.deepEqual(tenantDeletionWording(deletionOf(held), DE, WRITE).reasons, [
            'Das Abonnement des Mandanten ist ein Pilot. Sobald es keiner mehr ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
            'Ob das Abonnement des Mandanten ein Pilot ist, ist nicht bekannt. Den Grund nennt das Protokoll des Servers. Sobald feststeht, dass es keiner ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
            'Der Mandant ist gesperrt. Sobald die Sperre aufgehoben ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
        ]);
    });

    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('a change of plan that is due says what the deletion would lose, where to read why it fails, and what the next run does once it is made', () => {
        const LOSES_EN =
            "A change of the tenant's plan is due and was not made. Nothing has been charged since the day it was scheduled for. The deletion would lose what the subscriber owes from then on. The audit log says why the change fails. Where it says nothing, the application does not name the change to the platform, and no run makes it.";
        const LOSES_DE =
            'Ein Planwechsel des Mandanten ist fällig und wurde nicht ausgeführt. Seit dem Tag, zu dem er vorgesehen war, wird nichts berechnet. Mit der Löschung ginge verloren, was der Vertragspartner seitdem schuldet. Warum der Wechsel scheitert, nennt das Protokoll. Steht dort nichts, nennt die Anwendung den Wechsel der Plattform nicht, und kein Lauf führt ihn aus.';
        const held = deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [PLAN_CHANGE_DUE] });
        const forecast = deletionOf({
            kind: 'scheduled',
            deletesOn: DAY,
            wouldBeHeldBy: [PLAN_CHANGE_DUE],
        });

        assert.deepEqual(tenantDeletionWording(held, EN, WRITE).reasons, [
            `${LOSES_EN} Once the change is made and what is outstanding is charged, the next run deletes the tenant without another reminder, unless something else holds the deletion.`,
        ]);
        assert.deepEqual(tenantDeletionWording(held, DE, WRITE).reasons, [
            `${LOSES_DE} Sobald der Wechsel ausgeführt und das Ausstehende berechnet ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.`,
        ]);
        assert.deepEqual(tenantDeletionWording(forecast, EN, WRITE).reasons, [LOSES_EN]);
        assert.deepEqual(tenantDeletionWording(forecast, DE, WRITE).reasons, [LOSES_DE]);
    });

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('an account that cannot be read says that nobody would know what is lost, where to read why, and what the next run does once it can be', () => {
        const held = deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [ACCOUNT_UNREADABLE] });
        const forecast = deletionOf({
            kind: 'scheduled',
            deletesOn: DAY,
            wouldBeHeldBy: [ACCOUNT_UNREADABLE],
        });
        const EN_TEXT =
            'What the subscriber still owes cannot be worked out. The deletion would lose it without anybody knowing the amount. The server log says why.';
        const DE_TEXT =
            'Was der Vertragspartner noch schuldet, lässt sich nicht ermitteln. Mit der Löschung ginge es verloren, ohne dass jemand den Betrag kennt. Den Grund nennt das Protokoll des Servers.';

        assert.deepEqual(tenantDeletionWording(held, EN, WRITE).reasons, [
            `${EN_TEXT} Once it can be worked out, the next run charges what is outstanding and deletes the tenant without another reminder, unless something else holds the deletion.`,
        ]);
        assert.deepEqual(tenantDeletionWording(held, DE, WRITE).reasons, [
            `${DE_TEXT} Sobald es sich ermitteln lässt, berechnet der nächste Lauf das Ausstehende und löscht den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.`,
        ]);
        assert.deepEqual(tenantDeletionWording(forecast, EN, WRITE).reasons, [EN_TEXT]);
        assert.deepEqual(tenantDeletionWording(forecast, DE, WRITE).reasons, [DE_TEXT]);
    });

    test('before the day they are the forecast alone: no run deletes the tenant next', () => {
        const status = {
            kind: 'scheduled',
            deletesOn: DAY,
            wouldBeHeldBy: [PILOT, PILOT_UNKNOWN, SUSPENDED],
        };

        assert.deepEqual(tenantDeletionWording(deletionOf(status), EN, WRITE).reasons, [
            "The tenant's subscription is a pilot.",
            "Whether the tenant's subscription is a pilot is not known; the server log says why.",
            'The tenant is suspended.',
        ]);
        assert.deepEqual(tenantDeletionWording(deletionOf(status), DE, WRITE).reasons, [
            'Das Abonnement des Mandanten ist ein Pilot.',
            'Ob das Abonnement des Mandanten ein Pilot ist, ist nicht bekannt. Den Grund nennt das Protokoll des Servers.',
            'Der Mandant ist gesperrt.',
        ]);
    });

    test('a contract beside the pilot says nothing of the next run, and each stays its own sentence', () => {
        const { reasons } = tenantDeletionWording(
            deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [CONTRACT, PILOT] }),
            EN,
            WRITE,
        );

        assert.equal(reasons[0], CONTRACT_EN);
        assert.match(reasons[1], /unless something else holds the deletion\.$/);
    });

    test('before its day, what would hold it is the forecast, said as one', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy: [UNMARKED, CONTRACT] }),
            EN,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Scheduled',
            lines: [
                "The tenant's data is deleted on [2026-12-01].",
                'Were the deletion day today, the deletion would be halted:',
            ],
            reasons: [UNMARKED_EN, CONTRACT_EN],
        });
    });

    test('a store that took part of the commercial record is named, with each part before and after', () => {
        const status = {
            kind: 'halted',
            deletesOn: DAY,
            heldBy: [
                {
                    reason: 'commercial-record-lost',
                    store: 'notes-data',
                    lost: ['invoices', 'payments'],
                },
            ],
        };
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            commercialAfter: { ...COMMERCIAL, invoices: 2, payments: 1 },
        });

        const wording = tenantDeletionWording(deletionOf(status, record), EN, WRITE);

        assert.deepEqual(wording, {
            label: 'Halted',
            lines: [`Begun on <${STARTED}>, halted:`],
            reasons: [
                "Store “notes-data” took parts of the commercial record with it (Invoices 3 → 2, Payments 3 → 1). No further store erases until the operator resumes the deletion: “tenants resume-deletion t-1” on the application's command line shows what is missing.",
            ],
        });
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a loss the operator accepted is not named as missing again, only what fell after it', () => {
        const accepted = { ...COMMERCIAL, invoices: 2 };
        const status = {
            kind: 'halted',
            deletesOn: DAY,
            heldBy: [{ reason: 'commercial-record-lost', store: 'notes-data', lost: ['invoices'] }],
        };
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            commercialAfter: { ...accepted, invoices: 1 },
            resumptions: [
                {
                    at: FAILED,
                    atDays: FAILED_DAYS,
                    lossAccepted: { reason: 'Known.', counts: accepted },
                },
                { at: FAILED, atDays: FAILED_DAYS, lossAccepted: null },
            ],
        });

        const wording = tenantDeletionWording(deletionOf(status, record), EN, WRITE);

        assert.deepEqual(wording.reasons, [
            "Store “notes-data” took parts of the commercial record with it (Invoices 2 → 1). No further store erases until the operator resumes the deletion: “tenants resume-deletion t-1” on the application's command line shows what is missing.",
        ]);
    });

    test('a commercial record found short with no store to lay it at says so without one', () => {
        const status = {
            kind: 'halted',
            deletesOn: DAY,
            heldBy: [{ reason: 'commercial-record-lost', store: null, lost: ['invoices'] }],
        };
        const record = recordOf({
            commercialBefore: COMMERCIAL,
            commercialAfter: { ...COMMERCIAL, invoices: 2 },
        });

        const wording = tenantDeletionWording(deletionOf(status, record), EN, WRITE);

        assert.deepEqual(wording.reasons, [
            "Parts of the commercial record are missing (Invoices 3 → 2). No further store erases until the operator resumes the deletion: “tenants resume-deletion t-1” on the application's command line shows what is missing.",
        ]);
    });

    test('in German, the same reason in German, with the same identifier', () => {
        const wording = tenantDeletionWording(
            deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [UNMARKED] }),
            DE,
            WRITE,
        );

        assert.deepEqual(wording, {
            label: 'Angehalten',
            lines: ['Fällig seit [2026-12-01], angehalten:'],
            reasons: [
                'Die Datenbank ist nicht als Installation „ahp-prod“ markiert. Soll in ihr gelöscht werden: „installation mark ahp-prod“ in der Kommandozeile der Anwendung.',
            ],
        });
    });
});

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('a failure the platform found itself', () => {
    for (const code of TENANT_DELETION_PLATFORM_FAILURE_CODES) {
        test(`${code} is explained in both languages, after the code`, () => {
            const lastFailure = { step: 'count', store: 'files', code, at: FAILED };
            const status = {
                kind: 'retrying',
                deletesOn: DAY,
                startedAt: STARTED,
                attempts: 1,
                lastFailure,
            };

            for (const messages of [EN, DE]) {
                const { lines } = tenantDeletionWording(
                    deletionOf(status, recordOf({ lastFailure })),
                    messages,
                    WRITE,
                );
                assert.equal(lines.length, 3);
                assert.ok(lines[1].includes(`${code}`));
                assert.equal(lines[2], messages.failures[code]);
            }
        });
    }
});

// @requirement SC-PRIV-024 — A tenant is deleted only after its full export was offered in the read-only period
describe("what the subscriber's record keeps of a deletion", () => {
    test('the export: offered since when, whether a suspension kept it, and whether the day was told', () => {
        const told = tenantDeletionRecordWording(
            recordOf({ exportBlockedBySuspension: true, announcedOn: '2026-10-31' }),
            RECORD_EN,
            WRITE,
        );
        const untold = tenantDeletionRecordWording(recordOf(), RECORD_EN, WRITE);

        assert.deepEqual(told.export, [
            'Export offered since <2026-10-31T09:00:00.000Z>.',
            'A suspension kept the export from being taken for a while.',
            'Deletion day announced on [2026-10-31].',
        ]);
        assert.deepEqual(untold.export, [
            'Export offered since <2026-10-31T09:00:00.000Z>.',
            'No suspension kept the export from being taken.',
            'The deletion day was not announced.',
        ]);
    });

    test('each store in the order it erases in, with its counts as kept and what it has done', () => {
        const stores = [
            {
                store: 'files',
                position: 0,
                countedAt: '2026-11-30T23:15:00.000Z',
                counts: [{ category: 'files', count: 1204 }],
                erasedAt: '2026-11-30T23:38:00.000Z',
            },
            {
                store: 'notes-data',
                position: 1,
                countedAt: '2026-11-30T23:16:00.000Z',
                counts: [
                    { category: 'notes', count: 3812 },
                    { category: 'audit', count: 210 },
                    { category: 'users', count: 7 },
                ],
                erasedAt: null,
            },
            { store: 'search', position: 2, countedAt: null, counts: [], erasedAt: null },
        ];

        const { stores: rows } = tenantDeletionRecordWording(
            recordOf({ stores }),
            RECORD_EN,
            WRITE,
        );

        assert.deepEqual(rows, [
            {
                store: 'files',
                counted: 'Counted on <2026-11-30T23:15:00.000Z>',
                erased: 'Confirmed on <2026-11-30T23:38:00.000Z>',
                counts: [{ category: 'files', count: 1204 }],
            },
            {
                store: 'notes-data',
                counted: 'Counted on <2026-11-30T23:16:00.000Z>',
                erased: 'Not confirmed yet',
                counts: [
                    { category: 'notes', count: 3812 },
                    { category: 'audit', count: 210 },
                    { category: 'users', count: 7 },
                ],
            },
            {
                store: 'search',
                counted: 'Not counted yet',
                erased: 'Not confirmed yet',
                counts: [],
            },
        ]);
    });

    test('the commercial record, every part before and after, the ones that fell marked', () => {
        const { commercial } = tenantDeletionRecordWording(
            recordOf({
                commercialBefore: COMMERCIAL,
                commercialAfter: { ...COMMERCIAL, invoices: 2, charges: 10 },
            }),
            RECORD_EN,
            WRITE,
        );

        assert.deepEqual(
            commercial.map(({ part }) => part),
            ['Subscriber', 'Contracts', 'Charges', 'Invoices', 'Payments', 'Credits'],
        );
        assert.equal(commercial.length, COMMERCIAL_RECORD_FIELDS.length);
        assert.deepEqual(commercial[2], {
            part: 'Charges',
            before: 9,
            accepted: [],
            after: 10,
            lost: false,
        });
        assert.deepEqual(commercial[3], {
            part: 'Invoices',
            before: 3,
            accepted: [],
            after: 2,
            lost: true,
        });
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a loss the operator accepted is not marked as one, and the count before stays what it was', () => {
        const accepted = { ...COMMERCIAL, invoices: 2 };
        const commercialOf = (commercialAfter) =>
            tenantDeletionRecordWording(
                recordOf({
                    commercialBefore: COMMERCIAL,
                    commercialAfter,
                    resumptions: [
                        {
                            at: FAILED,
                            atDays: FAILED_DAYS,
                            lossAccepted: { reason: 'Known.', counts: accepted },
                        },
                    ],
                }),
                RECORD_EN,
                WRITE,
            ).commercial;
        const invoices = { part: 'Invoices', before: 3, accepted: [2] };

        assert.deepEqual(commercialOf(accepted)[3], { ...invoices, after: 2, lost: false });
        assert.deepEqual(commercialOf({ ...accepted, invoices: 1 })[3], {
            ...invoices,
            after: 1,
            lost: true,
        });
    });

    test('a commercial record not counted yet has every part, and no number', () => {
        const { commercial } = tenantDeletionRecordWording(recordOf(), RECORD_EN, WRITE);

        assert.deepEqual(commercial[0], {
            part: 'Subscriber',
            before: null,
            accepted: [],
            after: null,
            lost: false,
        });
    });

    test('each reminder with its lead time, how many it reached, or that it reached nobody or was not delivered', () => {
        const reminders = [
            {
                daysBefore: 30,
                createdAt: '2026-11-01T06:00:00.000Z',
                deliveredAt: '2026-11-01T06:01:00.000Z',
                recipientCount: 2,
                channel: 'email',
            },
            {
                daysBefore: 7,
                createdAt: '2026-11-24T06:00:00.000Z',
                deliveredAt: '2026-11-24T06:01:00.000Z',
                recipientCount: 0,
                channel: 'email',
            },
            {
                daysBefore: 1,
                createdAt: '2026-11-30T06:00:00.000Z',
                deliveredAt: null,
                recipientCount: null,
                channel: null,
            },
        ];

        const { reminders: rows } = tenantDeletionRecordWording(
            recordOf({ reminders }),
            RECORD_EN,
            WRITE,
        );

        assert.deepEqual(rows, [
            {
                daysBefore: 30,
                recorded: '<2026-11-01T06:00:00.000Z>',
                delivered: '<2026-11-01T06:01:00.000Z>',
                channel: 'email',
                recipients: '2',
            },
            {
                daysBefore: 7,
                recorded: '<2026-11-24T06:00:00.000Z>',
                delivered: '<2026-11-24T06:01:00.000Z>',
                channel: 'email',
                recipients: 'Nobody',
            },
            {
                daysBefore: 1,
                recorded: '<2026-11-30T06:00:00.000Z>',
                delivered: 'Not delivered',
                channel: null,
                recipients: null,
            },
        ]);
    });

    test('each download with its moment, its size and the role that took it, in words', () => {
        const downloads = [
            { at: '2026-11-03T10:00:00.000Z', size: 48_000_000, by: 'tenant-admin' },
            { at: '2026-11-04T10:00:00.000Z', size: 1_000, by: 'operator' },
        ];

        const english = tenantDeletionRecordWording(recordOf({ downloads }), RECORD_EN, WRITE);
        const german = tenantDeletionRecordWording(
            recordOf({ downloads }),
            { deletion: DE, record: SA_MESSAGES.de.subscribers.record.deletions },
            WRITE,
        );

        assert.deepEqual(english.downloads, [
            { at: '<2026-11-03T10:00:00.000Z>', size: '48000000 B', by: 'Tenant administrator' },
            { at: '<2026-11-04T10:00:00.000Z>', size: '1000 B', by: 'Operator' },
        ]);
        assert.deepEqual(
            german.downloads.map(({ by }) => by),
            ['Mandanten-Administrator', 'Betreiber'],
        );
    });
});

describe('the size of a file, as the reader writes it', () => {
    for (const [bytes, locale, written] of [
        [0, 'en', '0 byte'],
        [999, 'en', '999 byte'],
        [1_000, 'en', '1 kB'],
        [1_234, 'en', '1.2 kB'],
        [1_234, 'de', '1,2 kB'],
        [48_000_000, 'en', '48 MB'],
        [999_999_999, 'en', '1 GB'],
        [2_500_000_000, 'de', '2,5 GB'],
    ]) {
        test(`${bytes} bytes in ${locale} is ${written}`, () => {
            // The locale data puts a no-break space before some units and not
            // others; which one is not what is measured here.
            assert.equal(formatFileSize(bytes, locale).replaceAll('\u00a0', ' '), written);
        });
    }
});
