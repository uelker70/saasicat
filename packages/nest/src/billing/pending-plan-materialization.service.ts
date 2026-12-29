import {
    ConflictException,
    HttpException,
    Inject,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import {
    installationZoneOf,
    type ImmediatePlanChangeInput,
    type PlanCatalogSettings,
    type PlatformErrorBody,
    type RecordedChangeFailure,
    type RlsBypassPort,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
} from '@saasicat/core';
import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';

import { EntitlementService } from '../entitlement/entitlement.service.js';
import { periodRunningAt } from './billing-period.js';
import { cancellationLandsAt, type CancellationDates } from '../entitlement/landed-cancellation.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    type DuePendingPlanChange,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { recordChargesBefore } from './charges/record-charges-before.js';
import { SubscriberChargeService, type BookingMoved } from './charges/subscriber-charge.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type ContractFreezePort,
    type ContractOfAChange,
} from './contract-freeze.tokens.js';
import {
    composeTheContract,
    ContractMoved,
    RefusedByItsContract,
    writeTheContract,
} from './contract-of-a-change.js';
import {
    countingOnFrom,
    failureOfTheContract,
    failureToldApart,
    hasMoved,
    lastMomentRunning,
    lateContractBeginsAt,
    momentBefore,
    untilItsContractHolds,
    writeTheContractDueFirst,
    type ChangeTriedFirst,
    type ContractFailure,
    type DueMoveFirst,
    type TriedInVain,
} from './a-change-a-run-makes.js';
import { scheduledChangeKeepsTheVersion } from './features-the-change-binds.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { noAddOnsOf, type AddOnsOfAPlanChange } from './add-ons-a-plan-change-ends.js';
import { BookingLock, type UnderTheBookingLock } from './booking-lock.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import {
    SCHEDULED_CHANGE_FAILED,
    calendarOpenedAt,
    dueChangeOf,
    isSettledByItsCancellation,
    takesEffectByTheChange,
    rhythmTheChangeLandsIn,
} from './scheduled-change.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { RetirementMoveService } from './retirement-move.service.js';

// PendingPlanMaterializationService (#19) — materializes scheduled plan changes
// at the effective date. A scheduled change (downgrade/cycle) only sets
// `pendingPlan` + `pendingEffectiveAt`; otherwise the effective plan is only
// resolved LAZILY in the entitlement resolver (`resolveEntitlementPlan`) — there
// is no materialization point at which follow-up actions (contract freeze, audit,
// invoicing) could trigger.
//
// This run applies due pending changes via `TenantSubscriptionWritePort.
// changePlanImmediate` — that clears the pending fields AND triggers the
// adapter-/hook-side follow-up actions (freeze etc.). TRIAL is excluded:
// there the trial entitlement plan applies during the trial, and the transition
// is driven by the trial lifecycle.
//
// A change and its contract are one (`SC-CHG-037`): the contract is composed
// with the decision, and written on the transaction the change is written on.
// Where it is refused or cannot be written, nothing of the change stands, so
// it stays due, and the next run makes both.
//
// An add-on the plan the change binds holds whole, together with the add-ons
// that stay, ends when the change takes effect — at the moment it was
// scheduled for, however late the run comes — and not before: scheduling
// cancels nothing, so until the new plan is there the add-on runs, is paid
// for, and nothing is lost where the change stays due. Which add-ons end is
// decided here, from those running at that moment; what the preview said when
// the change was scheduled was an announcement. Each end is recorded, the
// contract of the change names it, and the journal credits a period of it
// already charged from that moment on the invoice of the change.
//
// Each tenant's change is decided before the lock an add-on booking takes on
// its subscription, and written under it with the ends of its add-ons, on one
// transaction of that tenant's (`BookingLock.decideUntilItHolds`): an add-on
// booked or moved onto another version in between is neither left running
// beside a plan that includes it nor ended on a version nobody decided on.
// Where the subscription, its add-ons or its contracts moved between the
// decision and the lock, or what its contract was composed from moved while
// it was held — an operator's refresh, the subscriber's tax, a code redeemed,
// none of which takes the lock —, the change is decided again against what
// they are now, at the time it is by then; where they moved before every
// attempt, it stays due, audited as `subscription-moved`, and the next run
// decides it. Where an add-on moved under the lock, nothing of the change is
// written and the next run decides it. Where a store fails, nothing is written
// either, and the audit says which: the add-ons' (`add-ons-not-ended`), the
// contract's (`contract-not-written`), or the subscription's or the lock's
// (`failed`). Where the application's query describes the change otherwise than
// the subscription schedules it, no run can make it: `query-disagrees`.
//
// A retirement's move that was due by the date of the change and is not made
// yet is made first (`RetirementMoveService.makeDueMoveOf`, `SC-CHG-052`): once
// the change has taken the subscription off the version retired no run moves it
// any more, and nothing would charge the days in between. The move may carry
// the change over to the replacement's plan, so the change is named again after
// it. Where the move cannot be made the change stays due, audited as
// `retirement-move-not-made`: made first, its contract would price from its
// date, and one the move wrote after it would hold on no day. The change is
// tried in vain with the move then, for the move's reason, unless nobody removes
// that reason (`RetirementMoveService.makeDueMoveOf`). It stays due as well,
// audited as `failed`, where it cannot be read whether a move is due. A move due
// at the very moment of the change holds up nothing where it cannot be made: no
// day lies between the two, the change is made without it, and the move later
// prices from the same date. A move due after the change waits for the change
// instead, and `RetirementMoveService` decides that. Only a change of the rhythm
// alone leaves either of these two to be made.
//
// Then the steps due before the date on the add-ons are made
// (`BundleVersionSwitchRunService.makeDueStepsOf`, `SC-CHG-055`): an add-on the
// plan of the change includes ends with it, and nothing would charge it for the
// time it had moved to another price. Where one of them cannot be made the change
// stays due in the run, audited as `add-on-step-not-made`. What a tenant does
// goes past it, so none is refused for it.
//
// The run moves the subscription's window, so it keeps the account around it
// as a renewal job does: what the window that ends still owes is charged
// before the change, and the change itself once it is made.
//
// A tenant who changes the plan, cancels or ends at once while their change is
// due and not made yet has it made first (`makeDueChangeOf`), by this same
// path and for that tenant alone, so what they do next stands on what they
// were shown would hold from its date. Whether they are held up where it was
// tried in vain is their action's to say (`makesWhatWasDue`).
//
// The service is opt-in: it is only registered if the consumer provides a
// `pendingPlanQueryPort`. The cron trigger (timing) is supplied by the
// consumer — it calls `materializeDuePlanChanges()`.

