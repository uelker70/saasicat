// A trial that ran out becomes a paid subscription when the application says
// so, in one call.
//
// SaaSiCat never converts a trial by itself: whether one that reached its end
// is paid for — a payment method entered, a plan chosen — is the application's
// rule, as is whether it ends (`TrialEndService`). What converting it takes is
// the platform's: the subscription, the contract, the first period of the plan
// and of each add-on, and the first charges belong together, and one of them
// missing is a customer who uses what nobody charges.
//
// So they are written together, on one transaction under the lock on the
// subscription, or not at all; what is written is decided in
// `trial-conversion.ts` and carried out here. Everything that can refuse is
// asked before the lock is taken. Where the subscription, a booking or a
// contract moved between the decision and its lock, it is decided again.
//
// Two things follow the commit, and the conversion stands without either: the
// journal is asked once more, for what only a run of its own writes, which the
// next run does as well; and the audit entry.

import {
    ConflictException,
    HttpException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    AuditActor,
    RlsBypassPort,
    SubscriberChargeRecord,
    SubscriptionBundleRepository,
    TenantSubscriptionWritePort,
    TransactionContext,
} from '@saasicat/core';

import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { BookingLock, SUBSCRIPTION_CHANGED, type UnderTheBookingLock } from './booking-lock.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_WRITE_PORT_TOKEN } from './tenant-billing.tokens.js';
import {
    TrialConversionContractService,
    type ContractOfAConversion,
} from './trial-conversion-contract.service.js';
import { TrialConversionReadingService } from './trial-conversion-reading.service.js';
import {
    decideTrialConversion,
    type TrialConversionPlan,
    type TrialConversionRefused,
    type TrialConvertedBefore,
    type TrialToConvert,
} from './trial-conversion.js';

/** Who converts a trial where the application names nobody, as the audit log tags a job. */
const TRIAL_CONVERSION_JOB = platformJobActor('trials-converted');

/** How a trial is converted. */
export interface TrialConversionOptions {
    /**
     * From when it is paid: the trial's end where left out, however late the
     * call comes, or a later moment up to now.
     */
    readonly from?: Date;
    /** Who converts it, for the audit log; a job of the platform's where the application names nobody. */
    readonly by?: AuditActor;
}

/** The contract a converted trial is paid under. */
export interface ContractOfAConvertedTrial {
    /**
     * `kept`: the one that stood says what is paid for. `replaced`: a new one
     * took its place. `first`: the tenant had none. `none`: the installation
     * writes no contracts and the tenant has none.
     */
    readonly outcome: 'kept' | 'replaced' | 'first' | 'none';
    /** The contract from the start of paid time on; null for `none`. */
    readonly contractId: string | null;
}

/** An add-on that ended as paid time began, because the plan includes it. */
export interface AddOnEndedByAConversion {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes it, by the names a subscriber knows: the plan, and the add-ons beside it that share in it. */
    readonly coveredBy: string;
}

/** What converting a trial did, or what stands where it was converted before. */
export interface TrialConverted {
    /** Whether this call converted it. False where an earlier one did: then nothing was written. */
    readonly converted: boolean;
    /**
     * The plan's period on record: the first one, from the start of paid time,
     * where this call converted the trial.
     */
    readonly period: { readonly start: Date; readonly end: Date } | null;
    readonly contract: ContractOfAConvertedTrial;
    /**
     * What this call charged; empty where the installation keeps no journal, and
     * where the plan's version is replaced from the day the trial ended and that
     * move is still to come, which then charges it (`SC-PRIC-154`).
     */
    readonly charges: readonly SubscriberChargeRecord[];
    /** The add-ons this call ended. */
    readonly addOnsEnded: readonly AddOnEndedByAConversion[];
}

/** A conversion decided, with the contract it writes composed. */
interface ConversionToWrite {
    readonly plan: TrialConversionPlan;
    readonly subscriptionId: string;
    /** Null where the contract that stands stays, or the installation writes none. */
    readonly contract: ContractOfAConversion | null;
    readonly convertTrial: NonNullable<TenantSubscriptionWritePort['convertTrial']>;
}

/** What a call finds: a trial to convert, or one converted before. */
type Decided =
    | { readonly converts: ConversionToWrite }
    | { readonly converts: null; readonly stands: TrialConverted };

@Injectable()
export class TrialConversionService {
    private readonly logger = new Logger(TrialConversionService.name);

