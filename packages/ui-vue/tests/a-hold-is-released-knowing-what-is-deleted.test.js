// What taking away a pilot's mark or a suspension does to the tenant's deletion,
// in the words the operator confirms: for every way the deletion can stand, for
// both holds, in both languages, and read from the platform only where it
// serves it.
//
// Whether either holds a deletion is core's to say (`tenantDeletionStatusOf`),
// and `@saasicat/core` tests it.

// @requirement SC-ADM-071 — Taking away what holds a deletion says first what becomes of it

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { effectScope, ref } from 'vue';

import {
    AdminError,
    SA_MESSAGES,
    deletionHoldReleaseEffect,
    deletionHoldReleaseText,
    deletionHoldReleasedBy,
    formatDay,
    useDeletionHoldRelease,
} from '../dist/index.js';

const DAY = '2026-12-01';
const STARTED = '2026-11-30T23:15:00.000Z';

const PILOT = { reason: 'pilot' };
const PILOT_UNKNOWN = { reason: 'pilot-unknown' };
const SUSPENDED = { reason: 'suspended' };
const PLAN_CHANGE_DUE = { reason: 'plan-change-due' };
const CONTRACT = { reason: 'contract-runs-past-end' };
const NO_SUBSCRIBER = { reason: 'no-subscriber' };
const UNMARKED = { reason: 'installation-unmarked', expected: 'ahp-prod' };
const RECORD_LOST = { reason: 'commercial-record-lost', store: 'files', lost: [] };

/** A record of a begun deletion, as far as the release of a hold reads it. */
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

/** `[when, deletion, once the pilot's mark is gone, once the suspension is gone]`. */
const EFFECTS = [
    ['the subscription runs', null, { kind: 'none' }, { kind: 'none' }],
    ['the day is to come, and nothing would hold it', scheduled(), ON_ITS_DAY, ON_ITS_DAY],
    [
        'the day is to come, and both would hold it',
        scheduled(PILOT, SUSPENDED),
        ON_ITS_DAY,
        ON_ITS_DAY,
    ],
    ['the day has come, and nothing holds', DUE, NEXT_RUN, NEXT_RUN],
    ['the day has come, and the pilot holds alone', halted(PILOT), NEXT_RUN, stillHeld(PILOT)],
    [
        'the day has come, and the suspension holds alone',
        halted(SUSPENDED),
        stillHeld(SUSPENDED),
        NEXT_RUN,
    ],
    [
        'the day has come, and both hold',
        halted(PILOT, SUSPENDED),
        stillHeld(SUSPENDED),
        stillHeld(PILOT),
    ],
    [
        'the day has come, and a change of plan that no action makes holds beside both',
        halted(PILOT, SUSPENDED, PLAN_CHANGE_DUE),
        stillHeld(SUSPENDED, PLAN_CHANGE_DUE),
        stillHeld(PILOT, PLAN_CHANGE_DUE),
    ],
    [
        'the day has come, and whether it is a pilot is not known',
        halted(PILOT_UNKNOWN),
        stillHeld(PILOT_UNKNOWN),
        stillHeld(PILOT_UNKNOWN),
    ],
    [
        'the day has come, it is suspended, and whether it is a pilot is not known',
        halted(PILOT_UNKNOWN, SUSPENDED),
        stillHeld(PILOT_UNKNOWN, SUSPENDED),
        stillHeld(PILOT_UNKNOWN),
    ],
    [
        'the day has come, and the mark, the subscriber and a contract hold beside both',
        halted(UNMARKED, NO_SUBSCRIBER, CONTRACT, PILOT, SUSPENDED),
        stillHeld(UNMARKED, NO_SUBSCRIBER, CONTRACT, SUSPENDED),
        stillHeld(UNMARKED, NO_SUBSCRIBER, CONTRACT, PILOT),
    ],
    ['the deletion is under way', RUNNING, { kind: 'begun' }, { kind: 'begun' }],
    ['the deletion is being retried', RETRYING, { kind: 'begun' }, { kind: 'begun' }],
    ['the deletion has begun and is halted', HALTED_BEGUN, { kind: 'begun' }, { kind: 'begun' }],
    ['the tenant is deleted', DELETED, { kind: 'deleted' }, { kind: 'deleted' }],
];

describe('what taking a hold away does to the deletion', () => {
    for (const [when, deletion, withoutPilot, withoutSuspension] of EFFECTS) {
        test(`the pilot's mark, where ${when}: ${withoutPilot.kind}`, () => {
            assert.deepEqual(deletionHoldReleaseEffect(deletion, 'pilot'), withoutPilot);
        });
        test(`the suspension, where ${when}: ${withoutSuspension.kind}`, () => {
            assert.deepEqual(deletionHoldReleaseEffect(deletion, 'suspended'), withoutSuspension);
        });
    }
});

describe('which tenant action takes a hold away', () => {
    for (const [actionKey, released] of [
        ['tenants.reactivate', 'suspended'],
        ['pilots.revoke', 'pilot'],
        ['tenants.suspend', null],
        ['pilots.extend', null],
        ['subscriptions.cancel', null],
        ['myapp.tenants.reactivate', null],
        ['constructor', null],
        ['', null],
    ]) {
        test(`'${actionKey}': ${released ?? 'none'}`, () => {
            assert.equal(deletionHoldReleasedBy(actionKey), released);
        });
    }
});

