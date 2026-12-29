// A tenant whose subscription ended comes back before its deletion day, and a
// pilot whose deletion the platform holds on it as well (`SC-CANC-039`): its
// administrator takes out a new subscription on the same row, at the
// catalogue's current terms — the version on sale, which its preview showed,
// from the moment of the return, without a trial, an add-on or a code — and the
// new subscription lifts the end, its deletion day and the read-only state that
// end put the tenant in. Another reason that holds the tenant stays: an invoice
// still unpaid keeps it read-only until it is paid.
//
// Whether the tenant can come back is decided by `subscriptionReturnRefusal`,
// asked twice: before anything is written, and again in the transaction that
// writes the return, once it locked the reason the end put the tenant in. A
// deletion begins on the strength of the same reason and locks it first too,
// so of a return and a deletion that begins beside it exactly one acts: a
// return that waited finds the tenant being deleted and is refused, and a
// deletion that waited finds the reason lifted and begins nothing. A path
// that concludes the new subscription itself, a checkout offer among them,
// takes the tenant back in its own transaction (`takeBackWithin`), under the
// same lock and the same rule.
//
// Whether the subscription is a pilot is the application's to say, and the
// platform holds no lock on it. It is read before the end and again, on the
// transaction, under the lock: a deletion begins there too, so a pilot that
// came to be none by then has the day that applies to everybody. Where the
// application does not answer, or not for the subscription that ended, it is
// not known, which opens no way back from the day on and takes none away
// before it.
//
// While the platform holds the deletion no day is named, since none will come,
// and what a page confirms is compared with what it showed, that it showed no
// day included (`TENANT_RETURN_DELETION_DAY_CHANGED`): a page that named no
// day is not taken at its word once one applies again.
//
// A contract of the tenant that still runs refuses the return in one of two
// ways, told apart by the order of the reads. A conclusion beside this one
// writes its contract and lifts the end in one transaction; so where the
// contract is read first and the end still stands when it is read after, the
// contract is nobody's conclusion under way. It is the ended subscription's,
// recorded without an end, or one written beside the end, and runs until the
// operator ends it (`TENANT_RETURN_CONTRACT_STILL_RUNNING`): the preview, the
// tenant's view and the access check say so before anybody confirms. A
// contract found only after that check came to run meanwhile, and looking
// again helps (`SUBSCRIPTION_CONTRACT_CHANGED`). It is looked for once more on
// the transaction, right before the return writes its own: the subscription is
// written by then, and whatever writes a contract under the lock on it has
// committed or waits.
//
// The subscription, its contract, the lift of the end and its reason and the
// charge of the first period are one transaction: where any of them fails, none
// of them is written. What can refuse the plan is asked first, as a plan change
// to it is refused — a rhythm it is not sold in, usage today it would not hold
// (`PlanChangePreviewService.blockersOfStartingAgain`); what can refuse the
// contract — the subscriber, the tax — while it is composed. Both before the
// transaction.
//
// The catalogue's terms are all a return runs on: the subscription's special
// terms — a pilot, limits and a price of the operator's own — end with it,
// and the audit names those that did. The operator grants them again where he
// wants to.
//
// A return books no add-on, and finds none of the subscription that ended
// running: those ended with it, before its end was recorded
// (`bookings-end-with-their-subscription.ts`).

import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    type HttpException,
    type OnModuleInit,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    TENANT_ACCESS_ERROR_CODES,
    installationZoneOf,
    openEndedHoldOf,
    platformHoldsDeletionOf,
    subscriptionReturnRefusal,
    withDays,
    type AdminActor,
    type AuditActor,
    type BillingCycle,
    type CalendarDay,
    type CreateSubscriptionContractData,
    type OpenPeriodsView,
    type OpenPeriodsWithDays,
    type PlanCatalogSettings,
    type PlanRepository,
    type QuotedTaxView,
    type SelfServiceBlockedPlans,
    type SubscriptionContractPriceSnapshot,
    type SubscriptionContractRecord,
    type SubscriptionEnd,
    type SubscriptionEndPort,
    type SubscriptionReturnRefusal,
    type SubscriptionSpecialTerm,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantAccessErrorCode,
    type TenantAccessHold,
    type TenantAccessHoldPort,
    type TenantSubscriptionWritePort,
    type TransactionContext,
    type TransactionRunner,
    type WithDays,
} from '@saasicat/core';

import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { actorTagOf } from '../core/web-audit.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { PaymentGatewayRegistry } from '../payments/payment-gateway-registry.js';
import { SubscriberPaymentMethodService } from '../payments/subscriber-payment-method.service.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { agreementNamed } from '../subscription-contract/contract-agreement.js';
import {
    SubscriptionContractService,
    contractChanged,
} from '../subscription-contract/subscription-contract.service.js';
import { heldBackRefusal } from '../tenant-access/held-back-refusal.js';
import {
    TenantAccessService,
    type SubscriptionReturnSource,
} from '../tenant-access/tenant-access.service.js';
import { TENANT_ACCESS_HOLDS_TOKEN } from '../tenant-access/tenant-access.tokens.js';
import { initialPeriodWindow } from './billing-period.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { recordChargesBefore } from './charges/record-charges-before.js';
import {
    SubscriberChargeService,
    type ChargesOfAnOpening,
    type SubscriptionOpening,
} from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { failureCodeOf } from './deletion/failure-code.js';
import { ownSubscriptionIsPilot } from './deletion/pilots-among-ends.js';
import {
    PlanChangePreviewService,
    type PlanChangePreviewIssue,
} from './plan-change-preview.service.js';
import {
    makesWhatItStandsOn,
    writesTheContractDue,
    type WhatItStandsOn,
} from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { findPlan } from './plan-helpers.js';
import type { ProrationDto } from './proration.js';
import { blockersBehindADueChange } from './refusal-of-a-due-change.js';
import {
    refusalBesideAChargedPeriod,
    refusedBesideAChargedPeriod,
    type ChargedPeriodRefusal,
    type PlanInARhythm,
} from './return-beside-a-charged-period.js';
import { dueChangeOf } from './scheduled-change.js';
import { SELF_SERVICE_BLOCKED_PLANS_TOKEN } from './self-service-policy.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import {
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_RETURN_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { versionOnSale } from './version-on-sale.js';
import { assertNamesTheVersionShown } from './version-shown.js';

/** What the audit log names a return under. */
const AUDITED_ACTION = 'SUBSCRIPTION_RETURNED';

/**
 * Who a return through a checkout offer is audited as: no person, since a
 * conclusion carries none, and the audit log's one actor without a person is
 * the platform's.
 */
const THROUGH_AN_OFFER = platformJobActor('checkout-offer');

