// What a change made now does to the add-ons running beside it, over the
// stores the module binds: a switch to another plan version — taking a newer
// one, or moving to a retirement's replacement before the date
// (`addOnsOfAPlanChange`) — and booking an add-on, or undoing the cancellation
// of one (`addOnsABookingEnds`), with the ending of those a booking holds
// whole once it is written. One reader for every change, so what a preview or
// an offer states and what the change that takes it ends are one answer.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { assertBillingCycle } from '@saasicat/core';
import type {
    BillingCycle,
    BundleRepository,
    BundleVersionRow,
    PlanRepository,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { planNamed } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    addOnsOfABooking,
    addOnsOfAPlanChange,
    addOnsOfAScheduledChange,
    noAddOnsOf,
    type AddOnsOfAPlanChange,
} from './add-ons-a-plan-change-ends.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import {
    bookingCancellationOf,
    canBringForward,
    declaredEndOf,
    endBookingAt,
    type BookingCancellation,
} from './end-a-booking.js';
import {
    CoveredAddOnEndService,
    endWithTheChange,
    type CoveredAddOnsEnded,
} from './end-covered-add-ons.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { featuresTheChangeBinds } from './features-the-change-binds.js';
import type { PlansAheadSubject } from './plans-ahead.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { ADD_ONS_AHEAD_TOKEN } from './tenant-billing.tokens.js';

/** A switch to another version made now, as the add-ons beside it are weighed against it. */
export interface VersionChangeBesideAddOns {
    readonly tenantId: string;
    /** Null where the store names no subscription id: then no booking is read, and none ends. */
    readonly subscription: {
        readonly id: string | null;
        readonly plan: string;
        readonly billingCycle: BillingCycle;
    };
    /** The plan version switched to: its plan, and the features it grants. */
    readonly target: { readonly planKey: string; readonly features: readonly string[] };
    readonly at: Date;
    /** What the switch itself costs, net, before anything is credited. */
    readonly chargeNet: number;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/** A scheduled change the run makes now, as the add-ons beside it are weighed against it. */
export interface DueChangeBesideAddOns {
    readonly tenantId: string;
    /** The subscription as read before the change is written, with the change it scheduled. */
    readonly subscription: PlansAheadSubject;
    /** The moment the change takes effect, which each add-on it includes ends at. */
    readonly at: Date;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/** The subscription a booking is made on, as the add-ons beside it are weighed. */
export interface SubscriptionBesideABooking {
    readonly tenantId: string;
    readonly subscriptionId: string;
    /** The plan's key, and the features of the version it is bound to. */
    readonly planKey: string;
    readonly planFeatures: readonly string[];
    readonly billingCycle: BillingCycle;
    /** The moment of the booking: the booking's start, and the end of each add-on it ends. */
    readonly at: Date;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/** A booking written, as the add-ons it holds whole are ended after it. */
export interface BookingWritten {
    readonly kind: 'booking' | 'reactivation';
    /** The add-on version it books, whose key the record of each end names. */
    readonly bundleVersionId: string;
    /**
     * Whether the ends are recorded for the account to credit: where a
     * contract is written for the booking. A trial without one was charged
     * nothing, and its add-ons end with nothing to credit.
     */
    readonly recorded: boolean;
    /**
     * What the booking is taken back to where the add-ons cannot all be
     * ended: a new booking ends at the moment it began, and so is never
     * charged; one whose cancellation was undone gets that cancellation again.
     */
    readonly takesBackTo: BookingCancellation;
}

/** The add-ons a concluded checkout offer includes whole, as they are ended once it is committed. */
export interface AddOnsToEndWithAConclusion {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriptionBundleIds: readonly string[];
    /** When they end: now, or the later moment the offer's contract takes effect. */
    readonly at: Date;
    /** Now: when a cancellation for that later moment is declared. */
    readonly now: Date;
}

/** What ending them did, by booking id. */
export interface AddOnsEndedWithAConclusion {
    /** Those that run no further than the moment asked: ended now, or already by then. */
    readonly ended: readonly string[];
    /**
     * Those not ended: moved or gone meanwhile, left after a store failed, or
     * cancelled for later where the store cannot bring that forward. One
     * still running runs on with no line in the contract, and is not charged.
     */
    readonly notEnded: readonly string[];
}

/** What undoing a booking's cancellation does: the add-ons it ends, and the cancellation it undoes. */
export interface ReactivationBesideAddOns {
    readonly addOns: AddOnsOfAPlanChange;
    /** Null where the booking or its version cannot be read: the undoing refuses it. */
    readonly undoes: BookingCancellation | null;
}

@Injectable()
export class AddOnsBesideAChangeService {
    private readonly logger = new Logger(AddOnsBesideAChangeService.name);