const UNREADABLE = Symbol('the deletion cannot be read');

/** What the operator is told, per hold and language: `[when, deletion, German, English]`. */
const SENTENCES = {
    pilot: [
        ['the subscription runs', null, null, null],
        [
            'the day is to come',
            scheduled(PILOT),
            'Die Löschung am 01.12.2026 gilt dann wieder: An diesem Tag werden die Daten des Mandanten endgültig gelöscht, sofern nichts anderes die Löschung anhält.',
            "The deletion on 12/01/2026 then applies again: on that day the tenant's data is deleted for good, unless something else holds the deletion.",
        ],
        [
            'only the pilot holds a deletion that is due',
            halted(PILOT),
            'Die Löschung ist seit 01.12.2026 fällig: Nach dem Widerruf löscht der nächste Lauf die Daten des Mandanten endgültig, ohne weitere Erinnerung.',
            "The deletion has been due since 12/01/2026: once the pilot is revoked, the next run deletes the tenant's data for good, without another reminder.",
        ],
        [
            'a suspension and an unmarked database hold it too',
            halted(UNMARKED, PILOT, SUSPENDED),
            'Die Löschung ist seit 01.12.2026 fällig und bleibt auch nach dem Widerruf angehalten: Die Datenbank ist nicht als Installation „ahp-prod“ markiert. Soll in ihr gelöscht werden: „installation mark ahp-prod“ in der Kommandozeile der Anwendung. Der Mandant ist gesperrt. Sobald die Sperre aufgehoben ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
            "The deletion has been due since 12/01/2026 and stays halted once the pilot is revoked: The database is not marked as installation “ahp-prod”. Once it is the one to delete in: “installation mark ahp-prod” on the application's command line. The tenant is suspended. Once the suspension is lifted, the next run deletes the tenant without another reminder, unless something else holds the deletion.",
        ],
        [
            'the deletion has begun',
            RUNNING,
            'Die Löschung des Mandanten hat bereits begonnen; der Widerruf ändert daran nichts.',
            "The tenant's deletion has already begun; revoking the pilot changes nothing about it.",
        ],
        [
            'the tenant is deleted',
            DELETED,
            'Die Daten des Mandanten sind bereits gelöscht; der Widerruf ändert daran nichts.',
            "The tenant's data is already deleted; revoking the pilot changes nothing about it.",
        ],
        [
            'the deletion cannot be read',
            UNREADABLE,
            'Ob dadurch die Löschung des Mandanten weitergeht, konnte nicht geladen werden. Ist sein Abonnement beendet und der Löschtag erreicht, löscht der nächste Lauf nach dem Widerruf seine Daten endgültig.',
            "Whether this lets the tenant's deletion go on could not be loaded. If its subscription has ended and the deletion day has come, the next run after the revocation deletes its data for good.",
        ],
    ],
    suspended: [
        ['the subscription runs', null, null, null],
        [
            'the day is to come',
            scheduled(SUSPENDED),
            'Die Löschung des Mandanten ist für den 01.12.2026 vorgesehen. Ohne die Sperre werden seine Daten an diesem Tag endgültig gelöscht, sofern nichts anderes die Löschung anhält.',
            "The tenant's deletion is planned for 12/01/2026. Without the suspension its data is deleted for good on that day, unless something else holds the deletion.",
        ],
        [
            'only the suspension holds a deletion that is due',
            halted(SUSPENDED),
            'Die Löschung des Mandanten ist seit 01.12.2026 fällig: Nach dem Aufheben der Sperre löscht der nächste Lauf seine Daten endgültig, ohne weitere Erinnerung.',
            "The tenant's deletion has been due since 12/01/2026: once the suspension is lifted, the next run deletes its data for good, without another reminder.",
        ],
        [
            'a pilot holds it too',
            halted(PILOT, SUSPENDED),
            'Die Löschung des Mandanten ist seit 01.12.2026 fällig und bleibt auch nach dem Aufheben der Sperre angehalten: Das Abonnement des Mandanten ist ein Pilot. Sobald es keiner mehr ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
            "The tenant's deletion has been due since 12/01/2026 and stays halted once the suspension is lifted: The tenant's subscription is a pilot. Once it is one no longer, the next run deletes the tenant without another reminder, unless something else holds the deletion.",
        ],
        [
            'the deletion has begun',
            RUNNING,
            'Die Löschung des Mandanten hat bereits begonnen; das Aufheben der Sperre ändert daran nichts.',
            "The tenant's deletion has already begun; lifting the suspension changes nothing about it.",
        ],
        [
            'the tenant is deleted',
            DELETED,
            'Die Daten des Mandanten sind bereits gelöscht; das Aufheben der Sperre ändert daran nichts.',
            "The tenant's data is already deleted; lifting the suspension changes nothing about it.",
        ],
        [
            'the deletion cannot be read',
            UNREADABLE,
            'Ob durch das Aufheben der Sperre die Löschung des Mandanten weitergeht, konnte nicht geladen werden. Ist sein Abonnement beendet und der Löschtag erreicht, löscht der nächste Lauf danach seine Daten endgültig.',
            "Whether lifting the suspension lets the tenant's deletion go on could not be loaded. If its subscription has ended and the deletion day has come, the next run after that deletes its data for good.",
        ],
    ],
};

