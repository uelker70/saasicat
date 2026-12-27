// The add-ons a tenant chooses with its plan at onboarding, booked beside the
// plan the activation has just written. Chosen together, they are decided
// together and written together under the lock on the subscription
// (`BookingLock`): a checkout offer concluded or an add-on booked in another
// tab sees every one of them, or none.
//
// Each is written with the ends of the add-ons it holds whole, on the lock's
// transaction, so none is booked without what it replaces ending, and none
// ends without its replacement booked. A transaction cannot take back one
// booking of several, so where one of them cannot be written — refused, or an
// add-on it would end has moved since it was read — the whole selection rolls
// back and is written again without it; that one is named in a warning, by the
// code it was refused with, and can be booked again from the add-on page. A
// store that fails rolls the selection back, and nothing of it is booked. The
// plan stands either way: the add-ons are booked best effort beside it.
//
// The decision reads the subscription afresh. Where it is no longer what the
// activation wrote — another tab concluded an offer, changed the plan,
// scheduled a change or cancelled in between — the choice was priced against
// a subscription that is gone, and nothing is booked.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    OnboardingWarning,
    SubscriptionBundleRecord,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TransactionContext,
} from '@saasicat/core';

import {
    AddOnsBesideAChangeService,
    type SubscriptionBesideABooking,
} from './add-ons-beside-a-change.service.js';
import type { AddOnsOfAChosenBooking } from './add-ons-a-plan-change-ends.js';
import { BookingLock, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { resolvePlanCalendar } from './bundle-period.js';
import {
    addOnMovedMeanwhile,
    addOnNotWritten,
    addOnRefused,
    addOnsNotAvailable,
    codedRefusalIn,
    type AddOnChosen,
} from './onboarding-warnings.js';
import {
    SubscriptionBundlesService,
    type AddBundleToSubscriptionInput,
    type AddOnSelectionInput,
} from './subscription-bundles.service.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';

/** What an activation wrote, which the add-ons chosen with it are booked beside. */
export interface ActivationWritten {
    readonly tenantId: string;
    /** The subscription as read before the activation wrote it. */
    readonly before: SubscriptionUsageRecord & { readonly id: string };
    /** The plan and the rhythm it wrote, as the store answered them. */
    readonly plan: string;
    readonly billingCycle: BillingCycle;
    /** The window it opened; null in a trial, which keeps the one it had. */
    readonly period: { readonly start: Date; readonly end: Date } | null;
    /** Its moment: when the add-ons chosen start, and those they hold whole end. */
    readonly at: Date;
    /** The zone it opened the window in. */
    readonly zone: string;
}

/** What booking the add-ons chosen did: how many were booked, and the warnings onboarding answers. */
export interface OnboardingAddOnsBooked {
    readonly bundlesAdded: number;
    readonly warnings: readonly OnboardingWarning[];
}

/** Why an add-on chosen at onboarding was not booked: its warning, once the add-on is named. */
type WhyNotBooked = (addOn: AddOnChosen) => OnboardingWarning;

/** Thrown on the lock's transaction where one add-on of the selection cannot be written: everything rolls back. */
class ChosenAddOnNotWritten extends Error {
    constructor(
        readonly place: number,
        readonly reason: WhyNotBooked,
    ) {
        super(`The add-on chosen in place ${place} could not be written`);
    }
}

/** Thrown by the decision where the subscription is no longer what the activation wrote. */
class NotAsActivated extends Error {}

/** A selection decided: what each add-on is booked with, and which are left out because the others cover them. */
interface SelectionDecided {
    readonly input: AddOnSelectionInput;
    /** By place, the add-ons refused before the lock, each with its reason. */
    readonly refused: ReadonlyMap<number, WhyNotBooked>;
    /** By place, the add-ons to book in turn, each with what it ends. */
    readonly turns: readonly {
        readonly place: number;
        readonly bundleVersionId: string;
        readonly ends: AddOnsOfAChosenBooking | null;
    }[];
}

@Injectable()
export class OnboardingAddOnsService {
    private readonly logger = new Logger(OnboardingAddOnsService.name);

    constructor(
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptionUsage: SubscriptionUsagePort,
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: AddOnsBesideAChangeService,
        // Optional: `SubscriptionBundleModule` is registered beside tenant
        // billing by the application, and without it nothing is booked.
        @Optional()
        @Inject(SubscriptionBundlesService)
        private readonly bookings: SubscriptionBundlesService | null = null,
    ) {}

    /**
     * Books the add-on versions `bundleVersionIds`, chosen with the plan
     * `activation` wrote, as one selection under the lock on the
     * subscription, and answers how many were booked and the warning for each
     * that was not.
     */
    async book(
        activation: ActivationWritten,
        bundleVersionIds: readonly string[],
    ): Promise<OnboardingAddOnsBooked> {
        if (bundleVersionIds.length === 0) return { bundlesAdded: 0, warnings: [] };
        const bookings = this.bookings;
        if (!bookings) {
            this.logger.warn(
                `Tenant ${activation.tenantId} chose add-ons at onboarding and none was booked: ` +
                    'SubscriptionBundleModule is not registered in the application.',
            );
            return { bundlesAdded: 0, warnings: [addOnsNotAvailable()] };
        }
        const { bundlesAdded, notBooked } = await this.bookAllBut(
            bookings,
            activation,
            bundleVersionIds,
            new Map(),
        );
        if (notBooked.size === 0) return { bundlesAdded, warnings: [] };
        const names = await this.namesOf(bookings, bundleVersionIds);
        return { bundlesAdded, warnings: warningsOf(bundleVersionIds, notBooked, names) };
    }

    /**
     * The names of the add-ons chosen, by version. The plan stands and the
     * others are booked by now, so a catalogue that cannot be read is logged
     * rather than thrown, and each add-on is named by its refusal, or by its
     * version's id.
     */
    private async namesOf(
        bookings: SubscriptionBundlesService,
        bundleVersionIds: readonly string[],
    ): Promise<ReadonlyMap<string, string>> {
        try {
            return await bookings.namesOf(bundleVersionIds);
        } catch (error) {
            this.logger.error(
                'The names of the add-ons not booked at onboarding could not be read, and the ' +
                    'answer names them by their refusal or their version.',
                error instanceof Error ? error.stack : String(error),
            );
            return new Map();
        }
    }

    /**
     * Books the selection under the lock, leaving out the add-ons in
     * `notBooked` with their reasons; where one more cannot be written, adds it
     * there and books the rest again. Each round leaves one more out, so it
     * ends by the number chosen.
     */
    private async bookAllBut(
        bookings: SubscriptionBundlesService,
        activation: ActivationWritten,
        bundleVersionIds: readonly string[],
        notBooked: Map<number, WhyNotBooked>,
    ): Promise<{
        readonly bundlesAdded: number;
        readonly notBooked: ReadonlyMap<number, WhyNotBooked>;
    }> {
        try {
            const { decided, written } = await this.lock.book(
                activation.tenantId,
                () => this.decide(bookings, activation, bundleVersionIds, notBooked),
                (selection, tx, running) =>
                    this.write(bookings, activation, selection, { tx, running }),
            );
            for (const [place, reason] of decided.refused) notBooked.set(place, reason);
            return { bundlesAdded: written, notBooked };
        } catch (error) {
            if (error instanceof ChosenAddOnNotWritten) {
                notBooked.set(error.place, error.reason);
                return this.bookAllBut(bookings, activation, bundleVersionIds, notBooked);
            }
            const reason = this.whyNoneWasBooked(activation.tenantId, error);
            for (const place of bundleVersionIds.keys()) {
                if (!notBooked.has(place)) notBooked.set(place, reason);
            }
            return { bundlesAdded: 0, notBooked };
        }
    }

    /**
     * What booking the add-ons chosen asks, as the subscription reads now: the
     * input each is booked with, those refused — on their own, for a feature
     * nothing brings, or covered by the plan and the others —, and what each of the rest ends in its turn. Those in `notBooked` are left
     * out. Throws `NotAsActivated` where the subscription moved on.
     */
    private async decide(
        bookings: SubscriptionBundlesService,
        activation: ActivationWritten,
        bundleVersionIds: readonly string[],
        notBooked: ReadonlyMap<number, WhyNotBooked>,
    ): Promise<SelectionDecided> {
        const now = await this.subscriptionUsage.findForTenant(activation.tenantId);
        if (!now || !isAsActivated(now, activation)) throw new NotAsActivated();
        const input = {
            ...selectionInput(activation, now.planVersion.features),
            featureNeeds: await bookings.featureNeedsOf(activation.tenantId),
            standingNames: await bookings.standingNames(),
        };
        const chosen = [...bundleVersionIds.entries()].filter(([place]) => !notBooked.has(place));
        // Chosen together, the add-ons are judged together, by the rule the
        // browser priced the choice by: one the plan and the others cover is
        // not booked, and where two cover each other the one the browser left
        // out of the price is the one left out here. One may bring what
        // another needs, whichever was chosen first. One refused on its own is
        // left out before the lock, so the selection is not written twice for
        // it; its booking refuses it again only where the catalogue moved in
        // between.
        const refusedByVersion = await bookings.refusedInSelection(
            chosen.map(([, id]) => id),
            input,
        );
        const refused = new Map<number, WhyNotBooked>();
        const toBook: (readonly [number, string])[] = [];
        for (const [place, id] of chosen) {
            const refusal = refusedByVersion.get(id);
            if (refusal) refused.set(place, (addOn) => addOnRefused(refusal, addOn));
            else toBook.push([place, id]);
        }
        const ends = await this.addOns.ofAnOnboardingSelection(
            besideOf(activation, input),
            toBook.map(([, id]) => id),
        );
        return {
            input,
            refused,
            turns: toBook.map(([place, bundleVersionId], turn) => ({
                place,
                bundleVersionId,
                ends: withPlacesOf(ends[turn] ?? null, toBook),
            })),
        };
    }

    /**
     * Books each add-on of `selection` in turn on the lock's transaction, and
     * ends what it holds whole beside it there. One its booking refuses, or
     * one whose ends moved, throws `ChosenAddOnNotWritten`; a store that fails
     * throws as it does. Answers how many were booked.
     */
    private async write(
        bookings: SubscriptionBundlesService,
        activation: ActivationWritten,
        selection: SelectionDecided,
        lock: {
            readonly tx: TransactionContext;
            readonly running: readonly SubscriptionBundleRecord[];
        },
    ): Promise<number> {
        const beside = besideOf(activation, selection.input);
        const chosenBooked = new Map<number, SubscriptionBundleRecord>();
        const input = {
            ...selection.input,
            bookedWith: selection.turns.map((turn) => turn.bundleVersionId),
        };
        for (const { place, bundleVersionId, ends } of selection.turns) {
            const booked = await this.bookOne(bookings, input, place, bundleVersionId, {
                at: activation.at,
                tx: lock.tx,
            });
            chosenBooked.set(place, booked);
            if (!ends) continue;
            const moved = await this.addOns.endBesideAChosenBooking(
                beside,
                booked,
                ends,
                { chosenBooked, recorded: activation.period !== null },
                lock,
            );
            if (moved.length > 0) throw new ChosenAddOnNotWritten(place, addOnMovedMeanwhile);
        }
        return chosenBooked.size;
    }

    /** Books one add-on of the selection on `tx`, or throws `ChosenAddOnNotWritten` with its refusal. */
    private async bookOne(
        bookings: SubscriptionBundlesService,
        input: Omit<AddBundleToSubscriptionInput, 'bundleVersionId'>,
        place: number,
        bundleVersionId: string,
        on: { readonly at: Date; readonly tx: TransactionContext },
    ): Promise<SubscriptionBundleRecord> {
        try {
            // The activation's moment, which its contract takes effect at
            // and the add-ons it ends end at.
            return await bookings.addBundleToSubscription(
                { ...input, bundleVersionId, startedAt: on.at },
                on.tx,
            );
        } catch (error) {
            // A refusal is the booking's answer before it writes anything;
            // anything else is the store's.
            const refusal = codedRefusalIn(error);
            if (!refusal) throw error;
            throw new ChosenAddOnNotWritten(place, (addOn) => addOnRefused(refusal, addOn));
        }
    }

    /** The reason given for every add-on not yet answered, where the selection could not be booked at all. */
    private whyNoneWasBooked(tenantId: string, error: unknown): WhyNotBooked {
        const refusal =
            error instanceof NotAsActivated
                ? { ...SUBSCRIPTION_CHANGED, params: {} }
                : codedRefusalIn(error);
        if (refusal) return (addOn) => addOnRefused(refusal, addOn);
        this.logger.error(
            `The add-ons tenant ${tenantId} chose at onboarding could not be written, and none ` +
                `was booked: ${String(error)}`,
        );
        return addOnNotWritten;
    }
}

/**
 * Whether `now` is still the subscription `activation` wrote: the same row,
 * on the plan and in the rhythm it wrote, with nothing scheduled — the
 * activation clears a scheduled change — and the cancellation it was claimed
 * against; outside a trial active, in the window it opened; in a trial in the
 * state and the window it kept. The version bound is not among them: the
 * add-ons are judged against whichever is bound now.
 */
function isAsActivated(now: SubscriptionUsageRecord, activation: ActivationWritten): boolean {
    const { before, period } = activation;
    return (
        now.id === before.id &&
        now.plan === activation.plan &&
        now.billingCycle === activation.billingCycle &&
        now.pendingPlan === null &&
        sameMoment(now.canceledAt, before.canceledAt) &&
        sameMoment(now.canceledEffectiveAt, before.canceledEffectiveAt) &&
        now.status === (period ? 'ACTIVE' : before.status) &&
        sameMoment(now.currentPeriodStart, period ? period.start : before.currentPeriodStart) &&
        sameMoment(now.currentPeriodEnd, period ? period.end : before.currentPeriodEnd)
    );
}

function sameMoment(a: Date | null | undefined, b: Date | null | undefined): boolean {
    return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}

/** What each add-on of the selection is booked with, beside the plan `activation` wrote at the version bound now. */
function selectionInput(
    activation: ActivationWritten,
    planFeatures: readonly string[],
): AddOnSelectionInput {
    const { before, period } = activation;
    return {
        subscriptionId: before.id,
        currentPlanKey: activation.plan,
        planFeatures,
        // Onboarding refuses an ended subscription, and a cancellation still
        // outstanding still caps the term.
        parentEndsAt: before.canceledEffectiveAt ?? before.canceledAt ?? null,
        // The add-on runs in step with the plan it is booked beside — the
        // plan whose window onboarding just opened.
        planCycle: activation.billingCycle,
        planPeriodStart: period?.start ?? null,
        planPeriodEnd: period?.end ?? null,
        // The window onboarding just opened decides, in the zone it opened it
        // in, not any anchor stored from the subscription's previous life —
        // the plan change reset the rhythm.
        planCalendar: resolvePlanCalendar({
            billingTimeZone: activation.zone,
            currentPeriodStart: period?.start ?? null,
        }),
        // The activation clears whatever was scheduled, and the decision
        // refuses a subscription that has a change scheduled since.
        plansAhead: [],
    };
}

/** The subscription the add-ons chosen are weighed beside. */
function besideOf(
    activation: ActivationWritten,
    input: AddOnSelectionInput,
): SubscriptionBesideABooking {
    return {
        tenantId: activation.tenantId,
        subscriptionId: input.subscriptionId,
        planKey: input.currentPlanKey,
        planFeatures: input.planFeatures,
        billingCycle: activation.billingCycle,
        at: activation.at,
        zone: activation.zone,
    };
}

/**
 * `ends`, with each add-on chosen before it that it ends named by its place
 * among all chosen rather than among those booked, as `write` keeps them.
 */
function withPlacesOf(
    ends: AddOnsOfAChosenBooking | null,
    toBook: readonly (readonly [number, string])[],
): AddOnsOfAChosenBooking | null {
    if (!ends) return null;
    return {
        ...ends,
        endsChosen: ends.endsChosen.map((ending) => ({
            ...ending,
            position: toBook[ending.position]?.[0] ?? ending.position,
        })),
    };
}

/** The warning for each add-on not booked, in the order chosen, each named as `names` does. */
function warningsOf(
    bundleVersionIds: readonly string[],
    notBooked: ReadonlyMap<number, WhyNotBooked>,
    names: ReadonlyMap<string, string>,
): OnboardingWarning[] {
    return [...bundleVersionIds.entries()].flatMap(([place, bundleVersionId]) => {
        const why = notBooked.get(place);
        const bundleName = names.get(bundleVersionId) ?? null;
        return why ? [why({ bundleVersionId, bundleName })] : [];
    });
}
