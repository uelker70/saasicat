import {
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    type OnModuleInit,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    BillingCycle,
    CheckoutOfferLineItem,
    CheckoutOfferPriceBreakdown,
    CheckoutOfferRow,
    ContractAgreement,
    ContractLineItemRecord,
    CreateSubscriptionContractData,
    SubscriptionContractParties,
    SubscriberTaxOrigin,
    InvoiceLineItemSnapshot,
    NewContractLineItemData,
    NewSubscriberDetails,
    PlanCatalogSettings,
    SubscriptionContractInvoiceSnapshot,
    SubscriptionContractPriceSnapshot,
    NewSubscriptionContractData,
    SupersedeSubscriptionContractData,
    SubscriptionContractRecord,
    SubscriptionContractRepository,
    TaxTreatment,
    TerminateSubscriptionContractData,
    TransactionContext,
    TransactionRunner,
} from '@saasicat/core';

import { appendImplicitDiscountLineItem } from '../checkout-offer/discount-line-items.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { refusesWith } from '../errors/refuses-with.js';
import { assertBillingCycle, installationZoneOf, roundToCents, sumToCents } from '@saasicat/core';
import {
    type PricedContractLineItem,
    contractTotalsOf,
    recordContractLinesMoney,
    withoutTakenOff,
} from './contract-line-item-money.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from './subscription-contract.tokens.js';
import {
    assertContractWindow,
    assertLinesAddUp,
    assertNoNegativeDiscount,
    assertOnePlanLine,
    assertTaxRatePercent,
} from './contract-refusals.js';
import { earliestRunningFrom, inForceOrSucceededSince } from './contract-runs-from.js';
import { CONTRACT_ERROR_CODES, isPersistenceRefusal } from '@saasicat/core';
import { offerMoneyAtRate, type OfferMoney } from '../checkout-offer/offer-money-at-rate.js';
import {
    agreementNamed,
    successorAgreement,
    type SuccessorAgreement,
} from './contract-agreement.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../billing/plan-catalog.module.js';
import { codedError } from '../errors/coded-error.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import {
    contractTaxPeriod,
    type AppliedTax,
    type TaxPeriod,
    type TaxTreatments,
} from '../tax/tax-treatments.js';
import { TermsArchiveCheck } from '../terms/terms-archive.check.js';

/** What ending a contract asks of it, whoever's contract it is. */
type ContractTermination = Omit<TerminateSubscriptionContractData, 'tenantId'>;

/**
 * How often a successor is composed and written against the contract in force
 * read again, after the first one moved in between. One race — a plan change
 * beside an operator's refresh — needs a second look; a third would be two
 * writers taking turns. Only for a writer that composes what it writes: a
 * contract handed in finished is not written over one it was not measured
 * against. The end of a subscription reads again as often, where a successor
 * takes the place of the contract it ends.
 */
export const SUCCESSOR_ATTEMPTS = 2;

/** The refusal where the contract in force moved at every attempt to replace it. */
export function contractChanged(tenantId: string): ConflictException {
    return new ConflictException(
        codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED, { tenantId }),
    );
}

/**
 * The refusal of a tenant's first contract, which would begin at `at`: a run's,
 * which has none in force to succeed and would be one nobody concluded, or
 * anybody's where the subscription is over by then.
 */
export function contractNoneToSucceed(tenantId: string, at: Date): ConflictException {
    return new ConflictException(
        codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED, {
            tenantId,
            at: at.toISOString(),
        }),
    );
}

/** Whether `error` is `contractNoneToSucceed`'s refusal. */
export function isNoneToSucceed(error: unknown): boolean {
    return refusesWith(error, CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED);
}

/** Whether `error` refuses a contract for stating a rate other than the one decided for it. */
export function isRateNotDecided(error: unknown): boolean {
    return refusesWith(error, CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED);
}

/** A recorded line as the data that writes it: everything but what the store assigned. */
function lineDataOf(line: ContractLineItemRecord): NewContractLineItemData {
    const { id: _id, contractId: _contractId, createdAt: _createdAt, ...data } = line;
    return data;
}

const COMPOSED = Symbol('composed');

/**
 * `options` for a contract whose lines the platform composed for that very
 * contract, so what its discounts record of the contract's period stands
 * (`asHandedOver`). Not exported from the package: a line an application takes
 * over from another contract would count by the period of that one.
 */
export function withComposedLines<Options extends SuccessorOptions>(options: Options): Options {
    return { ...options, [COMPOSED]: true };
}

/**
 * `data` as every public way to write a contract takes it. What a discount line
 * taken over from a contract of the platform records of that contract's period
 * is left out, so the line counts as often as its rhythm falls due
 * (`withoutTakenOff`). Only lines the platform composed for this very contract
 * keep it (`withComposedLines`). An offer and a return after an end go without:
 * neither composes a line with such a record.
 */
function asHandedOver(
    data: CreateSubscriptionContractData,
    options: SuccessorOptions = {},
): CreateSubscriptionContractData {
    if (COMPOSED in options) return data;
    return { ...data, lineItems: data.lineItems.map(withoutTakenOff) };
}

function partiesOf(contract: SubscriptionContractRecord): SubscriptionContractParties {
    return {
        subscriberId: contract.subscriberId,
        subscriber: { ...contract.subscriber },
        issuer: contract.issuer ? { ...contract.issuer } : null,
    };
}

export interface CreateContractFromOfferOptions {
    tenantId: string;
    effectiveFrom: Date;
    effectiveUntil?: Date | null;
    status?: CreateSubscriptionContractData['status'];
    entitlementSnapshot?: CreateSubscriptionContractData['entitlementSnapshot'];
    termsSnapshot?: Record<string, unknown> | null;
}

