// What taking a pilot's mark off does to its tenant's deletion, in the words
// the operator confirms: for every way the deletion can stand, in both
// languages, and read from the platform only where it serves it.
//
// Whether a pilot holds a deletion is core's to say (`tenantDeletionStatusOf`),
// and `@saasicat/core` tests it.

// @requirement SC-ADM-071 — Revoking a pilot says first what becomes of the tenant's deletion

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { effectScope, ref } from 'vue';

import {
    AdminError,
    SA_MESSAGES,
    formatDay,
    pilotRevocationEffect,
    pilotRevocationText,
    usePilotRevocation,
} from '../dist/index.js';

const DAY = '2026-12-01';
const STARTED = '2026-11-30T23:15:00.000Z';

const PILOT = { reason: 'pilot' };
const PILOT_UNKNOWN = { reason: 'pilot-unknown' };
const SUSPENDED = { reason: 'suspended' };
const CONTRACT = { reason: 'contract-runs-past-end' };
const NO_SUBSCRIBER = { reason: 'no-subscriber' };
const UNMARKED = { reason: 'installation-unmarked', expected: 'ahp-prod' };
const RECORD_LOST = { reason: 'commercial-record-lost', store: 'files', lost: [] };

/** A record of a begun deletion, as far as a revocation reads it. */
const RECORD = { startedAt: STARTED, stores: [], resumptions: [] };

const deletionOf = (status, record = null) => ({ tenantId: 't-1', status, record });
const scheduled = (...wouldBeHeldBy) =>
    deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy });
const halted = (...heldBy) => deletionOf({ kind: 'halted', deletesOn: DAY, heldBy });
const DUE = deletionOf({ kind: 'due', deletesOn: DAY });
const RUNNING = deletionOf(
    { kind: 'running', deletesOn: DAY, startedAt: STARTED, storesErased: 0, storesTotal: 2 },
    RECORD,
);
const RETRYING = deletionOf(
    { kind: 'retrying', deletesOn: DAY, startedAt: STARTED, attempts: 1 },
    RECORD,
);
const HALTED_BEGUN = deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [RECORD_LOST] }, RECORD);
const DELETED = deletionOf({ kind: 'deleted', deletesOn: DAY, closedAt: STARTED }, RECORD);

const ON_ITS_DAY = { kind: 'on-its-day', deletesOn: DAY };
const NEXT_RUN = { kind: 'next-run', deletesOn: DAY };
const stillHeld = (...heldBy) => ({ kind: 'still-held', deletesOn: DAY, heldBy });

const EFFECTS = [
    ['the subscription runs', null, { kind: 'none' }],
    ['the day is to come', scheduled(PILOT), ON_ITS_DAY],
    ['the day is to come, and a suspension holds too', scheduled(PILOT, SUSPENDED), ON_ITS_DAY],
    ['the day has come, and only the pilot holds', halted(PILOT), NEXT_RUN],
    ['the day has come, and nothing holds any more', DUE, NEXT_RUN],
    [
        'the day has come, and a suspension holds too',
        halted(PILOT, SUSPENDED),
        stillHeld(SUSPENDED),
    ],
    ['the day has come, and only a suspension holds', halted(SUSPENDED), stillHeld(SUSPENDED)],
    [
        'the day has come, and the mark, the subscriber and a contract hold too',
        halted(UNMARKED, NO_SUBSCRIBER, CONTRACT, PILOT),
        stillHeld(UNMARKED, NO_SUBSCRIBER, CONTRACT),
    ],
    [
        'the day has come, and whether it is a pilot is not known',
        halted(PILOT_UNKNOWN),
        stillHeld(PILOT_UNKNOWN),
    ],
    ['the deletion is under way', RUNNING, { kind: 'begun' }],
    ['the deletion is being retried', RETRYING, { kind: 'begun' }],
    ['the deletion has begun and is halted', HALTED_BEGUN, { kind: 'begun' }],
    ['the tenant is deleted', DELETED, { kind: 'deleted' }],
];

