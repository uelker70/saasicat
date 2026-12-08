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
    type RlsBypassPort,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
} from '@saasicat/core';
import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';

import { EntitlementService } from '../entitlement/entitlement.service.js';
import { initialPeriodWindow } from './billing-period.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    type DuePendingPlanChange,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import {
    freezeOrPutBack,
    takeBackPlanChange,
    type ContractOrTakeBackPorts,
    type PlanChangeMade,
    type PlanChangeTerms,
} from './contract-or-take-back.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { noAddOnsOf, type AddOnsOfAPlanChange } from './add-ons-a-plan-change-ends.js';
import {
    CoveredAddOnEndService,
    endWithTheChange,
    type EndedBooking,
} from './end-covered-add-ons.js';
import { rhythmTheChangeLandsIn } from './scheduled-change.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';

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
// A change and its contract are one (`SC-CHG-026`): the contract is asked
// first, and where it cannot be written after all the subscription is put
// back, its change still scheduled — so the change stays due, and the next run
// makes both.
//
// An add-on the plan the change binds holds whole, together with the add-ons
// that stay, ends when the change takes effect — at the moment it was
// scheduled for, however late the run comes — and not before: scheduling
// cancels nothing, so until the new plan is there the add-on runs, is paid
// for, and nothing is lost where the change stays due. Which add-ons end is
// decided here, from those running at that moment; what the preview said when
// the change was scheduled was an announcement. Each end is recorded, the
// contract of the change names it, and the journal credits a period of it
// already charged from that moment on the invoice of the change. The change,
// its add-ons and its contract are one: where an add-on cannot be ended — a
// booking that moved meanwhile, a store that fails — or the contract cannot be
// written, the change goes back with every add-on it ended, and stays due.
//
// The service is opt-in: it is only registered if the consumer provides a
// `pendingPlanQueryPort`. The cron trigger (timing) is supplied by the
// consumer — it calls `materializeDuePlanChanges()`.

/** The name the run writes its audit entries under: `job:platform:scheduled-plan-changes`. */
const JOB = 'scheduled-plan-changes';

/** Why a due change was not made, as its audit entry says it. */
type ChangeFailure =
    | {
          readonly reason: 'contract-refused';
          readonly code: string | null;
          readonly params?: unknown;
      }
    | { readonly reason: 'add-ons-not-ended'; readonly error: string }
    | { readonly reason: 'contract-not-written'; readonly putBack: boolean };

@Injectable()
export class PendingPlanMaterializationService {
    private readonly logger = new Logger(PendingPlanMaterializationService.name);

    constructor(
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly query: PendingPlanQueryPort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        private readonly entitlements: EntitlementService,
        // #18: optional contract freeze after materialization. Without a hook
        // the entitlement resolution stays version-/catalog-pinned.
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

    private async materializeAll(now: Date): Promise<{ applied: number }> {
        const due = await this.query.findDuePendingPlanChanges(now);

        let applied = 0;
        let declined = 0;
        for (const change of due) {
            // A change scheduled before the customer cancelled still comes due.
            // Applying it here would restart the billing period and run the
            // follow-up hooks — a contract freeze among them — on a
            // subscription whose term is over.
            if (cancellationHasLanded(change, now)) {
                declined += 1;
                continue;
            }
            try {
                const outcome = await this.apply(change, now);
                if (outcome === 'declined') declined += 1;
                if (outcome === 'applied') applied += 1;
            } catch (err) {
                // Non-fatal per tenant — one failure must not abort the run.
                this.logger.error(
                    `Pending plan materialisation failed (tenant ${change.tenantId}): ${String(err)}`,
                );
            }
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
                    `subscriptions whose cancellation has taken effect.`,
            );
        }
        return { applied };
    }

