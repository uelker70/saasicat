// An orderly retirement: an operator ends a plan version for the subscriptions
// already on it and names the version they continue on.
//
// It is the one exception to a subscription keeping its version, so the
// platform keeps it narrow. It rests on a clause in the operator's terms, which
// `config/saas.yaml` confirms; only a version no longer on sale can be retired,
// so nobody books it after the announcement; the replacement is on sale; and a
// subscription is reached at most once in twelve months. Every subscription it
// reaches is told, and keeps its version until a term end at least three
// calendar months away (`retirementReach`). The announcement and what it means
// for each subscription are written in one transaction, before anybody is told,
// so the cancellation right it opens exists exactly when the announcement does.
//
// An add-on the replacement includes whole, with the add-ons that stay, ends
// with the move at the date (`SC-SUB-061`). That refuses nothing: the preview
// counts the subscriptions it concerns as a warning, the operator announces
// without settling bookings by hand first, and a notice that waits does not
// wait for it. Each notice names the add-ons that end on its date, and those
// that cost another amount from then (`SC-SUB-062`), as they stand when it is
// told; the move decides again on the date.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    type OnModuleInit,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    CATALOG_ERROR_CODES,
    assertBillingCycle,
    calendarMonthsAfterInZone,
    installationZoneOf,
    pickedDayOf,
    type AdminActor,
    type BillingCycle,
    type BundleRepository,
    type PlanCatalogSettings,
    type PlanRepository,
    type AddOnsAtRetirement,
    type PlanVersionRow,
    type RetiredVersionRef,
    type RetirementSide,
    type VersionOfferSide,
    type RetirementAnnounced,
    type RetirementBlocker,
    type RetirementPreview,
    type RetirementReachedRow,
    type RetirementSkippedRow,
    type RetirementWarning,
    type RlsBypassPort,
    type SubscriptionBundleRepository,
    type SubscriptionNoticePort,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TransactionRunner,
    type VersionRetiredNotice,
    type VersionRetirementRepository,
    type VersionRetirementView,
    classifyVersionOffer,
    versionSale,
    type PlatformErrorCode,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import { AdminAuditService } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import {
    BUNDLE_REPOSITORY_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    type PlanVersionEndingCheck,
} from '../catalog/catalog.tokens.js';
import {
    heldAddOnMisfits,
    type AddOnHolder,
    type AddOnsAhead,
    type PlanBeside,
} from './add-on-fits-plan.js';
import { addOnsRepricedBy } from './add-on-prices-at-retirement.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { actorTagOf } from '../core/web-audit.js';
import { ContractsUnderRetirementService } from './contracts-under-retirement.service.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import {
    NOTICE_CLAIM_LEASE_MS,
    NOTICE_DELIVERY_TIMEOUT_MS,
    NoticeSender,
} from './notice-sender.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    groupByRetiredVersion,
    noticeByTodaysNames,
    remindedByRetirement,
    retirementNoticesOnRecord,
    retirementsOfItsVersion,
    subscriptionsReachedSince,
    toldOfAnotherRetirementWithinAYear,
    toldRetirementNotices,
    type RetirementNoticeOnRecord,
} from './retirement-notices.js';
import { comparedFieldsOf, planOfVersion, versionSideOf } from './version-sides.js';
import {
    progressOf,
    sameSet,
    waitReasonOf,
    type NoticeReadiness,
    type ReachedState,
} from './retirement-progress.js';
import { onceEach } from './versions-read-once.js';
import {
    RETIREMENT_REPEAT_MONTHS,
    retirementReach,
    type RetirementReach,
} from './retirement-reach.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_NOTICE_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    VERSION_RETIREMENT_REPOSITORY_TOKEN,
    VERSION_RETIREMENT_TRANSACTION_RUNNER_TOKEN,
} from './tenant-billing.tokens.js';

/** What one catch-up run did. */
export interface RetirementNoticeRun {
    readonly told: number;
    readonly failed: number;
}

/** Whether `config/saas.yaml` confirms the operator's terms carry the clause a retirement rests on. */
export function retirementTermsConfirmed(settings: PlanCatalogSettings): boolean {
    return settings.tenantBilling?.orderlyRetirement?.termsConfirmed === true;
}

@Injectable()
export class VersionRetirementService implements OnModuleInit, PlanVersionEndingCheck {
    private readonly logger = new Logger(VersionRetirementService.name);
    private readonly deliveryTimeoutMs = NOTICE_DELIVERY_TIMEOUT_MS;
    private readonly sender: NoticeSender;

