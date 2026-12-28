// A change of a tenant's plan that is due and was not made, in the catalogue's
// words: which change, since what day, what that means for what is charged, and
// why, with what the operator can do. The platform decides all of it; the pages
// only word it, so what matters here is that every answer has a sentence, that
// no key reaches the operator, and that nothing is said twice.

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { RECORDED_CHANGE_FAILURES } from '@saasicat/core';
import { nextTick, ref } from 'vue';

import {
    AdminError,
    SA_MESSAGES,
    changeNotMadeWording,
    errorWordingOf,
    refusalSentence,
    useChangesNotMade,
} from '../dist/index.js';

const LANGUAGES = ['de', 'en'];
const REASONS = [...RECORDED_CHANGE_FAILURES, 'not-recorded', 'log-not-read', 'no-run'];
const KINDS = ['scheduled-change', 'retirement-move'];
const CHARGING = ['nothing', 'old-price', 'never', 'no-contract', 'never-charged', null];
const SINCE = '2026-07-01T00:00:00.000Z';
const TRIED = '2026-07-03T06:00:00.000Z';

const recorded = (reason, given = {}) => ({
    reason,
    recordedAt: TRIED,
    code: null,
    params: null,
    ...given,
});
const unrecorded = (reason) => recorded(reason, { recordedAt: null });
const NO_PRICE = recorded('contract-refused', {
    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
    params: { bundleName: 'Archive', billingCycle: 'MONTHLY', planKey: 'STARTER' },
});

/** `change` in the words of `language`, a day written as `[2026-07-01]`. */
function worded(language, change) {
    const wording = errorWordingOf(SA_MESSAGES[language]);
    const intlLocale = language === 'de' ? 'de-DE' : 'en-US';
    return changeNotMadeWording(
        {
            kind: 'scheduled-change',
            since: SINCE,
            charging: 'nothing',
            subscriptionEnded: false,
            reasons: [],
            ...change,
        },
        SA_MESSAGES[language].tenants,
        {
            day: (iso) => `[${iso.slice(0, 10)}]`,
            refusal: (code, params, codes = wording.codes) =>
                refusalSentence(code, { params }, { ...wording, codes }, intlLocale),
        },
    );
}

const textsOf = ({ reasons }) => reasons.map(({ text }) => text);
/** Everything `wording` shows, in one string. */
const allOf = (wording) =>
    [
        wording.title,
        wording.charging ?? '',
        ...textsOf(wording),
        ...wording.whatHelps,
        wording.nextRun ?? '',
    ].join('\n');

/** The answers as the server names them, where no sentence would say the same by chance. */
const KEYS = [...REASONS, ...KINDS, ...CHARGING].filter((key) => key?.includes('-'));
/** What in `text` is a placeholder nobody filled, a key, or an identifier of the code. */
const notForAnOperator = (text) =>
    ['{', '}', '`', '_', 'undefined', 'null', ...KEYS].filter((mark) => text.includes(mark));