export interface SuccessorOptions {
    /**
     * Take the parties over from the contract replaced instead of copying them
     * afresh from the subscriber and `config/saas.yaml` — for a successor that
     * changes what the contract grants and not who it is between. A copy the
     * migration made stays marked as one.
     */
    keepParties?: boolean;
    /**
     * Where the version of the terms and the days of notice come from
     * (`SuccessorAgreement`): `kept` from the contract replaced, for a
     * successor the operator or the platform writes without the subscriber —
     * a feature withdrawal's reductions, a refresh, a retirement's move at its
     * date —, which stays in its rhythm; the agreement a change recorded when
     * the subscriber scheduled it, for the contract written when it takes
     * effect. Left out, `config/saas.yaml` now: a change the subscriber makes.
     */
    agreement?: SuccessorAgreement;
    /**
     * Write only in place of a contract in force: with none, refused with
     * `contractNoneToSucceed` and nothing written. For a run of the platform,
     * which concludes no contract in the subscriber's place (`SC-SUB-055`);
     * left out, a first contract is written where none runs from `at` on.
     */
    onlyAsSuccessor?: boolean;
    /**
     * Write also in place of a contract that ran past `at` and was ended since
     * (`wasEndedPast`), where none runs from `at` on. Any other caller is refused:
     * it read a contract that is not in force. For one written later than it was
     * agreed, whose predecessor ended in the meantime.
     */
    alsoOfOneEnded?: boolean;
}

/**
 * The contract a change ends in, as the change knows it before it is written:
 * from when, in which rhythm, and until when.
 */
export interface IntendedContract {
    effectiveFrom: Date;
    /** Spelled as `BILLING_CYCLES` spells it; any other value is refused before anything is read. */
    cycle: BillingCycle;
    /** When the subscription ends, or null while it runs on. */
    endsAt: Date | null;
}

