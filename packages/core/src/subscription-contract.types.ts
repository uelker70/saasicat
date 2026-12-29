import type { EffectiveLimitsSnapshot } from './entitlement-snapshot.types.js';
import type { LegalIdentity, PartyAddress } from './legal-identity.js';
import type { TaxTreatment } from './tax.types.js';

export type ContractLineItemKind = 'plan' | 'bundle' | 'discount';
export type SubscriptionContractStatus = 'active' | 'scheduled' | 'terminated' | 'superseded';

/**
 * The statuses a contract is looked up under when asking "what is this tenant
 * on right now" — `scheduled` included, because a contract that starts today
 * and has not been switched to `active` yet is still the one in force at its
 * own `effectiveFrom`.
 *
 * One list rather than one per adapter: the two adapters have to answer
 * `findActiveByTenantId` the same way, and a status added here must not reach
 * only whichever of them somebody remembered.
 */
/**
 * How many bundle versions one price lookup may name.
 *
 * One number rather than two: the server validates against it and the client
 * batches to stay inside it, and a client that learned the cap by receiving a
 * 400 would fail silently — the lookup answers with an empty map, and every
 * card falls back to a catalogue price the tenant may not be charged.
 */
export const BUNDLE_PRICE_LOOKUP_LIMIT = 200;

export const ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES: readonly SubscriptionContractStatus[] = [
    'active',
    'scheduled',
];

export interface ContractLineItemRecord {
    id: string;
    contractId: string;
    kind: ContractLineItemKind;
    sourceKey: string;
    sourceVersionId: string | null;
    titleSnapshot: string;
    descriptionSnapshot: string | null;
    quantity: number;
    unit: string | null;
    /**
     * What the line costs over one of its billing periods, `quantity` already
     * in it — not a unit price. A contract's totals take its lines as they
     * stand, each counted as often as it falls due in one period of the
     * contract, and are refused where they do not add up.
     */
    priceNet: number;
    /** `priceNet` with the line's share of the tax its rhythm owes. */
    priceGross: number;
    billingCycle: 'monthly' | 'yearly';
    /**
     * ISO 4217, as the line was booked in.
     *
     * An installation sells in one currency at a time, so this is never a
     * choice the line makes — it is what keeps the line meaning what it meant
     * after the configured currency is migrated to another one.
     */
    currency: string;
    /**
     * The tax rate in percent that was applied, recorded rather than left in
     * the ratio between net and gross. That ratio is not the rate: it cannot be
     * reproduced for a rounded gross, cannot express an exempt or reverse-charge
     * line, and does not survive a rate change.
     */
    taxRate: number;
    /**
     * The tax contained in the line — exactly `priceGross - priceNet`, so the
     * line cannot disagree with itself. Rounded once, when the line is written.
     */
    taxAmount: number;
    minimumTermUntil: Date | null;
    featuresSnapshot: string[];
    quotaEffectsSnapshot: Record<string, number>;
    metadata: Record<string, unknown> | null;
    createdAt: Date;
}

export interface SubscriptionContractPriceSnapshot {
    currency: string;
    billingCycle: 'monthly' | 'yearly';
    subtotalNet: number;
    discountNet: number;
    totalNet: number;
    /**
     * The tax rate this contract's total was computed at, as a percentage:
     * 19 means 19 %, as every tax rate in SaaSiCat is.
     */
    vatRate: number;
    totalGross: number;
}

/**
 * The subscriber as a contract copied it on the day it was concluded.
 *
 * The invoice email is not part of it: it says how the party is reached, not
 * who the party is, and a contract is kept for years after an address like that
 * stopped mattering.
 */
export interface ContractSubscriberParty extends LegalIdentity, PartyAddress {
    customerNumber: string;
}

/** The issuer as `config/saas.yaml` named it on the day a contract was concluded. */
export interface ContractIssuerParty extends LegalIdentity, PartyAddress {}

/** Who a contract is between, copied when it is concluded. */
export interface SubscriptionContractParties {
    subscriberId: string;
    subscriber: ContractSubscriberParty;
    /**
     * `null` on a contract whose parties the subscriber migration copied, and on
     * one concluded before a contract needed an issuer; neither is invoiced
     * (`SC-AUD-020`).
     */
    issuer: ContractIssuerParty | null;
}