    constructor(
        @Inject(TrialConversionReadingService)
        private readonly reading: TrialConversionReadingService,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: TenantSubscriptionWritePort,
        @Inject(BookingLock) private readonly lock: BookingLock,
        @Inject(CoveredAddOnEndService) private readonly addOnEnds: CoveredAddOnEndService,
        // Optional: without bookings no first period of one is opened.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Bound where contracts are frozen; without it the conversion writes none.
        @Optional()
        @Inject(TrialConversionContractService)
        private readonly contracts: TrialConversionContractService | null = null,
        // Optional: without the journal nothing is charged here.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
    ) {}

    /**
     * Converts the trial of `tenantId`, which ran out, into a paid
     * subscription: active on the plan it is on, or on that of a change it
     * scheduled, under a contract that names it and every add-on that runs,
     * each in its first paid period, and charged. An add-on the plan includes
     * whole ends as paid time begins. Everything is written or nothing is.
     *
     * Called again it writes nothing and answers what stands, so a job may
     * repeat it. Refuses a tenant without a subscription
     * (`SUBSCRIPTION_NOT_FOUND`), a trial that still runs
     * (`TRIAL_STILL_RUNNING`) or was cancelled (`TRIAL_CANCELLED`), a
     * subscription that never was one (`SUBSCRIPTION_IS_NO_TRIAL`) or has
     * ended (`SUBSCRIPTION_ENDED`), a start before the trial's end or after
     * `now` (`TRIAL_CONVERSION_START_OUT_OF_RANGE`), one whose concluded
     * contract begins later (`TRIAL_CONTRACT_NOT_BEGUN`), and one whose
     * contract ended since that start with none running now
     * (`TRIAL_CONTRACT_ENDED`: name its end as `from`); then what its contract
     * is refused for: no subscriber, a tax not supported, a plan or an add-on
     * not sold as booked. Where the subscription moves again each
     * time it is decided, `SUBSCRIPTION_CHANGED`: a later call decides afresh.
     *
     * Whether the tenant has a payment method in use is the application's to
     * ask before.
     */
    async convert(
        tenantId: string,
        { from, by = TRIAL_CONVERSION_JOB }: TrialConversionOptions = {},
        now: Date = new Date(),
    ): Promise<TrialConverted> {
        // A job of the application's, asking for one tenant without a request
        // of that tenant's: an installation with row-level security answers it
        // only inside the frame.
        return readAcrossTenants(this.rlsBypass, async () => {
            // The bookings are held as they ran at the trial's end, so one that
            // ended since belongs to what the decision stands on.
            const at = (await this.reading.trialEndOf(tenantId)) ?? now;
            const written = await this.lock.decideUntilItHolds(
                tenantId,
                at,
                () => this.decide(tenantId, from, now),
                async (decided, tx, running) =>
                    decided.converts
                        ? this.write(tenantId, decided.converts, now, { tx, running })
                        : decided.stands,
            );
            if (!written) throw new ConflictException(SUBSCRIPTION_CHANGED);
            const { decided, written: answer } = written;
            if (!decided.converts) return answer;
            await recordChargesAfter(this.charges, tenantId, 'a trial converted', this.logger);
            await this.audited(tenantId, by, decided.converts.plan, answer);
            return answer;
        });
    }

    /** What converting the trial takes, with everything asked that could refuse it. */
    private async decide(tenantId: string, from: Date | undefined, now: Date): Promise<Decided> {
        const read = await this.reading.read(tenantId);
        const plan = decideTrialConversion(read, { from, now });
        if (plan.outcome === 'refused') throw refusalOf(plan);
        if (plan.outcome === 'converted-before') {
            return { converts: null, stands: asItStands(plan, read) };
        }
        const convertTrial = this.writes.convertTrial?.bind(this.writes);
        if (!convertTrial) {
            throw new Error(
                'The TenantSubscriptionWritePort has no `convertTrial`: the platform cannot ' +
                    'convert a trial without risking one that was cancelled meanwhile. Both ' +
                    'shipped adapters have it; a port of your own adds it.',
            );
        }
        if (plan.firstPeriods.length > 0 && !this.bookings?.openFirstPeriod) {
            throw new Error(
                'The SubscriptionBundleRepository has no `openFirstPeriod`: an add-on booked in ' +
                    'the trial would run on and never be charged. Both shipped adapters have it; ' +
                    'a repository of your own adds it.',
            );
        }
        const subscriptionId = read.subscription?.id;
        if (!subscriptionId) {
            throw new Error(
                `The SubscriptionUsagePort answered the subscription of tenant ${tenantId} ` +
                    'without its id, which its add-ons and charges are kept under. Both shipped ' +
                    'adapters pass it; a port of your own adds it.',
            );
        }
        const bookings = this.reading.readsBookings ? read.bookings : null;
        const contract = (await this.contracts?.compose(tenantId, plan, bookings)) ?? null;
        return { converts: { plan, subscriptionId, contract, convertTrial } };
    }