    constructor(
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_NOTICE_PORT_TOKEN)
        port: SubscriptionNoticePort,
        @Inject(VERSION_RETIREMENT_REPOSITORY_TOKEN)
        private readonly retirements: VersionRetirementRepository,
        @Inject(VERSION_RETIREMENT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        // The reach is the installation's, not a tenant's: under a row policy
        // it would otherwise find nobody on the version.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // The add-ons booked on the subscriptions a retirement reaches, and the
        // versions they name: every one still running at the date has to be
        // able to run on the replacement's plan. Absent where nothing books
        // add-ons; `TenantBillingModule` refuses the one without the other.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly subscriptionBundles: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Where add-on versions are retired: a booking told of one continues
        // on the replacement, which has to run beside the new plan too.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // Provided by the module that provides this service, so required in
        // the container: a preview that weighs no add-on names none ending.
        // Null only in a service constructed directly.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOnsBeside: AddOnsBesideAChangeService | null = null,
        // Whom a retirement may tell of a price. Provided wherever this
        // service is; null only in a service constructed directly, which then
        // reaches every running subscription.
        @Inject(ContractsUnderRetirementService)
        private readonly underContract: ContractsUnderRetirementService | null = null,
        // The names the versions are compared by (`standingNamesFrom`). Provided
        // wherever this module is; null only in a service constructed directly.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: NamesOfFeatures | null = null,
    ) {
        // A retirement counts from its notice reaching somebody, so one the
        // application tells nobody of is tried again.
        this.sender = new NoticeSender(notices, port, { retriesNobody: true });
    }

    /** The installation's zone, which a notice's last day to cancel is a day in. */
    private zone(): string {
        return installationZoneOf(this.settings);
    }

    /** Refuses a wiring that could never find the subscriptions a retirement reaches. */
    onModuleInit(): void {
        // Unconfirmed terms leave retiring off, and an installation that never
        // retires is not asked for what only retiring reads.
        if (!retirementTermsConfirmed(this.settings)) return;
        if (!this.subscriptions.listBoundToVersion) {
            throw new Error(
                'Retiring versions is turned on, but the SubscriptionUsagePort has no ' +
                    '`listBoundToVersion`: the platform cannot find the subscriptions a ' +
                    'retirement reaches. Both shipped adapters have it; a port of your own adds it.',
            );
        }
        if (!this.plans.findVersionById) {
            throw new Error(
                'Retiring versions is turned on, but the PlanRepository has no `findVersionById`. ' +
                    'Both shipped adapters have it.',
            );
        }
    }

    /**
     * What retiring `retiredId` for `replacementId` would do if announced at
     * `now`. Everything that would refuse the announcement is reported as a
     * blocker rather than thrown, so the operator sees all of it at once —
     * except terms that are not confirmed, which leave retiring off altogether
     * and are refused before anything is read.
     */
    async preview(retiredId: string, replacementId: string, now: Date): Promise<RetirementPreview> {
        return readAcrossTenants(this.rlsBypass, () =>
            this.previewAcrossTenants(retiredId, replacementId, now),
        );
    }

