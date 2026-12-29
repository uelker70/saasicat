// The free switch an add-on retirement offers (`SC-BUN-106`): a booking told
// that its add-on version is being retired may move to the named replacement at
// once, rather than wait for the date.
//
// The switch takes effect immediately and keeps the booking, its period, its
// terms and its rhythm. Where the replacement costs more, the subscription goes
// on paying what it paid for the add-on until the date: the contract the switch
// writes names the replacement at its own price, marked as the move's is, and
// holds the difference as a discount line (`SC-BUN-096`). Where it costs the
// same or less, its price applies from the booking's next period. Agreeing to
// the replacement ends the right to cancel without the minimum term, which
// rests on the booking being on the version retired.
//
// What the switch holds is the difference between the two versions' prices for
// the plan the add-on runs beside, so it is open only while neither that plan
// nor the rhythm it is billed in changes before the date: a change scheduled
// to land before it, or a retirement told to move the subscription to another
// plan before it. A retirement onto another version of the same plan changes
// neither, since an add-on's price and fit depend on the plan's key and rhythm
// alone. The difference is priced from the catalogue for the plan the
// subscription is on, not from the notice, whose prices are those of the plan
// it was told for, and it stays as agreed: a change of plan after the switch
// prices the add-on anew and takes the same difference off.
//
// It is closed too while the early switch of the plan holds the price of this
// add-on (`SC-BUN-116`): what that one holds hangs on the plan the subscription
// left, and is worked out anew for the replacement when the retirement moves
// the booking on its date. The two would hold one price against two plans.
//
// It is closed as well while a step that is due has not been made and a run is
// still to make it. One of the plan (`PlanStepsWaitedForService`) closes it
// whichever version it leads to: that plan may include the add-on, which then
// ends on the date of the step, and the replacement taken in the meantime would
// be paid for beside it. One of the booking itself, a switch its subscriber
// scheduled, takes it off the version retired from a day that has passed. The
// early switch takes the place of neither, so it can wait for the run; what no
// run makes closes nothing, or it would stay closed for good, and the switch is
// priced beside the plan and in the rhythm the subscription keeps.
//
// It is not open in a trial, which has no contract to hold a price on, nor for a
// booking that does not run past the date, which has nothing to move to; nor
// where the plan the subscription is bound to and the add-ons that stay hold
// every feature of the replacement already, since from the switch on they would
// be paid for twice (the plan may have come to hold it after the notice). It is
// decided before the lock on the subscription and written under it
// (`BookingLock.writeAsDecided`), claimed only while the booking is still on the
// version retired and its cancellation stands as it was read. The switch and its
// contract are written on one transaction or not at all.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    addsToAQuota,
    dayInZone,
    installationZoneOf,
    retirementSwitchTerms,
    type BillingCycle,
    type BundleRepository,
    type BundleRetirementSwitchResult,
    type BundleRetirementSwitchTerms,
    type BundleVersionRetiredNotice,
    type BundleVersionRow,
    type PlanCatalogSettings,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionContractRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type PlatformErrorCode,
    type TransactionContext,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { coverageOfAVersionMovedTo, holdersNamed, planNamed } from './add-on-covered.js';
