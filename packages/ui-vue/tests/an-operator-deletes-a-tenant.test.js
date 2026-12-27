// The operator deletes a tenant with their own hand, from its page: at which
// deletions it is offered, what the preview says in the catalogue's words, what
// the operator still has to give, the two requests of the tenants descriptor,
// and the flow — the preview read on opening, the second factor, what is sent,
// and what becomes of what the operator typed when the server refuses.
//
// Whether a tenant can be deleted is core's to say and what a deletion would do
// the server's; `@saasicat/core` and `@saasicat/nest` test both.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { effectScope, nextTick, ref } from 'vue';
import {
    AUTH_ERROR_CODES,
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    OPERATOR_DELETION_CATEGORIES,
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    TENANT_DELETION_ERROR_CODES,
} from '@saasicat/core';

import {
    AdminError,
    SA_MESSAGES,
    adminErrorMessage,
    bindResource,
    chosenDeletionCategory,
    emptyTenantDeletionDraft,
    operatorDeletionOffer,
    operatorReasonProblem,
    standsAfterRefusal,
    tenantDeletionConfirmationOf,
    tenantDeletionPreviewWording,
    tenantsResource,
    useMfaPrompt,
    useTenantDeletionByOperator,
} from '../dist/index.js';
import { raisedWhile } from './support/raised-out-of-band.mjs';

const DAY = '2026-12-01';
const DIGEST = '1'.repeat(64);
const OTHER_DIGEST = '2'.repeat(64);
const OFFERED_FROM = '2026-10-31T23:00:00.000Z';
const LEGAL = ['abuse', 'authority-order', 'tenant-request', 'other-legal'];

const PILOT = { reason: 'pilot' };
const PILOT_UNKNOWN = { reason: 'pilot-unknown' };
const SUSPENDED = { reason: 'suspended' };
const UNMARKED = { reason: 'installation-unmarked', expected: 'ahp-prod' };
const CONTRACT = { reason: 'contract-runs-past-end' };

const KEEP = [
    { category: 'invoices', count: 1204, labels: { en: 'Invoices', de: 'Rechnungen' } },
    { category: 'payroll', count: 12, labels: { en: 'Payroll files' } },
];

/** A preview before the day, of a tenant that took its export, unless `overrides` say otherwise. */
/** What is not charged yet: nothing, unless `given`. */
const notCharged = (given = {}) => ({
    due: [],
    awaitingRenewal: [],
    upToPlanChange: false,
    ...given,
});

const previewOf = (overrides = {}) => ({
    tenant: { id: 't-1', slug: 'wien', name: 'Wien' },
    deletesOn: DAY,
    dayHasCome: false,
    heldBy: [],
    heldPastDay: null,
    exportOfferedFrom: OFFERED_FROM,
    exportBlockedBySuspension: false,
    downloads: [{ at: '2026-11-03T10:00:00.000Z', size: 48_000_000, by: 'tenant-admin' }],
    refusal: null,
    uncharged: notCharged(),
    keep: [],
    categories: LEGAL,
    digest: DIGEST,
    ...overrides,
});

/** A preview of a pilot past its day. */
const heldPreviewOf = (overrides = {}) =>
    previewOf({
        dayHasCome: true,
        heldBy: [PILOT],
        heldPastDay: {
            from: '2026-12-01T05:15:00.000Z',
            fromDays: { until: '2026-11-30', from: DAY },
            by: ['pilot'],
        },
        categories: OPERATOR_DELETION_CATEGORIES,
        ...overrides,
    });

/** A refusal of the server under `code`, as its body carries it. */
const refusalOf = (code, params, dayParams) => ({
    code,
    message: `the server's own words for ${code}`,
    ...(params && { params }),
    ...(dayParams && { dayParams }),
});

/** A preview the operator cannot confirm, over `refusal`. */
function refusedOf(refusal, overrides = {}) {
    const {
        uncharged: _uncharged,
        keep: _keep,
        categories: _categories,
        digest: _digest,
        ...shown
    } = previewOf();
    return { ...shown, refusal, ...overrides };
}

const conflict = (body) => new AdminError({ status: 409, code: body.code, body });

const deletionOf = (status, record = null) => ({ tenantId: 't-1', status, record });
const scheduled = (...wouldBeHeldBy) =>
    deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy });
const halted = (...heldBy) => deletionOf({ kind: 'halted', deletesOn: DAY, heldBy });

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('where the deletion of a tenant is offered', () => {
    const BEGUN = { stores: [], resumptions: [] };
    for (const [what, deletion, offer] of [
        ['before its day', scheduled(), 'early'],
        ['before its day, of a pilot that is suspended', scheduled(PILOT, SUSPENDED), 'early'],
        ['past its day, of a pilot', halted(PILOT), 'held'],
        ['past its day, of what may be a pilot', halted(PILOT_UNKNOWN), 'held'],
        ['past its day, of a suspended pilot', halted(PILOT, SUSPENDED), 'held'],
        ['without an end', null, null],
        ['due, with nothing that holds it', deletionOf({ kind: 'due', deletesOn: DAY }), null],
        ['before its day, in an unmarked database', scheduled(UNMARKED), null],
        ['past its day, in an unmarked database', halted(UNMARKED), null],
        ['past its day, of a pilot with a contract ahead', halted(PILOT, CONTRACT), null],
        [
            'begun, and under way',
            deletionOf({ kind: 'running', deletesOn: DAY, lastFailure: null }, BEGUN),
            null,
        ],
        [
            'begun, and halted over a lost commercial record',
            deletionOf(
                {
                    kind: 'halted',
                    deletesOn: DAY,
                    heldBy: [{ reason: 'commercial-record-lost', store: 'files', lost: [] }],
                },
                BEGUN,
            ),
            null,
        ],
        ['closed', deletionOf({ kind: 'deleted', deletesOn: DAY }, BEGUN), null],
    ]) {
        test(`${what}: ${offer ?? 'not offered'}`, () => {
            assert.equal(operatorDeletionOffer(deletion), offer);
        });
    }
});