/** The plan and the rhythm a tenant comes back on, and the version and deletion day its page showed. */
export interface SubscriptionReturnChoice {
    readonly plan: string;
    readonly billingCycle: BillingCycle;
    /**
     * The version the preview showed, its `planVersionId`: the return binds it
     * only while it is still the one on sale (`PLAN_CHANGE_QUOTE_CHANGED`), and
     * has to be told it wherever it binds one (`PLAN_CHANGE_VERSION_NOT_NAMED`).
     */
    readonly planVersionId?: string | null;
    /**
     * What the page showed of the deletion day, the preview's `deletesOn`: the
     * day, or null where it showed none because the platform holds the
     * deletion. The tenant is taken back only while the same is told
     * (`TENANT_RETURN_DELETION_DAY_CHANGED`). Left out, nothing is compared.
     */
    readonly expectedDeletesOn?: CalendarDay | null;
    /**
     * What the page showed is due, the preview's `dueNet`, or null where it
     * showed none. The subscription is taken out only while its first invoice
     * asks the same (`TENANT_RETURN_DUE_CHANGED`), and while no change of plan
     * made first alters what the preview named in `openPeriods`
     * (`TENANT_RETURN_PLAN_CHANGE_MADE`). Left out, nothing is compared.
     */
    readonly expectedDueNet?: number | null;
}

/** The subscription a tenant comes back on. */
export interface SubscriptionReturned {
    readonly plan: string;
    readonly billingCycle: BillingCycle;
    /** The version on sale it is bound to; null where the write binds no version. */
    readonly planVersionId: string | null;
    /** Its first period, from the moment of the return, which the journal charges first. */
    readonly periodStart: Date;
    readonly periodEnd: Date;
}

/** What a tenant that can come back is shown before it does. */
export interface SubscriptionReturnTerms
    extends SubscriptionReturned, Pick<QuotedTaxView, 'dueGross'> {
    readonly refusal: null;
    /** The deletion day the return lifts; null while the platform holds the deletion, and none will come. */
    readonly deletesOn: CalendarDay | null;
    /**
     * What stands in the way of the plan chosen: a lower plan or a shorter
     * rhythm while a period charged still runs
     * (`TENANT_RETURN_CHARGED_PERIOD_RUNS`), and what a plan change to it would
     * be told (`PLAN_CHANGE_BLOCKED`); the return is refused until it is empty.
     */
    readonly blockers: readonly PlanChangePreviewIssue[];
    /**
     * One period of the new contract, as it records it; null where the
     * installation keeps no contracts, and where a blocker stands in the way.
     */
    readonly price: SubscriptionContractPriceSnapshot | null;
    /**
     * What the first invoice asks, net: the price, less the unused rest of a
     * period charged before that the new one opens inside (`proration`). Null
     * where the installation keeps no contracts or no account, and where a
     * blocker stands in the way. `dueGross` is the same with its tax.
     */
    readonly dueNet: number | null;
    /**
     * The rest set off, and the period it is of, whose days `periodStart` and
     * `periodEnd` name; null where nothing is set off.
     */
    readonly proration: ProrationDto | null;
    /**
     * What the return moves on the contract that ended, net and signed: what a
     * feature withdrawal took off the days it no longer reduces is owed again,
     * and what was paid for an add-on past the date of a retirement whose
     * replacement includes it is credited, unless `openPeriods` has it taken
     * off. It is on that contract's own invoice, beside the first one of the
     * return, and not part of `dueNet`; the two together with `openPeriods` are
     * everything the return asks. Null where nothing is moved there. `expectedDueNet` does not compare it.
     */
    readonly earlierContractNet: number | null;
    /**
     * What the return charges first: the periods of the subscription that
     * ended which nobody has charged yet, on invoices of their own and in
     * neither amount. Null where nothing is, and where `dueNet` names none.
     * Until a change of plan that was due before the end is made, at the price
     * before it; the return makes that change first, and is refused where it
     * alters this. `expectedDueNet` does not compare it otherwise.
     */
    readonly openPeriods: OpenPeriodsView<Date> | null;
    /** The days of notice a cancellation of the new subscription is owed. */
    readonly cancellationNoticeDays: number;
    /** Whether a payment method has to be entered first (`TENANT_RETURN_PAYMENT_METHOD_REQUIRED`). */
    readonly paymentMethodRequired: boolean;
    /**
     * The tax its first period is charged at, as `price` is decided: the kind
     * beside the rate, which a rate of 0 does not tell. Left out where no
     * subscriber service is wired, as without contracts.
     */
    readonly tax?: QuotedTaxView['tax'];
}

/** The checkout offer whose conclusion took a tenant back, as the audit names it. */
export interface ReturnThroughOffer {
    readonly offerId: string;
    /** The contract the offer was concluded into. */
    readonly contractId: string;
    readonly plan: string;
    readonly billingCycle: BillingCycle;
    readonly planVersionId: string | null;
}

/** What the audit of a return names: the end it lifted, and what the tenant came back on and how. */
type ReturnAudited = {
    readonly endedAt: string;
    readonly deletesOn: CalendarDay;
} & (
    | (Pick<SubscriptionReturned, 'plan' | 'billingCycle' | 'planVersionId'> & {
          readonly endedSpecialTerms: readonly SubscriptionSpecialTerm[];
      })
    | (ReturnThroughOffer & { readonly via: 'checkout-offer' })
);

/**
 * Why a tenant cannot come back, and the deletion day of the end that stands:
 * null where none does, and while the platform holds the deletion.
 */
export interface SubscriptionReturnRefused {
    readonly refusal: SubscriptionReturnRefusal;
    readonly deletesOn: CalendarDay | null;
}

export type SubscriptionReturnPreview = SubscriptionReturnTerms | SubscriptionReturnRefused;

/** The moments a return answers with, each handed out with its days in the installation's zone. */
export const SUBSCRIPTION_RETURN_MOMENTS = ['periodStart', 'periodEnd'] as const;

type SubscriptionReturnMoment = (typeof SUBSCRIPTION_RETURN_MOMENTS)[number];

/** The subscription a tenant came back on, with the days of its first period. */
export type SubscriptionReturnedWithDays = WithDays<SubscriptionReturned, SubscriptionReturnMoment>;

/** The rest set off, and the period it is of with its days. */
export type ProrationWithDays = WithDays<ProrationDto, SubscriptionReturnMoment>;

/** What a tenant is shown before it comes back, with the days of each period named. */
export type SubscriptionReturnTermsWithDays = Omit<
    WithDays<SubscriptionReturnTerms, SubscriptionReturnMoment>,
    'proration' | 'openPeriods'
> & {
    readonly proration: ProrationWithDays | null;
    readonly openPeriods: OpenPeriodsWithDays | null;
};

/** What a tenant is shown before it comes back, with its days; or why it cannot. */
export type SubscriptionReturnPreviewWithDays =
    SubscriptionReturnTermsWithDays | SubscriptionReturnRefused;

/** `preview` as the tenant is handed it, the days of its periods in `timeZone`. */
export function previewWithDays(
    preview: SubscriptionReturnPreview,
    timeZone: string,
): SubscriptionReturnPreviewWithDays {
    if (preview.refusal !== null) return preview;
    const { proration } = preview;
    return {
        ...withDays(preview, SUBSCRIPTION_RETURN_MOMENTS, timeZone),
        proration: proration && withDays(proration, SUBSCRIPTION_RETURN_MOMENTS, timeZone),
        openPeriods: openPeriodsWithDays(preview.openPeriods, timeZone),
    };
}

/** The plan a checkout offer concludes, as its tenant's account reads it. */
export interface PlanConcluded extends PlanInARhythm {
    readonly planVersionId: string | null;
}

/** What a conclusion charges and credits first of the subscription before it. */
export interface AccountBeforeAConclusion {
    readonly openPeriods: OpenPeriodsWithDays | null;
    /** Net, below zero; on invoices of the contract that ended. */
    readonly creditedNet: number | null;
}