/** The name the run writes its audit entries under: `job:platform:scheduled-plan-changes`. */
const JOB = 'scheduled-plan-changes';

/** Why a due change was not made, as its audit entry says it. */
type ChangeFailure =
    | ContractFailure
    | {
          readonly reason:
              'subscription-moved' | 'retirement-move-not-made' | 'add-on-step-not-made';
      }
    | {
          readonly reason: 'add-ons-not-ended' | 'query-disagrees' | 'failed';
          readonly error: string;
      };

/** What the run, or the action of a tenant that makes their change first, makes changes with. */
interface Making {
    /** The moment it was asked at, which a change it makes is due by. */
    readonly now: Date;
    /** The time it is by then, which a contract that cannot begin at the date begins at. */
    readonly clock: () => Date;
    /**
     * The moment whose period a change leaves its subscription in: the time it
     * is for a run, and `now` for a tenant's action, which decides on that
     * period next and showed it as of then.
     */
    readonly periodAt: () => Date;
    /** Every tenant's due changes, as the application's query names them. */
    readonly named: () => Promise<DuePendingPlanChange[]>;
    /** Whether a change is made though a step due before it on an add-on is not. */
    readonly passesAddOnSteps: boolean;
    /**
     * Whether a change that takes the subscription off the version a retirement
     * was to move it off is made though that move was tried and nobody can remove
     * what stands in its way: where the tenant acts, for whom the change is the
     * way out. A run leaves both due, since the move may still come.
     */
    readonly passesTheMove: boolean;
    /** Told that such a step moved a booking, which it did also where the change fails. */
    readonly onAddOnStepMade: () => void;
}

/**
 * What became of a due change: `applied`, `declined` where the cancellation
 * settles it, `left-due` where it moved since the query found it, `recorded`
 * where nobody tried it, or it waits for a move whose cause nobody removes or
 * for a step of an add-on, and the audit log holds why, or the change tried in
 * vain.
 */
type ChangeOutcome = 'applied' | 'declined' | 'left-due' | 'recorded' | TriedInVain;

/** Tried in vain for no reason of its contract's. */
const FAILED_IN_VAIN: TriedInVain = { refusal: null };

/** A due change as decided before the lock, for the moment it takes effect. */
interface DueChangeDecided {
    /** The subscription as read for it; null where no usage port reads it. */
    readonly read: SubscriptionUsageRecord | null;
    /** When it takes effect: the moment it was scheduled for. */
    readonly from: Date;
    readonly write: ImmediatePlanChangeInput;
    readonly addOns: AddOnsOfAPlanChange;
    /** Null where no contracts are frozen. */
    readonly contract: ContractOfAChange | null;
}

/**
 * Thrown where a due change is not made, before or under the lock: with the
 * failure its audit entry records, `booking-moved` where an add-on moved under
 * the lock, which no entry records, or none where it is not scheduled any more
 * as it was found.
 */
class DueChangeNotMade extends Error {
    constructor(
        readonly read: SubscriptionUsageRecord | null,
        readonly failure: ChangeFailure | 'booking-moved' | null,
        /** What its contract refused it with, where that is why. */
        readonly refusal: HttpException | null = null,
    ) {
        super('The scheduled change was not made; it stays due.');
    }
}

/** `DueChangeNotMade` where the contract of the change was refused, or not written, for `error`. */
function notConcluded(read: SubscriptionUsageRecord | null, error: unknown): DueChangeNotMade {
    const refusal = error instanceof HttpException ? error : null;
    return new DueChangeNotMade(read, failureOfTheContract(error), refusal);
}

/**
 * `refusal`, which the contract of `change` was refused with, as whoever chose
 * something else reads it: with the plan that change leads to beside it, since
 * the reason is about that one. One of the application's own that carries no
 * body has nothing to name it beside.
 */
function namingTheChange(refusal: HttpException, change: DuePendingPlanChange): HttpException {
    const body = refusal.getResponse();
    if (typeof body !== 'object') return refusal;
    const named: Pick<PlatformErrorBody, 'scheduledChange'> = {
        scheduledChange: { planKey: change.pendingPlan },
    };
    return new HttpException({ ...body, ...named }, refusal.getStatus(), { cause: refusal });
}

/** `change` tried in vain, for what its contract, or that of the move it waits for, was refused with. */
function triedInVain(change: DuePendingPlanChange, refusal: HttpException | null): TriedInVain {
    return { refusal: refusal && namingTheChange(refusal, change) };
}

/** Thrown where the subscription's cancellation settles the change, which is then declined. */
class SettledByItsCancellation extends Error {}

@Injectable()
export class PendingPlanMaterializationService {
    private readonly logger = new Logger(PendingPlanMaterializationService.name);

    constructor(
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly query: PendingPlanQueryPort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        private readonly entitlements: EntitlementService,
        // Optional; writes the contract a change ends in. Without it the
        // entitlement resolution stays version-/catalog-pinned.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        // The run applies every tenant's due change, reads and writes, so under
        // row-level security it works inside the bypass: without the frame a
        // forced policy leaves it nothing to see and nothing to write, and it
        // reports that as a quiet night.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Where the change records what the subscriber agreed to when they
        // scheduled it: read before the write that clears it, and handed to
        // the contract it ends in. Without it the contract takes the file's.
        @Optional()
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly usage: SubscriptionUsagePort | null = null,
        // Where a change that could not be made is recorded for the operator.
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: Pick<AdminAuditService, 'log'> | null = null,
        // The zone the window a change opens is counted in. Optional only so a
        // test can build the service directly; the platform always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Both provided by the module that provides this run, so required in
        // the container: a change that weighs no add-on, or cannot end one,
        // ends none. Null only in a service constructed directly.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: AddOnsBesideAChangeService | null = null,
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // The lock each tenant's change is written under, beside its
        // bookings; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Present where a charge journal is configured.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // Present where plan versions are retired: makes the move that was due
        // before a change.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<
            RetirementMoveService,
            'makeDueMoveOf' | 'foreseeDueMoveOf'
        > | null = null,
        // Makes what was due on the add-ons before a change. Absent where none
        // are sold or no notices are kept, and none has a step due then.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
    ) {}

    /**
     * The failures already written to the audit log by this process, so a
     * change that fails on every run is recorded once rather than every
     * quarter of an hour. A restart records it once more.
     */
    private readonly auditedFailures = new Set<string>();

    async materializeDuePlanChanges(now: Date = new Date()): Promise<{ applied: number }> {
        return readAcrossTenants(this.rlsBypass, () => this.materializeAll(now));
    }

