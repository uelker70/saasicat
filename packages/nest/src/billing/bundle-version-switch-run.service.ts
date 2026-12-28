// The switches a subscriber took for the end of a booking's term, made at that
// moment (`SC-BUN-110`).
//
// A newer add-on version that takes something away is taken for the end of the
// booking's running term (`SC-BUN-107`), and nothing moves the booking at that
// moment: a run every quarter of an hour finds every booking whose switch is
// due and makes it, so a run that did not happen is caught up by the next.
// What the booking pays from that moment is the new version's price all the
// same: the charge journal prices no period of it from then until the switch
// has written its contract.
//
// The switch keeps what was agreed. It moves the booking onto the version
// taken whatever its sale since, because moving a booking books nothing new,
// and the booking keeps its row, its period, its terms and its rhythm. The
// switch, what clears it and the contract it writes are one, decided before the
// lock on the subscription and written under it (`makeTheStepOfAnAddOn`): where
// any of it fails, the booking stands as it was with its switch still scheduled,
// and the next run makes all of it.
//
// A booking told that its version is retired for a day up to that moment, and
// not moved yet, is moved first, on its own (`makeDueMoveOf`), and then switched
// from the replacement, as a subscription's scheduled change is carried along
// (`SC-SUB-060`). Switched without that move, it would pay nothing for the time
// from the retirement's date: no run moves a booking that left the version
// retired. Where the move cannot be made, the switch waits for it.
//
// A booking that has ended by the time the run comes — or whose subscription
// has — never reaches the version taken, even where the run missed the moment:
// its switch is cleared, and the run asks the journal to charge it at the
// version it ran on. One that ends after the moment is switched, and ends on
// the new version.
//
// A booking whose version taken the plan of that moment and the other add-ons
// that stay, each on the version it runs on then, hold whole is not switched: it
// ends at the moment (`heldAtItsDate`), its end recorded and named in the
// contract the run writes, and its switch is cleared. The end and that contract
// are one, as the switch and its contract are. Where it cannot be read whether
// the version is held, the booking stays as it is, switch and all, and the next
// run asks again.
//
// A subscription that runs without a contract has agreed to no price for its
// plan, and the contract a switch writes names the plan beside the add-on. Its
// switch waits until a contract is in force (`SC-BUN-092`).

