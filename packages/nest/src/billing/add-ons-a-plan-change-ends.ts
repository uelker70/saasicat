// What a plan change or an add-on booking made now does to the add-ons running
// beside it. Those the plan a change binds holds whole end with it, as do those
// a booking is the occasion to hold whole (`addOnsABookingEnds`), and the
// unused rest of what was charged for them is credited on the invoice of the
// change; one cancelled for later that the store cannot end sooner runs on,
// paid twice; one that adds to a quota stays for it. A change scheduled for a
// later moment names the add-ons that will end when it takes effect, and
// credits nothing (`addOnsOfAScheduledChange`); the run that makes it reads
// them again on that day. Read for the preview, which the route writes from,
// so both name the same bookings — and credited by the derivation that writes.

import {
    BILLING_ERROR_CODES,
    dayInZone,
    daysAround,
    sumToCents,
    toCents,
    type AddOnEnding,
    type AddOnKeptForItsQuotaView,
    type AddOnsOfAChangeView,
    type BillingCycle,
    type BundleRepository,
    type OpenPeriodsView,
    type RunningAddOn,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import { holdersNamed, type Named } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    addOnsAScheduledChangeEnds,
    type AddOnEndingAt,
} from './add-ons-a-scheduled-change-ends.js';
import { runningAt, type Running } from './add-ons-running-at.js';
import {
    addOnsABookingEnds,
    addOnsAChangeEnds,
    addOnsAChangeKeepsForTheirQuota,
} from './coverage-by-todays-names.js';
import type {
    AccountBeforeAddOnsEnd,
    CreditOfAnEnd,
    SubscriberChargeService,
} from './charges/subscriber-charge.service.js';
import { canBringForward, declaredEndOf } from './end-a-booking.js';
import type { PlanChangePreviewIssue } from './plan-change-preview.service.js';

/** An add-on a change ends as it takes effect, with what it credits. */
export interface AddOnEndingWithChange {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes every feature of it now: the plan, then each add-on that stays. */
    readonly coveredBy: string;
    readonly endsAt: Date;
    /** As `AddOnEndingView.endedOn`. */
    readonly endedOn?: string;
    /** The unused rest of what was charged for it, net; 0 where nothing was. */
    readonly creditNet: number;
}

/** An add-on cancelled for later that the change cannot end sooner: paid twice until it ends. */
export interface AddOnOverlapping {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
    /** The last day it runs, in the installation's zone. */
    readonly lastDay: string;
}

/** What a plan change made now does to the add-ons beside it, as its preview says it. */
export interface AddOnsOfAPlanChange {
    readonly addOnsEnding: AddOnEndingWithChange[];
    readonly addOnsOverlapping: AddOnOverlapping[];
    /** Those it leaves running only for what they add to a quota. */
    readonly addOnsKeptForTheirQuota: AddOnKeptForItsQuotaView[];
    /** The currency of the credits; null where nothing is credited. */
    readonly creditCurrency: string | null;
    /** What the change costs less what it credits, never below 0. */
    readonly dueNet: number;
    /** What the credits leave over once the change is paid: credited to the account. */
    readonly creditToAccountNet: number;
    /**
     * What the change charges first for the add-ons it ends, on invoices of its
     * own (`WhatAChangeChargesFirst`, `whatEnds`); null where nothing.
     */
    readonly openPeriods: OpenPeriodsView<Date> | null;
    /** The hints that say each of it. */
    readonly warnings: PlanChangePreviewIssue[];
}

/** What reads the add-ons and credits them. */
export interface AddOnsOfAPlanChangePorts {
    readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription' | 'endNow'>;
    readonly bundles: Pick<BundleRepository, 'findVersionById'> | null;
    /** Without the journal nothing is credited. */
    readonly charges: Pick<
        SubscriberChargeService,
        'creditOfEnding' | 'accountBeforeAddOnsEndAt'
    > | null;
    /**
     * The retirements of their add-on versions the bookings were told of,
     * which move them by their date; absent where add-on versions are not
     * retired, so none moves a booking.
     */
    readonly addOnsAhead?: AddOnsAhead | null;
    /** The names by which the plan and the add-ons are weighed against each other. */
    readonly standingNames: StandingNames;
}

