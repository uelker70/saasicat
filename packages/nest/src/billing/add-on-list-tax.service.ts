// The tax beside each confirmation the tenant's list of add-ons offers: the
// early switch a retirement opens, the newer version offered, and the undoing
// of a cancellation. Each states the rate of the period the invoice for its
// amount will cover, and where it ends in a contract, the refusal that
// contract would meet for the tax of the subscriber — named before the tenant
// confirms, as the previews of a plan change and a booking name theirs.
//
// One list, one reading of the subscriber: every period is asked in a single
// `quotedTaxesFor`. The list stays readable where the tax adapter fails rather
// than refuses: the part whose period failed goes without its tax, and the
// failure is logged there, never answered as net alone.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type AddOnsOfAChangeView,
    type BillingCycle,
    type BundleRetirementSwitchTerms,
    type BundleVersionOfferWithDays,
    type PlanCatalogSettings,
    type QuotedTax,
    type QuotedTaxBlockersView,
    type SubscriptionBundleRecord,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { shownTaxPeriod, type TaxPeriod } from '../tax/tax-treatments.js';
import {
    bundleNextPeriodEnd,
    computeNextBundlePeriod,
    planCyclesOf,
    type PlanCycles,
} from './bundle-period.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';

/** One booking of the list, with the confirmations it offers. */
export interface AddOnListRow {
    /** Its period is taken up to its cancellation, where one is named. */
    readonly booking: Pick<SubscriptionBundleRecord, 'billingCycle' | 'currentPeriodEnd'> &
        Partial<Pick<SubscriptionBundleRecord, 'canceledAt' | 'canceledEffectiveAt'>>;
    readonly retirementSwitch: BundleRetirementSwitchTerms | null;
    readonly offer: BundleVersionOfferWithDays | null;
    readonly reactivation: AddOnsOfAChangeView | null;
}

/** The same row, each confirmation with its tax where one could be stated. */
export interface AddOnListRowTaxed {
    readonly retirementSwitch: (BundleRetirementSwitchTerms & QuotedTaxBlockersView) | null;
    readonly offer: (BundleVersionOfferWithDays & QuotedTaxBlockersView) | null;
    readonly reactivation: (AddOnsOfAChangeView & QuotedTaxBlockersView) | null;
}

/** What the list asks of the subscribers. */
type Quoting = Pick<SubscriberService, 'quotedTaxesFor' | 'refusalOfQuoted'>;

/** A confirmation's question: the period its invoice covers, and whether it ends in a contract. */
interface Asked {
    readonly period: TaxPeriod;
    readonly contract: boolean;
}

/** The tenant, as the list reads it once for every row. */
interface Asking {
    readonly sub: SubscriptionUsageRecord;
    readonly now: Date;
    /** The rhythm the plan is billed in, which a booking naming none of its own follows. */
    readonly planCycle: BillingCycle;
    readonly zone: string;
    /** The cycles of the plan, whose days every booking's periods end on (`computeNextBundlePeriod`). */
    readonly plan: PlanCycles;
    /** Whether a contract is concluded that has not begun, which a switch taken in a trial is written into. */
    readonly contractAhead: boolean;
    /** Whether undoing a cancellation ends in a contract (not in a trial without one). */
    readonly reactivationRefreezes: boolean;
}

@Injectable()
export class AddOnListTaxService {
    constructor(
        // Provided with contracts (`contractFreeze`); without them there is no
        // subscriber to decide a tax for, and the list states none.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Quoting | null = null,
        // The zone a period is counted in; UTC where the file names none.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
    ) {}

    /** `rows`, each confirmation with the tax of its tenant's own subscriber. */
    async withTaxes<Row extends AddOnListRow>(
        tenantId: string,
        rows: readonly Row[],
        asking: Omit<Asking, 'zone' | 'plan'>,
    ): Promise<Array<Row & AddOnListRowTaxed>> {
        const subscribers = this.subscribers;
        const at: Asking = {
            ...asking,
            zone: installationZoneOf(this.settings),
            plan: planCyclesOf(asking.sub),
        };
        const asked = rows.map((row) => {
            const running = { ...row, booking: inThePeriodRunningNow(row.booking, at) };
            return {
                row,
                retirementSwitch: row.retirementSwitch && askedOfSwitch(running, at),
                offer: row.offer && askedOfOffer(running, row.offer, at),
                reactivation:
                    row.reactivation && askedOfReactivation(running, row.reactivation, at),
            };
        });
        const parts = asked.flatMap((one) =>
            [one.retirementSwitch, one.offer, one.reactivation].filter(
                (part): part is Asked => part !== null,
            ),
        );
        if (!subscribers || parts.length === 0) return [...rows];
        const taxes = await subscribers.quotedTaxesFor(
            { tenantId },
            parts.map((part) => part.period),
        );
        const stated = (part: Asked | null): QuotedTaxBlockersView =>
            part ? viewOf(subscribers, taxes[parts.indexOf(part)], part.contract) : {};
        return asked.map(({ row, retirementSwitch, offer, reactivation }) => ({
            ...row,
            retirementSwitch: row.retirementSwitch && {
                ...row.retirementSwitch,
                ...stated(retirementSwitch),
            },
            offer: row.offer && { ...row.offer, ...stated(offer) },
            reactivation: row.reactivation && { ...row.reactivation, ...stated(reactivation) },
        }));
    }
}