    private async previewAcrossTenants(
        retiredId: string,
        replacementId: string,
        now: Date,
    ): Promise<RetirementPreview> {
        if (!retirementTermsConfirmed(this.settings)) {
            throw new UnprocessableEntityException({
                code: BILLING_ERROR_CODES.RETIREMENT_TERMS_NOT_CONFIRMED,
                message:
                    'Retiring a version for running subscriptions needs a clause in your terms. ' +
                    'Set tenantBilling.orderlyRetirement.termsConfirmed in config/saas.yaml once ' +
                    'they carry it.',
                params: {},
            });
        }
        if (retiredId === replacementId) {
            throw new UnprocessableEntityException({
                code: BILLING_ERROR_CODES.RETIREMENT_REPLACEMENT_IS_RETIRED,
                message: 'A version cannot be its own replacement.',
                params: {},
            });
        }
        const retired = await this.versionOf(retiredId);
        const replacement = await this.versionOf(replacementId);
        const standingNames = await standingNamesFrom(this.entitlements);
        const retiredPlan = planOfVersion(standingNames, retired.planId, retired);
        const replacementPlan = planOfVersion(standingNames, replacement.planId, replacement);
        const { changes } = classifyVersionOffer(
            comparedFieldsOf(retiredPlan),
            comparedFieldsOf(replacementPlan),
        );
        const blockers: RetirementBlocker[] = [];
        if (versionSale(retired, now).kind !== 'off-sale') {
            blockers.push(blocker(BILLING_ERROR_CODES.RETIREMENT_VERSION_ON_SALE, retired));
        }
        if (versionSale(replacement, now).kind !== 'on-sale') {
            blockers.push(
                blocker(BILLING_ERROR_CODES.RETIREMENT_REPLACEMENT_NOT_ON_SALE, replacement),
            );
        }

        const reach = await this.reachOf(retired.id, now);
        const { skipped } = reach;
        const replacementTarget = {
            planKey: replacement.planId,
            features: replacementPlan.features,
        };
        const reached: RetirementReachedRow[] = [];
        for (const row of reach.reached) {
            reached.push({
                ...row,
                ...(await this.addOnsAtTheDate(row, reach.subscriptionOf(row), replacementTarget)),
            });
        }
        if (reached.length === 0) {
            blockers.push(blocker(BILLING_ERROR_CODES.RETIREMENT_NOTHING_AFFECTED, retired));
        }
        // Continuing on a version means being billed at its price in the
        // subscription's own rhythm; where it has none, there is nothing to
        // bill, and the move cannot be made.
        const replacementSide = versionSideOf(replacement, replacementPlan);
        const unsold = reached.filter((row) => priceIn(replacementSide, row.billingCycle) === null);
        if (unsold.length > 0) {
            blockers.push(
                codedError(BILLING_ERROR_CODES.RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM, {
                    count: unsold.length,
                    planKey: replacement.planId,
                    version: replacement.version,
                }),
            );
        }
        // Continuing on a version means continuing beside its plan, with every
        // add-on still booked at the date; where one cannot run there, the
        // subscription cannot continue on it either.
        const stranded = await this.holdingWhatTheReplacementCannotCarry(
            reached,
            { planKey: replacement.planId, features: replacementPlan.features },
            (row) => cancellationLandsAt(reach.subscriptionOf(row)),
        );
        if (stranded > 0) {
            blockers.push(
                codedError(BILLING_ERROR_CODES.RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES, {
                    count: stranded,
                    planKey: replacement.planId,
                    version: replacement.version,
                }),
            );
        }
        const recent = reached.filter((row) => row.reachedRecently);
        if (recent.length > 0) {
            blockers.push(
                codedError(BILLING_ERROR_CODES.RETIREMENT_WITHIN_TWELVE_MONTHS, {
                    count: recent.length,
                }),
            );
        }
        return {
            retired: { planKey: retired.planId, ...versionSideOf(retired, retiredPlan) },
            replacement: { planKey: replacement.planId, ...replacementSide },
            changes,
            asOf: now.toISOString(),
            reached,
            skipped,
            blockers,
            warnings: addOnsEndingWarning(reached, replacement),
        };
    }

    /**
     * Announces the retirement, provided it reaches exactly the subscriptions
     * the operator was shown (`shownSubscriptionIds`): a subscription that
     * appeared or left since would otherwise be told, or not, without anybody
     * having looked. Every notice is recorded before any is sent; one that
     * cannot be sent now is sent by the next run.
     */
    async announce(
        retiredId: string,
        replacementId: string,
        shownSubscriptionIds: readonly string[],
        actor: AdminActor,
        now: Date,
    ): Promise<RetirementAnnounced> {
        // Across tenants from the first read to the last notice: the
        // transaction has to open inside the frame, and every row it writes
        // belongs to a tenant the operator's request is not scoped to.
        return readAcrossTenants(this.rlsBypass, () =>
            this.announceAcrossTenants(retiredId, replacementId, shownSubscriptionIds, actor, now),
        );
    }

