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
// plan change made now does (`SC-CHG-054`): the switch, each end with its
// record and the contract naming them are written on one transaction or not at
// all (`SC-CHG-048`), and the journal credits their rest on the invoice of the
// switch.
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
import { codedError } from '../errors/coded-error.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { recordChargesOfAddOnsBefore } from './charges/record-charges-before.js';
import { SubscriberChargeService, type BookingMoved } from './charges/subscriber-charge.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type ContractFreezePort,
    type ContractOfAChange,
} from './contract-freeze.tokens.js';
import {
    askedOfItsContract,
    composeTheContract,
    writeTheContract,
    writeWithItsContract,
} from './contract-of-a-change.js';
import { endsTheAddOnsShown } from './add-ons-a-plan-change-ends.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { BookingLock, SUBSCRIPTION_CHANGED, type UnderTheBookingLock } from './booking-lock.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { CoveredAddOnEndService, type CoveredAddOn } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import type { OfferedClass } from './offer-class-shown.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { quotaOverTargetBlockers } from './quota-over-target.js';
import { RetirementMoveService } from './retirement-move.service.js';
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
        // Present where plan versions are retired: a move that is due is made
        // before a switch is decided.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null = null,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf'
        > | null = null,
        // Present where add-ons are sold and notices kept: makes what is due on them.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
    ) {}

    /**
     * Takes the offer of `planVersionId`, provided it is still the one offered.
     * `addOnsShown` are the bookings the page said would end, where it names
     * them: the switch goes ahead only while the offer ends those and no
     * other, as it does the version. `classShown` is the kind of offer the page
     * showed, where it names it, and holds the same way: the kind says when the
     * switch applies and what is charged at once.
     *
     * Decided before the lock on the subscription and written under it, while
     * the subscription and the add-ons running are as the decision read them
     * (`BookingLock.writeAsDecided`), with the contract it ends in; otherwise
     * refused with `SUBSCRIPTION_CHANGED`, nothing written.
     */
    async take(
        tenantId: string,
        planVersionId: string,
        now = new Date(),
        addOnsShown?: readonly string[],
        classShown?: OfferedClass,
    ): Promise<VersionSwitchResult> {
        const { decided } = await this.unlessUnclaimed(tenantId, now, () =>
            writeWithItsContract(
                {
                    lock: this.lock,
                    logger: this.logger,
                    what: 'a version switch',
                    notWritten: BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN,
                },
                tenantId,
                now,
                (_at, moved) =>
                    this.decide(tenantId, planVersionId, now, { addOnsShown, classShown, moved }),
                (decision, tx, running) =>
                    decision.atTermEnd
                        ? this.scheduleAtTermEnd(tenantId, decision, now, tx)
                        : this.switchNow(tenantId, decision, now, { tx, running }),
            ),
        );
        const { sub, offer, atTermEnd } = decided;
        if (atTermEnd) return resultOf(offer, false, new Date(offer.takesEffectAt));
        // A trial is charged nothing.
        if (sub.status !== 'TRIAL') {
            await recordChargesAfter(this.charges, tenantId, 'a version switch', this.logger);
        }
        return resultOf(offer, true, now);
    }

    /** The switch `planVersionId` decided at `now`, before the lock, or its refusal, thrown. */
    private async decide(
        tenantId: string,
        planVersionId: string,
        now: Date,
        { addOnsShown, classShown, moved }: OfferAsShown & { readonly moved: BookingMoved },
    ): Promise<SwitchDecided> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        // What is due and not made yet holds from its date, and nothing makes a
        // retirement's move once the subscription is on the version offered.
        // What was shown compares that version with the one retired, or names
        // what it does to an add-on as it stood before, so the switch is asked
        // again, once for all of it.
        const { contractFreeze: dueContracts, dueChanges, dueMoves, dueAddOnSteps } = this;
        const makers = { dueContracts, dueChanges, dueMoves, dueAddOnSteps };
        if (await makesWhatWasDue(makers, tenantId, sub, now)) {
            const moved = await this.subscriptions.findForTenant(tenantId);
            throw offerChanged(
                planVersionId,
                moved && (await this.offers.termsFor(tenantId, moved, now)),
            );
        }
        const offer = await this.offers.termsFor(tenantId, sub, now);
        if (
            offer?.offered.planVersionId !== planVersionId ||
            (classShown && offer.class !== classShown) ||
            (addOnsShown && !endsTheAddOnsShown(offer, addOnsShown))
        ) {
            throw offerChanged(planVersionId, offer);
        }

        // Where contracts are frozen, a switch ends in one naming the tenant's
        // subscriber. Refused here, while nothing has moved, and asked of the
        // contract it ends in: from the end of the term where the switch waits
        // for it, or from today — then composed whole, at the version offered,
        // to be written with the switch. In a trial it ends in none, and asks
        // for the party alone.
        const atTermEnd = offer.class === 'takes-something-away';
        if (atTermEnd) {
            await this.refuseWhatCannotWaitForTheTerm(tenantId, sub, offer, now);
            await askedOfItsContract(async () =>
                this.contractFreeze?.assertPartyFor(
                    tenantId,
                    intendedContractOf(sub, new Date(offer.takesEffectAt)),
                ),
            );
            return { sub, offer, atTermEnd, contract: null };
        }
        const addOnsEnding = endingWithTheSwitch(offer);
        const contract = await composeTheContract(
            this.contractFreeze,
            tenantId,
            {
                plan: sub.plan,
                planVersionId: offer.offered.planVersionId,
                boundAt: now,
                addOnsEnding,
                addOnsEndAt: now,
                addOnsLeftOut: [],
                addOnMoved: null,
                terms: null,
                onlyAsSuccessor: false,
            },
            contractUnlessTrialOf(sub, now),
        );
        // Once nothing refuses the switch: what the add-ons it ends owe for the
        // time before, which no later run charges.
        await recordChargesOfAddOnsBefore(this.charges, tenantId, addOnsEnding, now, moved);
        return { sub, offer, atTermEnd, contract };
    }

    /**
     * Writes the switch made now on the lock's transaction, ends the add-ons
     * the version offered includes beside it, each while it stands where it
     * ran as read under the lock, and writes the contract it ends in. A write
     * that claims nothing throws `SwitchNotClaimed`, and the switch rolls
     * back.
     */
    private async switchNow(
        tenantId: string,
        { sub, offer, contract }: SwitchDecided,
        now: Date,
        lock: UnderTheBookingLock,
    ): Promise<void> {
        const cycle = rhythmOf(sub);
        // A version gone since the offer was read is refused by the store with
        // the code the offer would have given.
        const change: ImmediatePlanChangeInput = {
            planId: sub.plan,
            cycle,
            // The term and the period stay as they are: nothing restarts.
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            timeZone: installationZoneOf(this.settings),
            nextStatus: null,
            expectedCanceledAt: sub.canceledAt ?? null,
            expectedPlanVersionId: offer.bound.planVersionId,
            keepsBoundVersion: false,
            quotedPlanVersionId: offer.offered.planVersionId,
            quotedVersionOnly: true,
        };
        await this.charges?.recordWaitedOn(tenantId, now, lock.tx);
        const result = await answeringRefusals(
            () => this.subscriptionWrite.changePlanImmediate(tenantId, change, lock.tx),
            {},
            installationZoneOf(this.settings),
        );
        if (!result.claimed) throw new SwitchNotClaimed(offer);
        // The add-ons the version offered includes end with it, those the
        // replacement of a move left behind does on the date of that move, and
        // its contract credits them. A trial was charged nothing, so their ends
        // are not recorded.
        await this.addOnEnds?.endUnderTheLock(
            {
                tenantId,
                subscriptionId: sub.id ?? null,
                addOns: endingWithTheSwitch(offer),
                at: now,
                by: { kind: 'version-switch', planKey: sub.plan },
                recorded: sub.status !== 'TRIAL',
            },
            lock,
        );
        await writeTheContract(this.contractFreeze, contract, lock.tx);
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
        { sub, offer }: SwitchDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<void> {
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
            ...codedError(BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED),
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
    return new ConflictException(SUBSCRIPTION_CHANGED);
}

/** What the page showed of the offer beside its version, where it names it. */
interface OfferAsShown {
    readonly addOnsShown?: readonly string[];
    readonly classShown?: OfferedClass;
}

/**
 * A switch decided before the lock: the subscription and the offer as read,
 * whether it waits for the end of the term, and the contract it is written
 * with, null where it waits or ends in none.
 */
interface SwitchDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly offer: VersionOfferTerms;
    readonly atTermEnd: boolean;
    readonly contract: ContractOfAChange | null;
}

/**
 * Thrown on the lock's transaction where the store claimed nothing, so the
 * transaction rolls back; why is told once the lock is let go, since telling
 * it reads the offer through ports that take no transaction.
 */
class SwitchNotClaimed extends ConflictException {
    constructor(readonly offer: VersionOfferTerms) {
        super(SUBSCRIPTION_CHANGED);
    }
}

/** The add-ons `offer` ends, each at the moment it told the page. */
function endingWithTheSwitch({ addOnsEnding }: VersionOfferTerms): readonly CoveredAddOn[] {
    return addOnsEnding.map(({ subscriptionBundleId, bundleName, coveredBy, endsAt }) => ({
        subscriptionBundleId,
        bundleName,
        coveredBy,
        endsAt: new Date(endsAt),
    }));
}
