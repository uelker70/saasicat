import {
    resolveErrorMessage,
    SUBSCRIBER_ERROR_CODES,
    TAX_ERROR_CODES,
    writeDayParams,
    writeMoneyParams,
    writeValueParams,
    type MoneyWriter,
    type RefusalValueNames,
    type ResolvableErrorBody,
} from '@saasicat/core';
import { toAdminError, type PlanChangePreviewIssueShape } from '@saasicat/ui-vue';

import { writeDay } from './day-as-instant.js';
import { messageText } from './message-parts.js';
import {
    billingFieldNamed,
    type BillingContactLabelsI18n,
} from './tenant-billing-section/billing-contact-labels.js';

/** What a reader knows a plan, a quota and a feature by, from the key. */
export interface IssueNames {
    plan?: (key: string) => string;
    quota?: (key: string) => string;
    feature?: (key: string) => string;
}

/**
 * The strings a refusal or a blocker is said in: the catalogue keyed by code,
 * and the tenant's own sentences for the two reasons only the tenant's billing
 * details can remove — said as the billing details card says them, its fields
 * by the card's names, where the catalogue's sentence is the operator's.
 */
export interface IssueSentenceI18n extends BillingContactLabelsI18n {
    /** Keyed by error code; see `TenantPlanSectionI18n.issueMessages`. */
    issueMessages: Partial<Record<string, string>>;
    /**
     * What the values of a refusal are called that are a word of the
     * platform's own, such as a billing cycle or the reason a promo code does
     * not apply. A sentence repeats the word itself without them.
     */
    issueValues?: RefusalValueNames;
    /**
     * What the application calls a plan, a quota and a feature, by their keys.
     * Each view that says a refusal fills in what it already shows
     * (`withIssueNames`); a sentence repeats the key where a name is missing.
     */
    issueNames?: IssueNames;
    /** The heading of the billing details card, where the missing fields are added. */
    billingDetailsTitle: string;
    /**
     * In place of `SUBSCRIBER_IDENTITY_INCOMPLETE`: `{fields}` are the card's
     * labels of the empty address fields, `{section}` the card's heading.
     */
    billingAddressIncomplete: string;
    /** `{reason}` is the tax adapter's own sentence; also in place of `TAX_TREATMENT_NOT_SUPPORTED`. */
    billingDetailsTaxRefusal: string;
    /**
     * Around the reason a plan chosen, or a return, was refused with, where that
     * reason is about the change scheduled before it (`scheduledChange`):
     * `{plan}` is the plan that change leads to, `{reason}` the refusal's sentence.
     */
    scheduledChangeNotMade: string;
    /**
     * A request that failed without a reason anybody worded: the server did
     * not answer, or answered with something other than a coded refusal.
     */
    requestFailed: string;
}

/**
 * The coded body a refused request carried, where it carried one — with the
 * fields a refusal brings beside its code, such as the offer or the preview as
 * they stand now.
 */
export function refusalOf(err: unknown): (ResolvableErrorBody & Record<string, unknown>) | null {
    const body = (err as { body?: unknown } | null)?.body;
    return body !== null && typeof body === 'object'
        ? (body as ResolvableErrorBody & Record<string, unknown>)
        : null;
}

/**
 * A refusal in the reader's language, from its code, each day it names written
 * by the application's `formatDate` (`SC-UI-028`), each amount by its
 * `formatCurrency`, which is handed the currency the refusal names
 * (`SC-UI-033`), and each value the reader knows by a name, by that name: the
 * catalogue's sentence for it, or the server's own where the catalogue does
 * not know the code, as for one of the application's. Anything without a code
 * — the page of a proxy, a validation pipe's list, a connection that broke —
 * is `requestFailed`: what such an answer says is for a developer, and stays
 * on the error.
 */
export function refusalMessage(
    err: unknown,
    i18n: IssueSentenceI18n,
    formatDate: (iso: string) => string,
    formatCurrency: MoneyWriter,
): string {
    const body = refusalOf(err);
    if (typeof body?.code !== 'string') return i18n.requestFailed;
    const names = valueNamesOf(i18n);
    const days = daysWritten(
        body.params && writeValueParams(body.code, body.params, names),
        body.dayParams,
        formatDate,
    );
    const reason =
        tenantsOwnSentence(body.code, body.params, i18n) ??
        resolveErrorMessage(
            {
                ...writeValueParams(body.code, body, names),
                params: days && writeMoneyParams(days, body.moneyParams, formatCurrency),
            },
            i18n.issueMessages,
        );
    // A code nobody worded resolves to itself, which is not a sentence.
    if (!reason || reason === body.code) return i18n.requestFailed;
    return aboutTheScheduledChange(reason, body, i18n);
}

/** `reason`, with the plan of the scheduled change it is about before it, where it is about one. */
function aboutTheScheduledChange(
    reason: string,
    refusal: { readonly scheduledChange?: unknown },
    i18n: IssueSentenceI18n,
): string {
    const planKey = scheduledPlanOf(refusal.scheduledChange);
    if (planKey === null) return reason;
    const plan = i18n.issueNames?.plan?.(planKey) ?? planKey;
    return messageText(i18n.scheduledChangeNotMade, { plan, reason });
}

/** The plan of the scheduled change a refusal names, or null where it is about what was asked for. */
function scheduledPlanOf(scheduledChange: unknown): string | null {
    if (typeof scheduledChange !== 'object' || scheduledChange === null) return null;
    const planKey = 'planKey' in scheduledChange ? scheduledChange.planKey : undefined;
    return typeof planKey === 'string' ? planKey : null;
}