export interface SubscriptionContractRecord extends SubscriptionContractParties {
    id: string;
    /**
     * The tenant the contract was concluded for, kept as a trace. The contract
     * belongs to its subscriber and outlives the tenant.
     */
    tenantId: string;
    /**
     * The parties were copied by the migration that attached contracts
     * concluded before subscribers existed, not on the day the contract was
     * concluded. Either party may have changed in between, so such a copy is
     * never presented as what was agreed.
     */
    partiesMigrated: boolean;
    /**
     * The tax treatment the installation's tax adapter decided when the
     * contract was concluded, with the adapter's name and version
     * (`SC-PRIC-038`). `null` for a contract concluded without an adapter,
     * before one existed, or by a path that does not ask one yet; each invoice
     * then takes the adapter's answer when it is issued.
     */
    taxTreatment: TaxTreatment | null;
    /**
     * The days of notice a cancellation of this contract is judged by, in its
     * rhythm: what `config/saas.yaml#tenantBilling.cancellationNoticeDays`
     * named for that rhythm when the subscriber concluded or changed the
     * contract — a successor the operator or the platform writes keeps those
     * of the contract it replaces — and never what the file names later
     * (`SC-CANC-048`).
     */
    cancellationNoticeDays: number;
    /**
     * The version of the operator's terms `config/saas.yaml#terms` named when
     * the subscriber concluded or changed the contract — a successor the
     * operator or the platform writes keeps that of the contract it replaces
     * (`SC-CFG-038`); `null` where it named none. The terms of that version
     * are archived as they were.
     */
    termsVersion: string | null;
    /**
     * When the subscriber agreed to `termsVersion` and `cancellationNoticeDays`:
     * when they concluded or changed the contract, or scheduled the change it
     * was written for. A successor the operator or the platform writes keeps
     * it with them, and a change that takes effect later compares its own
     * against it (`ContractAgreement`).
     */
    agreedAt: Date;
    status: SubscriptionContractStatus;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    originalOfferId: string | null;
    originalPlanVersionId: string | null;
    originalBundleVersionIds: string[];
    entitlementSnapshot: EffectiveLimitsSnapshot | null;
    priceSnapshot: SubscriptionContractPriceSnapshot;
    promotionSnapshots: unknown[];
    promoCodeSnapshots: unknown[];
    termsSnapshot: Record<string, unknown> | null;
    lineItems: ContractLineItemRecord[];
    createdAt: Date;
    updatedAt: Date;
}

export type NewContractLineItemData = Omit<
    ContractLineItemRecord,
    'id' | 'contractId' | 'createdAt'
>;

/**
 * A contract as a caller asks for it. The parties are not among it: the
 * platform copies them from the tenant's subscriber and the configuration when
 * the contract is written, so no caller can name a party of its own.
 */
export interface CreateSubscriptionContractData {
    tenantId: string;
    status?: SubscriptionContractStatus;
    effectiveFrom: Date;
    effectiveUntil?: Date | null;
    originalOfferId?: string | null;
    originalPlanVersionId?: string | null;
    originalBundleVersionIds?: string[];
    entitlementSnapshot?: EffectiveLimitsSnapshot | null;
    priceSnapshot: SubscriptionContractPriceSnapshot;
    promotionSnapshots?: unknown[];
    promoCodeSnapshots?: unknown[];
    termsSnapshot?: Record<string, unknown> | null;
    lineItems: NewContractLineItemData[];
}

/** What a repository writes: the contract as asked for, with the parties the platform copied. */
export interface NewSubscriptionContractData extends CreateSubscriptionContractData {
    parties: SubscriptionContractParties;
    /**
     * The parties are a copy the migration made rather than what was agreed —
     * set where a successor takes them over from a contract that says so, so
     * that the copy is not passed off as agreed one contract later. Absent
     * means `false`.
     */
    partiesMigrated?: boolean;
    /**
     * The treatment the platform had the tax adapter decide, recorded as it
     * was answered and never rewritten. Absent means `null`.
     */
    taxTreatment?: TaxTreatment | null;
    /**
     * The days of notice of the contract's rhythm as `config/saas.yaml` names
     * them now, which the platform records with every contract it writes.
     */
    cancellationNoticeDays: number;
    /** The version of the terms `config/saas.yaml` names now; `null` where it names none. */
    termsVersion: string | null;
    /** When the subscriber agreed to the two above. */
    agreedAt: Date;
}

/**
 * What the subscriber agreed to: the version of the operator's terms and the
 * days of notice `config/saas.yaml` named when they did, and when that was. A
 * change they schedule records it, and the contract written when the change
 * takes effect records the later of it and the agreement of the contract in
 * force (`SC-CFG-038`, `SC-CANC-048`): a subscriber who agreed to newer terms
 * in between has agreed to them for the whole contract.
 */
export interface ContractAgreement {
    termsVersion: string | null;
    /** The days of notice of the rhythm the change ends in. */
    cancellationNoticeDays: number;
    agreedAt: Date;
}

