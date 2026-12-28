import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriptionNoticeRepository,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { namedAsDueBy, type NamedAsDue } from './changes-named-as-due.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { wouldWriteAFirstContract } from './freeze-contract-after.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { planStepWaitedForSince } from './plan-steps-waited-for.js';
import { changeWaitedFor } from './scheduled-change.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';
import { VersionRetirementService } from './version-retirement.service.js';

/** What becomes of the steps of a plan that are due, for an add-on's step beside it. */
export interface DuePlanSteps {
    /**
     * Since when a run is still to make one of them (`planStepWaitedForSince`),
     * or null. An add-on's step of that day or a later one waits for that run.
     */
    readonly waitedForSince: Date | null;
    /**
     * Whether one of them is made sooner or later. One that waits for a contract
     * only is: the early switch of an add-on writes the first contract, and the
     * next run makes the move.
     */
    readonly areStillToCome: boolean;
}

/**
 * What becomes of the steps of a tenant's plan that are due and not made, read
 * for what an add-on may do beside that plan now, and at what price.
 *
 * Apart from `PlansAhead`, which an application may bind of its own: that says
 * where a plan is set to go, and this whether a run of this installation still
 * takes it there. A change the application's query does not name is made by
 * nobody, so it is no step to wait for here. The account waits for that one all
 * the same (`SC-PRIC-155`).
 */
@Injectable()
export class PlanStepsWaitedForService {
    constructor(
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly scheduledChanges: PendingPlanQueryPort | null,
        // Present where plan versions are retired: without it, no run makes a
        // move, whatever the notices on record say. Not the run itself, which
        // has the add-ons' steps made first, and those ask here.
        @Optional()
        @Inject(VersionRetirementService)
        private readonly retirements: Pick<VersionRetirementService, 'pendingFor'> | null,
        // Absent where the application sends no notices.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<SubscriptionNoticeRepository, 'listForSubscription'> | null,
        // Absent where the installation keeps no contracts: a run makes its
        // steps without one then.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
        // The application's query answers for every tenant.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /** Whose changes are due by `now`, for a run to ask once and hand to `dueStepsOf` each time. */
    namedBy(now: Date): NamedAsDue {
        return namedAsDueBy(this.scheduledChanges, this.rlsBypass, now);
    }

    /**
     * The steps of the plan of `sub`, the subscription of `tenantId`, that are
     * due at `now`. Its own change is one only where `named` names the tenant.
     * None in a trial, whose change the conversion makes. Throws where they
     * cannot be read: answered as none, the caller would go past a step it never
     * saw.
     */
    async dueStepsOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
        named: NamedAsDue = this.namedBy(now),
    ): Promise<DuePlanSteps> {
        if (sub.status === 'TRIAL') return { waitedForSince: null, areStillToCome: false };
        const timeZone = installationZoneOf(this.settings);
        const isChangeDue =
            changeWaitedFor(sub, now, timeZone, Boolean(this.scheduledChanges)) !== null;
        const [records, isWithoutContract, changesAreMade] = await Promise.all([
            this.retirements && this.notices && sub.id
                ? this.notices.listForSubscription(sub.id)
                : [],
            wouldWriteAFirstContract(this.contractFreeze, tenantId, sub, now),
            isChangeDue && named().then((tenants) => tenants.has(tenantId)),
        ]);
        const waitedForSince = (movesAreWaitedFor: boolean): Date | null =>
            planStepWaitedForSince(sub, records, now, {
                changesAreMade,
                movesAreWaitedFor,
                timeZone,
            });
        return {
            waitedForSince: waitedForSince(!isWithoutContract),
            areStillToCome: waitedForSince(true) !== null,
        };
    }
}
