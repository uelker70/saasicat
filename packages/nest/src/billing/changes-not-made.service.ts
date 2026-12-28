// Which changes of a tenant's plan are due and were not made, for the operator's
// page of that tenant (`SC-ADM-078`): the change its subscriber scheduled, and
// the move off a retired version. While either stays due, the account waits, and
// nothing else in the administration says so.
//
// Whether one is due is decided at the moment of the question by the rules the
// runs decide by; the audit log only says why. Where nothing is due, which is
// the rule, nothing but the subscription and its notices is read.
//
// Reads across tenants: the caller runs it inside `RlsBypassPort`.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type AdminChangeNotMade,
    type AuditQueryPort,
    type ChangeNotMadeCharging,
    type PlanCatalogSettings,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionContractRepository,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type VersionRetiredNotice,
} from '@saasicat/core';

import { ADMIN_AUDIT_QUERY_PORT_TOKEN } from '../admin/admin.tokens.js';
import { subscriptionHasEnded } from '../entitlement/landed-cancellation.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { hasContractToSucceed } from './a-change-a-run-makes.js';
import {
    chargingBesideAMove,
    chargingBesideAScheduledChange,
    namesTheMove,
    namesTheScheduledChange,
    reasonsOnRecord,
    reasonsToShow,
    type ContractsOfTheTenant,
} from './changes-not-made.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { RETIREMENT_MOVE_FAILED, dueRetirementMovesOf } from './retirement-notices.js';
import { SCHEDULED_CHANGE_FAILED, dueChangeOf } from './scheduled-change.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';

/** How many failed attempts are read back for one change, the newest first. */
const ATTEMPTS_READ = 50;

/** A tenant's subscription as read for one question. */
interface Asked {
    readonly tenantId: string;
    readonly sub: SubscriptionUsageRecord;
    readonly now: Date;
    /** The tenant's contracts, as `ContractsOfTheTenant` says them: read when first asked for, and once. */
    readonly contracts: () => Promise<ContractsOfTheTenant>;
    /** What it has booked, read likewise. */
    readonly bookings: () => Promise<readonly SubscriptionBundleRecord[]>;
}