    /**
     * Makes the change of `tenantId` that is due at `now` and not made yet, by
     * the path of the run, before something the tenant does is decided on
     * `read`, the subscription as read for it. Answers `made` where that change is
     * settled — made here, or by a run or a request at the same moment —, or a
     * retirement's move or a step of an add-on due beside it was made, so `read` no longer stands and
     * has to be read again; `stands` where the subscription still stands as read,
     * nobody having tried a change; and why, where one was tried in vain, with
     * whether such a step was made before it. A store that fails as it says what
     * is due leaves the change tried in vain: nobody knows then that no run
     * would make it.
     *
     * A move due after the change waits for it, and is made here once the
     * change is.
     *
     * `clock` is the time it is by then, where the caller has had something else
     * made since `now`.
     *
     * Asked of every action a tenant takes, so where `read` holds no change
     * that is due it reads nothing. What is due is the query port's to say:
     * a change it does not name yet is left as it is. It answers for every
     * tenant, so it is asked inside the bypass, and only the change of
     * `tenantId` is taken from it, which is made in the caller's own frame.
     *
     * Never throws: a change that cannot be made is recorded as the run
     * records it and stays due.
     */
    async makeDueChangeOf(
        tenantId: string,
        read: SubscriptionUsageRecord,
        now: Date,
        clock: () => Date = countingOnFrom(now),
    ): Promise<ChangeTriedFirst> {
        const due = dueChangeOf(read, now, installationZoneOf(this.settings));
        if (!due) return 'stands';
        const tried = await this.settlesTheChangeOf(tenantId, due, { now, clock });
        if (hasMoved(tried)) await this.makeTheMoveAfter(tenantId, { now, clock });
        return tried;
    }

    /**
     * What a tenant who chose something else now would be refused with because the
     * change scheduled on `read` is due and its contract, or that of the move it
     * waits for, is refused (`makeDueChangeOf`); null where nothing would refuse
     * them for it. Composed as the change is when it is made, and written nowhere,
     * for a preview to name before the tenant confirms.
     *
     * A store that fails is no reason anybody could remove, and may answer again by
     * the time they confirm: it is logged, and null here.
     */
    async refusalOfDueChange(
        tenantId: string,
        read: SubscriptionUsageRecord,
        now: Date,
    ): Promise<HttpException | null> {
        if (!dueChangeOf(read, now, installationZoneOf(this.settings))) return null;
        try {
            const everyTenants = await readAcrossTenants(this.rlsBypass, () =>
                this.query.findDuePendingPlanChanges(now),
            );
            const change = everyTenants.find((one) => one.tenantId === tenantId);
            if (!change || takesEffectByTheChange(change, change.pendingEffectiveAt)) return null;
            const refusal = await this.refusalByItsContract(change, now);
            return refusal && namingTheChange(refusal, change);
        } catch (error) {
            if (!(error instanceof DueChangeNotMade || error instanceof SettledByItsCancellation)) {
                this.logger.error(
                    `Whether the scheduled change of tenant ${tenantId} can be made could not be ` +
                        `foreseen: ${String(error)}`,
                );
            }
            return null;
        }
    }

    /** What the contract of `change`, or of the move due before it, would refuse it with at `now`. */
    private async refusalByItsContract(
        change: DuePendingPlanChange,
        now: Date,
    ): Promise<HttpException | null> {
        const scheduledFor = scheduledMomentOf(change);
        const read = await this.schedulingAsFound(change, scheduledFor);
        if (!read) return null;
        const move = await this.dueMoves?.foreseeDueMoveOf(read, now, momentBefore(scheduledFor));
        if (typeof move === 'object') return move.refusal;
        if (move === 'not-made' && scheduledChangeKeepsTheVersion(read)) return null;
        const contractFrom = await this.contractBeginsAt(change.tenantId, scheduledFor, {
            cancellation: read,
            now,
        });
        const zone = installationZoneOf(this.settings);
        const addOns = await this.addOnsAt(change, read, scheduledFor, zone);
        const contract = await this.contractOf(change, read, {
            boundAt: scheduledFor,
            contractFrom,
            addOns,
        });
        return contract instanceof DueChangeNotMade ? contract.refusal : null;
    }

    /** Makes the retirement's move of `tenantId` that was due after its change, now made. */
    private async makeTheMoveAfter(
        tenantId: string,
        { now, clock }: Pick<Making, 'now' | 'clock'>,
    ): Promise<void> {
        if (!this.dueMoves) return;
        try {
            const read = await this.usage?.findForTenant(tenantId);
            if (read) {
                await this.dueMoves.makeDueMoveOf(tenantId, read, now, {
                    clock,
                    passesAddOnSteps: true,
                });
            }
        } catch (error) {
            this.logger.error(
                `The subscription of tenant ${tenantId} could not be read for a retirement's ` +
                    `move due after its scheduled change: ${String(error)}`,
            );
        }
    }

    /** Makes the change of `tenantId` due since `due`, as the query names it (`makeDueChangeOf`). */
    private async settlesTheChangeOf(
        tenantId: string,
        due: Date,
        { now, clock }: Pick<Making, 'now' | 'clock'>,
    ): Promise<ChangeTriedFirst> {
        const timeZone = installationZoneOf(this.settings);
        let isMoved = false;
        const making: Making = {
            now,
            clock,
            periodAt: () => now,
            named: () =>
                readAcrossTenants(this.rlsBypass, () => this.query.findDuePendingPlanChanges(now)),
            passesAddOnSteps: true,
            passesTheMove: true,
            onAddOnStepMade: () => {
                isMoved = true;
            },
        };
        let inVain: TriedInVain | null = null;
        try {
            const everyTenants = await making.named();
            const left: DuePendingPlanChange[] = [];
            for (const change of everyTenants.filter((one) => one.tenantId === tenantId)) {
                const { outcome, movedFirst } = await this.apply(change, making);
                isMoved ||= movedFirst;
                if (outcome === 'applied') return 'made';
                if (typeof outcome === 'object') inVain = outcome;
                else if (outcome !== 'recorded') left.push(change);
            }
            await this.recordDisagreements(left, making);
            if (isMoved && !inVain) return 'made';
            // Made by somebody else meanwhile, it was not tried in vain.
            const stands = await this.usage?.findForTenant(tenantId);
            if (stands && dueChangeOf(stands, now, timeZone)?.getTime() !== due.getTime()) {
                return 'made';
            }
        } catch (error) {
            this.logger.error(
                `What is due on the subscription of tenant ${tenantId} could not be read before ` +
                    `what they asked for: ${String(error)}`,
            );
            inVain ??= FAILED_IN_VAIN;
        }
        return inVain ? { ...inVain, isMoved } : 'stands';
    }