/** What a conclusion's plan costs beside a period charged, and the rest set off against it. */
export interface PlanChargeOfAConclusion {
    readonly planNet: number;
    /** What it moves on the contract that ended, as a return's terms name it. */
    readonly earlierContractNet: number | null;
    readonly proration: ProrationWithDays | null;
}

/**
 * The first invoice would ask something else than the page showed, found once
 * the standing was locked: thrown to undo the transaction, and answered with
 * the preview as it stands once that is done (`dueChanged`).
 */
class DueChangedUnderTheLock extends Error {}

/** The tenant's open reasons, the one its end put it in, that end, and whether it was a pilot's. */
interface Standing {
    readonly holds: readonly TenantAccessHold[];
    readonly ended: TenantAccessHold | null;
    readonly end: SubscriptionEnd | null;
    /** Whether the subscription that ended is a pilot; null where that is not known, or none ended. */
    readonly isPilot: boolean | null;
    /**
     * A contract of the tenant that still runs, where a return asks for it:
     * null where none does, and for a path that concludes the new contract
     * itself.
     */
    readonly running: Pick<SubscriptionContractRecord, 'id'> | null;
}

/** An end a tenant can come back from, and the reason it put the tenant in. */
interface Returnable {
    readonly ended: TenantAccessHold;
    readonly end: SubscriptionEnd;
}

/** How each refusal is answered: as wherever the tenant asks while held back, or with a code of the return's. */
const REFUSED: Readonly<Record<SubscriptionReturnRefusal, (standing: Standing) => HttpException>> =
    {
        'deletion-begun': ({ holds }) => heldBackRefusal('deleting', holds),
        suspended: ({ holds }) => heldBackRefusal('suspended', holds),
        'not-ended': () =>
            new ConflictException(codedError(TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_NOT_ENDED)),
        'deletion-day-reached': ({ end }) =>
            new ConflictException(
                namingTheDeletionDay(
                    TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DELETION_DAY_REACHED,
                    end?.deletesOn ?? null,
                ),
            ),
        // As a tenant that has nothing to come back with is answered: why the
        // platform does not know is said to the operator, and the day is not
        // said to have come.
        'pilot-unknown': ({ holds }) => heldBackRefusal('read-only', holds),
        'contract-still-running': ({ running }) => contractStillRunning(running?.id ?? null),
    };

/** The deletion day a tenant in `standing` is told; null while the platform holds its deletion. */
function toldDayOf({ holds, end, isPilot }: Standing): CalendarDay | null {
    return end === null || platformHoldsDeletionOf(holds, isPilot) ? null : end.deletesOn;
}

/**
 * Refuses, naming what applies, where the tenant in `standing` is told another
 * deletion day than its page `shown`, a day where the page showed none, or none
 * where it showed one. A page that sent nothing is not checked.
 */
function assertStillTold(shown: CalendarDay | null | undefined, standing: Standing): void {
    const told = toldDayOf(standing);
    if (shown === undefined || shown === told) return;
    throw new ConflictException(
        namingTheDeletionDay(TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DELETION_DAY_CHANGED, told),
    );
}

/** An ended subscription whose contract still runs: nothing is contracted beside it. */
function contractStillRunning(contractId: string | null): ConflictException {
    return new ConflictException({
        code: TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_CONTRACT_STILL_RUNNING,
        // Own words: tells the operator which contract to end; the tenant reads whom to ask.
        message:
            `Contract '${String(contractId)}' still runs although the tenant's subscription ended. ` +
            'A new subscription would be contracted beside it: end that contract ' +
            '(SubscriptionContractService.terminate), and the tenant can subscribe again. ' +
            'Nothing was written.',
        params: { contractId },
    });
}

/** A refusal naming the deletion day, said to be a day, so a page writes it as it writes days. */
function namingTheDeletionDay(
    code:
        | typeof TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DELETION_DAY_REACHED
        | typeof TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DELETION_DAY_CHANGED,
    deletesOn: CalendarDay | null,
): ReturnType<typeof codedError> & { readonly dayParams: readonly string[] } {
    return { ...codedError(code, { deletesOn }), dayParams: ['deletesOn'] };
}

@Injectable()
export class SubscriptionReturnService implements SubscriptionReturnSource, OnModuleInit {
    private readonly logger = new Logger(SubscriptionReturnService.name);

    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: TenantSubscriptionWritePort,
        @Inject(SUBSCRIPTION_END_PORT_TOKEN) private readonly ends: SubscriptionEndPort,
        @Inject(SUBSCRIPTION_RETURN_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<
            PlanCatalogSettings,
            'timeZone' | 'tenantBilling' | 'terms'
        >,
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: { invalidateTenant(tenantId: string): void },
        @Inject(PlanChangePreviewService)
        private readonly planChanges: Pick<
            PlanChangePreviewService,
            'blockersOfStartingAgain' | 'startsAgainInRhythm'
        >,
        // Absent only where tenant billing is wired by hand without
        // `SaaSiCatModule`: nothing records the reason an end puts a tenant
        // in then, so no tenant has an end to come back from.
        @Optional()
        @Inject(TENANT_ACCESS_HOLDS_TOKEN)
        private readonly holds: TenantAccessHoldPort | null = null,
        // Reads the version on sale, which the return binds. Without it — a
        // catalogue given as a file — only a write that binds no version can
        // start a subscription again.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_PLANS_TOKEN)
        private readonly blockedPlans: SelfServiceBlockedPlans | null = null,
        // Both present where the installation keeps contracts: the return's
        // contract is composed by the one and written by the other, in the
        // return's transaction.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService | null = null,
        // Present where the installation takes payments: a tenant that comes
        // back where a gateway takes payment methods has one in use first.
        @Optional()
        @Inject(SubscriberPaymentMethodService)
        private readonly paymentMethods: Pick<
            SubscriberPaymentMethodService,
            'current'
        > | null = null,
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: Pick<
            PaymentGatewayRegistry,
            'forNewPaymentMethods'
        > | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // Without the administration's audit log — a minimal deploy — a
        // return is not audited.
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Absent where tenant access is wired by hand without one in scope:
        // a read-only tenant is then let through to come back by nothing.
        @Optional()
        @Inject(TenantAccessService)
        private readonly access: TenantAccessService | null = null,
        // The tax the tenant's subscriber is charged, which the preview states
        // beside the price. Provided with contracts (`contractFreeze`), and
        // without them there is no subscriber to decide it for.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Pick<
            SubscriberService,
            'quotedTaxFor' | 'grossOfOneInvoice' | 'refusalOfQuoted'
        > | null = null,
        // Makes a scheduled change that is due before the tenant comes back.
        // Bound where the installation says which changes are due.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf' | 'refusalOfDueChange'
        > | null = null,
        // Present where plan versions are retired: a move that was due before
        // the end is made before the tenant comes back.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<
            RetirementMoveService,
            'makeDueMoveOf' | 'hasDueMoveOn'
        > | null = null,
    ) {}

    onModuleInit(): void {
        this.access?.answerReturnsFrom(this);
    }

    async mayComeBack(tenantId: string, now: Date): Promise<boolean> {
        return !('refusal' in this.decide(await this.standingToReturn(tenantId, now), now));
    }