/** `refusalOf` for a hook the application handed in, whichever client made its request. */
export function hookRefusalOf(err: unknown): ReturnType<typeof refusalOf> {
    return refusalOf(err) ?? refusalOf(toAdminError(err));
}

/**
 * Why a hook the application handed in failed. An error it threw in its own
 * words is said in them; a failed request is said as `refusalMessage` says it,
 * whichever client made it. An error that carries the server's answer is such a
 * request, with a status beside it or without, and so is one that carries a
 * status alone: its text is usually the client's "HTTP 502", and nothing tells
 * that from a sentence written for a tenant.
 */
export function hookFailureMessage(
    err: unknown,
    i18n: IssueSentenceI18n,
    formatDate: (iso: string) => string,
    formatCurrency: MoneyWriter,
): string {
    if (refusalOf(err) !== null) return refusalMessage(err, i18n, formatDate, formatCurrency);
    const failure = toAdminError(err);
    const saidByTheApplication =
        failure.status === 0 && failure.body === undefined && failure.detail;
    return saidByTheApplication || refusalMessage(failure, i18n, formatDate, formatCurrency);
}

/**
 * The reasons a refusal lists beside its own sentence — a plan change blocked
 * at the moment it is made carries them as `blockers`, as its preview does —,
 * each with its code, its English message and its values; none where it lists
 * none. An entry without a code and a message is not a reason anybody can read.
 */
export function refusalBlockersOf(err: unknown): PlanChangePreviewIssueShape[] {
    const listed = refusalOf(err)?.blockers;
    if (!Array.isArray(listed)) return [];
    return listed.flatMap((entry: unknown) => {
        if (typeof entry !== 'object' || entry === null) return [];
        const code = 'code' in entry ? entry.code : undefined;
        const message = 'message' in entry ? entry.message : undefined;
        if (typeof code !== 'string' || typeof message !== 'string') return [];
        const given = 'params' in entry ? entry.params : undefined;
        const params: Record<string, string | number | readonly string[]> = {};
        if (typeof given === 'object' && given !== null) {
            for (const [name, value] of Object.entries(given)) {
                if (typeof value === 'string' || typeof value === 'number') params[name] = value;
                else if (isListOfText(value)) params[name] = value;
            }
        }
        const named = 'dayParams' in entry ? entry.dayParams : undefined;
        const dayParams = Array.isArray(named)
            ? named.filter((name): name is string => typeof name === 'string')
            : [];
        const reason: PlanChangePreviewIssueShape = { code, message, params };
        if (dayParams.length > 0) reason.dayParams = dayParams;
        return [reason];
    });
}

/**
 * One blocker or warning in the reader's language, from its code and values,
 * the platform's English where the catalogue does not know it, each day it
 * names written by the application's `formatDate` and each value the reader
 * knows by a name by that name; around it, as a refusal says it, the change
 * scheduled before where the reason is about that one.
 */
export function issueSentence(
    issue: PlanChangePreviewIssueShape,
    i18n: IssueSentenceI18n,
    formatDate: (iso: string) => string,
): string {
    const reason =
        tenantsOwnSentence(issue.code, issue.params, i18n) ??
        resolveErrorMessage(
            {
                code: issue.code,
                message: issue.message,
                params: daysWritten(
                    issue.params && writeValueParams(issue.code, issue.params, valueNamesOf(i18n)),
                    issue.dayParams,
                    formatDate,
                ),
            },
            i18n.issueMessages,
        );
    return aboutTheScheduledChange(reason, issue, i18n);
}

/**
 * The tenant's own sentence for a reason its billing details remove — the
 * empty address fields by the card's names and where to add them, or the tax
 * adapter's refusal as the card says it —; `null` for every other code, and
 * where the values that sentence names are not there to name.
 */
function tenantsOwnSentence(
    code: unknown,
    params: unknown,
    i18n: IssueSentenceI18n,
): string | null {
    const given = typeof params === 'object' && params !== null ? params : {};
    if (code === SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE) {
        const missing = 'missing' in given ? given.missing : undefined;
        if (!isListOfText(missing) || missing.length === 0) return null;
        return messageText(i18n.billingAddressIncomplete, {
            section: i18n.billingDetailsTitle,
            fields: missing.map((name) => billingFieldNamed(name, i18n)).join(', '),
        });
    }
    if (code === TAX_ERROR_CODES.TAX_TREATMENT_NOT_SUPPORTED) {
        const reason = 'reason' in given ? given.reason : undefined;
        if (typeof reason !== 'string') return null;
        return messageText(i18n.billingDetailsTaxRefusal, { reason });
    }
    return null;
}

function isListOfText(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/**
 * `i18n` with the names a view shows its plans, quotas and features by, each
 * where the application gave none with its own strings: naming one of the three
 * leaves the view's other two.
 */
export function withIssueNames<I18n extends IssueSentenceI18n>(
    i18n: I18n,
    names: IssueNames,
): I18n {
    return { ...i18n, issueNames: { ...names, ...i18n.issueNames } };
}

/** What the catalogue and the application call the values of a refusal. */
function valueNamesOf(i18n: IssueSentenceI18n): RefusalValueNames {
    return { ...i18n.issueValues, ...i18n.issueNames };
}

/** `params` with each value `dayParams` names written as the application writes a day. */
function daysWritten<Value>(
    params: Readonly<Record<string, Value>> | undefined,
    dayParams: unknown,
    formatDate: (iso: string) => string,
): Record<string, Value | string> | undefined {
    return params && writeDayParams(params, dayParams, (day) => writeDay(formatDate, day));
}