/** The catalogue's own words for `released` in `language`. */
function wordsFor(released, language) {
    const { pilots, tenants } = SA_MESSAGES[language];
    return {
        release:
            released === 'pilot'
                ? pilots.list.revokeWithDeletion
                : tenants.actions.reactivateWithDeletion,
        deletion: tenants.detail.deletion,
    };
}

describe('the sentence is in the language of the interface', () => {
    for (const [released, rows] of Object.entries(SENTENCES)) {
        for (const [when, deletion, german, english] of rows) {
            for (const [language, intl, expected] of [
                ['de', 'de-DE', german],
                ['en', 'en-US', english],
            ]) {
                test(`${released}, ${language}: where ${when}`, () => {
                    const words = wordsFor(released, language);
                    const text =
                        deletion === UNREADABLE
                            ? words.release.unreadable
                            : deletionHoldReleaseText(deletion, released, words, {
                                  day: (day) => formatDay(day, intl),
                              });
                    assert.equal(text, expected);
                });
            }
        }
    }
});

/** The English sentence for `released` where the deletion is due and only it holds. */
const nextRunWithout = (released) => SENTENCES[released][2][3];
const couldNotBeRead = (released) => SENTENCES[released].at(-1)[3];

const SERVING = { capabilities: { 'deletions.read': true } };

/** The composable in a scope of its own, reading through `deletion`. */
function releaseOver(manifest, deletion) {
    const asked = [];
    const scope = effectScope();
    const release = scope.run(() =>
        useDeletionHoldRelease(ref(manifest), {
            deletion: (slug) => {
                asked.push(slug);
                return deletion(slug);
            },
        }),
    );
    return { release, asked, scope };
}

/** An answer the test gives when it chooses to. */
function held() {
    let answer;
    const promise = new Promise((resolve) => {
        answer = resolve;
    });
    return { promise, answer };
}

describe('the deletion is read before the sentence is said', () => {
    for (const [released, deletion] of [
        ['pilot', halted(PILOT)],
        ['suspended', halted(SUSPENDED)],
    ]) {
        test(`${released}: for the tenant asked about, and the answer waits for it`, async () => {
            const { promise, answer } = held();
            const { release, asked } = releaseOver(SERVING, () => promise);

            const notice = release.read('northwind', released);
            assert.deepEqual(asked, ['northwind']);
            assert.equal(release.reading.value, true);

            answer(deletion);
            assert.deepEqual(await notice, { sentence: nextRunWithout(released) });
            assert.equal(release.reading.value, false);
        });

        for (const [what, failure] of [
            ['the request fails', new Error('offline')],
            [
                'the platform does not find the tenant',
                new AdminError({ status: 404, code: 'TENANT_NOT_FOUND', url: '/x', method: 'GET' }),
            ],
        ]) {
            test(`${released}: where ${what}, it says it could not be read`, async () => {
                const { release } = releaseOver(SERVING, async () => {
                    throw failure;
                });

                assert.deepEqual(await release.read('northwind', released), {
                    sentence: couldNotBeRead(released),
                });
                assert.equal(release.reading.value, false);
            });
        }
    }

    for (const [what, manifest] of [
        ['no manifest', null],
        ['a manifest without the capability', { capabilities: { 'tenants.read': true } }],
        ['a manifest that sets it to false', { capabilities: { 'deletions.read': false } }],
    ]) {
        test(`with ${what}, nothing is read and nothing is said`, async () => {
            const { release, asked } = releaseOver(manifest, async () => halted(SUSPENDED));

            assert.deepEqual(await release.read('northwind', 'suspended'), { sentence: null });
            assert.deepEqual(asked, []);
        });
    }
});

// @requirement SC-UI-018 — Where two answers are outstanding, the current question's answer wins
describe('one answer is given at a time', () => {
    test('a second one asked for meanwhile takes the place of the first', async () => {
        const answers = { northwind: held(), contoso: held() };
        const { release } = releaseOver(SERVING, (slug) => answers[slug].promise);

        const first = release.read('northwind', 'suspended');
        const second = release.read('contoso', 'suspended');
        answers.northwind.answer(halted(SUSPENDED));

        assert.equal(await first, null);
        assert.equal(release.reading.value, true, 'the second is still being read');
        answers.contoso.answer(null);
        assert.deepEqual(await second, { sentence: null });
        assert.equal(release.reading.value, false);
    });

    test('one whose page was left meanwhile is not given', async () => {
        const { promise, answer } = held();
        const { release, scope } = releaseOver(SERVING, () => promise);

        const notice = release.read('northwind', 'pilot');
        scope.stop();
        answer(halted(PILOT));

        assert.equal(await notice, null);
    });
});