    /** Applies one due change with its contract, or leaves it due. */
    private async apply(
        change: DuePendingPlanChange,
        now: Date,
    ): Promise<'applied' | 'declined' | 'left-due'> {
        const cycle = rhythmTheChangeLandsIn(change);
        // Opened in the installation's zone, which the row records with it.
        const timeZone = installationZoneOf(this.settings);
        const from = await this.takesEffectAt(change, now);
        const period = initialPeriodWindow(from, cycle, timeZone);
        // Read before the write that clears the change: what the subscriber
        // agreed to when they scheduled it, and the row a contract that cannot
        // be written puts back.
        const read = (await this.usage?.findForTenant(change.tenantId)) ?? null;
        if (this.contractFreeze && !read) {
            this.logger.error(
                `The scheduled change of tenant ${change.tenantId} is due, and its subscription ` +
                    'could not be read, so nothing could be put back: it stays due.',
            );
            return 'left-due';
        }
        // The due change was declined above when the cancellation had landed,
        // so anything reaching here is a subscription still running — with an
        // ending the contract has to carry.
        const terms: PlanChangeTerms = {
            plan: change.pendingPlan,
            cycle,
            effectiveFrom: from,
            endsAt: change.canceledEffectiveAt ?? change.canceledAt,
            agreed: read?.pendingAgreement ?? undefined,
        };
        // Asked first, as every plan change asks it: what the contract refuses
        // is answered while nothing has moved.
        try {
            await this.contractFreeze?.assertContractFor(
                change.tenantId,
                { plan: change.pendingPlan, planVersionId: change.pendingChangeVersionId ?? null },
                { effectiveFrom: from, cycle, endsAt: terms.endsAt },
            );
        } catch (error) {
            await this.failed(change, read, refusalOf(error));
            return 'left-due';
        }
        let addOns: AddOnsOfAPlanChange;
        try {
            addOns = await this.addOnsAt(change, read, from, timeZone);
        } catch (error) {
            await this.failed(change, read, { reason: 'add-ons-not-ended', error: String(error) });
            return 'left-due';
        }
        const write: ImmediatePlanChangeInput = {
            planId: change.pendingPlan,
            cycle,
            periodStart: period.start,
            periodEnd: period.end,
            timeZone,
            // Status stays (ACTIVE/PAST_DUE etc.) — only the plan is materialized.
            nextStatus: null,
            expectedCanceledAt: change.canceledAt,
            // A change binds the version it was quoted at — another plan's
            // (`SC-CHG-022`), or a newer one of the same plan taken as an offer
            // (`SC-SUB-021`). One that names none leaves the plan as it is and
            // moves the rhythm, not the version the subscriber agreed to.
            keepsBoundVersion: (change.pendingChangeVersionId ?? null) === null,
            quotedPlanVersionId: change.pendingChangeVersionId,
        };
        const result = await this.subscriptionWrite.changePlanImmediate(change.tenantId, write);
        if (!result.claimed) {
            // A cancellation arrived between the query and this write. Same
            // answer as the check in the run, reached the other way.
            return 'declined';
        }
        this.entitlements.invalidateTenant(change.tenantId);
        if (!read) return 'applied';
        const ports: ContractOrTakeBackPorts = {
            contractFreeze: this.contractFreeze,
            writes: this.subscriptionWrite,
            entitlements: this.entitlements,
            logger: this.logger,
        };
        const made: PlanChangeMade = {
            read,
            wrote: write,
            boundAfter: versionBoundBy(change, read),
            what: 'a scheduled plan change',
        };
        const ended = await this.endAddOns(change, read, addOns, from, ports, made);
        if (ended === 'left-due') return 'left-due';
        const outcome = await freezeOrPutBack(ports, change.tenantId, terms, {
            ...made,
            putsBackWithIt: () =>
                this.addOnEnds?.putBack(change.tenantId, ended) ?? Promise.resolve(),
        });
        if (outcome.written) return 'applied';
        await this.failed(change, read, {
            reason: 'contract-not-written',
            putBack: outcome.takenBack,
        });
        return 'left-due';
    }

