import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type PlanCatalogSettings,
    type SubscriptionNoticeRepository,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { wouldWriteAFirstContract } from './freeze-contract-after.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { planStepWaitedForSince } from './plan-steps-waited-for.js';
import { RetirementMoveService } from './retirement-move.service.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';

/** What becomes of the steps of a plan that are due, for an add-on's switch beside it. */
export interface DuePlanSteps {
    /**
     * Since when a run is still to make one of them (`planStepWaitedForSince`),
     * or null. An add-on's switch waits for that run.
     */
    readonly waitedForSince: Date | null;
    /**
     * Whether one of them is made sooner or later. One that waits for a contract
     * only is: an add-on's switch writes the first contract, and the next run
     * makes the move.
     */
    readonly areStillToCome: boolean;
}

/**
 * What becomes of the steps of a tenant's plan that are due and not made, read
 * for what an add-on may do beside that plan now, and at what price.
 *
 * Apart from `PlansAhead`, which an application may bind of its own: that says
 * where a plan is set to go, and this whether a run of this installation still
 * takes it there.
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
        // move, whatever the notices on record say.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly moves: Pick<RetirementMoveService, 'moveDue'> | null,
        // Absent where the application sends no notices.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<SubscriptionNoticeRepository, 'listForSubscription'> | null,
        // Absent where the installation keeps no contracts: a run makes its
        // steps without one then.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
    ) {}

    /**
     * The steps of the plan of `sub`, the subscription of `tenantId`, that are
     * due at `now`. Throws where they cannot be read: answered as none, the
     * caller would go past a step it never saw.
     */
    async dueStepsOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<DuePlanSteps> {
        const [records, isWithoutContract] = await Promise.all([
            this.moves && this.notices && sub.id ? this.notices.listForSubscription(sub.id) : [],
            wouldWriteAFirstContract(this.contractFreeze, tenantId, sub, now),
        ]);
        const waitedForSince = (movesAreWaitedFor: boolean): Date | null =>
            planStepWaitedForSince(sub, records, now, {
                changesAreMade: Boolean(this.scheduledChanges),
                movesAreWaitedFor,
                timeZone: installationZoneOf(this.settings),
            });
        return {
            waitedForSince: waitedForSince(!isWithoutContract),
            areStillToCome: waitedForSince(true) !== null,
        };
    }
}
