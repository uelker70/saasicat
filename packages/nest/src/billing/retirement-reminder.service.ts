// The one reminder a retirement sends (`SC-SUB-034`).
//
// A subscription told of a retirement is reminded once, 14 days before its
// date, where staying put costs it something: the replacement is dearer in the
// rhythm it is billed in then, or takes a feature or a quota away, or an add-on
// it holds costs more beside the replacement (`SC-SUB-062`). The
// quarter-hourly run finds every subscription whose reminder is due and that
// is still on the retired version, so a run that did not happen is caught up
// by the next — until the date, after which there is nothing to remind of.
//
// Not reminded: a subscription that has cancelled, which is leaving already
// and cannot declare an earlier end over the one it has; one that switched,
// which is no longer on the version; and one whose own scheduled change takes
// it off the version by the date. A reminder is a notice like the others: the
// application sends it to the tenant's administrators, and the record keeps to
// whom and how, once however many instances run.
//
// A reminder follows only a notice that reached the subscriber: a retirement
// counts from its notice being told (`SC-SUB-038`), and before that there is
// no date to remind of.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    retirementCostsTheSubscription,
    retirementReminderIsDue,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriptionNoticePort,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type VersionRetiredNotice,
    type VersionRetirementReminder,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { ContractsUnderRetirementService } from './contracts-under-retirement.service.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import { NOTICE_DELIVERY_TIMEOUT_MS, NoticeSender, type NoticeOutcome } from './notice-sender.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { leavesTheVersionBy, rhythmAt } from './retirement-reach.js';
import {
    groupByRetiredVersion,
    noticeByTodaysNames,
    retirementNoticesTold,
} from './retirement-notices.js';
import { RetirementSwitchService } from './retirement-switch.service.js';
import {
    SUBSCRIPTION_NOTICE_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import {
    VersionRetirementService,
    type RetirementNoticeRun,
} from './version-retirement.service.js';

const KIND = 'version-retirement-reminder';

@Injectable()
export class RetirementReminderService {
    private readonly logger = new Logger(RetirementReminderService.name);
    private readonly deliveryTimeoutMs = NOTICE_DELIVERY_TIMEOUT_MS;
    private readonly sender: NoticeSender;

    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_NOTICE_PORT_TOKEN)
        port: SubscriptionNoticePort,
        @Inject(RetirementSwitchService)
        private readonly switches: RetirementSwitchService,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // The zone the reminder's day is counted in; UTC where the file names
        // none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Whom a retirement may tell of a price; null only in a service
        // constructed directly, which then asks nobody's contract.
        @Inject(ContractsUnderRetirementService)
        private readonly underContract: ContractsUnderRetirementService | null = null,
        // The names the notice is read by (`standingNamesFrom`). Provided
        // wherever this module is; null only in a service constructed directly.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: NamesOfFeatures | null = null,
        // What the move does to the add-ons as they stand now. Provided
        // wherever this module is; null only in a service constructed directly,
        // which then says of them what the notice said.
        @Inject(VersionRetirementService)
        private readonly retirements: VersionRetirementService | null = null,
    ) {
        this.sender = new NoticeSender(notices, port);
    }

    /** Reminds every subscription whose reminder is due at `now` and has not gone out. */
    async remindDue(now: Date): Promise<RetirementNoticeRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const due = (await retirementNoticesTold(this.notices)).filter((notice) =>
                retirementReminderIsDue(notice, now, installationZoneOf(this.settings)),
            );
            let told = 0;
            let failed = 0;
            for (const [retiredId, notices] of groupByRetiredVersion(due)) {
                const reminded = new Set(
                    await this.notices.listDeliveredSubscriptionIds(KIND, retiredId),
                );
                // `listBoundToVersion` is required where retiring is on, and
                // a notice exists only where it was.
                const onIt = await this.subscriptions.listBoundToVersion!(retiredId);
                const byId = new Map(onIt.map((row) => [row.subscription.id, row.subscription]));
                for (const notice of notices) {
                    const sub = byId.get(notice.subscriptionId);
                    if (!sub || reminded.has(notice.subscriptionId)) continue;
                    if (!isToBeReminded(sub, notice)) continue;
                    const outcome = await this.remind(notice, sub, retiredId, now);
                    if (outcome === 'told') told += 1;
                    if (outcome === 'failed') failed += 1;
                }
            }
            return { told, failed };
        });
    }

    /**
     * Sends `sub` its reminder where staying put costs it something. One that
     * cannot be put together fails for this subscription alone, as one the
     * application could not send does, and the next run tries again: a row
     * nobody can read stops neither the other reminders nor the moves after
     * them.
     */
    private async remind(
        notice: VersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        retiredId: string,
        now: Date,
    ): Promise<NoticeOutcome> {
        let reminder: VersionRetirementReminder | null;
        try {
            reminder = await this.reminderOf(notice, sub, now);
        } catch (error) {
            this.logger.error(
                `The reminder for subscription ${notice.subscriptionId} of tenant ` +
                    `${notice.tenantId} could not be put together; the next run tries again.`,
                error instanceof Error ? error.stack : String(error),
            );
            return 'failed';
        }
        if (!reminder) return null;
        return this.sender.tell(reminder, retiredId, this.deliveryTimeoutMs);
    }

    /**
     * The reminder for `sub`, its add-ons as they stand now, or null where
     * staying put costs it nothing in the rhythm it is billed in at the date,
     * with none of its add-ons dearer from then, or where it runs without a contract
     * by now and is not moved (`SC-SUB-055`).
     */
    private async reminderOf(
        told: VersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<VersionRetirementReminder | null> {
        const named = noticeByTodaysNames(await standingNamesFrom(this.entitlements), told);
        const billingCycle = rhythmAt(sub, new Date(named.effectiveAt));
        const notice = {
            ...named,
            billingCycle,
            ...(await this.retirements?.addOnsAtTheDate(
                { ...named, billingCycle },
                sub,
                named.replacement,
            )),
        };
        // Absent where nothing read the add-ons anew and the notice was
        // recorded before it named them.
        const anAddOnGetsDearer = notice.addOnsRepriced?.some(
            ({ heldNet, priceNet }) => priceNet > heldNet,
        );
        if (!anAddOnGetsDearer && !retirementCostsTheSubscription(notice, billingCycle)) {
            return null;
        }
        const withoutContract = await this.underContract?.runningWithoutOne(now, [notice.tenantId]);
        if (withoutContract?.(notice.tenantId, sub)) return null;
        const open = await this.switches.openFor(sub, now);
        return {
            ...notice,
            kind: KIND,
            switchTerms: open?.notice.retirementId === notice.retirementId ? open.terms : null,
        };
    }
}

/**
 * Whether the reminder is the platform's to send. Not where the subscription
 * has ended. Not where it has cancelled: its end is declared, and an earlier
 * one cannot be declared over it, so a reminder would ask it to act where it
 * cannot. Nor where a change of its own takes it off the version by its date,
 * which leaves it nothing to pay for.
 */
function isToBeReminded(sub: SubscriptionUsageRecord, notice: VersionRetiredNotice): boolean {
    if (sub.status === 'CANCELED' || cancellationLandsAt(sub) !== null) return false;
    return !leavesTheVersionBy(sub, new Date(notice.effectiveAt));
}
