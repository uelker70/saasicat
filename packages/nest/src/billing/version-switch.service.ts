// Taking a version offer: the switch to a newer version of the subscriber's
// own plan (`SC-SUB-021`).
//
// The offer decides and this carries it out. The offer is read again here
// rather than taken from the page: the caller names the version it was shown,
// and the switch goes ahead only while that is still the version offered — a
// version published, ended or taken in between, or a subscription that moved,
// is refused with the offer as it now stands. The write holds the row to what
// the decision was read from — the version bound, nothing scheduled, the
// cancellation — and binds the version named or nothing, so a change landing
// between the read and the write is refused rather than written over.
//
// What kind of offer it is decides how it is taken. An improvement and one
// that costs more for more apply at once, on the plan and in the rhythm the
// subscription has, and keep its term and its period. What that costs is the
// charge journal's to say, not this service's: a successor contract taking
// effect inside a paid period is charged the difference where its plan line is
// dearer, and nothing where it is not (`SC-CHG-020`, `SC-PRIC-109`) — so an
// improvement is free, and a version dearer only in the rhythm the subscriber
// does not pay in costs them nothing either. One that takes something away is
// scheduled for the end of the term like a downgrade, bound to the version
// offered, and refused like one while today's usage of a quota it lowers would
// not fit what the subscriber then has, its add-ons and special limits
// included — and where that version stops being sold before the term ends,
// since it could not be bound then.
//
// A switch made now ends the add-ons the version offered includes whole, as a
// plan change made now does (`SC-CHG-029`): each end recorded and the booking
// ended once the switch is written, the contract written after them naming
// each, and the journal crediting their rest on the invoice of the switch.
// The offer named them; the page that showed it may name the ones it showed,
// and an offer that ends others by now is refused with the offer as it stands.
// A switch scheduled for the end of the term cancels nothing: the add-ons it
// includes end when the run makes it (`PendingPlanMaterializationService`),
// and until then they run and are paid for.

import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import type {
    BillingCycle,
    ImmediatePlanChangeInput,
    PlanCatalogSettings,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionWritePort,
    TransactionContext,
    UsageSnapshotPort,
    VersionOfferTerms,
    VersionSwitchResult,
} from '@saasicat/core';
import { BILLING_ERROR_CODES, installationZoneOf, isVersionActiveAt } from '@saasicat/core';

import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { freezeOrTakeBack } from './contract-or-take-back.js';
import { endsTheAddOnsShown } from './add-ons-a-plan-change-ends.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { BookingLock, type UnderTheBookingLock } from './booking-lock.js';
import { CoveredAddOnEndService, type EndedBooking } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import { quotaOverTargetBlockers } from './quota-over-target.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import {
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    USAGE_SNAPSHOT_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { VersionOfferService } from './version-offer.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';

@Injectable()
export class VersionSwitchService {
    private readonly logger = new Logger(VersionSwitchService.name);

    constructor(
        @Inject(VersionOfferService) private readonly offers: VersionOfferService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(USAGE_SNAPSHOT_PORT_TOKEN) private readonly usage: UsageSnapshotPort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // What a switch scheduled now records as agreed, and the zone a
        // refusal's days are read in. Optional only so a test can build the
        // service directly; the platform always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings:
            (AgreementSettings & Pick<PlanCatalogSettings, 'timeZone'>) | null = null,
        // Ends the add-ons a switch made now includes; without it they run on.
        @Optional()
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // The lock a switch is written under; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Reads the add-ons that run on beside a version taken at the end of
        // the term; the module always provides it.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: Pick<AddOnsBesideAChangeService, 'grantedAt'>,
    ) {}

    /**
     * Takes the offer of `planVersionId`, provided it is still the one offered.
     * `recordsWhatStands` is the caller's record of a switch made — its audit
     * entry — for a switch that stands without its contract, which is refused
     * once that is written (`PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`).
     * `addOnsShown` are the bookings the page said would end, where it names
     * them: the switch goes ahead only while the offer ends those and no
     * other, as it does the version.
     *
     * Decided before the lock on the subscription and written under it, while
     * the subscription and the add-ons running are as the decision read them
     * (`BookingLock.writeAsDecided`); otherwise refused with
     * `SUBSCRIPTION_CHANGED`, nothing written.
     */
    async take(
        tenantId: string,
        planVersionId: string,
        now = new Date(),
        recordsWhatStands: (result: VersionSwitchResult) => Promise<void> = async () => {},
        addOnsShown?: readonly string[],
    ): Promise<VersionSwitchResult> {
        const { decided, written } = await this.unlessUnclaimed(tenantId, now, () =>
            this.lock.writeAsDecided(
                tenantId,
                now,
                () => this.decide(tenantId, planVersionId, now, addOnsShown),
                ({ sub, offer, atTermEnd }, tx, running) =>
                    atTermEnd
                        ? this.scheduleAtTermEnd(tenantId, sub, offer, now, tx)
                        : this.switchNow(tenantId, sub, offer, now, { tx, running }),
            ),
        );
        if (!written) return resultOf(decided.offer, false, new Date(decided.offer.takesEffectAt));
        await this.contractOfTheSwitch(tenantId, decided, written, now, recordsWhatStands);
        return resultOf(decided.offer, true, now);
    }

