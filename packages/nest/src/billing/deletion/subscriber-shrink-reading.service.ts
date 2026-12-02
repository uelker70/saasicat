// What the operator reads of a subscriber once its tenants are gone: what it
// still keeps and why, and every reduction recorded of it.
//
// Where the reduction stands is decided by the functions the run decides by —
// the claims and their verdict (`SubscriberClaimsReadingService`), the status
// (`subscriberShrinkStatusOf`) — from what the run reads: the reductions kept
// of the subscriber, the installation's mark, and whether a customer still to
// forget is at an account the file no longer names.
//
// Reads across tenants: the caller runs it inside `RlsBypassPort`.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    adminSubscriberShrinkOf,
    installationZoneOf,
    subscriberShrinkStatusOf,
    type AdminSubscriberShrink,
    type PlanCatalogSettings,
    type SubscriberShrinkRecord,
    type SubscriberShrinkRepository,
} from '@saasicat/core';

import { PaymentGatewayRegistry } from '../../payments/payment-gateway-registry.js';
import { subscriberNotFound } from '../../subscriber/subscriber.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIBER_SHRINK_REPOSITORY_TOKEN } from '../tenant-billing.tokens.js';
import { InstallationMarkService } from './installation-mark.service.js';
import { SubscriberClaimsReadingService } from './subscriber-claims-reading.service.js';

@Injectable()
export class SubscriberShrinkReadingService {
    constructor(
        @Inject(SubscriberClaimsReadingService)
        private readonly claims: SubscriberClaimsReadingService,
        @Inject(SUBSCRIBER_SHRINK_REPOSITORY_TOKEN)
        private readonly shrinks: Pick<
            SubscriberShrinkRepository,
            'listFor' | 'gatewayCustomersOf'
        >,
        @Inject(InstallationMarkService) private readonly marks: InstallationMarkService,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Absent where the installation takes no payment methods.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: Pick<PaymentGatewayRegistry, 'account'> | null = null,
    ) {}

    /**
     * Where the subscriber's reduction stands at `now`, and its reductions,
     * the latest begun first. Refused with `SUBSCRIBER_NOT_FOUND` where there
     * is no such subscriber.
     */
    async ofSubscriber(subscriberId: string, now: Date): Promise<AdminSubscriberShrink> {
        const reading = await this.claims.read(subscriberId, now);
        if (!reading) throw subscriberNotFound(subscriberId);
        const records = await this.shrinks.listFor(subscriberId);
        const open = records.find((record) => record.closedAt === null) ?? null;
        const status = subscriberShrinkStatusOf({
            verdict: reading.verdict,
            open,
            latest: records.find((record) => record.closedAt !== null) ?? null,
            mark: await this.marks.verdict(),
            unconfigured: await this.unconfigured(subscriberId, open),
        });
        return adminSubscriberShrinkOf(status, records, installationZoneOf(this.settings));
    }

    /**
     * Whether a customer still to forget is at an account the file no longer
     * names: of a reduction under way those it wrote down, otherwise those the
     * subscriber has now.
     */
    private async unconfigured(
        subscriberId: string,
        open: SubscriberShrinkRecord | null,
    ): Promise<boolean> {
        const customers = open
            ? open.customers.filter((customer) => customer.forgottenAt === null)
            : await this.shrinks.gatewayCustomersOf(subscriberId);
        return customers.some((customer) => !this.gateways?.account(customer.gatewayAccount));
    }
}
