// Continues a contract that is concluded and has not begun, when the add-ons
// booked beside it change (`contract-ahead.ts` says what it then names).
//
// The change and its contract are one: a booking, and the undoing of a
// cancellation, write the contract on the transaction that holds the lock on
// the subscription, so neither stands without the other. What can refuse — the
// party, the tax, an add-on the contract's plan holds already — is asked before
// the lock (`ahead`); under it everything is read on its transaction
// (`follow`), since a store that confines a request to its tenant refuses a
// read beside it. A change written without the lock takes it for the contract
// afterwards (`followAfterwards`).

import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type {
    BundleRepository,
    BundleVersionRow,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    TransactionContext,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import {
    contractTotalsOf,
    recordContractLinesMoney,
} from '../subscription-contract/contract-line-item-money.js';
import { assertTaxRatePercent } from '../subscription-contract/contract-refusals.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { contractTaxPeriod, rateOfTheFile, type TaxPeriod } from '../tax/tax-treatments.js';
import { BookingLock } from './booking-lock.js';
import {
    contractContinued,
    planOfTheContract,
    refusalBesideTheContract,
    type BookingBesideTheContract,
} from './contract-ahead.js';
import type { AddOnSwitchContractTerms } from './contract-freeze.tokens.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';

/** A contract that has not begun, and the rate it is written at when it follows a booking. */
export interface ContractAhead {
    readonly contract: SubscriptionContractRecord;
    readonly taxRate: number;
}

/** The change of the add-ons a contract follows, where it is more than an end. */
export interface AddOnChange {
    /** The booking made, or running on again: its add-on is refused where the contract holds it already. */
    readonly booked?: Pick<SubscriptionBundleRecord, 'bundleVersionId' | 'billingCycle'>;
    /** The booking that moved to another version: its line is marked with the switch. */
    readonly addOnSwitch?: AddOnSwitchContractTerms['addOnSwitch'];
}

@Injectable()
export class ContractAheadService {
    constructor(
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService,
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<SubscriptionBundleRepository, 'listBySubscription'>,
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: Pick<BundleRepository, 'findVersionById'>,
        @Inject(BookingLock) private readonly lock: BookingLock,
    ) {}

    /**
     * The contract of `tenantId` that begins after `at` with none in force
     * before it, or null: where one is in force, a change of the add-ons is
     * written into that one's successor.
     */
    async find(tenantId: string, at: Date): Promise<SubscriptionContractRecord | null> {
        const earliest = await this.contracts.runningFrom(tenantId, at);
        return earliest && earliest.effectiveFrom > at ? earliest : null;
    }

    /**
     * The contract `find` answers, with everything that could refuse its
     * successor asked: the subscriber, and the tax over the contract's own
     * first period. For a change to be decided before anything is written.
     */
    async ahead(tenantId: string, at: Date): Promise<ContractAhead | null> {
        const contract = await this.find(tenantId, at);
        if (!contract) return null;
        const { billingCycle } = planOfTheContract(contract);
        const { effectiveFrom, effectiveUntil } = contract;
        await this.contracts.assertPartyFor(tenantId, {
            effectiveFrom,
            cycle: billingCycle,
            endsAt: effectiveUntil,
        });
        const taxRate =
            (await this.contracts.contractTaxRateFor({ tenantId }, this.taxPeriodOf(contract))) ??
            rateOfTheFile(await this.catalogs.current()).rate;
        assertTaxRatePercent('catalog.vatRate', taxRate);
        return { contract, taxRate };
    }

    /** The first period of `contract`, which its tax is decided over. */
    private taxPeriodOf(contract: SubscriptionContractRecord): TaxPeriod {
        return contractTaxPeriod(
            {
                effectiveFrom: contract.effectiveFrom,
                effectiveUntil: contract.effectiveUntil,
                billingCycle: contract.priceSnapshot.billingCycle,
            },
            this.contracts.installationZone,
        );
    }

    /**
     * Writes the contract `ahead` again from its own start where the bookings
     * of `subscriptionId`, as they stand on `tx` after `change`, call for it;
     * null, with nothing written, where it says what they do already. Throws
     * the refusal of an add-on booked that cannot run beside the contract.
     */
    async follow(
        { contract, taxRate }: ContractAhead,
        subscriptionId: string,
        tx: TransactionContext,
        change: AddOnChange = {},
    ): Promise<SubscriptionContractRecord | null> {
        const bookings = await this.bookingsOf(subscriptionId, tx);
        this.assertRunsBeside(contract, bookings, change.booked);
        const continued = contractContinued(contract, bookings, change.addOnSwitch);
        if (!continued) return null;
        const data = this.contracts.dataOf(contract);
        const lineItems = recordContractLinesMoney(continued.lineItems, {
            currency: contract.priceSnapshot.currency,
            taxRate,
        });
        return this.contracts.replaceBeforeItBegins(
            contract,
            {
                ...data,
                lineItems,
                originalBundleVersionIds: [...continued.bundleVersionIds],
                entitlementSnapshot: continued.entitlementSnapshot,
                priceSnapshot: {
                    ...data.priceSnapshot,
                    ...contractTotalsOf(lineItems, contract.priceSnapshot.billingCycle),
                    vatRate: taxRate,
                },
            },
            tx,
        );
    }

    /**
     * `ahead` and `follow` in one, under the lock on the subscription, for a
     * change already written: a cancellation, a move to another version. The
     * answer says whether a contract ahead of its start is there to follow it.
     */
    async followAfterwards(
        tenantId: string,
        subscriptionId: string,
        change?: AddOnChange,
    ): Promise<boolean> {
        if (!(await this.find(tenantId, new Date()))) return false;
        const { decided } = await this.lock.book(
            tenantId,
            (at) => this.ahead(tenantId, at),
            async (ahead, tx) => ahead && this.follow(ahead, subscriptionId, tx, change),
        );
        return decided !== null;
    }

    private assertRunsBeside(
        contract: SubscriptionContractRecord,
        bookings: readonly BookingBesideTheContract[],
        booked: AddOnChange['booked'],
    ): void {
        const version = bookings.find((one) => one.version.id === booked?.bundleVersionId)?.version;
        if (!booked || !version) return;
        const cycle = booked.billingCycle ?? planOfTheContract(contract).billingCycle;
        const refusal = refusalBesideTheContract(contract, version, cycle);
        if (refusal) throw new UnprocessableEntityException(refusal);
    }

    /** Every booking of the subscription, ended ones included, oldest first, with its version, read on `tx`. */
    private async bookingsOf(
        subscriptionId: string,
        tx: TransactionContext,
    ): Promise<BookingBesideTheContract[]> {
        const bookings = await this.bookings.listBySubscription(subscriptionId, tx);
        const versions = new Map<string, BundleVersionRow>();
        for (const id of new Set(bookings.map((booking) => booking.bundleVersionId))) {
            const version = await this.bundles.findVersionById(id, tx);
            if (!version) throw new Error(`Add-on version '${id}' is booked and cannot be read.`);
            versions.set(id, version);
        }
        return [...bookings]
            .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
            .flatMap((booking) => {
                const version = versions.get(booking.bundleVersionId);
                return version ? [{ booking, version }] : [];
            });
    }
}
