// AdminError, toAdminError and adminErrorMessage — the one error shape the
// package works with, and the conversions into it.
//
// The cases are the shapes a consumer's HttpClient really produces: an axios
// rejection, one of the package's own `*ApiError` classes, a bare `Error`, a
// string. The point of the type is that none of them reaches page code.

// @requirement SC-UI-005 — A failure appears where the person was looking
// @requirement SC-UI-006 — What a person is shown after a failure is what the failing side said
// @requirement SC-LANG-013 — A message says what to do next, not only what went wrong

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createApp } from 'vue';

import {
    AdminError,
    BootLoader,
    BundlesApiError,
    PlansApiError,
    DEFAULT_SA_LOCALE,
    HttpJsonError,
    ManifestLoadError,
    ManifestLoader,
    SA_MESSAGES,
    SUPER_ADMIN_I18N_KEY,
    adminErrorMessage,
    createSuperAdminI18n,
    defaultHttpClient,
    errorWordingOf,
    getJson,
    isAdminError,
    isEmptyResponse,
    isTransportFailure,
    markEmptyResponse,
    markTransportFailure,
    postJson,
    toAdminError,
    useBundleVersions,
    useBundles,
    useCatalogEntries,
    useAdminErrorText,
    useDiscovery,
    useMarketingProjections,
    usePlanVersions,
    usePlans,
    usePromotions,
    useTenantSubscriptionBundles,
    httpStatusOf,
} from '../dist/index.js';

const EN = SA_MESSAGES.en.errors;
/** What the composables resolve without an i18n provider. */
const FALLBACK_ERRORS = SA_MESSAGES[DEFAULT_SA_LOCALE].errors;

function httpReturning({ status = 200, body = {}, unparseable = false } = {}) {
    const calls = [];
    const http = (url, init) => {
        calls.push({ url, init });
        return Promise.resolve({
            status,
            headers: { get: () => null },
            json: async () => {
                if (unparseable) throw new SyntaxError('Unexpected end of JSON input');
                return body;
            },
            text: async () => (unparseable ? '<html>502</html>' : JSON.stringify(body)),
        });
    };
    return { http, calls };
}

describe('AdminError', () => {
    test('defaults to status 0 — a request that never produced one', () => {
        const err = new AdminError();
        assert.equal(err.status, 0);
        assert.equal(err.name, 'AdminError');
        assert.ok(err instanceof Error);
    });

    test('the diagnostic message names the request, the status and the code', () => {
        const err = new AdminError({
            status: 403,
            code: 'FEATURE_NOT_INCLUDED',
            method: 'GET',
            url: '/api/v1/admin/tenants',
        });
        assert.equal(err.message, 'GET /api/v1/admin/tenants → HTTP 403 (FEATURE_NOT_INCLUDED)');
    });

    test('the diagnostic carries the detail when there is one', () => {
        const err = new AdminError({ status: 409, detail: 'Version already published' });
        assert.equal(err.message, 'HTTP 409: Version already published');
    });

    test('an explicit message overrides the derived one', () => {
        const err = new AdminError({ status: 500, message: 'custom' });
        assert.equal(err.message, 'custom');
    });

    test('cause is preserved', () => {
        const cause = new Error('root');
        assert.equal(new AdminError({ cause }).cause, cause);
    });
});

describe('isAdminError', () => {
    test('recognises an instance', () => {
        assert.equal(isAdminError(new AdminError({ status: 404 })), true);
    });

    test('rejects a plain error, a look-alike object, and nothing at all', () => {
        assert.equal(isAdminError(new Error('nope')), false);
        assert.equal(isAdminError({ status: 404, code: 'X' }), false);
        assert.equal(isAdminError(null), false);
        assert.equal(isAdminError(undefined), false);
        assert.equal(isAdminError('boom'), false);
    });
});

describe('isEmptyResponse', () => {
    test('recognises what a throw site marked, and nothing else', () => {
        // A predicate over whatever was caught, so it has to survive the
        // values a `catch` really produces — a thrown string, a thrown
        // nothing — not just the errors this package raises.
        assert.equal(isEmptyResponse(markEmptyResponse(new Error('no body'))), true);
        assert.equal(isEmptyResponse(new PlansApiError(0, null, 'Plans API responded')), false);
        assert.equal(isEmptyResponse(new Error('plain')), false);
        assert.equal(isEmptyResponse({ status: 0, emptyResponse: true }), false);
        assert.equal(isEmptyResponse(null), false);
        assert.equal(isEmptyResponse(undefined), false);
        assert.equal(isEmptyResponse('boom'), false);
    });

    test('the marker is not enumerable, so it does not leak into a log line', () => {
        const err = markEmptyResponse(new PlansApiError(0, null, 'Create returned no body'));
        assert.deepEqual(Object.keys(err), Object.keys(new PlansApiError(0, null, 'x')));
    });
});

describe('isTransportFailure', () => {
    test('recognises what a client marked, and nothing else', () => {
        assert.equal(isTransportFailure(markTransportFailure(new TypeError('fetch failed'))), true);
        // The class the guess used to key on, unmarked: a null dereference.
        assert.equal(isTransportFailure(new TypeError('Cannot read properties of null')), false);
        assert.equal(isTransportFailure(new Error('plain')), false);
        assert.equal(isTransportFailure({ status: 0 }), false);
        assert.equal(isTransportFailure(null), false);
        assert.equal(isTransportFailure('boom'), false);
    });

    test('marking a non-object is a no-op rather than a second failure', () => {
        // `markTransportFailure` sits inside a `catch`, and a client is free to
        // reject with a string. Throwing there would replace the failure with
        // one about the failure.
        assert.equal(markTransportFailure('down'), 'down');
        assert.equal(isTransportFailure('down'), false);
    });

    test('the marker is not enumerable, so it does not leak into a log line', () => {
        const err = markTransportFailure(new TypeError('Failed to fetch'));
        assert.deepEqual(Object.keys(err), Object.keys(new TypeError('Failed to fetch')));
    });
});

