// The switches a subscriber took for the end of a booking's term, made at that
// moment (`SC-BUN-081`).
//
// A newer add-on version that takes something away is taken for the end of the
// booking's running term (`SC-BUN-058`), and nothing moves the booking at that
// moment: a run every quarter of an hour finds every booking whose switch is
// due and makes it, so a run that did not happen is caught up by the next.
// What the booking pays from that moment is the new version's price all the
// same: the charge journal prices no period of it from then until the switch
// has written its contract.
//
// The switch keeps what was agreed. It moves the booking onto the version
// taken whatever its sale since, because moving a booking books nothing new,
// and the booking keeps its row, its period, its terms and its rhythm. A
// booking an add-on retirement moved in the meantime is carried along, from
// the version it is on, as a subscription's scheduled change is (`SC-SUB-031`).
// The switch is claimed with a write conditional on that version, so a second
// run never writes over it, and on the cancellation the run read the booking
// with, so one that ended meanwhile is left to the next run. The switch and the
// contract it writes are one: where the contract cannot be written, the booking
// goes back, and the next run makes both.
//
// A booking that has ended by the time the run comes — or whose subscription
// has — never reaches the version taken, even where the run missed the moment:
// its switch is cleared, and the run asks the journal to charge it at the
// version it ran on. One that ends after the moment is switched, and ends on
// the new version.
//
// A booking whose version taken the plan of that moment and the other add-ons
// that stay, each on the version it runs on then, hold whole is not switched: it ends at the moment
// (`heldAtItsDate`), its end recorded and named in the contract the run
// writes, and its switch is cleared. The end and that contract are one, as
// the switch and its contract are. Where it cannot be read whether the
// version is held, the booking stays as it is, switch and all, and the next
// run asks again.
//
// A subscription that runs without a contract has agreed to no price for its
// plan, and the contract a switch writes names the plan beside the add-on. Its
// switch waits until a contract is in force (`SC-BUN-092`).

import { Inject, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    BundleRepository,
    ContractAgreement,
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
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    endInsteadOfMoving,
    heldAtItsDate,
    unreadAtItsDateMessage,
} from './add-on-held-at-its-date.js';
import {
    chargeWhatItRanOn,
    putBookingBack,
    takeBackTheSwitch,
    type BookingMove,
} from './booking-move-guards.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import { ownersOf } from './bundle-bookings-of-version.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { CoveredAddOnEndService, type CoveredAddOn } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, wouldWriteAFirstContract } from './freeze-contract-after.js';
import { isNoneToSucceed } from '../subscription-contract/subscription-contract.service.js';
import { partyRefusalOf, type PartyRefusal } from './party-refusal.js';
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
 * Why a switch was not made, as its audit entry and the log say it: also an
 * end at the moment in its place that could not be written, or whether the
 * version taken is held that could not be read.
 */
type SwitchFailure =
    PartyRefusal | 'no-contract' | 'contract-not-written' | 'add-on-not-ended' | 'held-not-read';

