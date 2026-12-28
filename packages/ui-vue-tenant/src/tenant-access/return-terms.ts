// What the dialog that brings a tenant back says (`SC-CANC-039`), as sentences
// built from the server's preview: what one period costs, what of an earlier
// period is set off against it and what is due today, from which day, how
// it can be cancelled, which deletion it lifts and whether the tenant is open
// again at once — or, where it cannot come back, why, in the words the route
// refuses with. Every day in it is a day the server named, written as the
// application writes days. A day is not assumed: where the preview names no
// deletion day, the sentence says the deletion is lifted without one.

import {
    TENANT_ACCESS_ERROR_CODES,
    resolveErrorMessage,
    type SubscriptionReturnRefusal,
    type TenantAccessView,
} from '@saasicat/core';
import type {
    BillingCycleStr,
    CatalogPlan,
    PlanChangePreviewIssueShape,
    SubscriptionReturnRefusedShape,
    SubscriptionReturnTermsShape,
} from '@saasicat/ui-vue';

import { writeDay } from '../day-as-instant.js';
import type { TenantPlanSectionI18n } from '../default-i18n.js';
import { messageText } from '../message-parts.js';
import { earlierContractSentence } from '../plan/earlier-contract.js';
import { openPeriodsSentence } from '../plan/open-periods.js';
import { chargesARate } from '../plan/tax-note.js';
import {
    refusalBlockersOf,
    refusalMessage,
    refusalOf,
    type IssueSentenceI18n,
} from '../refusal-of.js';

type ReturnTexts = Pick<
    TenantPlanSectionI18n,
    | 'returnPriceNet'
    | 'returnPriceWithTax'
    | 'returnSetOff'
    | 'returnSetOffCoversAll'
    | 'returnSetOffExcessLapses'
    | 'returnEarlierContractCharged'
    | 'returnEarlierContractCredited'
    | 'returnOpenPeriodsCharged'
    | 'openPeriodsOfAddOnsCharged'
    | 'returnPeriod'
    | 'returnNotice'
    | 'returnNoticeOne'
    | 'returnNoNotice'
    | 'returnDeletionLifted'
    | 'returnOpensAtOnce'
    | 'returnUnpaidStays'
    | 'wizardPriceUnitMonthly'
    | 'wizardPriceUnitYearly'
    | 'wizardConfirmPerCycleMonthly'
    | 'wizardConfirmPerCycleYearly'
    | 'wizardConfirmDueNow'
    | 'issueMessages'
>;

/** How the application writes what the sentences name. */
export interface ReturnFormats {
    formatDate: (iso: string) => string;
    formatCurrency: (amount: number) => string;
}

/** The sentences the terms of a return are stated in, one per line. */
export interface ReturnTermsLines {
    /** One period's price, net; `null` where neither the contract nor the catalogue names one. */
    price: string | null;
    /**
     * The same period with its tax, the contract's gross; `null` where the
     * tax of the contract adds no rate (`chargesARate`) or no contract is
     * composed. Which tax it is, is the tax note's to say.
     */
    gross: string | null;
    /** The rest of an earlier period set off against that price; `null` where none is. */
    setOff: string | null;
    /**
     * What the first invoice asks, net, or that the rest covers it; `null`
     * where the server names no amount, as beside a blocker.
     */
    due: string | null;
    /** What the rest is more than the price, which lapses; `null` where nothing does. */
    lapses: string | null;
    /** What is settled on the contract that ended, on its own invoice; `null` where nothing is. */
    earlierContract: string | null;
    /** What is still charged of the time before, on its own invoice; `null` where nothing is. */
    openPeriods: string | null;
    period: string;
    notice: string;
    /**
     * The deletion the return lifts, on the day the tenant was told; `null`
     * where the platform holds the deletion, which told it no day, so that
     * nothing is lifted it was ever told of (`SC-CANC-037`).
     */
    deletion: string | null;
    /** Whether the tenant is open again at once, or still held by an unpaid invoice. */
    afterwards: string;
}