describe("what taking a pilot's mark off does to the deletion", () => {
    for (const [when, deletion, effect] of EFFECTS) {
        test(`where ${when}: ${effect.kind}`, () => {
            assert.deepEqual(pilotRevocationEffect(deletion), effect);
        });
    }
});

const UNREADABLE = Symbol('the deletion cannot be read');

/** What the operator is asked, per language: `[when, deletion, German, English]`. */
const QUESTIONS = [
    [
        'the subscription runs',
        null,
        'Pilot-Status entfernen. Subscription bleibt bestehen.',
        'Remove pilot status. The subscription remains.',
    ],
    [
        'the day is to come',
        scheduled(PILOT),
        'Pilot-Status entfernen. Die Löschung am 01.12.2026 gilt dann wieder: An diesem Tag werden die Daten des Mandanten endgültig gelöscht, sofern nichts anderes die Löschung anhält.',
        "Remove pilot status. The deletion on 12/01/2026 then applies again: on that day the tenant's data is deleted for good, unless something else holds the deletion.",
    ],
    [
        'only the pilot holds a deletion that is due',
        halted(PILOT),
        'Pilot-Status entfernen. Die Löschung ist seit 01.12.2026 fällig: Nach dem Widerruf löscht der nächste Lauf die Daten des Mandanten endgültig, ohne weitere Erinnerung.',
        "Remove pilot status. The deletion has been due since 12/01/2026: once the pilot is revoked, the next run deletes the tenant's data for good, without another reminder.",
    ],
    [
        'a suspension and an unmarked database hold it too',
        halted(UNMARKED, PILOT, SUSPENDED),
        'Pilot-Status entfernen. Die Löschung ist seit 01.12.2026 fällig und bleibt auch nach dem Widerruf angehalten: Die Datenbank ist nicht als Installation „ahp-prod“ markiert. Soll in ihr gelöscht werden: „installation mark ahp-prod“ in der Kommandozeile der Anwendung. Der Mandant ist gesperrt. Sobald die Sperre aufgehoben ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
        "Remove pilot status. The deletion has been due since 12/01/2026 and stays halted once the pilot is revoked: The database is not marked as installation “ahp-prod”. Once it is the one to delete in: “installation mark ahp-prod” on the application's command line. The tenant is suspended. Once the suspension is lifted, the next run deletes the tenant without another reminder, unless something else holds the deletion.",
    ],
    [
        'the deletion has begun',
        RUNNING,
        'Pilot-Status entfernen. Die Löschung des Mandanten hat bereits begonnen; der Widerruf ändert daran nichts.',
        "Remove pilot status. The tenant's deletion has already begun; revoking the pilot changes nothing about it.",
    ],
    [
        'the tenant is deleted',
        DELETED,
        'Pilot-Status entfernen. Die Daten des Mandanten sind bereits gelöscht; der Widerruf ändert daran nichts.',
        "Remove pilot status. The tenant's data is already deleted; revoking the pilot changes nothing about it.",
    ],
    [
        'the deletion cannot be read',
        UNREADABLE,
        'Pilot-Status entfernen. Ob dadurch die Löschung des Mandanten weitergeht, konnte nicht geladen werden. Ist sein Abonnement beendet und der Löschtag erreicht, löscht der nächste Lauf nach dem Widerruf seine Daten endgültig.',
        "Remove pilot status. Whether this lets the tenant's deletion go on could not be loaded. If its subscription has ended and the deletion day has come, the next run after the revocation deletes its data for good.",
    ],
];