export interface TerminateSubscriptionContractData {
    /**
     * The tenant the caller read the contract under. The write matches it as
     * well as the id, so an id that reaches the call by mistake cannot end
     * another tenant's contract, whether or not a row policy would stop it.
     */
    tenantId: string;
    effectiveUntil: Date;
    /**
     * The terminal status, or `null` to end the contract by date alone.
     *
     * `findActiveByTenantId` already asks its question as a window —
     * `effectiveFrom <= asOf` and `effectiveUntil` null or after it — so a
     * contract given an end in the FUTURE is found until that moment and not
     * afterwards, with no scheduled job to flip anything.
     *
     * Writing a terminal status instead makes the contract disappear from that
     * lookup at once, which for a cancellation declared months ahead removes an
     * agreement the customer is still under. Null is how a caller says "it ends
     * then", and a status is how it says "it is over now".
     */
    status: Extract<SubscriptionContractStatus, 'terminated' | 'superseded'> | null;
}

/**
 * Ends a contract because a successor takes its place — on the condition that
 * it is still as the caller read it.
 */
export interface SupersedeSubscriptionContractData {
    /**
     * The tenant the caller read the contract under. The write matches it as
     * well as the id, so an id that reaches the call by mistake cannot end
     * another tenant's contract, whether or not a row policy would stop it.
     */
    tenantId: string;
    /** When the successor takes over; written as the contract's `effectiveUntil`. */
    at: Date;
    /**
     * The `effectiveUntil` the caller read. A contract whose end moved since —
     * a cancellation capped it, or ended it — is not superseded.
     */
    readEffectiveUntil: Date | null;
    /**
     * `terminated` where the contract was over as the caller read it: one a
     * tenant left, ended before the contract that takes its place could be
     * written, as an activation's own may be (`SC-CHG-057`). It is superseded
     * where it still has that status and that end. Left out for one that is `active` or
     * `scheduled`.
     */
    readStatus?: Extract<SubscriptionContractStatus, 'terminated'>;
    /**
     * `false` where the contract is replaced before it begins: in force on no
     * day (`neverInForce`), it is due no confirmation any more, and the
     * subscriber is sent the one of its successor. Written with the end, so no
     * run in between confirms a contract that binds nobody. Left out for a
     * contract that ran, which stays due the one it was written with.
     */
    confirmationDue?: false;
}

export interface SubscriptionContractFilter {
    tenantId?: string;
    /**
     * Only the contracts of these tenants, and none where the list is empty:
     * one read for several tenants, where asking each by `tenantId` would be
     * a query per tenant and leaving the tenant out would read the whole
     * installation's contracts. Beside `tenantId`, only that tenant's, where
     * it is among them.
     */
    tenantIds?: readonly string[];
    /** The subscriber the contracts are concluded with, whichever tenant they were for. */
    subscriberId?: string;
    status?: SubscriptionContractStatus;
    asOf?: Date;
    /**
     * Only the contracts running from this moment on: in force at it or
     * beginning after it — a status of `ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES`,
     * and no `effectiveUntil` or one after the moment. What a tenant has
     * superseded, terminated or let end by its date is left out, so the read
     * stays as small as what runs, however long the history grows.
     *
     * Like every field, it narrows together with the others: beside `status`
     * only that status of the two is left, beside `asOf` only the contracts
     * that have also begun by then.
     */
    runningFrom?: Date;
}

/** One contract still running, and the issuer it was concluded under. */
export interface RunningContractIssuer {
    id: string;
    /** The tenant it was concluded for, kept as a trace. */
    tenantId: string;
    /**
     * The legal name on the issuer copy, or `null` where the contract names no
     * issuer — it was concluded while `config/saas.yaml` named none, or its
     * party copy was made by the migration that attached contracts concluded
     * before subscribers existed.
     */
    issuerLegalName: string | null;
    effectiveFrom: Date;
}

/** How many contracts are concluded and not yet over, and the first few of them. */
export interface RunningContractIssuers {
    /** All of them, whether or not the list below holds them all. */
    total: number;
    /** At most the limit the caller asked for, oldest first. */
    contracts: RunningContractIssuer[];
}

export interface InvoiceLineItemSnapshot {
    sourceContractLineItemId: string;
    sourceKey: string;
    sourceVersionId: string | null;
    kind: ContractLineItemKind;
    title: string;
    description: string | null;
    quantity: number;
    unit: string | null;
    priceNet: number;
    priceGross: number;
    billingCycle: 'monthly' | 'yearly';
    currency: string;
    taxRate: number;
    taxAmount: number;
    minimumTermUntil: Date | null;
    metadata: Record<string, unknown> | null;
}

export interface SubscriptionContractInvoiceSnapshot {
    contractId: string;
    tenantId: string;
    originalOfferId: string | null;
    currency: string;
    billingCycle: 'monthly' | 'yearly';
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    subtotalNet: number;
    discountNet: number;
    totalNet: number;
    vatRate: number;
    totalGross: number;
    lineItems: InvoiceLineItemSnapshot[];
}