/** The tax a confirmation states, and the refusal its contract meets; nothing where the adapter failed. */
function viewOf(
    subscribers: Quoting,
    tax: QuotedTax | undefined,
    contract: boolean,
): QuotedTaxBlockersView {
    if (!tax) return {};
    const refusal = contract ? subscribers.refusalOfQuoted(tax) : null;
    return { tax, blockers: refusal ? [refusal] : [], dueGross: null };
}

/**
 * `booking` in the period it is in now: once the one its row names is over, the
 * one its renewal opens (`computeNextBundlePeriod`), whether or not the job has
 * come. The account charges a confirmation made in between over that period.
 */
function inThePeriodRunningNow(
    booking: AddOnListRow['booking'],
    { sub, planCycle, now }: Asking,
): AddOnListRow['booking'] {
    if (booking.currentPeriodEnd === null) return booking;
    const plan = {
        ...sub,
        billingCycle: planCycle,
        billingAnchorDay: sub.billingAnchorDay ?? null,
        endsAt: cancellationLandsAt(sub),
    };
    const { canceledAt = null, canceledEffectiveAt = null } = booking;
    const rolled = { ...booking, canceledAt, canceledEffectiveAt };
    return { ...booking, ...computeNextBundlePeriod(rolled, plan, now) };
}

/** The rhythm the booking is billed in: its own, or the plan's where it names none. */
function rhythmOf(row: AddOnListRow, { planCycle }: Asking): BillingCycle {
    return row.booking.billingCycle ?? planCycle;
}

/**
 * The booking's period from `start`, a boundary of its running chain, to where
 * its renewal ends it (`bundleNextPeriodEnd`); from now in a window opened today
 * where the booking has no period yet.
 */
function bookingPeriodFrom(start: Date | null, cycle: BillingCycle, asking: Asking): TaxPeriod {
    return start
        ? { from: start, until: bundleNextPeriodEnd(start, cycle, asking.plan) }
        : shownTaxPeriod(asking.now, cycle, asking.zone);
}

/**
 * The early switch charges nothing now (`SC-BUN-096`): the replacement is
 * first invoiced for the booking's next period. It is not open in a trial, so
 * it always ends in a contract.
 */
function askedOfSwitch(row: AddOnListRow, asking: Asking): Asked {
    return {
        period: bookingPeriodFrom(row.booking.currentPeriodEnd, rhythmOf(row, asking), asking),
        contract: true,
    };
}

/**
 * One that takes something away is scheduled, moves the booking on the day
 * it takes effect and keeps its periods: it is first invoiced for the
 * booking's period from that day, with a contract from then. One taken
 * now in a trial is charged from the trial's end, and ends in a contract only
 * where one is concluded that has not begun.
 * Otherwise the journal charges the difference for the rest of the booking's
 * period (`SC-PRIC-109`), the invoice it is charged on covers exactly that,
 * and the switch writes a contract now.
 */
function askedOfOffer(row: AddOnListRow, offer: BundleVersionOfferWithDays, asking: Asking): Asked {
    const { sub, now, zone, contractAhead } = asking;
    if (offer.class === 'takes-something-away') {
        return {
            period: bookingPeriodFrom(new Date(offer.takesEffectAt), offer.billingCycle, asking),
            contract: true,
        };
    }
    if (sub.status === 'TRIAL') {
        return {
            period: shownTaxPeriod(sub.trialEndsAt ?? now, offer.billingCycle, zone),
            contract: contractAhead,
        };
    }
    const periodEnd = row.booking.currentPeriodEnd;
    return {
        period:
            periodEnd && periodEnd > now
                ? { from: now, until: periodEnd }
                : shownTaxPeriod(now, offer.billingCycle, zone),
        contract: true,
    };
}

/**
 * Undoing a cancellation charges nothing again. The amounts it names are the
 * credits of the add-ons it ends, for the rest of the period now; where it
 * ends none, it names no amount, and the booking's next period is the first
 * invoiced. It ends in a contract where it re-freezes one.
 */
function askedOfReactivation(
    row: AddOnListRow,
    reactivation: AddOnsOfAChangeView,
    asking: Asking,
): Asked {
    const { now, reactivationRefreezes } = asking;
    const periodEnd = row.booking.currentPeriodEnd;
    const credits = reactivation.addOnsEnding.length > 0;
    return {
        period:
            credits && periodEnd && periodEnd > now
                ? { from: now, until: periodEnd }
                : bookingPeriodFrom(periodEnd, rhythmOf(row, asking), asking),
        contract: reactivationRefreezes,
    };
}
