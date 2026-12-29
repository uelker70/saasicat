import {
    BadRequestException,
    Body,
    Controller,
    ForbiddenException,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Logger,
    ConflictException,
    NotFoundException,
    Optional,
    Post,
    Req,
    UnprocessableEntityException,
    UseGuards,
} from '@nestjs/common';
import type {
    BillingCycle,
    PlanCatalogSettings,
    PromoCodeRedemptionRecord,
    SubscriptionContractRepository,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionWritePort,
    TransactionContext,
    UsageSnapshotPort,
    VersionOfferWithDays,
    VersionSwitchWithDays,
} from '@saasicat/core';
import {
    AUTH_ERROR_CODES,
    BILLING_ERROR_CODES,
    CANCELLATION_RESULT_MOMENTS,
    installationZoneOf,
    isPersistenceRefusal,
    withDays,
    withUsageDays,
    type WithUsageDays,
} from '@saasicat/core';
import { toEffectiveLimitsSnapshot } from '../entitlement/aggregation.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { ComposedTenantAuthGuard } from './composed-tenant-auth.guard.js';
import { TenantAdminGuard } from './tenant-admin.guard.js';
import { mayChangeWhatTheTenantPays } from './tenant-roles.js';
import {
    PlanChangePreviewService,
    type PlanChangePreviewDto,
} from './plan-change-preview.service.js';
import { VersionOfferService } from './version-offer.service.js';
import { VersionSwitchService } from './version-switch.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { RetirementSwitchService } from './retirement-switch.service.js';
import {
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    TENANT_ID_RESOLVER_TOKEN,
    TRIAL_PROJECTION_PORT_TOKEN,
    USAGE_SNAPSHOT_PORT_TOKEN,
    USER_ID_RESOLVER_TOKEN,
    type TenantIdResolver,
    type TrialProjectionPort,
    type UserIdResolver,
} from './tenant-billing.tokens.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import {
    recordChargesBefore,
    recordChargesOfAddOnsBefore,
} from './charges/record-charges-before.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import {
    SELF_SERVICE_BLOCKED_PLANS_TOKEN,
    type SelfServiceBlockedPlans,
} from './self-service-policy.js';
import {
    AcceptVersionOfferDto,
    ChangePlanDto,
    PreviewPlanChangeDto,
    SwitchToReplacementDto,
} from './dto/tenant-billing.dto.js';
import { CompleteOnboardingSubscriptionDto } from './dto/onboarding-subscription.dto.js';
import { codeAsStored, PromoCodesService } from '../promo/promo.service.js';
import { OnboardingAddOnsService } from './onboarding-add-ons.service.js';
import type {
    AdminActor,
    OnboardingSelectionResponse,
    OnboardingWarning,
    PlanRetirementSwitchTerms,
    RetirementSwitchResult,
    VersionRetiredNotice,
} from '@saasicat/core';
import { AdminAuditService } from '../admin/admin-audit.service.js';
import { answerRefusal, answeringRefusals } from '../errors/answering-refusals.js';
import { CancelSubscriptionDto } from './dto/tenant-billing.dto.js';
import {
    AUDIT_CONTEXT_RESOLVER_TOKEN,
    USER_EMAIL_RESOLVER_TOKEN,
    type AuditContextResolver,
    type UserEmailResolver,
} from './tenant-billing.tokens.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import {
    requireTenantUserId,
    tenantActorOf,
    tenantUserEmailOf,
    type TenantAuditResolvers,
} from './tenant-audit-actor.js';
import { freezeHealedByTheJournal } from './freeze-contract-after.js';
import {
    composeTheContract,
    writeTheContract,
    writeWithItsContract,
} from './contract-of-a-change.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import { BookingLock, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import {
    addOnRunsOn,
    addOnsNotAvailable,
    promoNotAvailable,
    promoNotRedeemed,
    promoRefusalIn,
} from './onboarding-warnings.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import type { MakesWhatIsDue } from './make-what-was-due.js';
import { decidePlanChange, type PlanChangeDeciders } from './plan-change-decision.js';
import { dueChangeOf } from './scheduled-change.js';
import {
    decideActivation,
    type ActivationDecided,
    type ActivationDeciders,
} from './activation-decision.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';
import { activationContractDueNotice } from './activation-contract-due.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { Leaves, WritesNothing } from '../tenant-access/tenant-access-marks.js';
import {
    SubscriptionCancellationService,
    type ProjectedCancellation,
} from './subscription-cancellation.service.js';

// TenantBillingController — tenant self-service endpoints for plan
// management. Phase B: reads only (`/entitlement` + `/usage`). Phase C
// adds plan preview/apply and subscription cancel.
//
// Auth stack:
//   - `ComposedTenantAuthGuard` (always): consumer-specific list of
//     auth guards (e.g. JwtAuthGuard + TenantGuard).
//   - `TenantAdminGuard` (mutations only): additionally requires the TENANT_ADMIN/SUPER_ADMIN role.
// Reads remain open to all authenticated tenant users.

interface RequestLike {
    user?: { tenantId?: string; sub?: string; id?: string };
}

/** The moments a plan-change preview answers with, each handed out with its days. */
const PLAN_PREVIEW_MOMENTS = ['effectiveAt', 'projectedTrialEndsAt'] as const;

/**
 * The version the subscription is bound to, as the account shows it. Without
 * its features: the record carries them so the server can judge an add-on
 * beside the plan, and the browser shows the server's judgement rather than
 * making its own.
 */
type UsagePlanVersion = Omit<SubscriptionUsageRecord['planVersion'], 'features'>;

/** `version` without what only the server reads. */
function usagePlanVersion(version: SubscriptionUsageRecord['planVersion']): UsagePlanVersion {
    const { id, planId, version: number, publishedAt, supersededAt, changeNote } = version;
    return { id, planId, version: number, publishedAt, supersededAt, changeNote };
}

/** What writing an activation did, with the code redeemed on that write. */
interface ActivationWrite {
    readonly plan: string;
    readonly billingCycle: string;
    readonly redeemed: PromoCodeRedemptionRecord | null;
    /** Whether the store can redeem a code on that write; else it is redeemed beside it. */
    readonly atomic: boolean;
}