const WRITE = {
    day: (day) => `[${day}]`,
    moment: (iso) => `<${iso}>`,
    size: (bytes) => `${bytes} B`,
    count: (value) => `#${value}`,
    money: (amount, currency) => `${amount} ${currency}`,
};

const wordsIn = (locale) => ({
    deletion: SA_MESSAGES[locale].tenants.detail.deletion,
    record: SA_MESSAGES[locale].subscribers.record.deletions,
});
const worded = (preview, locale = 'en') =>
    tenantDeletionPreviewWording(preview, wordsIn(locale), WRITE, locale);

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what the operator reads before confirming', () => {
    test('before its day: what happens, the announced day, the export taken, nothing to keep', () => {
        assert.deepEqual(worded(previewOf()), {
            what: 'The deletion begins before the announced deletion day. Once you confirm, nobody has access to this tenant any more, and the next run erases its data. That cannot be undone.',
            warnings: [],
            facts: [
                { label: 'Announced deletion day', lines: ['[2026-12-01]'] },
                {
                    label: 'Export',
                    lines: [
                        `Export offered since <${OFFERED_FROM}>.`,
                        'Downloaded on <2026-11-03T10:00:00.000Z>, 48000000 B, by: Tenant administrator.',
                    ],
                },
                {
                    label: 'What the tenant was told to keep itself',
                    lines: ['Nothing named.'],
                },
            ],
        });
    });

    test('before its day, with what would hold it then: each reason, and no word of a next run', () => {
        const { facts } = worded(previewOf({ heldBy: [PILOT, SUSPENDED] }));

        assert.deepEqual(facts[1], {
            label: 'Would hold the deletion on its day',
            lines: ["The tenant's subscription is a pilot.", 'The tenant is suspended.'],
        });
    });

    test('past its day: that it has come, what holds it now, and since when and by what it was first held', () => {
        const { what, facts } = worded(heldPreviewOf({ heldBy: [PILOT, SUSPENDED] }));

        assert.match(
            what,
            /^The deletion day has come, and only the platform holds the deletion\./,
        );
        assert.deepEqual(facts.slice(0, 3), [
            { label: 'Announced deletion day', lines: ['[2026-12-01], which has come'] },
            {
                label: 'Holds the deletion',
                lines: ["The tenant's subscription is a pilot.", 'The tenant is suspended.'],
            },
            {
                label: 'Held since',
                lines: ['<2026-12-01T05:15:00.000Z>, first by: Pilot'],
            },
        ]);
    });

    test('past its day, where only whether it is a pilot is not known: no hold was found', () => {
        const { facts } = worded(heldPreviewOf({ heldBy: [PILOT_UNKNOWN], heldPastDay: null }));

        assert.deepEqual(
            facts.map(({ label }) => label),
            [
                'Announced deletion day',
                'Holds the deletion',
                'Export',
                'What the tenant was told to keep itself',
            ],
        );
    });

    const PLAN_CHANGE_DUE = { reason: 'plan-change-due' };
    const UNREADABLE = { reason: 'account-unreadable' };
    const LOST_SINCE_THE_CHANGE = {
        en: SA_MESSAGES.en.tenants.detail.deletion.reasons['plan-change-due'],
        de: SA_MESSAGES.de.tenants.detail.deletion.reasons['plan-change-due'],
    };
    const eur = (amountNet) => ({ currency: 'EUR', amountNet });

    // @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
    for (const { what, uncharged, heldBy = [], en, de } of [
        { what: 'nothing', uncharged: {}, en: [], de: [] },
        {
            what: 'an amount',
            uncharged: { due: [eur(49.5)] },
            en: [
                'Not charged yet: 49.5 EUR net. The deletion loses this amount. It is only charged if billing runs successfully before the deletion.',
            ],
            de: [
                'Noch nicht berechnet: 49.5 EUR netto. Mit der Löschung geht dieser Betrag verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
            ],
        },
        {
            what: 'an amount in one currency and a credit in another',
            uncharged: { due: [{ currency: 'CHF', amountNet: 9 }, eur(-24.5)] },
            en: [
                'Not charged yet: 9 CHF net. The deletion loses this amount. It is only charged if billing runs successfully before the deletion.',
                'Not credited yet: 24.5 EUR net. The deletion loses this credit of the subscriber’s. It is only written if billing runs successfully before the deletion.',
            ],
            de: [
                'Noch nicht berechnet: 9 CHF netto. Mit der Löschung geht dieser Betrag verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                'Noch nicht gutgeschrieben: 24.5 EUR netto. Mit der Löschung geht diese Gutschrift für den Vertragspartner verloren. Sie wird nur noch erstellt, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
            ],
        },
        {
            what: 'an amount up to a change of plan that is due, beside the hold',
            uncharged: { due: [eur(49)], upToPlanChange: true },
            heldBy: [PLAN_CHANGE_DUE],
            en: [
                'For the time before the change of plan that is due, 49 EUR net is not charged yet. The deletion loses this amount as well. It is only charged if billing runs successfully before the deletion.',
            ],
            de: [
                'Für die Zeit vor dem fälligen Planwechsel sind 49 EUR netto noch nicht berechnet. Auch dieser Betrag geht mit der Löschung verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
            ],
        },
        {
            what: 'a credit up to a change of plan that is due',
            uncharged: { due: [eur(-3)], upToPlanChange: true },
            heldBy: [PLAN_CHANGE_DUE],
            en: [
                'For the time before the change of plan that is due, 3 EUR net is not credited yet. The deletion loses this credit of the subscriber’s as well. It is only written if billing runs successfully before the deletion.',
            ],
            de: [
                'Für die Zeit vor dem fälligen Planwechsel sind 3 EUR netto noch nicht gutgeschrieben. Auch diese Gutschrift für den Vertragspartner geht mit der Löschung verloren. Sie wird nur noch erstellt, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
            ],
        },
        {
            what: 'an amount up to a change of plan no hold names, whether it is a pilot not being known',
            uncharged: { due: [eur(49)], upToPlanChange: true },
            heldBy: [{ reason: 'pilot-unknown' }],
            en: [
                LOST_SINCE_THE_CHANGE.en,
                'For the time before the change of plan that is due, 49 EUR net is not charged yet. The deletion loses this amount as well. It is only charged if billing runs successfully before the deletion.',
            ],
            de: [
                LOST_SINCE_THE_CHANGE.de,
                'Für die Zeit vor dem fälligen Planwechsel sind 49 EUR netto noch nicht berechnet. Auch dieser Betrag geht mit der Löschung verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
            ],
        },
        {
            what: 'an amount, and more for a period no renewal opened',
            uncharged: { due: [eur(49)], awaitingRenewal: [eur(54)] },
            en: [
                'Not charged yet: 49 EUR net. The deletion loses this amount. It is only charged if billing runs successfully before the deletion.',
                'The subscription or an add-on was not renewed up to its end. For the time that is missing, 54 EUR net is not charged yet, and the deletion loses it. It is only charged if the renewal catches up before the deletion.',
            ],
            de: [
                'Noch nicht berechnet: 49 EUR netto. Mit der Löschung geht dieser Betrag verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                'Das Abonnement oder ein Zusatzpaket wurde nicht bis zum Ende verlängert. Für die fehlende Zeit sind 54 EUR netto noch nicht berechnet und gehen mit der Löschung verloren. Sie werden nur noch berechnet, wenn die Verlängerung vor der Löschung nachgeholt wird.',
            ],
        },
        {
            what: 'a period no renewal opened before a change of plan that is due',
            uncharged: { awaitingRenewal: [eur(49)], upToPlanChange: true },
            heldBy: [PLAN_CHANGE_DUE],
            en: [
                'The subscription or an add-on was not renewed even before the change of plan that is due. For that time, 49 EUR net is not charged yet, and the deletion loses it. It is only charged if the change of plan and the renewal are caught up on before the deletion.',
            ],
            de: [
                'Schon vor dem fälligen Planwechsel wurde das Abonnement oder ein Zusatzpaket nicht verlängert. Für diese Zeit sind 49 EUR netto noch nicht berechnet und gehen mit der Löschung verloren. Sie werden nur noch berechnet, wenn Planwechsel und Verlängerung vor der Löschung nachgeholt werden.',
            ],
        },
        {
            what: 'an amount nobody can work out: none is claimed, the hold says it',
            uncharged: null,
            heldBy: [UNREADABLE],
            en: [],
            de: [],
        },
    ]) {
        test(`what is not charged yet, ${what}, is said before it is lost`, () => {
            const preview = previewOf({
                uncharged: uncharged && notCharged(uncharged),
                heldBy,
            });
            assert.deepEqual(worded(preview, 'en').warnings, en);
            assert.deepEqual(worded(preview, 'de').warnings, de);
        });
    }

    // @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
    test('what is not charged yet comes before the export never taken', () => {
        const { warnings } = worded(
            previewOf({ uncharged: notCharged({ due: [eur(1)] }), downloads: [] }),
        );
        assert.equal(warnings.length, 2);
        assert.match(warnings[0], /^Not charged yet: 1 EUR net\./);
        assert.equal(warnings[1], NEVER_TAKEN);
    });

    const NEVER_TAKEN =
        'The tenant has not downloaded its export yet. Once you confirm, it cannot any more.';
    const BLOCKED = 'A suspension kept the export from being taken for a while.';
    const exportOf = ({ facts }) => facts.find(({ label }) => label === 'Export').lines;

    test('an export never taken is a warning, with the suspension that kept it', () => {
        const never = worded(previewOf({ downloads: [] }));
        const blocked = worded(previewOf({ downloads: [], exportBlockedBySuspension: true }));

        assert.deepEqual(never.warnings, [NEVER_TAKEN]);
        assert.deepEqual(blocked.warnings, [NEVER_TAKEN, BLOCKED]);
        assert.deepEqual(exportOf(blocked), [`Export offered since <${OFFERED_FROM}>.`]);
    });

    test('an export taken all the same names the suspension among the facts, and warns of nothing', () => {
        const taken = worded(previewOf({ exportBlockedBySuspension: true }));

        assert.deepEqual(taken.warnings, []);
        assert.equal(exportOf(taken).at(-1), BLOCKED);
    });

    test('an export never offered is said, and not as one the tenant did not take', () => {
        const none = worded(previewOf({ exportOfferedFrom: null, downloads: [] }));

        assert.deepEqual(none.warnings, []);
        assert.deepEqual(exportOf(none), ['The tenant was offered no export.']);
    });

    test('what the tenant has to keep, line by line, in the language of the reader or in English', () => {
        const keepOf = (locale) => worded(previewOf({ keep: KEEP }), locale).facts.at(-1);

        assert.deepEqual(keepOf('en').lines, ['Invoices: #1204', 'Payroll files: #12']);
        assert.deepEqual(keepOf('de'), {
            label: 'Was der Mandant selbst aufbewahren sollte',
            lines: ['Rechnungen: #1204', 'Payroll files: #12'],
        });
    });

    test('in German, all of it in German', () => {
        const { what, warnings, facts } = worded(
            heldPreviewOf({ downloads: [], heldBy: [PILOT, SUSPENDED] }),
            'de',
        );

        assert.equal(
            what,
            'Der Löschtag ist erreicht, und nur die Plattform hält die Löschung an. Sobald Sie bestätigen, hat niemand mehr Zugang zu diesem Mandanten, und der nächste Lauf löscht seine Daten. Das lässt sich nicht rückgängig machen.',
        );
        assert.deepEqual(warnings, [
            'Der Mandant hat seinen Export noch nicht heruntergeladen. Sobald Sie bestätigen, kann er es nicht mehr.',
        ]);
        assert.deepEqual(facts, [
            { label: 'Angekündigter Löschtag', lines: ['[2026-12-01], erreicht'] },
            {
                label: 'Hält die Löschung an',
                lines: ['Das Abonnement des Mandanten ist ein Pilot.', 'Der Mandant ist gesperrt.'],
            },
            {
                label: 'Angehalten seit',
                lines: ['<2026-12-01T05:15:00.000Z>, zuerst durch: Pilot'],
            },
            { label: 'Export', lines: [`Export angeboten seit <${OFFERED_FROM}>.`] },
            { label: 'Was der Mandant selbst aufbewahren sollte', lines: ['Nichts genannt.'] },
        ]);
    });

    test('every kind of reason has a label of its own in both languages', () => {
        for (const locale of ['en', 'de']) {
            const { categories } = SA_MESSAGES[locale].tenants.detail.deletion.byOperator;
            const labels = OPERATOR_DELETION_CATEGORIES.map((category) => categories[category]);
            assert.ok(labels.every((label) => typeof label === 'string' && label !== ''));
            assert.equal(new Set(labels).size, OPERATOR_DELETION_CATEGORIES.length);
        }
        assert.equal(
            SA_MESSAGES.de.tenants.detail.deletion.byOperator.categories.due,
            'Löschtag ist erreicht',
        );
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what the operator gives', () => {
    const DRAFT = { category: 'abuse', reason: 'Spam sent from the tenant' };

    test('begins with no kind chosen and no reason', () => {
        assert.deepEqual(emptyTenantDeletionDraft(), { category: null, reason: '' });
    });

    test('where several kinds are possible none is chosen, and where one is it is that', () => {
        const empty = emptyTenantDeletionDraft();

        assert.equal(chosenDeletionCategory(empty, previewOf()), null);
        assert.equal(chosenDeletionCategory(empty, previewOf({ categories: ['due'] })), 'due');
    });

    test('the kind chosen stays chosen as long as it is offered, and is none once it is not', () => {
        const due = { category: 'due', reason: '' };

        assert.equal(chosenDeletionCategory(due, heldPreviewOf()), 'due');
        assert.equal(chosenDeletionCategory(due, previewOf()), null);
    });

    test('nothing is chosen without a preview, nor of one that is refused', () => {
        const refused = refusedOf(refusalOf('TENANT_DELETION_NO_END'));

        assert.equal(chosenDeletionCategory(DRAFT, null), null);
        assert.equal(chosenDeletionCategory(DRAFT, refused), null);
    });

    test('the request carries the preview, the name, the kind and the reason, each as it was given', () => {
        assert.deepEqual(
            tenantDeletionConfirmationOf(
                { category: 'abuse', reason: '  Spam \n' },
                previewOf(),
                ' Wien ',
            ),
            { previewDigest: DIGEST, typedName: ' Wien ', category: 'abuse', reason: '  Spam \n' },
        );
    });

    for (const [what, draft, preview, made] of [
        ['everything given', DRAFT, previewOf(), true],
        ['no kind chosen', { ...DRAFT, category: null }, previewOf(), false],
        ['a kind no longer offered', { ...DRAFT, category: 'due' }, previewOf(), false],
        ['no reason', { ...DRAFT, reason: '' }, previewOf(), false],
        ['a reason of spaces', { ...DRAFT, reason: ' \n ' }, previewOf(), false],
        [
            'as many characters as are kept',
            { ...DRAFT, reason: 'a'.repeat(OPERATOR_DELETION_REASON_MAX_LENGTH) },
            previewOf(),
            true,
        ],
        [
            'one character more',
            { ...DRAFT, reason: 'a'.repeat(OPERATOR_DELETION_REASON_MAX_LENGTH + 1) },
            previewOf(),
            false,
        ],
        [
            'as many emoji as are kept',
            { ...DRAFT, reason: '\u{1F5D1}'.repeat(OPERATOR_DELETION_REASON_MAX_LENGTH) },
            previewOf(),
            true,
        ],
        ['a NUL character', { ...DRAFT, reason: 'Spam\u0000' }, previewOf(), false],
        ['no preview', DRAFT, null, false],
        ['a refused one', DRAFT, refusedOf(refusalOf('TENANT_DELETION_NO_END')), false],
    ]) {
        test(`${what}: ${made ? 'a request' : 'none'}`, () => {
            assert.equal(tenantDeletionConfirmationOf(draft, preview, 'Wien') !== null, made);
        });
    }

    test('a reason that cannot be kept is refused at its field with the sentence of the server’s code', () => {
        const textOf = (reason) => {
            const problem = operatorReasonProblem(reason);
            return problem && adminErrorMessage(problem, SA_MESSAGES.en.errors, 'en');
        };

        assert.equal(textOf('Spam'), null);
        assert.equal(textOf('a'.repeat(501)), 'The reason may have 500 characters at most.');
        assert.equal(
            textOf('Spam\u0000'),
            ERROR_MESSAGES_EN.TENANT_DELETION_REASON_INVALID_CHARACTER,
        );
    });

    test('a reason not written yet is no mistake to point at', () => {
        assert.equal(operatorReasonProblem(''), null);
        assert.equal(operatorReasonProblem('  '), null);
    });
});

// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('what stands after the server refused a confirmation', () => {
    const CHANGED = refusalOf('TENANT_DELETION_PREVIEW_CHANGED');

    test('the preview it computed anew, where what was shown changed', () => {
        const anew = previewOf({ digest: OTHER_DIGEST });

        const stands = standsAfterRefusal(conflict({ ...CHANGED, preview: anew }), previewOf());

        assert.deepEqual(stands, anew);
    });

    test('the refusal in place of what could be confirmed, where the tenant cannot be deleted any more', () => {
        const refusal = refusalOf('TENANT_DELETION_CONTRACT_STILL_RUNNING', { contractId: 'c-9' });

        const stands = standsAfterRefusal(conflict(refusal), previewOf());

        assert.deepEqual(stands.refusal, refusal);
        assert.deepEqual(stands.tenant, previewOf().tenant);
    });

    for (const [what, failure] of [
        ['a changed preview that came without one', conflict(CHANGED)],
        ['a conflict that names no code', new AdminError({ status: 409, body: {} })],
        [
            'an application that did not answer',
            new AdminError({ status: 503, code: 'TENANT_DELETION_KEEP_NOT_ANSWERED', body: {} }),
        ],
        ['an input that does not hold', new AdminError({ status: 422, code: 'X', body: {} })],
        ['a request that never arrived', new AdminError({ transportFailure: true })],
    ]) {
        test(`${what} changes nothing of what is shown`, () => {
            assert.equal(standsAfterRefusal(failure, previewOf()), null);
        });
    }
});

