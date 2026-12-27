// EntitlementService — Slice B: NestJS service with DI, LRU cache,
// repository ports + transactional `enforceLimit`.
//
// Slice A (aggregation.ts + plan-resolution.ts) provides the pure functions;
// this service orchestrates them with the consumer adapters (Subscription/
// PlanVersion repositories, TransactionRunner) and an in-memory cache.

import {
    Inject,
    Injectable,
    InternalServerErrorException,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import type {
    BundleRepository,
    DiscoverySnapshot,
    FeatureWithdrawalRecord,
    FeatureWithdrawalRepository,
    PlanCatalog,
    PlanCatalogSettings,
    PlanVersionRepository,
    PlanVersionRow,
    RlsBypassPort,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionContractRepository,
    SubscriptionRecord,
    SubscriptionRepository,
    TransactionContext,
    TransactionRunner,
} from '@saasicat/core';
import {
    BILLING_ERROR_CODES,
    dayInZone,
    featuresWithdrawnAt,
    installationZoneOf,
    nextWithdrawalChange,
} from '@saasicat/core';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import {
    PLAN_CATALOG_SETTINGS_TOKEN,
    PLAN_CATALOG_SOURCE_TOKEN,
} from '../billing/plan-catalog.module.js';
import type { PlanCatalogSource } from '../billing/plan-catalog-source.js';
import { isFeaturePlannedOnly } from '../billing/plan-helpers.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../billing/subscription-bundles.tokens.js';
import { FEATURE_WITHDRAWAL_REPOSITORY_TOKEN } from '../billing/tenant-billing.tokens.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import { codedError } from '../errors/coded-error.js';
import { cancellationHasLanded, cancellationLandsAt } from './landed-cancellation.js';
import {
    aggregateLimits,
    contractBundleVersionIds,
    contractLimits,
    filterPlannedOnlyFeatures,
    isCancellationDeclared,
    mergeSubscriptionBundlesIntoLimits,
} from './aggregation.js';
import {
    buildReplacedByIndex,
    expandReplacedFeatures,
    featuresAsGranted,
    namesAsWritten,
    standingNamesBy,
    type FeaturesAsGranted,
    type ReplacedByIndex,
    type StandingNames,
} from './feature-aliases.js';
import { LimitExceededError } from './limit-exceeded-error.js';
import { arrangementPlanOf } from './arrangement-plan.js';
import { bookedAddOn } from './booked-add-on.js';
import { addOnsTheContractRecords } from './recorded-add-ons.js';
import { resolveEntitlementPlan, type EntitlementResolutionConfig } from './plan-resolution.js';
import {
    ENTITLEMENT_RESOLUTION_CONFIG_TOKEN,
    PLAN_VERSION_REPOSITORY_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
    TRANSACTION_RUNNER_TOKEN,
} from './entitlement.tokens.js';
import type {
    EffectiveLimits,
    PlanVersionSnapshot,
    SubscriptionBundleSnapshot,
    SubscriptionLimitsInput,
} from './entitlement.types.js';
import { subscriptionNotFound } from '../billing/subscription-not-found.js';

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 1_000;

interface CacheEntry {
    value: EffectiveLimits;
    expiresAt: number;
}

/** Limits, and the first date still to come on which they change by themselves. */
interface LimitsAnswer {
    limits: EffectiveLimits;
    /** The earliest end still to come among the add-ons counted, or null. */
    nextBookingEnd: Date | null;
    /** The add-ons left out of `limits` because their cancellation is declared. */
    leftOutBundleVersionIds: string[];
    /** The first moment still to come at which a withdrawal takes effect or ends, or null. */
    nextWithdrawalChange: Date | null;
}

/** What a contract frozen at a moment records as its entitlements. */
export interface ContractLimits {
    limits: EffectiveLimits;
    /**
     * The add-ons left out of `limits` because their cancellation is declared.
     * The contract names them in its snapshot, so that their bookings grant
     * them until their effective date and a reader knows the snapshot does not.
     */
    leftOutBundleVersionIds: string[];
}

/** A change of plan, plan version or rhythm, as the limits it leaves are asked for. */
export interface ChangeOfThePlan {
    /** The plan version it binds; null where it keeps the one bound, a change of rhythm alone. */
    readonly binds: PlanVersionSnapshot | null;
    /** The add-ons still running when it takes effect, each on the version it runs on then. */
    readonly addOns: readonly SubscriptionBundleSnapshot[];
}

/**
 * What a tenant is granted that neither its plan nor an add-on brings, and how
 * any feature reads as a grant.
 */
export interface GrantsBesideThePlan extends FeaturesAsGranted {
    /** The features agreed for the tenant alone (`customLimits`). */
    readonly agreed: readonly string[];
}

interface AnswerOptions {
    /**
     * Answers what a contract frozen now records: the add-ons whose
     * cancellation is declared left out, the contract in force not read — a
     * successor is measured without the agreement it replaces — and the plan
     * booked rather than an arrangement's (`resolveEntitlementPlan`'s `forContract`).
     */
    freezing?: boolean;
    /** Answers without the subscription's bookings: none of them is the answer's to grant. */
    withoutBookings?: boolean;
    /** The feature withdrawals on record, read once for the answer. */
    withdrawals?: readonly FeatureWithdrawalRecord[];
}

export interface EnforceLimitInput<T> {
    /** Tenant whose subscription is checked. */
    tenantId: string;
    /** Quota key from saas.yaml (`users`, `vehicles`, `storageGb`, …). */
    dimension: string;
    /**
     * Counter for the units currently consumed within the transaction.
     * The consumer counts e.g. `users WHERE tenantId AND deletedAt IS NULL`.
     */
    currentUsage: (tx: TransactionContext, tenantId: string) => Promise<number>;
    /**
     * Inserts the new row(s). Only executed when the limit is not exceeded
     * after the increment.
     */
    insert: (tx: TransactionContext) => Promise<T>;
    /**
     * Increment that `insert` adds to the usage. Default 1
     * (USERS/VEHICLES — one row per insert). For STORAGE inserts the caller
     * can pass variable GB values through, so that even a 10 GB file blocks
     * against a 1 GB limit.
     */
    delta?: number;
    /** Override for tests; default `new Date()`. */
    now?: Date;
}

@Injectable()
export class EntitlementService {
    // Map preserves insert order — on a hit the entry is removed and
    // re-inserted (LRU). The TTL is a safety net for forgotten
    // invalidations — 60s is enough, because limits generally only change
    // through mutations, not through time (a pending plan's effective date
    // is day-granular).
    private readonly cache = new Map<string, CacheEntry>();
    // Invalidations so far, all tenants' and each tenant's. An answer is
    // written to the cache only where neither moved while it was computed: a
    // computation that read before a mutation and finishes after its
    // invalidation would otherwise put back the answer the invalidation
    // removed, for up to the TTL.
    private generation = 0;
    private readonly tenantGenerations = new Map<string, number>();

    // #39 — replaces alias index, built lazily from the boot-static snapshot;
    // throws on replaces cycles (a clear error instead of an infinite loop).
    private replacedByIndex: ReplacedByIndex | null = null;

    constructor(
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        @Inject(SUBSCRIPTION_REPOSITORY_TOKEN)
        private readonly subscriptions: SubscriptionRepository,
        @Inject(PLAN_VERSION_REPOSITORY_TOKEN)
        private readonly planVersions: PlanVersionRepository,
        @Inject(TRANSACTION_RUNNER_TOKEN)
        private readonly tx: TransactionRunner,
        @Optional()
        @Inject(ENTITLEMENT_RESOLUTION_CONFIG_TOKEN)
        private readonly resolutionConfig: EntitlementResolutionConfig | null = null,
        // P11.7.3 — SubscriptionBundle aggregation. Optional, so that apps
        // without bundle bookings keep using the service unchanged.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly subscriptionBundles: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly subscriptionContracts: SubscriptionContractRepository | null = null,
        // #39 — replaces aliases: contracts with an old feature key also
        // grant the new feature. Optional, so that apps without a
        // DiscoveryModule keep using the service unchanged (then no alias
        // resolution).
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discoverySnapshot: DiscoverySnapshot | null = null,
        // Where features are withdrawn for a reason outside the platform.
        // Optional: an installation that does not offer it withdraws nothing.
        @Optional()
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly featureWithdrawals: FeatureWithdrawalRepository | null = null,
        // The zone the day a refusal names is read in, and the first period of
        // a scheduled change counted in; UTC where the file names none, or
        // where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Where `computeLimits` reads under row-level security. Absent only
        // where the module is wired by hand without one in scope; the reads
        // then run in the caller's frame.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    // ---------------------------------------------------------------------
    // Read path — for FeatureGuard, sidebar hooks, GET /billing/entitlement
    // ---------------------------------------------------------------------

    /**
     * The tenant's effective limits, answered from the cache for up to
     * `CACHE_TTL_MS`. A caller that has already read the catalogue for its own
     * operation passes it as `catalog`: the answer is then computed against
     * that reading and kept out of the cache in both directions — not taken
     * from it, and not written to it, since a reading the caller holds may be
     * older than the one everybody else should be answered from.
     *
     * The tenant's subscription and everything read with it — its contract in
     * force, its add-on bookings — are read through the bypass where one is
     * bound (`SC-SEC-022`), by the tenant asked about, in one frame. A feature
     * guard asks before the application's interceptor opens the tenant's
     * frame, where a policy does not see the request's tenant; read through
     * the bypass, the limits are the same in a guard, a handler and a job,
     * whether or not they are cached. One frame, so that a subscription is
     * never measured without the contract a policy would hide beside it.
     */
    async computeLimits(
        tenantId: string,
        now = new Date(),
        catalog?: PlanCatalog,
    ): Promise<EffectiveLimits> {
        if (!catalog) {
            const cached = this.readCache(tenantId, now.getTime());
            if (cached) return cached;
        }

        const startedAt = this.generationOf(tenantId);
        const { sub, answer } = await readAcrossTenants(this.rlsBypass, async () => {
            const subscription = await this.requireSubscription(tenantId);
            const withdrawals = await this.withdrawalsOnRecord();
            const reading = catalog ?? (await this.catalogs.current());
            return {
                sub: subscription,
                answer: await this.answerFor(subscription, now, reading, undefined, {
                    withdrawals,
                }),
            };
        });
        if (catalog) return answer.limits;
        // A cached answer may not outlive the cancellation it was computed
        // before — the subscription's or an add-on's — nor the moment a
        // withdrawal takes effect or is lifted. Every other thing that changes
        // these limits is a mutation, and every mutation invalidates the entry;
        // a date arriving is not a mutation, so nothing would have cleared it
        // and the old features would be granted for up to a further minute past
        // the end.
        if (this.generationOf(tenantId) === startedAt) {
            this.writeCache(
                tenantId,
                answer.limits,
                now.getTime(),
                firstAfter(now, [
                    cancellationLandsAt(sub),
                    answer.nextBookingEnd,
                    answer.nextWithdrawalChange,
                ]),
            );
        }
        return answer.limits;
    }

    /**
     * What a contract frozen at `now` records as its entitlements: what
     * `computeLimits` would grant with no contract in force, less the add-ons
     * whose cancellation is declared, and measured by the plan booked where an
     * arrangement grants another (`SC-SPEC-011`, `SC-SPEC-012`) — the plan the
     * contract's plan line prices. The contract in force is not read, so a
     * successor can be composed — and shown — before the one it replaces ends.
     *
     * Those are granted until their effective date by the booking rather than
     * by the contract (`mergeSubscriptionBundlesIntoLimits`), so their end
     * needs nobody to write the contract again. Frozen into the snapshot, they
     * would be granted for as long as the contract runs. Never cached, like
     * `computeLimits` with a catalogue.
     *
     * With `asLeftOn`, for the subscription as what is about to happen will
     * leave it on that version, before that is written. A plan change or a
     * conversion binds it, and the add-ons booked are counted beside it. Where
     * it `startsAgain` (`SC-CANC-039`), the contract of a tenant coming back is
     * composed while its subscription still reads as ended, which grants
     * nothing; its bookings belonged to the subscription that ended and are
     * not counted.
     */
    async computeContractLimits(
        tenantId: string,
        now: Date,
        catalog: PlanCatalog,
        asLeftOn?: { readonly version: PlanVersionRow; readonly startsAgain: boolean },
    ): Promise<ContractLimits> {
        const stored = await this.requireSubscription(tenantId);
        const leaves = asLeftOn?.startsAgain ? startedAgainOn : boundTo;
        const sub = asLeftOn ? leaves(stored, asLeftOn.version) : stored;
        // No withdrawals are handed in: a contract records what was agreed, and
        // a withdrawal takes a feature away at the moment of asking and gives it
        // back when it is lifted, without anybody writing a contract.
        const { limits, leftOutBundleVersionIds } = await this.answerFor(
            sub,
            now,
            catalog,
            undefined,
            { freezing: true, withoutBookings: asLeftOn?.startsAgain === true },
        );
        return { limits, leftOutBundleVersionIds };
    }

    /**
     * What the tenant has once `change` has taken effect: the plan version it
     * binds, the add-ons running then and the limits agreed specially, summed
     * as the contract of the change records them. Usage is held against this
     * before a change is made (`SC-CHG-035`), and the preview shows it.
     *
     * Asked of the agreement, so three things are not in it, as they are not in
     * a contract: a feature withdrawn stays counted, since the withdrawal takes
     * it from every plan alike and no change does; a cancellation outstanding
     * is that of the subscription, not of the change; and the plan granted for
     * a trial, a pilot or a wait on sales is passed over where the change binds
     * another version. A change of rhythm leaves that arrangement as it is, so
     * there its plan is counted, at the version on sale at `now`, as
     * `computeLimits` grants it today.
     *
     * The add-ons are the caller's to read, since when the change takes effect
     * is the caller's to decide. Never cached.
     */
    async computeLimitsAfter(
        tenantId: string,
        change: ChangeOfThePlan,
        now = new Date(),
        catalog?: PlanCatalog,
    ): Promise<EffectiveLimits> {
        const sub = await this.requireSubscription(tenantId);
        return this.aggregated(
            {
                ...(await this.planAfter(sub, change, now)),
                subscriptionBundles: [...change.addOns],
                customLimits: sub.customLimits ?? null,
            },
            catalog ?? (await this.catalogs.current()),
            now,
        );
    }

    /** The plan that is counted once `change` has taken effect, and its version. */
    private async planAfter(
        sub: SubscriptionRecord,
        { binds }: ChangeOfThePlan,
        now: Date,
    ): Promise<Pick<SubscriptionLimitsInput, 'plan' | 'planVersion'>> {
        if (binds) return { plan: binds.planId, planVersion: binds };
        const arranged = arrangementPlanOf(sub, this.resolutionConfig ?? {});
        return arranged === null || arranged === sub.plan
            ? { plan: sub.plan, planVersion: sub.planVersion }
            : { plan: arranged, planVersion: await this.findPlanVersionOnSale(arranged, now) };
    }

    /**
     * The features a contract of the tenant covering exactly `bundleVersionIds`
     * records when frozen now, and the plan version they are read from — or
     * `null` where the tenant has no subscription. They are the plan version
     * the subscription is bound to and those add-on versions, each as its row
     * reads today, with the subscription's own arrangement — aliased and
     * filtered the way every grant is.
     *
     * The add-ons are the ones the caller names, not the bookings running now:
     * a vocabulary carried into a contract changes what the add-ons it already
     * covers are called, not which add-ons it covers. Quotas are not asked
     * for, for the same reason.
     */
    async contractFeaturesFor(
        tenantId: string,
        bundleVersionIds: Iterable<string>,
        catalog: PlanCatalog,
    ): Promise<{ planVersionId: string; features: Set<string> } | null> {
        const sub = await this.subscriptions.findByTenantId(tenantId);
        if (!sub) return null;
        const features = new Set<string>(sub.planVersion.features);
        for (const id of bundleVersionIds) {
            const version = this.bundles ? await this.bundles.findVersionById(id) : null;
            if (!version) {
                throw new Error(
                    `The contract covers add-on version '${id}', which cannot be read` +
                        (this.bundles ? '.' : ': no BundleRepository is configured.'),
                );
            }
            for (const feature of version.features) features.add(feature);
        }
        for (const feature of sub.customLimits?.features ?? []) features.add(feature);
        return {
            planVersionId: sub.planVersionId,
            features: this.asGrantable(catalog, { plan: sub.plan, quotas: {}, features }).features,
        };
    }

    /**
     * `features` with every successor a `replaces` declaration carries them to —
     * what a contract holding them is granted beyond its own keys.
     */
    withReplacements(features: ReadonlySet<string>): Set<string> {
        return new Set(
            this.replaceFeatureAliases({ plan: '', quotas: {}, features: new Set(features) })
                .features,
        );
    }

    /**
     * What `tenantId` is granted beside its plan and its add-ons, and how any
     * features read as a grant: carried to their successors and without the
     * `plannedOnly` ones, as every grant is. A withdrawn feature stays in: it is
     * still part of what the tenant holds, and is granted again once the
     * withdrawal is lifted. Without a tenant, or a subscription of it, nothing
     * is agreed.
     */
    async grantsBesideThePlanOf(tenantId: string | null): Promise<GrantsBesideThePlan> {
        const catalog = await this.catalogs.current();
        const sub = tenantId === null ? null : await this.subscriptions.findByTenantId(tenantId);
        return {
            agreed: sub?.customLimits?.features ?? [],
            ...featuresAsGranted(this.replacedBy(), (key) => isFeaturePlannedOnly(catalog, key)),
        };
    }

    /**
     * The names features go by today (`standingNamesOf`), by which what a plan
     * and an add-on hold is weighed (`SC-BUN-102`). Answered from `catalog`
     * where the caller has read it, and without reading one where no feature
     * was replaced; otherwise it reads the catalogue on no transaction, so
     * whoever weighs under a lock asks before it.
     */
    async standingNames(catalog?: PlanCatalog): Promise<StandingNames> {
        const replacedBy = this.replacedBy();
        if (replacedBy.size === 0) return namesAsWritten;
        const reading = catalog ?? (await this.catalogs.current());
        return standingNamesBy(replacedBy, (key) => isFeaturePlannedOnly(reading, key));
    }

    /**
     * Clears a tenant's cache entry. MUST be called as soon as a mutation
     * changes the subscription, a bundle booking, or a PlanVersion binding —
     * otherwise FeatureGuard and the sidebar stay on stale state for up to
     * 60s.
     */
    invalidateTenant(tenantId: string): void {
        this.tenantGenerations.set(tenantId, (this.tenantGenerations.get(tenantId) ?? 0) + 1);
        this.cache.delete(tenantId);
    }

    /**
     * Clears the entire cache — for a change that reaches every tenant at
     * once, such as a feature withdrawn or a withdrawal lifted.
     */
    invalidateAll(): void {
        this.generation += 1;
        this.cache.clear();
    }

    /** What a computation for `tenantId` started now compares against before it writes. */
    private generationOf(tenantId: string): string {
        return `${this.generation}:${this.tenantGenerations.get(tenantId) ?? 0}`;
    }

    /**
     * Aggregator path — also callable directly by consumers that already
     * have a `SubscriptionRecord` (e.g. within a transaction).
     */
    async deriveLimits(
        sub: SubscriptionRecord,
        now: Date,
        tx?: TransactionContext,
    ): Promise<EffectiveLimits> {
        const withdrawals = await this.withdrawalsOnRecord();
        return (await this.answerFor(sub, now, await this.catalogs.current(), tx, { withdrawals }))
            .limits;
    }

    private async requireSubscription(tenantId: string): Promise<SubscriptionRecord> {
        const sub = await this.subscriptions.findByTenantId(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        return sub;
    }

    /**
     * `deriveLimits` against a catalogue already read. The catalogue decides
     * which features are `plannedOnly`, and it is read outside any transaction
     * a caller holds, so that checking a limit does not wait for a second
     * connection while the subscription row is locked — and so are the
     * withdrawals, for the same reason.
     *
     * A feature the withdrawals handed in take away at `now` is taken out
     * after everything else, whichever plan, add-on, contract, special terms or
     * floor granted it (`SC-ENTL-025`). Here rather than in each branch, so that
     * no branch can grant it, as `asGrantable` is for `plannedOnly`.
     */
    private async answerFor(
        sub: SubscriptionRecord,
        now: Date,
        catalog: PlanCatalog,
        tx?: TransactionContext,
        options: AnswerOptions = {},
    ): Promise<LimitsAnswer> {
        const granted = await this.grantedFor(sub, now, catalog, tx, options);
        const withdrawals = options.withdrawals ?? [];
        const withdrawn = featuresWithdrawnAt(withdrawals, now);
        return {
            ...granted,
            limits: {
                ...granted.limits,
                features: new Set(
                    [...granted.limits.features].filter((feature) => !withdrawn.has(feature)),
                ),
            },
            nextWithdrawalChange: nextWithdrawalChange(withdrawals, now),
        };
    }

    /** What the tenant is granted at `now`, before any withdrawal is taken out. */
    private async grantedFor(
        sub: SubscriptionRecord,
        now: Date,
        catalog: PlanCatalog,
        tx?: TransactionContext,
        options: AnswerOptions = {},
    ): Promise<Omit<LimitsAnswer, 'nextWithdrawalChange'>> {
        // A cancellation that has taken effect ends everything below it, and
        // this is the only place that can say so: no repository filters a
        // cancelled subscription out, and the renewal decision stops the
        // billing period without touching what the tenant may do.
        //
        // Before the contract, not after. A contract is the frozen agreement of
        // the subscription that signed it (see the freeze after a plan change),
        // so it cannot outlive the subscription — a tenant whose cancellation
        // has landed keeps nothing by having agreed to something earlier.
        //
        // Bundles and custom limits are not merged into the floor either. They
        // were bought on top of a subscription that has ended.
        if (cancellationHasLanded(sub, now)) {
            const floor = this.resolutionConfig?.canceledEntitlementPlan;
            if (floor === undefined) {
                // The plan is what they had, and nothing comes with it. Naming
                // the plan keeps `effectivePlan` readable on a page that has to
                // say which contract ended; the empty sets are the answer.
                return {
                    limits: { plan: sub.plan, quotas: {}, features: new Set() },
                    nextBookingEnd: null,
                    leftOutBundleVersionIds: [],
                };
            }
            const floorVersion = await this.findPlanVersionOnSale(floor, now, tx);
            const limits = this.aggregated(
                {
                    plan: floor,
                    planVersion: floorVersion,
                    subscriptionBundles: [],
                    customLimits: null,
                },
                catalog,
                now,
            );
            return { limits, nextBookingEnd: null, leftOutBundleVersionIds: [] };
        }

        const bundles = options.withoutBookings
            ? []
            : await this.loadSubscriptionBundleSnapshots(sub.id, now, tx);
        const leftOut = options.freezing ? bundles.filter(isCancellationDeclared) : [];
        const counted = bundles.filter((booking) => !leftOut.includes(booking));
        const leftOutBundleVersionIds = leftOut.map((booking) => booking.bundleVersionId);
        const nextBookingEnd = firstAfter(
            now,
            counted.map((booking) => booking.canceledEffectiveAt),
        );

        const config = this.resolutionConfig ?? {};
        const contract = options.freezing
            ? null
            : await this.findActiveContract(sub.tenantId, now, tx);
        const arranged = options.freezing ? null : arrangementPlanOf(sub, config);
        const agreed = contract ? contractLimits(contract) : null;
        // An arrangement naming the plan the contract records grants nothing
        // the contract does not: the contract is granted as agreed, rather than
        // that plan's version as the catalogue reads it today (`SC-ENTL-026`).
        if (contract && agreed && (arranged === null || arranged === agreed.plan)) {
            // Bundles booked after the contract was signed take effect
            // immediately — otherwise the purchase stays without consequence
            // until something re-freezes the contract.
            const covered = contractBundleVersionIds(contract);
            const limits = this.asGrantable(
                catalog,
                mergeSubscriptionBundlesIntoLimits(agreed, counted, covered, null, now),
            );
            // Nothing is left out here: only a freeze leaves an add-on out,
            // and a freeze does not read the contract it replaces.
            return { limits, nextBookingEnd, leftOutBundleVersionIds: [] };
        }

        const effectivePlan = resolveEntitlementPlan(sub, config, now, {
            forContract: options.freezing === true,
            timeZone: installationZoneOf(this.settings),
        });
        const planVersion =
            effectivePlan === sub.plan
                ? sub.planVersion
                : await this.findPlanVersionOnSale(effectivePlan, now, tx);

        // A trial, a pilot or a wait on sales is a grant while it holds, not part
        // of the agreement: the plan named for it, another than the contract in
        // force records, takes the place of that plan until it ends
        // (`SC-SPEC-013`), and nothing else the contract records. Its add-ons
        // stay as agreed (`SC-ENTL-026`); a booking it does not record counts at
        // its version as that reads today, as it does beside any contract.
        const recorded = contract ? addOnsTheContractRecords(contract) : [];
        const recordedIds = new Set(recorded.map((addOn) => addOn.bundleVersionId));
        const limits = this.aggregated(
            {
                plan: effectivePlan,
                planVersion,
                subscriptionBundles: [
                    ...recorded,
                    ...counted.filter((booking) => !recordedIds.has(booking.bundleVersionId)),
                ],
                customLimits: sub.customLimits ?? null,
            },
            catalog,
            now,
        );
        return { limits, nextBookingEnd, leftOutBundleVersionIds };
    }

    /** A plan, the add-ons beside it and special limits summed, as they may be granted. */
    private aggregated(
        input: SubscriptionLimitsInput,
        catalog: PlanCatalog,
        now: Date,
    ): EffectiveLimits {
        return this.asGrantable(catalog, aggregateLimits(input, null, now));
    }

    /**
     * The last thing every path does, so that no path can skip it.
     *
     * Two steps, in this order. Grandfathering (#39): granted old feature keys
     * transitively grant their successors from the `replaces` chains of the
     * discovery snapshot — a no-op without a snapshot or without replaces
     * declarations. Then `plannedOnly` features come out.
     *
     * The filter sits here and in no branch before it. A frozen contract goes
     * through no aggregation, and a successor pulled in by an alias arrives
     * after it, so a filter in the branches would miss both; and one that ran
     * before the first step would lose a successor that is built with a
     * predecessor that never was. `SC-ENTL-003` says "never … wherever it comes
     * from", and one place is what makes that answerable.
     */
    private asGrantable(catalog: PlanCatalog, limits: EffectiveLimits): EffectiveLimits {
        return {
            ...limits,
            features: filterPlannedOnlyFeatures(
                this.replaceFeatureAliases(limits).features,
                catalog,
            ),
        };
    }

    /**
     * Grandfathering (#39): granted old feature keys transitively grant
     * their successors from the `replaces` chains of the discovery snapshot.
     * A no-op without a snapshot or without replaces declarations.
     */
    private replaceFeatureAliases(limits: EffectiveLimits): EffectiveLimits {
        const replacedBy = this.replacedBy();
        if (replacedBy.size === 0) return limits;
        return { ...limits, features: expandReplacedFeatures(limits.features, replacedBy) };
    }

    /** What the code replaces each feature by; empty without a discovery snapshot. */
    private replacedBy(): ReplacedByIndex {
        this.replacedByIndex ??= buildReplacedByIndex(this.discoverySnapshot?.features ?? []);
        return this.replacedByIndex;
    }

    /** Every feature withdrawal on record; none where the installation does not withdraw features. */
    private async withdrawalsOnRecord(): Promise<FeatureWithdrawalRecord[]> {
        return this.featureWithdrawals ? this.featureWithdrawals.list() : [];
    }

    private async findActiveContract(
        tenantId: string,
        now: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        if (!this.subscriptionContracts) return null;
        return this.subscriptionContracts.findActiveByTenantId(tenantId, now, tx);
    }

    /**
     * Loads a subscription's active bundle bookings and resolves the
     * `BundleVersion` features/quotas per entry. Without a registered
     * `SubscriptionBundleRepository` or `BundleRepository` the method
     * returns an empty list — apps without a bundle schema stay unchanged
     * (plan-only aggregation).
     */
    private async loadSubscriptionBundleSnapshots(
        subscriptionId: string,
        now: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleSnapshot[]> {
        if (!this.subscriptionBundles || !this.bundles) return [];
        const active = await this.subscriptionBundles.listActiveBySubscription(
            subscriptionId,
            now,
            tx,
        );
        if (active.length === 0) return [];
        return Promise.all(
            active.map(async (booking) => {
                const bv = await this.bundles!.findVersionById(booking.bundleVersionId, tx);
                if (!bv) {
                    // Hard fail: an active booking points to a BundleVersion
                    // that no longer exists — data inconsistency, should never
                    // happen (BundleVersion is a Restrict FK).
                    throw new Error(
                        `BundleVersion '${booking.bundleVersionId}' from an active subscription bundle not found`,
                    );
                }
                return bookedAddOn(booking, bv);
            }),
        );
    }

    // ---------------------------------------------------------------------
    // Write/consumption path — row lock + count + insert in the same
    // transaction. Protects against race conditions on concurrent creations
    // for the same tenant.
    // ---------------------------------------------------------------------

    async enforceLimit<T>(input: EnforceLimitInput<T>): Promise<T> {
        const now = input.now ?? new Date();
        const delta = input.delta ?? 1;

        const catalog = await this.catalogs.current();
        const withdrawals = await this.withdrawalsOnRecord();
        return this.tx.run(async (tx) => {
            const sub = await this.subscriptions.findByTenantIdLocked(input.tenantId, tx);
            if (!sub) {
                throw subscriptionNotFound(input.tenantId);
            }

            const { limits } = await this.answerFor(sub, now, catalog, tx, { withdrawals });
            const max = limits.quotas[input.dimension];
            if (max === undefined) {
                // Misconfiguration, not user input: the call site names a
                // dimension the plan catalog does not declare. Stays a 500 —
                // a coded body now, but no status change for consumers.
                throw new InternalServerErrorException(
                    codedError(BILLING_ERROR_CODES.QUOTA_DIMENSION_UNKNOWN, {
                        dimension: input.dimension,
                    }),
                );
            }

            const used = await input.currentUsage(tx, input.tenantId);
            // -1 = unlimited (catalog convention).
            if (max !== -1 && used + delta > max) {
                throw new LimitExceededError(input.dimension, max, used);
            }

            return input.insert(tx);
        });
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    /**
     * Plan fallback for TRIAL/PENDING_SALES: the version of the plan on sale
     * at `asOf`, as a booking made then would bind it.
     */
    private async findPlanVersionOnSale(planId: string, asOf: Date, tx?: TransactionContext) {
        const v = await this.planVersions.findActive(planId, asOf, tx);
        if (!v) {
            const asOfDate = dayInZone(asOf, installationZoneOf(this.settings));
            throw new NotFoundException({
                code: BILLING_ERROR_CODES.NO_ACTIVE_PLAN_VERSION,
                message: `No version of plan ${planId} is on sale as of ${asOfDate}.`,
                params: { planId, asOf: asOfDate },
                dayParams: ['asOf'],
            });
        }
        return v;
    }

    private readCache(tenantId: string, nowMs: number): EffectiveLimits | null {
        const entry = this.cache.get(tenantId);
        if (!entry) return null;
        // `<=`, so that an entry capped at a cancellation's effective moment is
        // already gone AT that moment — which is the moment the entitlements
        // end. For an ordinary TTL entry this moves the expiry by one
        // millisecond and means nothing.
        if (entry.expiresAt <= nowMs) {
            this.cache.delete(tenantId);
            return null;
        }
        // LRU: move the hit entry to the end of the insert order.
        this.cache.delete(tenantId);
        this.cache.set(tenantId, entry);
        return entry.value;
    }

    private writeCache(
        tenantId: string,
        value: EffectiveLimits,
        nowMs: number,
        expiresNotAfter: Date | null = null,
    ): void {
        if (this.cache.has(tenantId)) this.cache.delete(tenantId);
        const ttlExpiry = nowMs + CACHE_TTL_MS;
        const boundary = expiresNotAfter?.getTime() ?? Infinity;
        this.cache.set(tenantId, {
            value,
            expiresAt: boundary > nowMs ? Math.min(ttlExpiry, boundary) : ttlExpiry,
        });
        // Eviction: drop the oldest entry until the cache limit is met.
        while (this.cache.size > CACHE_MAX_ENTRIES) {
            const oldest = this.cache.keys().next().value;
            if (oldest === undefined) break;
            this.cache.delete(oldest);
        }
    }
}

/** The earliest of `dates` that is still to come at `now`, or null. */
function firstAfter(now: Date, dates: ReadonlyArray<Date | null>): Date | null {
    let first: Date | null = null;
    for (const date of dates) {
        if (date === null || date <= now) continue;
        if (first === null || date < first) first = date;
    }
    return first;
}

/**
 * `sub` as `TenantSubscriptionWritePort.startAgain` leaves it on `version`:
 * on the version's plan, running, with nothing cancelled or scheduled, and on
 * the catalogue's terms alone — a pilot no more, without limits of the
 * operator's own.
 */
function startedAgainOn(sub: SubscriptionRecord, version: PlanVersionRow): SubscriptionRecord {
    return {
        ...boundTo(sub, version),
        status: 'ACTIVE',
        isPilot: false,
        customLimits: null,
        canceledAt: null,
        canceledEffectiveAt: null,
    };
}

/** `sub` as a change of plan leaves it: on the plan of `version` and bound to it, with nothing scheduled. */
function boundTo(sub: SubscriptionRecord, version: PlanVersionRow): SubscriptionRecord {
    return {
        ...sub,
        plan: version.planId,
        pendingPlan: null,
        pendingEffectiveAt: null,
        pendingBillingCycle: null,
        pendingChangeVersionId: null,
        planVersionId: version.id,
        planVersion: {
            planId: version.planId,
            quotas: version.quotas ?? {},
            features: version.features,
        },
    };
}
