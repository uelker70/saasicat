// The free switch a retirement offers (`SC-SUB-059`): a subscriber told that
// their version is being retired may move to the named replacement at once,
// rather than wait for the date.
//
// The switch takes effect immediately and keeps the term and the period. Where
// the replacement costs more, the subscriber goes on paying the price they had
// until the date they were told: the contract the switch writes names the
// replacement at its own price and holds the difference as a discount line, so
// a contract written again before the date — an add-on booked — leaves it where
// it was agreed. Where it costs the same or less, its price applies from the
// next period, as any cheaper price does. Agreeing to the replacement ends the
// right to cancel without notice, which rests on the version being retired.
//
// The same holds for each add-on that runs on: one that costs more beside the
// replacement keeps its price until the date, as a discount line of its own for
// that booking, and the terms name what it costs until when and from then
// (`add-on-prices-held.ts`, `SC-BUN-116`). So the switch is closed while an
// add-on's own early switch holds its price: that difference was agreed beside
// the plan now left, and the two would take off for the same period.
//
// Like a version offer, the switch is open only where nothing is outstanding —
// no change scheduled, the subscription not ended, its plan not held for a
// special contract — and not in a trial, which has no contract yet to hold a
// price on. The write is claimed against the retired version and the
// cancellation as read, so a change made in between is refused, not written
// over. The switch, the add-ons it ends and the contract it writes are written
// on one transaction or not at all (`SC-CHG-048`).
//
// An add-on the replacement includes whole ends with the switch, as it does
// with a plan change made now (`SC-CHG-054`): its end is recorded and its
// booking ended beside the switch, the contract names it, and the journal
// credits its unused rest. The plan costs nothing more until the date. Where the
// period of such an add-on is over and no renewal has opened the next, no renewal
// opens it any more, so the switch charges it first and credits its rest, and
// the terms name the amount beside the credit (`SC-CHG-053`).
// An add-on that cannot run beside the replacement still refuses the switch,
// and is asked first: then nothing ends. The card named the add-ons that end;
// the page that showed it may name the ones it showed, and a switch that ends
// others by now is refused with the terms as they stand, before anything is
// written — the subscriber is credited what they were shown, or nothing.
//
// What is due on the plan or an add-on and was not made yet is made before the
// switch is decided (`SC-CHG-055`), and the switch asked again: it ends an add-on
// at what that cost since, and no run finds the booking any more.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    assertBillingCycle,
    installationZoneOf,
    retirementSwitchTerms,
    type BillingCycle,
    type BundleRepository,
    type PlanCatalogSettings,
    type PlanRetirementSwitchTerms,
    type QuotedTaxBlockersView,
    type RetirementSwitchResult,
    type RetirementSwitchTerms,
    type SelfServiceBlockedPlans,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionContractRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
    type VersionRetiredNotice,
    type PlatformErrorCode,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { recordChargesOfAddOnsBefore } from './charges/record-charges-before.js';
import { SubscriberChargeService, type BookingMoved } from './charges/subscriber-charge.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type ContractFreezePort,
    type ContractOfAChange,
    type RetirementContractTerms,
} from './contract-freeze.tokens.js';
import {
    composeTheContract,
    writeTheContract,
    writeWithItsContract,
} from './contract-of-a-change.js';
import { intendedContractOf } from './freeze-contract-after.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    continuationBlocksTheSwitch,
    heldAddOnMisfits,
    heldBlocksTheSwitch,
    type AddOnsAhead,
} from './add-on-fits-plan.js';
import { addOnInTheWay } from './add-on-in-the-way.js';
import {
    NO_ADD_ON_HELD,
    addOnPricesHeldBy,
    holdsAnAddOnPrice,
    type AddOnPricesHeld,
} from './add-on-prices-held.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import {
    addOnsViewOf,
    endsTheAddOnsShown,
    noAddOnsOf,
    type AddOnsOfAPlanChange,
} from './add-ons-a-plan-change-ends.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import {
    BookingLock,
    StandingMoved,
    SUBSCRIPTION_CHANGED,
    type UnderTheBookingLock,
} from './booking-lock.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { periodRunningNow } from './period-running-now.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { bindReplacement } from './retirement-binding.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { SELF_SERVICE_BLOCKED_PLANS_TOKEN } from './self-service-policy.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { VersionRetirementService } from './version-retirement.service.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { nextTaxPeriodOnCalendar, shownTaxPeriod } from '../tax/tax-treatments.js';
import { billingCalendarOf } from './billing-period.js';