    /**
     * The add-ons the plan `change` binds holds whole at `at`, the moment it
     * takes effect, with those that stay — read before anything is written.
     * None where the subscription could not be read: then nothing could be
     * put back either.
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
     * Ends the add-ons `addOns` names at `at`, once the change is written, and
     * answers the bookings ended — or, where one moved meanwhile or a store
     * failed, puts those back and the change with them, and answers that it
     * stays due: the next run decides a booking that moved afresh, and a
     * failure is audited. Where the change cannot be put back, it stands with
     * every add-on running, and its contract is written next.
     */
    private async endAddOns(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord,
        addOns: AddOnsOfAPlanChange,
        at: Date,
        ports: ContractOrTakeBackPorts,
        made: PlanChangeMade,
    ): Promise<readonly EndedBooking[] | 'left-due'> {
        const planKey = change.pendingPlan;
        try {
            return await endWithTheChange(
                this.addOnEnds,
                ports,
                {
                    tenantId: change.tenantId,
                    subscriptionId: read.id ?? null,
                    addOns: addOns.addOnsEnding,
                    at,
                    by:
                        planKey === read.plan
                            ? { kind: 'version-switch', planKey }
                            : { kind: 'plan-change', planKey },
                    recorded: true,
                },
                {
                    what: made.what,
                    takeBack: () => takeBackPlanChange(ports, change.tenantId, made),
                },
            );
        } catch (error) {
            if (error instanceof ConflictException) return 'left-due';
            await this.failed(change, read, { reason: 'add-ons-not-ended', error: String(error) });
            return 'left-due';
        }
    }

    /**
     * When `change` takes effect: the moment it was scheduled for, however late
     * the run comes. The window it opens begins there, in the installation's
     * zone, and so does the contract it ends in. That moment is the date the
     * subscriber was shown, and every date shown in advance — when a
     * retirement takes effect, when an add-on's period ends, when a late
     * cancellation lands — is counted from it (`windowOpenedBy`). A run that
     * comes an hour or a day later moves none of them, leaves no hours between
     * the old window and the new one, and a change that stays due opens the
     * same window in the next run.
     *
     * Except where a contract that began at or after that moment is in force —
     * an add-on booked or a contract renewed while the change was due and not
     * yet made, or one concluded to begin at that very moment. A contract
     * cannot be ended before it began, nor at the moment it began, so the new
     * one cannot reach back over it; the change then takes effect when the run
     * makes it, window and contract together, and the log says so. Where no
     * contract is in force at all, nothing stands in the way.
     *
     * The question is asked of the moment just before the one scheduled for:
     * a contract in force then is the one the change ends, as long as it is
     * still live. A contract that a successor replaced is in force at no
     * moment, however early — the store reads which contract is live, not
     * which one was.
     */
    private async takesEffectAt(change: DuePendingPlanChange, now: Date): Promise<Date> {
        const scheduledFor: unknown = change.pendingEffectiveAt;
        if (!(scheduledFor instanceof Date) || Number.isNaN(scheduledFor.getTime())) {
            throw new Error(
                `The scheduled change of tenant ${change.tenantId} came without the moment it was ` +
                    'scheduled for: `PendingPlanQueryPort.findDuePendingPlanChanges` returns ' +
                    '`pendingEffectiveAt` on every change, and the window opens there.',
            );
        }
        const { tenantId } = change;
        // Only the application's query keeps a change that is not yet due out of
        // the run. Made anyway, it would switch the plan at once, ahead of the
        // moment the subscriber agreed to, and open a window that begins in the
        // future. Refused before anything is written, so the change stays as it
        // was and the first run at or after its moment makes it.
        if (scheduledFor.getTime() > now.getTime()) {
            throw new Error(
                `The scheduled change of tenant ${tenantId} is scheduled for ` +
                    `${scheduledFor.toISOString()}, after this run at ${now.toISOString()}: ` +
                    '`PendingPlanQueryPort.findDuePendingPlanChanges` returns only changes ' +
                    'that are due, scheduled for the moment of the run or before it.',
            );
        }
        if (!this.contractFreeze) return scheduledFor;
        if (await this.contractFreeze.hasContractInForce(tenantId, momentBefore(scheduledFor))) {
            return scheduledFor;
        }
        if (!(await this.contractFreeze.hasContractInForce(tenantId, now))) return scheduledFor;
        this.logger.log(
            `The scheduled change of tenant ${tenantId} takes effect now rather than at ` +
                `${scheduledFor.toISOString()}, the moment it was scheduled for: a contract ` +
                'that began at or after that moment is in force, and the new one cannot begin ' +
                'before it.',
        );
        return now;
    }