@Injectable()
export class SubscriptionContractService implements OnModuleInit {
    constructor(
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly repo: SubscriptionContractRepository,
        // tsup build has no emitDecoratorMetadata — class type args explicitly @Inject.
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService,
        @Optional()
        @Inject(CONTRACT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        @Optional()
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments | null = null,
        // Optional here only so that a test can build the service directly;
        // `onModuleInit` refuses a start without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<
            PlanCatalogSettings,
            'tenantBilling' | 'terms' | 'timeZone'
        > | null = null,
        // The start's archive of the terms, which `TermsModule` provides:
        // a contract records the version, and the subscriber is owed its file.
        // Optional here only so that a test can build the service directly;
        // `onModuleInit` refuses terms without it.
        @Optional()
        @Inject(TermsArchiveCheck)
        private readonly termsArchived: TermsArchiveCheck | null = null,
    ) {}

    /**
     * Refuses the start while `config/saas.yaml` names no issuer, while the
     * settings a contract records its notice period from are not provided, or
     * while it names terms that nothing archives — a contract would record a
     * version whose file nobody could hand out (`SC-CFG-038`).
     * Every module that writes contracts provides this service, and every
     * contract is concluded with an issuer (`SC-AUD-020`) and its notice
     * period (`SC-CANC-048`): found out at the first sign-up, the missing
     * block would refuse a customer rather than a deploy.
     */
    onModuleInit(): void {
        this.subscribers.issuerNamed();
        if (!this.settings) {
            throw new Error(
                'Contracts cannot start: a contract records the notice period ' +
                    '`config/saas.yaml#tenantBilling.cancellationNoticeDays` names, and no settings ' +
                    'of the file are provided — import `PlanCatalogModule`, which `SaaSiCatModule` does.',
            );
        }
        if (this.settings.terms && !this.termsArchived) {
            throw new Error(
                'Contracts cannot start: a contract records the version of the terms ' +
                    '`config/saas.yaml#terms` names, and nothing archives them — import ' +
                    '`TermsModule.forRoot({ archive })`, which `SaaSiCatModule` does.',
            );
        }
    }

    /**
     * What the subscriber agrees to by concluding or changing `data` now: the
     * version of the terms the file names — which the start has archived
     * before any contract is written (`SC-AUD-016`) — and the days of notice
     * of its rhythm, which a cancellation of it is judged by.
     */
    private agreementNow(data: CreateSubscriptionContractData): ContractAgreement {
        return agreementNamed(this.settings, data.priceSnapshot.billingCycle, new Date());
    }

    /** The contracts `filter` names; on `tx` where the caller holds one. */
    list(filter: Parameters<SubscriptionContractRepository['list']>[0], tx?: TransactionContext) {
        return this.repo.list(filter, tx);
    }

    async getById(contractId: string): Promise<SubscriptionContractRecord> {
        const row = await this.repo.findById(contractId);
        if (!row) throw contractNotFound(contractId);
        return row;
    }

    /** The contract of the tenant in force at `asOf`; on `tx` where the caller holds one. */
    async findActiveByTenantId(
        tenantId: string,
        asOf = new Date(),
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return this.repo.findActiveByTenantId(tenantId, asOf, tx);
    }

    findById(contractId: string): Promise<SubscriptionContractRecord | null> {
        return this.repo.findById(contractId);
    }

    /**
     * The contract restated as the data that writes it — its lines, prices,
     * snapshots and window as they are. What a successor that changes one
     * thing starts from, so that everything else is copied rather than
     * recomposed.
     */
    dataOf(contract: SubscriptionContractRecord): CreateSubscriptionContractData {
        return this.cloneCreateData({
            tenantId: contract.tenantId,
            status: contract.status,
            effectiveFrom: contract.effectiveFrom,
            effectiveUntil: contract.effectiveUntil,
            originalOfferId: contract.originalOfferId,
            originalPlanVersionId: contract.originalPlanVersionId,
            originalBundleVersionIds: contract.originalBundleVersionIds,
            entitlementSnapshot: contract.entitlementSnapshot,
            priceSnapshot: { ...contract.priceSnapshot },
            promotionSnapshots: contract.promotionSnapshots,
            promoCodeSnapshots: contract.promoCodeSnapshots,
            termsSnapshot: contract.termsSnapshot,
            lineItems: contract.lineItems.map(lineDataOf),
        });
    }

    async getActiveInvoiceSnapshotForTenant(
        tenantId: string,
        asOf = new Date(),
    ): Promise<SubscriptionContractInvoiceSnapshot> {
        const contract = await this.repo.findActiveByTenantId(tenantId, asOf);
        if (!contract) {
            throw new NotFoundException({
                code: CONTRACT_ERROR_CODES.NO_ACTIVE_SUBSCRIPTION_CONTRACT,
                message: `No active subscription contract for tenant ${tenantId}`,
                params: { tenantId, asOf: asOf.toISOString() },
            });
        }
        return subscriptionContractToInvoiceSnapshot(contract);
    }

    /**
     * Writes the contract between the tenant's subscriber and the issuer
     * `config/saas.yaml` names, copying both as they stand. With `tx`, the
     * contract is written on that transaction and undone with it, and the
     * subscriber is read there too — so one created earlier on the same
     * transaction is found.
     *
     * Refused with `SUBSCRIBER_REQUIRED` for a tenant without a subscriber:
     * nothing is agreed without the party to it.
     *
     * A discount line counts as often as its rhythm falls due (`asHandedOver`).
     */
    async create(
        handedOver: CreateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord> {
        const data = asHandedOver(handedOver);
        this.assertCreateData(data);
        const { parties, decided } = await this.partyAndTaxFor(data, tx);
        return this.repo.create(
            {
                ...this.cloneCreateData(data),
                parties,
                ...taxTreatmentOf(decided),
                ...this.agreementNow(data),
            },
            tx,
        );
    }

    /**
     * The parties `data` is concluded between and the treatment decided for
     * them, from one read of the subscriber: the rate is decided for exactly
     * the party the contract copies (`SC-PRIC-069`, `SC-PRIC-067`).
     */
    private async partyAndTaxFor(
        data: CreateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<{ parties: SubscriptionContractParties; decided: AppliedTax | null }> {
        const { parties, origin } = await this.subscribers.contractPartyFor(
            data.tenantId,
            { forTaxAdapter: this.taxAdapterDecides },
            tx,
        );
        const taxes = this.taxes;
        return { parties, decided: origin && taxes ? this.decidedOver(taxes, data, origin) : null };
    }

    /**
     * Refuses, with `SUBSCRIBER_REQUIRED`, a contract this tenant could not
     * have. For callers that change something before the contract is written —
     * closing the one in force, changing a plan — and must refuse before that
     * rather than after. `intended` is the contract the change will end in, or
     * `null` where it ends in none now — a plan change in a trial, whose
     * contract is frozen when it converts — and only the party is asked.
     */
    async assertPartyFor(
        tenantId: string,
        intended: IntendedContract | null,
        tx?: TransactionContext,
    ): Promise<void> {
        if (intended) assertBillingCycle(intended.cycle, `The contract for tenant ${tenantId}`);
        await this.subscribers.requireForTenant(tenantId, tx);
        // A subscriber whose invoice address is incomplete (`SC-PRIC-032`), or
        // whom the tax adapter cannot treat (`SC-PRIC-039`), gets no new
        // contract: refused here, before a plan change or a booking moves
        // anything, over the period the contract will have — an adapter may
        // answer a yearly period, or one starting later, otherwise than another.
        if (this.taxes?.adapter && intended) {
            const origin = await this.subscribers.taxOriginOfComplete({ tenantId }, tx);
            this.taxes.decide(
                origin,
                contractTaxPeriod(
                    {
                        effectiveFrom: intended.effectiveFrom,
                        effectiveUntil: intended.endsAt,
                        billingCycle: intended.cycle,
                    },
                    this.installationZone,
                ),
            );
        }
    }

    /**
     * The zone the installation reads its days in (`installationZoneOf`), which
     * the first period of a contract is counted in when its tax is decided
     * (`contractTaxPeriod`).
     */
    get installationZone(): string {
        return installationZoneOf(this.settings);
    }

    /** Whether a tax adapter decides the rate of every contract, rather than the file's `vatRate`. */
    get taxAdapterDecides(): boolean {
        return Boolean(this.taxes?.adapter);
    }

    /**
     * The rate a contract for this tenant, or for a subscriber about to be
     * created from `newSubscriber`, is concluded at over `period`; `undefined`
     * where no tax adapter decides and the offer's own rate stands.
     */
    async contractTaxRateFor(
        subject: { tenantId: string } | { newSubscriber: NewSubscriberDetails },
        period: TaxPeriod,
        tx?: TransactionContext,
    ): Promise<number | undefined> {
        if (!this.taxes?.adapter) return undefined;
        const origin = await this.subscribers.taxOriginOfComplete(subject, tx);
        return this.taxes.decide(origin, period).rate;
    }

    /**
     * The treatment the tax adapter decides for the contract `data` writes, or
     * `null` where none decides. The one door every contract goes through, so
     * a contract whose rates are not the decided one — composed by a caller, or
     * by a path the origin moved under — is refused rather than written.
     */
    async decidedTaxFor(
        data: CreateSubscriptionContractData,
        subject: { tenantId: string } | { subscriberId: string },
        tx?: TransactionContext,
    ): Promise<AppliedTax | null> {
        if (!this.taxes?.adapter) return null;
        // Parties copied now are copied complete (`SC-PRIC-032`); a successor
        // that keeps the parties of the contract it succeeds copies nothing.
        const origin =
            'tenantId' in subject
                ? await this.subscribers.taxOriginOfComplete(subject, tx)
                : await this.subscribers.taxOriginFor(subject, tx);
        return this.decidedOver(this.taxes, data, origin);
    }

    /** The treatment decided for `origin` over `data`'s period; refused where `data` states another rate. */
    private decidedOver(
        taxes: TaxTreatments,
        data: CreateSubscriptionContractData,
        origin: SubscriberTaxOrigin,
    ): AppliedTax {
        const decided = taxes.decide(origin, contractTaxPeriodOf(data, taxes.timeZone));
        const stated: Array<[string, number]> = [
            ['priceSnapshot.vatRate', data.priceSnapshot.vatRate],
            ...data.lineItems.map((item, index): [string, number] => [
                `lineItems[${index}].taxRate`,
                item.taxRate,
            ]),
        ];
        const differing = stated.find(([, rate]) => rate !== decided.rate);
        if (differing) {
            throw new UnprocessableEntityException(
                codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED, {
                    field: differing[0],
                    stated: differing[1],
                    decided: decided.rate,
                }),
            );
        }
        return decided;
    }

    /** The contract concluded from a checkout offer, or `null` when none was. */
    findByOriginalOfferId(
        offerId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return this.repo.findByOriginalOfferId(offerId, tx);
    }

    /**
     * Ends a contract of the tenant the caller acts for. Another tenant's
     * contract answers as one that does not exist — not the caller's to end,
     * nor to learn of — and the store draws the same line again in its write.
     *
     * A contract closed when it is read is refused as already closed: its end
     * stands. One the store finds closed when it writes is answered by how it
     * was closed after the read. Superseded, its successor runs on without the
     * end: refused as `SUBSCRIPTION_CONTRACT_CHANGED`, so the caller reads
     * again which contract runs and ends that one. Closed any other way —
     * another end came first — there is no successor, and the end that came
     * first stands: refused as already closed, with that status.
     */
    async terminate(
        contractId: string,
        data: TerminateSubscriptionContractData,
    ): Promise<SubscriptionContractRecord> {
        const contract = await this.getById(contractId);
        this.assertEndOf(contract, data);
        return answeringRefusals(() => this.repo.terminate(contract.id, data), {
            [CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED]: ({ params }) =>
                params.status === 'superseded'
                    ? contractReplacedSinceRead(contract, params.status)
                    : contractAlreadyClosed(contract.id, params.status),
        });
    }

    /**
     * Ends `contract` as the caller read it — on `tx`, where it read it there —
     * under the same refusals as `terminate`. `null`, with nothing written,
     * where the contract is over meanwhile, another writer's successor in its
     * place: the caller reads again which one runs. Nothing is read here: a
     * caller that holds a transaction has read the contract on it, and a store
     * that answers a read by id beside the transaction would be asked a query
     * the database may refuse while the transaction is open.
     */
    async terminateAsRead(
        contract: SubscriptionContractRecord,
        data: TerminateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        this.assertEndOf(contract, data);
        return this.endAsRead(contract, data, tx);
    }

    /**
     * Ends `contract` as it begins, `terminated`: in force on no day
     * (`neverInForce`), as the register, the dossier and every list of what
     * ran show it. For a successor that begins after the subscription it was
     * written for has ended — an end at once that landed before it — which
     * took effect at no moment, and whose predecessor stays the contract the
     * subscription ended under. The one end not after a contract's start the
     * service writes: `terminate` refuses one to a caller, who names a moment
     * the contract runs to. `null` as `terminateAsRead` answers it.
     */
    async endAsItBegins(
        contract: SubscriptionContractRecord,
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        if (contract.tenantId !== tenantId) throw contractNotFound(contract.id);
        assertOpen(contract);
        return this.endAsRead(
            contract,
            { tenantId, effectiveUntil: contract.effectiveFrom, status: 'terminated' },
            tx,
        );
    }

    /** Writes the end of `contract` as read; `null` where it is over meanwhile. */
    private endAsRead(
        contract: SubscriptionContractRecord,
        data: TerminateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return answeringRefusals(async () => {
            try {
                return await this.repo.terminate(contract.id, data, tx);
            } catch (error) {
                if (isClosedMeanwhile(error)) return null;
                throw error;
            }
        });
    }

    /**
     * The contract of the tenant that has to end with a subscription ending at
     * `endsAt`: the one in force then, or — where a successor took that one's
     * place at a later moment — the successor, which began after the end and
     * runs on. Null where neither is. A contract that begins later and
     * replaced none in force at the end is left alone. On `tx` where the caller
     * holds one.
     */
    async toEndAt(
        tenantId: string,
        endsAt: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return inForceOrSucceededSince(this.repo, tenantId, endsAt, tx);
    }

    /**
     * Writes `data`, as handed over, in place of the contract of `tenantId` in
     * force at `terminateAt`. Refused with `SUBSCRIPTION_CONTRACT_CHANGED`,
     * nothing written, where that contract moved between this method's read of
     * it and its write. It does not try again by itself: what `data` states was
     * composed by the caller, who knows whether it still holds beside the
     * contract another writer put in force.
     */
    async replaceActiveContract(
        tenantId: string,
        data: CreateSubscriptionContractData,
        terminateAt: Date,
    ): Promise<{ previous: SubscriptionContractRecord | null; next: SubscriptionContractRecord }> {
        const previous = await this.repo.findActiveByTenantId(tenantId, terminateAt);
        const next = await this.writeSuccessor(
            previous,
            { ...data, tenantId, effectiveFrom: data.effectiveFrom ?? terminateAt },
            terminateAt,
        );
        if (!next) throw contractChanged(tenantId);
        return { previous, next };
    }

    /**
     * Writes `next` as the successor of `previous`, which ends at `at` as
     * `superseded` — both on one transaction where the installation binds a
     * runner, and only while `previous` is still as the caller read it. `null`,
     * with nothing written, where it moved in between: another successor took
     * its place, or a cancellation capped it. The caller reads again and
     * decides afresh, because what it composed was measured against a contract
     * that is no longer the one in force.
     *
     * With no contract to replace, it writes only where no contract of the
     * tenant runs from `at` on. Finding none in force at `at` is not the same
     * as finding none: another writer whose moment came a little later may
     * have superseded the contract and written its successor from that later
     * moment, and an open-ended successor from `at` would then run beside it.
     * That check sees the other writer's successor only where its two writes
     * land together, which takes the transaction runner; without one it can
     * look between them and find nothing.
     *
     * Everything that can refuse `next` is asked before either write, so a
     * refusal never lands after the contract it replaces has ended — on the
     * write's own transaction, from the same read of the subscriber the
     * successor copies. A discount line counts as often as its rhythm falls due
     * (`asHandedOver`).
     *
     * With `tx`, both are written on the caller's transaction and none is
     * opened here, so the change the contract records and the contract land
     * together or not at all. Answered `null` or refused, the caller rolls it
     * back with what it wrote beside them.
     */
    async writeSuccessor(
        previous: SubscriptionContractRecord | null,
        handedOver: CreateSubscriptionContractData,
        at: Date,
        options: SuccessorOptions = {},
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        const next = asHandedOver(handedOver, options);
        this.assertCreateData(next);
        if (previous && previous.tenantId !== next.tenantId) {
            throw new Error(
                `A successor for tenant '${next.tenantId}' cannot replace contract '${previous.id}', ` +
                    `which belongs to tenant '${previous.tenantId}'.`,
            );
        }
        if (previous) {
            const mayHaveEnded = options.alsoOfOneEnded && previous.status === 'terminated';
            if (!mayHaveEnded) assertOpen(previous);
            assertEndsAfterItsStart(previous, at);
        }
        const write = (on?: TransactionContext) => this.succeed(previous, next, at, options, on);
        if (tx !== undefined) return write(tx);
        return this.transactions ? this.transactions.run(write) : write();
    }

    /**
     * Writes `next` in place of `contract`, which has not begun, from the
     * contract's own start: `contract` ends as it begins, `superseded`, in
     * force on no day (`neverInForce`), and the subscriber is under `next`
     * from the first day of what they agreed to. For a change of what runs
     * beside a contract concluded ahead of its start, on the caller's
     * transaction `tx`, so the change and its contract land together or not at
     * all. `options` say where its parties and its agreement come from, and its
     * discount lines count, as for `writeSuccessor`.
     *
     * Refused with `SUBSCRIPTION_CONTRACT_CHANGED` where `contract` moved since
     * it was read, or began meanwhile: what ran for a day is what was charged
     * for that day, and is succeeded from now by `writeSuccessor` instead.
     */
    async replaceBeforeItBegins(
        contract: SubscriptionContractRecord,
        handedOver: CreateSubscriptionContractData,
        tx: TransactionContext,
        options: Pick<SuccessorOptions, 'keepParties' | 'agreement'> = {},
    ): Promise<SubscriptionContractRecord> {
        const next = asHandedOver(handedOver, options);
        const at = contract.effectiveFrom;
        this.assertCreateData(next);
        assertStartsWith(contract, next);
        assertOpen(contract);
        const written =
            at > new Date() ? await this.succeed(contract, next, at, options, tx) : null;
        if (!written) throw contractChanged(contract.tenantId);
        return written;
    }

    /**
     * Writes `next` in place of `contract` from the contract's own start, though
     * that has passed: `contract` ends as it begins, in force on no day
     * (`neverInForce`), the subscriber is sent the confirmation of `next` alone,
     * and what was charged under it counts under `next`. For the contract of an
     * activation, which another writer wrote before the activation had all of it.
     * `null` where `contract` moved since it was read.
     */
    async replaceFromItsStart(
        contract: SubscriptionContractRecord,
        handedOver: CreateSubscriptionContractData,
        options: Pick<SuccessorOptions, 'agreement'> = {},
    ): Promise<SubscriptionContractRecord | null> {
        const next = asHandedOver(handedOver, options);
        this.assertCreateData(next);
        assertStartsWith(contract, next);
        assertOpen(contract);
        const write = (tx?: TransactionContext) =>
            this.succeed(contract, next, contract.effectiveFrom, options, tx);
        return this.transactions ? this.transactions.run(write) : write();
    }

    /**
     * Writes `next` on `tx`, the transaction a trial converts into a paid
     * subscription on: the tenant's first contract, or in place of `previous`,
     * which ends as `next` begins. That may be the start of `previous` itself,
     * also where it has passed: nothing is charged out of a trial, so it was in
     * force for nobody (`neverInForce`). The caller has claimed the trial on
     * `tx` before, which is what makes that true.
     *
     * Refused with `SUBSCRIPTION_CONTRACT_CHANGED` where `previous` moved since
     * it was read, or a contract runs that `next` would stand beside. Its
     * discount lines count as for `writeSuccessor`.
     */
    async writeForAConversion(
        previous: SubscriptionContractRecord | null,
        handedOver: CreateSubscriptionContractData,
        tx: TransactionContext,
        options: Pick<SuccessorOptions, 'agreement'> = {},
    ): Promise<SubscriptionContractRecord> {
        const next = asHandedOver(handedOver, options);
        const at = next.effectiveFrom;
        this.assertCreateData(next);
        if (previous) {
            if (previous.tenantId !== next.tenantId || at < previous.effectiveFrom) {
                throw new Error(
                    `Contract '${previous.id}' is replaced at a conversion by one of the same ` +
                        'tenant only, and from its own start at the earliest.',
                );
            }
            assertOpen(previous);
        }
        const written = await this.succeed(previous, next, at, options, tx);
        if (!written) throw contractChanged(next.tenantId);
        return written;
    }

    /**
     * Ends `previous` at `at` and writes `next` in its place, on `tx` where one
     * is given; `null`, with nothing written, where `previous` moved since it
     * was read. What can refuse `next` is asked before either write.
     */
    private async succeed(
        previous: SubscriptionContractRecord | null,
        next: CreateSubscriptionContractData,
        at: Date,
        options: SuccessorOptions,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        const kept = options.keepParties && previous ? previous : null;
        const agreement = successorAgreement(
            previous,
            next,
            options.agreement,
            this.agreementNow(next),
        );
        const { parties, decided } = kept
            ? {
                  parties: partiesOf(kept),
                  decided: await this.decidedTaxFor(next, { subscriberId: kept.subscriberId }, tx),
              }
            : await this.partyAndTaxFor(next, tx);
        const wasEnded = previous?.status === 'terminated';
        if (wasEnded && (await this.runsFrom(next.tenantId, at, tx))) return null;
        if (previous) {
            const end: SupersedeSubscriptionContractData = {
                tenantId: next.tenantId,
                at,
                readEffectiveUntil: previous.effectiveUntil,
            };
            if (wasEnded) end.readStatus = 'terminated';
            // Replaced before it began, it binds nobody on any day: the
            // subscriber is sent the confirmation of `next` alone.
            if (at <= previous.effectiveFrom) end.confirmationDue = false;
            const superseded = await this.repo.supersede(previous.id, end, tx);
            if (!superseded) return null;
        } else if (options.onlyAsSuccessor) {
            throw contractNoneToSucceed(next.tenantId, at);
        } else if (await this.runsFrom(next.tenantId, at, tx)) {
            return null;
        }
        const data: NewSubscriptionContractData = {
            ...this.cloneCreateData(next),
            parties,
            ...taxTreatmentOf(decided),
            ...agreement,
        };
        if (kept) data.partiesMigrated = kept.partiesMigrated;
        return this.repo.create(data, tx);
    }

    /** Whether a contract of the tenant is in force at `at` or begins after it. */
    private async runsFrom(tenantId: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        return (await this.runningFrom(tenantId, at, tx)) !== null;
    }

    /**
     * A contract of the tenant in force at `at` or beginning after it — the
     * earliest — or null where none is: what a first contract from `at` would
     * run beside. Read on `tx` where given, by a statement of its own: under
     * `READ COMMITTED`, which the shipped transaction runners leave a
     * transaction in, it sees a contract another transaction committed since
     * `tx` began.
     */
    async runningFrom(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return earliestRunningFrom(await this.repo.list({ tenantId }, tx), at);
    }

    createDataFromOffer(
        offer: CheckoutOfferRow,
        options: CreateContractFromOfferOptions,
        rate?: number,
        beside: readonly PricedContractLineItem[] = [],
    ): CreateSubscriptionContractData {
        if (offer.status !== 'consumed') {
            throw new ConflictException({
                code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_NOT_CONSUMED,
                message: `CheckoutOffer '${offer.id}' must be consumed before the contract is created`,
                params: { offerId: offer.id, status: offer.status },
            });
        }
        return this.dataFromOffer(offer, options, rate, beside);
    }

    /**
     * The contract an offer becomes, checked the way `create` checks it, before
     * anything is written. Unlike `createDataFromOffer` it takes an offer that
     * is still open: concluding an offer refuses a contract it could not create
     * before the offer is consumed, rather than after.
     *
     * `beside` are the lines of the add-ons the tenant has running that the
     * offer neither names nor holds: they run on under this contract, so it
     * names them after the offer's own lines and counts them in its totals.
     */
    prepareFromOffer(
        offer: CheckoutOfferRow,
        options: CreateContractFromOfferOptions,
        rate?: number,
        beside: readonly PricedContractLineItem[] = [],
    ): CreateSubscriptionContractData {
        const data = this.dataFromOffer(offer, options, rate, beside);
        this.assertCreateData(data);
        return data;
    }

    /**
     * `rate` is the one decided for the subscriber who concludes; without it the
     * offer's own rate stands, as for an installation without a tax adapter.
     */
    private dataFromOffer(
        offer: CheckoutOfferRow,
        options: CreateContractFromOfferOptions,
        rate = offer.priceBreakdown.vatRate,
        beside: readonly PricedContractLineItem[] = [],
    ): CreateSubscriptionContractData {
        const money = offerMoneyAtRate(offer, rate);
        const lineItems = this.lineItemsFromOffer(offer, money, beside);
        const offered = priceSnapshotOf(money.priceBreakdown);
        return {
            tenantId: options.tenantId,
            status: options.status ?? 'active',
            effectiveFrom: options.effectiveFrom,
            effectiveUntil: options.effectiveUntil ?? null,
            originalOfferId: offer.id,
            originalPlanVersionId: offer.planVersionId,
            originalBundleVersionIds: [...(offer.bundleVersionIds ?? [])],
            entitlementSnapshot: options.entitlementSnapshot ?? null,
            priceSnapshot: withLinesBeside(
                offered,
                lineItems.slice(lineItems.length - beside.length),
            ),
            promotionSnapshots: [...(offer.promotionSnapshots ?? [])],
            promoCodeSnapshots: money.promoCodeSnapshot ? [money.promoCodeSnapshot] : [],
            termsSnapshot: options.termsSnapshot ?? null,
            lineItems,
        };
    }

    async createFromOffer(
        offer: CheckoutOfferRow,
        options: CreateContractFromOfferOptions,
    ): Promise<SubscriptionContractRecord> {
        const rate = await this.contractTaxRateFor(
            { tenantId: options.tenantId },
            contractTaxPeriod(
                {
                    effectiveFrom: options.effectiveFrom,
                    effectiveUntil: options.effectiveUntil ?? null,
                    billingCycle: offer.billingCycle,
                },
                this.installationZone,
            ),
        );
        return this.create(this.createDataFromOffer(offer, options, rate));
    }

    private lineItemsFromOffer(
        offer: CheckoutOfferRow,
        money: OfferMoney,
        beside: readonly PricedContractLineItem[],
    ): NewContractLineItemData[] {
        const source = offer.lineItems ?? [];
        if (source.length === 0) {
            throw new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.CHECKOUT_OFFER_LINE_ITEMS_REQUIRED,
                message:
                    'A checkout offer can yield only one contract, and only once its line items are frozen.',
            });
        }
        const lines = appendImplicitDiscountLineItem({
            billingCycle: offer.billingCycle,
            priceBreakdown: money.priceBreakdown,
            lineItems: source,
            promotionSnapshots: offer.promotionSnapshots ?? [],
            promoCodeSnapshot: money.promoCodeSnapshot,
        })
            .map((item) => this.offerLineItemToContractLineItem(item))
            .concat(beside);
        // From the offer's breakdown rather than today's catalogue: the offer
        // froze the currency and the net at the moment it was made. The rate is
        // the offer's, or where a tax adapter decides, the one decided for the
        // subscriber who concludes.
        return recordContractLinesMoney(lines, {
            currency: money.priceBreakdown.currency,
            taxRate: money.priceBreakdown.vatRate,
        });
    }