    /**
     * Writes the conversion on the lock's transaction. The trial is claimed
     * first: every write after it stands on a subscription nobody can cancel
     * or convert beside this one. A row that moved throws, and all of it rolls
     * back.
     */
    private async write(
        tenantId: string,
        { plan, subscriptionId, contract, convertTrial }: ConversionToWrite,
        now: Date,
        lock: UnderTheBookingLock,
    ): Promise<TrialConverted> {
        const { tx } = lock;
        const { converted } = await convertTrial(tenantId, plan.write, tx);
        if (!converted) throw new ConflictException(SUBSCRIPTION_CHANGED);
        await this.addOnEnds.endUnderTheLock(
            {
                tenantId,
                subscriptionId,
                addOns: plan.addOnsEnding,
                at: plan.start,
                by: { kind: 'plan-change', planKey: plan.write.planId },
                recorded: false,
            },
            lock,
        );
        await this.openFirstPeriods(plan, tx);
        const written = contract && (await this.contracts?.write(contract, tx));
        await this.charges?.holdAccountOf(tenantId, tx);
        const charges = (await this.charges?.recordDueChargesOn(tenantId, now, tx)) ?? [];
        return {
            converted: true,
            period: { start: plan.write.periodStart, end: plan.write.periodEnd },
            contract: written
                ? { outcome: contract.previous ? 'replaced' : 'first', contractId: written.id }
                : contractThatStands(plan),
            charges,
            addOnsEnded: plan.addOnsEnding.map(
                ({ subscriptionBundleId, bundleName, coveredBy }) => ({
                    subscriptionBundleId,
                    bundleName,
                    coveredBy,
                }),
            ),
        };
    }

    private async openFirstPeriods(
        { firstPeriods }: TrialConversionPlan,
        tx: TransactionContext,
    ): Promise<void> {
        for (const { subscriptionBundleId, input } of firstPeriods) {
            const opened = await this.bookings?.openFirstPeriod?.(subscriptionBundleId, input, tx);
            if (!opened) throw new ConflictException(SUBSCRIPTION_CHANGED);
        }
    }

    /** The conversion stands by now, so an entry that cannot be written is logged and not answered. */
    private async audited(
        tenantId: string,
        by: AuditActor,
        { start, write }: TrialConversionPlan,
        { contract, addOnsEnded }: TrialConverted,
    ): Promise<void> {
        try {
            await this.audit?.log({
                actor: by,
                entity: 'Subscription',
                entityId: tenantId,
                tenantId,
                action: 'CONVERT_TRIAL',
                changes: {
                    trialEndedAt: write.trialEndsAt.toISOString(),
                    paidFrom: start.toISOString(),
                    plan: write.planId,
                    billingCycle: write.cycle,
                    planVersionId: write.planVersionId,
                    contract: contract.outcome,
                    contractId: contract.contractId,
                    addOnsEnded: addOnsEnded.map((addOn) => addOn.subscriptionBundleId),
                },
            });
        } catch (error) {
            this.logger.error(
                `The trial of tenant ${tenantId} converted, and the audit entry of it could not be ` +
                    `written: ${String(error)}`,
            );
        }
    }
}

const REFUSALS = {
    'not-found': NotFoundException,
    conflict: ConflictException,
    unprocessable: UnprocessableEntityException,
} as const;

function refusalOf({ as, body }: TrialConversionRefused): HttpException {
    return new REFUSALS[as](body);
}

/** The answer where the trial was converted before: what stands, and nothing done. */
function asItStands(
    { contract }: TrialConvertedBefore,
    { subscription }: TrialToConvert,
): TrialConverted {
    const start = subscription?.currentPeriodStart ?? null;
    const end = subscription?.currentPeriodEnd ?? null;
    return {
        converted: false,
        period: start && end && { start, end },
        contract: contract
            ? { outcome: 'kept', contractId: contract.id }
            : { outcome: 'none', contractId: null },
        charges: [],
        addOnsEnded: [],
    };
}

/** The contract the conversion left as it was, where it wrote none. */
function contractThatStands({ contract }: TrialConversionPlan): ContractOfAConvertedTrial {
    return 'contract' in contract
        ? { outcome: 'kept', contractId: contract.contract.id }
        : { outcome: 'none', contractId: null };
}
