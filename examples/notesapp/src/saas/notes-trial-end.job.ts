import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MaintenanceService } from '@saasicat/nest';
import { TrialConversionService, TrialEndService } from '@saasicat/nest/billing';
import { SubscriberPaymentMethodService } from '@saasicat/nest/payments';
import { PrismaService } from '../prisma/prisma.service';

/**
 * What becomes of a trial that ran out. The platform decides neither: whether
 * a trial is paid for is the application's rule. The notes app's is that a
 * tenant with a payment method goes on, paid from the day its trial ended, and
 * one without has not bought: its subscription ends, it is read-only from then
 * on, and its data is deleted on the day the platform tells it.
 *
 * An application that sells on account converts without a payment method, and
 * one that gives its tenants a few more days ends only trials that ran out
 * before those.
 */
@Injectable()
export class NotesTrialEndJob {
    private readonly logger = new Logger(NotesTrialEndJob.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly paymentMethods: SubscriberPaymentMethodService,
        private readonly conversions: TrialConversionService,
        private readonly ends: TrialEndService,
        private readonly maintenance: MaintenanceService,
    ) {}

    @Cron(CronExpression.EVERY_HOUR)
    async run(): Promise<void> {
        // What a skipped run leaves, the next one finds.
        if (await this.maintenance.isLocked()) return;
        // A trial its tenant cancelled ends by its cancellation, and is not asked about.
        const ranOut = await this.prisma.subscription.findMany({
            where: {
                status: 'TRIAL',
                trialEndsAt: { lte: new Date() },
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            select: { tenantId: true },
        });
        for (const { tenantId } of ranOut) {
            try {
                await this.decide(tenantId);
            } catch (error) {
                // The next run tries this tenant again; the others do not wait for it.
                this.logger.error(
                    `The trial of tenant ${tenantId} ran out and could not be converted or ` +
                        `ended: ${String(error)}`,
                );
            }
        }
    }

    private async decide(tenantId: string): Promise<void> {
        if (await this.paymentMethods.current(tenantId)) {
            await this.conversions.convert(tenantId);
        } else {
            await this.ends.endRanOut(tenantId);
        }
    }
}