    /** The switch `planVersionId` decided at `now`, before the lock, or its refusal, thrown. */
    private async decide(
        tenantId: string,
        planVersionId: string,
        now: Date,
        addOnsShown: readonly string[] | undefined,
    ): Promise<SwitchDecided> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        const offer = await this.offers.termsFor(tenantId, sub, now);
        if (
            offer?.offered.planVersionId !== planVersionId ||
            (addOnsShown && !endsTheAddOnsShown(offer, addOnsShown))
        ) {
            throw offerChanged(planVersionId, offer);
        }

        // Where contracts are frozen, a switch ends in one naming the tenant's
        // subscriber. Refused here, while nothing has moved, and asked of the
        // contract it ends in: from the end of the term where the switch waits
        // for it, or from today. A switch made today is one with its contract
        // (`SC-CHG-025`), so that contract is composed at the version offered
        // and checked whole; in a trial it ends in none, and asks for the party
        // alone.
        const atTermEnd = offer.class === 'takes-something-away';
        if (atTermEnd) {
            await this.refuseWhatCannotWaitForTheTerm(tenantId, sub, offer, now);
            await this.contractFreeze?.assertPartyFor(
                tenantId,
                intendedContractOf(sub, new Date(offer.takesEffectAt)),
            );
        } else {
            await this.contractFreeze?.assertContractFor(
                tenantId,
                { plan: sub.plan, planVersionId: offer.offered.planVersionId },
                contractUnlessTrialOf(sub, now),
                { endsAddOns: offer.addOnsEnding.map((ending) => ending.subscriptionBundleId) },
            );
        }
        return { sub, offer, atTermEnd };
    }

    /**
     * Writes the switch made now on the lock's transaction, and ends the
     * add-ons the version offered includes beside it, each while it stands
     * where it ran as read under the lock: what was written, and the bookings
     * ended. A write that claims nothing throws `SwitchNotClaimed`, and the
     * switch rolls back.
     */
    private async switchNow(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
        lock: UnderTheBookingLock,
    ): Promise<SwitchWritten> {
        const cycle = rhythmOf(sub);
        // A version gone since the offer was read is refused by the store with
        // the code the offer would have given.
        const change: ImmediatePlanChangeInput = {
            planId: sub.plan,
            cycle,
            // The term and the period stay as they are: nothing restarts.
            periodStart: null,
            periodEnd: null,
            timeZone: installationZoneOf(this.settings),
            nextStatus: null,
            expectedCanceledAt: sub.canceledAt ?? null,
            expectedPlanVersionId: offer.bound.planVersionId,
            keepsBoundVersion: false,
            quotedPlanVersionId: offer.offered.planVersionId,
            quotedVersionOnly: true,
        };
        const result = await answeringRefusals(
            () => this.subscriptionWrite.changePlanImmediate(tenantId, change, lock.tx),
            {},
            installationZoneOf(this.settings),
        );
        if (!result.claimed) throw new SwitchNotClaimed(offer);
        // The add-ons the version offered includes end with it, on its
        // transaction and before its contract, which credits them. A trial
        // was charged nothing, so their ends are not recorded.
        const ended =
            (await this.addOnEnds?.endUnderTheLock(
                {
                    tenantId,
                    subscriptionId: sub.id ?? null,
                    addOns: offer.addOnsEnding,
                    at: now,
                    by: { kind: 'version-switch', planKey: sub.plan },
                    recorded: sub.status !== 'TRIAL',
                },
                lock,
            )) ?? [];
        return { change, ended };
    }

    /**
     * The contract of a switch made now, once it has committed and the lock
     * is let go, as a booking's is: it reads through the contract, tax and
     * subscriber ports, which take no transaction. Where it cannot be
     * written, the switch is taken back with the add-ons it ended.
     */
    private async contractOfTheSwitch(
        tenantId: string,
        { sub, offer }: SwitchDecided,
        { change, ended }: SwitchWritten,
        now: Date,
        recordsWhatStands: (result: VersionSwitchResult) => Promise<void>,
    ): Promise<void> {
        // A trial commits to no period and is charged nothing; its contract is
        // frozen when it converts.
        if (sub.status === 'TRIAL') return;
        const ports = {
            contractFreeze: this.contractFreeze,
            writes: this.subscriptionWrite,
            entitlements: this.entitlements,
            logger: this.logger,
        };
        const recordCharges = (): Promise<void> =>
            recordChargesAfter(this.charges, tenantId, 'a version switch', this.logger);
        await freezeOrTakeBack(
            ports,
            tenantId,
            {
                plan: sub.plan,
                cycle: rhythmOf(sub),
                effectiveFrom: now,
                endsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
            },
            {
                read: sub,
                wrote: change,
                boundAfter: offer.offered.planVersionId,
                what: 'a version switch',
                putsBackWithIt: () => this.addOnEnds?.putBack(tenantId, ended) ?? Promise.resolve(),
            },
            async () => {
                await recordCharges();
                await recordsWhatStands(resultOf(offer, true, now));
            },
        );
        await recordCharges();
    }

    /**
     * Refused before a switch is scheduled for the end of the term: one the
     * subscription ends before, one the version offered stops being sold
     * before, and one today's usage would not fit.
     */
    private async refuseWhatCannotWaitForTheTerm(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
    ): Promise<void> {
        const takesEffectAt = new Date(offer.takesEffectAt);
        // A cancellation outstanding lands at the end of the term at the
        // latest, and a change due on a subscription that has ended is declined
        // when it comes due — so recording it would promise something that
        // never happens.
        const endsAt = sub.canceledEffectiveAt ?? sub.canceledAt ?? null;
        if (endsAt !== null && endsAt <= takesEffectAt) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.VERSION_SWITCH_AFTER_CANCELLATION,
                message:
                    'This subscription ends before this version would take effect, so it cannot be switched to.',
                params: {
                    canceledEffectiveAt: endsAt.toISOString(),
                    takesEffectAt: offer.takesEffectAt,
                },
            });
        }
        // Bound when the change comes due, so it has to be sold then.
        if (!isVersionActiveAt(offer.offered, takesEffectAt)) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.VERSION_ENDS_BEFORE_SWITCH,
                message:
                    'This version stops being sold before it would take effect, so it cannot be switched to.',
                params: {
                    takesEffectAt: offer.takesEffectAt,
                    validUntil: offer.offered.validUntil,
                    endsAt: offer.offered.endsAt,
                },
            });
        }
        await this.refuseWhatWouldNotFit(tenantId, sub, offer, now);
    }

    /**
     * Schedules the switch for the end of the term on the lock's transaction;
     * nothing more is written. A write that claims nothing throws
     * `SwitchNotClaimed`.
     */
    private async scheduleAtTermEnd(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
        tx: TransactionContext,
    ): Promise<null> {
        // A subscription gone since the offer was read is refused by the store
        // with the code a read would have given.
        const scheduled = await answeringRefusals(
            () =>
                this.subscriptionWrite.schedulePlanChange(
                    tenantId,
                    {
                        pendingPlan: sub.plan,
                        pendingBillingCycle: sub.billingCycle,
                        pendingEffectiveAt: new Date(offer.takesEffectAt),
                        expectedCanceledAt: sub.canceledAt ?? null,
                        expectedPlanVersionId: offer.bound.planVersionId,
                        expectedPendingPlan: null,
                        pendingChangeVersionId: offer.offered.planVersionId,
                        pendingAgreement: agreementNamed(this.settings, sub.billingCycle, now),
                    },
                    tx,
                ),
            {},
            installationZoneOf(this.settings),
        );
        if (!scheduled.claimed) throw new SwitchNotClaimed(offer);
        return null;
    }

    /**
     * What `written` answers, or — where the write claimed nothing and rolled
     * back — the refusal as far as can be told once the lock is let go.
     */
    private async unlessUnclaimed<T>(
        tenantId: string,
        now: Date,
        written: () => Promise<T>,
    ): Promise<T> {
        try {
            return await written();
        } catch (error) {
            if (!(error instanceof SwitchNotClaimed)) throw error;
            throw await this.refusedAfterTheRead(tenantId, error.offer, now);
        }
    }

    /**
     * Why a write claimed nothing, as far as can be told afterwards: where the
     * version named is no longer the one offered, that is the answer, with the
     * offer as it now stands; otherwise the subscription moved.
     */
    private async refusedAfterTheRead(
        tenantId: string,
        taken: VersionOfferTerms,
        now: Date,
    ): Promise<ConflictException> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        const offer = sub ? await this.offers.termsFor(tenantId, sub, now) : null;
        const named = taken.offered.planVersionId;
        return offer?.offered.planVersionId === named
            ? subscriptionChanged()
            : offerChanged(named, offer);
    }

    /**
     * Refused like a downgrade (`SC-CHG-035`): usage today of a quota the
     * version offered lowers, above what the subscriber has once it is bound —
     * that version, the add-ons still running then and the limits agreed
     * specially. Only for a quota it lowers: one that leaves a quota as it is
     * or raises it takes nothing there, and what an add-on ending by then
     * brought is its cancellation's to take.
     */
    private async refuseWhatWouldNotFit(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
    ): Promise<void> {
        const lowered = quotasLoweredBy(offer);
        if (lowered.length === 0) return;
        const { quotas, features } = offer.offered;
        const addOns = await this.addOns.grantedAt(
            { id: sub.id ?? null, plan: sub.plan, billingCycle: rhythmOf(sub) },
            new Date(offer.takesEffectAt),
        );
        const [used, after] = await Promise.all([
            this.usage.snapshot(tenantId),
            this.entitlements.computeLimitsAfter(
                tenantId,
                { binds: { planId: sub.plan, quotas, features: [...features] }, addOns },
                now,
            ),
        ]);
        const blockers = quotaOverTargetBlockers(
            lowered.map((quotaKey) => ({
                quotaKey,
                used: used[quotaKey] ?? 0,
                targetMax: after.quotas[quotaKey] ?? 0,
            })),
            offer.plan,
        );
        if (blockers.length === 0) return;
        throw new BadRequestException({
            code: BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED,
            message: 'Plan change is blocked.',
            blockers,
        });
    }
}