/** A switch due: the booking's move, and the moment it was taken for. */
interface DueSwitch extends BookingMove {
    readonly subscriptionId: string;
    readonly effectiveAt: Date;
    /** What the subscriber agreed to when they scheduled it; null where it was scheduled before that was recorded. */
    readonly agreement: ContractAgreement | null;
}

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
        private readonly notices: SubscriptionNoticeRepository | null = null,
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
            const unread: UnreadPlans = new Map();
            let switched = 0;
            let failed = 0;
            for (const booking of due) {
                const owner = owners.get(booking.subscriptionId);
                if (!owner) continue;
                const outcome = await this.switchOne(booking, owner, now, unread);
                if (outcome === 'switched') switched += 1;
                if (outcome === 'failed') failed += 1;
            }
            if (unread.size > 0) this.logger.error(unreadAtItsDateMessage(unread));
            return { switched, failed };
        });
    }

    private async switchOne(
        booking: SubscriptionBundleRecord,
        { tenantId, subscription: readByTheRun }: TenantSubscriptionUsage,
        now: Date,
        unread: UnreadPlans,
    ): Promise<'switched' | 'ended' | 'failed' | 'changed' | 'cleared'> {
        // Listed because it has a switch scheduled, which sets both.
        const due: DueSwitch = {
            tenantId,
            subscriptionId: booking.subscriptionId,
            subscriptionBundleId: booking.id,
            from: booking.bundleVersionId,
            to: booking.pendingBundleVersionId!,
            effectiveAt: booking.pendingVersionEffectiveAt!,
            agreement: booking.pendingAgreement,
        };
        // Over by now — and so by its moment, which has come — it never moves:
        // the source of a contract hands no line for a booking that has ended.
        // One that ran past the moment had its periods from then held back
        // for the switch: the journal is asked for them before the switch is
        // cleared, and where it could not record them the switch stays, so
        // the next run asks again.
        if (endsBy(booking, readByTheRun, now)) {
            if (!endsBy(booking, readByTheRun, due.effectiveAt)) {
                const charged = await chargeWhatItRanOn(
                    this.subscriptions,
                    this.charges,
                    this.logger,
                    due,
                );
                if (charged === 'failed') return 'failed';
            }
            return this.clear(due, 'BUNDLE_VERSION_SWITCH_LAPSED');
        }
        // On it already: a run made the switch and its contract and could
        // not clear what was scheduled.
        if (due.from === due.to) return this.clear(due, null);
        // The subscriber agreed to another version of the add-on. The contract
        // the switch or the end in its place writes names the plan as well,
        // and with none to succeed the plan's price would be one nobody agreed
        // to.
        if (await wouldWriteAFirstContract(this.contractFreeze, tenantId, readByTheRun, now)) {
            return this.failed(due, 'no-contract');
        }
        try {
            await this.contractFreeze?.assertPartyFor(
                tenantId,
                contractUnlessTrialOf(readByTheRun, now),
            );
        } catch (error) {
            const { reason, extra } = partyRefusalOf(error);
            return this.failed(due, reason, extra);
        }
        const held = await this.heldAtTheMoment(due, booking, readByTheRun, unread);
        if (held === 'unread') return this.failed(due, 'held-not-read', {}, { logged: false });
        if (held) return this.endAtTheMoment(due, booking, held, now);
        // `canRun` holds the store to having it. Nothing claimed: the booking
        // or its cancellation moved between the read and the write, and the
        // next run decides afresh.
        const moved = await this.bookings.moveToVersion!(
            due.subscriptionBundleId,
            due.from,
            due.to,
            { whileCancellation: booking },
        );
        if (!moved) return 'changed';
        this.entitlements.invalidateTenant(tenantId);
        // The subscription as it stands now that the booking is claimed: a
        // cancellation declared since ends the contract the switch writes, and
        // a trial may have converted.
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (sub?.id !== due.subscriptionId || endsBy(moved, sub, now)) {
            // Over since the run read it: the next run clears it.
            if (await putBookingBack(this.bookings, this.entitlements, this.logger, due)) {
                return 'changed';
            }
            return this.failed(due, 'contract-not-written', { putBack: false });
        }
        // A trial commits to no period and is charged nothing; its contract is
        // frozen when it converts, from the bookings as they stand by then.
        const isTrial = sub.status === 'TRIAL';
        const unwritten = isTrial ? null : await this.writeContract(due, sub, now);
        if (unwritten) {
            const outcome = await takeBackTheSwitch(this.bookings, this.entitlements, this.logger, {
                ...due,
                error: unwritten.error,
            });
            // Ended while its contract was written: the next run clears it.
            if (outcome === 'ended') return 'changed';
            // No contract in force for it to succeed (`SC-BUN-092`), which the
            // freeze refuses in its write: the run concludes none.
            if (isNoneToSucceed(unwritten.error)) {
                return this.failed(due, 'no-contract', { putBack: outcome === 'put-back' });
            }
            this.logger.error(
                `The contract for the switch of booking ${due.subscriptionBundleId} could not ` +
                    `be written (tenant ${tenantId}): ${String(unwritten.error)}`,
            );
            return this.failed(due, 'contract-not-written', { putBack: outcome === 'put-back' });
        }
        await this.clear(due, 'BUNDLE_VERSION_SWITCH');
        // In a trial too, which charges nothing: a contract that begins later
        // is written with the version moved to.
        await recordChargesAfter(this.charges, tenantId, 'an add-on version switch', this.logger);
        return 'switched';
    }

    /**
     * Whether the plan of the moment and the other add-ons hold the version
     * taken whole (`heldAtItsDate`); null where the run is built without what
     * it takes to end a booking, and switches it.
     */
    private async heldAtTheMoment(
        due: DueSwitch,
        booking: SubscriptionBundleRecord,
        subscription: SubscriptionUsageRecord,
        unread: UnreadPlans,
    ): Promise<CoveredAddOn | null | 'unread'> {
        if (!this.addOnEnds || !this.bundles || !this.notices) return null;
        return heldAtItsDate(
            {
                bookings: this.bookings,
                bundles: this.bundles,
                notices: this.notices,
                plans: this.plans,
                catalogs: this.catalogs,
                addOnsAhead: this.addOnsAhead,
                entitlements: this.entitlements,
            },
            { subscription, booking, to: due.to, at: due.effectiveAt },
            unread,
        );
    }

    /**
     * Ends the booking at the moment in place of the switch, writes the
     * contract that names the end, and clears the switch. Where that contract
     * cannot be written the booking is put back, its switch still scheduled,
     * and the next run decides afresh; where it cannot be put back either, it
     * stays ended, its end recorded, the journal writes the contract that
     * credits it, and the next run clears the switch of a booking that ended.
     */
    private async endAtTheMoment(
        due: DueSwitch,
        booking: SubscriptionBundleRecord,
        addOn: CoveredAddOn,
        now: Date,
    ): Promise<'ended' | 'failed' | 'changed'> {
        const { tenantId } = due;
        // As the run reads it now: a cancellation declared since ends the
        // contract the end writes, and a trial may have converted.
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (sub?.id !== due.subscriptionId || endsBy(booking, sub, now)) return 'changed';
        // A trial commits to no period and is charged nothing, so nothing is
        // credited; its contract is frozen when it converts.
        const isTrial = sub.status === 'TRIAL';
        const ended = await endInsteadOfMoving(this.addOnEnds!, {
            tenantId,
            subscriptionId: due.subscriptionId,
            addOn,
            at: due.effectiveAt,
            by: { kind: 'add-on-version-switch', toBundleVersionId: due.to },
            recorded: !isTrial,
        });
        if (ended === 'changed') return 'changed';
        if ('failed' in ended) {
            return this.failed(due, 'add-on-not-ended', { error: String(ended.failed) });
        }
        this.entitlements.invalidateTenant(tenantId);
        const unwritten = isTrial ? null : await this.writeEndContract(due, sub, now);
        if (unwritten) {
            await this.addOnEnds!.putBack(tenantId, ended);
            this.entitlements.invalidateTenant(tenantId);
            return this.failed(due, unwritten, { ended: true });
        }
        this.logger.log(
            `Booking ${due.subscriptionBundleId} of tenant ${tenantId} ended at ` +
                `${due.effectiveAt.toISOString()} instead of switching to version ${due.to}: ` +
                `${addOn.coveredBy} includes every feature of it.`,
        );
        await this.clear(due, 'BUNDLE_VERSION_SWITCH_ENDED_INCLUDED', {
            coveredBy: addOn.coveredBy,
            endedAt: (ended[0]?.endedAt ?? due.effectiveAt).toISOString(),
        });
        // In a trial too, for the contract that begins later.
        await recordChargesAfter(this.charges, tenantId, 'an add-on switch end', this.logger);
        return 'ended';
    }

    /**
     * Freezes the contract of the booking's end at the moment, which names the
     * end and no longer the booking; null once it is written, or why it was
     * not: `no-contract` where none is in force for it to succeed
     * (`SC-BUN-092`), which the freeze refuses in its write.
     */
    private async writeEndContract(
        due: DueSwitch,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<'no-contract' | 'contract-not-written' | null> {
        if (!this.contractFreeze) return null;
        try {
            await this.contractFreeze.freezeOnPlanChange(
                due.tenantId,
                sub.planVersion.planId,
                // SAFETY: the usage port types the rhythm as a string, but the
                // column behind it is the `BillingCycle` enum in the canonical
                // schema, so the database holds it to the two values.
                sub.billingCycle as BillingCycle,
                now,
                cancellationLandsAt(sub),
                { endsAddOns: [due.subscriptionBundleId], onlyAsSuccessor: true },
            );
            return null;
        } catch (error) {
            if (isNoneToSucceed(error)) return 'no-contract';
            this.logger.error(
                `The contract for the end of booking ${due.subscriptionBundleId} at the moment of ` +
                    `its switch could not be written (tenant ${due.tenantId}): ${String(error)}`,
            );
            return 'contract-not-written';
        }
    }

    /**
     * Freezes the switch's contract, the booking's new line marked with it;
     * null once it is written, or what kept it from being written.
     */
    private async writeContract(
        due: DueSwitch,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<{ readonly error: unknown } | null> {
        if (!this.contractFreeze) return null;
        const addOnSwitch = {
            subscriptionBundleId: due.subscriptionBundleId,
            fromBundleVersionId: due.from,
            bundleVersionId: due.to,
            effectiveAt: due.effectiveAt,
        };
        try {
            await this.contractFreeze.freezeOnPlanChange(
                due.tenantId,
                sub.planVersion.planId,
                sub.billingCycle as BillingCycle,
                now,
                cancellationLandsAt(sub),
                // What the subscriber agreed to when they scheduled it. Made by
                // the run on the date, which concludes no contract in their place.
                due.agreement
                    ? { addOnSwitch, agreed: due.agreement, onlyAsSuccessor: true }
                    : { addOnSwitch, onlyAsSuccessor: true },
            );
            return null;
        } catch (error) {
            return { error };
        }
    }

    /**
     * Clears the switch scheduled, where it is still the one read, and records
     * why under `action` where one is given.
     */
    private async clear(
        due: DueSwitch,
        action: string | null,
        extra: { readonly coveredBy?: string; readonly endedAt?: string } = {},
    ): Promise<'cleared'> {
        const cleared = await this.bookings.unscheduleVersion!(due.subscriptionBundleId, due.to);
        if (!cleared) {
            this.logger.warn(
                `The switch of booking ${due.subscriptionBundleId} (tenant ${due.tenantId}) to ` +
                    `version ${due.to} was no longer scheduled when the run came to clear it.`,
            );
        }
        if (action) await this.record(due, action, extra);
        return 'cleared';
    }

    /**
     * Says that the switch was not made and audits it once; `logged: false`
     * where the run says it once for all the bookings it concerns.
     */
    private async failed(
        due: DueSwitch,
        reason: SwitchFailure,
        extra: Record<string, unknown> = {},
        { logged = true }: { readonly logged?: boolean } = {},
    ): Promise<'failed'> {
        // A booking that could not be put back is no longer on the version it
        // left, so the next run finds it on the version taken and only clears.
        const next =
            extra.putBack === false
                ? 'It is on the version taken without its contract.'
                : 'The next run tries again.';
        if (logged) {
            this.logger.error(
                `Booking ${due.subscriptionBundleId} of tenant ${due.tenantId} could not be ` +
                    `switched to version ${due.to}: ${reason}. ${next}`,
            );
        }
        const key = `${due.subscriptionBundleId}:${due.to}:${reason}`;
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (!this.auditedFailures.has(key)) {
            this.auditedFailures.add(key);
            const written = await this.record(due, 'BUNDLE_VERSION_SWITCH_FAILED', {
                reason,
                ...extra,
            });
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
                    effectiveAt: due.effectiveAt.toISOString(),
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

/** Whether the booking, or the subscription paying for it, has ended or ends by `at`. */
function endsBy(
    booking: SubscriptionBundleRecord,
    sub: SubscriptionUsageRecord,
    at: Date,
): boolean {
    return sub.status === 'CANCELED' || bookingOverBy(booking, cancellationLandsAt(sub), at);
}
