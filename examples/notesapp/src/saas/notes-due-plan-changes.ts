import { Injectable } from '@nestjs/common';
import type { DuePendingPlanChange, PendingPlanQueryPort } from '@saasicat/nest/billing';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The scheduled plan changes that are due: a downgrade or a shorter rhythm a
 * tenant chose, whose date has come. The platform asks for them in the notes
 * app's own run (`NotesPlanChangeJob`), and before it decides what a tenant
 * does while its change is due.
 *
 * All of what the subscription records of the change is handed over: the
 * version it was quoted at, or the tenant would be bound to whatever is sold
 * that day, and the moment it was shown, which its price holds from. A trial's
 * change is left out, because the conversion of the trial makes it.
 */
@Injectable()
export class NotesDuePlanChanges implements PendingPlanQueryPort {
    constructor(private readonly prisma: PrismaService) {}

    async findDuePendingPlanChanges(now: Date): Promise<DuePendingPlanChange[]> {
        const due = await this.prisma.subscription.findMany({
            where: {
                status: { not: 'TRIAL' },
                pendingPlan: { not: null },
                pendingEffectiveAt: { lte: now },
            },
            select: {
                tenantId: true,
                pendingPlan: true,
                pendingBillingCycle: true,
                pendingChangeVersionId: true,
                pendingEffectiveAt: true,
                canceledAt: true,
                canceledEffectiveAt: true,
            },
        });
        // Both columns are nullable, so their types say so even where the
        // query excluded it.
        return due.flatMap(({ pendingPlan, pendingEffectiveAt, ...change }) =>
            pendingPlan && pendingEffectiveAt
                ? [{ ...change, pendingPlan, pendingEffectiveAt }]
                : [],
        );
    }
}
