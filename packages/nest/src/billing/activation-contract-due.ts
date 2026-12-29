// The contract an activation still owes. An activation stands whether or not its
// contract could be written after it (`SC-CHG-027`), so it records with itself
// that one is due: from when, at which version and rhythm, and on which terms.
// Whatever writes the contract later writes the one agreed then and not one of
// that later day, which would leave the days in between charged by nobody
// (`SC-CHG-057`).
//
// It records so whether or not a contract runs already: that one names what the
// tenant left, and nothing but the row of the subscription would tell from when.
//
// Pure: the caller hands over what the subscription was told and the tenant's
// contracts, and the contract freeze writes.

import {
    assertBillingCycle,
    toContractAgreement,
    type ActivationContractDueNotice,
    type BillingCycle,
    type ContractAgreement,
    type NoticeToRecord,
    type SubscriptionContractRecord,
    type SubscriptionNoticeRecord,
} from '@saasicat/core';

import { isRecord } from './charges/charge-entries.js';

const KIND: ActivationContractDueNotice['kind'] = 'activation-contract-due';

/** The contract an activation agreed to, as it is written later. */
export interface ContractOfAnActivation {
    /** When the plan was activated: from then on the contract counts. */
    readonly at: Date;
    readonly planKey: string;
    /** The version it bound; null where nothing read plan versions then. */
    readonly planVersionId: string | null;
    readonly billingCycle: BillingCycle;
    readonly agreement: ContractAgreement;
    /** The end the contract the tenant left had then; null where it had none, or none ran. */
    readonly contractLeftEndsAt: Date | null;
    /** When the promo code written with it was redeemed; null where none was. */
    readonly codeRedeemedAt: Date | null;
    /** The code its store redeems beside it, once it stands; null where none is. */
    readonly codeRedeemedBeside: string | null;
}

/** What is recorded of `activation` with it, for the subscription `subscriptionId` of `tenantId`. */
export function activationContractDueNotice(
    { tenantId, subscriptionId }: { readonly tenantId: string; readonly subscriptionId: string },
    activation: ContractOfAnActivation,
): NoticeToRecord {
    const { at, planKey, planVersionId, billingCycle, agreement } = activation;
    const { contractLeftEndsAt, codeRedeemedAt, codeRedeemedBeside } = activation;
    const content: ActivationContractDueNotice = {
        kind: KIND,
        tenantId,
        subscriptionId,
        activatedAt: at.toISOString(),
        planKey,
        planVersionId,
        billingCycle,
        termsVersion: agreement.termsVersion,
        cancellationNoticeDays: agreement.cancellationNoticeDays,
        contractLeftEndsAt: contractLeftEndsAt?.toISOString() ?? null,
        codeRedeemedAt: codeRedeemedAt?.toISOString() ?? null,
        codeRedeemedBeside,
    };
    return { tenantId, subscriptionId, kind: KIND, subject: content.activatedAt, content };
}

/**
 * The contract the latest activation recorded among `told` still owes beside
 * `contracts`, every one of the tenant; null where none is recorded or it is
 * settled. Any contract that begins at the activation or after it settles it,
 * also one that has ended since, so that an activation is given one contract and
 * no second. One that began before does not, whether it still runs or ended in
 * the meantime: it names what the tenant left, and the activation's own takes
 * its place from the activation on.
 */
export function contractAnActivationOwes(
    told: readonly SubscriptionNoticeRecord[],
    contracts: readonly SubscriptionContractRecord[],
): ContractOfAnActivation | null {
    const [latest] = activationsRecorded(told).sort((a, b) => b.at.getTime() - a.at.getTime());
    if (!latest) return null;
    return contracts.some(({ effectiveFrom }) => effectiveFrom >= latest.at) ? null : latest;
}

/** How long an activation may take to redeem the code sent with it; none answers after that. */
const REDEEMS_WITHIN_MS = 5 * 60_000;

