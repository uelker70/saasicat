// TenantSubscriptionBundlesController — tenant self-service endpoints for
// the `subscription_bundles` junction.
//
// Routes under `/billing/subscription-bundles`:
//   - `GET    /` → list of own bundle bookings (all, including canceled)
//   - `POST   /` → new bundle booking (body: { bundleVersionId, minimumTermMonths? })
//   - `POST   /preview` → add/cancel preview with proration, redundancy
//     hint and requires check (#37) — exactly one of bundleVersionId
//     (add) or subscriptionBundleId (cancel) in the body
//   - `DELETE /:id` → cancellation with effective date = max(end of the period that runs, minimumTermEndsAt)
//   - `POST   /:id/retirement/switch` → the early switch to a retirement's replacement
//   - `POST   /:id/version-offer/accept` → taking a newer version offered beside the booking
//
// Resolve steps:
//   1. `tenantId` from the request (via TenantIdResolver — registered by the
//      consumer as with `TenantBillingController`).
//   2. `SubscriptionUsagePort.findForTenant(tenantId)` provides currentPlanKey
//      (`planVersion.planId`) + `currentPeriodEnd` — both are needed by the
//      service for the plan compat check and the cancellation effective date.
//
// Auth: `ComposedTenantAuthGuard` (analogous to TenantBillingController) +
// optionally additional class-level guards from the module.
//
// Contract continuation (#37/#61): consumers with a V3 contract freeze
// (`CONTRACT_FREEZE_PORT_TOKEN` in the DI scope, typically via imported
// `TenantBillingModule.forRoot({ contractFreeze })`) automatically get a
// re-freeze with the unchanged plan after add/cancel (= amendment as new
// contract state) — otherwise the EntitlementService would read back the old
// frozen snapshot and the bundle would not be active despite the booking.
// Non-fatal, analogous to the plan-change path: the mutation is already persisted.

import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Logger,
    ConflictException,
    NotFoundException,
    Optional,
    Param,
    ParseUUIDPipe,
    Post,
    Req,
    type CanActivate,
    type Type,
    UnprocessableEntityException,
    UseGuards,
} from '@nestjs/common';
import type {
    AddOnsOfAChangeView,
    BillingCycle,
    PlanCatalogSettings,
    SubscriptionBundleRecord,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
} from '@saasicat/core';
import {
    AUTH_ERROR_CODES,
    BILLING_ERROR_CODES,
    SUBSCRIPTION_BUNDLE_MOMENTS,
    installationZoneOf,
    withDays,
} from '@saasicat/core';