/** The code each refusal of a preview is told with: the one the route refuses the return with. */
const CODE_OF_REFUSAL: Readonly<Record<SubscriptionReturnRefusal, string>> = {
    'deletion-begun': TENANT_ACCESS_ERROR_CODES.TENANT_BEING_DELETED,
    suspended: TENANT_ACCESS_ERROR_CODES.TENANT_SUSPENDED,
    'not-ended': TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_NOT_ENDED,
    'deletion-day-reached': TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DELETION_DAY_REACHED,
    'pilot-unknown': TENANT_ACCESS_ERROR_CODES.TENANT_READ_ONLY,
    'contract-still-running': TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_CONTRACT_STILL_RUNNING,
};

/** Why the tenant cannot come back, as the route would refuse it, its deletion day written as a day. */
export function returnRefusalSentence(
    refused: SubscriptionReturnRefusedShape,
    texts: Pick<ReturnTexts, 'issueMessages'>,
    formatDate: (iso: string) => string,
): string {
    return resolveErrorMessage(
        {
            code: CODE_OF_REFUSAL[refused.refusal],
            params: { deletesOn: writeDay(formatDate, refused.deletesOn) },
        },
        texts.issueMessages,
    );
}

/**
 * What stands where a reader would find the way back, while only the operator
 * can open it: a contract still runs. `null` where the way back is offered,
 * and for every other refusal, which the state's own reasons already say.
 */
export function returnHeldUpSentence(
    view: Pick<TenantAccessView, 'returnRefusal'> | null,
    texts: Pick<ReturnTexts, 'issueMessages'>,
): string | null {
    if (view?.returnRefusal !== 'contract-still-running') return null;
    return resolveErrorMessage(
        { code: CODE_OF_REFUSAL[view.returnRefusal], params: {} },
        texts.issueMessages,
    );
}

/**
 * The terms of `terms`, one sentence each. The price is the new contract's,
 * net, with its gross beneath where its tax adds a rate; where the
 * installation keeps no contract, the catalogue's net price for the rhythm,
 * `catalogueNet`.
 */
export function returnTermsLines(
    terms: SubscriptionReturnTermsShape,
    catalogueNet: number | null,
    unpaidStays: boolean,
    texts: ReturnTexts,
    formats: ReturnFormats,
): ReturnTermsLines {
    const unit = unitOf(terms.billingCycle, texts);
    const { price } = terms;
    const net = price?.totalNet ?? catalogueNet;
    return {
        price:
            net === null
                ? null
                : messageText(texts.returnPriceNet, { net: formats.formatCurrency(net), unit }),
        gross:
            price && chargesARate(terms.tax)
                ? messageText(texts.returnPriceWithTax, {
                      gross: formats.formatCurrency(price.totalGross),
                      per:
                          terms.billingCycle === 'YEARLY'
                              ? texts.wizardConfirmPerCycleYearly
                              : texts.wizardConfirmPerCycleMonthly,
                  })
                : null,
        ...dueLines(terms, texts, formats),
        period: messageText(texts.returnPeriod, {
            start: writeDay(formats.formatDate, terms.periodStartDays.from),
            end: writeDay(formats.formatDate, terms.periodEndDays.until),
        }),
        notice: noticeLine(terms.cancellationNoticeDays, texts),
        deletion: terms.deletesOn
            ? messageText(texts.returnDeletionLifted, {
                  deletesOn: writeDay(formats.formatDate, terms.deletesOn),
              })
            : null,
        afterwards: unpaidStays ? texts.returnUnpaidStays : texts.returnOpensAtOnce,
    };
}

/**
 * What is due today and why it is less than the price, from the amounts the
 * server named; each `null` where it names none. The comparisons with 0 only
 * choose the sentence.
 */
