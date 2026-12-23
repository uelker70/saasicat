// The contract a trial converts into, composed before anything is written —
// so whatever can refuse it, the subscriber, the tax, a plan not sold in the
// rhythm, refuses the conversion while the trial stands — and written on the
// transaction the conversion is. What becomes of the contract is decided in
// `trial-conversion.ts`; here it is composed as that says.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    assertBillingCycle,
    type CreateSubscriptionContractData,
    type SubscriptionContractRecord,
    type TransactionContext,
} from '@saasicat/core';

import type { SuccessorAgreement } from '../subscription-contract/contract-agreement.js';
import {
    SubscriptionContractService,
    withComposedLines,
} from '../subscription-contract/subscription-contract.service.js';
import { ContractAheadService } from './contract-ahead.service.js';
import {
    SubscriptionContractFreezeService,
    type DiscountsCarried,
} from './subscription-contract-freeze.service.js';
import type {
    BookingToConvert,
    ContractOfTheConversion,
    TrialConversionPlan,
} from './trial-conversion.js';

/** A contract composed for a conversion, and the one it takes the place of. */
export interface ContractOfAConversion {
    readonly previous: SubscriptionContractRecord | null;
    readonly next: CreateSubscriptionContractData;
    readonly agreement: SuccessorAgreement | undefined;
}

type Composed = Extract<ContractOfTheConversion, { kind: 'first' | 'succeeded' }>;

@Injectable()
export class TrialConversionContractService {
    constructor(
        @Inject(SubscriptionContractFreezeService)
        private readonly freeze: SubscriptionContractFreezeService,
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService,
        // Continues a contract line for line where its add-ons moved, so it is
        // bound where there are add-ons to book.
        @Optional()
        @Inject(ContractAheadService)
        private readonly ahead: ContractAheadService | null = null,
    ) {}

    /**
     * The contract `plan` asks for, or null where the one that stands stays.
     * `bookings` are those the conversion was decided from, null where the
     * installation reads none.
     */
    async compose(
        tenantId: string,
        plan: TrialConversionPlan,
        bookings: readonly BookingToConvert[] | null,
    ): Promise<ContractOfAConversion | null> {
        const { contract } = plan;
        if (contract.kind === 'none' || contract.kind === 'stays') return null;
        const { agreement } = contract;
        if (contract.kind !== 'continued') {
            const previous = contract.kind === 'succeeded' ? contract.contract : null;
            const next = await this.composed(tenantId, plan, contract, bookings);
            return { previous, next, agreement };
        }
        if (!this.ahead) {
            throw new Error(
                `Contract '${contract.contract.id}' of tenant ${tenantId} names add-ons that no ` +
                    'booking backs, and this installation reads no bookings to continue it from.',
            );
        }
        const next = await this.ahead.composeContinued(contract.contract, contract, contract.from);
        return { previous: contract.contract, next, agreement };
    }

    /** Writes `composed` on `tx`, where the trial was claimed before. */
    write(
        { previous, next, agreement }: ContractOfAConversion,
        tx: TransactionContext,
    ): Promise<SubscriptionContractRecord> {
        return this.contracts.writeForAConversion(
            previous,
            next,
            tx,
            withComposedLines({ agreement }),
        );
    }

    private async composed(
        tenantId: string,
        { write }: TrialConversionPlan,
        contract: Composed,
        bookings: readonly BookingToConvert[] | null,
    ): Promise<CreateSubscriptionContractData> {
        const { cycle } = write;
        assertBillingCycle(cycle, `The contract for tenant ${tenantId}`);
        const keepsItsVersion = write.planVersionId === write.expectedPlanVersionId;
        const next = await this.freeze.composeForConversion(
            tenantId,
            { plan: write.planId, planVersionId: keepsItsVersion ? null : write.planVersionId },
            { effectiveFrom: contract.from, cycle, endsAt: null },
            {
                bookings:
                    bookings &&
                    bookings.filter(({ booking }) => contract.namesBookings.includes(booking.id)),
                discounts: contract.kind === 'succeeded' ? await this.discountsOf(contract) : null,
            },
        );
        if (!next) {
            throw new Error(
                `The trial of tenant ${tenantId} converts to plan '${write.planId}', whose version ` +
                    `${write.planVersionId ?? '(none named)'} cannot be read, so no contract can name it.`,
            );
        }
        return next;
    }

    /** What the successor repeats of the contract it takes the place of from its first day. */
    private async discountsOf({
        contract,
        discountsCarried,
    }: Extract<ContractOfTheConversion, { kind: 'succeeded' }>): Promise<DiscountsCarried | null> {
        if (discountsCarried.length === 0) return null;
        const { tenantId, promotionSnapshots, promoCodeSnapshots } = contract;
        const agreedBeside = [contract, ...(await this.contracts.list({ tenantId }))].flatMap(
            ({ lineItems }) => lineItems,
        );
        return {
            lineItems: discountsCarried,
            agreedBeside,
            promotionSnapshots,
            promoCodeSnapshots,
        };
    }
}