    private async materializeAll(now: Date): Promise<{ applied: number }> {
        const clock = countingOnFrom(now);
        const making: Making = {
            now,
            clock,
            periodAt: clock,
            named: () => this.query.findDuePendingPlanChanges(now),
            passesAddOnSteps: false,
            passesTheMove: false,
            onAddOnStepMade: () => {},
        };
        const due = await making.named();

        let applied = 0;
        let declined = 0;
        const left: DuePendingPlanChange[] = [];
        for (const change of due) {
            try {
                const { outcome } = await this.apply(change, making);
                if (outcome === 'declined') declined += 1;
                if (outcome === 'applied') applied += 1;
                if (outcome === 'declined' || outcome === 'left-due') left.push(change);
            } catch (err) {
                // Non-fatal per tenant — one failure must not abort the run.
                this.logger.error(
                    `Pending plan materialisation failed (tenant ${change.tenantId}): ${String(err)}`,
                );
            }
        }

        try {
            await this.recordDisagreements(left, making);
        } catch (error) {
            this.logger.error(
                'Pending plan materialisation: the changes left due could not be compared with ' +
                    `what is scheduled now: ${String(error)}`,
            );
        }

        if (applied > 0) {
            this.logger.log(
                `Pending plan materialisation: applied ${applied} scheduled plan change(s).`,
            );
        }
        if (declined > 0) {
            // Said out loud rather than skipped quietly: a scheduled change that
            // never happens is something an operator may be asked about.
            this.logger.log(
                `Pending plan materialisation: declined ${declined} change(s) on ` +
                    `subscriptions whose cancellation settles them.`,
            );
        }
        return { applied };
    }

    /**
     * Records those of `left`, changes left without an entry, that an account
     * waits for and that the query, asked once more for all of them, still
     * describes otherwise than their subscription schedules them: no later run
     * makes those either (`SC-CHG-043`). Not recorded is one whose cancellation
     * settled it, nor one its subscriber scheduled anew while the run worked,
     * which the next run makes (`SC-BUN-118`). The subscription is therefore
     * read on both sides of the query, and is apart from it on both only where
     * nobody moved it in between.
     */
    private async recordDisagreements(
        left: readonly DuePendingPlanChange[],
        { now, named }: Making,
    ): Promise<void> {
        const timeZone = installationZoneOf(this.settings);
        const waiting = async (tenantId: string): Promise<SubscriptionUsageRecord | null> => {
            const read = await this.readForTheRecord(tenantId);
            return read && dueChangeOf(read, now, timeZone) ? read : null;
        };
        const before = new Map<string, SubscriptionUsageRecord>();
        for (const { tenantId } of left) {
            const read = await waiting(tenantId);
            if (read) before.set(tenantId, read);
        }
        if (before.size === 0) return;
        for (const again of await named()) {
            const first = before.get(again.tenantId);
            if (!first || describedOtherwise(first, again).length === 0) continue;
            const read = await waiting(again.tenantId);
            const apart = read ? describedOtherwise(read, again) : [];
            if (apart.length === 0) continue;
            await this.failed(again, read, {
                reason: 'query-disagrees',
                error:
                    '`PendingPlanQueryPort.findDuePendingPlanChanges` does not describe the ' +
                    `change as the subscription schedules it (${apart.join('; ')})`,
            });
        }
    }

    /**
     * Makes the due change `found`, or answers why not, and whether the move of
     * a retirement due before it was made first (`SC-CHG-052`). Asked once,
     * before the change is decided: made between that decision and the lock, the
     * move would read as somebody else's and cost an attempt. The change is
     * named again after it, since the move carries one that only alters the
     * rhythm over to the replacement's plan.
     */
    private async apply(
        found: DuePendingPlanChange,
        making: Making,
    ): Promise<{ readonly outcome: ChangeOutcome; readonly movedFirst: boolean }> {
        const scheduledFor = await this.momentDue(found, making.now);
        if (!(scheduledFor instanceof Date)) return { outcome: scheduledFor, movedFirst: false };
        let first: DueMoveFirst;
        try {
            first = await this.makeDueMoveBefore(found, scheduledFor, making);
            if (
                first === 'not-made' &&
                making.passesTheMove &&
                (await this.leavesTheVersion(found, scheduledFor))
            ) {
                first = 'none-due';
            }
        } catch (error) {
            return { outcome: await this.notMade(found, null, error), movedFirst: false };
        }
        if (first === 'none-due') {
            const outcome = await this.makeAfterTheAddOns(found, scheduledFor, making);
            return { outcome, movedFirst: false };
        }
        if (first === 'not-made' || typeof first === 'object') {
            await this.failed(found, null, { reason: 'retirement-move-not-made' });
            const outcome = first === 'not-made' ? 'recorded' : triedInVain(found, first.refusal);
            return { outcome, movedFirst: false };
        }
        if (first === 'unread') {
            await this.failed(found, null, {
                reason: 'failed',
                error: 'whether a retirement moves the subscription first could not be read',
            });
            return { outcome: FAILED_IN_VAIN, movedFirst: false };
        }
        return { outcome: await this.makeNamedAgain(found, making), movedFirst: true };
    }

    /**
     * Makes the move of a retirement that was due by `scheduledFor`, where one
     * was and the subscription still schedules `change` for that moment. Throws
     * as `schedulingAsFound` does where nothing of the change is left to make.
     *
     * Only one due before that moment is answered as not made or `unread`: the
     * change waits for it. One due at that very moment is tried apart from
     * those, so that none is tried twice, and is none to wait for, whatever
     * became of it.
     */
    private async makeDueMoveBefore(
        change: DuePendingPlanChange,
        scheduledFor: Date,
        { now, clock, passesAddOnSteps, onAddOnStepMade }: Making,
    ): Promise<DueMoveFirst> {
        if (!this.dueMoves) return 'none-due';
        const read = await this.schedulingAsFound(change, scheduledFor);
        if (!read) return 'none-due';
        const { tenantId } = change;
        const does = { clock, passesAddOnSteps, onAddOnStepMade };
        const before = await this.dueMoves.makeDueMoveOf(tenantId, read, now, {
            ...does,
            dueBy: momentBefore(scheduledFor),
        });
        if (before !== 'none-due') return before;
        const beside = await this.dueMoves.makeDueMoveOf(tenantId, read, now, {
            ...does,
            dueBy: scheduledFor,
        });
        return beside === 'made' ? 'made' : 'none-due';
    }