import { addOnMisfits, misfitRefusal, type PlanInRhythm } from './add-on-fits-plan.js';
import { holdsAnAddOnPrice } from './add-on-prices-held.js';
import { BookingLock, StandingMoved, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { writesTheContractDue } from './make-what-was-due.js';
import { bundleVersionSide } from './bundle-version-sides.js';
import { bookingOverBy, planAt } from './bundle-retirement-reach.js';
import { BundleVersionRetirementService } from './bundle-version-retirement.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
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
import { intendedContractOf, wouldWriteAFirstContract } from './freeze-contract-after.js';
import type { PlansAhead } from './plans-ahead.js';
import { plansStillAheadOf } from './plan-steps-waited-for.js';
import { PlanStepsWaitedForService, type DuePlanSteps } from './plan-steps-waited-for.service.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { PLANS_AHEAD_TOKEN, SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';

/** The switch a booking could take now: the retirement it answers, and what it costs. */
interface OpenSwitch {
    readonly notice: BundleVersionRetiredNotice;
    readonly terms: BundleRetirementSwitchTerms;
}

/**
 * A switch decided before the lock: the booking and the retirement as read,
 * its terms, and the contract it ends in — null where the installation keeps
 * none.
 */
interface SwitchDecided extends OpenSwitch {
    readonly booking: SubscriptionBundleRecord;
    readonly contract: ContractOfAChange | null;
}

@Injectable()
export class BundleRetirementSwitchService {
    private readonly logger = new Logger(BundleRetirementSwitchService.name);

    constructor(
        @Inject(BundleVersionRetirementService)
        private readonly retirements: BundleVersionRetirementService,
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository,
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(PLANS_AHEAD_TOKEN)
        private readonly plansAhead: PlansAhead,
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: EntitlementService,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // The zone the days a refusal names are read in; UTC where the file
        // names none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // The name a refusal gives the plan that holds the replacement; its
        // key where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // The lock a switch is written under; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Whether a step of the plan is due that a run still makes; the module
        // always provides it.
        @Inject(PlanStepsWaitedForService)
        private readonly planSteps: Pick<PlanStepsWaitedForService, 'dueStepsOf'>,
        // Says which add-on prices the contract in force holds. Without it no
        // contract is kept, and nothing is held.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository | null = null,
    ) {}

    /** What switching the booking now would cost, or null where it cannot switch. */
    async openFor(
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
    ): Promise<BundleRetirementSwitchTerms | null> {
        const open = await this.openOrRefused(sub, booking, now);
        return 'terms' in open ? open.terms : null;
    }

    /**
     * Switches the booking `subscriptionBundleId` to `bundleVersionId`,
     * provided it is still the replacement the retirement names.
     *
     * The contract an activation still owes is written first, and the switch then
     * refused as changed: its own would otherwise be the tenant's first, from
     * today on, and nobody charge the days before it (`SC-CHG-057`). Where that one
     * cannot be written, neither is the switch.
     *
     * Decided before the lock on the subscription and written under it with the
     * contract that names the replacement, while the subscription, the add-ons
     * running and the contracts are as the decision read them
     * (`BookingLock.writeAsDecided`); otherwise refused with
     * `SUBSCRIPTION_CHANGED`, nothing written.
     */
    async switchNow(
        tenantId: string,
        subscriptionBundleId: string,
        bundleVersionId: string,
        now = new Date(),
    ): Promise<BundleRetirementSwitchResult> {
        const due = await writesTheContractDue({ dueContracts: this.contractFreeze }, tenantId);
        if (due === 'written') throw new ConflictException(SUBSCRIPTION_CHANGED);
        const { decided } = await writeWithItsContract(
            {
                lock: this.lock,
                logger: this.logger,
                what: 'an add-on retirement switch',
                notWritten: BILLING_ERROR_CODES.BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN,
            },
            tenantId,
            now,
            () => this.decide(tenantId, subscriptionBundleId, bundleVersionId, now),
            (decision, tx) => this.write(decision, tx),
        );
        await recordChargesAfter(
            this.charges,
            tenantId,
            'an add-on retirement switch',
            this.logger,
        );
        const { booking, notice, terms } = decided;
        return {
            subscriptionBundleId: booking.id,
            fromBundleVersionId: notice.retired.bundleVersionId,
            bundleVersionId: notice.replacement.bundleVersionId,
            heldUntilDay: terms.held?.lastDay ?? null,
        };
    }

    /** The switch to `bundleVersionId` decided at `now`, before the lock, or its refusal, thrown. */
    private async decide(
        tenantId: string,
        subscriptionBundleId: string,
        bundleVersionId: string,
        now: Date,
    ): Promise<SwitchDecided> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) throw subscriptionNotFound(tenantId);
        const booking = await this.bookings.findById(subscriptionBundleId);
        // A booking of another subscription reads as not found, as a missing
        // one does, so a request learns nothing about bookings not its own.
        if (!booking || booking.subscriptionId !== sub.id) {
            throw new NotFoundException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, {
                    subscriptionBundleId,
                }),
            );
        }
        const open = await this.openOrRefused(sub, booking, now);
        if ('refusal' in open) throw open.refusal;
        const { notice, terms } = open;
        if (notice.replacement.bundleVersionId !== bundleVersionId) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_CHANGED,
                message:
                    'The retirement changed since it was shown. Look at it again before switching.',
                params: {},
                retirement: notice,
            });
        }
        // Where contracts are frozen, the switch ends in one: composed whole
        // here, to be written with it, and refused while nothing has moved
        // where it cannot name the subscriber.
        const contract = await composeTheContract(
            this.contractFreeze,
            tenantId,
            {
                plan: sub.planVersion.planId,
                // The version bound stays: only the add-on moves.
                planVersionId: null,
                boundAt: now,
                addOnsEnding: [],
                addOnsEndAt: now,
                addOnsLeftOut: [],
                addOnMoved: {
                    subscriptionBundleId: booking.id,
                    to: notice.replacement.bundleVersionId,
                },
                terms: contractTermsOf(notice, terms, booking.id),
                onlyAsSuccessor: false,
            },
            intendedContractOf(sub, now),
        );
        return { booking, notice, terms, contract };
    }

    /**
     * Moves the booking onto the replacement on the lock's transaction and
     * writes the contract the switch ends in. A write that claims nothing is
     * refused as changed, and the switch rolls back.
     */
    private async write(
        { booking, notice, contract }: SwitchDecided,
        tx: TransactionContext,
    ): Promise<void> {
        // `moveToVersion` is required where add-on versions are retired.
        const moved = await this.bookings.moveToVersion!(
            booking.id,
            notice.retired.bundleVersionId,
            notice.replacement.bundleVersionId,
            { whileCancellation: booking },
            tx,
        );
        if (!moved) throw new StandingMoved();
        await writeTheContract(this.contractFreeze, contract, tx);
    }

    /** Whether the booking can switch at `now`, and what it then costs; or why it cannot. */
    private async openOrRefused(
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
    ): Promise<OpenSwitch | { readonly refusal: UnprocessableEntityException }> {
        const notice = sub.id
            ? await this.retirements.pendingForBooking(sub.id, booking.id, now)
            : null;
        // Nothing to switch: no retirement waits for its date, or the booking
        // does not run past it — it, or the subscription paying for it, ends
        // by then — and has nothing to move to. One whose cancellation lands
        // after the date may switch, and its cancellation stands.
        if (
            !notice ||
            bookingOverBy(booking, cancellationLandsAt(sub), new Date(notice.effectiveAt))
        ) {
            return {
                refusal: refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING),
            };
        }
        if (sub.status === 'TRIAL') {
            return {
                refusal: refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_IN_TRIAL),
            };
        }
        if (await this.isDueToSwitchItself(notice.tenantId, sub, booking, now)) {
            return {
                refusal: refused(BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING),
            };
        }
        const [retired, replacement] = await Promise.all([
            this.versionNamed(notice.retired.bundleVersionId),
            this.versionNamed(notice.replacement.bundleVersionId),
        ]);
        const bundleName = replacement.label;
        const date = new Date(notice.effectiveAt);
        const movesOn = dayInZone(date, installationZoneOf(this.settings));
        const due = await this.planSteps.dueStepsOf(notice.tenantId, sub, now);
        // The plan for every moment the price would be held: the last one
        // before the date included, a change landing on the date not.
        const { plan, lastBefore } = await this.plansUntil(date, sub, now, due);
        if (
            due.waitedForSince !== null ||
            plan.planKey !== lastBefore.planKey ||
            plan.billingCycle !== lastBefore.billingCycle ||
            (await holdsAnAddOnPrice(this.contracts, notice.tenantId, [booking], 'plan', now))
        ) {
            return {
                refusal: new UnprocessableEntityException({
                    code: BILLING_ERROR_CODES.BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES,
                    message:
                        `${bundleName} moves to its new version on ${movesOn}, ` +
                        'and your plan changes before then, so the price a switch would keep is ' +
                        'not known yet. Switch once your plan has changed, or let it move on that date.',
                    params: { bundleName, date: movesOn },
                    dayParams: ['date'],
                }),
            };
        }
        const rhythm = (booking.billingCycle as BillingCycle | null) ?? plan.billingCycle;
        // The announcement asked the replacement to run beside the plan at the
        // date, and every plan change since has asked it again (`SC-BUN-044`);
        // with nothing changing the plan before the date, that is the plan now.
        // Asked here all the same, for the rhythm a booking billed with the
        // plan takes from it.
        const [misfit] = addOnMisfits(replacement, plan, rhythm);
        if (misfit) {
            return {
                refusal: new UnprocessableEntityException(
                    misfitRefusal(misfit, replacement, plan, rhythm),
                ),
            };
        }
        const standingNames = await this.entitlements.standingNames();
        const coverage = await coverageOfAVersionMovedTo(
            {
                bookings: this.bookings,
                bundles: this.bundles,
                addOnsAhead: { of: (id) => this.retirements.addOnsAhead(id) },
                standingNames,
            },
            booking.subscriptionId,
            replacement,
            sub.planVersion,
            now,
        );
        if (coverage.covered) {
            const coveredBy = holdersNamed(await planNamed(this.catalogs, plan.planKey), coverage);
            return {
                refusal: replacementCovered(
                    bundleName,
                    coveredBy,
                    movesOn,
                    addsToAQuota(replacement),
                ),
            };
        }
        // Not null: `addOnMisfits` refuses a replacement without a price here.
        const terms = retirementSwitchTerms(
            {
                retired: bundleVersionSide(standingNames, retired, plan.planKey),
                replacement: bundleVersionSide(standingNames, replacement, plan.planKey),
                lastDayToCancel: notice.lastDayToCancel,
            },
            rhythm,
        )!;
        return { notice, terms: { ...terms, billingCycle: rhythm } };
    }

    /**
     * The plan `sub` is on now and the one it is on at the last moment before
     * `date`, a step that is due counted as made where one still makes it.
     */
    private async plansUntil(
        date: Date,
        sub: SubscriptionUsageRecord,
        now: Date,
        due: DuePlanSteps,
    ): Promise<{ readonly plan: PlanInRhythm; readonly lastBefore: PlanInRhythm }> {
        // Key and rhythm are all that is asked of the plans ahead, so no plan
        // version is read.
        const { subscription, ahead } = await plansStillAheadOf(
            (one) => this.plansAhead.inRhythmOf(one),
            sub,
            now,
            due,
        );
        return {
            plan: planAt(subscription, now, ahead),
            lastBefore: planAt(subscription, new Date(date.getTime() - 1), ahead),
        };
    }

    /**
     * Whether a switch `booking` has scheduled itself is due at `now` and its run
     * still makes it: not while the subscription is without a contract, since
     * that run waits until one is in force.
     */
    private async isDueToSwitchItself(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        { pendingVersionEffectiveAt: switchesAt }: SubscriptionBundleRecord,
        now: Date,
    ): Promise<boolean> {
        if (!switchesAt || switchesAt > now) return false;
        return !(await wouldWriteAFirstContract(this.contractFreeze, tenantId, sub, now));
    }

    /**
     * A version a retirement names. Versions are not deleted, so a missing one
     * is a catalogue that lost a row the retirement was announced with: said,
     * rather than answered for.
     */
    private async versionNamed(id: string): Promise<BundleVersionRow> {
        const version = await this.bundles.findVersionById(id);
        if (!version) {
            throw new Error(`The add-on version ${id} a retirement names is not in the catalogue.`);
        }
        return version;
    }
}

