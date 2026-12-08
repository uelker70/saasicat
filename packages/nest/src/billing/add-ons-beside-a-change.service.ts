// What a change made now does to the add-ons running beside it, over the
// stores the module binds: a switch to another plan version — taking a newer
// one, or moving to a retirement's replacement before the date
// (`addOnsOfAPlanChange`) — and booking an add-on, or undoing the cancellation
// of one (`addOnsABookingEnds`), with the ending of those a booking holds
// whole once it is written. One reader for every change, so what a preview or
// an offer states and what the change that takes it ends are one answer.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    BundleRepository,
    BundleVersionRow,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { planNamed } from './add-on-covered.js';
import {
    addOnsOfABooking,
    addOnsOfAPlanChange,
    noAddOnsOf,
    type AddOnsOfAPlanChange,
} from './add-ons-a-plan-change-ends.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { bookingCancellationOf, type BookingCancellation } from './end-a-booking.js';
import {
    CoveredAddOnEndService,
    endWithTheChange,
    type CoveredAddOnsEnded,
} from './end-covered-add-ons.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';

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
        return { bookings, bundles: this.bundles, charges: this.charges };
    }
}