    /** Whether `change`, where the subscription still schedules it, binds another version. */
    private async leavesTheVersion(
        change: DuePendingPlanChange,
        scheduledFor: Date,
    ): Promise<boolean> {
        const read = await this.schedulingAsFound(change, scheduledFor);
        return read !== null && !scheduledChangeKeepsTheVersion(read);
    }

    /** Makes the change of the tenant of `before`, as the query names it once a move was made. */
    private async makeNamedAgain(
        before: DuePendingPlanChange,
        making: Making,
    ): Promise<ChangeOutcome> {
        let change: DuePendingPlanChange | undefined;
        try {
            change = (await making.named()).find(({ tenantId }) => tenantId === before.tenantId);
        } catch (error) {
            return this.notMade(before, null, error);
        }
        if (!change) return 'left-due';
        const scheduledFor = await this.momentDue(change, making.now);
        return scheduledFor instanceof Date
            ? this.makeAfterTheAddOns(change, scheduledFor, making)
            : scheduledFor;
    }

    /** The moment `change` is due at, or what becomes of it where it is not to be made at `now`. */
    private async momentDue(
        change: DuePendingPlanChange,
        now: Date,
    ): Promise<Date | Exclude<ChangeOutcome, 'applied'>> {
        // A change scheduled before the customer cancelled still comes due.
        // Where the subscription was over by its date, nothing of it is left to
        // make: applying it would open a billing period and write a contract on
        // a subscription whose term is over. The query says too little of the
        // subscription for the rest of the question, which `decide` asks.
        if (takesEffectByTheChange(change, change.pendingEffectiveAt)) return 'declined';
        let scheduledFor: Date;
        try {
            scheduledFor = scheduledMomentOf(change);
        } catch (error) {
            await this.failed(change, null, { reason: 'failed', error: String(error) });
            return 'recorded';
        }
        if (scheduledFor > now) {
            this.logger.error(notDueYet(change, scheduledFor, now));
            return 'left-due';
        }
        return scheduledFor;
    }

    /**
     * What becomes of `change` where `error` was thrown on the way to it, with
     * `read`, the subscription as last read for it, for the entry.
     */
    private async notMade(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        error: unknown,
    ): Promise<Exclude<ChangeOutcome, 'applied'>> {
        if (error instanceof SettledByItsCancellation) return 'declined';
        if (error instanceof DueChangeNotMade) {
            const { failure, refusal } = error;
            if (!failure) return 'left-due';
            if (failure === 'booking-moved') this.sayABookingMoved(change);
            else await this.failed(change, error.read, failure);
            return triedInVain(change, refusal);
        }
        // Thrown by a port the decision reads, or by the lock itself: its
        // reads of the subscription, the add-ons running and the contracts
        // running, or its commit. The account waits for the change all the
        // same (`SC-PRIC-155`), and the audit log is where an operator
        // looks for whom.
        await this.failed(change, read, { reason: 'failed', error: String(error) });
        return FAILED_IN_VAIN;
    }

    /**
     * Says that `change` was not made because an add-on moved under the lock. No
     * failure to record, since the next attempt decides it afresh, but a tenant
     * may have been refused for it.
     */
    private sayABookingMoved(change: DuePendingPlanChange): void {
        this.logger.log(
            `The scheduled change of tenant ${change.tenantId} to ${change.pendingPlan} was not ` +
                'made: an add-on it ends moved while it was written. It stays due, and the next ' +
                'run, or the next thing the tenant asks for, decides it afresh.',
        );
    }

    /**
     * Makes `change`, due since `scheduledFor`, once what was due before on the
     * add-ons is made, or answers why not. A step due that very moment comes
     * after the change. A retirement's move before them is made by now, so none
     * of them waits for the plan. Where one of them stays due, so does the
     * change, unless it goes past them (`Making.passesAddOnSteps`).
     */
    private async makeAfterTheAddOns(
        change: DuePendingPlanChange,
        scheduledFor: Date,
        making: Making,
    ): Promise<ChangeOutcome> {
        const { now, clock, passesAddOnSteps, onAddOnStepMade } = making;
        const first = await this.dueAddOnSteps?.makeDueStepsOf(change.tenantId, now, {
            clock,
            before: scheduledFor,
            passesThePlan: true,
        });
        if (first?.isMoved) onAddOnStepMade();
        if (first?.isNotMade && !passesAddOnSteps) {
            await this.failed(change, null, { reason: 'add-on-step-not-made' });
            return 'recorded';
        }
        return this.make(change, scheduledFor, making);
    }

    /**
     * Makes `change`, due since `scheduledFor`, or answers why not. Decided
     * before the lock on the subscription, each time at the time it is then,
     * and written under it with the add-ons it ends and its contract.
     */
    private async make(
        change: DuePendingPlanChange,
        scheduledFor: Date,
        { clock, periodAt }: Making,
    ): Promise<ChangeOutcome> {
        // The subscription as the last decision read it, which a change that
        // could not be made is recorded with.
        let lastRead: SubscriptionUsageRecord | null = null;
        let madeUnderTheLock;
        try {
            await this.assertItHasItsContract(change.tenantId);
            madeUnderTheLock = await untilItsContractHolds(() =>
                this.lock.decideUntilItHolds(
                    change.tenantId,
                    scheduledFor,
                    async (_at, moved) => {
                        const read = await this.schedulingAsFound(change, scheduledFor);
                        lastRead = read;
                        return this.decide(change, read, scheduledFor, {
                            now: clock(),
                            periodAt: periodAt(),
                            moved,
                        });
                    },
                    (decided, tx, running) => this.write(change, decided, { tx, running }),
                ),
            );
        } catch (error) {
            return this.notMade(change, lastRead, error);
        }
        if (!madeUnderTheLock) {
            await this.failed(change, lastRead, { reason: 'subscription-moved' });
            return FAILED_IN_VAIN;
        }
        // A cancellation arrived between the query and the write. Same answer
        // as the check above, reached the other way.
        if (!madeUnderTheLock.written.claimed) return 'declined';
        if (madeUnderTheLock.decided.read) {
            await recordChargesAfter(
                this.charges,
                change.tenantId,
                'a scheduled plan change',
                this.logger,
            );
        }
        return 'applied';
    }

    /** Throws `DueChangeNotMade` where the contract the change would succeed is due and cannot be written. */
    private async assertItHasItsContract(tenantId: string): Promise<void> {
        try {
            await writeTheContractDueFirst(this.contractFreeze, tenantId);
        } catch (error) {
            throw notConcluded(null, error);
        }
    }