/**
 * Whether `activation` is still about to redeem the code sent with it at `now`,
 * `redeemed` being the one that stands. Its contract waits for that: written
 * without the code, it would have a period charged in full that the contract
 * the activation then writes has no discount to take off any more.
 */
export function awaitsItsCode(
    { at, codeRedeemedBeside }: ContractOfAnActivation,
    redeemed: { readonly code: string } | null,
    now: Date,
): boolean {
    if (codeRedeemedBeside === null || redeemed?.code === codeRedeemedBeside) return false;
    return now.getTime() - at.getTime() < REDEEMS_WITHIN_MS;
}

/**
 * Whether the code `redeemed` for the subscription is the one `activation` came
 * with, and so one its contract names from the first day: redeemed on its write,
 * or sent with it and redeemed beside it. Any other was redeemed since.
 */
export function cameWithTheActivation(
    { at, codeRedeemedAt, codeRedeemedBeside }: ContractOfAnActivation,
    redeemed: { readonly code: string; readonly redeemedAt: Date },
): boolean {
    return redeemed.redeemedAt <= (codeRedeemedAt ?? at) || redeemed.code === codeRedeemedBeside;
}

/**
 * The same, for whoever has not read the contracts: `contractsOf` is asked only
 * where an activation is recorded at all.
 */
export async function contractOwedAmong(
    told: readonly SubscriptionNoticeRecord[],
    contractsOf: () => Promise<readonly SubscriptionContractRecord[]>,
): Promise<ContractOfAnActivation | null> {
    if (activationsRecorded(told).length === 0) return null;
    return contractAnActivationOwes(told, await contractsOf());
}

/** Every activation recorded among `told`, as its contract was agreed. */
export function activationsRecorded(
    told: readonly SubscriptionNoticeRecord[],
): ContractOfAnActivation[] {
    return told.filter((record) => record.kind === KIND).map(asRecorded);
}

/**
 * The activation `record` holds. Refused where a value cannot be read: passed
 * over, the days since the activation would be charged by nobody, and nobody
 * would hear of it.
 */
function asRecorded({ id, content }: SubscriptionNoticeRecord): ContractOfAnActivation {
    const where = `subscription_notices row '${id}'`;
    const held = isRecord(content) ? content : {};
    const { planKey, planVersionId = null, billingCycle } = held;
    const { termsVersion = null, cancellationNoticeDays } = held;
    const { contractLeftEndsAt = null, codeRedeemedAt = null, codeRedeemedBeside = null } = held;
    const at = momentIn(held.activatedAt);
    const leftEndsAt = contractLeftEndsAt === null ? null : momentIn(contractLeftEndsAt);
    const redeemedAt = codeRedeemedAt === null ? null : momentIn(codeRedeemedAt);
    if (
        !at ||
        typeof planKey !== 'string' ||
        !isTextOrNull(planVersionId) ||
        !isTextOrNull(termsVersion) ||
        !isTextOrNull(codeRedeemedBeside) ||
        typeof cancellationNoticeDays !== 'number' ||
        (contractLeftEndsAt !== null && !leftEndsAt) ||
        (codeRedeemedAt !== null && !redeemedAt)
    ) {
        throw new Error(`${where} does not hold the contract an activation owes.`);
    }
    assertBillingCycle(billingCycle, where);
    const agreement = toContractAgreement(
        { termsVersion, cancellationNoticeDays, agreedAt: at },
        where,
    );
    if (!agreement) throw new Error(`${where} does not say what an activation agreed to.`);
    return {
        at,
        planKey,
        planVersionId,
        billingCycle,
        agreement,
        contractLeftEndsAt: leftEndsAt,
        codeRedeemedAt: redeemedAt,
        codeRedeemedBeside,
    };
}

function isTextOrNull(value: unknown): value is string | null {
    return value === null || typeof value === 'string';
}

function momentIn(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const moment = new Date(value);
    return Number.isNaN(moment.getTime()) ? null : moment;
}