    private offerLineItemToContractLineItem(item: CheckoutOfferLineItem): PricedContractLineItem {
        return {
            kind: item.kind,
            sourceKey: item.sourceKey,
            sourceVersionId: item.sourceVersionId ?? null,
            titleSnapshot: item.titleSnapshot,
            descriptionSnapshot: item.descriptionSnapshot ?? null,
            quantity: item.quantity,
            unit: item.unit ?? null,
            priceNet: item.priceNet,
            billingCycle: item.billingCycle,
            minimumTermUntil: this.parseOptionalDate(
                item.minimumTermUntil,
                'lineItems.minimumTermUntil',
            ),
            featuresSnapshot: [...(item.featuresSnapshot ?? [])],
            quotaEffectsSnapshot: { ...item.quotaEffectsSnapshot },
            metadata: item.metadata ?? null,
        };
    }

    private parseOptionalDate(value: string | Date | null | undefined, field: string): Date | null {
        if (value === null || value === undefined) return null;
        const date = value instanceof Date ? new Date(value) : new Date(value);
        if (Number.isNaN(date.getTime())) {
            throw new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_INVALID_DATE,
                message: `${field} must be a valid date.`,
                params: { field },
            });
        }
        return date;
    }

    private assertCreateData(data: CreateSubscriptionContractData): void {
        if (data.lineItems.length === 0) {
            throw new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_LINE_ITEMS_REQUIRED,
                message: 'A subscription contract requires at least one line item.',
            });
        }
        assertContractWindow(data.effectiveFrom, data.effectiveUntil ?? null);
        assertOnePlanLine(data.lineItems);
        // Every tax rate is a percentage, the contract's and each line's. This is
        // the one door every contract goes through — frozen from the catalogue,
        // concluded from an offer, or handed over by a caller — so the rule is
        // held here rather than on each way in.
        assertTaxRatePercent('priceSnapshot.vatRate', data.priceSnapshot.vatRate);
        data.lineItems.forEach((item, index) =>
            assertTaxRatePercent(`lineItems[${index}].taxRate`, item.taxRate),
        );
        // The tax a line records has to close the gap between its own net and
        // gross. Both platform paths compute it that way, so this only ever
        // catches a caller supplying its own line items — but a contract is
        // append-only, so a line that disagrees with itself is a wrong number
        // nobody can correct afterwards, and the field says in as many words
        // that it cannot happen. An exact comparison rather than a tolerance:
        // both amounts are already held to two places, so the gap between them
        // is not an approximation of anything.
        // And in the currency the contract was priced in. An installation sells
        // in one currency, so a line in another is not a mixed-currency
        // contract — it is a contract whose header and lines disagree, and the
        // invoice projection would state one in its total and the other on
        // every line. Append-only, so neither can be corrected afterwards.
        const foreign = data.lineItems.find(
            (item) => item.currency !== data.priceSnapshot.currency,
        );
        if (foreign) {
            throw new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH,
                message: 'A line item must be booked in the currency its contract was priced in.',
                params: {
                    sourceKey: foreign.sourceKey,
                    currency: foreign.currency,
                    expected: data.priceSnapshot.currency,
                },
            });
        }
        const contradictory = data.lineItems.find(
            (item) => sumToCents(item.priceGross, -item.priceNet) !== roundToCents(item.taxAmount),
        );
        if (contradictory) {
            throw new UnprocessableEntityException({
                code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH,
                message: "A line item's taxAmount must be exactly priceGross minus priceNet.",
                params: {
                    sourceKey: contradictory.sourceKey,
                    taxAmount: contradictory.taxAmount,
                    expected: sumToCents(contradictory.priceGross, -contradictory.priceNet),
                },
            });
        }
        // And the lines together have to be the contract: its totals are what
        // is charged, its lines are what an invoice itemises, and a document
        // whose lines come to a cent more or less than its total is one an
        // auditor cannot reconcile. Both platform paths share the tax out so
        // they always add up; a caller building its own lines does it with
        // `recordContractLinesMoney` and `contractTotalsOf`.
        assertLinesAddUp(data.lineItems, data.priceSnapshot);
        assertNoNegativeDiscount(data);
    }

    /** Refuses an end of `contract` by another tenant, or one it cannot take. */
    private assertEndOf(
        contract: SubscriptionContractRecord,
        data: TerminateSubscriptionContractData,
    ): void {
        if (contract.tenantId !== data.tenantId) throw contractNotFound(contract.id);
        this.assertTerminable(contract, data);
    }

    private assertTerminable(
        existing: SubscriptionContractRecord,
        data: ContractTermination,
    ): void {
        assertOpen(existing);
        assertEndsAfterItsStart(existing, data.effectiveUntil);
    }

    private cloneCreateData(data: CreateSubscriptionContractData): CreateSubscriptionContractData {
        return {
            ...data,
            originalBundleVersionIds: [...(data.originalBundleVersionIds ?? [])],
            promotionSnapshots: [...(data.promotionSnapshots ?? [])],
            promoCodeSnapshots: [...(data.promoCodeSnapshots ?? [])],
            termsSnapshot: data.termsSnapshot ? { ...data.termsSnapshot } : null,
            lineItems: data.lineItems.map((item) => this.cloneLineItemData(item)),
        };
    }

    private cloneLineItemData(item: NewContractLineItemData): NewContractLineItemData {
        return {
            ...item,
            featuresSnapshot: [...item.featuresSnapshot],
            quotaEffectsSnapshot: { ...item.quotaEffectsSnapshot },
            metadata: item.metadata ? { ...item.metadata } : null,
        };
    }
}