    /**
     * The subscription of `change` as it stands now, which still schedules it
     * as the run found it; null where no port reads one. Thrown where nothing
     * is left to make: `DueChangeNotMade` where another change took its place,
     * and `SettledByItsCancellation`.
     */
    private async schedulingAsFound(
        change: DuePendingPlanChange,
        scheduledFor: Date,
    ): Promise<SubscriptionUsageRecord | null> {
        // Read before the write that clears the change: what the subscriber
        // agreed to when they scheduled it.
        const read = await this.subscriptionOf(change);
        // The write is built from the row the run's query found. Where the
        // subscriber has since scheduled another change, or withdrawn it, that
        // row is no longer theirs to make: nothing is written, nothing failed,
        // and the next run reads the change as it is scheduled now. Asked at
        // every decision; one rescheduled after it and before the lock is
        // seen where the subscription record the lock compares moved with it,
        // which carries the plan, the rhythm, the version and the moment of
        // the change it schedules.
        const moved = read ? movedSinceQueried(read, change) : [];
        if (moved.length > 0) {
            this.logger.log(
                `The scheduled change of tenant ${change.tenantId} is no longer scheduled as ` +
                    `the run found it (${moved.join('; ')}): left for the next run, which ` +
                    'reads it as it is scheduled then.',
            );
            throw new DueChangeNotMade(read, null);
        }
        const timeZone = installationZoneOf(this.settings);
        if (read && isSettledByItsCancellation(read, scheduledFor, timeZone)) {
            throw new SettledByItsCancellation();
        }
        return read;
    }

    /**
     * Decides the due `change` of `read`, scheduled for `scheduledFor`, before
     * the lock: the window it opens, what the store writes, the add-ons it ends
     * then and the contract it concludes. Everything the subscriber was shown
     * counts from that moment, however late the run comes; only the contract
     * may have to begin later (`contractBeginsAt`), and the window is
     * the period that runs at `periodAt`, counted on from there: what the
     * subscriber does next is decided on the period they are in, and the
     * account charges those in between. A change that cannot be made throws
     * `DueChangeNotMade`; one its contract refuses answers it instead, which is
     * final only under the lock (`RefusedByItsContract`).
     */
    private async decide(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        scheduledFor: Date,
        {
            now,
            periodAt,
            moved,
        }: { readonly now: Date; readonly periodAt: Date; readonly moved: BookingMoved },
    ): Promise<DueChangeDecided | DueChangeNotMade> {
        const cycle = rhythmTheChangeLandsIn(change);
        // The subscription knows best when it ends; the query says it where no
        // port reads one.
        const cancellation: CancellationDates = read ?? change;
        // Opened in the installation's zone, which the row records with it.
        const timeZone = installationZoneOf(this.settings);
        const contractFrom = await this.contractBeginsAt(change.tenantId, scheduledFor, {
            cancellation,
            now,
        });
        const period = periodRunningAt(
            scheduledFor,
            cycle,
            lastMomentRunning(cancellation, periodAt),
            calendarOpenedAt(scheduledFor, timeZone),
        );
        let addOns: AddOnsOfAPlanChange;
        try {
            addOns = await this.addOnsAt(change, read, scheduledFor, timeZone);
        } catch (error) {
            throw new DueChangeNotMade(read, {
                reason: 'add-ons-not-ended',
                error: String(error),
            });
        }
        const compose = () =>
            this.contractOf(change, read, { boundAt: scheduledFor, contractFrom, addOns });
        // What the contract refuses is answered before anything is charged.
        const refused = await compose();
        if (refused instanceof DueChangeNotMade) return refused;
        // Once nothing refuses the change, and up to the moment it takes
        // effect. Where this fails the change stays due, and the next run
        // tries both again. Where the journal writes a contract the account
        // lacked, the lock reads that as a move and the change is decided once
        // more.
        await recordChargesBefore(
            this.charges,
            change.tenantId,
            scheduledFor,
            moved,
            read !== null && scheduledChangeKeepsTheVersion(read),
        );
        // Composed again: a discount runs on for the periods the account has
        // not charged with it yet.
        const contract = await compose();
        if (contract instanceof DueChangeNotMade) return contract;
        const named = contract?.next.originalPlanVersionId;
        const write: ImmediatePlanChangeInput = {
            planId: change.pendingPlan,
            cycle,
            periodStart: period.start,
            periodEnd: period.end,
            periodsCountFrom: scheduledFor,
            timeZone,
            // Status stays (ACTIVE/PAST_DUE etc.) — only the plan is materialized.
            nextStatus: null,
            expectedCanceledAt: change.canceledAt,
            // The commitment of the new rhythm. A renewal that came before
            // this run has committed the subscription to a term of the old one.
            minimumTermUntil: committedUntil(period.end, cancellation),
            // A change binds the version it was quoted at — another plan's
            // (`SC-CHG-022`), or a newer one of the same plan taken as an offer
            // (`SC-SUB-021`). One that names none leaves the plan as it is and
            // moves the rhythm, not the version the subscriber agreed to.
            keepsBoundVersion: (change.pendingChangeVersionId ?? null) === null,
            quotedPlanVersionId: change.pendingChangeVersionId,
            ...(named && bindingOnly(named, read?.planVersion?.id ?? null)),
        };
        return { read, from: scheduledFor, write, addOns, contract };
    }

    /**
     * The contract the due `change` of `read` ends in, composed and written
     * nowhere; null where no contracts are frozen, and `DueChangeNotMade` where it
     * is refused, which is thrown where it could not be composed.
     */
    private async contractOf(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        {
            boundAt,
            contractFrom,
            addOns,
        }: {
            readonly boundAt: Date;
            readonly contractFrom: Date;
            readonly addOns: AddOnsOfAPlanChange;
        },
    ): Promise<ContractOfAChange | DueChangeNotMade | null> {
        try {
            return await composeTheContract(
                this.contractFreeze,
                change.tenantId,
                {
                    plan: change.pendingPlan,
                    planVersionId: change.pendingChangeVersionId ?? null,
                    boundAt,
                    addOnsEnding: addOns.addOnsEnding,
                    addOnsEndAt: boundAt,
                    addOnsLeftOut: [],
                    addOnMoved: null,
                    terms: null,
                    onlyAsSuccessor: false,
                },
                // A change whose subscription had ended by its date is declined, so
                // anything reaching here ran on from there — with an ending the
                // contract has to carry.
                {
                    effectiveFrom: contractFrom,
                    cycle: rhythmTheChangeLandsIn(change),
                    endsAt: cancellationLandsAt(read ?? change),
                },
            );
        } catch (error) {
            if (!(error instanceof RefusedByItsContract)) throw notConcluded(read, error);
            return notConcluded(read, error.refusal);
        }
    }