    async contractStillRuns(tenantId: string, now: Date): Promise<boolean> {
        return (await this.runningContract(tenantId, now)) !== null;
    }

    async assertMayComeBack(tenantId: string, now: Date): Promise<void> {
        const standing = await this.standingToReturn(tenantId, now);
        const returnable = this.decide(standing, now);
        if ('refusal' in returnable) throw refused(returnable.refusal, standing);
    }

    /**
     * What `tenantId` would come back on at `now` with `choice`, and what it
     * would pay, written nowhere; or why it cannot come back. What stands in
     * the way of the plan chosen is listed as a plan change's preview lists
     * it; a plan it cannot choose, and a contract that could not be written,
     * are refused as the return refuses them.
     */
    async preview(
        tenantId: string,
        choice: SubscriptionReturnChoice,
        now: Date,
    ): Promise<SubscriptionReturnPreview> {
        const standing = await this.standingToReturn(tenantId, now);
        const returnable = this.decide(standing, now);
        if ('refusal' in returnable) {
            return { refusal: returnable.refusal, deletesOn: toldDayOf(standing) };
        }
        const returned = await this.subscriptionChosen(choice, now);
        // The refusal of the subscriber the contract would meet stands beside
        // the others, named before the tenant confirms rather than refusing
        // the preview; the return itself meets it as its contract is written.
        const tax = await this.subscribers?.quotedTaxFor(
            { tenantId },
            { from: returned.periodStart, until: returned.periodEnd },
        );
        const refusal = tax ? this.subscribers?.refusalOfQuoted(tax) : null;
        const waits = await this.chargedPeriodRefusalOf(tenantId, returned, now);
        const blockers = blockersBehindADueChange(await this.dueChangeRefusal(tenantId, now), [
            ...(waits ? [waits] : []),
            ...(await this.blockersOf(tenantId, returned, now)),
            ...(refusal ? [refusal] : []),
        ]);
        const contract = blockers.length > 0 ? null : await this.contractOf(tenantId, returned);
        const due = await this.chargesOf(tenantId, returned, contract);
        return {
            refusal: null,
            deletesOn: toldDayOf(standing),
            ...returned,
            ...(tax && { tax }),
            blockers,
            price: contract?.priceSnapshot ?? null,
            dueNet: due?.dueNet ?? null,
            proration: due?.proration ?? null,
            earlierContractNet: due?.earlierContractNet ?? null,
            openPeriods: due?.openPeriods ?? null,
            // One invoice: an amount moved on an earlier contract is on that
            // contract's own, and what is charged first on its own as well.
            ...(tax &&
                this.subscribers && {
                    dueGross: due ? this.subscribers.grossOfOneInvoice(tax, due.dueNet) : null,
                }),
            cancellationNoticeDays: agreementNamed(this.settings, choice.billingCycle, now)
                .cancellationNoticeDays,
            paymentMethodRequired: await this.paymentMethodMissing(tenantId),
        };
    }

    /**
     * Takes out a new subscription for `tenantId` at `now` with `choice`, as
     * `actor`, its administrator: started again on the version on sale, its
     * contract written, and the end and the reason it put the tenant in lifted,
     * in one transaction. Refused, with nothing written, where the tenant
     * cannot come back (`subscriptionReturnRefusal`), where its page showed
     * another deletion day than it is told now, one or none
     * (`assertStillTold`), where a period charged still runs and the plan or
     * the rhythm is a lower or a shorter one
     * (`TENANT_RETURN_CHARGED_PERIOD_RUNS`), where the first invoice would ask
     * something else than the page showed (`TENANT_RETURN_DUE_CHANGED`), also
     * because the contract an activation still owes is written here first, where
     * that contract cannot be written, where the change or the move due before the
     * end, made here first, alters what is charged of the time before it
     * (`TENANT_RETURN_PLAN_CHANGE_MADE`; it stays made), where that change was
     * tried and cannot be made (`makesWhatItStandsOn`),
     * where something stands in the way of the plan as a plan change to it would
     * be refused (`PLAN_CHANGE_BLOCKED`), where
     * `choice` does not name the version on sale its preview showed, as a plan
     * change is refused (`assertNamesTheVersionShown`), where a gateway takes
     * payment methods and the subscriber has none in use, where a contract of
     * the tenant still runs or came to run meanwhile, and where the plan or its
     * contract is refused.
     */
    async takeOut(
        tenantId: string,
        choice: SubscriptionReturnChoice,
        actor: AdminActor,
        now: Date,
    ): Promise<SubscriptionReturned> {
        const standing = await this.standingToReturn(tenantId, now);
        const returnable = this.decide(standing, now);
        if ('refusal' in returnable) throw refused(returnable.refusal, standing);
        assertStillTold(choice.expectedDeletesOn, standing);
        const holds = this.holds;
        if (!holds) throw refused('not-ended', standing);
        const subscription = await this.subscriptions.findForTenant(tenantId);
        if (!subscription) throw subscriptionNotFound(tenantId);
        const endsAt = cancellationLandsAt(subscription);
        if (endsAt === null) throw refused('not-ended', standing);
        // Before anything else, since the account and what is due are read beside
        // a contract: whoever looked before it was written was shown nothing of
        // the time under it.
        const contractDue = await writesTheContractDue(
            { dueContracts: this.contractFreeze },
            tenantId,
        );
        if (typeof contractDue === 'object') throw contractDue.refusal;
        if (contractDue === 'written' && choice.expectedDueNet !== undefined) {
            throw await this.dueChanged(tenantId, choice, now);
        }
        // A change or the move of a retirement due before the end and not made
        // yet comes first: the account waits for it, and what waited is owed at
        // the price it was shown for. Where the change cannot be made the return is
        // refused, and where the move cannot, it goes on without it.
        // Whoever looked before it was made read that time at the price before.
        const due = await this.makingWhatWasDue(tenantId, subscription, now);
        if (due.altersWhatIsOpen && choice.expectedDueNet !== undefined) {
            throw await this.dueChanged(
                tenantId,
                choice,
                now,
                TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_PLAN_CHANGE_MADE,
            );
        }
        if (due.refusal) throw due.refusal;
        const returned = await this.subscriptionChosen(choice, now);
        const waits = await this.chargedPeriodRefusalOf(tenantId, returned, now);
        if (waits) throw refusedBesideAChargedPeriod(waits);
        const blockers = await this.blockersOf(tenantId, returned, now);
        if (blockers.length > 0) {
            throw new BadRequestException({
                ...codedError(BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED),
                blockers,
            });
        }
        await assertNamesTheVersionShown(
            { planKey: choice.plan, planVersionId: choice.planVersionId },
            returned.planVersionId,
            async () =>
                previewWithDays(
                    await this.preview(tenantId, choice, now),
                    installationZoneOf(this.settings),
                ),
        );
        if (await this.paymentMethodMissing(tenantId)) {
            throw new ConflictException(
                codedError(TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_PAYMENT_METHOD_REQUIRED),
            );
        }
        const contract = await this.contractOf(tenantId, returned);
        // None ran when the return was decided: this one was written meanwhile.
        if (await this.runningContract(tenantId, now)) throw contractChanged(tenantId);
        const stillDue = (tx?: TransactionContext) =>
            this.isDueAsShown(choice.expectedDueNet, tenantId, returned, contract, tx);
        if (!(await stillDue())) throw await this.dueChanged(tenantId, choice, now);
        // What the subscription that ended still owes: the return opens a
        // window of its own.
        await recordChargesBefore(this.charges, tenantId, now);
        const endedSpecialTerms = await this.transactions
            .run(async (tx) => {
                const locked = await this.lockedStanding(holds, tenantId, returnable, now, tx);
                if (locked.refusal) throw refused(locked.refusal, locked);
                assertStillTold(choice.expectedDeletesOn, locked);
                // An invoice may have been cancelled since: what is left of the
                // period it charged moves with it. From here on one waits until
                // the return is charged at what is compared below.
                await this.charges?.holdAccountOf(tenantId, tx);
                const waitsNow = await this.chargedPeriodRefusalOf(tenantId, returned, now, tx);
                if (waitsNow) throw refusedBesideAChargedPeriod(waitsNow);
                if (!(await stillDue(tx))) throw new DueChangedUnderTheLock();
                // What waited for a retirement's move, which nobody makes once
                // the subscription is on the version chosen.
                await this.charges?.recordWaitedOn(tenantId, now, tx);
                const started = await this.writes.startAgain(
                    tenantId,
                    {
                        planId: returned.plan,
                        cycle: returned.billingCycle,
                        periodStart: returned.periodStart,
                        periodEnd: returned.periodEnd,
                        timeZone: installationZoneOf(this.settings),
                        expectedCanceledEffectiveAt: endsAt,
                        planVersionId: returned.planVersionId,
                        // The version checked above, and no other: one that stops
                        // taking bookings between the check and the write leaves
                        // the row unclaimed rather than bound to what is not sold.
                        quotedVersionOnly: returned.planVersionId !== null,
                    },
                    tx,
                );
                if (!started.claimed) {
                    throw new ConflictException(
                        codedError(BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED),
                    );
                }
                if (contract && this.contracts) {
                    if (await this.runningContract(tenantId, now, tx)) {
                        throw contractChanged(tenantId);
                    }
                    await this.contracts.create(contract, tx);
                }
                await this.liftEnd(holds, returnable, now, actorTagOf(actor), tx);
                await this.charges?.recordDueChargesOn(tenantId, now, tx);
                return started.endedSpecialTerms;
            })
            .catch(async (error: unknown) => {
                if (!(error instanceof DueChangedUnderTheLock)) throw error;
                throw await this.dueChanged(tenantId, choice, now);
            });
        this.entitlements.invalidateTenant(tenantId);
        // The first invoice is charged; what a contract misses is written by a
        // run alone, and is charged there.
        await recordChargesAfter(this.charges, tenantId, 'a return', this.logger);
        await this.audited(actor, tenantId, {
            plan: returned.plan,
            billingCycle: returned.billingCycle,
            planVersionId: returned.planVersionId,
            ...endChanges(returnable.end),
            endedSpecialTerms: [...endedSpecialTerms],
        });
        return returned;
    }