const CTX = { apiBase: '/api/v1/admin', locale: 'en' };

/** An HTTP client that answers `body`, every request recorded. */
function answering(body) {
    const calls = [];
    const http = (url, init) => {
        calls.push({
            url,
            method: init?.method ?? 'GET',
            body: init?.body === undefined ? undefined : JSON.parse(init.body),
            mfa: init?.headers?.['X-Mfa-Code'] ?? null,
        });
        return Promise.resolve({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => body,
            text: async () => JSON.stringify(body),
        });
    };
    return { http, calls };
}

const CONFIRMATION = {
    previewDigest: DIGEST,
    typedName: 'Wien',
    category: 'abuse',
    reason: 'Spam sent from the tenant',
};
const BEGUN = { tenantId: 't-1', deletesOn: DAY, startedAt: '2026-11-10T09:00:00.000Z' };

describe('the tenants descriptor', () => {
    // @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
    test('asks for the preview of the tenant, its slug escaped, without the second factor', async () => {
        const { http, calls } = answering(previewOf());

        const preview = await bindResource(tenantsResource, http, CTX).previewDeletion('wien/1');

        assert.deepEqual(calls, [
            {
                url: '/api/v1/admin/tenants/wien%2F1/deletion/preview',
                method: 'POST',
                body: undefined,
                mfa: null,
            },
        ]);
        assert.deepEqual(preview, previewOf());
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('deletes with the second factor and what the operator confirmed', async () => {
        const { http, calls } = answering(BEGUN);

        const begun = await bindResource(tenantsResource, http, CTX).deleteNow(
            'wien/1',
            CONFIRMATION,
            '123456',
        );

        assert.deepEqual(calls, [
            {
                url: '/api/v1/admin/tenants/wien%2F1/deletion',
                method: 'POST',
                body: CONFIRMATION,
                mfa: '123456',
            },
        ]);
        assert.deepEqual(begun, BEGUN);
    });
});

async function settle() {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    await nextTick();
}

const SERVING = { capabilities: { 'deletions.read': true, 'deletions.deleteNow': true } };

/** A promise settled from outside. */
function deferred() {
    let settleWith;
    const promise = new Promise((resolve, reject) => {
        settleWith = { resolve, reject };
    });
    return { promise, ...settleWith };
}

/**
 * The flow on the page of `slug`, every call recorded in order: the previews
 * answer `previews` one after another and the confirmations `answers`, each a
 * value, an `Error` thrown or a promise; the second factor is answered with
 * `code`, or by `prompt` where one is given.
 */
function deletingOf({
    manifest = SERVING,
    deletion = scheduled(),
    previews = [previewOf()],
    answers = [BEGUN],
    code = '123456',
    prompt,
    notify,
    slug = ref('wien'),
} = {}) {
    const calls = [];
    const notices = [];
    const reread = [];
    const answer = async (list) => {
        const next = list.length > 1 ? list.shift() : list[0];
        if (next instanceof Error) throw next;
        return next;
    };
    const tenants = {
        previewDeletion: async (of) => {
            calls.push(['preview', of]);
            return answer(previews);
        },
        deleteNow: async (of, confirmation, mfaCode) => {
            calls.push(['delete', of, confirmation, mfaCode]);
            return answer(answers);
        },
    };
    const mfa = prompt ?? {
        async run(description, _invalidCode, action) {
            calls.push(['mfa', description]);
            if (code === null) return { done: false };
            return { done: true, value: await action(code) };
        },
        close: () => calls.push(['mfa closed']),
    };
    const stands = ref(deletion);
    const scope = effectScope();
    const flow = scope.run(() =>
        useTenantDeletionByOperator(slug, ref(manifest), stands, tenants, {
            notify: notify ?? ((kind, message) => notices.push([kind, message])),
            mfa,
            reread: () => reread.push('the deletion'),
            onBegun: () => reread.push('the page'),
        }),
    );
    return { flow, calls, notices, reread, slug, stands };
}

/** The flow opened, its preview read, and a kind and a reason given. */
async function filledIn(options) {
    const rig = deletingOf(options);
    rig.flow.open();
    await settle();
    rig.flow.enter({ category: 'abuse', reason: 'Spam sent from the tenant' });
    return rig;
}

// @requirement SC-ADM-015 — The administration only offers what the application actually has
describe('whether the flow offers the deletion', () => {
    for (const [what, manifest, offer] of [
        ['with the capability', SERVING, 'early'],
        ['with the view of the deletion alone', { capabilities: { 'deletions.read': true } }, null],
        [
            'with the capability set to false',
            { capabilities: { 'deletions.deleteNow': false } },
            null,
        ],
        ['without a manifest', null, null],
    ]) {
        test(`${what}: ${offer ?? 'not offered'}`, () => {
            assert.equal(deletingOf({ manifest }).flow.offer.value, offer);
        });
    }

    test('it follows where the deletion stands', () => {
        const { flow, stands } = deletingOf();

        stands.value = halted(SUSPENDED);
        assert.equal(flow.offer.value, 'held');
        stands.value = halted(SUSPENDED, CONTRACT);
        assert.equal(flow.offer.value, null);
    });

    test('where it is not offered it does not open either', async () => {
        const { flow, calls } = deletingOf({ manifest: null });

        flow.open();
        await settle();

        assert.deepEqual([flow.shown.value, calls], [false, []]);
    });
});

// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('reading what the deletion would do', () => {
    test('opening asks for the preview of the tenant, and shows nothing until it is there', async () => {
        const answer = deferred();
        const { flow, calls } = deletingOf({ previews: [answer.promise] });

        flow.open();
        assert.deepEqual([flow.shown.value, flow.preview.pending.value], [true, true]);
        assert.deepEqual([flow.preview.data.value, flow.complete.value], [null, false]);
        answer.resolve(previewOf());
        await settle();

        assert.deepEqual(calls, [['preview', 'wien']]);
        assert.deepEqual(flow.preview.data.value, previewOf());
        assert.equal(flow.preview.pending.value, false);
    });

    test('says how it is meant: as offered until the preview answers, then as the preview says', async () => {
        const answer = deferred();
        const { flow } = deletingOf({ previews: [answer.promise] });

        flow.open();
        assert.equal(flow.kind.value, 'early');
        answer.resolve(heldPreviewOf());
        await settle();

        assert.equal(flow.kind.value, 'held');
    });

    test('a preview that fails is an error, and asking again shows it', async () => {
        const down = new AdminError({ status: 503, code: 'TENANT_DELETION_KEEP_NOT_ANSWERED' });
        const { flow, calls } = deletingOf({ previews: [down, previewOf()] });

        flow.open();
        await settle();
        assert.equal(flow.preview.error.value, down);
        assert.equal(flow.preview.data.value, null);
        await flow.again();

        assert.equal(flow.preview.error.value, null);
        assert.deepEqual(flow.preview.data.value, previewOf());
        assert.deepEqual(calls, [
            ['preview', 'wien'],
            ['preview', 'wien'],
        ]);
    });

    test('a refused preview is shown as that, and where the deletion stands is read again', async () => {
        const refused = refusedOf(refusalOf('TENANT_DELETION_NO_END'));
        const { flow, reread } = deletingOf({ previews: [refused] });

        flow.open();
        await settle();

        assert.deepEqual(flow.preview.data.value, refused);
        assert.equal(flow.complete.value, false);
        assert.deepEqual(reread, ['the deletion']);
    });

    test('asking again leaves no earlier answer on screen meanwhile', async () => {
        const answer = deferred();
        const { flow } = deletingOf({
            previews: [refusedOf(refusalOf('TENANT_DELETION_NO_END')), answer.promise],
        });
        flow.open();
        await settle();

        const asking = flow.again();

        assert.equal(flow.preview.data.value, null);
        answer.resolve(previewOf());
        await asking;
        assert.deepEqual(flow.preview.data.value, previewOf());
    });

    test('opened a second time it is empty, and a late answer to the first opening does not count', async () => {
        const first = deferred();
        const { flow } = deletingOf({
            previews: [first.promise, previewOf({ digest: OTHER_DIGEST })],
        });
        flow.open();
        flow.enter({ category: 'abuse', reason: 'Spam' });
        flow.close();

        flow.open();
        assert.deepEqual({ ...flow.draft }, { category: null, reason: '' });
        await settle();
        first.resolve(previewOf());
        await settle();

        assert.equal(flow.preview.data.value.digest, OTHER_DIGEST);
    });

    test('what the first opening showed is not there while the second asks', async () => {
        const second = deferred();
        const { flow } = deletingOf({ previews: [previewOf(), second.promise] });
        flow.open();
        await settle();
        flow.close();

        flow.open();

        assert.equal(flow.preview.data.value, null);
        second.resolve(previewOf());
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('deleting the tenant', () => {
    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('asks for the second factor, sends what was shown and given, says so and reads the page again', async () => {
        const { flow, calls, notices, reread } = await filledIn();

        const begun = await flow.confirm('Wien');

        assert.deepEqual(begun, BEGUN);
        assert.deepEqual(calls.slice(1), [
            ['mfa', 'Delete tenant “Wien”. Enter the code from the authenticator app.'],
            ['delete', 'wien', CONFIRMATION, '123456'],
        ]);
        assert.deepEqual(notices, [
            ['positive', 'The deletion of tenant “Wien” has begun. The next run erases its data.'],
        ]);
        assert.deepEqual(reread, ['the page']);
        assert.equal(flow.shown.value, false);
    });

    test('a held tenant the same way, for the reason that its day has come', async () => {
        const { flow, calls } = await filledIn({
            deletion: halted(PILOT),
            previews: [heldPreviewOf()],
        });
        flow.enter({ category: 'due' });

        await flow.confirm('Wien');

        assert.equal(calls.at(-1)[2].category, 'due');
    });

    for (const [what, missing] of [
        ['no kind of reason', { category: null }],
        ['no reason', { reason: ' ' }],
    ]) {
        test(`asks for nothing with ${what}`, async () => {
            const { flow, calls } = await filledIn();
            assert.equal(flow.complete.value, true);
            flow.enter(missing);

            assert.equal(flow.complete.value, false);
            assert.equal(await flow.confirm('Wien'), null);
            assert.equal(calls.length, 1);
        });
    }

    test('without the second factor nothing is sent, and everything typed is still there', async () => {
        const { flow, calls, notices, reread } = await filledIn({ code: null });

        assert.equal(await flow.confirm('Wien'), null);

        assert.deepEqual(
            calls.map(([what]) => what),
            ['preview', 'mfa'],
        );
        assert.deepEqual([notices, reread, flow.shown.value], [[], [], true]);
        assert.deepEqual(
            { ...flow.draft },
            { category: 'abuse', reason: 'Spam sent from the tenant' },
        );
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('a wrong code is asked for again, and the same request goes with the next one', async () => {
        const prompt = useMfaPrompt();
        const refused = new AdminError({ status: 401, code: AUTH_ERROR_CODES.MFA_FAILED });
        const { flow, calls } = await filledIn({ prompt, answers: [refused, BEGUN] });

        const confirming = flow.confirm('Wien');
        await settle();
        prompt.onConfirm('000000');
        await settle();
        assert.equal(prompt.show.value, true);
        assert.notEqual(prompt.error.value, '');
        prompt.onConfirm('123456');

        assert.deepEqual(await confirming, BEGUN);
        assert.deepEqual(calls.slice(1), [
            ['delete', 'wien', CONFIRMATION, '000000'],
            ['delete', 'wien', CONFIRMATION, '123456'],
        ]);
    });

    test('an operator without a second factor reads why, and the question stays', async () => {
        const notSetUp = new AdminError({ status: 401, code: AUTH_ERROR_CODES.MFA_NOT_SET_UP });
        const { flow } = await filledIn({ answers: [notSetUp] });

        await assert.rejects(() => flow.confirm('Wien'), notSetUp);

        assert.equal(flow.shown.value, true);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('what changed since is shown in place of it, and the kind and the reason stay', async () => {
        const anew = previewOf({ digest: OTHER_DIGEST, downloads: [] });
        const changed = conflict({
            ...refusalOf('TENANT_DELETION_PREVIEW_CHANGED'),
            preview: anew,
        });
        const { flow, calls, reread } = await filledIn({ answers: [changed, BEGUN] });

        await assert.rejects(() => flow.confirm('Wien'), changed);

        assert.deepEqual(flow.preview.data.value, anew);
        assert.equal(flow.shown.value, true);
        assert.deepEqual(reread, ['the deletion']);
        assert.equal(flow.complete.value, true);
        await flow.confirm('Wien');
        assert.deepEqual(calls.at(-1)[2], { ...CONFIRMATION, previewDigest: OTHER_DIGEST });
    });

    test('a kind of reason that is gone from what stands now is not confirmed', async () => {
        const changed = conflict({
            ...refusalOf('TENANT_DELETION_PREVIEW_CHANGED'),
            preview: previewOf({ digest: OTHER_DIGEST }),
        });
        const { flow } = await filledIn({
            deletion: halted(PILOT),
            previews: [heldPreviewOf()],
            answers: [changed],
        });
        flow.enter({ category: 'due' });

        await assert.rejects(() => flow.confirm('Wien'), changed);

        assert.deepEqual([flow.category.value, flow.complete.value], [null, false]);
        assert.equal(flow.draft.reason, 'Spam sent from the tenant');
    });

    test('a tenant that cannot be deleted any more says why in place of the form, and what was typed waits', async () => {
        const refusal = refusalOf('TENANT_DELETION_LEFT_TO_THE_RUN', { deletesOn: DAY }, [
            'deletesOn',
        ]);
        const { flow, reread } = await filledIn({
            previews: [previewOf(), previewOf({ digest: OTHER_DIGEST })],
            answers: [conflict(refusal)],
        });

        assert.equal(await flow.confirm('Wien'), null);

        assert.deepEqual(flow.preview.data.value.refusal, refusal);
        assert.deepEqual([flow.shown.value, flow.complete.value], [true, false]);
        assert.deepEqual(reread, ['the deletion']);
        await flow.again();
        assert.equal(flow.complete.value, true);
    });

    for (const [what, failure] of [
        [
            'the application does not say what the tenant keeps',
            new AdminError({ status: 503, code: 'TENANT_DELETION_KEEP_NOT_ANSWERED' }),
        ],
        ['the operator has not the right', new AdminError({ status: 403 })],
        ['the tenant is gone', new AdminError({ status: 404, code: 'TENANT_NOT_FOUND' })],
        ['the input does not hold', new AdminError({ status: 422 })],
        ['the request never arrived', new AdminError({ transportFailure: true })],
    ]) {
        test(`${what}: the failure is said, and everything stays as it was`, async () => {
            const { flow, reread, notices } = await filledIn({ answers: [failure, BEGUN] });

            await assert.rejects(() => flow.confirm('Wien'), failure);

            assert.deepEqual(flow.preview.data.value, previewOf());
            assert.equal(flow.complete.value, true);
            assert.deepEqual([reread, notices], [['the deletion'], []]);
            assert.deepEqual(await flow.confirm('Wien'), BEGUN);
        });
    }

    test('a notice that cannot be shown does not turn a deletion begun into a failed one', async () => {
        const { flow, reread } = await filledIn({
            notify: () => {
                throw new Error('no notification centre');
            },
        });

        const { value, raised } = await raisedWhile(() => flow.confirm('Wien'));

        assert.deepEqual(value, BEGUN);
        assert.deepEqual(raised, ['no notification centre']);
        assert.deepEqual([flow.shown.value, reread], [false, ['the page']]);
    });
});

describe('another tenant under the same page', () => {
    test('closes the dialog and the second factor of the one before', async () => {
        const { flow, calls, slug } = await filledIn();

        slug.value = 'graz';
        await settle();

        assert.equal(flow.shown.value, false);
        assert.deepEqual(calls.at(-1), ['mfa closed']);
    });

    test('a second factor of somebody else is left alone while the dialog is closed', async () => {
        const { calls, slug } = deletingOf();

        slug.value = 'graz';
        await settle();

        assert.deepEqual(calls, []);
    });

    test('a deletion begun meanwhile is said, and the dialog of the other stays open', async () => {
        const answer = deferred();
        const { flow, calls, notices, slug } = await filledIn({ answers: [answer.promise] });

        const confirming = flow.confirm('Wien');
        await settle();
        slug.value = 'graz';
        await settle();
        flow.open();
        answer.resolve(BEGUN);
        await confirming;

        assert.equal(calls.find(([what]) => what === 'delete')[1], 'wien');
        assert.equal(notices.length, 1);
        assert.equal(flow.shown.value, true);
    });

    test('a refusal that comes meanwhile is not shown as the other’s', async () => {
        const answer = deferred();
        const { flow, slug } = await filledIn({
            previews: [previewOf(), previewOf({ digest: OTHER_DIGEST })],
            answers: [answer.promise],
        });

        const confirming = flow.confirm('Wien');
        await settle();
        slug.value = 'graz';
        await settle();
        flow.open();
        await settle();
        const refusal = conflict(refusalOf('TENANT_DELETION_NO_END'));
        answer.reject(refusal);

        await assert.rejects(confirming, refusal);
        assert.equal(flow.preview.data.value.digest, OTHER_DIGEST);
    });
});

// The dialog shows the server's sentence for whatever refuses the deletion, so
// every code of the two routes has one in both languages, with no value missing.
describe('every refusal of the two routes is a sentence in both languages', () => {
    test('each code has its words', () => {
        for (const code of Object.values(TENANT_DELETION_ERROR_CODES)) {
            assert.ok(ERROR_MESSAGES_EN[code], code);
            assert.ok(ERROR_MESSAGES_DE[code], code);
        }
    });
});