    /**
     * The subscription of the due `change`, or null where no usage port reads
     * it. One that cannot be read where contracts are frozen leaves what the
     * subscriber agreed to unknown: a failure like any other, recorded.
     */
    private async subscriptionOf(
        change: DuePendingPlanChange,
    ): Promise<SubscriptionUsageRecord | null> {
        let read;
        try {
            read = (await this.usage?.findForTenant(change.tenantId)) ?? null;
        } catch (error) {
            throw new DueChangeNotMade(null, { reason: 'failed', error: String(error) });
        }
        if (this.contractFreeze && !read) {
            throw new DueChangeNotMade(null, {
                reason: 'failed',
                error: 'its subscription could not be read, so what they agreed to is not known',
            });
        }
        return read;
    }

    /**
     * Writes the change `decided` on the lock's transaction, ends the add-ons
     * it includes beside it, each while it stands where it ran as read under
     * the lock, and writes its contract; or nothing, where the write claimed
     * nothing. An add-on that moved under the lock, by a write that takes
     * none, leaves the change due unrecorded, and a store that fails leaves it
     * due recorded; either way the transaction rolls back with the change, as
     * it does where the contract throws `ContractMoved`.
     */
    private async write(
        change: DuePendingPlanChange,
        decided: DueChangeDecided | DueChangeNotMade,
        lock: UnderTheBookingLock,
    ): Promise<{ readonly claimed: boolean }> {
        if (decided instanceof DueChangeNotMade) throw decided;
        const { tenantId } = change;
        const { read } = decided;
        let result;
        try {
            if (read && !scheduledChangeKeepsTheVersion(read)) {
                await this.charges?.recordWaitedOn(tenantId, decided.from, lock.tx);
            }
            result = await this.subscriptionWrite.changePlanImmediate(
                tenantId,
                decided.write,
                lock.tx,
            );
        } catch (error) {
            throw new DueChangeNotMade(read, { reason: 'failed', error: String(error) });
        }
        if (!result.claimed) return { claimed: false };
        if (read) await this.endAddOns(change, read, decided, lock);
        try {
            await writeTheContract(
                this.contractFreeze,
                decided.contract,
                lock.tx,
                read?.pendingAgreement ?? undefined,
            );
        } catch (error) {
            if (error instanceof ContractMoved) throw error;
            throw notConcluded(read, error);
        }
        return { claimed: true };
    }

    /** Ends the add-ons `decided` names, or throws `DueChangeNotMade`. */
    private async endAddOns(
        { tenantId, pendingPlan: planKey }: DuePendingPlanChange,
        read: SubscriptionUsageRecord,
        { addOns, from }: DueChangeDecided,
        lock: UnderTheBookingLock,
    ): Promise<void> {
        try {
            await this.addOnEnds?.endUnderTheLock(
                {
                    tenantId,
                    subscriptionId: read.id ?? null,
                    addOns: addOns.addOnsEnding,
                    at: from,
                    by:
                        planKey === read.plan
                            ? { kind: 'version-switch', planKey }
                            : { kind: 'plan-change', planKey },
                    recorded: true,
                },
                lock,
            );
        } catch (error) {
            // A booking that moved is decided afresh by the next run, and is
            // no failure to record.
            if (error instanceof ConflictException) {
                throw new DueChangeNotMade(read, 'booking-moved');
            }
            throw new DueChangeNotMade(read, {
                reason: 'add-ons-not-ended',
                error: String(error),
            });
        }
    }

    /**
     * The add-ons the plan `change` binds holds whole at `at`, the moment it
     * takes effect, with those that stay — read before anything is written.
     * None where the subscription could not be read.
     */
    private async addOnsAt(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        at: Date,
        zone: string,
    ): Promise<AddOnsOfAPlanChange> {
        if (!this.addOns || !read) return noAddOnsOf(0);
        return this.addOns.ofADueChange({
            tenantId: change.tenantId,
            subscription: read,
            at,
            zone,
        });
    }

    /**
     * When the contract of `change`, scheduled for `scheduledFor`, begins: at
     * that moment, however late the run comes, as the count of its periods and
     * everything the subscriber was shown for it do. The window the change
     * opens is the period that runs by then, which may begin later.
     *
     * Except where a contract that began at or after that moment is in force —
     * an add-on booked or a contract renewed while the change was due and not
     * yet made, or one concluded to begin at that very moment. The new one
     * cannot reach back over it; it then begins when the run makes the change,
     * or, once the subscription has ended, just after that contract began
     * (`lateContractBeginsAt`), and the log says so. Its plan line says that it
     * prices from the moment scheduled for (`contractsAsPriced`), so the price
     * does not wait with it. Where no contract is in force at all, nothing
     * stands in the way.
     */
    private async contractBeginsAt(
        tenantId: string,
        scheduledFor: Date,
        { cancellation, now }: { readonly cancellation: CancellationDates; readonly now: Date },
    ): Promise<Date> {
        const begins = await lateContractBeginsAt(this.contractFreeze, tenantId, cancellation, {
            from: scheduledFor,
            now,
        });
        if (begins > scheduledFor) {
            this.logger.log(
                `The contract of the scheduled change of tenant ${tenantId} begins at ` +
                    `${begins.toISOString()} rather than at ${scheduledFor.toISOString()}, the ` +
                    'moment it was scheduled for: a contract that began at or after that moment ' +
                    'is in force, and the new one cannot begin before it. The change is priced ' +
                    'from the moment it was scheduled for.',
            );
        }
        return begins;
    }