    private async announceAcrossTenants(
        retiredId: string,
        replacementId: string,
        shownSubscriptionIds: readonly string[],
        actor: AdminActor,
        now: Date,
    ): Promise<RetirementAnnounced> {
        const preview = await this.previewAcrossTenants(retiredId, replacementId, now);
        const [first] = preview.blockers;
        if (first) {
            throw new UnprocessableEntityException({ ...first, blockers: preview.blockers });
        }
        if (
            !sameSet(
                preview.reached.map((row) => row.subscriptionId),
                shownSubscriptionIds,
            )
        ) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.RETIREMENT_PREVIEW_CHANGED,
                message:
                    'The subscriptions this retirement reaches changed since they were shown. ' +
                    'Look at them again before announcing it.',
                params: {},
                preview,
            });
        }

        const retirement = await this.transactions.run(async (tx) => {
            const created = await this.retirements.create(
                {
                    retired: refOf(preview.retired),
                    replacement: refOf(preview.replacement),
                    announcedAt: now,
                    announcedBy: actorTagOf(actor),
                },
                tx,
            );
            const recorded = await this.notices.record(
                preview.reached.map((row) => {
                    const notice = noticeOf(created.id, preview, row);
                    return { ...keyOf(notice), content: notice };
                }),
                now,
                tx,
            );
            // A notice is kept once per subscription and retired version, so
            // one already there was written by another announcement of this
            // version — one that ran beside this one and passed the same
            // twelve-month check before either had written. Thrown inside the
            // transaction, so this announcement is not kept either.
            const alreadyReached = preview.reached.length - recorded;
            if (alreadyReached > 0) {
                throw new ConflictException(
                    codedError(BILLING_ERROR_CODES.RETIREMENT_WITHIN_TWELVE_MONTHS, {
                        count: alreadyReached,
                    }),
                );
            }
            return created;
        });
        // From here on the retirement is announced, whatever fails: what is
        // left is reported, not thrown, so the operator is not told it failed
        // when it did not.
        try {
            await this.audit?.log({
                actor,
                entity: 'PlanVersion',
                entityId: retirement.retired.planVersionId,
                action: 'PLAN_VERSION_RETIRE',
                changes: {
                    retirementId: retirement.id,
                    replacementPlanVersionId: retirement.replacement.planVersionId,
                    subscriptions: preview.reached.length,
                },
            });
        } catch (error) {
            // The announcement row names who made it and when; the audit entry
            // is the second record of it, and its loss is said loudly.
            this.logger.error(
                `Retirement ${retirement.id} is announced, but writing its audit entry failed.`,
                error instanceof Error ? error.stack : String(error),
            );
        }

        let told = 0;
        let failed = 0;
        for (const row of preview.reached) {
            const notice = noticeOf(retirement.id, preview, row);
            const outcome = await this.sender.tell(
                notice,
                keyOf(notice).subject,
                this.deliveryTimeoutMs,
            );
            if (outcome === 'told') told += 1;
            // Told to nobody is not told: the next run tries again, as it
            // does a notice the application could not send.
            if (outcome === 'failed' || outcome === 'untold') failed += 1;
        }
        return { retirement, told, failed };
    }

    /**
     * Sends every retirement notice that is recorded and has reached nobody
     * yet. A retirement counts from its notice reaching the subscriber
     * (`SC-SUB-038`), so a notice sent now names the date counted from now —
     * the first end of a term at least three calendar months away — and the
     * last day to cancel with it, from the subscription as it stands. One that
     * has left the version, or that the retirement no longer reaches, is not
     * told: its notice stays on record, unsent. Nor, while they last, is one
     * whose replacement could not carry the subscription's add-ons at its date,
     * or one whose subscription was told of another retirement within twelve
     * months: those wait. One the application tells nobody of counts as
     * neither told nor failed here: the next run tries it again, and it is
     * said in the log once a day, not by every run.
     */
    async sendUndelivered(now: Date): Promise<RetirementNoticeRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            let told = 0;
            let failed = 0;
            // `now` is when the run began; each notice counts from the moment
            // it is sent, which the ones before it may have pushed back.
            const started = Date.now();
            const sendingAt = () => new Date(now.getTime() + (Date.now() - started));
            const staleBefore = new Date(now.getTime() - NOTICE_CLAIM_LEASE_MS);
            const waiting = await this.notices.listUndelivered('version-retired', staleBefore);
            const byVersion = groupByRetiredVersion(
                waiting.map((record) => record.content as VersionRetiredNotice),
            );
            for (const [retiredId, notices] of byVersion) {
                const onIt = await this.boundTo(retiredId);
                for (const stored of notices) {
                    const sub = onIt.get(stored.subscriptionId);
                    let notice: VersionRetiredNotice | null;
                    try {
                        notice = await this.noticeToSend(stored, sub, sendingAt());
                    } catch (error) {
                        // One subscription whose state cannot be read waits
                        // for the next run; the others are told.
                        this.logger.error(
                            `The retirement notice to subscription ${stored.subscriptionId} of ` +
                                `tenant ${stored.tenantId} could not be put together; the next ` +
                                `run tries again: ${String(error)}`,
                        );
                        failed += 1;
                        continue;
                    }
                    if (!notice) continue;
                    const outcome = await this.sender.tell(
                        notice,
                        retiredId,
                        this.deliveryTimeoutMs,
                    );
                    if (outcome === 'told') told += 1;
                    if (outcome === 'failed') failed += 1;
                }
            }
            return { told, failed };
        });
    }

    /**
     * The notice a waiting one goes out as at `at`, counted from then — its
     * date, its last day to cancel and what happens to the add-ons on that date
     * as they stand now, its versions by the names features go by today — or null
     * where it waits on (`readinessOf`).
     */
    private async noticeToSend(
        recorded: VersionRetiredNotice,
        sub: SubscriptionUsageRecord | undefined,
        at: Date,
    ): Promise<VersionRetiredNotice | null> {
        const stored = noticeByTodaysNames(await standingNamesFrom(this.entitlements), recorded);
        const readiness = await this.readinessOf(stored, sub, at);
        if (!sub || !('ready' in readiness)) return null;
        const { billingCycle, effectiveAt, lastDayToCancel } = readiness.ready;
        const notice = {
            ...stored,
            billingCycle,
            effectiveAt: effectiveAt.toISOString(),
            lastDayToCancel,
        };
        return { ...notice, ...(await this.addOnsAtTheDate(notice, sub, notice.replacement)) };
    }

    /**
     * What the move does, at the date `reached` names, to the add-ons beside
     * `sub` as they stand now: those the replacement's plan includes whole
     * then, with those that stay, as the move would end them; those cancelled
     * for a later day that the store cannot bring forward, read as a change
     * scheduled for that date reads them (`SC-SUB-061`); and those that run on
     * and cost another amount beside its plan (`SC-SUB-062`).
     */
    async addOnsAtTheDate(
        reached: Pick<
            VersionRetiredNotice,
            'tenantId' | 'subscriptionId' | 'billingCycle' | 'effectiveAt'
        >,
        sub: SubscriptionUsageRecord,
        replacement: { readonly planKey: string; readonly features: readonly string[] },
    ): Promise<AddOnsAtRetirement> {
        const at = new Date(reached.effectiveAt);
        const ended = await this.addOnsEndedByTheMove(reached, sub, replacement, at);
        const endsWithTheMove = new Set(
            ended.addOnsEnding.map(({ subscriptionBundleId }) => subscriptionBundleId),
        );
        const bookings =
            (await this.subscriptionBundles?.listActiveBySubscription(
                reached.subscriptionId,
                at,
            )) ?? [];
        return {
            ...ended,
            addOnsRepriced: this.bundles
                ? await addOnsRepricedBy(
                      { planKey: replacement.planKey, at },
                      sub,
                      bookings.filter(({ id }) => !endsWithTheMove.has(id)),
                      {
                          versions: this.bundles,
                          told: (await this.addOnsAhead?.of(reached.subscriptionId)) ?? [],
                          timeZone: this.zone(),
                      },
                  )
                : [],
        };
    }

    private async addOnsEndedByTheMove(
        reached: Pick<VersionRetiredNotice, 'tenantId' | 'subscriptionId' | 'billingCycle'>,
        sub: SubscriptionUsageRecord,
        replacement: { readonly planKey: string; readonly features: readonly string[] },
        at: Date,
    ): Promise<Omit<AddOnsAtRetirement, 'addOnsRepriced'>> {
        if (!this.addOnsBeside) return { addOnsEnding: [], addOnsOverlapping: [] };
        const { billingCycle } = reached;
        assertBillingCycle(billingCycle, `The subscription ${reached.subscriptionId}`);
        const addOns = await this.addOnsBeside.ofScheduledVersionChange({
            tenantId: reached.tenantId,
            subscription: { id: reached.subscriptionId, plan: sub.plan, billingCycle },
            target: { planKey: replacement.planKey, features: replacement.features },
            at,
            chargeNet: 0,
            zone: this.zone(),
        });
        return {
            addOnsEnding: addOns.addOnsEnding.map(
                ({ subscriptionBundleId, bundleName, coveredBy }) => ({
                    subscriptionBundleId,
                    bundleName,
                    coveredBy,
                }),
            ),
            addOnsOverlapping: addOns.addOnsOverlapping,
        };
    }

    /**
     * The retirement that reaches the subscription and has not taken effect at
     * `now`, or null. What it says is what the subscriber was told, by the
     * names features go by today (`noticeByTodaysNames`), and only once it was:
     * a notice that has reached nobody sets no date (`SC-SUB-038`).
     * One the subscription has already left the retired version for — a newer
     * version taken, say — no longer reaches it.
     */
    async pendingFor(
        subscription: {
            readonly id: string;
            readonly planVersion?: { readonly id: string } | null;
        },
        now: Date,
    ): Promise<VersionRetiredNotice | null> {
        const told = await this.toldRetirementsOf(subscription);
        const pending = told.find((notice) => new Date(notice.effectiveAt) > now);
        if (!pending) return null;
        return noticeByTodaysNames(await standingNamesFrom(this.entitlements), pending);
    }

    /**
     * The retirements of the version the subscription is bound to whose notice
     * reached it, whatever their date: until the move has run, the
     * subscription is still on that version and each of them still moves it.
     */
    async toldRetirementsOf(subscription: {
        readonly id: string;
        readonly planVersion?: { readonly id: string } | null;
    }): Promise<VersionRetiredNotice[]> {
        if (!subscription.planVersion?.id) return [];
        return retirementsOfItsVersion(
            toldRetirementNotices(await this.notices.listForSubscription(subscription.id)),
            subscription,
        );
    }

    /**
     * Every announcement, the most recent first, with how far it has come
     * (`SC-SUB-033`): counted over the subscriptions it reached, from where
     * each one is now — not told yet among them (`SC-SUB-038`) — and how many
     * of them were reminded (`SC-SUB-034`).
     */
    async list(now = new Date()): Promise<VersionRetirementView[]> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const [retirements, told, reminded] = await Promise.all([
                this.retirements.list(),
                this.allNotices(),
                remindedByRetirement(this.notices, 'version-retirement-reminder'),
            ]);
            const stillOn = new Map<string, Promise<Map<string, SubscriptionUsageRecord>>>();
            const onVersion = (planVersionId: string) => {
                let found = stillOn.get(planVersionId);
                if (!found) {
                    found = this.boundTo(planVersionId);
                    stillOn.set(planVersionId, found);
                }
                return found;
            };
            return Promise.all(
                retirements.map(async (retirement) => {
                    const onIt = await onVersion(retirement.retired.planVersionId);
                    const states = await Promise.all(
                        told
                            .filter(({ notice }) => notice.retirementId === retirement.id)
                            .map((onRecord) => this.stateOf(onRecord, onIt, now)),
                    );
                    return {
                        ...retirement,
                        progress: {
                            ...progressOf(states, now),
                            reminded: reminded.get(retirement.id) ?? 0,
                        },
                    };
                }),
            );
        });
    }

    /**
     * Refuses ending a version while subscriptions a retirement reached still
     * move onto it (`SC-PLAN-029`): the move binds the replacement, and nothing
     * binds a version that has ended. While one has not been told yet — its
     * date counts from its notice reaching it, so it is not set — or is past
     * its date and still to move, a move the run could not make yet, it cannot
     * end at all (`SC-SUB-038`); otherwise it may end from the day after the
     * last of their dates, which leaves the run a day to catch up.
     */
    async assertMayEnd(versionId: string, endsAt: Date, now = new Date()): Promise<void> {
        await readAcrossTenants(this.rlsBypass, async () => {
            const onto = (await this.allNotices()).filter(
                ({ notice }) => notice.replacement.planVersionId === versionId,
            );
            const stillToMove: RetirementNoticeOnRecord[] = [];
            for (const retiredId of new Set(
                onto.map(({ notice }) => notice.retired.planVersionId),
            )) {
                const bound = await this.boundTo(retiredId);
                for (const onRecord of onto) {
                    const { notice } = onRecord;
                    if (notice.retired.planVersionId !== retiredId) continue;
                    const sub = bound.get(notice.subscriptionId);
                    if (sub && !cancellationHasLanded(sub, new Date(notice.effectiveAt))) {
                        stillToMove.push(onRecord);
                    }
                }
            }
            if (stillToMove.length === 0) return;
            const [{ notice: first }] = stillToMove as [RetirementNoticeOnRecord];
            const { replacement } = first;
            // A notice that has reached nobody has no date yet: once it is
            // told, the date counts from then, and could lie past any end.
            const untold = stillToMove.filter((onRecord) => !onRecord.told);
            if (untold.length > 0) {
                throw new UnprocessableEntityException(
                    codedError(CATALOG_ERROR_CODES.PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED, {
                        count: untold.length,
                        version: replacement.version,
                        planKey: replacement.planKey,
                    }),
                );
            }
            const toMove = stillToMove.map((onRecord) => onRecord.notice);
            const overdue = toMove.filter((notice) => new Date(notice.effectiveAt) <= now);
            if (overdue.length > 0) {
                throw new UnprocessableEntityException(
                    codedError(CATALOG_ERROR_CODES.PLAN_TERMINATE_WHILE_MOVES_OVERDUE, {
                        count: overdue.length,
                        version: replacement.version,
                        planKey: replacement.planKey,
                    }),
                );
            }
            const last = Math.max(...toMove.map((n) => new Date(n.effectiveAt).getTime()));
            const earliest = new Date(startOfUtcDay(last) + DAY_MS);
            if (endsAt >= earliest) return;
            throw new UnprocessableEntityException({
                code: CATALOG_ERROR_CODES.PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES,
                message:
                    `Subscriptions still move to version ${replacement.version} of ` +
                    `${replacement.planKey}, so it can end on ` +
                    `${pickedDayOf(earliest)} at the earliest.`,
                params: {
                    version: replacement.version,
                    planKey: replacement.planKey,
                    date: pickedDayOf(earliest),
                },
                dayParams: ['date'],
            });
        });
    }

    /** Every retirement notice on record, as it was told, and whether it was. */
    private allNotices(): Promise<RetirementNoticeOnRecord[]> {
        return retirementNoticesOnRecord(this.notices);
    }

    /** The subscriptions on a version, by id. */
    private async boundTo(planVersionId: string): Promise<Map<string, SubscriptionUsageRecord>> {
        // `onModuleInit` refused a port without it where retiring is on, and a
        // notice exists only where it was.
        const rows = await this.subscriptions.listBoundToVersion!(planVersionId);
        return new Map(rows.map((row) => [row.subscription.id, row.subscription]));
    }

    private async versionOf(id: string): Promise<PlanVersionRow> {
        // `onModuleInit` refused a repository without it.
        const version = await this.plans.findVersionById!(id);
        if (!version) {
            throw new NotFoundException(
                codedError(CATALOG_ERROR_CODES.PLAN_VERSION_NOT_FOUND, { versionId: id }),
            );
        }
        return version;
    }

    /**
     * How many of the subscriptions reached hold, at their date, an add-on that
     * cannot run beside the replacement's plan in the rhythm they are billed in
     * then.
     */
    private async holdingWhatTheReplacementCannotCarry(
        reached: readonly RetirementReachedRow[],
        replacement: Pick<PlanBeside, 'planKey' | 'features'>,
        endsAt: (row: RetirementReachedRow) => Date | null,
    ): Promise<number> {
        // The add-on versions are read once for every subscription reached.
        const versions = onceEach(this.bundles);
        let holding = 0;
        for (const row of reached) {
            // SAFETY: `reachOf` writes each row's rhythm from `retirementReach`, a
            // BillingCycle; the row's type widens it to a string for the preview.
            const plan = { ...replacement, billingCycle: row.billingCycle as BillingCycle };
            const at = new Date(row.effectiveAt);
            const subscription = { id: row.subscriptionId, endsAt: endsAt(row) };
            if (await this.holdsWhatThePlanCannotCarry(subscription, plan, at, versions)) {
                holding += 1;
            }
        }
        return holding;
    }

    /**
     * Whether a notice not told yet can go out at `at`, with the reach it then
     * says; or why it waits. The retirement may no longer reach the
     * subscription, one that runs without a contract by now among them
     * (`SC-SUB-055`); the add-ons may have changed while it waited, and it says
     * what happens only where the replacement's plan can carry them at the
     * date (`SC-SUB-037`); and a subscription told of another retirement within
     * twelve months is told of this one once those are over (`SC-BUN-041`).
     * The run sends on the answer, and the operator's list counts it.
     */
    private async readinessOf(
        stored: VersionRetiredNotice,
        sub: SubscriptionUsageRecord | undefined,
        at: Date,
    ): Promise<NoticeReadiness<Extract<RetirementReach, { reached: true }>>> {
        const reach = sub ? retirementReach(sub, at, this.zone()) : null;
        if (!sub || !reach?.reached) return { waits: 'noLongerReached' };
        const withoutContract = await this.underContract?.runningWithoutOne(at, [stored.tenantId]);
        if (withoutContract?.(stored.tenantId, sub)) return { waits: 'noLongerReached' };
        if (
            await this.holdsWhatThePlanCannotCarry(
                { id: stored.subscriptionId, endsAt: cancellationLandsAt(sub) },
                {
                    planKey: stored.replacement.planKey,
                    billingCycle: reach.billingCycle,
                    features: stored.replacement.features,
                },
                reach.effectiveAt,
            )
        ) {
            return { waits: 'doesNotFit' };
        }
        if (
            await toldOfAnotherRetirementWithinAYear(
                this.notices,
                stored.subscriptionId,
                stored.retired.planVersionId,
                at,
                this.zone(),
            )
        ) {
            return { waits: 'twelveMonths' };
        }
        return { ready: reach };
    }

    /**
     * Where one subscription a retirement reached stands at `now`: and, where
     * its notice is not told yet while it is still on the version and running,
     * why that notice waits.
     */
    private async stateOf(
        { notice, told }: RetirementNoticeOnRecord,
        stillOn: ReadonlyMap<string, SubscriptionUsageRecord>,
        now: Date,
    ): Promise<ReachedState> {
        const sub = stillOn.get(notice.subscriptionId);
        const effectiveAt = new Date(notice.effectiveAt);
        const endsBeforeItMoves = Boolean(sub && cancellationHasLanded(sub, effectiveAt));
        const state = { stillOn: Boolean(sub), endsBeforeItMoves, told, effectiveAt };
        if (told || !sub || endsBeforeItMoves) return state;
        return { ...state, waitsBecause: waitReasonOf(await this.readinessOf(notice, sub, now)) };
    }

    /**
     * Whether the subscription holds, at `at`, an add-on that cannot run beside
     * `plan` — the version it is on, or the one it was told it continues on.
     */
    private async holdsWhatThePlanCannotCarry(
        subscription: AddOnHolder,
        plan: PlanBeside,
        at: Date,
        versions = onceEach(this.bundles),
    ): Promise<boolean> {
        const bookings = this.subscriptionBundles;
        if (!bookings) return false;
        const held = await heldAddOnMisfits(
            bookings,
            versions,
            subscription,
            plan,
            at,
            (await this.addOnsAhead?.of(subscription.id)) ?? [],
        );
        return held.length > 0;
    }

    /** Which subscriptions on the version a retirement now reaches, and which it does not. */
    private async reachOf(
        planVersionId: string,
        now: Date,
    ): Promise<{
        /** Without the add-ons each holds: those are read against the replacement. */
        reached: Omit<RetirementReachedRow, keyof AddOnsAtRetirement>[];
        skipped: RetirementSkippedRow[];
        /** The subscription a row reached is about, as it was read. */
        subscriptionOf(row: Pick<RetirementReachedRow, 'subscriptionId'>): SubscriptionUsageRecord;
    }> {
        // `onModuleInit` refused a port without it.
        const bound = await this.subscriptions.listBoundToVersion!(planVersionId);
        const recently = await subscriptionsReachedSince(
            this.notices,
            calendarMonthsAfterInZone(now, -RETIREMENT_REPEAT_MONTHS, this.zone()),
        );
        // Told of this version's retirement already, by an earlier announcement:
        // that one stands, and its notice is the one the subscription keeps. At
        // most one per subscription and version retired, so this grows with
        // subscriptions and years, not with runs.
        const told = new Set(
            (await this.notices.listOfKindSince('version-retired', new Date(0)))
                .filter((notice) => notice.subject === planVersionId)
                .map((notice) => notice.subscriptionId),
        );
        const withoutContract = await this.underContract?.runningWithoutOne(
            now,
            bound.map(({ tenantId }) => tenantId),
        );
        const reached: Omit<RetirementReachedRow, keyof AddOnsAtRetirement>[] = [];
        const skipped: RetirementSkippedRow[] = [];
        for (const { tenantId, subscription } of bound) {
            if (told.has(subscription.id)) {
                skipped.push({ tenantId, subscriptionId: subscription.id, reason: 'already-told' });
                continue;
            }
            const reach = retirementReach(subscription, now, this.zone());
            if (!reach.reached) {
                skipped.push({ tenantId, subscriptionId: subscription.id, reason: reach.reason });
                continue;
            }
            if (withoutContract?.(tenantId, subscription)) {
                skipped.push({ tenantId, subscriptionId: subscription.id, reason: 'no-contract' });
                continue;
            }
            reached.push({
                tenantId,
                subscriptionId: subscription.id,
                status: subscription.status,
                billingCycle: reach.billingCycle,
                effectiveAt: reach.effectiveAt.toISOString(),
                lastDayToCancel: reach.lastDayToCancel,
                reachedRecently: recently.has(subscription.id),
            });
        }
        const byId = new Map(bound.map(({ subscription }) => [subscription.id, subscription]));
        return {
            reached,
            skipped,
            subscriptionOf: ({ subscriptionId }) =>
                // SAFETY: every row reached is built from a subscription in `bound`.
                byId.get(subscriptionId) as SubscriptionUsageRecord,
        };
    }
}

