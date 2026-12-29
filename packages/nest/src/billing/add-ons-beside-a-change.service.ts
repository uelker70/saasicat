// What a change made now does to the add-ons running beside it, over the
// stores the module binds: a switch to another plan version — taking a newer
// one, or moving to a retirement's replacement before the date
// (`addOnsOfAPlanChange`) — and booking an add-on, or undoing the cancellation
// of one (`addOnsABookingEnds`), with the ending of those a booking holds
// whole on the transaction it is written on. One reader for every change, so
// what a preview or an offer states and what the change that takes it ends are
// one answer.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { assertBillingCycle } from '@saasicat/core';
import type {
    BillingCycle,
    BookingVersionRead,
    BundleRepository,
    BundleVersionRow,
    PlanRepository,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import type { SubscriptionBundleSnapshot } from '../entitlement/entitlement.types.js';
import { momentBefore } from './a-change-a-run-makes.js';
import { planNamed } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    addOnsOfABooking,
    addOnsOfAPlanChange,
    addOnsOfAScheduledChange,
    addOnsOfASelection,
    noAddOnsOf,
    type AddOnChosenInTurn,
    type AddOnsOfAChosenBooking,
    type AddOnsOfAPlanChange,
    type BookingBesideAddOns,
    type WhatAChangeChargesFirst,
} from './add-ons-a-plan-change-ends.js';
import { grantedBy, runningAt } from './add-ons-running-at.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import { AnnouncedMoveService } from './announced-move.service.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import type { UnderTheBookingLock } from './booking-lock.js';
import { canBringForward, declaredEndOf, endBookingAt } from './end-a-booking.js';
import { standingNamesFrom } from './coverage-by-todays-names.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    featuresTheChangeBinds,
    scheduledChangeKeepsTheVersion,
} from './features-the-change-binds.js';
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
    /** The date of the next step due, for one made late (`PlanChangeBesideAddOns.until`). */
    readonly until?: Date | null;
    /** What the switch itself costs, net, before anything is credited. */
    readonly chargeNet: number;
    /** What whoever makes the switch charges before it; left out, nothing. */
    readonly chargesFirst?: WhatAChangeChargesFirst;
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

/** A booking written on the lock's transaction, as the add-ons it holds whole end beside it. */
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
    /**
     * Where each booking stood as the conclusion weighed it, by booking id:
     * the store ends it only while it still stands there (`whileOn`). One
     * moved onto another version or switch since was weighed by nobody
     * against the offer, and runs on. One left out ends wherever it stands.
     */
    readonly readOn?: ReadonlyMap<string, BookingVersionRead>;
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