    /**
     * Says that a due change was not made, once in each run, and records it in
     * the audit log once in this process. Nothing of it was written, so it
     * stays due, and the next run tries it again.
     */
    private async failed(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        failure: ChangeFailure,
    ): Promise<void> {
        this.logger.error(
            `The scheduled change of tenant ${change.tenantId} to ${change.pendingPlan} was not ` +
                `made: ${failure.reason}` +
                ('error' in failure ? ` (${failure.error})` : '') +
                '. It stays due, and the next run tries it again.',
        );
        const key = auditKeyOf(change, failure);
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (this.auditedFailures.has(key)) return;
        this.auditedFailures.add(key);
        const subscription = read ?? (await this.readForTheRecord(change.tenantId));
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                ...(subscription?.id
                    ? { entity: 'Subscription', entityId: subscription.id }
                    : { entity: 'Tenant', entityId: change.tenantId }),
                tenantId: change.tenantId,
                action: SCHEDULED_CHANGE_FAILED,
                changes: {
                    tenantId: change.tenantId,
                    fromPlan: subscription?.plan ?? null,
                    toPlan: change.pendingPlan,
                    toCycle: rhythmTheChangeLandsIn(change),
                    toPlanVersionId: change.pendingChangeVersionId ?? null,
                    ...(failure satisfies { readonly reason: RecordedChangeFailure }),
                },
            });
        } catch (error) {
            this.auditedFailures.delete(key);
            this.logger.error(
                `Writing the audit entry ${SCHEDULED_CHANGE_FAILED} for tenant ` +
                    `${change.tenantId} failed: ${String(error)}`,
            );
        }
    }

    /**
     * The subscription of `tenantId`, for the entry of a failure met before it
     * was read; null where it cannot be read now either, and the entry then
     * names the tenant.
     */
    private async readForTheRecord(tenantId: string): Promise<SubscriptionUsageRecord | null> {
        try {
            return (await this.usage?.findForTenant(tenantId)) ?? null;
        } catch {
            return null;
        }
    }
}

/**
 * One change failing for one reason: the change by everything that tells two
 * scheduled changes apart — plan, version, rhythm and the day it takes effect
 * — and the failure by what tells it from the next (`failureToldApart`).
 */
function auditKeyOf(change: DuePendingPlanChange, failure: ChangeFailure): string {
    return JSON.stringify([
        change.tenantId,
        change.pendingPlan,
        change.pendingChangeVersionId ?? null,
        change.pendingBillingCycle ?? null,
        change.pendingEffectiveAt ?? null,
        ...failureToldApart(failure),
    ]);
}

/**
 * What a write binds that is to bind `planVersionId`, the version its contract
 * names, and no other: the version bound, kept, or that one alone. Left to the
 * store, a version that went on or off sale in between would leave the
 * subscription on one and its contract on another.
 */
function bindingOnly(
    planVersionId: string,
    bound: string | null,
): Pick<
    ImmediatePlanChangeInput,
    'keepsBoundVersion' | 'quotedPlanVersionId' | 'quotedVersionOnly'
> {
    return planVersionId === bound
        ? { keepsBoundVersion: true, quotedPlanVersionId: null }
        : {
              keepsBoundVersion: false,
              quotedPlanVersionId: planVersionId,
              quotedVersionOnly: true,
          };
}

/**
 * Where `read` no longer schedules the change the run's query found, each part
 * the write is built from as the query found it and as it is scheduled now:
 * the plan, the version, the rhythm and the moment. Empty where it is still
 * scheduled as found.
 *
 * The version is held against the query only where `read` answers it. A usage
 * adapter may leave `pendingChangeVersionId` off its record, and what it does
 * not answer cannot say that the version moved: read as "none scheduled", it
 * would leave every change that names a version unmade, run after run.
 */
function movedSinceQueried(read: SubscriptionUsageRecord, change: DuePendingPlanChange): string[] {
    return differing([
        ['plan', change.pendingPlan, read.pendingPlan],
        [
            'version',
            change.pendingChangeVersionId ?? null,
            read.pendingChangeVersionId === undefined
                ? (change.pendingChangeVersionId ?? null)
                : read.pendingChangeVersionId,
        ],
        ['rhythm', change.pendingBillingCycle ?? null, read.pendingBillingCycle ?? null],
        ['moment', change.pendingEffectiveAt, read.pendingEffectiveAt],
    ]);
}

/**
 * Where the query describes `change` otherwise than `read` schedules it, each
 * part as the query names it and as the subscription does: what the change is
 * built from, and the cancellation beside it, by which the run declines one or
 * whose write claims nothing.
 */
function describedOtherwise(read: SubscriptionUsageRecord, change: DuePendingPlanChange): string[] {
    return [
        ...movedSinceQueried(read, change),
        ...differing([
            ['cancelled', change.canceledAt, read.canceledAt],
            ['ends', change.canceledEffectiveAt, read.canceledEffectiveAt],
        ]),
    ];
}

/** What a part of a scheduled change says: a key, a moment, or nothing. */
type PartOfAChange = string | Date | null | undefined;

/** The `parts` whose two readings differ, named with both. */
function differing(
    parts: ReadonlyArray<readonly [string, PartOfAChange, PartOfAChange]>,
): string[] {
    const said = (part: PartOfAChange): string =>
        (part instanceof Date ? part.toISOString() : part) ?? 'none';
    return parts
        .filter(([, found, now]) => said(found) !== said(now))
        .map(([part, found, now]) => `${part}: found ${said(found)}, now ${said(now)}`);
}

/**
 * The moment `change` was scheduled for, which the run reads its add-ons and
 * contracts at, or a refusal of a change that came without it, thrown before
 * anything is read or written.
 */
function scheduledMomentOf(change: DuePendingPlanChange): Date {
    const scheduledFor: unknown = change.pendingEffectiveAt;
    if (!(scheduledFor instanceof Date) || Number.isNaN(scheduledFor.getTime())) {
        throw new Error(
            `The scheduled change of tenant ${change.tenantId} came without the moment it was ` +
                'scheduled for: `PendingPlanQueryPort.findDuePendingPlanChanges` returns ' +
                '`pendingEffectiveAt` on every change, and its periods are counted from there.',
        );
    }
    return scheduledFor;
}

/**
 * What the log says of a change scheduled for a moment after `now`. Only the
 * application's query keeps one that is not yet due out of the run. Made
 * anyway, it would switch the plan at once, ahead of the moment the subscriber
 * agreed to, and open a window that begins in the future. Left as it is, the
 * first run at or after its moment makes it.
 */
function notDueYet(change: DuePendingPlanChange, scheduledFor: Date, now: Date): string {
    return (
        `The scheduled change of tenant ${change.tenantId} is scheduled for ` +
        `${scheduledFor.toISOString()}, after this run at ${now.toISOString()}: ` +
        '`PendingPlanQueryPort.findDuePendingPlanChanges` returns only changes ' +
        'that are due, scheduled for the moment of the run or before it.'
    );
}

/**
 * Until when a change that opens a window to `periodEnd` commits the
 * subscription: to there, or to where a cancellation declared after its notice
 * deadline lands, which has bought the periods up to it.
 */
function committedUntil(periodEnd: Date, cancellation: CancellationDates): Date {
    const landsAt = cancellationLandsAt(cancellation);
    return landsAt && landsAt > periodEnd ? landsAt : periodEnd;
}