/**
 * The quotas the version offered lowers against the one bound, as the offer's
 * own comparison found them: one it drops is lowered, and unlimited is above
 * every number.
 */
function quotasLoweredBy({ bound, changes }: VersionOfferTerms): string[] {
    return Object.keys(bound.quotas).filter((quotaKey) =>
        changes.some(
            ({ field, direction }) => field === `quotas.${quotaKey}` && direction === 'REGRESSION',
        ),
    );
}

/** The rhythm `sub` is billed in. */
function rhythmOf(sub: Pick<SubscriptionUsageRecord, 'billingCycle'>): BillingCycle {
    // SAFETY: the usage port types the rhythm as a string, but the column
    // behind it is the `BillingCycle` enum in the canonical schema, so the
    // database holds it to the two values.
    return sub.billingCycle as BillingCycle;
}

function resultOf(
    offer: VersionOfferTerms,
    immediate: boolean,
    takesEffectAt: Date,
): VersionSwitchResult {
    return {
        class: offer.class,
        fromPlanVersionId: offer.bound.planVersionId,
        planVersionId: offer.offered.planVersionId,
        immediate,
        takesEffectAt: takesEffectAt.toISOString(),
    };
}

function offerChanged(planVersionId: string, offer: VersionOfferTerms | null): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.VERSION_OFFER_CHANGED,
        message: 'The offer changed since it was shown. Look at the current one before switching.',
        params: { planVersionId },
        offer,
    });
}

function subscriptionChanged(): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
    });
}

/** A switch decided before the lock: the subscription and the offer as read, and whether it waits for the end of the term. */
interface SwitchDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly offer: VersionOfferTerms;
    readonly atTermEnd: boolean;
}

/** A switch made now, as written under the lock: its input, and the bookings it ended. */
interface SwitchWritten {
    readonly change: ImmediatePlanChangeInput;
    readonly ended: readonly EndedBooking[];
}

/**
 * Thrown on the lock's transaction where the store claimed nothing, so the
 * transaction rolls back; why is told once the lock is let go, since telling
 * it reads the offer through ports that take no transaction.
 */
class SwitchNotClaimed extends Error {
    constructor(readonly offer: VersionOfferTerms) {
        super('The version switch claimed nothing; nothing of it is written.');
    }
}