export function contractLineItemToInvoiceLineItem(
    item: ContractLineItemRecord,
): InvoiceLineItemSnapshot {
    return {
        sourceContractLineItemId: item.id,
        sourceKey: item.sourceKey,
        sourceVersionId: item.sourceVersionId,
        kind: item.kind,
        title: item.titleSnapshot,
        description: item.descriptionSnapshot,
        quantity: item.quantity,
        unit: item.unit,
        priceNet: item.priceNet,
        priceGross: item.priceGross,
        billingCycle: item.billingCycle,
        currency: item.currency,
        taxRate: item.taxRate,
        taxAmount: item.taxAmount,
        minimumTermUntil: item.minimumTermUntil,
        metadata: item.metadata,
    };
}

export function subscriptionContractToInvoiceSnapshot(
    contract: SubscriptionContractRecord,
): SubscriptionContractInvoiceSnapshot {
    return {
        contractId: contract.id,
        tenantId: contract.tenantId,
        originalOfferId: contract.originalOfferId,
        currency: contract.priceSnapshot.currency,
        billingCycle: contract.priceSnapshot.billingCycle,
        effectiveFrom: contract.effectiveFrom,
        effectiveUntil: contract.effectiveUntil,
        subtotalNet: contract.priceSnapshot.subtotalNet,
        discountNet: contract.priceSnapshot.discountNet,
        totalNet: contract.priceSnapshot.totalNet,
        vatRate: contract.priceSnapshot.vatRate,
        totalGross: contract.priceSnapshot.totalGross,
        lineItems: sortContractLineItemsForInvoice(contract.lineItems).map(
            contractLineItemToInvoiceLineItem,
        ),
    };
}