    /**
     * Takes `tenantId` back in the caller's transaction `tx`, as of `at`, for
     * `by` as the audit log tags an actor: the end of its subscription and the
     * reason it put the tenant in are lifted, nothing else is written — for a
     * path that concludes the new subscription itself. Answers the end it
     * lifted, or null where none stands to lift: a tenant without an end
     * concludes as it would without this call, a suspended one included.
     * Refuses as a return is refused where an end stands and the tenant cannot
     * come back from it. Audits nothing: whoever writes the contract audits
     * the conclusion, as the platform audits the returns it concludes itself,
     * through its route and through a checkout offer. What stays either way
     * is the end, lifted, and its reason, lifted by `by`. The path starts the
     * subscription again with its cancellation dates emptied, as
     * `TenantSubscriptionWritePort.startAgain` does: one it leaves standing
     * keeps the subscription ended for the platform, and the run that records
     * the ends says so.
     */
    async takeBackWithin(
        tenantId: string,
        at: Date,
        by: string,
        tx: TransactionContext,
    ): Promise<SubscriptionEnd | null> {
        const holds = this.holds;
        if (!holds) return null;
        const returnable = await this.endToTakeBack(tenantId, at, tx);
        if (!returnable) return null;
        const locked = await this.lockedStanding(holds, tenantId, returnable, at, tx);
        if (locked.refusal === 'not-ended') return null;
        if (locked.refusal) throw refused(locked.refusal, locked);
        await this.liftEnd(holds, returnable, at, by, tx);
        return returnable.end;
    }

    /**
     * Refuses, before anything is written, what `takeBackWithin` would refuse
     * at `at`: a tenant with an end it cannot come back from. Passes a tenant
     * without an end, and one that can come back. Reads on `tx` where the
     * caller has one open already.
     */
    async assertMayBeTakenBack(tenantId: string, at: Date, tx?: TransactionContext): Promise<void> {
        await this.endToTakeBack(tenantId, at, tx);
    }

    /**
     * Makes the change and the move of a retirement that fell due before the
     * subscription of `tenantId` ended and that nothing made yet, as `takeOut`
     * does, for a path that concludes the new subscription itself. Answers
     * whether that path calls `recordWhatWaited` once nothing refuses it any
     * more, and `recordWhatAMoveHeld` on the transaction that writes it:
     * wherever the tenant has a subscription and the installation keeps an
     * account. Its last periods can be uncharged without a change that was due
     * as well, where the application's renewal had not opened them, and without
     * an end, where only its contract ran out.
     *
     * Either is made only where the subscription is over at `now`: on one
     * that runs, the contract it writes would refuse the conclusion of another.
     * Refused as `makesWhatItStandsOn` says where the change was tried and cannot
     * be made; a move made before it stands. Not within a transaction the caller
     * has open, which may hold the row they wait for.
     */
    async makeWhatWasDueBeforeTheEnd(tenantId: string, now: Date): Promise<boolean> {
        const subscription = await this.underAnAccount(tenantId);
        if (!subscription) return false;
        if (cancellationHasLanded(subscription, now)) {
            const { refusal } = await this.makesWhatWasDueOn(tenantId, subscription, now);
            if (refusal) throw refusal;
        }
        return true;
    }

    /**
     * What `recordWhatWaited` charges, on `tx`, a transaction the caller has
     * open and concludes the new subscription on: the terms it concludes by set
     * off the rest of a period, so that period is charged with them or not at
     * all. Writes nothing for a tenant without a subscription.
     *
     * A change or a move due before the end is not made here, as
     * `makeWhatWasDueBeforeTheEnd` would have, since `tx` may hold the
     * subscription it waits for. What waited for the move is charged as after one
     * nobody makes (`recordChargesBeforeOn`). What waited for the change is left
     * uncharged rather than charged at a price it replaced, and the server log
     * says so as an error: the new subscription takes the place of its window, and
     * no run finds it afterwards (`SC-CHG-051`).
     */
    async recordWhatWaitedOn(tenantId: string, now: Date, tx: TransactionContext): Promise<void> {
        const subscription = await this.underAnAccount(tenantId, tx);
        if (!subscription) return;
        const since = this.changeDueOn(subscription, now);
        await this.charges?.recordChargesBeforeOn(tenantId, since ?? now, tx);
        if (!since || !cancellationHasLanded(subscription, now)) return;
        this.logger.error(
            `Tenant ${tenantId} concludes on the caller's transaction while their change of plan ` +
                `scheduled for ${since.toISOString()} is not made. ` +
                'What the ended subscription owes from then on is not charged at the price it ' +
                'changes to, and no run makes up for it. Conclude for a tenant whose subscription ' +
                'ended without `tx`, and pass your own writes as `within`; correct the account of ' +
                'this one.',
        );
    }