describe('every answer has its sentence', () => {
    for (const language of LANGUAGES) {
        for (const kind of KINDS) {
            for (const charging of CHARGING) {
                test(`${language}: ${kind}, ${charging}: a title with its day and nothing left unsaid`, () => {
                    const wording = worded(language, {
                        kind,
                        charging,
                        reasons: [recorded('failed')],
                    });

                    assert.ok(wording.title.includes('[2026-07-01]'), wording.title);
                    assert.equal(wording.charging === null, charging === null);
                    assert.equal(wording.charging === undefined, false);
                    assert.deepEqual(notForAnOperator(allOf(wording)), []);
                });
            }
        }
        for (const reason of REASONS) {
            test(`${language}: ${reason} is told in words`, () => {
                const [line] = worded(language, { reasons: [recorded(reason)] }).reasons;

                assert.ok(line.text.length > 20, line.text);
                assert.deepEqual(notForAnOperator(line.text), []);
                assert.ok(line.recorded.includes('[2026-07-03]'));
            });
        }
    }
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
test('a change that waits for the move to a new version says which of the two comes first', () => {
    const waiting = (language) =>
        textsOf(worded(language, { reasons: [recorded('retirement-move-not-made')] }));
    assert.deepEqual(waiting('de'), [
        'Die Umstellung auf die neue Planversion war vorher fällig und wurde nicht ausgeführt. Erst danach kann der Wechsel folgen.',
    ]);
    assert.deepEqual(waiting('en'), [
        'The move to the new plan version was due first and was not made. The change can only follow it.',
    ]);
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
test('a change of the plan that waits for an add-on says so, whichever change it is', () => {
    for (const kind of ['scheduled-change', 'retirement-move']) {
        const waiting = (language) =>
            textsOf(worded(language, { kind, reasons: [recorded('add-on-step-not-made')] }));
        assert.deepEqual(waiting('de'), [
            'Die Umstellung eines Zusatzpakets auf seine neue Version war vorher fällig und wurde nicht ausgeführt. Erst danach kann der Wechsel des Plans folgen. Warum sie nicht gelang, nennt das Protokoll.',
        ]);
        assert.deepEqual(waiting('en'), [
            'The move of an add-on to its new version was due first and was not made. The change of the plan can only follow it. The audit log names why it was not made.',
        ]);
    }
});

/** What helps from the date of a change they scheduled on, which refuses every other choice until it is made. */
const MAKING_THE_CHANGE = {
    de: 'Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Bis der Wechsel ausgeführt ist, kann der Mandant kündigen, aber keinen anderen Plan wählen. Berichtigen Sie die Daten in der Anwendung selbst.',
    en: 'Neither the catalogue nor ending a booking helps any more. Until the change is made, the tenant can cancel but not choose another plan. Correct the data in the application itself.',
};
/** What helps from the date of a move on, where neither the catalogue nor a booking does. */
const CHOOSING_AGAIN = {
    de: 'Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Der Mandant kann seinen Plan neu wählen. Sonst müssen die Daten in der Anwendung selbst berichtigt werden.',
    en: 'Neither the catalogue nor ending a booking helps any more. The tenant can choose their plan again. Otherwise the data has to be corrected in the application itself.',
};
/** What helps once the subscription has ended as well, when nobody chooses a plan for it. */
const ONCE_ENDED = {
    de: 'Das Abonnement ist beendet. Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Berichtigen Sie die Daten in der Anwendung selbst, oder löschen Sie den Mandanten von Hand.',
    en: 'The subscription has ended. Neither the catalogue nor ending a booking helps any more. Correct the data in the application itself, or delete the tenant by hand.',
};

describe('a contract that was refused', () => {
    const refusedWith = (code, params) => ({
        reasons: [recorded('contract-refused', { code, params })],
    });

    for (const [code, params, de, en] of [
        [
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
            NO_PRICE.params,
            'Das Zusatzpaket „Archive“ wird monatlich abgerechnet und hat dafür zum Plan STARTER keinen Preis.',
            'The add-on “Archive” has no monthly price for the STARTER plan.',
        ],
        [
            'BUNDLE_CYCLE_EXCEEDS_PLAN',
            { bundleName: 'Archive', billingCycle: 'YEARLY', planCycle: 'MONTHLY' },
            'Das Zusatzpaket „Archive“ wird jährlich abgerechnet und passt nicht zu einem monatlich abgerechneten Plan: Es liefe noch, wenn der Plan schon enden kann.',
            'The add-on “Archive” is billed yearly and cannot run beside a monthly plan: it would still be committed on every day the plan could end.',
        ],
        [
            'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            {
                bundleVersionId: 'bv-1',
                bundleName: 'Archive',
                planKey: 'STARTER',
                allowedPlanKeys: 'STANDARD, PRO',
            },
            'Das Zusatzpaket „Archive“ gibt es nicht zum Plan STARTER. Buchbar ist es zu: STANDARD, PRO.',
            'The add-on “Archive” cannot be booked on the STARTER plan. The plans that can book it: STANDARD, PRO.',
        ],
        [
            'PLAN_NOT_SOLD_IN_CYCLE',
            { planName: 'Starter', planKey: 'STARTER', billingCycle: 'YEARLY' },
            'Starter hat für diesen Abrechnungsrhythmus keinen Preis und kann darin nicht gebucht werden.',
            'Starter has no price for this billing rhythm and cannot be booked in it.',
        ],
    ]) {
        test(`${code}: names what it was refused for, and what still helps from the date on`, () => {
            const texts = {
                de: `Der Vertrag für den neuen Plan wurde abgelehnt: ${de}`,
                en: `The contract for the new plan was refused: ${en}`,
            };
            for (const language of LANGUAGES) {
                for (const [subscriptionEnded, helps] of [
                    [false, MAKING_THE_CHANGE],
                    [true, ONCE_ENDED],
                ]) {
                    const wording = worded(language, {
                        ...refusedWith(code, params),
                        subscriptionEnded,
                    });
                    assert.deepEqual(textsOf(wording), [texts[language]]);
                    assert.deepEqual(wording.whatHelps, [helps[language]]);
                }
            }
        });
    }

    test('two add-ons refused for the same are two reasons, and what helps is said once', () => {
        const shipping = { ...NO_PRICE, params: { ...NO_PRICE.params, bundleName: 'Shipping' } };
        const wording = worded('en', { reasons: [shipping, NO_PRICE] });

        assert.deepEqual(
            textsOf(wording).map((text) => text.match(/“\w+”/)?.[0]),
            ['“Shipping”', '“Archive”'],
        );
        assert.deepEqual(wording.whatHelps, [MAKING_THE_CHANGE.en]);
    });

    test('a refusal of the catalogue beside one of the application: each has its own way out', () => {
        const { whatHelps } = worded('en', {
            reasons: [
                NO_PRICE,
                recorded('contract-refused', {
                    code: 'NO_ACTIVE_PLAN_VERSION',
                    params: { asOf: 'today', planId: 'PRO' },
                }),
                recorded('no-party'),
            ],
        });
        assert.deepEqual(whatHelps, [
            MAKING_THE_CHANGE.en,
            'If it stays that way, it has to be put right in the application.',
        ]);
    });

    test('an entry that does not name the add-on is told in the refusal’s own words', () => {
        const { bundleName: _unnamed, ...params } = NO_PRICE.params;
        const wording = worded('en', refusedWith(NO_PRICE.code, params));
        assert.deepEqual(textsOf(wording), [
            `The contract for the new plan was refused: This add-on has no price for the STARTER plan in this billing cycle, so it cannot be booked here.`,
        ]);
        assert.deepEqual(wording.whatHelps, [MAKING_THE_CHANGE.en]);
    });

    test('any other refusal is told in its own words, and sends nobody to the catalogue or the tenant', () => {
        const ofTheApplication = {
            de: 'Bleibt es dabei, muss es in der Anwendung behoben werden.',
            en: 'If it stays that way, it has to be put right in the application.',
        };
        for (const language of LANGUAGES) {
            for (const [code, params, named] of [
                [
                    'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED',
                    { field: 'lineItems[0].taxRate', stated: 7, decided: 19 },
                    '19',
                ],
                ['NO_ACTIVE_PLAN_VERSION', { asOf: 'today', planId: 'PRO' }, 'PRO'],
            ]) {
                const { reasons, whatHelps } = worded(language, refusedWith(code, params));
                assert.ok(reasons[0].text.includes(named), reasons[0].text);
                assert.doesNotMatch(reasons[0].text, /Katalog|catalogue|Mandant|tenant/);
                assert.deepEqual(whatHelps, [ofTheApplication[language]]);
            }
        }
    });

    test('a move whose new version takes no bookings: the tenant can choose again while it runs, and nothing helps once no run makes it', () => {
        const TEXT = {
            de: 'Die neue Planversion lässt sich nicht buchen.',
            en: 'The new plan version cannot be booked.',
        };
        for (const language of LANGUAGES) {
            for (const [charging, subscriptionEnded, helps] of [
                ['nothing', false, [CHOOSING_AGAIN[language]]],
                ['nothing', true, [ONCE_ENDED[language]]],
                ['never', true, []],
            ]) {
                const wording = worded(language, {
                    kind: 'retirement-move',
                    charging,
                    subscriptionEnded,
                    reasons: [recorded('replacement-not-bookable')],
                });
                assert.deepEqual(textsOf(wording), [TEXT[language]]);
                assert.deepEqual(wording.whatHelps, helps);
            }
        }
    });

    test('two refusals that read the same are one line, with the newest day', () => {
        const wording = worded('en', {
            reasons: [
                recorded('contract-refused', { code: 'CUSTOMER_BLOCKED' }),
                recorded('contract-refused', {
                    code: 'CREDIT_LIMIT_REACHED',
                    recordedAt: '2026-07-02T06:00:00.000Z',
                }),
            ],
        });
        assert.deepEqual(wording.reasons, [
            {
                text: 'The contract for the new plan was refused. The audit log says why.',
                recorded: 'Recorded on [2026-07-03]',
            },
        ]);
    });

    for (const [what, given, expected] of [
        [
            'with a code of the application’s own',
            { code: 'CREDIT_LIMIT_REACHED', params: { limit: 5 } },
            'The contract for the new plan was refused. The audit log says why.',
        ],
        [
            'without the values its sentence names',
            { code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN', params: null },
            'The contract for the new plan was refused. The audit log says why.',
        ],
        [
            'without a code',
            { code: null },
            'The contract for the new plan was refused. The server log says why.',
        ],
    ]) {
        test(`${what}: says where the reason stands, and shows no code`, () => {
            const reasons = [recorded('contract-refused', given)];
            assert.deepEqual(textsOf(worded('en', { reasons })), [expected]);
        });
    }
});

describe('nothing is said twice, and nothing that is not known', () => {
    const runsWithout = SA_MESSAGES.en.tenants.withoutContract.noticeBody;

    test('without a contract, the sentence of the list says it, and the reason is not repeated', () => {
        for (const reason of [recorded('no-contract'), unrecorded('not-recorded')]) {
            const wording = worded('en', { charging: 'no-contract', reasons: [reason] });
            assert.equal(wording.charging, runsWithout);
            assert.deepEqual(wording.reasons, []);
        }
    });

    test('without a contract, a log the page cannot read is still pointed at: it may hold why the run wrote none', () => {
        const wording = worded('en', {
            charging: 'no-contract',
            reasons: [unrecorded('log-not-read')],
        });
        assert.equal(wording.reasons.length, 1);
    });

    test('a log the page cannot read is not said to hold a reason: no run may have tried', () => {
        const [de] = textsOf(worded('de', { reasons: [unrecorded('log-not-read')] }));
        const [en] = textsOf(worded('en', { reasons: [unrecorded('log-not-read')] }));
        assert.match(
            de,
            /Ist ein Versuch gescheitert, .* Steht dort keiner, hat kein Lauf es versucht/,
        );
        assert.match(en, /If an attempt failed, .* If none is there, no run has tried/);
    });

    test('a move no run makes any more names no attempt that is missing, and keeps the others', () => {
        const never = (...reasons) => worded('en', { charging: 'never', reasons });

        assert.deepEqual(never(unrecorded('not-recorded')).reasons, []);
        assert.deepEqual(never(unrecorded('log-not-read')).reasons, []);
        assert.deepEqual(textsOf(never(recorded('no-party'), recorded('no-contract'))), [
            'The tenant has no subscriber. Add one.',
        ]);
        assert.equal(never(recorded('no-party')).nextRun, null, 'and no run tries again');
    });

    test('a move that failed after the subscription ended names its reason and is charged once made: a run still makes it', () => {
        for (const [language, once, never] of [
            ['de', /Sobald der Wechsel ausgeführt ist/, /nicht mehr ausgeführt/],
            ['en', /Once the change is made/i, /will not be made any more/],
        ]) {
            const wording = worded(language, {
                kind: 'retirement-move',
                charging: 'nothing',
                subscriptionEnded: true,
                reasons: [recorded('no-party')],
            });

            assert.match(wording.charging, once);
            assert.equal(wording.reasons.length, 1);
            assert.notEqual(wording.nextRun, null);
            assert.doesNotMatch(allOf(wording), never);
        }
    });

    test('a tenant never charged is not told that charging stopped, nor what is outstanding', () => {
        for (const language of LANGUAGES) {
            const { charging } = worded(language, {
                charging: 'never-charged',
                reasons: [recorded('no-party')],
            });
            assert.doesNotMatch(charging, /Seitdem|Ausstehende|since|outstanding/);
        }
    });

    for (const { reasons, tries } of [
        { reasons: [recorded('no-party')], tries: true },
        { reasons: [NO_PRICE, recorded('query-disagrees')], tries: true },
        { reasons: [recorded('query-disagrees'), NO_PRICE], tries: false },
        { reasons: [recorded('retirement-move-not-made')], tries: true },
        { reasons: [recorded('add-on-step-not-made')], tries: true },
        { reasons: [unrecorded('not-recorded')], tries: false },
        { reasons: [unrecorded('no-run')], tries: false },
        { reasons: [unrecorded('log-not-read')], tries: false },
    ]) {
        test(`${reasons.map(({ reason }) => reason).join(', ')}: ${tries ? 'the next run tries again' : 'no run is promised'}`, () => {
            const { nextRun } = worded('en', { reasons });
            assert.equal(nextRun, tries ? 'The next run tries again.' : null);
        });
    }

    test('a reason nobody recorded has no day', () => {
        const [line] = worded('en', { reasons: [unrecorded('not-recorded')] }).reasons;
        assert.equal(line.recorded, null);
    });
});

/** Lets the `immediate` microtask and any watcher run. */
async function settle() {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
}

const CHANGE = {
    kind: 'scheduled-change',
    since: SINCE,
    charging: 'nothing',
    subscriptionEnded: false,
    reasons: [NO_PRICE],
};
const serving = (capability = true) => ({
    capabilities: { 'subscriptions.changesNotMade': capability },
});
const refusal = (status, code) =>
    new AdminError({ status, code, url: '/api/v1/admin/x', method: 'GET' });

/** The resource operation, recording what it was asked and answering `answer`. */
function recording(answer) {
    const asked = [];
    const changesNotMade = (slug) => {
        asked.push(slug);
        return answer(slug);
    };
    return { asked, ops: { changesNotMade } };
}

// @requirement SC-ADM-015 — The administration only offers what the application actually has
describe('useChangesNotMade, on the tenant’s page', () => {
    test('where the manifest announces it, the changes are read for the tenant', async () => {
        const { asked, ops } = recording(async () => [CHANGE]);

        const changes = useChangesNotMade(ref('northwind'), ref(serving()), ops);
        await settle();

        assert.equal(changes.available.value, true);
        assert.deepEqual(asked, ['northwind']);
        assert.deepEqual(changes.data.value, [CHANGE]);
    });

    for (const [label, manifest] of [
        ['no manifest', null],
        ['a manifest with only the deletions', { capabilities: { 'deletions.read': true } }],
        ['a manifest that sets it to false', serving(false)],
    ]) {
        test(`with ${label}, nothing is asked and nothing is shown`, async () => {
            const { asked, ops } = recording(async () => [CHANGE]);

            const changes = useChangesNotMade(ref('northwind'), ref(manifest), ops);
            await settle();

            assert.equal(changes.available.value, false);
            assert.deepEqual(asked, []);
            assert.deepEqual(changes.data.value, []);
        });
    }

    test('an answer for the tenant left behind never shows under the next one', async () => {
        const answers = new Map();
        const { ops } = recording(
            (slug) => new Promise((resolve) => answers.set(slug, () => resolve([CHANGE]))),
        );
        const slug = ref('northwind');
        const changes = useChangesNotMade(slug, ref(serving()), ops);
        await settle();

        slug.value = 'globex';
        await settle();
        answers.get('northwind')();
        await settle();

        assert.deepEqual(changes.data.value, []);
    });

    test('a tenant the server does not know shows nothing, and no error', async () => {
        const { ops } = recording(async () => {
            throw refusal(404, 'TENANT_NOT_FOUND');
        });

        const changes = useChangesNotMade(ref('gone'), ref(serving()), ops);
        await settle();

        assert.deepEqual(changes.data.value, []);
        assert.equal(changes.error.value, null);
    });

    for (const [why, error] of [
        ['a 404 that names no unknown tenant', refusal(404, undefined)],
        ['a server error', refusal(500, 'INTERNAL')],
    ]) {
        test(`${why} is an error`, async () => {
            const { ops } = recording(async () => {
                throw error;
            });

            const changes = useChangesNotMade(ref('northwind'), ref(serving()), ops);
            await settle();

            assert.ok(changes.error.value);
        });
    }
});
