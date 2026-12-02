import { Inject, Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import type { RlsBypassPort, SubscriberPaymentMethodRepository } from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { missingReversalPeriodSentence, typesWithoutReversalPeriod } from './payment-accounts.js';
import { PaymentGatewayRegistry } from './payment-gateway-registry.js';
import { SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN } from './payments.tokens.js';

/**
 * Refuses the start when a payment method in use belongs to a gateway account
 * the configuration no longer names, or is of a type it names no reversal
 * period for.
 *
 * Such a reference is meaningful only to its own account: without the account
 * configured, its callbacks go unanswered and nothing can be collected with it.
 * An account stays listed until its subscribers have given a payment method at
 * another one. And a payment collected with it has to be told how long it can
 * still be reversed: an account that takes no new payment methods, and so
 * offers none, can still hold direct debits.
 *
 * The read is platform-wide and there is no tenant at boot, so it goes through
 * the RLS bypass. Without it, an installation whose payment-method table carries
 * a policy answers with nothing — and this check exists to refuse, so blindness
 * here is not a message that reads oddly, it is a start that goes ahead with
 * payment methods nobody can collect on.
 */
@Injectable()
export class StoredPaymentReferencesCheck implements OnApplicationBootstrap {
    constructor(
        private readonly registry: PaymentGatewayRegistry,
        @Inject(SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN)
        private readonly methods: SubscriberPaymentMethodRepository,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        // One after the other: a bypass frame may hold a single connection.
        const inUse = await readAcrossTenants(this.rlsBypass, async () => ({
            accounts: await this.methods.accountsInUse(),
            types: await this.methods.typesInUse(),
        }));
        const problems: string[] = [];
        const unconfigured = this.registry.unconfigured(inUse.accounts);
        if (unconfigured.length > 0) {
            problems.push(
                `Payment methods in use are held at ${unconfigured.map((name) => `'${name}'`).join(', ')}, ` +
                    'which config/saas.yaml#payments.accounts no longer names. List each account again, ' +
                    'with its gateway bound, until its subscribers have a payment method at another one.',
            );
        }
        for (const type of typesWithoutReversalPeriod(this.registry.reversalDays(), inUse.types)) {
            problems.push(
                missingReversalPeriodSentence(type, `Payment methods in use are '${type}'`),
            );
        }
        if (problems.length === 0) return;
        throw new Error(problems.join('\n'));
    }
}