export function sortContractLineItemsForInvoice(
    lineItems: readonly ContractLineItemRecord[],
): ContractLineItemRecord[] {
    return [...lineItems].sort(
        (a, b) =>
            lineItemKindPriority(a.kind) - lineItemKindPriority(b.kind) ||
            a.createdAt.getTime() - b.createdAt.getTime() ||
            a.id.localeCompare(b.id),
    );
}

function lineItemKindPriority(kind: ContractLineItemRecord['kind']): number {
    switch (kind) {
        case 'plan':
            return 10;
        case 'bundle':
            return 20;
        case 'discount':
            return 90;
    }
}

function contractAlreadyClosed(contractId: string, status: unknown): ConflictException {
    return new ConflictException({
        ...codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED, { contractId }),
        params: { contractId, status },
    });
}

/** `status` is the store's: the contract was superseded after it was read. */
function contractReplacedSinceRead(
    contract: SubscriptionContractRecord,
    status: unknown,
): ConflictException {
    return new ConflictException(
        codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED, {
            tenantId: contract.tenantId,
            contractId: contract.id,
            status,
        }),
    );
}

/** Refuses an end of a contract already over. */
function assertOpen(contract: SubscriptionContractRecord): void {
    if (contract.status === 'terminated' || contract.status === 'superseded') {
        throw contractAlreadyClosed(contract.id, contract.status);
    }
}