    /**
     * Says that a due change was not made, once in each run, and records it in
     * the audit log once in this process. The change stays due wherever the
     * subscription was put back, and the next run tries it again.
     */
    private async failed(
        change: DuePendingPlanChange,
        read: SubscriptionUsageRecord | null,
        failure: ChangeFailure,
    ): Promise<void> {
        const standsWithoutContract = failure.reason === 'contract-not-written' && !failure.putBack;
        this.logger.error(
            `The scheduled change of tenant ${change.tenantId} to ${change.pendingPlan} was not ` +
                `made: ${failure.reason}. ` +
                (standsWithoutContract
                    ? 'It could not be put back either, so the subscription is on it without its ' +
                      'contract, and it is no longer due.'
                    : 'It stays due, and the next run tries it again.'),
        );
        const subscriptionId = read?.id ?? change.tenantId;
        const key = auditKeyOf(subscriptionId, change, read, failure);
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (this.auditedFailures.has(key)) return;
        this.auditedFailures.add(key);
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                entity: 'Subscription',
                entityId: subscriptionId,
                tenantId: change.tenantId,
                action: 'SCHEDULED_PLAN_CHANGE_FAILED',
                changes: {
                    tenantId: change.tenantId,
                    fromPlan: read?.plan ?? null,
                    toPlan: change.pendingPlan,
                    toCycle: rhythmTheChangeLandsIn(change),
                    toPlanVersionId: change.pendingChangeVersionId ?? null,
                    ...failure,
                },
            });
        } catch (error) {
            this.auditedFailures.delete(key);
            this.logger.error(
                `Writing the audit entry SCHEDULED_PLAN_CHANGE_FAILED for tenant ` +
                    `${change.tenantId} failed: ${String(error)}`,
            );
        }
    }
}

/**
 * One change failing for one reason: the change by everything that tells two
 * scheduled changes apart — plan, version, rhythm and the day it takes effect
 * — and the reason by the code a contract refused with, so a change refused
 * anew for another reason is recorded anew.
 */
function auditKeyOf(
    subscriptionId: string,
    change: DuePendingPlanChange,
    read: SubscriptionUsageRecord | null,
    failure: ChangeFailure,
): string {
    return JSON.stringify([
        subscriptionId,
        change.pendingPlan,
        change.pendingChangeVersionId ?? null,
        change.pendingBillingCycle ?? null,
        read?.pendingEffectiveAt?.toISOString() ?? null,
        failure.reason,
        failure.reason === 'contract-refused'
            ? failure.code
            : failure.reason === 'contract-not-written'
              ? failure.putBack
              : null,
    ]);
}

/**
 * The version the write of `change` binds, where that is known before it: the
 * one the change names, or the one bound, which a change that stays on the
 * plan and names none keeps. A change to another plan that names none — one
 * scheduled where no repository read versions — binds that plan's version on
 * sale, which is not known here: `null`, so the take-back claims no binding.
 */
function versionBoundBy(
    change: DuePendingPlanChange,
    read: SubscriptionUsageRecord,
): string | null {
    const named = change.pendingChangeVersionId ?? null;
    if (named !== null) return named;
    return change.pendingPlan === read.plan ? (read.planVersion?.id ?? null) : null;
}

/**
 * The last moment before `moment` a contract's dates can name: they are
 * stored to the millisecond, and a JavaScript date holds no finer time.
 */
function momentBefore(moment: Date): Date {
    return new Date(moment.getTime() - 1);
}

/** The stable code a contract refused with, and its values, where it gave them. */
function refusalOf(error: unknown): ChangeFailure {
    const response: unknown = error instanceof HttpException ? error.getResponse() : null;
    if (typeof response !== 'object' || response === null) {
        return { reason: 'contract-refused', code: null };
    }
    const code = 'code' in response && typeof response.code === 'string' ? response.code : null;
    return 'params' in response && response.params !== undefined
        ? { reason: 'contract-refused', code, params: response.params }
        : { reason: 'contract-refused', code };
}
