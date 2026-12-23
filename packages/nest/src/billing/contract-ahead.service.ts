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
//
// A booking can move with no contract written for it at all: a run moves one in
// a trial, and a cancellation stands where its contract could not be written.
// The charge journal has that found (`keepInStep`), before the contract begins
// or after.

import { Inject, Injectable, Optional, UnprocessableEntityException } from '@nestjs/common';
import type {
    BundleRepository,
    BundleVersionRow,
    CreateSubscriptionContractData,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionNoticeRepository,
    TransactionContext,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { latestAgreementOf } from '../subscription-contract/contract-agreement.js';
import {
    contractTotalsOf,
    recordContractLinesMoney,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import { assertTaxRatePercent } from '../subscription-contract/contract-refusals.js';
import {
    SUCCESSOR_ATTEMPTS,
    SubscriptionContractService,
    type SuccessorOptions,
} from '../subscription-contract/subscription-contract.service.js';
import { contractTaxPeriod, rateOfTheFile, type TaxPeriod } from '../tax/tax-treatments.js';
import { BookingLock } from './booking-lock.js';
import type { RetiredBundleVersion } from './charges/charge-derivation.js';
import {
    contractContinued,
    isMovedBy,
    isOutOfStep,
    planOfTheContract,
    refusalBesideTheContract,
    type BookingBesideTheContract,
    type ContractContinued,
} from './contract-ahead.js';
import { names } from './contract-grant.js';
import type { AddOnSwitchContractTerms } from './contract-freeze.tokens.js';
import { coveredAddOnEndsOf, coveredAddOnLines } from './covered-add-on-lines.js';
import { withDiscountsBeside } from './discounts-carried.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from './tenant-billing.tokens.js';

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
    /** Written without the subscriber, who agrees to nothing by it (`continuedUnasked`). */
    readonly unasked?: boolean;
}

/** A booking as recorded, with the version it is on. */
interface BookingWithItsVersion extends BookingBesideTheContract {
    readonly booking: SubscriptionBundleRecord;
}

/**
 * How a contract is continued with nobody there to agree to it: between the
 * same parties, on what the subscriber agreed to last — by the contract, or by
 * a booking it names now.
 */
function continuedUnasked(
    { lineItems }: ContractContinued,
    bookings: readonly BookingWithItsVersion[],
): Pick<SuccessorOptions, 'keepParties' | 'agreement'> {
    const named = bookings
        .map(({ booking }) => booking)
        .filter((booking) => lineItems.some((line) => names(line, booking.bundleVersionId)));
    return { keepParties: true, agreement: latestAgreementOf(named) ?? 'kept' };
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
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'invalidateTenant'>,
        // Optional: without the record of the add-ons a booking ended, nothing
        // is credited for them, and the contract names no end.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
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
        return contract && { contract, taxRate: await this.rateFrom(contract) };
    }

    /**
     * `contract` as it reads once `continued`, from `from` on — its own start,
     * or a later moment it is succeeded at — composed and not written, with
     * everything that could refuse it asked as `ahead` asks it. For a caller
     * that writes it on a transaction of its own.
     */
    async composeContinued(
        contract: SubscriptionContractRecord,
        continued: ContractContinued,
        from: Date,
    ): Promise<CreateSubscriptionContractData> {
        const taxRate = await this.rateFrom(contract, from);
        return this.successorOf(contract, continued, taxRate, from);
    }

    /**
     * The rate `contract` is written again at from `from`, its party and the
     * tax over the first period from there asked. Where no tax adapter decides,
     * a contract written again from its own start takes the file's rate, as a
     * new one does, and one that was in force before keeps the rate it agreed.
     */
    private async rateFrom(
        contract: SubscriptionContractRecord,
        from = contract.effectiveFrom,
    ): Promise<number> {
        const { tenantId } = contract;
        await this.contracts.assertPartyFor(tenantId, {
            effectiveFrom: from,
            cycle: planOfTheContract(contract).billingCycle,
            endsAt: contract.effectiveUntil,
        });
        const undecided = async () =>
            from > contract.effectiveFrom
                ? contract.priceSnapshot.vatRate
                : rateOfTheFile(await this.catalogs.current()).rate;
        const taxRate =
            (await this.contracts.contractTaxRateFor(
                { tenantId },
                this.taxPeriodOf(contract, from),
            )) ?? (await undecided());
        assertTaxRatePercent('catalog.vatRate', taxRate);
        return taxRate;
    }

    /** The first period of `contract` from `from`, which its tax is decided over. */
    private taxPeriodOf(
        contract: SubscriptionContractRecord,
        from = contract.effectiveFrom,
    ): TaxPeriod {
        return contractTaxPeriod(
            {
                effectiveFrom: from,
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
        const continued = contractContinued(contract, bookings, {
            addOnSwitch: change.addOnSwitch,
            credited: await this.linesOfTheEnds(contract, subscriptionId, bookings, tx),
        });
        if (!continued) return null;
        const next = await this.successorOf(
            contract,
            continued,
            taxRate,
            contract.effectiveFrom,
            tx,
        );
        const options = change.unasked ? continuedUnasked(continued, bookings) : {};
        return this.contracts.replaceBeforeItBegins(contract, next, tx, options);
    }

    /**
     * The line of each add-on a change of the bookings ended, recorded by the
     * contract's start and by no contract yet: what the account credits its
     * unused rest under (`coveredAddOnLines`).
     */
    private async linesOfTheEnds(
        contract: SubscriptionContractRecord,
        subscriptionId: string,
        bookings: readonly BookingWithItsVersion[],
        tx: TransactionContext,
    ): Promise<PricedContractLineItem[]> {
        const told = (await this.notices?.listForSubscription(subscriptionId, tx)) ?? [];
        const ends = coveredAddOnEndsOf(told);
        if (ends.length === 0) return [];
        return coveredAddOnLines(
            ends,
            bookings.map(({ booking }) => booking),
            await this.contracts.list({ tenantId: contract.tenantId }, tx),
            contract.effectiveFrom,
            contract.priceSnapshot.billingCycle,
        );
    }

    /** `contract` with what it says once `continued`, from `from` on, its money recorded at `taxRate`. */
    private async successorOf(
        contract: SubscriptionContractRecord,
        { lineItems: lines, bundleVersionIds, entitlementSnapshot }: ContractContinued,
        taxRate: number,
        from: Date,
        tx?: TransactionContext,
    ): Promise<CreateSubscriptionContractData> {
        const data = this.contracts.dataOf(contract);
        const { currency, billingCycle } = contract.priceSnapshot;
        const lineItems = recordContractLinesMoney(
            await this.withItsDiscounts(contract, lines, from, tx),
            { currency, taxRate },
        );
        return {
            ...data,
            effectiveFrom: from,
            lineItems,
            originalBundleVersionIds: [...bundleVersionIds],
            entitlementSnapshot,
            priceSnapshot: {
                ...data.priceSnapshot,
                ...contractTotalsOf(lineItems, billingCycle),
                vatRate: taxRate,
            },
        };
    }

    /**
     * `lines` with the discounts of `contract` taking what they are on costs
     * there: a promotion on an add-on that went takes nothing, and all of itself
     * again where the add-on came back.
     */
    private async withItsDiscounts(
        contract: SubscriptionContractRecord,
        lines: readonly PricedContractLineItem[],
        from: Date,
        tx?: TransactionContext,
    ): Promise<readonly PricedContractLineItem[]> {
        if (!lines.some((line) => line.kind === 'discount')) return lines;
        const { tenantId, priceSnapshot } = contract;
        const contracts = await this.contracts.list({ tenantId }, tx);
        return withDiscountsBeside(
            lines,
            [contract, ...contracts].flatMap(({ lineItems }) => lineItems),
            {
                cycle: priceSnapshot.billingCycle,
                from,
                timeZone: this.contracts.installationZone,
            },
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

    /**
     * Writes the contract running from `now` again where the bookings of
     * `subscriptionId` moved away from it without one (`isOutOfStep`): from
     * its own start while it has not begun, and otherwise as its successor
     * from `now`, line for line.
     *
     * `retired` are the add-on versions retirements move bookings off: a line
     * for a booking one of them moved carries its mark. A contract that begins
     * at `now` itself is left to the next call, having run for no moment yet.
     */
    async keepInStep(
        tenantId: string,
        subscriptionId: string,
        now: Date,
        retired: readonly RetiredBundleVersion[] = [],
    ): Promise<void> {
        for (let attempt = 0; attempt < SUCCESSOR_ATTEMPTS; attempt++) {
            const contract = await this.contracts.runningFrom(tenantId, now);
            if (!contract || contract.effectiveFrom.getTime() === now.getTime()) return;
            const records = await this.bookings.listBySubscription(subscriptionId);
            if (!isOutOfStep(contract, records, now, retired)) return;
            const bookings = (await this.withVersions(records)).map((one) => ({
                ...one,
                movedBy: retired.find((move) => isMovedBy(move, one.booking))?.retirementId,
            }));
            // Read with the versions before anything is locked: the records alone
            // can call for a contract that says what the bookings do already.
            const isAhead = contract.effectiveFrom > now;
            const from = isAhead ? contract.effectiveFrom : now;
            const continued = contractContinued(contract, bookings, { from });
            if (!continued) return;
            if (isAhead) {
                await this.followAfterwards(tenantId, subscriptionId, { unasked: true });
                return;
            }
            const taxRate =
                (await this.contracts.contractTaxRateFor(
                    { tenantId },
                    this.taxPeriodOf(contract, now),
                )) ?? contract.priceSnapshot.vatRate;
            const next = await this.successorOf(contract, continued, taxRate, now);
            const written = await this.contracts.writeSuccessor(
                contract,
                next,
                now,
                continuedUnasked(continued, bookings),
            );
            if (written) {
                this.entitlements.invalidateTenant(tenantId);
                return;
            }
        }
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

    /** Every booking of the subscription, ended ones included, with its version, read on `tx`. */
    private async bookingsOf(
        subscriptionId: string,
        tx: TransactionContext,
    ): Promise<BookingWithItsVersion[]> {
        return this.withVersions(await this.bookings.listBySubscription(subscriptionId, tx), tx);
    }

    /** `bookings`, oldest first, each with the version it is on; on `tx` where the caller holds one. */
    private async withVersions(
        bookings: readonly SubscriptionBundleRecord[],
        tx?: TransactionContext,
    ): Promise<BookingWithItsVersion[]> {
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