/** What `GET /billing/usage` reads, before the days of its moments are put beside them. */
interface UsageMomentsAnswer {
    plan: string;
    effectivePlan: string;
    billingCycle: string;
    status: string;
    isPilot: boolean;
    pilotEndsAt: Date | null;
    trialEndsAt: Date | null;
    startedAt: Date | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    pendingPlan: string | null;
    pendingBillingCycle: string | null;
    pendingEffectiveAt: Date | null;
    planVersion: UsagePlanVersion;
    /**
     * What the plan costs per billing cycle, net, at the version the
     * subscription is bound to — not the catalogue's price for new customers.
     * Null where the plan has no list price in this rhythm.
     */
    planPriceNet: number | null;
    /** When a cancellation was declared. Null while none was. */
    canceledAt: Date | null;
    /** When it lands. A tenant keeps everything until then. */
    canceledEffectiveAt: Date | null;
    /**
     * What cancelling right now would do — the date, and why it is that date.
     *
     * A projection, not a state: it is recomputed on every read, and it says
     * nothing about whether a cancellation exists. `canceledEffectiveAt` above
     * is the one that does.
     *
     * `deletion` is the day confirming now leaves on record, with the period
     * and the last readable day — once one is declared, the day it was told
     * or the one a repeat records, and null once it has landed. Null as well
     * where no end of a subscription is recorded, or the subscription has no id.
     */
    cancellation: ProjectedCancellation;
    /**
     * What the tenant was told of its deletion when its cancellation was
     * confirmed: the days its end is recorded with. Null where it was told
     * none.
     */
    announcedDeletion: ProjectedCancellation['deletion'];
    /**
     * The retirement announced for the version the subscription is on, while it
     * has not taken effect — what the subscriber was told. Until then
     * `cancellation` is free of notice, for the end of the running period.
     * Null where none is pending.
     */
    retirement: VersionRetiredNotice | null;
    /**
     * What switching to the retirement's replacement now would cost, and what
     * it would do to the add-ons beside the plan, where the subscription could
     * (`SC-SUB-059`). Null where it could not: no retirement pending, a trial,
     * or something outstanding.
     */
    retirementSwitch: PlanRetirementSwitchTerms | null;
    limits: ReturnType<typeof toEffectiveLimitsSnapshot>;
    usage: Record<string, number>;
    /**
     * P11.4: Frozen package snapshot from the
     * `CheckoutOffer` that was activated during onboarding. Read-only
     * for the tenant self-service UI. `null` for subscriptions without
     * a CheckoutOffer origin.
     */
    packageSnapshot: unknown;
    /** P11.4: Optional reference to the originating CheckoutOffer. */
    checkoutOfferId: string | null;
    /**
     * Whether the reader may change what the tenant pays — the plan, the
     * add-ons and the versions they are on (`SC-ADM-026`), by the rule
     * `TenantAdminGuard` refuses by. The page reads it once, for the actions
     * that have no preview to say it.
     */
    mayChange: boolean;
}

/**
 * What `GET /billing/usage` answers: beside each moment a tenant is shown as a
 * day, its days in the installation's zone (`withUsageDays`).
 */
type UsageResponse = WithUsageDays<UsageMomentsAnswer>;