import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { ComposedTenantAuthGuard } from './composed-tenant-auth.guard.js';
import { TenantAdminGuard } from './tenant-admin.guard.js';
import { mayChangeWhatTheTenantPays } from './tenant-roles.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { freezeHealedByTheJournal, intendedContractOf } from './freeze-contract-after.js';
import type { IntendedContract } from '../subscription-contract/subscription-contract.service.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { addOnsViewOf, endsTheAddOnsShown } from './add-ons-a-plan-change-ends.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import {
    AddOnsBesideAChangeService,
    type SubscriptionBesideABooking,
} from './add-ons-beside-a-change.service.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import {
    AcceptBundleVersionOfferDto,
    AddSubscriptionBundleDto,
    CancelSubscriptionBundleDto,
    ReactivateSubscriptionBundleDto,
    PreviewSubscriptionBundleDto,
    BundlePriceLookupDto,
    SwitchSubscriptionBundleDto,
} from './dto/subscription-bundles.dto.js';
import {
    SubscriptionBundlePreviewService,
    type SubscriptionBundlePreviewContext,
} from './subscription-bundle-preview.service.js';
import {
    SubscriptionBundlesService,
    type AddBundleToSubscriptionInput,
    type ReactivateBundleInput,
} from './subscription-bundles.service.js';
import { BookingLock, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { ContractAheadService, type ContractAhead } from './contract-ahead.service.js';
import { BundleVersionRetirementService } from './bundle-version-retirement.service.js';
import { BundleRetirementSwitchService } from './bundle-retirement-switch.service.js';
import { BundleVersionOfferService } from './bundle-version-offer.service.js';
import { AddOnListTaxService, type AddOnListRow } from './add-on-list-tax.service.js';
import { BundleVersionSwitchService } from './bundle-version-switch.service.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { plansStillAheadOf } from './plan-steps-waited-for.js';
import { PlanStepsWaitedForService } from './plan-steps-waited-for.service.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { AdminAuditService } from '../admin/admin-audit.service.js';
import { requireTenantUserId, tenantActorOf } from './tenant-audit-actor.js';
import {
    AUDIT_CONTEXT_RESOLVER_TOKEN,
    PLANS_AHEAD_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    TENANT_ID_RESOLVER_TOKEN,
    USER_EMAIL_RESOLVER_TOKEN,
    USER_ID_RESOLVER_TOKEN,
    type AuditContextResolver,
    type TenantIdResolver,
    type UserEmailResolver,
    type UserIdResolver,
} from './tenant-billing.tokens.js';
import type { PlanAhead } from './add-on-fits-plan.js';
import type { PlansAhead } from './plans-ahead.js';
import { resolvePlanCalendar } from './bundle-period.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { Leaves, WritesNothing } from '../tenant-access/tenant-access-marks.js';

interface RequestLike {
    user?: { tenantId?: string | null } | null;
}

/**
 * The rhythm the tenant's plan is billed in.
 *
 * The usage port types it as a string, but the column behind it is the
 * `BillingCycle` enum in the canonical schema, so the database already holds it
 * to the two values — unlike a booking's, which is text and is checked when
 * the adapter reads it.
 */
function planCycleOf(sub: SubscriptionUsageRecord): BillingCycle {
    return sub.billingCycle as BillingCycle;
}

/**
 * The contract a booking's change re-freezes: the plan as it is, in the plan's
 * rhythm, from `at`, ending when the subscription does. The question asked
 * before the change and the freeze after it both read it here.
 */
function refrozenContractOf(sub: SubscriptionUsageRecord, at: Date): IntendedContract {
    return intendedContractOf(sub, at, planCycleOf(sub));
}

// Auth stack, the same shape `tenant-billing.controller.ts` uses:
//   - `ComposedTenantAuthGuard` (always): the consumer's own auth guards.
//   - `TenantAdminGuard` (the three routes that cost money): additionally
//     requires the TENANT_ADMIN/SUPER_ADMIN role.
// Reads and previews stay open to every authenticated tenant user.
//
// Booking an add-on, cancelling one and reactivating one change what a tenant
// pays. Until this was added the class carried `ComposedTenantAuthGuard` alone
// and the factory's `extraGuards` defaulted to none, so an installation that
// did not think to pass a role guard let every signed-in user of the tenant
// buy and cancel add-ons — while the neighbouring controller named
// `TenantAdminGuard` on seven routes for the same class of action. None of the
// three applications built on this passed one.
//
// The guard sits on the routes rather than on the class so that a tenant can
// still see and price what they have.

/**
 * Factory analogous to `buildBundlesController` etc. — the consumer can pass
 * additional guards (e.g. RoleGuard) in addition to the platform defaults.
 */
export function buildTenantSubscriptionBundlesController(
    extraGuards: Array<Type<CanActivate>> = [],
): Type {
    @Controller('billing/subscription-bundles')
    @UseGuards(ComposedTenantAuthGuard, ...extraGuards)
    class GeneratedTenantSubscriptionBundlesController {
        private readonly logger = new Logger('TenantSubscriptionBundlesController');

        /** Keeps the "no contractFreeze hook" warning to one line per process. */
        private static warnedAboutMissingFreeze = false;

        constructor(
            @Inject(SubscriptionBundlesService)
            private readonly service: SubscriptionBundlesService,
            @Inject(SubscriptionBundlePreviewService)
            private readonly previewService: SubscriptionBundlePreviewService,
            @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
            private readonly subscriptionUsage: SubscriptionUsagePort,
            @Inject(TENANT_ID_RESOLVER_TOKEN)
            private readonly tenantIdResolver: TenantIdResolver,
            @Optional()
            @Inject(CONTRACT_FREEZE_PORT_TOKEN)
            private readonly contractFreeze: ContractFreezePort | null = null,
            // Only where `chargeJournal` is configured.
            @Optional()
            @Inject(SubscriberChargeService)
            private readonly charges: SubscriberChargeService | null = null,
            // Exported by `TenantBillingModule`, which the add-on route needs in
            // its scope anyway. Required rather than optional: without it a
            // booking would go unchecked against the plans the subscription is
            // set to move to, and nothing would say so.
            @Inject(PLANS_AHEAD_TOKEN)
            private readonly plansAhead: PlansAhead,
            // Only where an operator may retire add-on versions.
            @Optional()
            @Inject(BundleVersionRetirementService)
            private readonly bundleRetirements: BundleVersionRetirementService | null = null,
            @Optional()
            @Inject(BundleRetirementSwitchService)
            private readonly bundleSwitches: BundleRetirementSwitchService | null = null,
            // Present where tenant billing reads the bookings: a newer version
            // offered beside each, and the switch to it.
            @Optional()
            @Inject(BundleVersionOfferService)
            private readonly versionOffers: BundleVersionOfferService | null = null,
            @Optional()
            @Inject(BundleVersionSwitchService)
            private readonly versionSwitches: BundleVersionSwitchService | null = null,
            // The audit trail of the switches, as tenant billing writes its own.
            @Optional()
            @Inject(AdminAuditService)
            private readonly auditService: AdminAuditService | null = null,
            @Optional()
            @Inject(USER_ID_RESOLVER_TOKEN)
            private readonly userIdResolver: UserIdResolver | null = null,
            @Optional()
            @Inject(USER_EMAIL_RESOLVER_TOKEN)
            private readonly userEmailResolver: UserEmailResolver | null = null,
            @Optional()
            @Inject(AUDIT_CONTEXT_RESOLVER_TOKEN)
            private readonly auditContextResolver: AuditContextResolver | null = null,
            // The zone the days beside each moment are read in; UTC where the
            // file names none, or where a test builds the controller without it.
            @Optional()
            @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
            private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
            // Exported by `TenantBillingModule`, like the plans ahead: the
            // add-ons a booking holds whole end with it. Required in the
            // container, because a booking that ends none would run them on,
            // paid twice, and nothing would say so; null only in a controller
            // constructed directly.
            @Inject(AddOnsBesideAChangeService)
            private readonly addOnBookings: AddOnsBesideAChangeService | null = null,
            // The tax beside each confirmation the list offers; none is
            // stated where the module does not provide it.
            @Optional()
            @Inject(AddOnListTaxService)
            private readonly listTaxes: AddOnListTaxService | null = null,
            // Exported by `TenantBillingModule`, where it reads the bookings:
            // a booking is written under the lock on the subscription, which a
            // conclusion of a checkout offer and the add-ons chosen at
            // onboarding take too.
            @Inject(BookingLock)
            private readonly bookingLock: BookingLock,
            // Present where contracts are frozen: a contract concluded ahead of
            // its start follows the add-ons booked beside it.
            @Optional()
            @Inject(ContractAheadService)
            private readonly contractsAhead: ContractAheadService | null = null,
            // Present where a run makes the changes subscribers schedule, and
            // where plan versions are retired: what is due is made before an
            // add-on is booked.
            @Optional()
            @Inject(PendingPlanMaterializationService)
            private readonly dueChanges: Pick<
                PendingPlanMaterializationService,
                'makeDueChangeOf'
            > | null = null,
            @Optional()
            @Inject(RetirementMoveService)
            private readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null = null,
            // Present where notices are kept: makes what is due on the add-ons.
            @Optional()
            @Inject(BundleVersionSwitchRunService)
            private readonly dueAddOnSteps: Pick<
                BundleVersionSwitchRunService,
                'makeDueStepsOf'
            > | null = null,
            // Exported by `TenantBillingModule`, like the plans ahead: which
            // steps of the plan are still to come. Null only in a controller
            // constructed directly, for which every one is.
            @Inject(PlanStepsWaitedForService)
            private readonly planSteps: Pick<PlanStepsWaitedForService, 'dueStepsOf'> | null = null,
        ) {}

        /** The installation's zone, which every day handed out here is read in. */
        private zone(): string {
            return installationZoneOf(this.settings);
        }

        @Get()
        async list(@Req() req: RequestLike) {
            const tenantId = this.requireTenantId(req);
            const sub = await this.requireSubscription(tenantId);
            const subscriptionId = this.requireSubscriptionPk(sub);
            // The plan and its rhythm travel with the request: a booking's
            // price depends on both, and neither is a property of the bundle.
            const views = await this.service.listForSubscription(
                subscriptionId,
                sub.plan,
                planCycleOf(sub),
            );
            const told = (await this.bundleRetirements?.toldForSubscription(subscriptionId)) ?? [];
            const now = new Date();
            // A booking reads the retirement of the version it is on, until
            // it has moved onto the replacement (`SC-BUN-046`) — and only
            // while it runs to the date: one that ends by then, or whose
            // subscription does, never moves, and the notice would say it
            // does. Beside it, what switching now would cost, where it may
            // (`SC-BUN-106`), and a newer version offered, where there is one
            // it could take (`SC-BUN-057`): the two stand side by side. A
            // booking whose cancellation is still to land says what undoing
            // it ends and credits, as a booking's preview does. Each of the
            // three states its tax, the subscriber read once for the list.
            const rows = await Promise.all(
                views.map(async (view) => {
                    const retirement =
                        told.find(
                            (notice) =>
                                notice.subscriptionBundleId === view.id &&
                                notice.retired.bundleVersionId === view.bundleVersionId &&
                                !bookingOverBy(
                                    view,
                                    cancellationLandsAt(sub),
                                    new Date(notice.effectiveAt),
                                ),
                        ) ?? null;
                    const retirementSwitch = retirement
                        ? ((await this.bundleSwitches?.openFor(sub, view, now)) ?? null)
                        : null;
                    const offer =
                        (await this.versionOffers?.offerFor(tenantId, sub, view, now)) ?? null;
                    const reactivation = await this.reactivationOf(tenantId, sub, view, now);
                    return { booking: view, retirement, retirementSwitch, offer, reactivation };
                }),
            );
            const taxed = this.listTaxes
                ? await this.listTaxes.withTaxes(tenantId, rows, {
                      sub,
                      now,
                      planCycle: planCycleOf(sub),
                      ...(await this.contractsOfTheList(tenantId, sub, rows, now)),
                  })
                : rows;
            return taxed.map(({ booking, retirement, ...confirmations }) => ({
                ...withDays(booking, SUBSCRIPTION_BUNDLE_MOMENTS, this.zone()),
                retirement: retirement && withDays(retirement, ['effectiveAt'], this.zone()),
                ...confirmations,
            }));
        }

        /** Which confirmations of the list end in a contract, read only where one is offered that could. */
        private async contractsOfTheList(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            rows: readonly AddOnListRow[],
            now: Date,
        ): Promise<{ contractAhead: boolean; reactivationRefreezes: boolean }> {
            const undoes = rows.some((row) => row.reactivation);
            // Outside a trial, an offer taken ends in a contract either way.
            const switches = sub.status === 'TRIAL' && rows.some((row) => row.offer);
            if (!undoes && !switches) {
                return { contractAhead: false, reactivationRefreezes: false };
            }
            const contractAhead = Boolean(await this.contractsAhead?.find(tenantId, now));
            return {
                contractAhead,
                reactivationRefreezes:
                    undoes && (contractAhead || (await this.refreezesContract(tenantId, sub, now))),
            };
        }

        /**
         * The bundles the store is showing, as this tenant's plan sells them:
         * list prices resolved for the plan, and how much of each the plan and
         * the add-ons running already hold.
         *
         * A read with a body, like `preview` beside it: the caller names the
         * bundle versions it is displaying. The public catalogue serves base
         * prices and has no plan to resolve an override against, so a tenant UI
         * pricing from it quotes a figure that may not be the one charged — and
         * reads a bundle priced only through an override as having no price at
         * all. What is covered is judged here, against the version booked, by
         * the rule the booking is refused by, so the store shows what a booking
         * would meet.
         */
        @Post('prices')
        @WritesNothing()
        async prices(@Req() req: RequestLike, @Body() dto: BundlePriceLookupDto) {
            const sub = await this.requireSubscription(this.requireTenantId(req));
            return this.service.resolvePricesFor(
                // The version booked, not one a trial or pilot grants over it.
                { planKey: sub.plan, features: sub.planVersion.features },
                this.requireSubscriptionPk(sub),
                dto.bundleVersionIds,
            );
        }

        @Post()
        @UseGuards(TenantAdminGuard)
        async add(@Req() req: RequestLike, @Body() dto: AddSubscriptionBundleDto) {
            const tenantId = this.requireTenantId(req);
            // Decided, then written under the lock on the subscription, and
            // decided again where a conclusion, a plan change or another booking
            // moved what the decision read in between. The add-ons it holds
            // whole end on the same transaction, after the booking, whose
            // checks refuse an add-on held whole itself before anything ends.
            const { decided, written: result } = await this.bookingLock.book(
                tenantId,
                (at) => this.decideABooking(tenantId, dto, at),
                async (booking, tx, running) => {
                    const written = await this.service.addBundleToSubscription(booking.input, tx);
                    const { bundleVersionId } = written;
                    const { beside, addOns, recorded, ahead } = booking;
                    const booked = { kind: 'booking', bundleVersionId, recorded } as const;
                    await this.addOnBookings?.endWith(beside, addOns, booked, { tx, running });
                    if (ahead) {
                        const { subscriptionId } = booking.input;
                        await this.contractsAhead?.follow(ahead, subscriptionId, tx, {
                            booked: written,
                        });
                    }
                    return written;
                },
            );
            const { sub, at, refreezes } = decided;
            // After the commit, and naming each end (`addOnsABookingEnds`).
            if (refreezes) await this.refreezeContract(tenantId, sub, at);
            await recordChargesAfter(this.charges, tenantId, 'an add-on booking', this.logger);
            return withDays(result, SUBSCRIPTION_BUNDLE_MOMENTS, this.zone());
        }

        /**
         * What booking `dto` at `at` asks of the subscription as it reads now:
         * refused where it may not be made, or the booking to write, the
         * add-ons it ends, and whether it re-freezes the contract.
         */
        private async decideABooking(tenantId: string, dto: AddSubscriptionBundleDto, at: Date) {
            const sub = await this.requireRunningSubscription(tenantId);
            await this.assertNothingWasDue(tenantId, sub, at);
            // One moment for the booking's start, the end of every add-on it
            // holds whole and the contract it re-freezes: the add-on's first
            // charge and their credits are then one invoice.
            // The booking re-freezes the contract in force, after it is
            // written, or writes the one that begins later with itself. Without
            // the party that contract is between, it is refused before; a
            // booking that writes none asks for the party alone.
            const contract = await this.contractWrittenBy(tenantId, sub, at);
            const beside = this.besideABooking(tenantId, sub, at);
            const addOns =
                (await this.addOnBookings?.ofBooking(beside, dto.bundleVersionId, 0)) ?? null;
            // Checked before anything is written: the subscriber is credited
            // only as the page they agreed on said.
            if (addOns && dto.addOnsEnding && !endsTheAddOnsShown(addOns, dto.addOnsEnding)) {
                throw new ConflictException(SUBSCRIPTION_CHANGED);
            }
            const input: AddBundleToSubscriptionInput = {
                subscriptionId: this.requireSubscriptionPk(sub),
                bundleVersionId: dto.bundleVersionId,
                // Plan KEY (compatibility.planIds is key-based) — not the planVersion UUID.
                currentPlanKey: sub.plan,
                // The version booked, not one a trial or pilot grants over it.
                planFeatures: sub.planVersion.features,
                minimumTermMonths: dto.minimumTermMonths,
                // A bundle cannot commit past the subscription paying for it.
                parentEndsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                // And it runs in the plan's rhythm, on the plan's day.
                planCycle: planCycleOf(sub),
                planPeriodStart: sub.currentPeriodStart ?? null,
                planPeriodEnd: sub.currentPeriodEnd ?? null,
                // Resolved rather than passed through: a null here would let
                // the arithmetic read the period END, which a short month has
                // already clamped — and the preview, which resolves, would then
                // quote a different day from the one booked.
                planCalendar: resolvePlanCalendar(sub),
                billingCycle: dto.billingCycle,
                plansAhead: await this.plansAheadOf(tenantId, sub, at),
                featureNeeds: await this.service.featureNeedsOf(tenantId),
                standingNames: await this.service.standingNames(),
                startedAt: at,
            };
            return { sub, at, ...contract, beside, addOns, input };
        }

        // Open to every signed-in user, as a plan change's preview is: it says
        // whether its reader may make the change, by the rule the booking and
        // the cancellation are refused by (`SC-ADM-026`).
        @Post('preview')
        @HttpCode(HttpStatus.OK)
        @WritesNothing()
        async preview(@Req() req: RequestLike, @Body() dto: PreviewSubscriptionBundleDto) {
            const hasAdd = Boolean(dto.bundleVersionId);
            const hasCancel = Boolean(dto.subscriptionBundleId);
            if (hasAdd === hasCancel) {
                throw new BadRequestException({
                    code: BILLING_ERROR_CODES.BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS,
                    message:
                        'Exactly one of bundleVersionId (add preview) or ' +
                        'subscriptionBundleId (cancel preview) must be given.',
                });
            }
            // One route, two questions. Pricing a purchase closes with the
            // till; pricing a cancellation is part of tidying up, and a tenant
            // whose subscription ended must still be able to ask it.
            const tenantId = this.requireTenantId(req);
            const sub = hasAdd
                ? await this.requireRunningSubscription(tenantId)
                : await this.requireSubscription(tenantId);
            const now = new Date();
            const contractAhead = hasAdd
                ? ((await this.contractsAhead?.find(tenantId, now)) ?? null)
                : null;
            const ctx: SubscriptionBundlePreviewContext = {
                tenantId,
                subscriptionId: this.requireSubscriptionPk(sub),
                // Plan KEY (compatibility.planIds is key-based) — not the planVersion UUID.
                currentPlanKey: sub.plan,
                // The version booked, not one a trial or pilot grants over it.
                planFeatures: sub.planVersion.features,
                billingCycle: planCycleOf(sub),
                status: sub.status,
                trialEndsAt: sub.trialEndsAt,
                // Asked as the booking asks it: only a booking that writes a
                // contract meets the tax adapter's refusal of the subscriber.
                writesAContract: hasAdd
                    ? contractAhead !== null || (await this.refreezesContract(tenantId, sub, now))
                    : undefined,
                contractAhead,
                startedAt: sub.startedAt,
                currentPeriodStart: sub.currentPeriodStart,
                currentPeriodEnd: sub.currentPeriodEnd,
                // The dialog states the term it will be committed to, and the
                // booking caps that at the parent's end. Both, or the two
                // describe different contracts.
                parentEndsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                planCalendar: resolvePlanCalendar(sub),
                // Asked only about a purchase: a cancellation has no plan to fit.
                plansAhead: hasAdd ? await this.plansAheadOf(tenantId, sub, now) : [],
                subscription: sub,
            };
            const preview = hasAdd
                ? withDays(
                      await this.previewService.previewAdd(ctx, {
                          bundleVersionId: dto.bundleVersionId!,
                          minimumTermMonths: dto.minimumTermMonths,
                          billingCycle: dto.billingCycle,
                      }),
                      ['minimumTermEndsAt', 'firstPeriodEnd', 'endsWithPlanAt'],
                      this.zone(),
                  )
                : withDays(
                      await this.previewService.previewCancel(ctx, {
                          subscriptionBundleId: dto.subscriptionBundleId!,
                          plan: sub,
                          minimumTermLapses: await this.minimumTermLapses(
                              ctx.subscriptionId,
                              dto.subscriptionBundleId!,
                              new Date(),
                          ),
                      }),
                      ['effectiveAt'],
                      this.zone(),
                  );
            return { ...preview, mayChange: mayChangeWhatTheTenantPays(req) };
        }

        @Delete(':id')
        @UseGuards(TenantAdminGuard)
        @Leaves()
        @HttpCode(HttpStatus.OK)
        async cancel(
            @Req() req: RequestLike,
            @Param('id', new ParseUUIDPipe()) subscriptionBundleId: string,
            @Body() dto: CancelSubscriptionBundleDto = {} as CancelSubscriptionBundleDto,
        ) {
            const tenantId = this.requireTenantId(req);
            const sub = await this.requireSubscription(tenantId);
            const subscriptionId = this.requireSubscriptionPk(sub);
            // By the server's clock: a date the caller sends would let a
            // cancellation declared after a date claim it, or leave with a
            // period that is over.
            const now = new Date();
            const canceledAt = dto.canceledAt ? new Date(dto.canceledAt) : now;
            const result = await this.service.cancelBundleFromSubscription({
                tenantId,
                subscriptionId,
                subscriptionBundleId,
                canceledAt,
                now,
                expectedEffectiveAt: dto.expectedEffectiveAt
                    ? new Date(dto.expectedEffectiveAt)
                    : undefined,
                minimumTermLapses: await this.minimumTermLapses(
                    subscriptionId,
                    subscriptionBundleId,
                    now,
                ),
                // A bundle cannot be held past the plan that pays for it, and
                // the plan may have been cancelled since this was booked.
                parentEndsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                plan: sub,
            });
            const at = new Date();
            if (await this.followedByAContractAhead(tenantId, subscriptionId)) {
                return withDays(result, SUBSCRIPTION_BUNDLE_MOMENTS, this.zone());
            }
            if (await this.refreezesContract(tenantId, sub, at)) {
                await this.refreezeContract(tenantId, sub, at);
            }
            return withDays(result, SUBSCRIPTION_BUNDLE_MOMENTS, this.zone());
        }

        /**
         * The early switch to the replacement an add-on retirement names
         * (`SC-BUN-106`): at once, and at no more than the booking paid until
         * the date. The body names the version the page showed, so a
         * retirement that changed meanwhile is refused with how it stands.
         */
        @Post(':id/retirement/switch')
        @UseGuards(TenantAdminGuard)
        @HttpCode(HttpStatus.OK)
        async switchToReplacement(
            @Req() req: RequestLike,
            @Param('id', new ParseUUIDPipe()) subscriptionBundleId: string,
            @Body() dto: SwitchSubscriptionBundleDto,
        ) {
            const tenantId = this.requireTenantId(req);
            // Where add-on versions are not retired, no retirement can be
            // waiting for its date.
            if (!this.bundleSwitches) {
                throw new UnprocessableEntityException({
                    code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_NOT_PENDING,
                    message:
                        'No retirement of your version is waiting for its date, so there is nothing to switch to.',
                    params: {},
                });
            }
            const userId = this.requireUserId(req);
            const result = await this.bundleSwitches.switchNow(
                tenantId,
                subscriptionBundleId,
                dto.bundleVersionId,
            );
            await this.auditLog(req, userId, tenantId, 'SWITCH_ADD_ON_TO_RETIREMENT_REPLACEMENT', {
                subscriptionBundleId: result.subscriptionBundleId,
                fromBundleVersionId: result.fromBundleVersionId,
                toBundleVersionId: result.bundleVersionId,
                heldUntilDay: result.heldUntilDay,
            });
            return result;
        }

        /**
         * Takes the newer version offered beside the booking (`SC-BUN-107`):
         * at once for an improvement and for more for more, at the end of the
         * booking's running term for one that takes something away. The body
         * names the version the page showed, and may name the kind of offer it
         * was; the offer is read again, and a different one is refused with
         * `BUNDLE_VERSION_OFFER_CHANGED` and the offer as it stands.
         */
        @Post(':id/version-offer/accept')
        @UseGuards(TenantAdminGuard)
        @HttpCode(HttpStatus.OK)
        async acceptVersionOffer(
            @Req() req: RequestLike,
            @Param('id', new ParseUUIDPipe()) subscriptionBundleId: string,
            @Body() dto: AcceptBundleVersionOfferDto,
        ) {
            const tenantId = this.requireTenantId(req);
            const userId = this.requireUserId(req);
            // Where tenant billing does not read the bookings, no newer
            // version is offered beside them.
            if (!this.versionSwitches) {
                throw new ConflictException({
                    code: BILLING_ERROR_CODES.BUNDLE_VERSION_OFFER_CHANGED,
                    message:
                        'The offer changed since it was shown. Look at the current one before switching.',
                    params: { bundleVersionId: dto.bundleVersionId },
                    offer: null,
                });
            }
            const result = await this.versionSwitches.take(
                tenantId,
                subscriptionBundleId,
                dto.bundleVersionId,
                new Date(),
                dto.class,
            );
            await this.auditLog(
                req,
                userId,
                tenantId,
                result.immediate ? 'SWITCH_ADD_ON_VERSION' : 'SCHEDULE_ADD_ON_VERSION_SWITCH',
                {
                    subscriptionBundleId: result.subscriptionBundleId,
                    offerClass: result.class,
                    fromBundleVersionId: result.fromBundleVersionId,
                    toBundleVersionId: result.bundleVersionId,
                    takesEffectAt: result.takesEffectAt,
                },
            );
            return withDays(result, ['takesEffectAt'], this.zone());
        }

        @Post(':id/reactivate')
        @UseGuards(TenantAdminGuard)
        @HttpCode(HttpStatus.OK)
        async reactivate(
            @Req() req: RequestLike,
            @Param('id', new ParseUUIDPipe()) subscriptionBundleId: string,
            @Body() dto: ReactivateSubscriptionBundleDto = {},
        ) {
            const tenantId = this.requireTenantId(req);
            // Decided, then written under the lock on the subscription, as a
            // booking is: undoing a cancellation keeps an add-on running that
            // a conclusion reads beside its contract. The add-on runs on now,
            // so the ones it holds whole end beside it, as with a booking; it
            // is not charged again, so their rest is credited.
            const { decided, written: result } = await this.bookingLock.book(
                tenantId,
                (at) => this.decideAReactivation(tenantId, subscriptionBundleId, dto, at),
                async (undoing, tx, running) => {
                    const written = await this.service.reactivateBundle(undoing.input, tx);
                    const { bundleVersionId } = written;
                    const { beside, addOns, recorded, ahead } = undoing;
                    const undone = { kind: 'reactivation', bundleVersionId, recorded } as const;
                    await this.addOnBookings?.endWith(beside, addOns, undone, { tx, running });
                    if (ahead) {
                        const { subscriptionId } = undoing.input;
                        await this.contractsAhead?.follow(ahead, subscriptionId, tx, {
                            booked: written,
                        });
                    }
                    return written;
                },
            );
            const { sub, at, refreezes } = decided;
            if (refreezes) await this.refreezeContract(tenantId, sub, at);
            await recordChargesAfter(this.charges, tenantId, 'an add-on reactivation', this.logger);
            return withDays(result, SUBSCRIPTION_BUNDLE_MOMENTS, this.zone());
        }

        /**
         * What undoing the cancellation of `subscriptionBundleId` at `at` asks
         * of the subscription as it reads now: refused where it may not be
         * made, or the reactivation to write, the add-ons it ends, and whether
         * it re-freezes the contract.
         */
        private async decideAReactivation(
            tenantId: string,
            subscriptionBundleId: string,
            dto: ReactivateSubscriptionBundleDto,
            at: Date,
        ) {
            // Reactivating is buying again, so it closes with the till.
            const sub = await this.requireRunningSubscription(tenantId);
            const contract = await this.contractWrittenBy(tenantId, sub, at);
            // A booking cancelled out of an add-on retirement stays cancelled:
            // nothing would move it off the version retired (`SC-BUN-078`).
            const refusal = await this.bundleRetirements?.refusalToReinstate(
                this.requireSubscriptionPk(sub),
                subscriptionBundleId,
                new Date(),
            );
            if (refusal) throw new UnprocessableEntityException(refusal);
            const beside = this.besideABooking(tenantId, sub, at);
            const reactivation =
                (await this.addOnBookings?.ofReactivation(beside, subscriptionBundleId)) ?? null;
            // Checked before anything is written, as a booking is.
            if (
                reactivation?.found &&
                dto.addOnsEnding &&
                !endsTheAddOnsShown(reactivation.addOns, dto.addOnsEnding)
            ) {
                throw new ConflictException(SUBSCRIPTION_CHANGED);
            }
            const input: ReactivateBundleInput = {
                subscriptionId: this.requireSubscriptionPk(sub),
                subscriptionBundleId,
                currentPlanKey: sub.plan,
                planFeatures: sub.planVersion.features,
                planCycle: planCycleOf(sub),
                parentEndsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                plansAhead: await this.plansAheadOf(tenantId, sub, at),
                featureNeeds: await this.service.featureNeedsOf(tenantId),
                standingNames: await this.service.standingNames(),
            };
            const addOns = reactivation?.addOns ?? null;
            return { sub, at, ...contract, beside, addOns, input };
        }

        /**
         * Has what is due on the plan of `sub` and its add-ons made before one is
         * booked at `at`, and refuses where any was (`SC-CHG-055`): the page
         * showed the price beside the plan before it, no rest of an add-on that
         * is credited once it is made, or the end of one that then runs on. One
         * that cannot be made holds nobody up.
         * A cancellation undone asks for none of it: the add-on it keeps has run
         * since that date, from which the step ends what it includes, so there
         * is no rest to credit.
         */
        private async assertNothingWasDue(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            at: Date,
        ): Promise<void> {
            const { dueChanges, dueMoves, dueAddOnSteps } = this;
            const makers = { dueChanges, dueMoves, dueAddOnSteps };
            const beside = { aheadOfItsChange: false };
            if (await makesWhatWasDue(makers, tenantId, sub, at, beside)) {
                throw new ConflictException(SUBSCRIPTION_CHANGED);
            }
        }

        private requireUserId(req: RequestLike): string {
            return requireTenantUserId(req, this.auditResolvers());
        }

        private auditResolvers() {
            return {
                userId: this.userIdResolver,
                email: this.userEmailResolver,
                context: this.auditContextResolver,
            };
        }

        /**
         * Writes the audit entry of a switch, best effort: the switch is made
         * and its answer stands, so a lost entry is logged rather than turned
         * into a failure the tenant would retry.
         */
        private async auditLog(
            req: RequestLike,
            userId: string,
            tenantId: string,
            action: string,
            changes: Record<string, unknown>,
        ): Promise<void> {
            if (!this.auditService) return;
            try {
                await this.auditService.log({
                    actor: tenantActorOf(req, userId, this.auditResolvers()),
                    entity: 'SubscriptionBundle',
                    entityId: String(changes.subscriptionBundleId),
                    tenantId,
                    action,
                    changes: { tenantId, ...changes },
                });
            } catch (error) {
                this.logger.error(
                    `Writing the audit entry ${action} for tenant ${tenantId} failed.`,
                    error instanceof Error ? error.stack : String(error),
                );
            }
        }

        private requireSubscriptionPk(sub: SubscriptionUsageRecord): string {
            if (!sub.id) {
                throw new NotFoundException(
                    codedError(BILLING_ERROR_CODES.SUBSCRIPTION_PK_MISSING),
                );
            }
            return sub.id;
        }

        /**
         * Whether the booking may be cancelled without its minimum term: an
         * add-on retirement it was told of is still to take effect at `at`
         * (`SC-BUN-045`).
         */
        private async minimumTermLapses(
            subscriptionId: string,
            subscriptionBundleId: string,
            at: Date,
        ): Promise<boolean> {
            const pending = await this.bundleRetirements?.pendingForBooking(
                subscriptionId,
                subscriptionBundleId,
                at,
            );
            return Boolean(pending);
        }

        /**
         * The plans the subscription still gets to from `now` on: not one it
         * was due to reach by then with nobody to take it there.
         */
        private async plansAheadOf(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            now: Date,
        ): Promise<readonly PlanAhead[]> {
            const steps = (await this.planSteps?.dueStepsOf(tenantId, sub, now)) ?? {
                areStillToCome: true,
            };
            const { ahead } = await plansStillAheadOf(
                (subscription) => this.plansAhead.of(subscription),
                sub,
                now,
                steps,
            );
            return ahead;
        }

        private requireTenantId(req: RequestLike): string {
            const tenantId = this.tenantIdResolver(req);
            if (!tenantId) {
                throw new NotFoundException({
                    code: AUTH_ERROR_CODES.TENANT_CONTEXT_MISSING,
                    // Own words: says which of the two the request lacks, for whoever wires the sign-in.
                    message: 'No tenant ID found on the request',
                });
            }
            return tenantId;
        }

        private async requireSubscription(tenantId: string): Promise<SubscriptionUsageRecord> {
            const sub = await this.subscriptionUsage.findForTenant(tenantId);
            if (!sub) {
                throw subscriptionNotFound(tenantId);
            }
            return sub;
        }

        /**
         * The same subscription, refused once its cancellation has landed.
         *
         * A bundle is bought, priced and given a minimum term, and it grants
         * its features through the parent subscription — which grants nothing
         * once it has ended. Sold there, it is a commitment that can never
         * deliver: charged, listed, and inert.
         *
         * Reading and cancelling stay open on purpose. A tenant whose
         * subscription ended must still be able to see what they booked and
         * tidy it up; what closes is the till.
         */
        private async requireRunningSubscription(
            tenantId: string,
        ): Promise<SubscriptionUsageRecord> {
            const sub = await this.requireSubscription(tenantId);
            if (cancellationHasLanded(sub, new Date())) {
                throw new ConflictException({
                    ...codedError(BILLING_ERROR_CODES.SUBSCRIPTION_ENDED),
                    canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                });
            }
            return sub;
        }

        /**
         * Whether a change to the add-ons re-freezes the contract. Not in a
         * trial with no contract in force: the platform freezes a trial's
         * contract when it converts, as a plan change in one freezes none
         * (`contractUnlessTrialOf`). A contract the application concluded
         * during the trial is followed by its successor, so that it goes on
         * naming what is booked; one that has not begun is written again from
         * its own start instead (`ContractAheadService`).
         */
        private async refreezesContract(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            at: Date,
        ): Promise<boolean> {
            if (!this.contractFreeze || sub.status !== 'TRIAL') return true;
            return this.contractFreeze.hasContractInForce(tenantId, at);
        }

        /**
         * The contract a booking, or the undoing of a cancellation, made at
         * `at` ends in, with everything that could refuse it asked: `ahead`,
         * one that begins later and is written with the change, or the one in
         * force, re-frozen after it (`refreezes`). `recorded` says whether the
         * ends of the add-ons it holds whole are recorded for the account to
         * credit: not in a trial, which charged nothing for them.
         */
        private async contractWrittenBy(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            at: Date,
        ): Promise<{ ahead: ContractAhead | null; refreezes: boolean; recorded: boolean }> {
            const ahead = (await this.contractsAhead?.ahead(tenantId, at)) ?? null;
            if (ahead) return { ahead, refreezes: false, recorded: sub.status !== 'TRIAL' };
            const refreezes = await this.refreezesContract(tenantId, sub, at);
            await this.contractFreeze?.assertPartyFor(
                tenantId,
                refreezes ? refrozenContractOf(sub, at) : null,
            );
            return { ahead, refreezes, recorded: refreezes };
        }

        /**
         * What undoing the cancellation of `booking` would end and credit at
         * `at`, as the list states it; null where there is no cancellation
         * still to land, or the subscription it runs on has ended.
         */
        private async reactivationOf(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            booking: Pick<SubscriptionBundleRecord, 'id' | 'canceledAt' | 'canceledEffectiveAt'>,
            at: Date,
        ): Promise<AddOnsOfAChangeView | null> {
            const undoable =
                booking.canceledAt !== null &&
                booking.canceledEffectiveAt !== null &&
                booking.canceledEffectiveAt > at &&
                !cancellationHasLanded(sub, at);
            if (!undoable || !this.addOnBookings) return null;
            const { addOns } = await this.addOnBookings.ofReactivation(
                this.besideABooking(tenantId, sub, at),
                booking.id,
            );
            return addOnsViewOf(addOns);
        }

        /** The subscription a booking made at `at` is weighed beside: the plan version it is bound to. */
        private besideABooking(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            at: Date,
        ): SubscriptionBesideABooking {
            return {
                tenantId,
                subscriptionId: this.requireSubscriptionPk(sub),
                planKey: sub.plan,
                planFeatures: sub.planVersion.features,
                billingCycle: planCycleOf(sub),
                at,
                zone: this.zone(),
            };
        }

        /**
         * Whether a contract that has not begun takes in a cancellation just
         * written. The cancellation stands whatever becomes of the contract: a
         * tenant is not kept in an add-on because its contract could not be
         * written. The failure is logged, and the next change of the add-ons,
         * or the journal's next call, writes the contract from the bookings as
         * they stand.
         */
        private async followedByAContractAhead(
            tenantId: string,
            subscriptionId: string,
        ): Promise<boolean> {
            if (!this.contractsAhead) return false;
            try {
                return await this.contractsAhead.followAfterwards(tenantId, subscriptionId);
            } catch (error) {
                this.logger.error(
                    `The contract of tenant ${tenantId} that has not begun could not be written ` +
                        'again after an add-on was cancelled; it still names the add-on.',
                    error instanceof Error ? error.stack : String(error),
                );
                return true;
            }
        }

        /**
         * Re-freeze with the unchanged plan after bundle add/cancel (#61) —
         * only if the consumer has wired the ContractFreezePort.
         */
        private async refreezeContract(
            tenantId: string,
            sub: SubscriptionUsageRecord,
            at: Date,
        ): Promise<void> {
            if (!this.contractFreeze) {
                // Entitlements stay correct without the hook (the entitlement
                // service adds active bookings on top of the contract), but the
                // contract itself is not re-materialized — its line items and
                // price snapshot then no longer match the booked bundles. Warn
                // once so a missing hook does not stay invisible.
                if (!GeneratedTenantSubscriptionBundlesController.warnedAboutMissingFreeze) {
                    GeneratedTenantSubscriptionBundlesController.warnedAboutMissingFreeze = true;
                    this.logger.warn(
                        'Bundle mutation without a configured contractFreeze hook — the ' +
                            'SubscriptionContract is not re-materialized. Configure ' +
                            '`contractFreeze` in TenantBillingModule.forRoot() if this app ' +
                            'uses contracts.',
                    );
                }
                return;
            }
            // Nothing to freeze once the subscription is over. Cancelling a
            // bundle stays available there — a tenant who has left still tidies
            // up — but re-freezing would write a successor beginning today and
            // ending on a date already past: a contract whose window runs
            // backwards, added to the ledger during what is only cleanup. The
            // contract that governed this tenant was closed when they left.
            if (cancellationHasLanded(sub, at)) return;
            // Cancelling a bundle stays open on a cancelled subscription, and it
            // re-freezes: the replacement contract ends when the subscription
            // does, like the one it succeeds.
            // A booking its contract misses is written into one by the journal.
            await freezeHealedByTheJournal(
                this.contractFreeze,
                tenantId,
                { plan: sub.planVersion.planId, ...refrozenContractOf(sub, at) },
                'a bundle mutation',
                this.logger,
            );
        }
    }

    return GeneratedTenantSubscriptionBundlesController;
}