/**
 * What whoever makes a change charges before it, of the periods begun by then,
 * those no renewal has opened included: whatever the subscription owes, as a
 * change that opens a window of its own does (`recordChargesBefore`), or what
 * the add-ons it ends owe alone, as one in the rhythm that runs does
 * (`recordChargesOfAddOnsBefore`) — and with them all that waited for a
 * retirement's move where it takes the place of one (`recordWaitedOn`).
 */
export type WhatAChangeChargesFirst = 'everything' | 'whatEnds';

/**
 * The move of a retirement that was due and that no run made, as a change that
 * takes its place finds it: what of the add-ons it was to end from its date.
 */
export interface MoveLeftBehind {
    /** The date the subscriber was told. */
    readonly at: Date;
    /** The replacement, by the name the subscriber knows, with the features of its version. */
    readonly target: { readonly name: string; readonly features: readonly string[] };
}

/** The change, as the preview decided it. */
export interface PlanChangeBesideAddOns {
    readonly tenantId: string;
    readonly subscription: {
        readonly id: string;
        readonly plan: string;
        readonly billingCycle: BillingCycle;
    };
    /** The plan it binds, by the name the subscriber knows, with the features of that version. */
    readonly target: { readonly name: string; readonly features: readonly string[] };
    /** A change of rhythm alone keeps the version, and ends nothing. */
    readonly keepsVersion: boolean;
    readonly at: Date;
    /**
     * Of a change made late, the date of the next one due, which weighs the
     * add-ons booked from then on (`ScheduledChangeWeighed.until`).
     */
    readonly until?: Date | null;
    /**
     * The move of a retirement the change takes the place of. The add-ons its
     * replacement includes end on its date, before the change weighs the
     * others: the subscriber was told so, and pays for none of them since.
     */
    readonly leftBehind?: MoveLeftBehind | null;
    /**
     * The rest of a period no renewal has opened is credited where whoever makes
     * the change charges that period first. Left out, it is not, since nobody
     * will have charged it.
     */
    readonly chargesFirst?: WhatAChangeChargesFirst;
    /** The bookings running at `at`, where the caller has read them; left out, they are read here. */
    readonly running?: readonly Running[];
    /** What the change itself costs, net, before anything is credited. */
    readonly chargeNet: number;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/** What a change that touches no add-on says of them. */
export function noAddOnsOf(chargeNet: number): AddOnsOfAPlanChange {
    return {
        addOnsEnding: [],
        addOnsOverlapping: [],
        addOnsKeptForTheirQuota: [],
        creditCurrency: null,
        dueNet: chargeNet,
        creditToAccountNet: 0,
        openPeriods: null,
        warnings: [],
    };
}

/** The same, as an offer or a switch states it on the wire: each moment as an ISO instant. */
export function addOnsViewOf(addOns: AddOnsOfAPlanChange): AddOnsOfAChangeView {
    return {
        addOnsEnding: addOns.addOnsEnding.map((ending) => ({
            ...ending,
            endsAt: ending.endsAt.toISOString(),
        })),
        addOnsOverlapping: addOns.addOnsOverlapping,
        addOnsKeptForTheirQuota: addOns.addOnsKeptForTheirQuota,
        creditCurrency: addOns.creditCurrency,
        dueNet: addOns.dueNet,
        creditToAccountNet: addOns.creditToAccountNet,
    };
}

/**
 * Whether a change ends exactly the bookings a page said it would, by id: the
 * check before a switch is written, so that no subscriber is credited other
 * than they were shown.
 */
export function endsTheAddOnsShown(
    change: { readonly addOnsEnding: readonly { readonly subscriptionBundleId: string }[] },
    shown: readonly string[],
): boolean {
    const ending = new Set(change.addOnsEnding.map((ending) => ending.subscriptionBundleId));
    return ending.size === new Set(shown).size && shown.every((id) => ending.has(id));
}

/**
 * What the change does to the add-ons running at its moment: which end, which
 * run on paid twice, which stay for their quota, what the endings credit and
 * what the change then costs. A version that cannot be read is never ended:
 * what it grants is unknown, so nothing can be said to hold it.
 */
export async function addOnsOfAPlanChange(
    ports: AddOnsOfAPlanChangePorts,
    change: PlanChangeBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const ranAtIt = change.running ?? (await runningAt(ports, change));
    const { sinceItsDate, running } = await endedByTheMoveLeftBehind(ports, change, ranAtIt);
    const weighed = { target: change.target, keepsVersion: change.keepsVersion, running };
    return creditedEndings(ports, change, {
        endings: [...sinceItsDate, ...addOnsAChangeEnds(ports.standingNames, weighed)],
        holderName: change.target.name,
        addOnsKeptForTheirQuota: keptForTheirQuota(
            ports.standingNames,
            weighed,
            change.target.name,
        ),
        endingHint: changeEndingHint,
    });
}

/** What tells which add-ons a move left behind was to end. */
type BesideAMoveLeftBehind = Pick<
    PlanChangeBesideAddOns,
    'subscription' | 'leftBehind' | 'keepsVersion' | 'at'
>;

/** Those of `running` that the move `change` leaves behind was not to end. */
export async function runningPastAMoveLeftBehind(
    ports: AddOnsOfAPlanChangePorts,
    change: BesideAMoveLeftBehind,
    running: readonly Running[],
): Promise<readonly Running[]> {
    return (await endedByTheMoveLeftBehind(ports, change, running)).running;
}

/**
 * The add-ons among `running` that the move left behind was to end, each at the
 * moment it would have (`addOnsAScheduledChangeEnds`), and those that run on for
 * the change to weigh. One that has ended since is among neither. A change that
 * keeps the version leaves that move due.
 */
async function endedByTheMoveLeftBehind(
    ports: AddOnsOfAPlanChangePorts,
    { subscription, leftBehind, keepsVersion, at: until }: BesideAMoveLeftBehind,
    running: readonly Running[],
): Promise<{ readonly sinceItsDate: DecidedEnding[]; readonly running: readonly Running[] }> {
    if (!leftBehind || keepsVersion) return { sinceItsDate: [], running };
    const { at, target } = leftBehind;
    const endings = await addOnsAScheduledChangeEnds(ports, {
        subscription,
        target,
        keepsVersion: false,
        at,
        until,
        running: await runningAt(ports, { subscription, at }),
    });
    const endsAt = new Map(endings.map((ending) => [ending.addOn.subscriptionBundleId, ending]));
    return {
        sinceItsDate: running.flatMap((addOn) => {
            const ending = endsAt.get(addOn.subscriptionBundleId);
            return ending ? [{ ...ending, addOn, holderName: target.name }] : [];
        }),
        running: running.filter(({ subscriptionBundleId: id }) => !endsAt.has(id)),
    };
}

/** The add-ons a change leaves running for their quota alone, named against `targetName`. */
function keptForTheirQuota(
    standingNames: StandingNames,
    weighed: {
        readonly target: { readonly features: readonly string[] };
        readonly keepsVersion: boolean;
        readonly running: readonly Running[];
    },
    targetName: string,
): AddOnKeptForItsQuotaView[] {
    return addOnsAChangeKeepsForTheirQuota(standingNames, weighed).map(({ addOn, coverage }) => ({
        subscriptionBundleId: addOn.subscriptionBundleId,
        bundleName: addOn.label,
        coveredBy: holdersNamed(targetName, coverage),
    }));
}

/**
 * What a change scheduled for a later moment — `change.at`, when it takes
 * effect — does to the add-ons that will run beside it then: those the plan it
 * binds holds whole with the add-ons that stay end at that moment, one
 * cancelled for later that the store cannot bring forward runs on to its own
 * day, paid twice, and one that adds to a quota stays for it. An add-on
 * cancelled for that moment or earlier is gone by then and is not named.
 * Nothing is credited here: read ahead, for a preview or an offer, it is an
 * announcement, and nothing is charged now; read on the day, by the run that
 * makes the change, it names what that run ends, and the account credits a
 * period already charged from then. Where that run comes late, an add-on booked
 * since counts from its booking (`addOnsAScheduledChangeEnds`).
 */
export async function addOnsOfAScheduledChange(
    ports: AddOnsOfAPlanChangePorts,
    change: PlanChangeBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const date = dayInZone(change.at, change.zone);
    const runThen = change.running ?? (await runningAt(ports, change));
    const { sinceItsDate, running } = await endedByTheMoveLeftBehind(ports, change, runThen);
    const weighed = { target: change.target, keepsVersion: change.keepsVersion, running };
    return creditedEndings(
        { ...ports, charges: null },
        { ...change, chargeNet: 0 },
        {
            endings: [
                ...sinceItsDate,
                ...(await addOnsAScheduledChangeEnds(ports, { ...change, running })),
            ],
            holderName: change.target.name,
            addOnsKeptForTheirQuota: keptForTheirQuota(
                ports.standingNames,
                weighed,
                change.target.name,
            ),
            endingHint: (bundleName, coveredBy) => ({
                code: BILLING_ERROR_CODES.ADD_ON_ENDS_AT_SCHEDULED_CHANGE,
                message: `${coveredBy} includes every feature of ${bundleName}, so ${bundleName} ends on ${date}, when the change takes effect.`,
                params: { bundleName, coveredBy, date },
                dayParams: ['date'],
            }),
        },
    );
}

/** A booking made now, as the add-ons running beside it are weighed against it. */
export interface BookingBesideAddOns {
    readonly tenantId: string;
    readonly subscription: {
        readonly id: string;
        readonly plan: string;
        readonly billingCycle: BillingCycle;
    };
    /** The plan the subscription is bound to, by the name the subscriber knows, with its features. */
    readonly plan: { readonly name: string; readonly features: readonly string[] };
    /**
     * The add-on booked, by its name, with the features of its version; and
     * its booking where one exists — the one whose cancellation is undone —
     * which is never among those it ends.
     */
    readonly added: {
        readonly label: string;
        readonly features: readonly string[];
        readonly subscriptionBundleId?: string;
    };
    readonly at: Date;
    /** What the booking itself is charged now, net, before anything is credited. */
    readonly chargeNet: number;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/**
 * What a booking made now does to the add-ons running beside it
 * (`addOnsABookingEnds`): which end, which run on paid twice, what each
 * credits and what the booking then costs. Nothing is kept for its quota by
 * a booking — it ends only what it is the occasion for.
 */
export async function addOnsOfABooking(
    ports: AddOnsOfAPlanChangePorts,
    booking: BookingBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const running = await runningAt(ports, booking);
    return creditedEndings(ports, booking, {
        endings: addOnsABookingEnds(ports.standingNames, {
            plan: booking.plan,
            added: booking.added,
            running,
        }),
        holderName: booking.plan.name,
        addOnsKeptForTheirQuota: [],
        endingHint: bookingEndingHint,
    });
}

/** An add-on chosen with others, as it runs once booked: its version, by its name, priced beside the plan. */
export interface AddOnChosenInTurn extends Omit<
    RunningAddOn,
    'subscriptionBundleId' | 'startedAt' | 'cancelled'
> {
    readonly bundleVersionId: string;
    readonly label: string;
}

/** Add-ons chosen together, as each is booked in turn beside the add-ons running. */
export interface SelectionBesideAddOns extends Omit<BookingBesideAddOns, 'added' | 'chargeNet'> {
    /** In the order they are booked. */
    readonly chosen: readonly AddOnChosenInTurn[];
}

/** An add-on chosen before another in its selection, which the later one holds whole. */
export interface ChosenAddOnEnding {
    /** Its position in `SelectionBesideAddOns.chosen`. */
    readonly position: number;
    readonly bundleName: string;
    readonly coveredBy: string;
}

/** What booking one add-on of a selection does, in its turn. */
export interface AddOnsOfAChosenBooking {
    readonly bundleVersionId: string;
    /** The add-ons running before the selection that it ends, named and credited as a booking of it would. */
    readonly addOns: AddOnsOfAPlanChange;
    /** The add-ons chosen before it that it holds whole: booked as they are, they end as it starts. */
    readonly endsChosen: readonly ChosenAddOnEnding[];
}

/** An add-on of the selection, weighed as running once its turn has come. */
interface ChosenRunning extends RunningAddOn {
    readonly label: string;
    readonly position: number;
}

/**
 * What booking the add-ons `selection.chosen` one after the other does to the
 * add-ons beside them: each is weighed as a booking made beside the plan, the
 * add-ons still running and those chosen before it (`addOnsABookingEnds`),
 * and then runs beside the next. So a running add-on that two of them hold
 * whole only together ends with the second, as it would were they booked one
 * at a time; and one chosen before that a later one holds whole ends as it
 * starts, never charged. Nothing is charged for a choice here, so whatever an
 * end credits goes to the account.
 */
export async function addOnsOfASelection(
    ports: AddOnsOfAPlanChangePorts,
    selection: SelectionBesideAddOns,
): Promise<AddOnsOfAChosenBooking[]> {
    let running: readonly (Running | ChosenRunning)[] = await runningAt(ports, selection);
    const turns: AddOnsOfAChosenBooking[] = [];
    for (const [position, chosen] of selection.chosen.entries()) {
        const endings = addOnsABookingEnds(ports.standingNames, {
            plan: selection.plan,
            added: chosen,
            running,
        });
        const ofRunning = endings.flatMap(({ addOn, coverage }) =>
            isChosen(addOn) ? [] : [{ addOn, coverage }],
        );
        const addOns = await creditedEndings(
            ports,
            { ...selection, chargeNet: 0 },
            {
                endings: ofRunning,
                holderName: selection.plan.name,
                addOnsKeptForTheirQuota: [],
                endingHint: bookingEndingHint,
            },
        );
        const endsChosen = endings.flatMap(({ addOn, coverage }) =>
            isChosen(addOn)
                ? [
                      {
                          position: addOn.position,
                          bundleName: addOn.label,
                          coveredBy: holdersNamed(selection.plan.name, coverage),
                      },
                  ]
                : [],
        );
        turns.push({ bundleVersionId: chosen.bundleVersionId, addOns, endsChosen });
        // One cancelled for later that cannot end sooner is not among those
        // ending, and runs on beside the next.
        const endedBookings = new Set(
            addOns.addOnsEnding.map((ending) => ending.subscriptionBundleId),
        );
        const endedChoices = new Set(endsChosen.map((ending) => ending.position));
        running = [
            ...running.filter((addOn) =>
                isChosen(addOn)
                    ? !endedChoices.has(addOn.position)
                    : !endedBookings.has(addOn.subscriptionBundleId),
            ),
            {
                ...chosen,
                position,
                // Weighed before it is booked, so under no booking's id.
                subscriptionBundleId: `chosen#${position}`,
                startedAt: selection.at,
                cancelled: false,
            },
        ];
    }
    return turns;
}

function isChosen(addOn: Running | ChosenRunning): addOn is ChosenRunning {
    return 'position' in addOn;
}

/** An add-on decided to end: at the moment of the change, unless it says when. */
interface DecidedEnding
    extends AddOnEnding<Running, Named>, Partial<Pick<AddOnEndingAt, 'endsAt'>> {
    /** What the plan in `coveredBy` is called, where it is not the one the change binds. */
    readonly holderName?: string;
}

/** The ends a change or a booking decided, and how they are named and said. */
interface DecidedEndings {
    readonly endings: readonly DecidedEnding[];
    /** What the plan in `coveredBy` is called. */
    readonly holderName: string;
    readonly addOnsKeptForTheirQuota: AddOnKeptForItsQuotaView[];
    readonly endingHint: EndingHint;
}

type EndingHint = (
    bundleName: string,
    coveredBy: string,
    credit: { creditNet: number; currency: string | null },
) => PlanChangePreviewIssue;

const NOTHING_CREDITED: CreditOfAnEnd = { creditNet: 0, currency: null };

/** What of a change says what it charges first. */
type ChargedFirst = Pick<
    PlanChangeBesideAddOns,
    'tenantId' | 'at' | 'chargesFirst' | 'leftBehind'
> &
    Partial<Pick<PlanChangeBesideAddOns, 'keepsVersion'>>;

/**
 * Each add-on decided to end, as it ends at the moment: one cancelled for
 * later that the store cannot end sooner runs on paid twice, every other ends
 * with its unused rest credited; and what is left to pay once the credits are
 * set against what the change itself costs.
 */
async function creditedEndings(
    ports: AddOnsOfAPlanChangePorts,
    change: ChargedFirst & { readonly chargeNet: number; readonly zone: string },
    decided: DecidedEndings,
): Promise<AddOnsOfAPlanChange> {
    const addOnsEnding: AddOnEndingWithChange[] = [];
    const addOnsOverlapping: AddOnOverlapping[] = [];
    const warnings: PlanChangePreviewIssue[] = [];
    let currency: string | null = null;
    /** The day an add-on runs on to that the store cannot end sooner; null for every other. */
    const runsOnTo = ({ booking }: Running): Date | null =>
        canBringForward(ports.bookings, booking) ? null : declaredEndOf(booking);
    const ending = decided.endings.filter(({ addOn }) => !runsOnTo(addOn));
    const account = await accountOfEndings(ports, change, ending);
    for (const { addOn, coverage, endsAt = change.at, holderName } of decided.endings) {
        const bundleName = addOn.label;
        const coveredBy = holdersNamed(holderName ?? decided.holderName, coverage);
        const runsUntil = runsOnTo(addOn);
        if (runsUntil) {
            const { until: lastDay } = daysAround(runsUntil, change.zone);
            addOnsOverlapping.push({
                subscriptionBundleId: addOn.subscriptionBundleId,
                bundleName,
                coveredBy,
                lastDay,
            });
            warnings.push({
                code: BILLING_ERROR_CODES.ADD_ON_OVERLAPS_UNTIL,
                message: `${bundleName} is cancelled and runs until ${lastDay}; until then you pay for its features twice, once in ${coveredBy}.`,
                params: { bundleName, coveredBy, lastDay },
                dayParams: ['lastDay'],
            });
            continue;
        }
        const credit = account.credits.get(addOn.subscriptionBundleId) ?? NOTHING_CREDITED;
        currency ??= credit.currency;
        const endedOn = endsAt < change.at ? dayInZone(endsAt, change.zone) : null;
        addOnsEnding.push({
            subscriptionBundleId: addOn.subscriptionBundleId,
            bundleName,
            coveredBy,
            endsAt,
            ...(endedOn !== null && { endedOn }),
            creditNet: credit.creditNet,
        });
        const hintOf = endedOn === null ? decided.endingHint : endedOnADateHint(endedOn);
        warnings.push(hintOf(bundleName, coveredBy, credit));
    }
    warnings.push(...decided.addOnsKeptForTheirQuota.map(keptForItsQuotaHint));
    const balance = sumToCents(
        change.chargeNet,
        ...addOnsEnding.map((ending) => -ending.creditNet),
    );
    return {
        addOnsEnding,
        addOnsOverlapping,
        addOnsKeptForTheirQuota: decided.addOnsKeptForTheirQuota,
        creditCurrency: currency,
        dueNet: Math.max(balance, 0),
        creditToAccountNet: Math.max(-balance, 0),
        openPeriods: account.openPeriods,
        warnings,
    };
}

/**
 * What the end of each of `endings` credits, and what the change charges first
 * for them: from one read of the account where it charges them alone. One that
 * ends before the change is credited from its own end on.
 */
async function accountOfEndings(
    { charges }: AddOnsOfAPlanChangePorts,
    { tenantId, at, chargesFirst, leftBehind = null, keepsVersion }: ChargedFirst,
    endings: readonly DecidedEnding[],
): Promise<AccountBeforeAddOnsEnd> {
    const credits = new Map<string, CreditOfAnEnd>();
    if (!charges) return { credits, openPeriods: null };
    const ending: Running[] = [];
    const endedBefore: string[] = [];
    for (const { addOn, endsAt = at } of endings) {
        if (endsAt >= at) {
            ending.push(addOn);
            continue;
        }
        const { subscriptionBundleId: id } = addOn;
        endedBefore.push(id);
        const credit = await charges.creditOfEnding(tenantId, [id], endsAt, {
            chargesBefore: true,
        });
        credits.set(id, credit);
    }
    const takesAMovesPlace = leftBehind !== null && !keepsVersion;
    if (chargesFirst === 'whatEnds' && (ending.length > 0 || takesAMovesPlace)) {
        const named = ending.map(({ subscriptionBundleId, label: bundleName }) => ({
            subscriptionBundleId,
            bundleName,
        }));
        const account = await charges.accountBeforeAddOnsEndAt(tenantId, named, at, {
            takesAMovesPlace,
            sinceAMove: endedBefore,
        });
        return {
            credits: new Map([...credits, ...(account?.credits ?? [])]),
            openPeriods: account?.openPeriods ?? null,
        };
    }
    const chargesBefore = chargesFirst === 'everything';
    for (const { subscriptionBundleId: id } of ending) {
        credits.set(id, await charges.creditOfEnding(tenantId, [id], at, { chargesBefore }));
    }
    return { credits, openPeriods: null };
}

/** The hint for an add-on that stays for its quota alone. */
function keptForItsQuotaHint({
    bundleName,
    coveredBy,
}: AddOnKeptForItsQuotaView): PlanChangePreviewIssue {
    return {
        code: BILLING_ERROR_CODES.ADD_ON_FEATURES_IN_PLAN,
        message: `${coveredBy} already includes every feature of ${bundleName}. ${bundleName} carries on for the quota it adds.`,
        params: { bundleName, coveredBy },
    };
}

/** The hint for an add-on a change ends: with what it credits, or that nothing is left to credit. */
const changeEndingHint: EndingHint = (bundleName, coveredBy, credit) =>
    endingHint(credit, {
        nothing: {
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
            message: `${bundleName} is included in ${coveredBy}, so your add-on ends with this change.`,
            params: { bundleName, coveredBy },
        },
        credited: (creditNet, currency) => ({
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE,
            message: `${bundleName} is included in ${coveredBy}. Your add-on ends with this change, and we credit you ${creditNet} ${currency} for the time after that.`,
            params: { bundleName, coveredBy, creditNet, currency },
        }),
    });

/**
 * The hint for an add-on that ended on `date`, before the change: the replacement
 * of the version left was to include it from then on.
 */
const endedOnADateHint =
    (date: string): EndingHint =>
    (bundleName, coveredBy, credit) => {
        const hint = endingHint(credit, {
            nothing: {
                code: BILLING_ERROR_CODES.ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT,
                message: `${bundleName} was to be included in ${coveredBy} from ${date}, as your current version is retired. Your add-on therefore ends as of that day. If your new choice does not include it, you can book it again afterwards.`,
                params: { bundleName, coveredBy, date },
            },
            credited: (creditNet, currency) => ({
                code: BILLING_ERROR_CODES.ADD_ON_ENDED_AT_RETIREMENT,
                message: `${bundleName} was to be included in ${coveredBy} from ${date}, as your current version is retired. Your add-on therefore ends as of that day, and we credit you ${creditNet} ${currency} for the time after that. If your new choice does not include it, you can book it again afterwards.`,
                params: { bundleName, coveredBy, date, creditNet, currency },
            }),
        });
        return { ...hint, dayParams: ['date'] };
    };

/** The hint for an add-on a booking ends: with what it credits, or that nothing is left to credit. */
const bookingEndingHint: EndingHint = (bundleName, coveredBy, credit) =>
    endingHint(credit, {
        nothing: {
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT,
            message: `${coveredBy} includes every feature of ${bundleName}, so ${bundleName} ends with this booking.`,
            params: { bundleName, coveredBy },
        },
        credited: (creditNet, currency) => ({
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING,
            message: `${coveredBy} includes every feature of ${bundleName}. ${bundleName} ends with this booking, and ${creditNet} ${currency} of what you paid for it is credited.`,
            params: { bundleName, coveredBy, creditNet, currency },
        }),
    });

/**
 * The hint `credited` says with the credit written to the cent and its
 * currency, or `nothing` where no cent of it is credited or no currency is
 * known.
 */
function endingHint(
    credit: { creditNet: number; currency: string | null },
    hints: {
        nothing: PlanChangePreviewIssue;
        credited: (creditNet: string, currency: string) => PlanChangePreviewIssue;
    },
): PlanChangePreviewIssue {
    if (toCents(credit.creditNet) === 0 || credit.currency === null) return hints.nothing;
    return hints.credited(credit.creditNet.toFixed(2), credit.currency);
}