    /**
     * What waited for a retirement's move of the subscription that `tenantId`
     * concludes a new one in place of, charged on `tx`, the transaction of that
     * conclusion, after `recordWhatWaited` charged the time before the move's date
     * (`SubscriberChargeService.recordWaitedOn`).
     */
    async recordWhatAMoveHeld(tenantId: string, now: Date, tx: TransactionContext): Promise<void> {
        const subscription = await this.underAnAccount(tenantId, tx);
        if (!subscription) return;
        await this.charges?.recordWaitedOn(tenantId, this.waitedUntil(subscription, now), tx);
    }

    /** The subscription of `tenantId` where the installation keeps an account of it; null otherwise. */
    private async underAnAccount(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionUsageRecord | null> {
        if (!this.charges) return null;
        return this.subscriptions.findForTenant(tenantId, tx);
    }

    private makesWhatWasDueOn(
        tenantId: string,
        subscription: SubscriptionUsageRecord,
        now: Date,
    ): Promise<WhatItStandsOn> {
        // The add-ons are over with the subscription, and no step is due on them.
        const makers = {
            dueContracts: this.contractFreeze,
            dueChanges: this.dueChanges,
            dueMoves: this.dueMoves,
            dueAddOnSteps: null,
        };
        // Gone past, a change that cannot be made would leave the time since its
        // date charged at the plan they gave up, or a year of that running on.
        return makesWhatItStandsOn(makers, tenantId, subscription, now);
    }

    /** The date of the change scheduled on `subscription` that a run is due to make; null where none is. */
    private changeDueOn(subscription: SubscriptionUsageRecord, now: Date): Date | null {
        if (!this.dueChanges) return null;
        return dueChangeOf(subscription, now, installationZoneOf(this.settings));
    }

    /**
     * Charges what the subscription of `tenantId` owes for the periods begun
     * before `now`, before a new one takes the place of its window: one that
     * ended at the price of the change made (`makeWhatWasDueBeforeTheEnd`), or
     * of the plan it was on where no run makes that change. One that runs
     * on without a contract is charged up to the date of a change that is due,
     * which was not tried.
     */
    async recordWhatWaited(tenantId: string, now: Date): Promise<void> {
        const subscription = await this.underAnAccount(tenantId);
        if (!subscription) return;
        await recordChargesBefore(this.charges, tenantId, this.waitedUntil(subscription, now));
    }

    /**
     * What `recordWhatWaited` would charge at `now` of the periods begun
     * before, and what it would credit of them, named beside what a conclusion
     * costs; each null where nothing is, and where the installation keeps no
     * account.
     */
    async accountBeforeAConclusion(tenantId: string, now: Date): Promise<AccountBeforeAConclusion> {
        const subscription = await this.underAnAccount(tenantId);
        if (!subscription) return { openPeriods: null, creditedNet: null };
        const account = await this.charges?.accountBeforeAPeriodOpenedAt(
            tenantId,
            this.waitedUntil(subscription, now),
        );
        return {
            openPeriods: openPeriodsWithDays(
                account?.openPeriods ?? null,
                installationZoneOf(this.settings),
            ),
            creditedNet: account?.creditedNet ?? null,
        };
    }

    /**
     * Until when `recordWhatWaited` charges: `now`, or on a subscription that
     * runs on the date of a change that is due.
     */
    private waitedUntil(subscription: SubscriptionUsageRecord, now: Date): Date {
        if (cancellationHasLanded(subscription, now)) return now;
        return this.changeDueOn(subscription, now) ?? now;
    }

    /**
     * Refuses a conclusion that starts the tenant's subscription on `chosen`
     * at `at` as a return to it is refused while a period charged still runs
     * (`SC-PRIC-121`), whether or not an end stands. Reads on `tx` where the
     * caller has one open.
     */
    async assertNotBesideAChargedPeriod(
        tenantId: string,
        chosen: PlanInARhythm,
        at: Date,
        tx?: TransactionContext,
    ): Promise<void> {
        const waits = await this.chargedPeriodRefusalOf(tenantId, chosen, at, tx);
        if (waits) throw refusedBesideAChargedPeriod(waits);
    }

    /**
     * What the plan of a contract concluded at `at` costs a tenant that a
     * period charged still runs for, in the window that conclusion opens:
     * refused as the conclusion would be, or the plan's part of its first
     * invoice with the rest it sets off. Null where no such period runs, and
     * the plan costs what the offer says; `contractOf` is not asked there.
     */
    async planChargeOfAConclusion(
        tenantId: string,
        concluded: PlanConcluded,
        at: Date,
        contractOf: () => CreateSubscriptionContractData,
    ): Promise<PlanChargeOfAConclusion | null> {
        const charged = await this.charges?.chargedPeriodAt(tenantId, at);
        if (!charged) return null;
        await this.assertNotBesideAChargedPeriod(tenantId, concluded, at);
        const zone = installationZoneOf(this.settings);
        const window = initialPeriodWindow(at, concluded.billingCycle, zone);
        const due = await this.chargesOf(
            tenantId,
            { ...concluded, periodStart: window.start, periodEnd: window.end },
            contractOf(),
        );
        return (
            due && {
                planNet: due.planNet,
                earlierContractNet: due.earlierContractNet,
                proration:
                    due.proration && withDays(due.proration, SUBSCRIPTION_RETURN_MOMENTS, zone),
            }
        );
    }

    /**
     * Audits a return through checkout offer `offer`, which lifted `end`, once
     * its conclusion committed: as a return through the route is, with the
     * offer named and no person. A failure to audit is logged, not answered.
     */
    async auditReturnThroughOffer(
        tenantId: string,
        end: SubscriptionEnd,
        offer: ReturnThroughOffer,
    ): Promise<void> {
        await this.audited(THROUGH_AN_OFFER, tenantId, {
            via: 'checkout-offer',
            ...offer,
            ...endChanges(end),
        });
    }

    /** The tenant's open reasons, the one its end put it in, and that end as it stands. */
    private async standingOf(tenantId: string, tx?: TransactionContext): Promise<Standing> {
        const { holds, ended } = await this.heldBackBy(tenantId, tx);
        const isPilot = await this.isPilot(tenantId, ended, tx);
        return { holds, ended, end: await this.endNamedBy(ended, tx), isPilot, running: null };
    }

    /**
     * The same for a return, with the contract that still runs at `now`: it and
     * the pilot are read before the end, which a conclusion beside this one
     * lifts together with writing its own contract and ending the pilot, and
     * only where an end holds the tenant.
     */
    private async standingToReturn(tenantId: string, now: Date): Promise<Standing> {
        const { holds, ended } = await this.heldBackBy(tenantId);
        const running = ended ? await this.runningContract(tenantId, now) : null;
        const isPilot = await this.isPilot(tenantId, ended);
        return { holds, ended, end: await this.endNamedBy(ended), isPilot, running };
    }

    /**
     * Whether the subscription the reason `ended` names is a pilot; null where
     * none is named or that is not known. Where no transaction is open, a read
     * that fails leaves it not known, and the server log says so: before the
     * deletion day nothing turns on it. On `tx` the failure goes on to the
     * caller, since a statement that failed has ended the transaction with it.
     */
    private async isPilot(
        tenantId: string,
        ended: TenantAccessHold | null,
        tx?: TransactionContext,
    ): Promise<boolean | null> {
        if (!ended?.reference) return null;
        try {
            return await ownSubscriptionIsPilot(this.subscriptions, tenantId, ended.reference, tx);
        } catch (error) {
            if (tx) throw error;
            this.logger.error(
                `Whether the subscription of tenant ${tenantId} is a pilot cannot be read ` +
                    `(${failureCodeOf(error)}; SC-CANC-039). From its deletion day on the tenant ` +
                    'cannot subscribe again until it can.',
            );
            return null;
        }
    }

    private async heldBackBy(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<Pick<Standing, 'holds' | 'ended'>> {
        const holds = this.holds ? await this.holds.listOpen(tenantId, tx) : [];
        return { holds, ended: openEndedHoldOf(holds) };
    }

    /** The end `ended` names, where it is recorded and not lifted. */
    private async endNamedBy(
        ended: TenantAccessHold | null,
        tx?: TransactionContext,
    ): Promise<SubscriptionEnd | null> {
        if (!ended?.reference) return null;
        const [end] = await this.ends.listFor([ended.reference], tx);
        return end ?? null;
    }

    /** A contract of the tenant in force at `now` or beginning after it; null without contracts. */
    private async runningContract(
        tenantId: string,
        now: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return (await this.contracts?.runningFrom(tenantId, now, tx)) ?? null;
    }

    /**
     * The end the tenant can be taken back from at `at`; null where no end
     * stands, before anything else is asked of the tenant; refused as a return
     * is where one stands and the tenant cannot come back from it.
     */
    private async endToTakeBack(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<Returnable | null> {
        const standing = await this.standingOf(tenantId, tx);
        if (!standing.ended || !standing.end) return null;
        const returnable = this.decide(standing, at);
        if ('refusal' in returnable) throw refused(returnable.refusal, standing);
        return returnable;
    }

    /** The end the tenant can come back from at `now`, or why it cannot. */
    private decide(
        standing: Standing,
        now: Date,
    ): Returnable | { readonly refusal: SubscriptionReturnRefusal } {
        const refusal = subscriptionReturnRefusal({
            holds: standing.holds,
            end: standing.end,
            isPilot: standing.isPilot,
            contractRuns: standing.running !== null,
            now,
            timeZone: installationZoneOf(this.settings),
        });
        if (refusal) return { refusal };
        if (!standing.ended || !standing.end) return { refusal: 'not-ended' };
        return { ended: standing.ended, end: standing.end };
    }

    /**
     * Locks the reason `returnable`'s end put the tenant in, for the rest of
     * `tx`, and decides again from every reason as it stands once locked, and
     * from whether the subscription is a pilot then: a deletion that began
     * first has written its own reason by then. `not-ended` where the reason
     * was lifted first.
     */
    private async lockedStanding(
        holds: TenantAccessHoldPort,
        tenantId: string,
        { ended, end }: Returnable,
        now: Date,
        tx: TransactionContext,
    ): Promise<Standing & { readonly refusal: SubscriptionReturnRefusal | null }> {
        if (!(await holds.lockOpen(ended.id, tx))) {
            return {
                holds: [],
                ended: null,
                end,
                isPilot: null,
                running: null,
                refusal: 'not-ended',
            };
        }
        const locked = await holds.lockAllOf(tenantId, tx);
        const isPilot = await this.isPilot(tenantId, ended, tx);
        const refusal = subscriptionReturnRefusal({
            holds: locked,
            end,
            isPilot,
            now,
            timeZone: installationZoneOf(this.settings),
        });
        return { holds: locked, ended, end, isPilot, running: null, refusal };
    }

    /** Lifts the end and the reason it put the tenant in, as of `at`, by `by`, in `tx`. */
    private async liftEnd(
        holds: TenantAccessHoldPort,
        { ended, end }: Returnable,
        at: Date,
        by: string,
        tx: TransactionContext,
    ): Promise<void> {
        await holds.lift(ended.id, at, by, tx);
        if (!(await this.ends.lift(end.subscriptionId, at, tx))) {
            throw refused('not-ended', {
                holds: [],
                ended,
                end,
                isPilot: null,
                running: null,
            });
        }
    }

    /**
     * The subscription `choice` takes out at `now`: on the version of its plan
     * on sale, for one period from then. Refused for a plan sold only by a
     * contract of its own, and one the catalogue does not sell.
     */
    private async subscriptionChosen(
        { plan, billingCycle }: SubscriptionReturnChoice,
        now: Date,
    ): Promise<SubscriptionReturned> {
        const sold = await this.versionSold(plan, now);
        if ('refusal' in sold) throw sold.refusal;
        // Opened in the installation's zone, which the row records with it.
        const period = initialPeriodWindow(now, billingCycle, installationZoneOf(this.settings));
        return {
            plan,
            billingCycle,
            planVersionId: sold.planVersionId,
            periodStart: period.start,
            periodEnd: period.end,
        };
    }

    /**
     * The id of the version of `plan` a subscription started again at `now`
     * binds, null where the write binds none; or why `plan` cannot be taken
     * out: sold only by a contract of its own, or not sold. Read on `tx` where
     * one is open.
     */
    private async versionSold(
        plan: string,
        now: Date,
        tx?: TransactionContext,
    ): Promise<{ readonly planVersionId: string | null } | { readonly refusal: HttpException }> {
        if (this.blockedPlans?.asTarget?.includes(plan)) {
            return {
                refusal: new ForbiddenException(
                    codedError(BILLING_ERROR_CODES.PLAN_NOT_SELF_SERVICE, {
                        planName: plan,
                        planKey: plan,
                    }),
                ),
            };
        }
        if (!findPlan(await this.catalogs.current(), plan)) {
            return { refusal: planNotInCatalog(plan) };
        }
        if (this.writes.bindsPlanVersion === false) return { planVersionId: null };
        const onSale = this.plans ? await versionOnSale(this.plans, plan, now, tx) : null;
        return onSale ? { planVersionId: onSale.id } : { refusal: planNotInCatalog(plan) };
    }

    /**
     * Whether a tenant could take the plan of `charged` out again at `at`, in
     * its rhythm, whichever version of it is on sale: what a return to it
     * would be refused for, asked of the plan it left.
     */
    private async couldBeTakenAgain(
        { plan, billingCycle }: PlanInARhythm,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        if ('refusal' in (await this.versionSold(plan, at, tx))) return false;
        return this.planChanges.startsAgainInRhythm(plan, billingCycle, at, tx);
    }

    /**
     * Why `chosen` waits at `at` for the period the tenant was last charged
     * for to end; null where it does not. Where the plan of that period cannot
     * be taken out again in its rhythm, nothing waits: the tenant would have no
     * way back before the period ends. Read on `tx` where one is open; the
     * catalogue, which is no tenant's, only where such a period runs.
     */
    private async chargedPeriodRefusalOf(
        tenantId: string,
        chosen: PlanInARhythm,
        at: Date,
        tx?: TransactionContext,
    ): Promise<ChargedPeriodRefusal | null> {
        const charged = await this.charges?.chargedPeriodAt(tenantId, at, tx);
        if (!charged) return null;
        const refusal = refusalBesideAChargedPeriod(
            charged,
            chosen,
            await this.catalogs.current(),
            installationZoneOf(this.settings),
        );
        return refusal && (await this.couldBeTakenAgain(charged, at, tx)) ? refusal : null;
    }

    /**
     * What the first invoice of `returned` under `contract` asks, and what it
     * sets off; null where the installation keeps no contracts or no account.
     */
    private async chargesOf(
        tenantId: string,
        returned: SubscriptionReturned,
        contract: CreateSubscriptionContractData | null,
        tx?: TransactionContext,
    ): Promise<ChargesOfAnOpening | null> {
        if (!contract || !this.charges) return null;
        const opening: SubscriptionOpening = {
            billingCycle: returned.billingCycle,
            planVersionId: returned.planVersionId,
            periodStart: returned.periodStart,
            periodEnd: returned.periodEnd,
            timeZone: installationZoneOf(this.settings),
            contract,
        };
        return this.charges.chargesOfOpening(tenantId, opening, tx);
    }

    /** Whether the first invoice asks what the page `shown`; a page that sent nothing is not compared. */
    private async isDueAsShown(
        shown: number | null | undefined,
        tenantId: string,
        returned: SubscriptionReturned,
        contract: CreateSubscriptionContractData | null,
        tx?: TransactionContext,
    ): Promise<boolean> {
        if (shown === undefined) return true;
        const due = await this.chargesOf(tenantId, returned, contract, tx);
        return (due?.dueNet ?? null) === shown;
    }

    /**
     * Makes the change, and the move of a retirement, that fell due before
     * `subscription` ended, where one is still to be made, and answers whether
     * what is charged of the time before `now` is another amount since, or for
     * other days; and what the return is refused with, where the change was tried
     * in vain.
     */
    private async makingWhatWasDue(
        tenantId: string,
        subscription: SubscriptionUsageRecord,
        now: Date,
    ): Promise<{ readonly altersWhatIsOpen: boolean; readonly refusal: HttpException | null }> {
        const isDue =
            this.changeDueOn(subscription, now) !== null ||
            (await this.dueMoves?.hasDueMoveOn(subscription, now));
        if (!isDue) return { altersWhatIsOpen: false, refusal: null };
        const open = async () =>
            (await this.charges?.accountBeforeAPeriodOpenedAt(tenantId, now))?.openPeriods ?? null;
        const before = await open();
        const { isMoved, refusal } = await this.makesWhatWasDueOn(tenantId, subscription, now);
        const altersWhatIsOpen = isMoved && !sameOpenPeriods(before, await open());
        return { altersWhatIsOpen, refusal };
    }

    /** The refusal of a return that charges something else now, with its preview as it stands. */
    private async dueChanged(
        tenantId: string,
        choice: SubscriptionReturnChoice,
        now: Date,
        code: TenantAccessErrorCode = TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_DUE_CHANGED,
    ): Promise<ConflictException> {
        const preview = await this.preview(tenantId, choice, now);
        return new ConflictException({
            ...codedError(code),
            preview: previewWithDays(preview, installationZoneOf(this.settings)),
        });
    }

    /**
     * What `takeOut` would refuse the return with because the change scheduled before
     * the end is due and cannot be made, read ahead of it and nothing made.
     */
    private async dueChangeRefusal(tenantId: string, now: Date): Promise<HttpException | null> {
        if (!this.dueChanges) return null;
        const subscription = await this.subscriptions.findForTenant(tenantId);
        return subscription && this.dueChanges.refusalOfDueChange(tenantId, subscription, now);
    }

    /** What stands in the way of `returned`'s plan, as a plan change to it would be told. */
    private blockersOf(
        tenantId: string,
        returned: SubscriptionReturned,
        now: Date,
    ): Promise<PlanChangePreviewIssue[]> {
        return this.planChanges.blockersOfStartingAgain(
            tenantId,
            returned.plan,
            returned.billingCycle,
            now,
        );
    }

    /**
     * The contract `returned` is concluded under from its first period on,
     * composed for the subscription started again and checked, not written;
     * null where the installation keeps no contracts.
     */
    private async contractOf(
        tenantId: string,
        returned: SubscriptionReturned,
    ): Promise<CreateSubscriptionContractData | null> {
        if (!this.contractFreeze || !this.contracts) return null;
        const composed = await this.contractFreeze.composeFor(
            tenantId,
            { plan: returned.plan, planVersionId: returned.planVersionId, startsAgain: true },
            { effectiveFrom: returned.periodStart, cycle: returned.billingCycle, endsAt: null },
        );
        if (!composed) {
            throw new Error(
                `The contract of tenant ${tenantId}'s return could not be composed: version ` +
                    `${String(returned.planVersionId)} cannot be read as one of plan ` +
                    `'${returned.plan}'. The contract freeze reads versions through the ` +
                    'PlanRepository, which SaaSiCatModule provides.',
            );
        }
        return composed;
    }

    /** Whether a gateway takes payment methods and the tenant's subscriber has none in use. */
    private async paymentMethodMissing(tenantId: string): Promise<boolean> {
        if (!this.paymentMethods || !this.gateways?.forNewPaymentMethods()) return false;
        return (await this.paymentMethods.current(tenantId)) === null;
    }

    /** Audits a return that stands; a failure to audit is logged, not answered. */
    private async audited(
        actor: AuditActor,
        tenantId: string,
        changes: ReturnAudited,
    ): Promise<void> {
        if (!this.audit) return;
        try {
            await this.audit.log({
                actor,
                entity: 'Subscription',
                entityId: tenantId,
                tenantId,
                action: AUDITED_ACTION,
                // Copied: the port takes a record, which an interface is not.
                changes: { ...changes },
            });
        } catch (error) {
            this.logger.error(
                `Tenant ${tenantId} came back, and the audit entry of its return could not be ` +
                    `written: ${String(error)}`,
            );
        }
    }
}

/** Whether both name the same amount for the same days, or neither names any. */
function sameOpenPeriods(
    one: OpenPeriodsView<Date> | null,
    other: OpenPeriodsView<Date> | null,
): boolean {
    if (!one || !other) return one === other;
    return (
        one.net === other.net &&
        one.from.getTime() === other.from.getTime() &&
        one.until.getTime() === other.until.getTime()
    );
}

/** What the audit of a return says of the end it lifted. */
function endChanges(end: SubscriptionEnd): Pick<ReturnAudited, 'endedAt' | 'deletesOn'> {
    return { endedAt: end.endsAt.toISOString(), deletesOn: end.deletesOn };
}

/** What a tenant that cannot come back for `refusal` is answered, `standing` naming its reasons and end. */
function refused(refusal: SubscriptionReturnRefusal, standing: Standing): HttpException {
    const open = standing.holds.filter((hold) => hold.liftedAt === null);
    return REFUSED[refusal]({ ...standing, holds: open });
}

function planNotInCatalog(plan: string): NotFoundException {
    return new NotFoundException(
        codedError(BILLING_ERROR_CODES.PLAN_NOT_IN_CATALOG, { planKey: plan }),
    );
}