@Controller('billing')
@UseGuards(ComposedTenantAuthGuard)
export class TenantBillingController {
    constructor(
        // The tsup build has no emitDecoratorMetadata — class-type args must
        // be annotated explicitly with @Inject(Class), otherwise DI breaks.
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Inject(PlanChangePreviewService)
        private readonly planPreview: PlanChangePreviewService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptionUsage: SubscriptionUsagePort,
        @Inject(USAGE_SNAPSHOT_PORT_TOKEN)
        private readonly usageSnapshot: UsageSnapshotPort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        @Optional()
        @Inject(TENANT_ID_RESOLVER_TOKEN)
        private readonly tenantIdResolver: TenantIdResolver | null = null,
        @Optional()
        @Inject(USER_ID_RESOLVER_TOKEN)
        private readonly userIdResolver: UserIdResolver | null = null,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_PLANS_TOKEN)
        private readonly blockedPlans: SelfServiceBlockedPlans | null = null,
        // Optional: if the consumer has loaded PromoCodesModule.forRoot(...),
        // the onboarding endpoint supports atomically redeeming a promo code
        // right after the plan change. Without this service instance a
        // supplied `promoCode` is ignored and reported as a warning in the
        // response (no hard error — the tenant can redeem the code later via a
        // separate endpoint).
        @Optional()
        @Inject(PromoCodesService)
        private readonly promoCodes: PromoCodesService | null = null,
        // P10.1.2: audit log for every subscription write. If the consumer has
        // loaded `PlatformAdminModule.forRoot(...)` (the typical setup), the
        // service is injected automatically. Without AdminModule the audit-log
        // path is silently skipped — no hard error for setups that don't yet
        // have an audit adapter.
        @Optional()
        @Inject(AdminAuditService)
        private readonly auditService: AdminAuditService | null = null,
        @Optional()
        @Inject(USER_EMAIL_RESOLVER_TOKEN)
        private readonly userEmailResolver: UserEmailResolver | null = null,
        @Optional()
        @Inject(AUDIT_CONTEXT_RESOLVER_TOKEN)
        private readonly auditContextResolver: AuditContextResolver | null = null,
        // P11.7.3 — the add-ons chosen in the onboarding flow. Optional:
        // provided where tenant billing reads add-on bookings.
        @Optional()
        @Inject(OnboardingAddOnsService)
        private readonly onboardingAddOns: OnboardingAddOnsService | null = null,
        // #18: optional contract freeze after the plan change (non-TRIAL).
        // Without the hook, entitlement resolution stays version-/catalog-pinned.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        // #17: optional trial carry-over. The same port also supplies the
        // wizard projection (PlanChangePreviewService). Without the port the
        // trial end stays unchanged across the change.
        @Optional()
        @Inject(TRIAL_PROJECTION_PORT_TOKEN)
        private readonly trialProjection: TrialProjectionPort | null = null,
        // Only where `chargeJournal` is configured.
        //
        // Appended LAST, as every parameter from here on, and that is not
        // stylistic: this list is also a positional signature, and inserting a
        // parameter in the middle of it shifts every argument after it — into
        // slots where nothing type-checks a boolean landing where a service
        // was, so the tests that build this controller directly fail in ways
        // that read as unrelated logic errors.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // Appended last for the reason given above. Not optional:
        // `TenantBillingModule` always registers it.
        @Inject(VersionOfferService)
        private readonly versionOffers: VersionOfferService,
        // Appended last for the same reason.
        @Inject(VersionSwitchService)
        private readonly versionSwitches: VersionSwitchService,
        // Appended last for the same reason. Only where an operator may retire
        // versions.
        @Optional()
        @Inject(RetirementSwitchService)
        private readonly retirementSwitches: RetirementSwitchService | null = null,
        // Appended last for the same reason. What a change scheduled now
        // records as agreed; optional only so a test can build the controller
        // directly.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings:
            (AgreementSettings & Pick<PlanCatalogSettings, 'timeZone'>) | null = null,
        // Appended last for the same reason. Not optional:
        // `TenantBillingModule` always registers it.
        @Inject(SubscriptionCancellationService)
        private readonly cancellations: SubscriptionCancellationService,
        // Appended last for the same reason. Ends the add-ons a plan change
        // includes; optional only so a test can build the controller directly.
        @Optional()
        @Inject(CoveredAddOnEndService)
        private readonly coveredAddOnEnds: CoveredAddOnEndService | null = null,
        // Appended last for the same reason. The lock a change of plan is
        // written under; `TenantBillingModule` always registers it.
        @Inject(BookingLock)
        private readonly bookingLock: BookingLock,
        // Appended last for the same reason. Where contracts are kept: an
        // activation reads whether one concluded from an offer runs.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
        // Appended last for the same reason. Present where a run makes the
        // changes subscribers schedule: one that is due is made before the
        // tenant's next change of plan is decided.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: PendingPlanMaterializationService | null = null,
        // Appended last for the same reason. Present where plan versions are
        // retired: a move that is due is made before a change of plan is
        // decided, and what it left to a change nobody makes is weighed after.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<
            RetirementMoveService,
            'makeDueMoveOf' | 'weighWhatWasLeftToAChange'
        > | null = null,
        // Appended last for the same reason. Present where add-ons are sold and
        // notices kept: a step due on one is made before the plan is decided.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
        // Appended last for the same reason. An activation records there that its
        // contract is due; without it, one the store fails to write is missed.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<SubscriptionNoticeRepository, 'record'> | null = null,
    ) {}

    /** The installation's zone, which every day handed out here is read in. */
    private zone(): string {
        return installationZoneOf(this.settings);
    }

    private readonly logger = new Logger(TenantBillingController.name);

    // ---------------------------------------------------------------------
    // Reads (Phase B) — all authenticated tenant users
    // ---------------------------------------------------------------------

    @Get('entitlement')
    async getEntitlement(@Req() req: RequestLike) {
        const tenantId = this.requireTenantId(req);
        const limits = await this.entitlements.computeLimits(tenantId);
        return toEffectiveLimitsSnapshot(limits);
    }

    @Get('usage')
    async getUsage(@Req() req: RequestLike): Promise<UsageResponse> {
        const tenantId = this.requireTenantId(req);

        const [sub, limits, usageRaw] = await Promise.all([
            this.subscriptionUsage.findForTenant(tenantId),
            this.entitlements.computeLimits(tenantId),
            this.usageSnapshot.snapshot(tenantId),
        ]);

        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }

        const usage: Record<string, number> = {};
        for (const key of new Set([...Object.keys(limits.quotas), ...Object.keys(usageRaw)])) {
            usage[key] = usageRaw[key] ?? 0;
        }
        const planPriceNet = await this.planPreview.planPriceNet(sub);
        const now = new Date();
        const { cancellation, announcedDeletion, retirement } =
            await this.cancellations.projectionFor(tenantId, sub, now);
        const retirementSwitch = retirement
            ? ((await this.retirementSwitches?.termsFor(tenantId, sub, now)) ?? null)
            : null;

        const answer: UsageMomentsAnswer = {
            plan: sub.plan,
            effectivePlan: limits.plan,
            billingCycle: sub.billingCycle,
            status: sub.status,
            isPilot: sub.isPilot,
            pilotEndsAt: sub.pilotEndsAt,
            trialEndsAt: sub.trialEndsAt,
            startedAt: sub.startedAt,
            currentPeriodStart: sub.currentPeriodStart,
            currentPeriodEnd: sub.currentPeriodEnd,
            pendingPlan: sub.pendingPlan,
            pendingBillingCycle: sub.pendingBillingCycle,
            pendingEffectiveAt: sub.pendingEffectiveAt,
            planVersion: usagePlanVersion(sub.planVersion),
            planPriceNet,
            canceledAt: sub.canceledAt ?? null,
            // The same fallback the renewal and the cancel route apply, for the
            // same reason: on a row written before the two fields separated,
            // `canceledAt` IS the effective date and the second column is
            // genuinely null. Reading it strictly here told the page the
            // subscription was never cancelled — so it hid the end date and
            // went on offering to cancel something that already had been.
            canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
            // What a cancellation declared right now would do.
            //
            // Here rather than behind a second route, because the page has to
            // state the date BEFORE the customer confirms, and the rule that
            // produces it lives on this side: the minimum term and the notice
            // period are not visible to a browser. With a window configured,
            // four days of delay cost a whole period — a sentence that has to
            // be read in the confirmation, not discovered in the receipt. The
            // day the tenant's data is deleted on is read there too, for the
            // same reason (`SC-CANC-021`).
            cancellation,
            announcedDeletion,
            retirement,
            retirementSwitch,
            limits: toEffectiveLimitsSnapshot(limits),
            usage,
            packageSnapshot: sub.packageSnapshot ?? null,
            checkoutOfferId: sub.checkoutOfferId ?? null,
            mayChange: mayChangeWhatTheTenantPays(req),
        };
        return withUsageDays(answer, this.zone());
    }

    // ---------------------------------------------------------------------
    // Version offer (read-only) — every tenant user
    // ---------------------------------------------------------------------

    /**
     * A newer version of the tenant's plan, side by side with the one bound,
     * classified against it (`SC-SUB-040`); `offer: null` where there is none
     * the subscription could take. Open to every user of the tenant, as the
     * account read is: a user who cannot see an offer cannot ask an
     * administrator to take it.
     */
    @Get('version-offer')
    async getVersionOffer(
        @Req() req: RequestLike,
    ): Promise<{ offer: VersionOfferWithDays | null }> {
        const tenantId = this.requireTenantId(req);
        return { offer: await this.versionOffers.offerFor(tenantId) };
    }

    /**
     * Takes the version offer (`SC-SUB-021`): at once for an improvement and
     * for more for more, at the end of the term for one that takes something
     * away. The body names the version the page showed, and may name the
     * add-ons it said would end and the kind of offer it was; the offer is read
     * again, and a different one is refused with `VERSION_OFFER_CHANGED`.
     * Changes what the tenant pays, so it asks for the tenant's administrator.
     */
    @Post('version-offer/accept')
    @UseGuards(TenantAdminGuard)
    async acceptVersionOffer(
        @Req() req: RequestLike,
        @Body() dto: AcceptVersionOfferDto,
    ): Promise<VersionSwitchWithDays> {
        const tenantId = this.requireTenantId(req);
        const userId = this.requireUserId(req);
        const result = await this.versionSwitches.take(
            tenantId,
            dto.planVersionId,
            new Date(),
            dto.addOnsEnding,
            dto.class,
        );
        await this.auditLog(
            req,
            userId,
            'Subscription',
            tenantId,
            result.immediate ? 'SWITCH_PLAN_VERSION' : 'SCHEDULE_PLAN_VERSION_SWITCH',
            {
                offerClass: result.class,
                fromPlanVersionId: result.fromPlanVersionId,
                toPlanVersionId: result.planVersionId,
                takesEffectAt: result.takesEffectAt,
            },
        );
        return withDays(result, ['takesEffectAt'], this.zone());
    }

    /**
     * Switches to the replacement a retirement names, before its date
     * (`SC-SUB-059`). The body names the version the page showed, and may name
     * the add-ons it said would end; a different version, or other add-ons
     * ending by now, is refused with `RETIREMENT_SWITCH_CHANGED` and the
     * retirement — with the terms of the switch, where its version still
     * stands — as it stands. Changes what the tenant pays, so it asks for the
     * tenant's administrator.
     */
    @Post('retirement/switch')
    @UseGuards(TenantAdminGuard)
    async switchToReplacement(
        @Req() req: RequestLike,
        @Body() dto: SwitchToReplacementDto,
    ): Promise<RetirementSwitchResult> {
        const tenantId = this.requireTenantId(req);
        const userId = this.requireUserId(req);
        if (!this.retirementSwitches) {
            throw new UnprocessableEntityException({
                code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING,
                message:
                    'No retirement of your version is waiting for its date, so there is nothing to switch to.',
                params: {},
            });
        }
        const result = await this.retirementSwitches.switchNow(
            tenantId,
            dto.planVersionId,
            new Date(),
            dto.addOnsEnding,
        );
        await this.auditLog(
            req,
            userId,
            'Subscription',
            tenantId,
            'SWITCH_TO_RETIREMENT_REPLACEMENT',
            {
                fromPlanVersionId: result.fromPlanVersionId,
                toPlanVersionId: result.planVersionId,
                heldUntilDay: result.heldUntilDay,
            },
        );
        return result;
    }

    // ---------------------------------------------------------------------
    // Plan preview (read-only) — every signed-in user (`SC-ADM-026`): who
    // cannot change the plan can still see what a change would cost, and is
    // told up front that the administration makes it.
    // ---------------------------------------------------------------------

    @Post('plan/preview')
    @HttpCode(HttpStatus.OK)
    @WritesNothing()
    async previewPlanChange(@Req() req: RequestLike, @Body() dto: PreviewPlanChangeDto) {
        const tenantId = this.requireTenantId(req);
        const now = new Date();
        const sub = await this.subscriptionUsage.findForTenant(tenantId);
        // Read ahead of the change, which makes the one scheduled before it first.
        const runs = sub !== null && !cancellationHasLanded(sub, now);
        const dueChangeRefusal = runs
            ? await this.dueChanges?.refusalOfDueChange(tenantId, sub, now)
            : null;
        return this.previewHandedOut(
            req,
            await this.planPreview.preview(tenantId, dto.plan, dto.billingCycle, now, {
                dueChangeRefusal,
            }),
        );
    }

    /**
     * `preview` as the tenant is shown it — by the preview route, and by a
     * change refused for a price it was not shown: its moments with their
     * days in the installation's zone, and whether `req` may make the change.
     */
    private previewHandedOut(req: RequestLike, preview: PlanChangePreviewDto) {
        const { openPeriods } = preview;
        return {
            ...withDays(preview, PLAN_PREVIEW_MOMENTS, this.zone()),
            openPeriods: openPeriodsWithDays(openPeriods, this.zone()),
            mayChange: mayChangeWhatTheTenantPays(req),
        };
    }

    // ---------------------------------------------------------------------
    // Plan change — TENANT_ADMIN (cost-relevant)
    // ---------------------------------------------------------------------

    @Post('plan')
    @UseGuards(TenantAdminGuard)
    async changePlan(@Req() req: RequestLike, @Body() dto: ChangePlanDto) {
        const tenantId = this.requireTenantId(req);
        const userId = this.requireUserId(req);

        const blockedTargets = this.blockedPlans?.asTarget ?? [];
        if (blockedTargets.includes(dto.plan)) {
            throw new ForbiddenException(
                // `planName` is the key here, and that is the best label this
                // check has: it decides before any catalogue is read, from
                // nothing but the key the request sent. The plan-change
                // preview does have a catalogue and passes the real name,
                // which is the one a tenant recognises. Either way the
                // template's `{planName}` resolves to a word rather than a
                // brace — `error-params-contract.test.js` holds that.
                codedError(BILLING_ERROR_CODES.PLAN_NOT_SELF_SERVICE, {
                    planName: dto.plan,
                    planKey: dto.plan,
                }),
            );
        }

        // Decided before the lock on the subscription and written under it,
        // while the subscription and the add-ons running are as the decision
        // read them (`BookingLock.writeAsDecided`): a booking or a version
        // switch landing in between is refused as changed, and nothing is
        // written. A change made now is written with its contract, or not at
        // all (`SC-CHG-048`). Its moment is the one it takes effect at, once
        // for all it writes: its window, its contract, the add-ons it ends and
        // the account read them at the same instant, so the charge and the
        // credits stand on one invoice.
        const { decided, written } = await writeWithItsContract(
            {
                lock: this.bookingLock,
                logger: this.logger,
                what: 'a plan change',
                notWritten: BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN,
            },
            tenantId,
            new Date(),
            async (at, moved) => {
                const decision = await decidePlanChange(
                    this.planDeciders(),
                    dto,
                    tenantId,
                    at,
                    (preview) => this.previewHandedOut(req, preview),
                );
                const { now } = decision;
                if (!now) return { ...decision, contract: null };
                const compose = () =>
                    composeTheContract(this.contractFreeze, tenantId, now.concludes, now.intended);
                const contract = await compose();
                // Once nothing refuses the change: what it charges first. One
                // that opens a window takes every period before it from where
                // the journal finds it; one made in the window that runs, those
                // of the add-ons it ends alone. Where the journal writes a
                // contract the account lacked, the lock reads that as a move
                // and the change is refused as changed, once.
                const { periodStart, keepsBoundVersion } = now.change;
                if (periodStart) {
                    await recordChargesBefore(this.charges, tenantId, at, moved, keepsBoundVersion);
                    // Composed again: a discount runs on for the periods the
                    // account has not charged with it yet.
                    return { ...decision, contract: await compose() };
                }
                await recordChargesOfAddOnsBefore(
                    this.charges,
                    tenantId,
                    now.addOnsEnding,
                    at,
                    moved,
                );
                return { ...decision, contract };
            },
            async (decision, tx, running) => {
                const { sub, at, now } = decision;
                // A subscription gone or a plan version retired since the
                // checks is refused by the store with the code those give.
                if (!now) {
                    const { scheduled } = decision;
                    const { claimed } = await answeringRefusals(
                        () => this.subscriptionWrite.schedulePlanChange(tenantId, scheduled, tx),
                        {},
                        this.zone(),
                    );
                    if (!claimed) throw new ConflictException(SUBSCRIPTION_CHANGED);
                    return { result: null, scheduled };
                }
                if (!now.change.keepsBoundVersion) {
                    await this.charges?.recordWaitedOn(tenantId, at, tx);
                }
                const result = await answeringRefusals(
                    () => this.subscriptionWrite.changePlanImmediate(tenantId, now.change, tx),
                    {},
                    this.zone(),
                );
                if (!result.claimed) throw new ConflictException(SUBSCRIPTION_CHANGED);
                // The add-ons the target includes end with it, and its
                // contract credits them.
                await this.coveredAddOnEnds?.endUnderTheLock(
                    {
                        tenantId,
                        subscriptionId: sub.id ?? null,
                        addOns: now.addOnsEnding,
                        at,
                        by: { kind: 'plan-change', planKey: dto.plan },
                        recorded: !now.wasTrial,
                    },
                    { tx, running },
                );
                await writeTheContract(this.contractFreeze, decision.contract, tx);
                return { result, scheduled: null };
            },
        );
        const { sub } = decided;

        if (!written.result) {
            await this.auditLog(req, userId, 'Subscription', tenantId, 'SCHEDULE_PLAN_CHANGE', {
                fromPlan: sub.plan,
                fromCycle: sub.billingCycle,
                pendingPlan: dto.plan,
                pendingCycle: dto.billingCycle,
                effectiveAt: written.scheduled.pendingEffectiveAt.toISOString(),
            });
            // The periods that waited for a change this one took the place of
            // are charged as they run, at the plan that stays until its date.
            if (dueChangeOf(sub, decided.at, this.zone())) {
                await recordChargesAfter(
                    this.charges,
                    tenantId,
                    'a plan change scheduled in place of one that was due',
                    this.logger,
                );
            }
            // Whatever it took the place of: the change an add-on was left to may
            // have been replaced by one of the same plan before, due no more.
            await this.dueMoves?.weighWhatWasLeftToAChange(tenantId, decided.at);
            return withDays(
                {
                    plan: sub.plan,
                    billingCycle: sub.billingCycle,
                    pendingPlan: dto.plan,
                    pendingBillingCycle: dto.billingCycle,
                    pendingEffectiveAt: written.scheduled.pendingEffectiveAt,
                    immediate: false,
                },
                ['pendingEffectiveAt'],
                this.zone(),
            );
        }

        const { result } = written;
        await recordChargesAfter(this.charges, tenantId, 'a plan change', this.logger);
        await this.auditLog(req, userId, 'Subscription', tenantId, 'CHANGE_PLAN', {
            fromPlan: sub.plan,
            fromCycle: sub.billingCycle,
            toPlan: result.plan,
            toCycle: result.billingCycle,
            immediate: true,
        });
        return { plan: result.plan, billingCycle: result.billingCycle, immediate: true };
    }

    /** Who makes what was due before a plan is changed or activated. */
    private makersOfWhatIsDue(): MakesWhatIsDue {
        return {
            dueContracts: this.contractFreeze,
            dueChanges: this.dueChanges,
            dueMoves: this.dueMoves,
            dueAddOnSteps: this.dueAddOnSteps,
        };
    }

    /** What a plan change is decided over (`decidePlanChange`). */
    private planDeciders(): PlanChangeDeciders {
        return {
            subscriptionUsage: this.subscriptionUsage,
            planPreview: this.planPreview,
            subscriptionWrite: this.subscriptionWrite,
            contractFreeze: this.contractFreeze,
            trialProjection: this.trialProjection,
            settings: this.settings,
            ...this.makersOfWhatIsDue(),
        };
    }

    // ---------------------------------------------------------------------
    // Onboarding — initial subscription from the configurator step
    // ---------------------------------------------------------------------

    @Post('onboarding/initial-subscription')
    @UseGuards(TenantAdminGuard)
    async completeOnboardingSubscription(
        @Req() req: RequestLike,
        @Body() dto: CompleteOnboardingSubscriptionDto,
    ): Promise<OnboardingSelectionResponse> {
        const tenantId = this.requireTenantId(req);
        const userId = this.requireUserId(req);
        const userEmail = this.resolveUserEmail(req);
        const warnings: OnboardingWarning[] = [];

        // Self-service block: ENTERPRISE etc. cannot be selected via onboarding
        const blockedTargets = this.blockedPlans?.asTarget ?? [];
        if (blockedTargets.includes(dto.plan)) {
            throw new ForbiddenException(
                // The key as the label — see the note on the plan-change route.
                codedError(BILLING_ERROR_CODES.PLAN_NOT_SELF_SERVICE, {
                    planName: dto.plan,
                    planKey: dto.plan,
                }),
            );
        }

        // Decided before the lock on the subscription and written under it,
        // as a plan change is: an offer concluded, a booking or a version
        // switch landing in between is refused as changed, and nothing is
        // written. Its moment is the one the activation takes effect at, once
        // for all it writes. The window opens in the installation's zone,
        // which the row records with it.
        const zone = this.zone();
        const { decided, written } = await this.bookingLock.writeAsDecided(
            tenantId,
            new Date(),
            async (at, moved) => {
                const decision = await decideActivation(
                    this.activationDeciders(),
                    dto,
                    tenantId,
                    at,
                    zone,
                );
                // As before a plan change. Not asked before a first activation,
                // where nothing can be owed: nobody is kept from starting by a
                // journal that is down.
                if (decision.period && decision.followsAContract) {
                    await recordChargesBefore(this.charges, tenantId, at, moved);
                }
                return decision;
            },
            async (decision, tx, running) => {
                if (decision.followsAContract) {
                    await this.charges?.recordWaitedOn(tenantId, decision.at, tx);
                }
                const activated = await this.writeActivation(
                    tenantId,
                    dto,
                    decision,
                    zone,
                    userEmail,
                    tx,
                );
                // The store binds the version on sale as it writes. Another one
                // than the add-ons were weighed beside may lack what an ended
                // one brought, or include one that runs on.
                if (
                    decision.planVersionId !== null &&
                    this.subscriptionWrite.bindsPlanVersion !== false
                ) {
                    await this.bookingLock.assertBoundTo(tenantId, decision.planVersionId, tx);
                }
                // The add-ons the plan includes end with it, on its
                // transaction. Its contract is not taken back (below), so
                // neither are they; one that moved since the lock read it
                // keeps running, and is named. A store that fails rolls the
                // activation back with them.
                const ends = (await this.coveredAddOnEnds?.endEachUnderTheLock(
                    {
                        tenantId,
                        subscriptionId: decision.sub.id ?? null,
                        addOns: decision.addOnsEnding,
                        at: decision.at,
                        by: { kind: 'onboarding', planKey: dto.plan },
                        recorded: !decision.wasTrial,
                    },
                    { tx, running },
                )) ?? { ended: [], changed: [] };
                await this.recordTheContractDue(tenantId, dto, decision, activated, tx);
                return { ...activated, ends };
            },
        );
        const { sub, at: appliedAt, wasTrial, period } = decided;

        let promoRedemption: OnboardingSelectionResponse['promoRedemption'] = null;
        if (dto.promoCode && written.redeemed) {
            promoRedemption = this.toResponseRedemption(written.redeemed, dto.promoCode);
        } else if (dto.promoCode) {
            promoRedemption = await this.redeemBeside(
                { code: dto.promoCode, tenantId, email: userEmail ?? undefined },
                { subscriptionId: sub.id, triedAtomically: written.atomic },
                warnings,
            );
        }
        for (const subscriptionBundleId of written.ends.changed) {
            const named = decided.addOnsEnding.find(
                (addOn) => addOn.subscriptionBundleId === subscriptionBundleId,
            );
            warnings.push(
                addOnRunsOn(subscriptionBundleId, named?.bundleName ?? subscriptionBundleId),
            );
        }

        // ─── Bundle booking (best-effort, AFTER the plan setup) ────
        // Deliberately not atomic with the plan change: bundle failures
        // (e.g. incompatible plan, already booked, covered) must not roll the
        // plan back. Failures are reported as warnings — the tenant can book
        // failed bundles later via
        // `POST /billing/subscription-bundles`.
        const bundleVersionIds = dto.bundleVersionIds ?? [];
        let bundlesAdded = 0;
        if (bundleVersionIds.length > 0 && !(this.onboardingAddOns && sub.id)) {
            const missing = this.onboardingAddOns
                ? 'the adapter returns no SubscriptionUsageRecord.id'
                : 'tenant billing reads no add-on bookings (`subscriptionBundleRepository`)';
            this.logger.warn(
                `Tenant ${tenantId} chose add-ons at onboarding and none was booked: ${missing}.`,
            );
            warnings.push(addOnsNotAvailable());
        } else if (bundleVersionIds.length > 0 && this.onboardingAddOns && sub.id) {
            const booked = await this.onboardingAddOns.book(
                {
                    tenantId,
                    before: { ...sub, id: sub.id },
                    plan: written.plan,
                    billingCycle: dto.billingCycle,
                    period,
                    at: appliedAt,
                    zone,
                },
                bundleVersionIds,
            );
            bundlesAdded = booked.bundlesAdded;
            warnings.push(...booked.warnings);
        }

        // After the add-ons, so the record names those that were not booked.
        await this.auditLog(
            req,
            userId,
            'Subscription',
            tenantId,
            'COMPLETE_ONBOARDING_SUBSCRIPTION',
            {
                plan: written.plan,
                billingCycle: written.billingCycle,
                promoCode: dto.promoCode ?? null,
                promoRedeemed: promoRedemption != null,
                warnings,
            },
        );

        // Contract snapshots are a domain side effect of a successful plan
        // change, independent of whether the persistence adapter used the
        // atomic onboarding capability or the legacy sequential fallback. After
        // the add-ons: the contract names what is booked when it is written.
        // What it could refuse was asked above; a store that fails now leaves
        // the onboarding standing — plan, add-ons and a code redeemed are
        // riskier to take back than the contract is to write late. The
        // activation recorded that its contract is due, and whatever charges or
        // changes the subscription next writes it first (`SC-CHG-057`). So may
        // another click or a run that comes before this: what it wrote without
        // the code or the add-ons beside it is replaced here.
        // A trial commits to no period; its contract is frozen when it converts.
        if (!wasTrial) {
            await freezeHealedByTheJournal(
                this.contractFreeze,
                tenantId,
                {
                    plan: dto.plan,
                    cycle: dto.billingCycle,
                    effectiveFrom: appliedAt,
                    endsAt: null,
                },
                'onboarding',
                this.logger,
            );
        }

        await recordChargesAfter(this.charges, tenantId, 'onboarding', this.logger);
        // The add-ons were weighed as it was decided; on the version bound
        // already that ends none, and one a store could not end before runs on.
        await this.dueMoves?.weighWhatWasLeftToAChange(tenantId, appliedAt);

        return {
            plan: written.plan,
            // SAFETY: the adapter returns `string`, written from the DTO's
            // cycle, which pre-validation and the server-side PlanCatalog
            // check hold to `'MONTHLY' | 'YEARLY'`.
            billingCycle: written.billingCycle as BillingCycle,
            bundlesAdded,
            promoRedemption,
            warnings,
        };
    }

    /** What an activation is decided over (`decideActivation`). */
    private activationDeciders(): ActivationDeciders {
        return {
            subscriptionUsage: this.subscriptionUsage,
            planPreview: this.planPreview,
            contractFreeze: this.contractFreeze,
            contracts: this.contracts,
            ...this.makersOfWhatIsDue(),
        };
    }

    /**
     * Records on `tx`, with the activation `decided` and `activated` there, that
     * its contract is due, and what it says (`SC-CHG-057`). Beside a contract
     * that runs too, whose place it takes: the account can tell that this one
     * names another plan, but not what the activation agreed to, and no longer
     * once the subscription has ended or something else is written in its place.
     * Not in a trial, whose contract is written when it converts.
     */
    private async recordTheContractDue(
        tenantId: string,
        dto: CompleteOnboardingSubscriptionDto,
        { sub, at, wasTrial, planVersionId, contractLeftEndsAt }: ActivationDecided,
        { redeemed, atomic }: ActivationWrite,
        tx: TransactionContext,
    ): Promise<void> {
        if (wasTrial || !sub.id || !this.contractFreeze || !this.notices) return;
        const notice = activationContractDueNotice(
            { tenantId, subscriptionId: sub.id },
            {
                at,
                planKey: dto.plan,
                planVersionId,
                billingCycle: dto.billingCycle,
                agreement: agreementNamed(this.settings, dto.billingCycle, at),
                contractLeftEndsAt,
                codeRedeemedAt: redeemed?.redeemedAt ?? null,
                codeRedeemedBeside:
                    this.promoCodes && dto.promoCode && !atomic
                        ? codeAsStored(dto.promoCode)
                        : null,
            },
        );
        await this.notices.record([notice], at, tx);
    }

    /**
     * Writes the activation `decided` on `tx`: the plan and the code
     * redeemed with it in one write where the store can
     * (`applyOnboardingSelection`, `atomic`), otherwise the plan alone, and
     * the code is redeemed beside it once the activation commits
     * (`redeemBeside`). A subscription that moved since it was read claims
     * nothing, and the activation is refused as changed.
     */
    private async writeActivation(
        tenantId: string,
        dto: CompleteOnboardingSubscriptionDto,
        { sub, wasTrial, period }: ActivationDecided,
        zone: string,
        userEmail: string | null,
        tx: TransactionContext,
    ): Promise<ActivationWrite> {
        const input = {
            planId: dto.plan,
            cycle: dto.billingCycle,
            periodStart: period?.start ?? null,
            periodEnd: period?.end ?? null,
            timeZone: zone,
            nextStatus: wasTrial ? null : ('ACTIVE' as const),
            // What this route read, so a cancellation declared since then
            // takes the row instead of being written over. A landed one was
            // refused; a pending one is legitimate and claims fine.
            expectedCanceledAt: sub.canceledAt ?? null,
        };
        const changed = new ConflictException(codedError(BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED));
        if (!this.subscriptionWrite.applyOnboardingSelection) {
            const result = await answeringRefusals(
                () =>
                    this.subscriptionWrite.changePlanImmediate(
                        tenantId,
                        // Onboarding sells the chosen plan at the version in
                        // effect, as the atomic path does.
                        {
                            ...input,
                            periodsCountFrom: input.periodStart,
                            minimumTermUntil: null,
                            keepsBoundVersion: false,
                            quotedPlanVersionId: null,
                        },
                        tx,
                    ),
                {},
                zone,
            );
            if (!result.claimed) throw changed;
            return {
                plan: result.plan,
                billingCycle: result.billingCycle,
                redeemed: null,
                atomic: false,
            };
        }
        // The code is redeemed on the activation's transaction, only where
        // the promo module is loaded, a code was sent and the store names the
        // subscription's id.
        const redeemPromo =
            dto.promoCode && this.promoCodes && sub.id
                ? (on: TransactionContext, subscriptionId: string) =>
                      this.promoCodes!.redeemInTransaction(
                          {
                              code: dto.promoCode!,
                              subscriptionId,
                              tenantId,
                              email: userEmail ?? undefined,
                          },
                          on,
                      )
                : null;
        let result: Awaited<
            ReturnType<NonNullable<TenantSubscriptionWritePort['applyOnboardingSelection']>>
        >;
        try {
            result = await this.subscriptionWrite.applyOnboardingSelection(
                tenantId,
                input,
                redeemPromo,
                tx,
            );
        } catch (err) {
            // A store refusal is a race the checks answer themselves: the
            // subscription went, or the plan lost its version.
            if (isPersistenceRefusal(err)) throw answerRefusal(err, {}, zone);
            // A code that cannot be redeemed is refused for its own reason,
            // which the tenant can act on.
            if (promoRefusalIn(err)) throw err;
            // Anything else rolls back everything — plan, code, ends — so the
            // tenant is told the activation failed, not that it half stands.
            // What the store said is for the log.
            this.logger.error(
                `Onboarding of tenant ${tenantId} could not be written, and nothing of it is.`,
                err instanceof Error ? err.stack : String(err),
            );
            throw new BadRequestException(
                codedError(BILLING_ERROR_CODES.ONBOARDING_CREATE_FAILED, {}),
            );
        }
        // Outside the catch on purpose. A lost claim is not a failure of the
        // write — nothing was written, deliberately, because somebody
        // cancelled while this was being applied. Reporting it as
        // ONBOARDING_CREATE_FAILED would tell the caller their adapter broke,
        // when what happened is that their subscription moved.
        if (!result.claimed) throw changed;
        return {
            plan: result.plan,
            billingCycle: result.billingCycle,
            redeemed: result.promoRedemption ?? null,
            atomic: true,
        };
    }

    /**
     * Redeems the code `asked` once an activation written without it commits:
     * best effort, so a code that is not redeemed is a warning beside the plan
     * that stands — the refusal's own where it was refused. Where the store
     * writes a code with the activation (`triedAtomically`), it is not tried a
     * second time.
     */
    private async redeemBeside(
        asked: { readonly code: string; readonly tenantId: string; readonly email?: string },
        activation: { readonly subscriptionId?: string; readonly triedAtomically: boolean },
        warnings: OnboardingWarning[],
    ): Promise<OnboardingSelectionResponse['promoRedemption']> {
        const { subscriptionId } = activation;
        const notRedeemed = `The code tenant ${asked.tenantId} sent at onboarding was not redeemed`;
        if (!this.promoCodes || !subscriptionId) {
            const missing = this.promoCodes
                ? 'the adapter returns no SubscriptionUsageRecord.id'
                : 'PromoCodesModule is not loaded';
            this.logger.warn(`${notRedeemed}: ${missing}.`);
            warnings.push(promoNotAvailable(asked.code));
            return null;
        }
        if (activation.triedAtomically) {
            this.logger.error(`${notRedeemed}: applyOnboardingSelection returned no redemption.`);
            warnings.push(promoNotRedeemed(asked.code));
            return null;
        }
        try {
            const redemption = await this.promoCodes.redeem({ ...asked, subscriptionId });
            return this.toResponseRedemption(redemption, asked.code);
        } catch (err) {
            const refusal = promoRefusalIn(err);
            if (!refusal) {
                this.logger.error(
                    `${notRedeemed}: redeeming it failed.`,
                    err instanceof Error ? err.stack : String(err),
                );
            }
            warnings.push(refusal ?? promoNotRedeemed(asked.code));
            return null;
        }
    }

    // ---------------------------------------------------------------------
    // Cancel — TENANT_ADMIN
    // ---------------------------------------------------------------------

    @Post('cancel')
    @UseGuards(TenantAdminGuard)
    @Leaves()
    async cancelSubscription(@Req() req: RequestLike, @Body() dto: CancelSubscriptionDto) {
        const tenantId = this.requireTenantId(req);
        const actor = this.buildActor(req, this.requireUserId(req));
        return withDays(
            await this.cancellations.declare(tenantId, dto, actor, new Date()),
            CANCELLATION_RESULT_MOMENTS,
            this.zone(),
        );
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    private requireTenantId(req: RequestLike): string {
        const resolver: TenantIdResolver =
            this.tenantIdResolver ?? ((r: unknown) => (r as RequestLike).user?.tenantId ?? null);
        const tenantId = resolver(req);
        if (!tenantId) {
            throw new NotFoundException({
                code: AUTH_ERROR_CODES.TENANT_CONTEXT_MISSING,
                // Own words: says which of the two the request lacks, for whoever wires the sign-in.
                message: 'No tenant ID found on the request',
            });
        }
        return tenantId;
    }

    private requireUserId(req: RequestLike): string {
        return requireTenantUserId(req, this.auditResolvers());
    }

    private buildActor(req: RequestLike, userId: string): AdminActor {
        return tenantActorOf(req, userId, this.auditResolvers());
    }

    private resolveUserEmail(req: RequestLike): string | null {
        return tenantUserEmailOf(req, this.auditResolvers());
    }

    private auditResolvers(): TenantAuditResolvers {
        return {
            userId: this.userIdResolver,
            email: this.userEmailResolver,
            context: this.auditContextResolver,
        };
    }

    private toResponseRedemption(
        redemption: PromoCodeRedemptionRecord,
        code: string,
    ): NonNullable<OnboardingSelectionResponse['promoRedemption']> {
        return {
            code: code.toUpperCase(),
            discount: {
                valueType: redemption.appliedValueType,
                value: String(redemption.appliedValue),
                durationType: redemption.appliedDurationType,
                durationValue: redemption.appliedDurationValue,
            },
            startsAt: redemption.startsAt.toISOString(),
            endsAt: redemption.endsAt ? redemption.endsAt.toISOString() : null,
        };
    }

    /**
     * Audit-log helper — writes best-effort, does not block the response path.
     * If `AdminAuditService` is not injected (e.g. a minimal deploy without
     * AdminModule), the call is silently discarded. Every entry here is about
     * the subscription of the tenant acting, which is addressed by its tenant.
     */
    private async auditLog(
        req: RequestLike,
        userId: string,
        entity: string,
        tenantId: string,
        action: string,
        changes?: Record<string, unknown>,
    ): Promise<void> {
        if (!this.auditService) return;
        try {
            await this.auditService.log({
                actor: this.buildActor(req, userId),
                entity,
                entityId: tenantId,
                tenantId,
                action,
                changes,
            });
        } catch {
            // Audit failures must not break the tenant write path.
            // (An observability gap is better than an operations outage.)
        }
    }
}

export type { UsageResponse };