function dueLines(
    terms: SubscriptionReturnTermsShape,
    texts: ReturnTexts,
    { formatDate, formatCurrency }: ReturnFormats,
): Pick<ReturnTermsLines, 'setOff' | 'due' | 'lapses' | 'earlierContract' | 'openPeriods'> {
    const { dueNet, proration } = terms;
    const coversAll = Boolean(proration) && dueNet === 0;
    const due =
        typeof dueNet === 'number'
            ? `${texts.wizardConfirmDueNow}: ${formatCurrency(dueNet)}`
            : null;
    return {
        setOff: proration
            ? messageText(texts.returnSetOff, {
                  end: writeDay(formatDate, proration.periodEndDays.until),
                  days: String(proration.daysRemainingInPeriod),
                  total: String(proration.daysInPeriod),
                  amount: formatCurrency(proration.remainderNet),
              })
            : null,
        due: coversAll ? texts.returnSetOffCoversAll : due,
        lapses: proration?.isFree
            ? messageText(texts.returnSetOffExcessLapses, {
                  amount: formatCurrency(-proration.rawDeltaNet),
              })
            : null,
        earlierContract: earlierContractSentence(
            terms.earlierContractNet,
            {
                charged: texts.returnEarlierContractCharged,
                credited: texts.returnEarlierContractCredited,
            },
            formatCurrency,
        ),
        openPeriods: openPeriodsSentence(
            terms.openPeriods,
            {
                openPeriodsCharged: texts.returnOpenPeriodsCharged,
                openPeriodsOfAddOnsCharged: texts.openPeriodsOfAddOnsCharged,
            },
            { formatDate, formatCurrency },
        ),
    };
}

function noticeLine(days: number, texts: ReturnTexts): string {
    if (days === 0) return texts.returnNoNotice;
    const sentence = days === 1 ? texts.returnNoticeOne : texts.returnNotice;
    return messageText(sentence, { days: String(days) });
}

function unitOf(cycle: BillingCycleStr, texts: ReturnTexts): string {
    return cycle === 'YEARLY' ? texts.wizardPriceUnitYearly : texts.wizardPriceUnitMonthly;
}

/** The catalogue's net price of `plan` in `cycle`; `null` where it is not sold in it. */
export function catalogueNetOf(
    plan: CatalogPlan | undefined,
    cycle: BillingCycleStr,
): number | null {
    if (!plan) return null;
    return cycle === 'YEARLY' ? plan.yearlyNet : plan.monthlyNet;
}

/** That a payment method has to be entered first, as the route refuses a return without one. */
export function paymentMethodFirstSentence(texts: Pick<ReturnTexts, 'issueMessages'>): string {
    return resolveErrorMessage(
        { code: TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_PAYMENT_METHOD_REQUIRED },
        texts.issueMessages,
    );
}

/** Whether `terms` can be confirmed: nothing blocks the plan and no payment method is missing. */
export function mayConfirmReturn(terms: SubscriptionReturnTermsShape | null): boolean {
    return terms !== null && terms.blockers.length === 0 && !terms.paymentMethodRequired;
}

/** The quotas the plans name, in the order they first appear. */
export function quotaKeysOf(plans: readonly CatalogPlan[]): string[] {
    const keys: string[] = [];
    for (const plan of plans) {
        for (const key of Object.keys(plan.quotas)) if (!keys.includes(key)) keys.push(key);
    }
    return keys;
}

/** What a refused return says, and the terms it carries where they changed since they were shown. */
export interface ReturnRefused {
    sentence: string;
    blockers: PlanChangePreviewIssueShape[];
    /**
     * The preview as it stands now, where the refusal carried it: the plan
     * changed (`PLAN_CHANGE_QUOTE_CHANGED`), the amount due did
     * (`TENANT_RETURN_DUE_CHANGED`), or a change due before the end was made
     * first (`TENANT_RETURN_PLAN_CHANGE_MADE`).
     */
    standing: SubscriptionReturnTermsShape | null;
}

/**
 * `err`, a refused return, in the reader's language, each day it names written
 * as a day and each amount as money.
 */
export function returnRefused(
    err: unknown,
    texts: IssueSentenceI18n,
    { formatDate, formatCurrency }: ReturnFormats,
): ReturnRefused {
    const carried = refusalOf(err)?.preview;
    return {
        sentence: refusalMessage(err, texts, formatDate, formatCurrency),
        blockers: refusalBlockersOf(err),
        standing: isTerms(carried) ? carried : null,
    };
}

/** Whether `value` is a preview's terms, which only a refusal that changed them carries. */
function isTerms(value: unknown): value is SubscriptionReturnTermsShape {
    return (
        typeof value === 'object' &&
        value !== null &&
        'refusal' in value &&
        value.refusal === null &&
        'blockers' in value &&
        Array.isArray(value.blockers) &&
        'periodStartDays' in value &&
        typeof value.periodStartDays === 'object'
    );
}