/** A version's net price in `billingCycle`, or null where it is not sold in that rhythm. */
function priceIn(side: VersionOfferSide, billingCycle: string): number | null {
    return billingCycle === 'YEARLY' ? side.yearlyNet : side.monthlyNet;
}

function refOf(side: RetirementSide): RetiredVersionRef {
    return { planVersionId: side.planVersionId, planKey: side.planKey, version: side.version };
}

function blocker(code: PlatformErrorCode, version: PlanVersionRow): RetirementBlocker {
    return codedError(code, { planKey: version.planId, version: version.version });
}

function noticeOf(
    retirementId: string,
    preview: RetirementPreview,
    row: RetirementReachedRow,
): VersionRetiredNotice {
    return {
        kind: 'version-retired',
        tenantId: row.tenantId,
        subscriptionId: row.subscriptionId,
        retirementId,
        retired: preview.retired,
        replacement: preview.replacement,
        changes: preview.changes,
        billingCycle: row.billingCycle,
        effectiveAt: row.effectiveAt,
        lastDayToCancel: row.lastDayToCancel,
        addOnsEnding: row.addOnsEnding,
        addOnsOverlapping: row.addOnsOverlapping,
        addOnsRepriced: row.addOnsRepriced,
    };
}

/**
 * The warning that the move ends an add-on for some of the subscriptions
 * reached, counted; none where it ends none. It refuses nothing.
 */
function addOnsEndingWarning(
    reached: readonly RetirementReachedRow[],
    replacement: PlanVersionRow,
): RetirementWarning[] {
    const count = reached.filter((row) => row.addOnsEnding.length > 0).length;
    if (count === 0) return [];
    return [
        codedError(BILLING_ERROR_CODES.RETIREMENT_REPLACEMENT_ENDS_ADD_ONS, {
            count,
            planKey: replacement.planId,
            version: replacement.version,
        }),
    ];
}

/**
 * Where a retirement notice is kept: once per subscription and retired version,
 * whichever announcement made it. Two announcements of one version that run
 * side by side therefore meet on the same rows, and the store keeps the first.
 */
function keyOf(notice: VersionRetiredNotice) {
    return {
        tenantId: notice.tenantId,
        subscriptionId: notice.subscriptionId,
        kind: notice.kind,
        subject: notice.retired.planVersionId,
    };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfUtcDay(ms: number): number {
    return ms - (ms % DAY_MS);
}