describe('toAdminError', () => {
    test('passes an AdminError through untouched', () => {
        const err = new AdminError({ status: 404 });
        assert.equal(toAdminError(err), err);
    });

    test('reads an axios rejection: status, code, body, url and method', () => {
        const err = toAdminError({
            message: 'Request failed with status code 403',
            config: { url: '/api/v1/admin/plans', method: 'patch' },
            response: {
                status: 403,
                data: { code: 'PLAN_LOCKED', message: 'Plan is locked' },
            },
        });
        assert.equal(err.status, 403);
        assert.equal(err.code, 'PLAN_LOCKED');
        assert.equal(err.url, '/api/v1/admin/plans');
        assert.equal(err.method, 'PATCH');
        assert.equal(err.detail, 'Plan is locked');
        assert.deepEqual(err.body, { code: 'PLAN_LOCKED', message: 'Plan is locked' });
    });

    test('a status-bearing error with an unreadable body has no detail at all', () => {
        const err = toAdminError({
            message: 'Request failed with status code 500',
            response: { status: 500, data: '' },
        });
        assert.equal(err.status, 500);
        assert.equal(err.detail, undefined);
        assert.equal(adminErrorMessage(err, EN), EN.server);
    });

    test('joins a NestJS ValidationPipe message array instead of stringifying it', () => {
        const err = toAdminError({
            response: {
                status: 400,
                data: {
                    statusCode: 400,
                    error: 'Bad Request',
                    message: ['email must be an email', 'password is too short'],
                },
            },
        });
        assert.equal(err.detail, 'email must be an email, password is too short');
        assert.equal(err.status, 400);
    });

    test('reads one of the package’s own API errors, which carry status and body', () => {
        const err = toAdminError(
            new BundlesApiError(422, { code: 'STRICT_MODE_VIOLATIONS' }, 'Bundles API said no'),
        );
        assert.equal(err.status, 422);
        assert.equal(err.code, 'STRICT_MODE_VIOLATIONS');
        // The class's own message is a diagnostic, so it stays off `detail`.
        assert.equal(err.detail, undefined);
        assert.equal(err.message, 'Bundles API said no');
    });

    test('an answer that was empty is not a connection problem', () => {
        // The sentinel a mutation throws when a 2xx carried no body. Both
        // cases have no HTTP status to report, so both were `status: 0` and
        // both were told to check the connection. They need opposite words:
        // this one may already have happened.
        //
        // `markEmptyResponse` is how the throw site says which it is — see
        // the suite at the bottom of this file for the same case driven
        // through the composable that really raises it.
        const err = toAdminError(
            markEmptyResponse(new PlansApiError(0, null, 'Create returned no body')),
        );
        assert.equal(err.emptyResponse, true);
        assert.equal(adminErrorMessage(err, EN), EN.emptyResponse);
        assert.notEqual(EN.emptyResponse, EN.network);
        // The diagnostic is still on `message`, for the log.
        assert.equal(err.message, 'Create returned no body');
    });

    test('a consumer client rejecting with status 0 is not an empty response', () => {
        // A custom `HttpClient` may reject with a transport error that happens
        // to carry `status: 0`. Inferring from the number alone told that
        // operator the change might have been applied, for a request that
        // never left.
        const err = toAdminError({ status: 0, message: 'Network Error' });
        assert.equal(err.emptyResponse, false);
        // Its own wording survives — the platform does not overrule a message
        // a consumer's client chose. What it must not do is claim the server
        // answered and the change may have landed.
        assert.equal(adminErrorMessage(err, EN), 'Network Error');
        assert.notEqual(adminErrorMessage(err, EN), EN.emptyResponse);
    });

    test('a manifest 304 that survives to be thrown is a diagnostic like any other', () => {
        // The brand says "this message is a diagnostic", and it says it per
        // class — which holds only while no throw site of such a class writes
        // something a person is meant to act on. One did:
        // `ManifestLoadError(304, '… call clearCache() and reload')` was an
        // instruction, addressed to whoever was looking at the admin screen,
        // who has neither a console nor a loader handle. `ManifestLoader` now
        // performs that recovery itself (see `manifest-loader.test.js`), so
        // the 304 that still reaches here is a server that answered one to an
        // unconditional request — nothing an operator can do, and the catalog
        // is the right voice for it.
        const err = toAdminError(
            new ManifestLoadError(304, 'Manifest endpoint answered HTTP 304 unconditionally'),
        );
        assert.equal(err.detail, undefined);
        assert.equal(err.message, 'Manifest endpoint answered HTTP 304 unconditionally');
        assert.equal(adminErrorMessage(err, EN), 'The request failed (HTTP 304).');
    });

    test('a real HTTP failure is not an empty response', () => {
        const err = toAdminError(new PlansApiError(403, {}, 'Plans API responded with HTTP 403'));
        assert.equal(err.emptyResponse, false);
        assert.equal(adminErrorMessage(err, EN), EN.forbidden);
    });

    test('a declared transport failure keeps its diagnostic off detail, so the catalog answers', () => {
        // `fetch` rejects with a TypeError whose text is the browser's, in
        // English, whatever the UI speaks. As `detail` it would out-rank
        // `msgs.network` — the one sentence that tells the operator what to do.
        // Which TypeErrors those are is declared by the client, not guessed
        // from the class; see the suite below for the case the guess got wrong.
        const err = toAdminError(markTransportFailure(new TypeError('Failed to fetch')));
        assert.equal(err.status, 0);
        assert.equal(err.detail, undefined);
        assert.equal(err.transportFailure, true);
        assert.equal(err.emptyResponse, false, 'nothing was answered at all');
        assert.equal(err.message, 'Failed to fetch');
        assert.ok(err.cause instanceof TypeError);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('an axios failure with no response is transport too', () => {
        // Read from the shape rather than from a brand, and deliberately: a
        // library cannot be asked to mark itself. What is read is axios's own
        // statement — `isAxiosError` plus a `request` and no `response`, the
        // form measured out of axios 1.18.1 in `http-adapters.test.js` and
        // documented in its README under "Handling errors".
        const err = toAdminError(
            Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), {
                isAxiosError: true,
                code: 'ECONNREFUSED',
                config: { url: '/x', method: 'get' },
                request: {},
            }),
        );
        assert.equal(err.status, 0);
        assert.equal(err.detail, undefined);
        assert.equal(err.transportFailure, true);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('but an interceptor’s own error is not, however much of axios it carries', () => {
        // The reading this replaces was `config` and no `response`. `config` is
        // echoed on every axios rejection, the answered ones included, so an
        // interceptor that handled a 401 and rejected with its own words lost
        // them to the connection sentence — for a request the server answered.
        // Two rounds of review asked for opposite behaviour here and the shape
        // decided neither; axios's own brand does.
        for (const [label, extra] of [
            ['bare', {}],
            ['config copied across', { config: { url: '/x', method: 'get' } }],
            ['config and request copied across', { config: { url: '/x' }, request: {} }],
        ]) {
            const err = toAdminError(Object.assign(new Error('session expired'), extra));
            assert.equal(err.transportFailure, false, label);
            assert.equal(err.detail, 'session expired', label);
            assert.equal(adminErrorMessage(err, EN), 'session expired', label);
        }
    });

    test('but an error from app code keeps its message — that IS what was said', () => {
        const err = toAdminError(new Error('Plan is locked'));
        assert.equal(err.status, 0);
        assert.equal(err.detail, 'Plan is locked');
        assert.equal(adminErrorMessage(err, EN), 'Plan is locked');
    });

    test('wraps a thrown string', () => {
        const err = toAdminError('boom');
        assert.equal(err.status, 0);
        assert.equal(err.detail, 'boom');
    });

    test('survives a thrown nothing', () => {
        for (const value of [null, undefined, 42, {}]) {
            const err = toAdminError(value);
            assert.equal(err.status, 0);
            assert.equal(err.detail, undefined);
        }
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a refusal the platform knows by its code', () => {
    const DE = SA_MESSAGES.de.errors;
    const refusal = (body, init = {}) =>
        new AdminError({
            status: 409,
            code: 'SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED',
            body,
            detail: 'Invoice AHP-2026-000124 is cancelled only once its document is archived.',
            ...init,
        });
    const ARCHIVED = {
        code: 'SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED',
        message: 'Invoice AHP-2026-000124 is cancelled only once its document is archived.',
        params: { number: 'AHP-2026-000124' },
    };

    test('reads in the interface’s language with its values, not in the server’s', () => {
        assert.equal(
            adminErrorMessage(refusal(ARCHIVED), DE),
            'Die Rechnung AHP-2026-000124 kann erst storniert werden, wenn ihr Dokument archiviert ist.',
        );
    });

    test('reads in English where the interface is English', () => {
        assert.equal(
            adminErrorMessage(refusal(ARCHIVED), EN),
            'Invoice AHP-2026-000124 is cancelled only once its document is archived.',
        );
    });

    test('is worded by the code the error carries where its body names none', () => {
        assert.equal(
            adminErrorMessage(refusal({ params: ARCHIVED.params }), DE),
            'Die Rechnung AHP-2026-000124 kann erst storniert werden, wenn ihr Dokument archiviert ist.',
        );
    });

    // @requirement SC-LANG-004 — A missing translation is never an empty line
    test('missing a value its sentence names, reads as the failing side said it, never with a hole', () => {
        assert.equal(
            adminErrorMessage(refusal({ code: ARCHIVED.code, message: ARCHIVED.message }), DE),
            'Invoice AHP-2026-000124 is cancelled only once its document is archived.',
        );
    });

    test('of a code named like an inherited property reads as the failing side said it', () => {
        assert.equal(
            adminErrorMessage(
                refusal(
                    { code: 'constructor', message: 'Not allowed here.' },
                    { code: 'constructor', detail: 'Not allowed here.' },
                ),
                DE,
            ),
            'Not allowed here.',
        );
    });

    test('of a code the platform does not know reads as the failing side said it', () => {
        assert.equal(
            adminErrorMessage(
                refusal(
                    { code: 'NOTES_QUOTA_REACHED', message: 'Quota reached.' },
                    { code: 'NOTES_QUOTA_REACHED', detail: 'Quota reached.' },
                ),
                DE,
            ),
            'Quota reached.',
        );
    });
});

// @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
describe('a refusal that names a day', () => {
    const DE = SA_MESSAGES.de.errors;
    const CLOSED = {
        code: 'SUBSCRIBER_RECONCILIATION_CASE_CLOSED',
        message:
            'The case case-1 was closed on 2026-07-01; its note stands, and nothing was recorded.',
        params: { caseId: 'case-1', closedAt: '2026-07-01' },
        dayParams: ['closedAt'],
    };
    const refusal = (body) =>
        new AdminError({ status: 409, code: body.code, body, detail: body.message });

    test('writes the day the platform named as the interface writes days', () => {
        assert.equal(
            adminErrorMessage(refusal(CLOSED), DE, 'de-DE'),
            'Der Fall case-1 wurde am 01.07.2026 geschlossen; seine Notiz bleibt, und nichts wurde erfasst.',
        );
    });

    test('and only the values it names as days', () => {
        const unnamed = { ...CLOSED, params: { caseId: '2026-12-24', closedAt: '2026-07-01' } };
        assert.match(adminErrorMessage(refusal(unnamed), DE, 'de-DE'), /Der Fall 2026-12-24 wurde/);
    });

    test('and leaves a refusal that names none as it came', () => {
        const older = { code: CLOSED.code, message: CLOSED.message, params: CLOSED.params };
        assert.match(adminErrorMessage(refusal(older), DE, 'de-DE'), /am 2026-07-01 geschlossen/);
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a refusal that names a word of the platform', () => {
    const refusal = (code, message, params) =>
        new AdminError({ status: 422, code, body: { code, message, params }, detail: message });
    const NOT_PRICED = [
        'BUNDLE_VERSION_NOT_PRICED_FOR_PLAN',
        'no monthly price resolves',
        { planKey: 'PRO', billingCycle: 'MONTHLY' },
    ];
    const NOT_ALLOWED = [
        'DISCOVERY_STATUS_TRANSITION_INVALID',
        "Transition 'pending' → 'outdated' is not allowed",
        { from: 'pending', to: 'outdated' },
    ];

    const QUOTED = { de: (word) => `„${word}“`, en: (word) => `'${word}'` };

    for (const locale of ['de', 'en']) {
        const { errors, discovery, marketing } = SA_MESSAGES[locale];
        const quoted = QUOTED[locale];
        const wording = errorWordingOf(SA_MESSAGES[locale]);

        test(`says a billing cycle in words (${locale})`, () => {
            const said = adminErrorMessage(refusal(...NOT_PRICED), errors, locale);
            assert.ok(said.includes(`(${errors.values.billingCycle.MONTHLY})`), said);
            assert.ok(!said.includes('MONTHLY'), said);
        });

        test(`says a state as the page of the features says it (${locale})`, () => {
            const said = adminErrorMessage(refusal(...NOT_ALLOWED), wording, locale);
            assert.ok(said.includes(quoted(discovery.statusLabels.pending)), said);
            assert.ok(said.includes(quoted(discovery.statusLabels.outdated)), said);
        });

        for (const [type, label] of [
            ['percent', marketing.promotionsTab.typePercent],
            ['amount', marketing.promotionsTab.typeAmount],
            ['intro', marketing.promotionsTab.typeIntro],
            ['freeMonths', marketing.promotionsTab.typeFreeMonths],
        ]) {
            test(`says the promotion type ${type} as the choice of it says it (${locale})`, () => {
                const refused = refusal('PROMOTION_VALUE_INVALID', 'not one its type takes', {
                    type,
                });
                const said = adminErrorMessage(refused, wording, locale);
                assert.ok(said.includes(quoted(label)), said);
            });
        }
    }

    for (const [locale, intlLocale, from, until] of [
        ['de', 'de-DE', 'Januar 2026', 'März 2027'],
        ['en', 'en-GB', 'January 2026', 'March 2027'],
    ]) {
        const { errors } = SA_MESSAGES[locale];
        const tooLong = (params) =>
            adminErrorMessage(
                refusal('SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG', 'too long', {
                    from: '2026-01',
                    until: '2027-03',
                    months: 15,
                    max: 12,
                    ...params,
                }),
                errors,
                intlLocale,
            );

        test(`says a month in words (${locale})`, () => {
            const said = tooLong({});
            assert.ok(said.includes(from) && said.includes(until), said);
            assert.ok(!said.includes('2026-01') && !said.includes('2027-03'), said);
        });

        test(`and leaves what is no month as it came (${locale})`, () => {
            for (const typed of ['2026-13', '2026-7', '']) {
                const said = tooLong({ from: typed });
                assert.ok(said.includes(typed) && said.includes(until), said);
                assert.ok(!said.includes('Invalid Date'), said);
            }
        });
    }

    test('says a state and a type in the words an application chose for the pages that show them', () => {
        const overrides = {
            de: {
                discovery: { statusLabels: { pending: 'Offen', outdated: 'Veraltet' } },
                marketing: { promotionsTab: { typeFreeMonths: 'Monate geschenkt' } },
            },
        };
        const app = createApp({ render: () => null });
        const i18n = createSuperAdminI18n({ locale: 'de', persist: false, overrides });
        app.provide(SUPER_ADMIN_I18N_KEY, i18n);
        const errorText = app.runWithContext(() => useAdminErrorText());

        assert.match(errorText(refusal(...NOT_ALLOWED)), /„Offen“ nach „Veraltet“/);
        const refused = refusal('PROMOTION_VALUE_INVALID', 'no', { type: 'freeMonths' });
        assert.match(errorText(refused), /„Monate geschenkt“/);
    });

    test('says it in the words an application chose for itself', () => {
        const errors = {
            ...EN,
            values: { ...EN.values, billingCycle: { MONTHLY: 'every month', YEARLY: 'yearly' } },
        };
        assert.match(adminErrorMessage(refusal(...NOT_PRICED), errors, 'en'), /\(every month\)/);
    });

    test('repeats a word nobody named, and a key the administration knows by its key', () => {
        const [code, message] = NOT_PRICED;
        const weekly = refusal(code, message, { planKey: 'PRO', billingCycle: 'WEEKLY' });
        const said = adminErrorMessage(weekly, EN, 'en');
        assert.match(said, /“PRO”/);
        assert.match(said, /\(WEEKLY\)/);
    });

    for (const [what, params] of [
        ['the value is missing', { planKey: 'PRO' }],
        ['the refusal carries no values', undefined],
    ]) {
        test(`reads as the failing side said it where ${what}`, () => {
            const [code, message] = NOT_PRICED;
            assert.equal(adminErrorMessage(refusal(code, message, params), EN, 'en'), message);
        });
    }
});

// @requirement SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money
describe('a refusal that names an amount', () => {
    const { de: DE, en: EN } = { de: SA_MESSAGES.de.errors, en: SA_MESSAGES.en.errors };
    const WRITTEN_OFF = {
        code: 'SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF',
        message:
            'Of invoice R-2026-00412, 59.50 EUR is written off (2026-03-20). An invoice written off is not cancelled.',
        params: { number: 'R-2026-00412', amount: 59.5, currency: 'EUR', day: '2026-03-20' },
        dayParams: ['day'],
        moneyParams: ['amount'],
    };
    const refusal = (body) =>
        new AdminError({ status: 409, code: body.code, body, detail: body.message });
    // `Intl` separates amount and sign by a no-break space.
    const spaced = (text) => text.replace(/\u00a0/g, ' ');

    test('writes the amount as the interface writes money, in the currency the refusal names', () => {
        assert.equal(
            spaced(adminErrorMessage(refusal(WRITTEN_OFF), DE, 'de-DE')),
            'Von der Rechnung R-2026-00412 sind 59,50 € ausgebucht (20.03.2026). Eine ausgebuchte Rechnung wird nicht storniert.',
        );
        assert.match(
            adminErrorMessage(refusal(WRITTEN_OFF), EN, 'en-GB'),
            /^Of invoice R-2026-00412, €59\.50 is written off \(20\/03\/2026\)\./,
        );
    });

    test('with the days and the name beside it, as either language writes them', () => {
        const tooHigh = {
            code: 'FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE',
            message: 'the server’s sentence',
            params: { key: 'PRO', billingCycle: 'MONTHLY', price: 1234.5, currency: 'EUR' },
            moneyParams: ['price'],
        };
        const runsOn = {
            code: 'BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE',
            message: 'the server’s sentence',
            params: { bundleName: 'Archiv „Plus“', lastDay: '2026-11-30', until: '2026-12-01' },
            dayParams: ['lastDay', 'until'],
        };
        const said = (body, sentences, intlLocale) =>
            spaced(adminErrorMessage(refusal(body), sentences, intlLocale));

        assert.equal(
            said(tooHigh, DE, 'de-DE'),
            'Die Minderung für PRO (monatlich abgerechnet) ist höher als der niedrigste Preis, den sie mindert: 1.234,50 €.',
        );
        assert.equal(
            said(tooHigh, EN, 'en-GB'),
            'The reduction for PRO billed monthly is more than the lowest price it reduces, €1,234.50.',
        );
        assert.match(
            said(runsOn, DE, 'de-DE'),
            /^Archiv „Plus“ wird jährlich abgerechnet und läuft frühestens bis 30\.11\.2026\. .* Ist Archiv „Plus“ gekündigt, können Sie zum 01\.12\.2026 oder später wechseln\./,
        );
        assert.match(
            said(runsOn, EN, 'en-GB'),
            /^Archiv „Plus“ is billed yearly and runs until 30\/11\/2026 .* on or after 01\/12\/2026 goes through/,
        );
    });

    test('in the currency the refusal names, not the interface’s', () => {
        const inFrancs = { ...WRITTEN_OFF, params: { ...WRITTEN_OFF.params, currency: 'CHF' } };
        assert.match(
            spaced(adminErrorMessage(refusal(inFrancs), DE, 'de-DE')),
            /sind 59,50 CHF ausgebucht/,
        );
    });

    test('and only the values it names as amounts', () => {
        const unnamed = { ...WRITTEN_OFF, moneyParams: [] };
        assert.match(adminErrorMessage(refusal(unnamed), DE, 'de-DE'), /sind 59\.5 ausgebucht/);
    });

    test('and leaves an amount as it came where the refusal names no currency', () => {
        const { number, amount, day } = WRITTEN_OFF.params;
        const older = { ...WRITTEN_OFF, params: { number, amount, day } };
        assert.match(adminErrorMessage(refusal(older), DE, 'de-DE'), /sind 59\.5 ausgebucht/);
    });
});

describe('a transport failure is declared by the client, not read off the class', () => {
    // `err instanceof TypeError` stood in for "the request failed in transit"
    // and was the third guess in this file to be wrong about a fact nothing in
    // the error carries. `TypeError` is also every ordinary null or undefined
    // dereference, so a bug in page code was reported to the operator as a
    // connection problem — sending them after their router for a defect in the
    // software.

    test('a null dereference is not a connection problem', () => {
        let caught;
        try {
            const rows = null;
            rows.map((row) => row);
        } catch (err) {
            caught = err;
        }
        assert.ok(caught instanceof TypeError);

        const err = toAdminError(caught);
        assert.equal(err.transportFailure, false);
        assert.notEqual(adminErrorMessage(err, EN), EN.network);
        // Nor is the engine's text something to put on an admin screen: it is
        // a stack-trace line. It stays on `message`, where a log reads it.
        assert.equal(err.detail, undefined);
        assert.match(err.message, /Cannot read properties of null/);
        assert.equal(adminErrorMessage(err, EN), EN.unexpected);
    });

    test('a real fetch failure still says "check your connection"', async () => {
        // Through the client the package ships, against a port nothing listens
        // on: `fetch` rejects with `TypeError: fetch failed`, which IS a
        // transport failure — the case the guess got right and that has to keep
        // working now that the answer comes from a brand instead.
        const err = await getJson(defaultHttpClient(), 'http://127.0.0.1:1/nothing-here').then(
            () => null,
            (e) => e,
        );
        assert.ok(err instanceof TypeError, `expected a fetch TypeError, got ${err}`);
        assert.equal(isTransportFailure(err), true, 'the client marks what it could not send');
        assert.equal(toAdminError(err).transportFailure, true);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('a malformed URL is a transport failure too, not an unknown one', async () => {
        const err = await getJson(defaultHttpClient(), 'not a url').then(
            () => null,
            (e) => e,
        );
        assert.ok(err instanceof TypeError);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('the client passes a response through untouched', async () => {
        // The marking sits in a `catch`; a resolved request must not notice it.
        const calls = [];
        const original = globalThis.fetch;
        globalThis.fetch = async (url, init) => {
            calls.push({ url, init });
            return { status: 200, headers: { get: () => null }, json: async () => ({ ok: true }) };
        };
        try {
            assert.deepEqual(await getJson(defaultHttpClient(), '/x'), { ok: true });
            assert.equal(calls.length, 1);
        } finally {
            globalThis.fetch = original;
        }
    });
});

describe('toAdminError and consumer errors', () => {
    test('a consumer error carrying a status keeps its message', () => {
        // `Object.assign(new Error('Quota exhausted'), { status: 429 })` from an
        // injected HttpClient says something the operator needs. Only this
        // package's own classes carry diagnostics there, and they are branded —
        // shape alone could not tell the two apart, and two attempts to guess
        // (a zero status, then a class-name suffix) each caught consumer errors.
        const err = toAdminError(Object.assign(new Error('Quota exhausted'), { status: 429 }));
        assert.equal(err.status, 429);
        assert.equal(err.detail, 'Quota exhausted');
        assert.equal(adminErrorMessage(err, EN), 'Quota exhausted');
    });

    test('a consumer error merely NAMED like ours is still a consumer error', () => {
        class MyApiError extends Error {
            constructor(message) {
                super(message);
                this.name = 'MyApiError';
                this.status = 0;
            }
        }
        const err = toAdminError(new MyApiError('Network Error'));
        assert.equal(err.emptyResponse, false);
    });
});

describe('emptyResponse is read off the throw site, not off the class', () => {
    // The cases below run the real throw sites rather than hand-built errors,
    // because the defect they cover was invisible to a hand-built one: every
    // fixture that asserted "status 0 is not an empty response" used an error
    // this package had not raised, and the branded classes were only ever
    // constructed at their sentinel sites. A class raised at both kinds of
    // site is exactly the state no fixture rendered.

    /**
     * An `HttpClient` that reports a transport failure by RESOLVING with
     * `status: 0` instead of rejecting. `HttpClient` is a bare function type
     * whose doc invites an axios wrapper, and that is what XHR and axios do —
     * `status === 0` for a network error, a CORS rejection or an abort.
     */
    const resolvesZero = () =>
        Promise.resolve({
            status: 0,
            headers: { get: () => null },
            json: async () => null,
            text: async () => '',
        });

    /** Composable options for such a client, plus whatever the seam requires. */
    const withZero = (extra) => ({ adminEndpoint: '/api/admin', http: resolvesZero, ...extra });

    test('a mutation the server answered without a body is an empty response', async () => {
        // 204 to a POST that has to return the created row: the call reached
        // the server, the server accepted it, and the row is missing. The
        // change may well have been applied — that is what the wording says.
        const { add } = useTenantSubscriptionBundles({
            billingEndpoint: '/api/v1',
            http: httpReturning({ status: 204 }).http,
        });
        const err = await add({ bundleVersionId: 'bv-1' }).then(
            () => null,
            (e) => e,
        );
        assert.ok(err, 'add() must reject when the body is missing');
        assert.equal(toAdminError(err).emptyResponse, true);
        assert.equal(adminErrorMessage(err, EN), EN.emptyResponse);
    });

    test('a boot GET a client resolved as status 0 never reached the server', async () => {
        // `BootLoader.load()` is a read-only GET behind `status !== 200`, so
        // the zero goes straight into a branded error. Inferring the sentinel
        // from `status === 0 && isPlatformError(err)` told the operator of a
        // pre-login boot failure to go check whether a change had been
        // applied — for a request that never left the machine, on a screen
        // that changes nothing.
        const err = await new BootLoader({ endpoint: '/api/admin/boot', http: resolvesZero })
            .load()
            .then(
                () => null,
                (e) => e,
            );
        assert.ok(err instanceof Error);
        assert.equal(err.status, 0);
        assert.equal(toAdminError(err).emptyResponse, false);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('a manifest GET a client resolved as status 0 never reached the server', async () => {
        // `ManifestLoader.acceptFresh` has the same `status !== 200` shape.
        const err = await new ManifestLoader({
            endpoint: '/api/admin/manifest',
            http: resolvesZero,
            storage: { get: () => null, set: () => {}, remove: () => {} },
        })
            .load()
            .then(
                () => null,
                (e) => e,
            );
        assert.ok(err instanceof Error);
        assert.equal(toAdminError(err).emptyResponse, false);
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('nor did a mutation a client resolved as status 0 — on any of the surfaces', async () => {
        // The loaders were fixed one round earlier; the mutation sentinels were
        // not, and they are the half that matters most. Every one of them read
        // `if (!created)` — true both when the server answered without a body
        // and when the client never got an answer at all — and then said "the
        // change may have been applied" about a POST that never left the
        // machine.
        //
        // Driven through the real composables, one per JSON seam in the
        // package, because a hand-built error cannot show this: the sentinel is
        // only wrong in the presence of the fall-through above it.
        const app = createApp({});
        const seams = [
            ['usePlans.create', () => usePlans(withZero({})).create({})],
            [
                'usePlanVersions.createDraft',
                () => usePlanVersions(withZero({ planId: 'pv' })).createDraft({}),
            ],
            ['useBundles.create', () => useBundles(withZero({})).create({})],
            [
                'useBundleVersions.createDraft',
                () => useBundleVersions(withZero({ bundleId: 'b' })).createDraft({}),
            ],
            [
                'useCatalogEntries.reviewFeature',
                () => useCatalogEntries(withZero({})).reviewFeature('f', {}),
            ],
            ['usePromotions.create', () => usePromotions(withZero({})).create({})],
            [
                'useMarketingProjections.create',
                () => useMarketingProjections(withZero({ filter: {} })).create({}),
            ],
            [
                'useTenantSubscriptionBundles.add',
                () =>
                    useTenantSubscriptionBundles({
                        billingEndpoint: '/api/v1',
                        http: resolvesZero,
                    }).add({ bundleVersionId: 'bv-1' }),
            ],
        ];

        for (const [name, mutate] of seams) {
            const err = await app.runWithContext(mutate).then(
                () => null,
                (e) => e,
            );
            assert.ok(err instanceof Error, `${name} must reject`);
            const admin = toAdminError(err);
            assert.equal(admin.emptyResponse, false, `${name}: nothing was answered at all`);
            assert.equal(admin.transportFailure, true, `${name}: the request did not go out`);
            assert.equal(adminErrorMessage(err, EN), EN.network, name);
        }
    });

    test('a discovery load a client resolved as status 0 never reached the server', async () => {
        // `useDiscovery` captures the error into a ref instead of rejecting,
        // and that ref is what a page renders — so this is the shape a
        // consumer actually hands to `adminErrorMessage`. `runWithContext`
        // gives its `inject()` an app to resolve against, the way a mount
        // would; without one Vue warns and the catalog silently falls back.
        const discovery = createApp({}).runWithContext(() =>
            useDiscovery({ endpoint: '/api/admin/discovery', http: resolvesZero }),
        );
        await discovery.load();
        const err = discovery.error.value;
        assert.ok(err instanceof Error);
        assert.equal(err.status, 0);
        assert.equal(toAdminError(err).emptyResponse, false);
        assert.equal(adminErrorMessage(err, FALLBACK_ERRORS), FALLBACK_ERRORS.network);
    });
});

describe('toAdminError and rejections that are not Errors', () => {
    test('a plain object keeps the message it carries', () => {
        // The same information reaches the operator either way: a client that
        // rejects with `{ code, message }` says as much as one that attaches a
        // status to an Error, and the status-bearing branch already shows it.
        const err = toAdminError({ code: 'QUOTA', message: 'Quota exhausted' });
        assert.equal(err.detail, 'Quota exhausted');
        assert.equal(err.code, 'QUOTA');
        assert.equal(adminErrorMessage(err, EN), 'Quota exhausted');
    });

    test('an Error from another realm is such an object', () => {
        // `instanceof` is per realm, so this misses the branch above. Its
        // message is still the failing side's words.
        const foreign = vm.runInNewContext("new Error('Plan is locked')");
        assert.equal(foreign instanceof Error, false);
        assert.equal(adminErrorMessage(toAdminError(foreign), EN), 'Plan is locked');
    });

    test('an object with nothing readable falls through to the generic wording', () => {
        assert.equal(adminErrorMessage(toAdminError({}), EN), EN.unexpected);
        assert.equal(adminErrorMessage(toAdminError(null), EN), EN.unexpected);
    });

    test('a non-string message is not a message', () => {
        assert.equal(toAdminError({ message: { nested: true } }).detail, undefined);
    });
});

describe('adminErrorMessage', () => {
    test('what the failing side said outranks anything the platform could guess', () => {
        const err = new AdminError({ status: 403, detail: 'Plan is locked' });
        assert.equal(adminErrorMessage(err, EN), 'Plan is locked');
    });

    test('maps the statuses that have their own wording', () => {
        const cases = [
            [400, EN.validation],
            [401, EN.unauthorized],
            [403, EN.forbidden],
            [404, EN.notFound],
            [409, EN.conflict],
            [422, EN.validation],
            [429, EN.rateLimited],
            [500, EN.server],
            [503, EN.server],
        ];
        for (const [status, expected] of cases) {
            assert.equal(
                adminErrorMessage(new AdminError({ status }), EN),
                expected,
                `HTTP ${status}`,
            );
        }
    });

    test('any other status falls through to the generic template, with the number in it', () => {
        assert.equal(
            adminErrorMessage(new AdminError({ status: 418 }), EN),
            'The request failed (HTTP 418).',
        );
    });

    test('a failure nothing knows anything about says so, rather than blaming the network', () => {
        // No text, no status, and no seam that declared what happened. "Check
        // your connection" used to be the answer here and it was a guess — the
        // one that made a null dereference look like a router problem. The
        // three sentences for a statusless failure are now reached only on
        // purpose: `network` when a client marked the request as unsent,
        // `emptyResponse` when a throw site marked the body as missing, and
        // this one when neither did.
        assert.equal(adminErrorMessage(new AdminError(), EN), EN.unexpected);
        assert.equal(adminErrorMessage(null, EN), EN.unexpected);
        assert.notEqual(EN.unexpected, EN.network);
        assert.notEqual(EN.unexpected, EN.emptyResponse);
    });

    test('a seam that declares the request never went out gets the network wording', () => {
        const err = new AdminError({ transportFailure: true });
        assert.equal(adminErrorMessage(err, EN), EN.network);
    });

    test('converts before formatting, so an axios rejection needs no pre-processing', () => {
        const message = adminErrorMessage({ response: { status: 404, data: {} } }, EN);
        assert.equal(message, EN.notFound);
    });

    test('German is a complete alternative, not a fallback to English', () => {
        const de = SA_MESSAGES.de.errors;
        assert.equal(adminErrorMessage(new AdminError({ status: 401 }), de), de.unauthorized);
        assert.notEqual(de.unauthorized, EN.unauthorized);
    });
});

describe('HttpJsonError is AdminError', () => {
    test('the two names are one class, so an existing instanceof check keeps working', () => {
        assert.equal(HttpJsonError, AdminError);
        assert.ok(new AdminError({ status: 404 }) instanceof HttpJsonError);
    });
});

describe('getJson / postJson raise AdminError', () => {
    test('a non-2xx carries status, code, detail, url and method', async () => {
        const { http } = httpReturning({
            status: 409,
            body: { code: 'SETUP_ALREADY_DONE', message: 'A SuperAdmin already exists' },
        });
        await assert.rejects(getJson(http, '/api/v1/admin/setup'), (err) => {
            assert.ok(isAdminError(err));
            assert.equal(err.status, 409);
            assert.equal(err.code, 'SETUP_ALREADY_DONE');
            assert.equal(err.detail, 'A SuperAdmin already exists');
            assert.equal(err.url, '/api/v1/admin/setup');
            assert.equal(err.method, 'GET');
            return true;
        });
    });

    test('postJson reports its own method', async () => {
        const { http, calls } = httpReturning({ status: 400, body: { message: 'bad' } });
        await assert.rejects(postJson(http, '/api/v1/admin/setup', { a: 1 }), (err) => {
            assert.equal(err.method, 'POST');
            return true;
        });
        assert.equal(calls[0].init.body, JSON.stringify({ a: 1 }));
    });

    test('an error body that is not JSON does not become a second failure', async () => {
        const { http } = httpReturning({ status: 502, unparseable: true });
        await assert.rejects(getJson(http, '/x'), (err) => {
            assert.equal(err.status, 502);
            assert.equal(err.code, undefined);
            assert.equal(err.body, undefined);
            return true;
        });
    });

    test('a validation rejection keeps its constraints — the array is joined here too', async () => {
        // The two paths that build an AdminError read the body the same way.
        // They did not for one release: this one accepted only a string, so a
        // ValidationPipe rejection arrived with no detail at all and the
        // operator saw the generic fallback instead of what was wrong.
        const { http } = httpReturning({
            status: 400,
            body: {
                statusCode: 400,
                error: 'Bad Request',
                message: ['email must be an email', 'password is too short'],
            },
        });
        await assert.rejects(postJson(http, '/api/v1/admin/setup', {}), (err) => {
            assert.equal(err.detail, 'email must be an email, password is too short');
            assert.equal(
                adminErrorMessage(err, FALLBACK_ERRORS),
                'email must be an email, password is too short',
            );
            return true;
        });
    });

    test('a 2xx still returns the parsed body', async () => {
        const { http } = httpReturning({ status: 200, body: { ok: true } });
        assert.deepEqual(await getJson(http, '/x'), { ok: true });
    });
});

describe('httpStatusOf reads the status whichever shape carries it', () => {
    test('an AdminError carries it at `status`', () => {
        assert.equal(httpStatusOf(new AdminError({ message: 'no', status: 401 })), 401);
    });

    test('an axios rejection carries it at `response.status`', () => {
        assert.equal(httpStatusOf({ response: { status: 403 } }), 403);
    });

    test('anything else has none', () => {
        assert.equal(httpStatusOf(new Error('plain')), undefined);
        assert.equal(httpStatusOf(null), undefined);
        assert.equal(httpStatusOf({ response: { status: 'teapot' } }), undefined);
    });
});