@Injectable()
export class ChangesNotMadeService {
    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Absent where the application sends no notices: no retirement was ever
        // announced then, and no move is due.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<SubscriptionNoticeRepository, 'listForSubscription'> | null,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly scheduledChanges: PendingPlanQueryPort | null,
        // Present where the installation keeps an account of its subscribers;
        // without one the platform charges nothing and knows nothing of it.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly account: SubscriberChargeService | null,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null,
        // Absent where the application hands over no way to read its audit log.
        @Optional()
        @Inject(ADMIN_AUDIT_QUERY_PORT_TOKEN)
        private readonly auditQuery: AuditQueryPort | null,
        // Absent in an installation without add-ons.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<
            SubscriptionBundleRepository,
            'listBySubscription'
        > | null = null,
    ) {}

    /**
     * What is due at `now` on the subscription of `tenantId` and was not made,
     * the longest due first, and a move before a change of the same moment, as
     * the runs make them. Not what a run may still be to come for: without an
     * attempt on record a change is shown only once a daily run should have come,
     * and a scheduled one that a run should have made not at all where its tenant
     * is known never to have had a contract (`neverHadAContract`).
     */
    async ofTenant(tenantId: string, now: Date): Promise<AdminChangeNotMade[]> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) return [];
        let contracts: Promise<ContractsOfTheTenant> | null = null;
        let bookings: Promise<readonly SubscriptionBundleRecord[]> | null = null;
        const asked: Asked = {
            tenantId,
            sub,
            now,
            contracts: () => (contracts ??= this.contractsOf(tenantId, sub, now)),
            bookings: () => (bookings ??= this.bookingsOf(sub)),
        };
        const shown: AdminChangeNotMade[] = [];
        const moves = await this.dueMovesOf(asked);
        const due = dueChangeOf(sub, now, installationZoneOf(this.settings));
        const change = due && (await this.scheduledChangeNotMade(asked, due, moves));
        const waitedForSince = change && this.scheduledChanges ? due : null;
        for (const notice of moves) {
            const move = await this.moveNotMade(asked, notice, waitedForSince);
            if (move) shown.push(move);
        }
        if (change) shown.push(change);
        return shown.sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
    }

    private async dueMovesOf({ sub, now }: Asked): Promise<VersionRetiredNotice[]> {
        if (!this.notices || !sub.id) return [];
        return dueRetirementMovesOf(await this.notices.listForSubscription(sub.id), sub, now);
    }

    /**
     * The scheduled change due since `since`, beside the `moves` that are due as
     * well — each of them, whether or not it is shown yet, since the account waits
     * for it from its day on. Null as well where a run makes such changes, none
     * recorded an attempt and the tenant never had a contract
     * (`neverHadAContract`): an application may leave that change lying until the
     * tenant concludes one, so nothing is wrong. The deletion does not wait for
     * it either (`planChangeHolds`).
     */
    private async scheduledChangeNotMade(
        asked: Asked,
        since: Date,
        moves: readonly VersionRetiredNotice[],
    ): Promise<AdminChangeNotMade | null> {
        const { sub, now } = asked;
        const isMadeByARun = Boolean(this.scheduledChanges);
        const recorded = isMadeByARun
            ? await this.recordedSince(asked, since, SCHEDULED_CHANGE_FAILED, (changes) =>
                  namesTheScheduledChange(changes, sub),
              )
            : [];
        const reasons = reasonsToShow(
            recorded,
            isMadeByARun ? this.whereNoneIsRecorded : 'no-run',
            since,
            now,
        );
        if (!reasons) return null;
        if (isMadeByARun && recorded.length === 0 && (await this.neverHadAContract(asked))) {
            return null;
        }
        const change = {
            kind: 'scheduled-change',
            since: since.toISOString(),
            subscriptionEnded: subscriptionHasEnded(sub, now),
            reasons,
        } as const;
        if (!this.account) return { ...change, charging: null };
        const contracts = await asked.contracts();
        const charging = chargingBesideAScheduledChange(sub, now, contracts, {
            isMadeByARun,
            attempted: recorded.length > 0,
            waitsForAMove: await this.waitsForOneOf(asked, moves),
        });
        return { ...change, charging };
    }

    /** Whether the account leaves anything out for one of `moves`. */
    private async waitsForOneOf(
        asked: Asked,
        moves: readonly VersionRetiredNotice[],
    ): Promise<boolean> {
        for (const { effectiveAt } of moves) {
            if ((await this.chargingBeside(asked, new Date(effectiveAt))) === 'nothing') {
                return true;
            }
        }
        return false;
    }

    /** What the move due since `since` means for what is charged (`chargingBesideAMove`). */
    private async chargingBeside(
        { sub, now, contracts, bookings }: Asked,
        since: Date,
    ): Promise<ChangeNotMadeCharging | null> {
        const booked = { sub, bookings: await bookings() };
        return chargingBesideAMove(booked, since, now, await contracts());
    }

    /**
     * The move `notice` announced, or null where nothing is to be said of it.
     * `changeDue` is since when a scheduled change is shown that a run makes: a
     * move of a later day comes after it (`RetirementMoveService`), so without an
     * attempt on record none is missing. No run makes a move any more once the
     * subscription was ended at once: its contract is over with it, and a move
     * writes no first one (`SC-SUB-055`). That is told only where the plan stays
     * uncharged for it, for nobody can do anything about it.
     */
    private async moveNotMade(
        asked: Asked,
        notice: VersionRetiredNotice,
        changeDue: Date | null,
    ): Promise<AdminChangeNotMade | null> {
        const { sub, now } = asked;
        const since = new Date(notice.effectiveAt);
        const recorded = await this.recordedSince(asked, since, RETIREMENT_MOVE_FAILED, (changes) =>
            namesTheMove(changes, notice),
        );
        if (recorded.length === 0 && changeDue !== null && changeDue < since) return null;
        const reasons = reasonsToShow(recorded, this.whereNoneIsRecorded, since, now);
        if (!reasons) return null;
        const contracts = await asked.contracts();
        const charging = this.account ? await this.chargingBeside(asked, since) : null;
        const subscriptionEnded = subscriptionHasEnded(sub, now);
        const isMadeNoMore =
            Boolean(this.contractFreeze) &&
            sub.status !== 'TRIAL' &&
            subscriptionEnded &&
            !contracts.inForce;
        if (isMadeNoMore && charging !== 'never') return null;
        return {
            kind: 'retirement-move',
            since: since.toISOString(),
            charging,
            subscriptionEnded,
            reasons,
        };
    }

    private get whereNoneIsRecorded(): 'not-recorded' | 'log-not-read' {
        return this.auditQuery ? 'not-recorded' : 'log-not-read';
    }

    /**
     * Why the runs could not make the change `isAboutIt` recognises, as they
     * recorded it as `action` since `since`; none where the audit log is not
     * read. The port may be an application's own, so an entry it answers for
     * another tenant is left out here as well.
     */
    private async recordedSince(
        { tenantId }: Asked,
        since: Date,
        action: string,
        isAboutIt: Parameters<typeof reasonsOnRecord>[1],
    ): Promise<ReturnType<typeof reasonsOnRecord>> {
        if (!this.auditQuery) return [];
        const entries = await this.auditQuery.list({
            tenantId,
            action,
            from: since.toISOString(),
            pageSize: ATTEMPTS_READ,
        });
        return reasonsOnRecord(
            entries.filter((entry) => entry.tenantId === tenantId),
            isAboutIt,
        );
    }

    /**
     * Whether a change that is made would write the tenant its first contract.
     * False where the platform writes no contracts: a change writes none there, so
     * no application has a reason to leave one lying, and the store handed over
     * for reading may stand empty for every tenant. False as well where no store
     * is there to read.
     */
    private async neverHadAContract({ contracts }: Asked): Promise<boolean> {
        if (!this.contractFreeze || !this.contracts) return false;
        return !(await contracts()).ever;
    }

    private async bookingsOf({
        id,
    }: SubscriptionUsageRecord): Promise<readonly SubscriptionBundleRecord[]> {
        return id && this.bookings ? this.bookings.listBySubscription(id) : [];
    }

    private async contractsOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<ContractsOfTheTenant> {
        const inForce = this.contractFreeze
            ? await hasContractToSucceed(this.contractFreeze, tenantId, sub, now)
            : false;
        if (inForce) return { inForce, ever: true };
        const ofTheTenant = (await this.contracts?.list({ tenantId })) ?? [];
        return { inForce, ever: ofTheTenant.length > 0 };
    }
}
