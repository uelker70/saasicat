// The free switch a retirement offers (`SC-SUB-032`): a subscriber told that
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
// Like a version offer, the switch is open only where nothing is outstanding —
// no change scheduled, the subscription not ended, its plan not held for a
// special contract — and not in a trial, which has no contract yet to hold a
// price on. The write is claimed against the retired version and the
// cancellation as read, so a change made in between is refused, not written
// over. The switch and the contract it writes are one: where the contract
// cannot be written, the switch is put back and refused, and nothing changed.
//
// An add-on the replacement includes whole ends with the switch, as it does
// with a plan change made now (`SC-CHG-039`): its end is recorded and its
// booking ended once the switch is written, the contract written after them
// names it, and the journal credits its unused rest. The plan costs nothing
// more until the date, so that rest is all the switch changes on the account.
// An add-on that cannot run beside the replacement still refuses the switch,
// and is asked first: then nothing ends. The card named the add-ons that end;
// the page that showed it may name the ones it showed, and a switch that ends
// others by now is refused with the terms as they stand, before anything is
// written — the subscriber is credited what they were shown, or nothing.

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
    type SubscriptionBundleRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
    type VersionRetiredNotice,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { intendedContractOf } from './freeze-contract-after.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    continuationBlocksTheSwitch,
    heldAddOnMisfits,
    heldBlocksTheSwitch,
    type AddOnsAhead,
} from './add-on-fits-plan.js';
import { addOnInTheWay } from './add-on-in-the-way.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import {
    addOnsViewOf,
    endsTheAddOnsShown,
    noAddOnsOf,
    type AddOnsOfAPlanChange,
} from './add-ons-a-plan-change-ends.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { BookingLock, SUBSCRIPTION_CHANGED, type UnderTheBookingLock } from './booking-lock.js';
import { CoveredAddOnEndService, type EndedBooking } from './end-covered-add-ons.js';
import { periodRunningNow } from './period-running-now.js';
import { bindReplacement, bindRetiredAgain } from './retirement-binding.js';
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
import { nextTaxPeriodOnCalendar, shownTaxPeriod } from '../tax/tax-treatments.js';
import { billingCalendarOf } from './billing-period.js';