describe('the question says so in the language of the interface', () => {
    for (const [when, deletion, german, english] of QUESTIONS) {
        for (const [language, intl, expected] of [
            ['de', 'de-DE', german],
            ['en', 'en-US', english],
        ]) {
            test(`${language}: where ${when}`, () => {
                const catalogue = SA_MESSAGES[language];
                const words = {
                    pilots: catalogue.pilots.list,
                    deletion: catalogue.tenants.detail.deletion,
                };
                const text =
                    deletion === UNREADABLE
                        ? words.pilots.revokeWithDeletion.unreadable
                        : pilotRevocationText(deletion, words, {
                              day: (day) => formatDay(day, intl),
                          });
                assert.equal(text, expected);
            });
        }
    }
});

const AS_BEFORE = 'Remove pilot status. The subscription remains.';
const LETS_THE_NEXT_RUN_DELETE = QUESTIONS[2][3];
const COULD_NOT_BE_READ = QUESTIONS[6][3];

const SERVING = { capabilities: { 'deletions.read': true } };

/** The composable in a scope of its own, reading through `deletion`. */
function revocationOf(manifest, deletion) {
    const asked = [];
    const scope = effectScope();
    const revocation = scope.run(() =>
        usePilotRevocation(ref(manifest), {
            deletion: (slug) => {
                asked.push(slug);
                return deletion(slug);
            },
        }),
    );
    return { revocation, asked, scope };
}

/** An answer the test gives when it chooses to. */
function held() {
    let answer;
    const promise = new Promise((resolve) => {
        answer = resolve;
    });
    return { promise, answer };
}

describe('the deletion is read before the question is put', () => {
    test('for the tenant asked about, and the question waits for it', async () => {
        const { promise, answer } = held();
        const { revocation, asked } = revocationOf(SERVING, () => promise);

        const question = revocation.question('northwind');
        assert.deepEqual(asked, ['northwind']);
        assert.equal(revocation.reading.value, true);

        answer(halted(PILOT));
        assert.equal(await question, LETS_THE_NEXT_RUN_DELETE);
        assert.equal(revocation.reading.value, false);
    });

    for (const [what, failure] of [
        ['the request fails', new Error('offline')],
        [
            'the platform does not find the tenant',
            new AdminError({ status: 404, code: 'TENANT_NOT_FOUND', url: '/x', method: 'GET' }),
        ],
    ]) {
        test(`where ${what}, the question says it could not be read`, async () => {
            const { revocation } = revocationOf(SERVING, async () => {
                throw failure;
            });

            assert.equal(await revocation.question('northwind'), COULD_NOT_BE_READ);
            assert.equal(revocation.reading.value, false);
        });
    }

    for (const [what, manifest] of [
        ['no manifest', null],
        ['a manifest without the capability', { capabilities: { 'tenants.read': true } }],
        ['a manifest that sets it to false', { capabilities: { 'deletions.read': false } }],
    ]) {
        test(`with ${what}, nothing is read and the question is as it was`, async () => {
            const { revocation, asked } = revocationOf(manifest, async () => halted(PILOT));

            assert.equal(await revocation.question('northwind'), AS_BEFORE);
            assert.deepEqual(asked, []);
        });
    }
});

// @requirement SC-UI-018 — Where two answers are outstanding, the current question's answer wins
describe('one question is put at a time', () => {
    test('a second one asked for meanwhile takes the place of the first', async () => {
        const answers = { northwind: held(), contoso: held() };
        const { revocation } = revocationOf(SERVING, (slug) => answers[slug].promise);

        const first = revocation.question('northwind');
        const second = revocation.question('contoso');
        answers.northwind.answer(halted(PILOT));

        assert.equal(await first, null);
        assert.equal(revocation.reading.value, true, 'the second is still being read');
        answers.contoso.answer(null);
        assert.equal(await second, AS_BEFORE);
        assert.equal(revocation.reading.value, false);
    });

    test('one whose page was left meanwhile is not put', async () => {
        const { promise, answer } = held();
        const { revocation, scope } = revocationOf(SERVING, () => promise);

        const question = revocation.question('northwind');
        scope.stop();
        answer(halted(PILOT));

        assert.equal(await question, null);
    });
});
