import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type AdminSubscriberAccount,
    type PlanCatalogSettings,
    type SubscriberLedgerRepository,
    type SubscriberRepository,
    type SubscriptionContractRepository,
} from '@saasicat/core';

import { subscriberNotFound } from '../../subscriber/subscriber.service.js';
import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { accountViewOf } from './subscriber-account.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './subscriber-charge.tokens.js';

/**
 * Reads a subscriber's account for the operator: the charges its journal
 * holds, each with the title its invoice gives it (`chargeTitles`).
 *
 * It reads only. Nothing here derives or writes a charge — that is
 * `SubscriberChargeService`'s — so looking at an account never changes it.
 */
@Injectable()
export class SubscriberAccountService {
    constructor(
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: SubscriberLedgerRepository,
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository,
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly subscribers: SubscriberRepository,
        // Optional: without the settings, days are the default zone's (`installationZoneOf`).
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings | null = null,
    ) {}

    /**
     * The subscriber's account: every charge its journal holds, whichever
     * subscription and tenant it arose under. Refused where there is no such
     * subscriber.
     */
    async accountOf(subscriberId: string): Promise<AdminSubscriberAccount> {
        const subscriber = await this.subscribers.findById(subscriberId);
        if (!subscriber) throw subscriberNotFound(subscriberId);
        const [charges, contracts] = await Promise.all([
            this.ledger.listBySubscriber(subscriberId),
            this.contracts.list({ subscriberId }),
        ]);
        const timeZone = installationZoneOf(this.settings);
        return accountViewOf({ subscriber, charges, contracts, timeZone });
    }
}