/** Refuses an end of `contract` at `endsAt` that leaves it no moment in force. */
function assertEndsAfterItsStart(contract: SubscriptionContractRecord, endsAt: Date): void {
    if (endsAt > contract.effectiveFrom) return;
    throw new UnprocessableEntityException({
        code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START,
        message: 'effectiveUntil must be after the effectiveFrom of the contract.',
    });
}

/** Refuses to replace `contract` from its own start by one of another tenant or another start. */
function assertStartsWith(
    contract: SubscriptionContractRecord,
    next: CreateSubscriptionContractData,
): void {
    const isOfTheTenant = next.tenantId === contract.tenantId;
    if (isOfTheTenant && next.effectiveFrom.getTime() === contract.effectiveFrom.getTime()) return;
    throw new Error(
        `Contract '${contract.id}' is replaced from its own start by one of the same tenant and ` +
            'the same start only.',
    );
}

/** Whether the store refused an end because the contract is over since it was read. */
function isClosedMeanwhile(error: unknown): boolean {
    return (
        isPersistenceRefusal(error) &&
        error.code === CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED
    );
}

/** A contract that does not exist, or is not the caller's: the same answer for both. */
function contractNotFound(contractId: string): NotFoundException {
    return new NotFoundException(
        codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NOT_FOUND, { contractId }),
    );
}

