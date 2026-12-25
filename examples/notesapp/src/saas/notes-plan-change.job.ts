import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MaintenanceService } from '@saasicat/nest';
import { PendingPlanMaterializationService } from '@saasicat/nest/billing';

/**
 * Makes the plan changes tenants scheduled, once their date has come. The
 * platform finds them through `NotesDuePlanChanges` and does the rest: the
 * plan, its contract, the add-ons it includes and the account. When it is asked
 * to is the application's to decide; a change made hours late still costs what
 * the tenant was shown, from the date it was shown.
 */
@Injectable()
export class NotesPlanChangeJob {
    constructor(
        private readonly planChanges: PendingPlanMaterializationService,
        private readonly maintenance: MaintenanceService,
    ) {}

    @Cron(CronExpression.EVERY_HOUR)
    async run(): Promise<void> {
        // What a skipped run leaves, the next one finds.
        if (await this.maintenance.isLocked()) return;
        await this.planChanges.materializeDuePlanChanges();
    }
}