    constructor(
        // Optional: without bookings no add-on runs, and nothing ends.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Optional: without the journal the add-ons still end, and nothing is
        // credited.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // Optional: without the catalogue the plan is named by its key.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // Optional: without it nothing is ended.
        @Optional()
        @Inject(CoveredAddOnEndService)
        private readonly ends: CoveredAddOnEndService | null = null,
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'invalidateTenant'> | null = null,
        // Where the version a scheduled change binds is read
        // (`featuresTheChangeBinds`). Optional as everywhere the plan
        // versions are read; a change that names one cannot be weighed
        // without it.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        // Where add-on versions are retired: a booking told of one runs on
        // the replacement from its date, and is weighed by it at a change
        // that lands then. Bound beside the retirements in this module;
        // without them no booking is moved, and none is read so.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
    ) {}

    /**
     * Which add-ons the switch `change` ends, which run on paid twice, what
     * each credits and what the switch then costs. A switch binds another
     * version always, so it is never a change of rhythm alone.
     */
    async ofVersionChange(change: VersionChangeBesideAddOns): Promise<AddOnsOfAPlanChange> {
        const { id } = change.subscription;
        if (!this.bookings || !id) return noAddOnsOf(change.chargeNet);
        return addOnsOfAPlanChange(this.stores(this.bookings), {
            ...change,
            subscription: { ...change.subscription, id },
            target: {
                name: await planNamed(this.catalogs, change.target.planKey),
                features: change.target.features,
            },
            keepsVersion: false,
        });
    }

    /**
     * Which add-ons a switch to another version scheduled for `change.at` ends
     * at that moment (`addOnsOfAScheduledChange`), and which run on to their
     * own day — as things stand when it is read.
     */
    async ofScheduledVersionChange(
        change: VersionChangeBesideAddOns,
    ): Promise<AddOnsOfAPlanChange> {
        const { id } = change.subscription;
        if (!this.bookings || !id) return noAddOnsOf(0);
        return addOnsOfAScheduledChange(this.stores(this.bookings), {
            ...change,
            subscription: { ...change.subscription, id },
            target: {
                name: await planNamed(this.catalogs, change.target.planKey),
                features: change.target.features,
            },
            keepsVersion: false,
        });
    }

    /**
     * Which add-ons the change `due.subscription` scheduled ends now that the
     * run makes it, at `due.at` (`addOnsOfAScheduledChange`): read from the
     * bookings running then, against the version the change binds. A change
     * that keeps the plan and names no version keeps the version bound, and
     * ends nothing. Where no add-on runs then, no version is read, so one that
     * cannot be read stops no change that has nothing to end; where one runs
     * and it cannot be read, this throws (`featuresTheChangeBinds`).
     */
    async ofADueChange(due: DueChangeBesideAddOns): Promise<AddOnsOfAPlanChange> {
        const { subscription } = due;
        const { id, pendingPlan } = subscription;
        if (!this.bookings || !id || !pendingPlan) return noAddOnsOf(0);
        const keepsVersion =
            (subscription.pendingChangeVersionId ?? null) === null &&
            pendingPlan === subscription.plan;
        if (keepsVersion) return noAddOnsOf(0);
        const running = await this.bookings.listActiveBySubscription(id, due.at);
        if (running.length === 0) return noAddOnsOf(0);
        const features = await featuresTheChangeBinds(subscription, {
            plans: this.plans,
            catalogs: this.catalogs,
        });
        if (features === null) return noAddOnsOf(0);
        const billingCycle = subscription.billingCycle;
        assertBillingCycle(billingCycle, `The subscription of tenant ${due.tenantId}`);
        return addOnsOfAScheduledChange(this.stores(this.bookings), {
            tenantId: due.tenantId,
            subscription: { id, plan: subscription.plan, billingCycle },
            target: { name: await planNamed(this.catalogs, pendingPlan), features },
            keepsVersion: false,
            at: due.at,
            chargeNet: 0,
            zone: due.zone,
        });
    }