/**
 * A switch decided before the lock: the subscription and the retirement as
 * read, its terms, the add-ons it ends, and the contract it ends in — null
 * where the installation keeps none.
 */
interface RetirementSwitchDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly notice: VersionRetiredNotice;
    readonly terms: RetirementSwitchTerms;
    readonly addOns: AddOnsOfAPlanChange;
    readonly contract: ContractOfAChange | null;
}

/** The switch a subscription could take now: the retirement it answers, and what it costs. */
export interface OpenRetirementSwitch {
    readonly notice: VersionRetiredNotice;
    readonly terms: RetirementSwitchTerms;
}

@Injectable()
export class RetirementSwitchService {
    private readonly logger = new Logger(RetirementSwitchService.name);

    constructor(
        @Inject(VersionRetirementService)
        private readonly retirements: VersionRetirementService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: TenantSubscriptionWritePort,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_PLANS_TOKEN)
        private readonly blockedPlans: SelfServiceBlockedPlans | null = null,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // The add-ons booked, and the versions they name. Absent where nothing
        // books add-ons; `TenantBillingModule` refuses the one without the other.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly subscriptionBundles: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Where add-on versions are retired: a booking told of one continues
        // on the replacement, which has to run beside the plan switched to.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // The zone the days a refusal names are read in; UTC where the file
        // names none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Both provided by this module, so required in the container: a
        // switch that weighs no add-on, or cannot end one, ends none. Null
        // only in a service constructed directly.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: AddOnsBesideAChangeService | null = null,
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // The tax the tenant's subscriber is charged, which the terms state
        // beside the amounts. Provided with contracts (`contractFreeze`), and
        // without them there is no subscriber to decide it for.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Pick<
            SubscriberService,
            'quotedTaxesFor' | 'refusalOfQuoted'
        > | null = null,
        // The lock a switch is written under; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Says which add-on prices the contract in force holds. Without it no
        // contract is kept, and nothing is held.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository | null = null,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf'
        > | null = null,
        // Makes a move that is due by now; this module provides both.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null = null,
        // Present where add-ons are sold and notices kept: makes what is due on them.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
    ) {}

    /** The switch the subscription could take now, or null where it can take none. */
    async openFor(sub: SubscriptionUsageRecord, now: Date): Promise<OpenRetirementSwitch | null> {
        if (!sub.id) return null;
        const notice = await this.retirements.pendingFor(
            { id: sub.id, planVersion: sub.planVersion },
            now,
        );
        if (!notice || sub.status === 'TRIAL' || !(await this.isOpen(sub, notice, now))) {
            return null;
        }
        const terms = retirementSwitchTerms(notice, sub.billingCycle);
        return terms ? { notice, terms } : null;
    }

    /**
     * The same, with what switching now does to the add-ons beside the plan,
     * as the tenant reads it before switching. A reminder records the switch
     * without them: they are read when it is taken, not when it is told.
     */
    async termsFor(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<PlanRetirementSwitchTerms | null> {
        const open = await this.openFor(sub, now);
        if (!open) return null;
        const addOns = await this.addOnsOfSwitching(tenantId, sub, open.notice, now);
        const held = await this.addOnPricesHeld(sub, open.notice, addOns, now);
        return {
            ...this.termsBesideAddOns(open.terms, addOns, held),
            ...(await this.taxOfSwitching(tenantId, sub, now)),
        };
    }

    /**
     * `terms` with what the switch does to the add-ons beside the plan: those it
     * ends, what it charges first for them, and the prices it holds of the others.
     */
    private termsBesideAddOns(
        terms: RetirementSwitchTerms,
        addOns: AddOnsOfAPlanChange,
        { shown }: AddOnPricesHeld,
    ): PlanRetirementSwitchTerms {
        return {
            ...terms,
            addOnsHeld: shown,
            ...addOnsViewOf(addOns),
            openPeriods: openPeriodsWithDays(addOns.openPeriods, installationZoneOf(this.settings)),
        };
    }

    /**
     * The tax the replacement is charged at, and the refusal of the subscriber
     * the switch's contract would meet — named before the tenant confirms.
     * The switch itself charges nothing now (`SC-PRIC-156`), so no gross is due, and
     * the rate is that of the next period: the one after the period that runs
     * now (`periodRunningNow`), on its calendar, since the switch keeps the
     * window. The terms ride on `GET billing/usage`, which stays readable where the
     * adapter fails: the tax is left out then, and the failure logged.
     */
    private async taxOfSwitching(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<QuotedTaxBlockersView> {
        const subscribers = this.subscribers;
        if (!subscribers) return {};
        const cycle = sub.billingCycle;
        assertBillingCycle(cycle, `The subscription of tenant ${tenantId}`);
        const running = periodRunningNow({ ...sub, billingCycle: cycle }, now);
        const [tax] = await subscribers.quotedTaxesFor({ tenantId }, [
            running
                ? nextTaxPeriodOnCalendar(running.end, cycle, billingCalendarOf(sub))
                : shownTaxPeriod(now, cycle, installationZoneOf(this.settings)),
        ]);
        if (!tax) return {};
        const refusal = subscribers.refusalOfQuoted(tax);
        return { tax, blockers: refusal ? [refusal] : [], dueGross: null };
    }

    /**
     * Switches to `planVersionId`, provided it is still the replacement the
     * retirement names. `addOnsShown` are the bookings the page said would
     * end, where it names them: the switch goes ahead only while it ends
     * those and no other.
     *
     * Decided before the lock on the subscription and written under it, with
     * the add-ons it ends and the contract that records it, while the
     * subscription, the add-ons running and the contracts are as the decision
     * read them (`BookingLock.writeAsDecided`); otherwise refused with
     * `SUBSCRIPTION_CHANGED`, nothing written. Refused with it as well where
     * something was due and is made first.
     */
    async switchNow(
        tenantId: string,
        planVersionId: string,
        now = new Date(),
        addOnsShown?: readonly string[],
    ): Promise<RetirementSwitchResult> {
        await this.makeWhatWasDue(tenantId, now);
        const { decided } = await writeWithItsContract(
            {
                lock: this.lock,
                logger: this.logger,
                what: 'a retirement switch',
                notWritten: BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN,
            },
            tenantId,
            now,
            (_at, moved) =>
                this.decideTheSwitch(tenantId, planVersionId, now, { addOnsShown, moved }),
            (decision, tx, running) =>
                this.writeTheSwitch(tenantId, decision, now, { tx, running }),
        );
        await recordChargesAfter(this.charges, tenantId, 'a retirement switch', this.logger);
        const { notice, terms } = decided;
        return {
            fromPlanVersionId: notice.retired.planVersionId,
            planVersionId: notice.replacement.planVersionId,
            heldUntilDay: terms.held?.lastDay ?? null,
        };
    }

    /**
     * Makes what is due at `now` on the plan and the add-ons of `tenantId`, and
     * refuses where anything was. The switch takes the place of no change
     * scheduled, which keeps it closed, so the move comes ahead of none.
     */
    private async makeWhatWasDue(tenantId: string, now: Date): Promise<void> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) throw subscriptionNotFound(tenantId);
        const { contractFreeze: dueContracts, dueChanges, dueMoves, dueAddOnSteps } = this;
        const makers = { dueContracts, dueChanges, dueMoves, dueAddOnSteps };
        if (await makesWhatWasDue(makers, tenantId, sub, now, { aheadOfItsChange: false })) {
            throw new ConflictException(SUBSCRIPTION_CHANGED);
        }
    }

    /** The switch to `planVersionId` decided at `now`, before the lock, or its refusal, thrown. */
    private async decideTheSwitch(
        tenantId: string,
        planVersionId: string,
        now: Date,
        {
            addOnsShown,
            moved,
        }: { readonly addOnsShown: readonly string[] | undefined; readonly moved: BookingMoved },
    ): Promise<RetirementSwitchDecided> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) throw subscriptionNotFound(tenantId);
        const notice = await this.retirements.pendingFor(
            { id: sub.id, planVersion: sub.planVersion },
            now,
        );
        if (!notice) {
            throw refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING);
        }
        if (notice.replacement.planVersionId !== planVersionId) {
            throw retirementChanged(notice, null);
        }
        if (sub.status === 'TRIAL') {
            throw refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_IN_TRIAL);
        }
        const terms = (await this.isOpen(sub, notice, now))
            ? retirementSwitchTerms(notice, sub.billingCycle)
            : null;
        if (!terms) {
            throw refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_OPEN);
        }
        // A switch moves the subscription onto the replacement's plan today, so
        // every add-on running today has to be able to run there (`SC-CHG-024`).
        // The announcement asked only about those still running at the date.
        const standing = await this.refusalForAnAddOn(sub, notice, now);
        if (standing) throw new UnprocessableEntityException(standing);
        const addOns = await this.addOnsOfSwitching(tenantId, sub, notice, now);
        const held = await this.addOnPricesHeld(sub, notice, addOns, now);
        if (addOnsShown && !endsTheAddOnsShown(addOns, addOnsShown)) {
            throw retirementChanged(notice, this.termsBesideAddOns(terms, addOns, held));
        }
        // Where contracts are frozen, the switch ends in one: composed whole
        // here, to be written with it, and refused while nothing has moved
        // where it cannot name the subscriber.
        const contract = await composeTheContract(
            this.contractFreeze,
            tenantId,
            {
                plan: notice.replacement.planKey,
                planVersionId: notice.replacement.planVersionId,
                boundAt: now,
                addOnsEnding: addOns.addOnsEnding,
                addOnsEndAt: now,
                addOnsLeftOut: [],
                addOnMoved: null,
                terms: contractTermsOf(notice, terms, held),
                onlyAsSuccessor: false,
            },
            intendedContractOf(sub, now),
        );
        // Once nothing refuses the switch: what the add-ons it ends owe for the
        // time before, which no later run charges.
        await recordChargesOfAddOnsBefore(this.charges, tenantId, addOns.addOnsEnding, now, moved);
        return { sub, notice, terms, addOns, contract };
    }

    /**
     * Binds the replacement on the lock's transaction, ends the add-ons it
     * includes beside it, each while it stands where it ran as read under the
     * lock, and writes the contract the switch ends in. A write that claims
     * nothing is refused as changed, and the switch rolls back.
     */
    private async writeTheSwitch(
        tenantId: string,
        { sub, notice, addOns, contract }: RetirementSwitchDecided,
        now: Date,
        lock: UnderTheBookingLock,
    ): Promise<void> {
        // A subscription gone since the checks is refused by the store with
        // the code those checks give.
        const result = await answeringRefusals(
            () =>
                bindReplacement(
                    this.writes,
                    tenantId,
                    sub,
                    notice,
                    installationZoneOf(this.settings),
                    false,
                    lock.tx,
                ),
            {},
            installationZoneOf(this.settings),
        );
        if (!result.claimed) throw new StandingMoved();
        await this.addOnEnds?.endUnderTheLock(
            {
                tenantId,
                subscriptionId: sub.id ?? null,
                addOns: addOns.addOnsEnding,
                at: now,
                by: { kind: 'retirement-switch', planKey: notice.replacement.planKey },
                recorded: true,
            },
            lock,
        );
        await writeTheContract(this.contractFreeze, contract, lock.tx);
    }

    /**
     * What switching now does to the add-ons beside the plan: those the
     * replacement includes whole end, each crediting its unused rest, of a
     * period the switch charges first as well. The plan line costs nothing more
     * until the date (`SC-PRIC-156`), so the switch itself is charged nothing.
     */
    private async addOnsOfSwitching(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
        now: Date,
    ): Promise<AddOnsOfAPlanChange> {
        const billingCycle = sub.billingCycle;
        assertBillingCycle(billingCycle, `The subscription of tenant ${tenantId}`);
        if (!this.addOns) return noAddOnsOf(0);
        return this.addOns.ofVersionChange({
            tenantId,
            subscription: { id: sub.id ?? null, plan: sub.plan, billingCycle },
            target: { planKey: notice.replacement.planKey, features: notice.replacement.features },
            at: now,
            chargeNet: 0,
            chargesFirst: 'whatEnds',
            zone: installationZoneOf(this.settings),
        });
    }

    /** What switching now holds of the prices of the add-ons that run on beside the replacement. */
    private async addOnPricesHeld(
        sub: SubscriptionUsageRecord,
        { replacement, effectiveAt }: VersionRetiredNotice,
        { addOnsEnding }: AddOnsOfAPlanChange,
        now: Date,
    ): Promise<AddOnPricesHeld> {
        if (!this.bundles || !sub.id || replacement.planKey === sub.plan) return NO_ADD_ON_HELD;
        const ends = new Set(addOnsEnding.map(({ subscriptionBundleId }) => subscriptionBundleId));
        const running = await this.bookingsRunning(sub, now);
        return addOnPricesHeldBy(
            { planKey: replacement.planKey, at: new Date(effectiveAt) },
            sub,
            running.filter(({ id }) => !ends.has(id)),
            {
                now,
                versions: this.bundles,
                told: (await this.addOnsAhead?.of(sub.id)) ?? [],
                timeZone: installationZoneOf(this.settings),
            },
        );
    }

    /** The bookings that run past `now`, one cancelled for later included. */
    private async bookingsRunning(
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<readonly SubscriptionBundleRecord[]> {
        if (!this.subscriptionBundles || !sub.id) return [];
        const bookings = await this.subscriptionBundles.listActiveBySubscription(sub.id, now);
        return bookings.filter((booking) => !bookingOverBy(booking, cancellationLandsAt(sub), now));
    }

    /**
     * The refusal for the first add-on running today that cannot run beside the
     * replacement's plan, in the rhythm the subscription keeps; null where
     * none stands in the way.
     */
    private async refusalForAnAddOn(
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
        now: Date,
    ): Promise<BundleBookingRefusal | null> {
        if (!this.subscriptionBundles || !sub.id) return null;
        // The replacement the switch binds, with the features the notice states.
        const target = {
            planKey: notice.replacement.planKey,
            billingCycle: sub.billingCycle as BillingCycle,
            features: notice.replacement.features,
        };
        const [first] = await heldAddOnMisfits(
            this.subscriptionBundles,
            this.bundles,
            { id: sub.id, endsAt: cancellationLandsAt(sub) },
            target,
            now,
            (await this.addOnsAhead?.of(sub.id)) ?? [],
        );
        if (!first) return null;
        const inTheWay = addOnInTheWay(first, sub, now, installationZoneOf(this.settings));
        const { continuesOn } = inTheWay;
        return continuesOn
            ? continuationBlocksTheSwitch(
                  { bundleName: inTheWay.bundleName, continuesOn },
                  target.planKey,
              )
            : heldBlocksTheSwitch(inTheWay, target.planKey);
    }

    /**
     * Whether the subscription could take a switch at all: not ended, nothing
     * scheduled, neither plan held for a special contract — the rule a
     * version offer follows — and, where the replacement is another plan, no
     * add-on at a price its own early switch holds (`SC-BUN-116`). Beside
     * another version of the same plan it costs what it costs now.
     */
    private async isOpen(
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
        now: Date,
    ): Promise<boolean> {
        if (cancellationHasLanded(sub, now) || sub.pendingPlan) return false;
        const fromHeld = this.blockedPlans?.asSource?.includes(sub.plan) ?? false;
        const toHeld = this.blockedPlans?.asTarget?.includes(notice.replacement.planKey) ?? false;
        if (fromHeld || toHeld) return false;
        if (notice.replacement.planKey === sub.plan) return true;
        const running = await this.bookingsRunning(sub, now);
        return !(await holdsAnAddOnPrice(this.contracts, notice.tenantId, running, 'add-on', now));
    }
}

/**
 * What the contract of the switch records of the retirement: which one it
 * answers, and the prices held until its date where the replacement, or an
 * add-on beside it, costs more.
 */
function contractTermsOf(
    notice: VersionRetiredNotice,
    { held }: RetirementSwitchTerms,
    { holds }: AddOnPricesHeld,
): RetirementContractTerms {
    return {
        retirementId: notice.retirementId,
        kind: 'switch',
        priceHold: held && {
            amountNet: held.amountNet,
            until: new Date(notice.effectiveAt),
            lastDay: held.lastDay,
        },
        addOnPriceHolds: holds,
    };
}

/**
 * The switch the page showed is not the one that stands: the retirement as it
 * stands, and — where the replacement is still the one shown — the terms of
 * switching to it now.
 */
function retirementChanged(
    notice: VersionRetiredNotice,
    terms: PlanRetirementSwitchTerms | null,
): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_CHANGED,
        message: 'The retirement changed since it was shown. Look at it again before switching.',
        params: {},
        retirement: notice,
        terms,
    });
}

function refused(code: PlatformErrorCode): UnprocessableEntityException {
    return new UnprocessableEntityException(codedError(code, {}));
}
