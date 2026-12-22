import { Inject, Injectable } from '@nestjs/common';
import {
    installationZoneOf,
    reversalDaysOf,
    reversalPeriodOf,
    type PaymentGateway,
    type PaymentMethodType,
    type PaymentReversalDays,
    type PlanCatalogPayments,
    type PlanCatalogSettings,
} from '@saasicat/core';

import { PLAN_CATALOG_SETTINGS_TOKEN } from '../billing/plan-catalog.module.js';
import { paymentAccountProblems } from './payment-accounts.js';
import { paymentLinkSettingsProblems } from './payment-link-settings.js';
import { PAYMENT_GATEWAYS_TOKEN } from './payments.tokens.js';

/** A configured account with the adapter bound for it. */
export interface PaymentGatewayAccount {
    name: string;
    provider: string;
    gateway: PaymentGateway;
}

/** The account new payment methods are taken at, with what its form offers. */
export interface NewPaymentMethodAccount extends PaymentGatewayAccount {
    methods: readonly PaymentMethodType[];
}

/**
 * The gateway accounts `config/saas.yaml#payments` names, each with the adapter
 * the application bound for it.
 *
 * Refuses to be built when the two disagree: a callback for an account nobody
 * bound would be answered with an error until the gateway gave up, and a
 * payment method taken at the wrong provider could not be charged.
 */
@Injectable()
export class PaymentGatewayRegistry {
    private readonly accounts = new Map<string, PaymentGatewayAccount>();
    private readonly takesNew: string | undefined;

    constructor(
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN) private readonly settings: PlanCatalogSettings,
        @Inject(PAYMENT_GATEWAYS_TOKEN) gateways: Readonly<Record<string, PaymentGateway>>,
    ) {
        const problems = [
            ...paymentAccountProblems(settings.payments, gateways),
            ...paymentLinkSettingsProblems(settings.payments),
        ];
        if (problems.length > 0) {
            throw new Error(`Payments cannot start:\n- ${problems.join('\n- ')}`);
        }
        for (const [name, account] of Object.entries(settings.payments!.accounts)) {
            this.accounts.set(name, { name, provider: account.provider, gateway: gateways[name]! });
        }
        this.takesNew = settings.payments!.newPaymentMethods;
    }

    /** The account a callback names, or `null` when none is configured under it. */
    account(name: string): PaymentGatewayAccount | null {
        return this.accounts.get(name) ?? null;
    }

    /** The accounts among `held` that are not configured, each once — references nothing can reach any more. */
    unconfigured(held: readonly string[]): string[] {
        return [...new Set(held)].filter((name) => !this.accounts.has(name));
    }

    /** The reversal period of each payment method, in days, as `config/saas.yaml` names them. */
    reversalDays(): PlanCatalogPayments['reversalDays'] {
        return this.settings.payments!.reversalDays;
    }

    /**
     * The end of the reversal period of a payment by `type` — `null` for a
     * method SaaSiCat does not know — recorded at `recordedAt`: midnight after
     * the last of the method's days, counted in the installation's zone, and
     * where the number of days came from. A payment keeps that moment, so it is
     * decided once, here, when it is recorded.
     */
    reversalPeriodEndOf(
        type: PaymentMethodType | null,
        recordedAt: Date,
    ): { reversibleUntil: Date; period: PaymentReversalDays } {
        const period = reversalDaysOf(type, this.reversalDays());
        const { reversibleUntil } = reversalPeriodOf(
            recordedAt,
            period.days,
            installationZoneOf(this.settings),
        );
        return { reversibleUntil, period };
    }

    /** The origins a gateway's form may send a person back to. */
    returnUrlOrigins(): readonly string[] {
        return this.settings.payments!.returnUrlOrigins;
    }

    /** The account a new payment method is taken at, or `null` when none takes new ones. */
    forNewPaymentMethods(): NewPaymentMethodAccount | null {
        if (this.takesNew === undefined) return null;
        const account = this.accounts.get(this.takesNew)!;
        return { ...account, methods: this.settings.payments!.accounts[this.takesNew]!.methods! };
    }
}