/** The price snapshot a contract records, from an offer's breakdown at the rate concluded. */
function priceSnapshotOf(
    breakdown: CheckoutOfferPriceBreakdown,
): SubscriptionContractPriceSnapshot {
    return {
        currency: breakdown.currency,
        billingCycle: breakdown.billingCycle,
        subtotalNet: breakdown.regularNet,
        discountNet: Math.max(0, sumToCents(breakdown.regularNet, -breakdown.effectiveNet)),
        totalNet: breakdown.effectiveNet,
        vatRate: breakdown.vatRate,
        totalGross: breakdown.effectiveGross,
    };
}

/**
 * The offer's totals with the lines `beside` it added, each counted as often
 * as it falls due in one period of the offer's rhythm.
 */
function withLinesBeside(
    offered: SubscriptionContractPriceSnapshot,
    beside: readonly NewContractLineItemData[],
): SubscriptionContractPriceSnapshot {
    if (beside.length === 0) return offered;
    const added = contractTotalsOf(beside, offered.billingCycle);
    return {
        ...offered,
        subtotalNet: sumToCents(offered.subtotalNet, added.subtotalNet),
        totalNet: sumToCents(offered.totalNet, added.totalNet),
        totalGross: sumToCents(offered.totalGross, added.totalGross),
    };
}

/** The first period a contract's data covers, in `timeZone`, for the tax adapter to decide over. */
function contractTaxPeriodOf(data: CreateSubscriptionContractData, timeZone: string): TaxPeriod {
    return contractTaxPeriod(
        {
            effectiveFrom: data.effectiveFrom,
            effectiveUntil: data.effectiveUntil ?? null,
            billingCycle: data.priceSnapshot.billingCycle,
        },
        timeZone,
    );
}

/** The treatment a decided tax records with the contract; nothing where none was decided. */
function taxTreatmentOf(decided: AppliedTax | null): { taxTreatment?: TaxTreatment } {
    return decided?.treatment ? { taxTreatment: decided.treatment } : {};
}