/** What undoing a booking's cancellation does: the add-ons it ends. */
export interface ReactivationBesideAddOns {
    readonly addOns: AddOnsOfAPlanChange;
    /** False where the booking or its version cannot be read: the undoing refuses it. */
    readonly found: boolean;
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
        private readonly entitlements: Pick<
            EntitlementService,
            'invalidateTenant' | 'standingNames'
        > | null = null,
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
        // Where plan versions are retired: a change that takes the place of a
        // move that was due ends what that was to end, from its date.
        @Optional()
        @Inject(AnnouncedMoveService)
        private readonly announcedMoves: Pick<AnnouncedMoveService, 'leftBehindOn'> | null = null,
    ) {}

    /**
     * What the add-ons running beside `subscription` at `at` grant, each on
     * the version it runs on then: what `EntitlementService.computeLimitsAfter`
     * counts beside a plan version bound at that moment.
     */
    async grantedAt(
        subscription: VersionChangeBesideAddOns['subscription'],
        at: Date,
    ): Promise<SubscriptionBundleSnapshot[]> {
        const { id } = subscription;
        if (!this.bookings || !id) return [];
        const running = await runningAt(await this.stores(this.bookings), {
            subscription: { ...subscription, id },
            at,
        });
        return grantedBy(running);
    }

    /**
     * Which add-ons the switch `change` ends, which run on paid twice, what
     * each credits and what the switch then costs. A switch binds another
     * version always, so it is never a change of rhythm alone. One made in
     * place of a retirement's move that was due ends what that was to end as
     * well, from its date (`PlanChangeBesideAddOns.leftBehind`).
     */
    async ofVersionChange(change: VersionChangeBesideAddOns): Promise<AddOnsOfAPlanChange> {
        const { id } = change.subscription;
        if (!this.bookings || !id) return noAddOnsOf(change.chargeNet);
        return addOnsOfAPlanChange(await this.stores(this.bookings), {
            ...change,
            subscription: { ...change.subscription, id },
            target: {
                name: await planNamed(this.catalogs, change.target.planKey),
                features: change.target.features,
            },
            keepsVersion: false,
            leftBehind: await this.announcedMoves?.leftBehindOn(change.tenantId, change.at),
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
        return addOnsOfAScheduledChange(await this.stores(this.bookings), {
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
     * bookings running then, against the version the change binds, and those a
     * retirement's move due before was to end and nobody makes. A change
     * that keeps the plan and names no version keeps the version bound, and
     * ends nothing. Where no add-on runs then, no version is read, so one that
     * cannot be read stops no change that has nothing to end; where one runs
     * and it cannot be read, this throws (`featuresTheChangeBinds`).
     */
    async ofADueChange(due: DueChangeBesideAddOns): Promise<AddOnsOfAPlanChange> {
        const { subscription } = due;
        const { id, pendingPlan } = subscription;
        if (!this.bookings || !id || !pendingPlan) return noAddOnsOf(0);
        if (scheduledChangeKeepsTheVersion(subscription)) return noAddOnsOf(0);
        const running = await this.bookings.listActiveBySubscription(id, due.at);
        if (running.length === 0) return noAddOnsOf(0);
        const features = await featuresTheChangeBinds(subscription, {
            plans: this.plans,
            catalogs: this.catalogs,
        });
        if (features === null) return noAddOnsOf(0);
        const billingCycle = subscription.billingCycle;
        assertBillingCycle(billingCycle, `The subscription of tenant ${due.tenantId}`);
        return addOnsOfAScheduledChange(await this.stores(this.bookings), {
            tenantId: due.tenantId,
            subscription: { id, plan: subscription.plan, billingCycle },
            target: { name: await planNamed(this.catalogs, pendingPlan), features },
            keepsVersion: false,
            at: due.at,
            // Not a move told for the day of the change itself: from there on the
            // change says what holds.
            leftBehind: await this.announcedMoves?.leftBehindOn(due.tenantId, momentBefore(due.at)),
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
        if (!booking || !version) return { addOns: noAddOnsOf(0), found: false };
        return { addOns: await this.weigh(beside, version, subscriptionBundleId, 0), found: true };
    }

    /**
     * Ends the add-ons `addOns` names, where it names any, beside the
     * booking `written`, on the transaction it is written on, each while it
     * still stands on the version it was running on under the lock
     * (`lock.running`), and records each end there. Where one of them moved, or a store fails, this throws —
     * `SUBSCRIPTION_CHANGED` for a move, the store's own error otherwise — and
     * the booking rolls back with every end beside it: nothing is booked, and
     * nothing ends.
     */
    async endWith(
        beside: SubscriptionBesideABooking,
        addOns: AddOnsOfAPlanChange | null,
        written: BookingWritten,
        lock: UnderTheBookingLock,
    ): Promise<void> {
        if (!addOns || addOns.addOnsEnding.length === 0 || !this.ends) return;
        const version = await this.bundles?.findVersionById(written.bundleVersionId, lock.tx);
        await this.ends.endUnderTheLock(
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
            lock,
        );
    }

    /**
     * What booking the add-on versions `bundleVersionIds`, chosen together
     * at onboarding, one after the other in that order does to the add-ons
     * beside them (`addOnsOfASelection`): for each, the add-ons running it
     * ends, and those chosen before it that it holds whole, by their place in
     * `bundleVersionIds`. Null in the place of a version that cannot be read,
     * which ends nothing and holds nothing: its booking refuses it.
     */
    async ofAnOnboardingSelection(
        beside: SubscriptionBesideABooking,
        bundleVersionIds: readonly string[],
    ): Promise<(AddOnsOfAChosenBooking | null)[]> {
        const read: { readonly place: number; readonly version: BundleVersionRow }[] = [];
        for (const [place, id] of bundleVersionIds.entries()) {
            const version = await this.bundles?.findVersionById(id);
            if (version) read.push({ place, version });
        }
        const answered: (AddOnsOfAChosenBooking | null)[] = bundleVersionIds.map(() => null);
        if (read.length === 0) return answered;
        const turns = this.bookings
            ? await addOnsOfASelection(await this.stores(this.bookings), {
                  ...(await this.bookingBeside(beside)),
                  chosen: read.map(({ version }) => chosenInTurn(version, beside)),
              })
            : read.map(({ version }) => ({
                  bundleVersionId: version.id,
                  addOns: noAddOnsOf(0),
                  endsChosen: [],
              }));
        // Each turn back in the place its version was chosen in.
        const placeOf = read.map(({ place }) => place);
        turns.forEach(({ endsChosen, ...turn }, at) => {
            answered[placeOf[at] ?? at] = {
                ...turn,
                endsChosen: endsChosen.map((ending) => ({
                    ...ending,
                    position: placeOf[ending.position] ?? ending.position,
                })),
            };
        });
        return answered;
    }

    /**
     * Ends the add-ons `turn` names beside `booked`, one of the add-ons chosen
     * at onboarding, on the lock's transaction, each while it still stands
     * where it was read under the lock (`lock.running`) — one chosen before it
     * where it was booked (`chosenBooked`, by place) — and records each end
     * there. Answers the ids of those that moved instead: the caller does not
     * book `booked` then, and rolls back. A store that fails throws.
     */
    async endBesideAChosenBooking(
        beside: SubscriptionBesideABooking,
        booked: SubscriptionBundleRecord,
        turn: AddOnsOfAChosenBooking,
        written: {
            readonly chosenBooked: ReadonlyMap<number, SubscriptionBundleRecord>;
            readonly recorded: boolean;
        },
        lock: UnderTheBookingLock,
    ): Promise<readonly string[]> {
        const ofRunning = turn.addOns.addOnsEnding.map((addOn) => ({
            ...addOn,
            readOn: lock.running.find((one) => one.id === addOn.subscriptionBundleId),
        }));
        const ofChosen = turn.endsChosen.map(({ position, bundleName, coveredBy }) => {
            const chosen = written.chosenBooked.get(position);
            // A choice ends only one chosen before it, and each is booked in
            // its turn or the selection is written again without it.
            if (!chosen) throw new Error(`The add-on chosen in place ${position} is not booked.`);
            return { subscriptionBundleId: chosen.id, bundleName, coveredBy, readOn: chosen };
        });
        if (!this.ends || ofRunning.length + ofChosen.length === 0) return [];
        const version = await this.bundles?.findVersionById(booked.bundleVersionId, lock.tx);
        const { changed } = await this.ends.end(
            {
                tenantId: beside.tenantId,
                subscriptionId: beside.subscriptionId,
                addOns: [...ofRunning, ...ofChosen],
                at: beside.at,
                by: { kind: 'booking', bundleKey: version?.bundleKey ?? booked.bundleVersionId },
                recorded: written.recorded,
            },
            lock.tx,
        );
        return changed;
    }

    /**
     * Ends the add-ons a checkout offer includes whole, once its conclusion is
     * committed: each booking ends at `asked.at` — one with no cancellation is
     * cancelled for it, one cancelled for a later day has that day brought
     * forward where the store can — and one that ends by then already is left
     * as it is, so a second call writes nothing. Nothing is recorded, since no
     * contract charged them before the offer's, and nothing is credited. One
     * that stands on another version or switch than the conclusion weighed it
     * on (`asked.readOn`) is not ended.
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
                const ends =
                    booking !== undefined &&
                    (await this.endsBy(booking, asked, asked.readOn?.get(id)));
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

    /**
     * Whether `booking` runs no further than `asked.at`, once ended where it
     * would run on — written only while it stands where `whileOn` says it was
     * weighed, where that is named.
     */
    private async endsBy(
        booking: SubscriptionBundleRecord,
        { at, now }: Pick<AddOnsToEndWithAConclusion, 'at' | 'now'>,
        whileOn: BookingVersionRead | undefined,
    ): Promise<boolean> {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= at) return true;
        const declared = declaredEndOf(booking);
        if (declared && !canBringForward(this.bookings!, booking)) return false;
        return endBookingAt(this.bookings!, booking, declared, at, { canceledAt: now, whileOn });
    }

    private async weigh(
        beside: SubscriptionBesideABooking,
        version: BundleVersionRow,
        subscriptionBundleId: string | null,
        chargeNet: number,
    ): Promise<AddOnsOfAPlanChange> {
        if (!this.bookings) return noAddOnsOf(chargeNet);
        return addOnsOfABooking(await this.stores(this.bookings), {
            ...(await this.bookingBeside(beside)),
            added: {
                label: version.label,
                features: version.features,
                subscriptionBundleId: subscriptionBundleId ?? undefined,
            },
            chargeNet,
        });
    }

    /** `beside` as the add-ons running are weighed against a booking on it. */
    private async bookingBeside(
        beside: SubscriptionBesideABooking,
    ): Promise<Omit<BookingBesideAddOns, 'added' | 'chargeNet'>> {
        return {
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
            at: beside.at,
            zone: beside.zone,
        };
    }

    /** What every reading of the add-ons beside a change reads through. */
    private async stores(bookings: SubscriptionBundleRepository) {
        return {
            standingNames: await standingNamesFrom(this.entitlements),
            bookings,
            bundles: this.bundles,
            charges: this.charges,
            addOnsAhead: this.addOnsAhead,
        };
    }
}

/** `version`, chosen beside `beside`'s plan, as it runs once booked: in the plan's rhythm, as onboarding books it. */
function chosenInTurn(
    version: BundleVersionRow,
    beside: SubscriptionBesideABooking,
): AddOnChosenInTurn {
    return {
        bundleVersionId: version.id,
        label: version.label,
        features: version.features,
        quotas: version.quotas,
        priceNet: resolveBundlePriceNet(version, beside.planKey, beside.billingCycle) ?? 0,
        billingCycle: beside.billingCycle,
    };
}