/** A switch decided before the lock: the subscription and the retirement as read, its terms, and the add-ons it ends. */
interface RetirementSwitchDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly notice: VersionRetiredNotice;
    readonly terms: RetirementSwitchTerms;
    readonly addOns: AddOnsOfAPlanChange;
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
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: EntitlementService,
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
    ) {}

    /** The switch the subscription could take now, or null where it can take none. */
    async openFor(sub: SubscriptionUsageRecord, now: Date): Promise<OpenRetirementSwitch | null> {
        if (!sub.id) return null;
        const notice = await this.retirements.pendingFor(
            { id: sub.id, planVersion: sub.planVersion },
            now,
        );
        if (!notice || sub.status === 'TRIAL' || !this.isOpen(sub, notice, now)) return null;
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
        return {
            ...open.terms,
            ...addOnsViewOf(addOns),
            ...(await this.taxOfSwitching(tenantId, sub, now)),
        };
    }

    /**
     * The tax the replacement is charged at, and the refusal of the subscriber
     * the switch's contract would meet — named before the tenant confirms.
     * The switch charges nothing now (`SC-PRIC-062`), so no gross is due, and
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
     * the add-ons it ends, while the subscription and the add-ons running are
     * as the decision read them (`BookingLock.writeAsDecided`); otherwise
     * refused with `SUBSCRIPTION_CHANGED`, nothing written. Its contract is
     * written once that has committed and the lock is let go, as a booking's
     * is: it reads through the contract, tax and subscriber ports, which take
     * no transaction.
     */
    async switchNow(
        tenantId: string,
        planVersionId: string,
        now = new Date(),
        addOnsShown?: readonly string[],
    ): Promise<RetirementSwitchResult> {
        const { decided, written: ended } = await this.lock.writeAsDecided(
            tenantId,
            now,
            () => this.decideTheSwitch(tenantId, planVersionId, now, addOnsShown),
            ({ sub, notice, addOns }, tx, running) =>
                this.writeTheSwitch(tenantId, sub, notice, addOns, now, { tx, running }),
        );
        const { sub, notice, terms } = decided;
        try {
            await this.contractFreeze?.freezeOnPlanChange(
                tenantId,
                notice.replacement.planKey,
                // SAFETY: the usage port types the rhythm as a string, but the
                // column behind it is the `BillingCycle` enum in the canonical
                // schema, so the database holds it to the two values.
                sub.billingCycle as BillingCycle,
                now,
                sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                {
                    retirementId: notice.retirementId,
                    kind: 'switch',
                    priceHold: terms.held
                        ? {
                              amountNet: terms.held.amountNet,
                              until: new Date(notice.effectiveAt),
                              lastDay: terms.held.lastDay,
                          }
                        : null,
                },
            );
        } catch (error) {
            // Without its contract the switch would hold no price, and from the
            // date nothing would charge it: put back with the add-ons it
            // ended, and refused as it came. Where it cannot be put back, they
            // stay ended, and the journal credits them under the contract it
            // writes for the switch.
            if (await this.putBack(tenantId, sub, notice)) {
                await this.addOnEnds?.putBack(tenantId, ended);
            }
            throw error;
        }
        await recordChargesAfter(this.charges, tenantId, 'a retirement switch', this.logger);
        return {
            fromPlanVersionId: notice.retired.planVersionId,
            planVersionId: notice.replacement.planVersionId,
            heldUntilDay: terms.held?.lastDay ?? null,
        };
    }

    /** The switch to `planVersionId` decided at `now`, before the lock, or its refusal, thrown. */
    private async decideTheSwitch(
        tenantId: string,
        planVersionId: string,
        now: Date,
        addOnsShown: readonly string[] | undefined,
    ): Promise<RetirementSwitchDecided> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) throw subscriptionNotFound(tenantId);
        const notice = await this.retirements.pendingFor(
            { id: sub.id, planVersion: sub.planVersion },
            now,
        );
        if (!notice) {
            throw refused(
                BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING,
                'No retirement of your version is waiting for its date, so there is nothing to switch to.',
            );
        }
        if (notice.replacement.planVersionId !== planVersionId) {
            throw retirementChanged(notice, null);
        }
        if (sub.status === 'TRIAL') {
            throw refused(
                BILLING_ERROR_CODES.RETIREMENT_SWITCH_IN_TRIAL,
                'The switch opens when your trial ends.',
            );
        }
        const terms = this.isOpen(sub, notice, now)
            ? retirementSwitchTerms(notice, sub.billingCycle)
            : null;
        if (!terms) {
            throw refused(
                BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_OPEN,
                'This subscription cannot switch now: a change is scheduled, it has ended, or its ' +
                    'plan is held for a special contract.',
            );
        }
        // A switch moves the subscription onto the replacement's plan today, so
        // every add-on running today has to be able to run there (`SC-CHG-024`).
        // The announcement asked only about those still running at the date.
        const standing = await this.refusalForAnAddOn(sub, notice, now);
        if (standing) throw new UnprocessableEntityException(standing);
        const addOns = await this.addOnsOfSwitching(tenantId, sub, notice, now);
        if (addOnsShown && !endsTheAddOnsShown(addOns, addOnsShown)) {
            throw retirementChanged(notice, { ...terms, ...addOnsViewOf(addOns) });
        }
        // Where contracts are frozen, the switch ends in one naming the
        // subscriber: refused here, while nothing has moved.
        await this.contractFreeze?.assertPartyFor(tenantId, intendedContractOf(sub, now));
        return { sub, notice, terms, addOns };
    }

    /**
     * Binds the replacement on the lock's transaction, and ends the add-ons
     * it includes beside it, each while it stands where it ran as read under
     * the lock: the bookings ended. A write that claims nothing is refused as
     * changed, and the switch rolls back.
     */
    private async writeTheSwitch(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
        addOns: AddOnsOfAPlanChange,
        now: Date,
        lock: UnderTheBookingLock,
    ): Promise<readonly EndedBooking[]> {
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
        if (!result.claimed) throw new ConflictException(SUBSCRIPTION_CHANGED);
        // The add-ons the replacement includes end with the switch, on its
        // transaction and before its contract, which credits them.
        return (
            (await this.addOnEnds?.endUnderTheLock(
                {
                    tenantId,
                    subscriptionId: sub.id ?? null,
                    addOns: addOns.addOnsEnding,
                    at: now,
                    by: { kind: 'retirement-switch', planKey: notice.replacement.planKey },
                    recorded: true,
                },
                lock,
            )) ?? []
        );
    }

    /**
     * What switching now does to the add-ons beside the plan: those the
     * replacement includes whole end, each crediting its unused rest. The plan
     * line costs nothing more until the date (`SC-PRIC-062`), so the switch
     * itself is charged nothing.
     */
    private async addOnsOfSwitching(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
        now: Date,
    ): Promise<AddOnsOfAPlanChange> {
        const billingCycle = sub.billingCycle;
        assertBillingCycle(billingCycle, `The subscription of tenant ${tenantId}`);
        const switching = {
            tenantId,
            subscription: { id: sub.id ?? null, plan: sub.plan, billingCycle },
            target: { planKey: notice.replacement.planKey, features: notice.replacement.features },
            at: now,
            chargeNet: 0,
            zone: installationZoneOf(this.settings),
        };
        return this.addOns ? this.addOns.ofVersionChange(switching) : noAddOnsOf(0);
    }

    /**
     * Binds the subscription back to the version retired, where the switch's
     * contract failed, keeping a change scheduled meanwhile; whether it was. Where it was not, the log names
     * the subscription.
     */
    private async putBack(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        notice: VersionRetiredNotice,
    ): Promise<boolean> {
        const back = await bindRetiredAgain(
            this.writes,
            tenantId,
            sub,
            notice,
            installationZoneOf(this.settings),
            this.logger,
        );
        this.entitlements.invalidateTenant(tenantId);
        return back;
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
     * version offer follows.
     */
    private isOpen(sub: SubscriptionUsageRecord, notice: VersionRetiredNotice, now: Date): boolean {
        if (cancellationHasLanded(sub, now) || sub.pendingPlan) return false;
        const fromHeld = this.blockedPlans?.asSource?.includes(sub.plan) ?? false;
        const toHeld = this.blockedPlans?.asTarget?.includes(notice.replacement.planKey) ?? false;
        return !fromHeld && !toHeld;
    }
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

function refused(code: string, message: string): UnprocessableEntityException {
    return new UnprocessableEntityException({ code, message, params: {} });
}