import { Inject, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import type {
    BundleRepository,
    PlanRepository,
    RlsBypassPort,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionUsage,
} from '@saasicat/core';

import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { countingOnFrom, failureToldApart } from './a-change-a-run-makes.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import { unreadAtItsDateMessage } from './add-on-held-at-its-date.js';
import {
    isScheduledAs,
    makeTheStepOfAnAddOn,
    type AddOnStep,
    type AddOnStepFailure,
    type AddOnStepMade,
    type AddOnStepSources,
    type MakingAddOnSteps,
} from './add-on-step-at-its-date.js';
import { BookingLock } from './booking-lock.js';
import { chargeWhatItRanOn, type UnmovedBooking } from './booking-move-guards.js';
import { ownersOf } from './bundle-bookings-of-version.js';
import { BundleRetirementMoveService } from './bundle-retirement-move.service.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** What one run did: switches made, and switches that failed and wait for the next run. */
export interface BundleVersionSwitchRun {
    readonly switched: number;
    readonly failed: number;
}

/** The name the run writes its audit entries under: `job:platform:add-on-version-switches`. */
const JOB = 'add-on-version-switches';

/**
 * Why a switch was not made, as its audit entry and the log say it:
 * `retirement-move-not-made` where the move a retirement owes the booking first
 * could not be made.
 */
type SwitchFailure = AddOnStepFailure | { readonly reason: 'retirement-move-not-made' };

/** A switch due: the booking, the versions it leaves and reaches, and the moment it was taken for. */
interface DueSwitch extends UnmovedBooking {
    readonly from: string;
    readonly to: string;
    readonly at: Date;
}

/** A run at work: the moment it began at, and what it makes its steps with. */
interface Running extends MakingAddOnSteps {
    readonly now: Date;
}

/** What became of a switch due: only `switched` and `failed` are counted. */
type SwitchOutcome = 'switched' | 'ended' | 'left-due' | 'cleared' | 'failed';

@Injectable()
export class BundleVersionSwitchRunService implements OnModuleInit {
    private readonly logger = new Logger(BundleVersionSwitchRunService.name);
    /**
     * The failures already written to the audit log by this process, so a
     * switch that fails on every run is recorded once rather than every quarter
     * of an hour. A restart records it once more.
     */
    private readonly auditedFailures = new Set<string>();

    constructor(
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: EntitlementService,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Ends a booking at the moment in place of the switch, where the plan
        // and the other add-ons hold the version taken whole. Provided
        // wherever this run is; null only for a run built by hand, which then
        // switches every booking.
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // What the version taken holds; provided wherever bookings are.
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // The plan retirements the subscription was told of, which set its
        // plan at the moment; provided wherever this run is.
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        // Where the version a change scheduled by the moment binds is read
        // (`planOnTheDate`). Optional as everywhere else the plan versions are
        // read: without them, a booking whose plan changes by the moment
        // stays due, logged.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // The add-on retirements told, which move the other add-ons the
        // version is weighed beside by their date; present where add-on
        // versions are retired, and without it only their own switches do.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // The moves an add-on retirement owes a booking before its own switch;
        // present where add-on versions are retired.
        @Optional()
        @Inject(BundleRetirementMoveService)
        private readonly dueMoves: Pick<BundleRetirementMoveService, 'makeDueMoveOf'> | null = null,
        // The lock each booking is switched or ended under; the module always
        // provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
    ) {}

    /**
     * Says once, at start-up, why no switch for the end of a term is offered
     * where the ports cannot carry one. Not a refusal: an installation whose
     * own ports lack the methods keeps every other offer.
     */
    onModuleInit(): void {
        if (this.canRun()) return;
        this.logger.warn(
            'Newer add-on versions that take something away are not offered: the ' +
                'SubscriptionBundleRepository needs `moveToVersion`, `scheduleVersion`, ' +
                '`unscheduleVersion` and `listScheduledVersionsDue`, and the ' +
                'SubscriptionUsagePort `listByIds`. Both shipped adapters have them.',
        );
    }

    /** Whether the ports hold what a switch for the end of a term needs. */
    canRun(): boolean {
        return Boolean(
            this.bookings.moveToVersion &&
            this.bookings.scheduleVersion &&
            this.bookings.unscheduleVersion &&
            this.bookings.listScheduledVersionsDue &&
            typeof this.subscriptions.listByIds === 'function',
        );
    }

    /** Makes every switch due by `now`. */
    async switchDue(now: Date): Promise<BundleVersionSwitchRun> {
        if (!this.canRun()) return { switched: 0, failed: 0 };
        return readAcrossTenants(this.rlsBypass, async () => {
            const due = await this.bookings.listScheduledVersionsDue!(now);
            const owners = await ownersOf(this.subscriptions, due);
            const running: Running = { now, clock: countingOnFrom(now), unread: new Map() };
            let switched = 0;
            let failed = 0;
            for (const booking of due) {
                const owner = owners.get(booking.subscriptionId);
                if (!owner) continue;
                const outcome = await this.switchOrRecord(booking, owner, running);
                if (outcome === 'switched') switched += 1;
                if (outcome === 'failed') failed += 1;
            }
            if (running.unread.size > 0) this.logger.error(unreadAtItsDateMessage(running.unread));
            return { switched, failed };
        });
    }

    /** What became of the switch of `booking`: a store that fails fails this one, and the run goes on. */
    private async switchOrRecord(
        booking: SubscriptionBundleRecord,
        owner: TenantSubscriptionUsage,
        running: Running,
    ): Promise<SwitchOutcome> {
        try {
            return await this.switchOne(booking, owner, running);
        } catch (error) {
            const failure = { reason: 'failed', error: String(error) } as const;
            return this.failed(dueSwitchOf(booking, owner.tenantId), failure);
        }
    }

    private async switchOne(
        booking: SubscriptionBundleRecord,
        owner: TenantSubscriptionUsage,
        running: Running,
    ): Promise<SwitchOutcome> {
        const { now, clock } = running;
        const { tenantId, subscription } = owner;
        const due = dueSwitchOf(booking, tenantId);
        // Over by now — and so by its moment, which has come — it never moves:
        // the source of a contract hands no line for a booking that has ended.
        // One that ran past the moment had its periods from then held back
        // for the switch: the journal is asked for them before the switch is
        // cleared, and where it could not record them the switch stays, so
        // the next run asks again.
        if (endsBy(booking, subscription, now)) {
            if (!endsBy(booking, subscription, due.at)) {
                const charged = await chargeWhatItRanOn(
                    this.subscriptions,
                    this.charges,
                    this.logger,
                    due,
                );
                if (charged === 'failed') return 'failed';
            }
            await this.clear(due);
            await this.record(due, 'BUNDLE_VERSION_SWITCH_LAPSED');
            return 'cleared';
        }
        // On it already, by another way than its switch: nothing is left to make.
        if (due.from === due.to) {
            await this.clear(due);
            return 'cleared';
        }
        const first = await this.dueMoves?.makeDueMoveOf(tenantId, subscription, booking, now, {
            clock,
            dueBy: due.at,
        });
        if (first === 'not-made') return this.failed(due, { reason: 'retirement-move-not-made' });
        if (first === 'made') {
            const stands = await this.bookings.findById(booking.id);
            // Taken back, or taken for another day meanwhile, it is not due any more.
            if (!stands || !isScheduledAs(stands, due)) return 'left-due';
            return this.switchOne(stands, owner, running);
        }
        const made = await makeTheStepOfAnAddOn(this.sources(), stepOf(due), running);
        if (made.outcome === 'failed') return this.failed(due, made.failure);
        if (made.outcome === 'left-due') return 'left-due';
        return this.recordTheStep(due, made);
    }

    /**
     * Records the switch, or the end in its place, and has the account charge
     * it: in a trial too, which charges nothing, since a contract that begins
     * later is written with the version switched to, or without the add-on ended.
     */
    private async recordTheStep(
        due: DueSwitch,
        made: Extract<AddOnStepMade, { outcome: 'moved' | 'ended' }>,
    ): Promise<'switched' | 'ended'> {
        const { tenantId } = due;
        if (made.outcome === 'moved') {
            await this.record(due, 'BUNDLE_VERSION_SWITCH');
            await recordChargesAfter(
                this.charges,
                tenantId,
                'an add-on version switch',
                this.logger,
            );
            return 'switched';
        }
        const { coveredBy, endedAt } = made;
        this.logger.log(
            `Booking ${due.subscriptionBundleId} of tenant ${tenantId} ended at ` +
                `${due.at.toISOString()} instead of switching to version ${due.to}: ` +
                `${coveredBy} includes every feature of it.`,
        );
        await this.record(due, 'BUNDLE_VERSION_SWITCH_ENDED_INCLUDED', {
            coveredBy,
            endedAt: endedAt.toISOString(),
        });
        await recordChargesAfter(this.charges, tenantId, 'an add-on switch end', this.logger);
        return 'ended';
    }

    /** What a switch is decided from and written with. */
    private sources(): AddOnStepSources {
        return {
            lock: this.lock,
            bookings: this.bookings,
            subscriptions: this.subscriptions,
            contractFreeze: this.contractFreeze,
            addOnEnds: this.addOnEnds,
            bundles: this.bundles,
            notices: this.notices,
            plans: this.plans,
            catalogs: this.catalogs,
            addOnsAhead: this.addOnsAhead,
            entitlements: this.entitlements,
        };
    }

    /** Clears the switch of a booking that is not made any more, where it is still the one read. */
    private async clear(due: DueSwitch): Promise<void> {
        const cleared = await this.bookings.unscheduleVersion!(due.subscriptionBundleId, due.to);
        if (!cleared) {
            this.logger.warn(
                `The switch of booking ${due.subscriptionBundleId} (tenant ${due.tenantId}) to ` +
                    `version ${due.to} was no longer scheduled when the run came to clear it.`,
            );
        }
    }

    /** Says that the switch was not made and audits it once. */
    private async failed(due: DueSwitch, failure: SwitchFailure): Promise<'failed'> {
        // The run says that once for all the bookings it concerns.
        if (failure.reason !== 'held-not-read') {
            this.logger.error(
                `Booking ${due.subscriptionBundleId} of tenant ${due.tenantId} could not be ` +
                    `switched to version ${due.to}: ${failure.reason}` +
                    ('error' in failure ? ` (${failure.error})` : '') +
                    '. The next run tries again.',
            );
        }
        const key = JSON.stringify([
            due.subscriptionBundleId,
            due.to,
            ...failureToldApart(failure),
        ]);
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (!this.auditedFailures.has(key)) {
            this.auditedFailures.add(key);
            const written = await this.record(due, 'BUNDLE_VERSION_SWITCH_FAILED', { ...failure });
            if (!written) this.auditedFailures.delete(key);
        }
        return 'failed';
    }

    /** Writes the audit entry; whether it was written, or there is no audit log to write it to. */
    private async record(
        due: DueSwitch,
        action: string,
        extra: Record<string, unknown> = {},
    ): Promise<boolean> {
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                entity: 'SubscriptionBundle',
                entityId: due.subscriptionBundleId,
                tenantId: due.tenantId,
                action,
                changes: {
                    tenantId: due.tenantId,
                    subscriptionId: due.subscriptionId,
                    fromBundleVersionId: due.from,
                    toBundleVersionId: due.to,
                    effectiveAt: due.at.toISOString(),
                    ...extra,
                },
            });
            return true;
        } catch (error) {
            // The switch stands either way; the lost record of it is said loudly.
            this.logger.error(
                `Writing the audit entry ${action} for booking ${due.subscriptionBundleId} failed.`,
                error instanceof Error ? error.stack : String(error),
            );
            return false;
        }
    }
}

/** The switch `booking` is due to make; listed because it has one scheduled, which sets both. */
function dueSwitchOf(booking: SubscriptionBundleRecord, tenantId: string): DueSwitch {
    return {
        tenantId,
        subscriptionId: booking.subscriptionId,
        subscriptionBundleId: booking.id,
        from: booking.bundleVersionId,
        to: booking.pendingBundleVersionId!,
        at: booking.pendingVersionEffectiveAt!,
    };
}

/** The step that makes `due`. */
function stepOf(due: DueSwitch): AddOnStep {
    const { subscriptionBundleId, from, to, at } = due;
    return {
        ...due,
        endedBy: { kind: 'add-on-version-switch', toBundleVersionId: to },
        marks: {
            addOnSwitch: {
                subscriptionBundleId,
                fromBundleVersionId: from,
                bundleVersionId: to,
                effectiveAt: at,
            },
        },
        wasScheduled: true,
    };
}

/** Whether the booking, or the subscription paying for it, has ended or ends by `at`. */
function endsBy(
    booking: SubscriptionBundleRecord,
    sub: SubscriptionUsageRecord,
    at: Date,
): boolean {
    return sub.status === 'CANCELED' || bookingOverBy(booking, cancellationLandsAt(sub), at);
}