/**
 * What the contract of the switch of `subscriptionBundleId` records of the
 * retirement: which one it answers, the booking's line, and the price held
 * until its date where the replacement costs more.
 */
function contractTermsOf(
    notice: BundleVersionRetiredNotice,
    { held }: BundleRetirementSwitchTerms,
    subscriptionBundleId: string,
): RetirementContractTerms {
    return {
        retirementId: notice.retirementId,
        kind: 'switch',
        addOn: {
            bundleVersionId: notice.replacement.bundleVersionId,
            subscriptionBundleId,
        },
        priceHold: held && {
            amountNet: held.amountNet,
            until: new Date(notice.effectiveAt),
            lastDay: held.lastDay,
        },
    };
}

/**
 * The refusal for a switch to the replacement of the add-on named `bundleName`
 * that `coveredBy` — the plan first, then each add-on — hold whole already.
 * Whether the booking ends on `date` (a day) instead of moving is asked again
 * on that date (`heldAtItsDate`), of the plan and the add-ons of that day and
 * with every booking due to move then weighed together, so the sentence
 * promises the end only where they still hold it — unless the replacement
 * `addsToQuota`: then it moves on that date all the same.
 */
function replacementCovered(
    bundleName: string,
    coveredBy: string,
    date: string,
    addsToQuota: boolean,
): UnprocessableEntityException {
    const code = addsToQuota
        ? BILLING_ERROR_CODES.BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA
        : BILLING_ERROR_CODES.BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED;
    return new UnprocessableEntityException({
        ...codedError(code, { bundleName, coveredBy, date }),
        dayParams: ['date'],
    });
}

function refused(code: PlatformErrorCode): UnprocessableEntityException {
    return new UnprocessableEntityException(codedError(code, {}));
}