    /**
     * What booking the add-on version `bundleVersionId` does to the add-ons
     * beside it, charged `chargeNet` for it now. Nothing where the version
     * cannot be read: the booking refuses it.
     */
    async ofBooking(
        beside: SubscriptionBesideABooking,
        bundleVersionId: string,
        chargeNet: number,
    ): Promise<AddOnsOfAPlanChange> {
        const version = await this.bundles?.findVersionById(bundleVersionId);
        if (!version) return noAddOnsOf(chargeNet);
        return this.weigh(beside, version, null, chargeNet);
    }

    /**
     * What undoing the cancellation of the booking `subscriptionBundleId`
     * does to the add-ons beside it. Nothing is charged for it again, so
     * whatever it credits goes to the account. A booking of another
     * subscription is one that cannot be read: the id comes from the caller,
     * and weighing a stranger's add-on against this tenant's would answer
     * with something about it.
     */
    async ofReactivation(
        beside: SubscriptionBesideABooking,
        subscriptionBundleId: string,
    ): Promise<ReactivationBesideAddOns> {
        const found = await this.bookings?.findById(subscriptionBundleId);
        const booking = found?.subscriptionId === beside.subscriptionId ? found : null;
        const version = booking && (await this.bundles?.findVersionById(booking.bundleVersionId));
        if (!booking || !version) return { addOns: noAddOnsOf(0), undoes: null };
        return {
            addOns: await this.weigh(beside, version, subscriptionBundleId, 0),
            undoes: bookingCancellationOf(booking),
        };
    }

    /**
     * Ends the add-ons `addOns` names, once the booking is written, and
     * answers the bookings ended. Where one of them moved since it was read,
     * or a store fails, the ones ended go back and so does the booking
     * (`endWithTheChange`); where the booking cannot be taken back, it stands
     * with every add-on running.
     */
    async endWith(
        beside: SubscriptionBesideABooking,
        addOns: AddOnsOfAPlanChange,
        written: BookingWritten,
    ): Promise<readonly BookingCancellation[]> {
        if (addOns.addOnsEnding.length === 0) return [];
        const version = await this.bundles?.findVersionById(written.bundleVersionId);
        return endWithTheChange(
            this.ends,
            {
                logger: this.logger,
                entitlements: { invalidateTenant: (id) => this.entitlements?.invalidateTenant(id) },
            },
            {
                tenantId: beside.tenantId,
                subscriptionId: beside.subscriptionId,
                addOns: addOns.addOnsEnding,
                at: beside.at,
                by: {
                    kind: written.kind,
                    bundleKey: version?.bundleKey ?? written.bundleVersionId,
                },
                recorded: written.recorded,
            },
            {
                what: `an add-on ${written.kind}`,
                takeBack: () => this.takeBack(beside.tenantId, written.takesBackTo),
            },
        );
    }

    /**
     * Ends the add-ons `booked`, a booking onboarding has just written, holds
     * whole, and answers the warnings onboarding reports. Onboarding takes
     * nothing back — its add-ons are booked best effort beside the plan — so
     * one that moved meanwhile, or that a failing store left running, keeps
     * running and is named.
     */
    async endBesideAnOnboardingBooking(
        beside: SubscriptionBesideABooking,
        booked: SubscriptionBundleRecord,
        recorded: boolean,
    ): Promise<readonly string[]> {
        if (!this.ends) return [];
        let ended: CoveredAddOnsEnded;
        try {
            const version = await this.bundles?.findVersionById(booked.bundleVersionId);
            if (!version) return [];
            const addOns = await this.weigh(beside, version, booked.id, 0);
            ended = await this.ends.end({
                tenantId: beside.tenantId,
                subscriptionId: beside.subscriptionId,
                addOns: addOns.addOnsEnding,
                at: beside.at,
                by: { kind: 'booking', bundleKey: version.bundleKey },
                recorded,
            });
        } catch (error) {
            ended = { ended: [], changed: [], stoppedBy: { error } };
        }
        if (ended.ended.length > 0) this.entitlements?.invalidateTenant(beside.tenantId);
        const warnings = ended.changed.map(
            (id) =>
                `Booking '${id}' changed while onboarding booked '${booked.bundleVersionId}', and keeps running.`,
        );
        if (!ended.stoppedBy) return warnings;
        this.logger.error(
            `The add-ons '${booked.bundleVersionId}' of tenant ${beside.tenantId} includes could ` +
                `not all be ended with its booking, and those not ended keep running: ` +
                String(ended.stoppedBy.error),
        );
        return [
            ...warnings,
            `Not every add-on '${booked.bundleVersionId}' includes could be ended with its booking; those not ended keep running.`,
        ];
    }

    /**
     * Ends the add-ons a checkout offer includes whole, once its conclusion is
     * committed: each booking ends at `asked.at` — one with no cancellation is
     * cancelled for it, one cancelled for a later day has that day brought
     * forward where the store can — and one that ends by then already is left
     * as it is, so a second call writes nothing. Nothing is recorded, since no
     * contract charged them before the offer's, and nothing is credited.
     *
     * Never throws for a store, and never takes the conclusion back: what is
     * not ended runs on, uncharged since the contract names no line for it,
     * and the log names it.
     */
    async endWithAConclusion(
        asked: AddOnsToEndWithAConclusion,
    ): Promise<AddOnsEndedWithAConclusion> {
        const ended: string[] = [];
        const notEnded: string[] = [];
        try {
            const bookings = this.bookings
                ? await this.bookings.listBySubscription(asked.subscriptionId)
                : [];
            for (const id of asked.subscriptionBundleIds) {
                const booking = bookings.find((one) => one.id === id);
                const ends = booking !== undefined && (await this.endsBy(booking, asked));
                (ends ? ended : notEnded).push(id);
            }
        } catch (error) {
            const tried = new Set([...ended, ...notEnded]);
            notEnded.push(...asked.subscriptionBundleIds.filter((id) => !tried.has(id)));
            this.logger.error(
                `The add-ons a checkout offer concluded for tenant ${asked.tenantId} includes could ` +
                    'not all be ended, and those not ended run on without being charged: ' +
                    String(error),
            );
        }
        if (ended.length > 0) this.entitlements?.invalidateTenant(asked.tenantId);
        return { ended, notEnded };
    }

    /** Whether `booking` runs no further than `asked.at`, once ended where it would run on. */
    private async endsBy(
        booking: SubscriptionBundleRecord,
        { at, now }: Pick<AddOnsToEndWithAConclusion, 'at' | 'now'>,
    ): Promise<boolean> {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= at) return true;
        const declared = declaredEndOf(booking);
        if (declared && !canBringForward(this.bookings!, booking)) return false;
        return endBookingAt(this.bookings!, booking, declared, at, now);
    }

    /**
     * Writes the cancellation `to` onto its booking, which runs uncancelled
     * since it was booked or its cancellation undone; whether that was
     * written. A store that refuses or fails leaves the booking running, and
     * the log names it.
     */
    private async takeBack(tenantId: string, to: BookingCancellation): Promise<boolean> {
        const { subscriptionBundleId, canceledAt, canceledEffectiveAt } = to;
        let why = 'the booking store is not bound';
        if (this.bookings && canceledAt) {
            try {
                await this.bookings.cancel(subscriptionBundleId, {
                    canceledAt,
                    canceledEffectiveAt: canceledEffectiveAt ?? canceledAt,
                });
                return true;
            } catch (error) {
                why = String(error);
            }
        }
        this.logger.error(
            `Booking ${subscriptionBundleId} of tenant ${tenantId} could not be taken back, ` +
                `and stands with every add-on it includes running: ${why}`,
        );
        return false;
    }

    private async weigh(
        beside: SubscriptionBesideABooking,
        version: BundleVersionRow,
        subscriptionBundleId: string | null,
        chargeNet: number,
    ): Promise<AddOnsOfAPlanChange> {
        if (!this.bookings) return noAddOnsOf(chargeNet);
        return addOnsOfABooking(this.stores(this.bookings), {
            tenantId: beside.tenantId,
            subscription: {
                id: beside.subscriptionId,
                plan: beside.planKey,
                billingCycle: beside.billingCycle,
            },
            plan: {
                name: await planNamed(this.catalogs, beside.planKey),
                features: beside.planFeatures,
            },
            added: {
                label: version.label,
                features: version.features,
                subscriptionBundleId: subscriptionBundleId ?? undefined,
            },
            at: beside.at,
            chargeNet,
            zone: beside.zone,
        });
    }

    /** What every reading of the add-ons beside a change reads through. */
    private stores(bookings: SubscriptionBundleRepository) {
        return {
            bookings,
            bundles: this.bundles,
            charges: this.charges,
            addOnsAhead: this.addOnsAhead,
        };
    }
}
