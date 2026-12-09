import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    NewSubscriberDetails,
    PlanCatalogSettings,
    QuotedTax,
    QuotedTaxRefusal,
    SubscriberBusinessStatusResult,
    SubscriberContactChange,
    SubscriberContactField,
    SubscriberCorrectionRecord,
    SubscriberIdentityCorrection,
    SubscriberReadiness,
    SubscriberJoinRepository,
    SubscriberRecord,
    SubscriberRepository,
    SubscriberTaxOrigin,
    SubscriberTaxOriginChangeRecord,
    SubscriberVatIdCheckResult,
    SubscriptionContractParties,
    TransactionContext,
} from '@saasicat/core';
import {
    SUBSCRIBER_ERROR_CODES,
    TAX_ERROR_CODES,
    SUBSCRIBER_INVOICE_ADDRESS_FIELDS,
    contractPartiesOf,
    taxOriginOf,
} from '@saasicat/core';

import { PLAN_CATALOG_SETTINGS_TOKEN } from '../billing/plan-catalog.module.js';
import { codedError } from '../errors/coded-error.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import { assessNewSubscriber } from '../tax/assess-new-subscriber.js';
import {
    rateOfTheFile,
    taxRefusalIn,
    type TaxPeriod,
    type TaxTreatments,
} from '../tax/tax-treatments.js';
import { refusalOfQuotedTax } from './quoted-tax-refusal.js';
import { readinessOf, standingPeriod } from './subscriber-readiness.js';
import {
    identityIncomplete,
    invoiceAddressGapsOf,
    settleBusinessStatus,
    settleContactChange,
    settleIdentityCorrection,
    settleNewSubscriberDetails,
} from './subscriber-details.js';

import {
    SUBSCRIBER_JOIN_REPOSITORY_TOKEN,
    SUBSCRIBER_REPOSITORY_TOKEN,
} from './subscriber.tokens.js';

/**
 * What a tenant may change but not clear: the address an invoice names, and
 * the email it is sent to.
 */
const KEPT_BY_A_TENANT = [...SUBSCRIBER_INVOICE_ADDRESS_FIELDS, 'invoiceEmail'] as const;

/** Why nothing is concluded, and what to write, where `config/saas.yaml` names no issuer. */
const ISSUER_REQUIRED =
    'config/saas.yaml names no issuer, and this application concludes contracts: a contract ' +
    'names the legal entity on your side of it from the day it is concluded. Name it under ' +
    'issuer — its legalName, and the address and tax identifiers an invoice will carry.';

/** What a contract copies of its parties, and the tax origin of the same read. */
export interface ContractParty {
    parties: SubscriptionContractParties;
    /** `null` where no tax adapter decides. */
    origin: SubscriberTaxOrigin | null;
}

/**
 * The parties contracts are concluded with.
 *
 * SaaSiCat creates no tenants, so it cannot create their subscribers on its
 * own: wherever an application creates a tenant that will hold a subscription,
 * it calls `createForTenant` in the same transaction. Every way a contract
 * arises then finds the party it is concluded with, and refuses without one.
 */
@Injectable()
export class SubscriberService {
    private readonly logger = new Logger(SubscriberService.name);

    constructor(
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly repo: SubscriberRepository,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        @Optional()
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments | null = null,
        // Where the installation keeps joins: a subscriber joined into another
        // takes no change. Without it no subscriber was ever joined.
        @Optional()
        @Inject(SUBSCRIBER_JOIN_REPOSITORY_TOKEN)
        private readonly joins: SubscriberJoinRepository | null = null,
    ) {}

    /**
     * Whether a subscriber of these details may be created, asked before the
     * transaction that creates it: `assessNewSubscriber` from the tax module,
     * for an application that creates subscribers itself. Where a tax adapter
     * decides, details without the full address a contract names are refused
     * with `SUBSCRIBER_IDENTITY_INCOMPLETE` before the adapter is asked.
     * Answers the details with the check attached, which `createForTenant`
     * records.
     */
    assessNewSubscriber(
        details: NewSubscriberDetails,
        period: TaxPeriod,
    ): Promise<NewSubscriberDetails> {
        return assessNewSubscriber(this.taxes, details, period);
    }

    /**
     * Creates the tenant's subscriber and assigns its customer number, behind
     * the prefix `config/saas.yaml` names. With `tx` it is written on that
     * transaction and undone with it — pass the one the tenant is created on.
     *
     * Refused with `SUBSCRIBER_ALREADY_EXISTS` when the tenant has one: a second
     * party for the same tenant is not a correction of the first.
     *
     * Details `assessNewSubscriber` answered — they carry `vatIdCheck`, a
     * check or `null` — are created on `tx`, which they then require, and an
     * attached check is recorded with the subscriber on it.
     */
    async createForTenant(
        tenantId: string,
        details: NewSubscriberDetails,
        tx?: TransactionContext,
    ): Promise<SubscriberRecord> {
        const settled = settleNewSubscriberDetails(details);
        const check = details.vatIdCheck ?? null;
        // A check is evidence for the number it checked and for no other —
        // refused before anything is written.
        if (check && check.vatId !== settled.vatId) {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_DETAIL_INVALID, {
                    field: 'vatIdCheck',
                }),
            );
        }
        // The subscriber and its check are one write: apart, a failed check
        // would leave a subscriber without it, and the retry would meet
        // `SUBSCRIBER_ALREADY_EXISTS`. Asked of every assessed creation — its
        // details carry `vatIdCheck`, `null` included — and not only of one
        // that came with a check, so that a call without a transaction fails
        // on its first run, not on the first business that needed a check.
        if (details.vatIdCheck !== undefined && tx === undefined) {
            throw new Error(
                'SubscriberService.createForTenant records an assessed subscriber with its VAT id check on one transaction: pass the transaction the tenant is created on.',
            );
        }
        const created = await this.repo.createForTenant(
            {
                ...settled,
                tenantId,
                customerNumberPrefix: this.settings.subscribers?.customerNumberPrefix ?? '',
            },
            tx,
        );
        if (!created) {
            throw new ConflictException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_ALREADY_EXISTS, { tenantId }),
            );
        }
        if (check) await this.repo.recordVatIdCheck(created.id, check, tx);
        return created;
    }

    /** The tenant's subscriber, or `null` when it has none. */
    findByTenantId(tenantId: string, tx?: TransactionContext): Promise<SubscriberRecord | null> {
        return this.repo.findByTenantId(tenantId, tx);
    }

    /** The tenant's subscriber, refused with `SUBSCRIBER_REQUIRED` when it has none. */
    async requireForTenant(tenantId: string, tx?: TransactionContext): Promise<SubscriberRecord> {
        const subscriber = await this.repo.findByTenantId(tenantId, tx);
        if (!subscriber) throw subscriberRequired(tenantId);
        return subscriber;
    }

    /**
     * Who a contract concluded for this tenant now is between — its subscriber
     * as the record stands, and the issuer as the running configuration names
     * it — and, where a tax adapter decides, the tax origin of that same read.
     * One read, so a rate decided from `origin` is decided for exactly the
     * party the contract copies, whatever changes the record a moment later.
     * With `forTaxAdapter`, an invoice address with gaps is refused
     * (`SC-PRIC-069`); without it `origin` is `null`. Refused with
     * `SUBSCRIBER_REQUIRED` when the tenant has no subscriber.
     */
    async contractPartyFor(
        tenantId: string,
        options: { forTaxAdapter: boolean },
        tx?: TransactionContext,
    ): Promise<ContractParty> {
        const subscriber = await this.requireForTenant(tenantId, tx);
        const parties = contractPartiesOf(subscriber, this.issuerNamed());
        if (!options.forTaxAdapter) return { parties, origin: null };
        const missing = invoiceAddressGapsOf(subscriber);
        if (missing.length > 0) throw identityIncomplete(missing);
        const check = await this.repo.findCurrentVatIdCheck(subscriber.id, tx);
        return { parties, origin: taxOriginOf(subscriber, check) };
    }

    /**
     * The issuer `config/saas.yaml` names, which every contract is concluded
     * with (`SC-AUD-020`) and every invoice names. The start of each module that
     * writes contracts refuses a file that names none, and so does the start of
     * invoicing, so this refuses only for a service built outside them.
     */
    issuerNamed(): NonNullable<PlanCatalogSettings['issuer']> {
        const issuer = this.settings.issuer;
        if (!issuer) throw new Error(ISSUER_REQUIRED);
        return issuer;
    }

    /**
     * Who an invoice issued now is between: the subscriber as its record
     * stands, and the issuer as the running configuration names it — the
     * configuration's half of the issuer an invoice names (`SC-PRIC-092`) —
     * with the tax origin the invoice's treatment is decided from. Refused with
     * `SUBSCRIBER_IDENTITY_INCOMPLETE` while the address an invoice names has
     * gaps (`SC-PRIC-032`), and with `SUBSCRIBER_NOT_FOUND` for no subscriber.
     */
    async invoicePartyOf(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<ContractParty & { origin: SubscriberTaxOrigin }> {
        const subscriber = await this.requireById(subscriberId, tx);
        const missing = invoiceAddressGapsOf(subscriber);
        if (missing.length > 0) throw identityIncomplete(missing);
        const check = await this.repo.findCurrentVatIdCheck(subscriber.id, tx);
        return {
            parties: contractPartiesOf(subscriber, this.issuerNamed()),
            origin: taxOriginOf(subscriber, check),
        };
    }

    /**
     * The tax origin a tax adapter decides from: the subscriber's country,
     * business status and VAT id as the record stands, and the VAT id only as
     * validated where the check that counts for it found it valid. Refused with
     * `SUBSCRIBER_REQUIRED` for a tenant without a subscriber.
     */
    async taxOriginFor(
        subject: { tenantId: string } | { subscriberId: string },
        tx?: TransactionContext,
    ): Promise<SubscriberTaxOrigin> {
        const subscriber = await this.requireOf(subject, tx);
        return taxOriginOf(subscriber, await this.repo.findCurrentVatIdCheck(subscriber.id, tx));
    }

    /**
     * The tax origin of `party`, an invoice's copy of this subscriber
     * (`SC-PRIC-095`): its country and VAT id as the invoice names them, the
     * business status as the record states it, and the VAT id validated only
     * where the record holds that same number with a valid check. A number
     * corrected on the invoice alone counts as not validated: it is corrected
     * on the record first, where it is checked. Refused with
     * `SUBSCRIBER_NOT_FOUND` for no subscriber.
     */
    async taxOriginOfParty(
        subscriberId: string,
        party: Pick<SubscriberTaxOrigin, 'country' | 'vatId'>,
        tx?: TransactionContext,
    ): Promise<SubscriberTaxOrigin> {
        const subscriber = await this.requireById(subscriberId, tx);
        // The check that counts is of the number the record holds now, and
        // validates the party's only where it is that same number.
        return taxOriginOf(
            { country: party.country, business: subscriber.business, vatId: party.vatId },
            await this.repo.findCurrentVatIdCheck(subscriber.id, tx),
        );
    }

    private requireOf(
        subject: { tenantId: string } | { subscriberId: string },
        tx?: TransactionContext,
    ): Promise<SubscriberRecord> {
        return 'tenantId' in subject
            ? this.requireForTenant(subject.tenantId, tx)
            : this.requireById(subject.subscriberId, tx);
    }

    /**
     * The tax origin of a subscriber that is about to be created from these
     * details: its VAT id validated only by the check attached to them, which
     * `assessNewSubscriber` made.
     */
    taxOriginOfNew(details: NewSubscriberDetails): SubscriberTaxOrigin {
        return taxOriginOf(settleNewSubscriberDetails(details), details.vatIdCheck ?? null);
    }

    /**
     * The tax origin of a subscriber a contract is about to name, refused with
     * `SUBSCRIBER_IDENTITY_INCOMPLETE` where the address an invoice names is not
     * complete: a party copied onto a contract incomplete cannot be completed
     * afterwards (`SC-PRIC-032`). For a subscriber that exists, or one about to
     * be created from `newSubscriber`.
     */
    async taxOriginOfComplete(
        subject:
            | { tenantId: string }
            | { subscriberId: string }
            | { newSubscriber: NewSubscriberDetails },
        tx?: TransactionContext,
    ): Promise<SubscriberTaxOrigin> {
        if ('newSubscriber' in subject) {
            const missing = invoiceAddressGapsOf(settleNewSubscriberDetails(subject.newSubscriber));
            if (missing.length > 0) throw identityIncomplete(missing);
            return this.taxOriginOfNew(subject.newSubscriber);
        }
        const subscriber = await this.requireOf(subject, tx);
        const missing = invoiceAddressGapsOf(subscriber);
        if (missing.length > 0) throw identityIncomplete(missing);
        return taxOriginOf(subscriber, await this.repo.findCurrentVatIdCheck(subscriber.id, tx));
    }

    /**
     * Whether the subscriber can be given its next contract, where a tax
     * adapter decides: the empty fields of its invoice address, and the
     * adapter's sentence for it as it stands, over a month from `asOf`. `null`
     * without an adapter, where neither holds a contract back. Refused with
     * `SUBSCRIBER_REQUIRED` for a tenant without a subscriber.
     */
    async readinessFor(
        subject: { tenantId: string } | { subscriberId: string },
        asOf: Date = new Date(),
        tx?: TransactionContext,
    ): Promise<SubscriberReadiness | null> {
        if (!this.taxes?.adapter) return null;
        const subscriber = await this.requireOf(subject, tx);
        const check = await this.repo.findCurrentVatIdCheck(subscriber.id, tx);
        return readinessOf(
            subscriber,
            check,
            this.taxes,
            standingPeriod(asOf, this.taxes.timeZone),
        );
    }

    /**
     * The tax an amount the tenant confirms is charged at, for its subscriber
     * as the record stands, over `period` — the period the invoice for that
     * amount will cover, which a rate can depend on. Without a tax adapter the
     * file's `vatRate`, without reading the subscriber. With one, `undecided`
     * where the invoice address has gaps (the adapter is not asked), where the
     * adapter supports no treatment, and for a tenant without a subscriber.
     * Writes nothing; an adapter that fails rather than refuses fails this.
     */
    async quotedTaxFor(
        subject: { tenantId: string } | { subscriberId: string },
        period: TaxPeriod,
        tx?: TransactionContext,
    ): Promise<QuotedTax> {
        return (await this.quotingFor(subject, tx))(period);
    }

    /**
     * The same over each of `periods`, for amounts a page lists side by side —
     * the subscriber read once, the adapter asked once per period. An entry is
     * `undefined` where the adapter failed rather than refused: the list stays
     * readable without its tax, and the failure is logged, never answered as
     * net alone.
     */
    async quotedTaxesFor(
        subject: { tenantId: string },
        periods: readonly TaxPeriod[],
    ): Promise<Array<QuotedTax | undefined>> {
        if (periods.length === 0) return [];
        const quote = await this.quotingFor(subject);
        return periods.map((period) => {
            try {
                return quote(period);
            } catch (error) {
                this.logger.error(
                    `The tax of tenant ${subject.tenantId} could not be decided for ` +
                        `${period.from.toISOString()} to ${period.until.toISOString()}; ` +
                        'the amounts listed are answered without it.',
                    error instanceof Error ? error.stack : String(error),
                );
                return undefined;
            }
        });
    }

    /**
     * How the tax of the subscriber is quoted over a period, read once: the
     * file's rate, `undecided` before the adapter is asked, or the adapter's
     * decision.
     */
    private async quotingFor(
        subject: { tenantId: string } | { subscriberId: string },
        tx?: TransactionContext,
    ): Promise<(period: TaxPeriod) => QuotedTax> {
        const taxes = this.taxes;
        if (!taxes?.adapter) {
            const fromTheFile: QuotedTax = {
                basis: 'file',
                rate: rateOfTheFile(this.settings).rate,
            };
            return () => fromTheFile;
        }
        const subscriber =
            'tenantId' in subject
                ? await this.repo.findByTenantId(subject.tenantId, tx)
                : await this.repo.findById(subject.subscriberId, tx);
        const missing = subscriber ? invoiceAddressGapsOf(subscriber) : [];
        if (!subscriber || missing.length > 0) {
            const undecided: QuotedTax = { basis: 'undecided', missing, refusal: null };
            return () => undecided;
        }
        const origin = taxOriginOf(
            subscriber,
            await this.repo.findCurrentVatIdCheck(subscriber.id, tx),
        );
        return (period) => {
            try {
                const { treatment, rate } = taxes.decide(origin, period);
                return treatment
                    ? { basis: 'decided', kind: treatment.kind, rate }
                    : { basis: 'file', rate };
            } catch (error) {
                const refusal = taxRefusalIn(error);
                if (refusal === null) throw error;
                return { basis: 'undecided', missing: [], refusal };
            }
        };
    }

    /**
     * The gross of `net` charged as an invoice of its own at `tax`, by the
     * adapter's rule the invoice computes its tax by — or `null` where nothing
     * is added to it: a tax not decided by an adapter, a rate of `0`, or
     * nothing charged. Only for an amount that is one invoice: two invoices
     * each round their own tax.
     */
    grossOfOneInvoice(tax: QuotedTax, net: number): number | null {
        if (tax.basis !== 'decided' || tax.rate <= 0 || net <= 0 || !this.taxes) return null;
        return this.taxes.invoiceTax([{ net, rate: tax.rate }]).gross;
    }

    /**
     * The refusal a contract for the subscriber meets where `tax` says why no
     * treatment is decided for it (`refusalOfQuotedTax`), for a preview to
     * name before the tenant confirms; `null` for any other tax.
     */
    refusalOfQuoted(tax: QuotedTax): QuotedTaxRefusal | null {
        return refusalOfQuotedTax(tax, this.taxes?.adapter?.name ?? null);
    }

    /** The subscriber, refused with `SUBSCRIBER_NOT_FOUND` where there is none. */
    async requireById(subscriberId: string, tx?: TransactionContext): Promise<SubscriberRecord> {
        const subscriber = await this.repo.findById(subscriberId, tx);
        if (!subscriber) throw subscriberNotFound(subscriberId);
        return subscriber;
    }

    async getById(subscriberId: string): Promise<SubscriberRecord> {
        const subscriber = await this.repo.findById(subscriberId);
        if (!subscriber) throw subscriberNotFound(subscriberId);
        return subscriber;
    }

    /**
     * Changes how the subscriber is reached — the address, the country, the
     * invoice email — at any time. A contract keeps the copy it was concluded
     * with; what comes later reads the new details. The legal name and the tax
     * identifiers are refused here: they change by `correctIdentity`.
     *
     * `changedBy` names who makes the change, as an actor tag the audit log
     * would write: the country is part of the tax origin, and its change is
     * recorded with who made it (`SUBSCRIBER_CHANGE_ACTOR_REQUIRED` without).
     */
    async changeContact(
        subscriberId: string,
        change: SubscriberContactChange,
        changedBy: string,
    ): Promise<SubscriberRecord> {
        const actor = settleActor(changedBy);
        const settled = settleContactChange(change);
        await this.refuseJoined(subscriberId);
        return this.refusedWhereJoined(subscriberId, () =>
            this.writeContact(subscriberId, settled, actor),
        );
    }

    /**
     * A tenant's own change of how its subscriber is reached, from its billing
     * area. The address and the invoice email can be changed but not cleared —
     * `SUBSCRIBER_DETAIL_INVALID` names the field — since without them nothing
     * can be invoiced. The legal name and the tax identifiers are refused as
     * with `changeContact`: they are the party, and only the operator corrects
     * them. `changedBy` names the tenant's user, as with `changeContact`.
     *
     * `options.changeable` names the contact details the change may name — the
     * ones the application lets its tenant change in the billing area
     * (`tenantBilling.billingDetails`) — and any other is refused by name with
     * `SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`, nothing of the change written.
     * Left out, every one may be named: an application writing from a page of
     * its own calls this without it.
     */
    async changeContactOfTenant(
        tenantId: string,
        change: SubscriberContactChange,
        changedBy: string,
        options: { changeable?: readonly SubscriberContactField[] } = {},
    ): Promise<SubscriberRecord> {
        const actor = settleActor(changedBy);
        const subscriber = await this.requireForTenant(tenantId);
        const settled = settleContactChange(change, options.changeable);
        const cleared = KEPT_BY_A_TENANT.find((field) => settled[field] === null);
        if (cleared) {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_DETAIL_INVALID, { field: cleared }),
            );
        }
        try {
            return await this.writeContact(subscriber.id, settled, actor);
        } catch (error) {
            // A join of the tenant's subscriber committed while this waited for
            // it, and the database refused the change: the tenant belongs to the
            // subscriber it was joined into now, and the change is that one's.
            if ((await this.joinedInto(subscriber.id)) === null) throw error;
            const joinedInto = await this.requireForTenant(tenantId);
            return this.writeContact(joinedInto.id, settled, actor);
        }
    }

    /** Writes contact details already settled; settling twice would check one copy and write another. */
    private async writeContact(
        subscriberId: string,
        settled: SubscriberContactChange,
        changedBy: string,
    ): Promise<SubscriberRecord> {
        const updated = await this.repo.updateContact(subscriberId, settled, changedBy);
        if (!updated) throw subscriberNotFound(subscriberId);
        return updated;
    }

    /**
     * Corrects the legal identity of the same legal entity — a misspelt name, a
     * wrong tax identifier, a change of name that entity went through — and
     * records the values it replaced, the reason and who made it. A contract
     * keeps the copy it was concluded with.
     *
     * The operator declares what the change is, because nothing here can tell:
     * another legal entity taking over is a transfer, and is refused with
     * `SUBSCRIBER_TAKEOVER_IS_A_TRANSFER` rather than recorded as an edit.
     *
     * A VAT number the correction gives is not checked here: the correction
     * is written on its own, inside a transaction if the caller has one, and
     * `checkCorrectedVatId` checks the number once whatever records the
     * correction — an audit entry — has been written.
     */
    async correctIdentity(
        subscriberId: string,
        correction: SubscriberIdentityCorrection,
    ): Promise<SubscriberCorrectionRecord> {
        if (correction.kind !== 'correction') {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_TAKEOVER_IS_A_TRANSFER),
            );
        }
        const reason = typeof correction.reason === 'string' ? correction.reason.trim() : '';
        if (reason === '') {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_CORRECTION_REASON_REQUIRED),
            );
        }
        const correctedBy =
            typeof correction.correctedBy === 'string' ? correction.correctedBy.trim() : '';
        if (correctedBy === '') {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_CORRECTION_ACTOR_REQUIRED),
            );
        }
        const corrected = settleIdentityCorrection(correction);
        await this.refuseJoined(subscriberId);
        const result = await this.refusedWhereJoined(subscriberId, () =>
            this.repo.correctIdentity(subscriberId, { corrected, reason, correctedBy }),
        );
        if (!result) throw subscriberNotFound(subscriberId);
        if (!result.correction) {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_CORRECTION_CHANGES_NOTHING),
            );
        }
        return result.correction;
    }

    /**
     * Checks the VAT number a correction gave the subscriber with the service
     * the tax adapter names, and records the check, valid or not
     * (`SC-PRIC-071`); `null` where no adapter decides, or where the correction
     * cleared the number or did not move it. Called after the correction, not
     * before, because a check counts only for a number it completed while the
     * subscriber held it. It reaches an outside service, so never call it
     * inside a transaction.
     *
     * The number checked is the one the correction wrote, not the one read
     * back: another correction may land in between, and its number is not this
     * one's to check. The repository counts the check only while the
     * subscriber still holds the number.
     */
    async checkCorrectedVatId(
        correction: SubscriberCorrectionRecord,
    ): Promise<SubscriberVatIdCheckResult | null> {
        const corrected = correction.corrected.vatId;
        const taxes = this.taxes;
        if (!taxes?.adapter || corrected === undefined || corrected === null) return null;
        return this.checkAndRecord(taxes, correction.subscriberId, corrected);
    }

    /**
     * Checks the VAT identification number the subscriber holds with the
     * service the tax adapter names, and records the check as it completed —
     * valid or not — so the number counts as validated only on a valid answer
     * (`SC-PRIC-040`). A check that does not complete records nothing and says
     * why. It reaches an outside service, so never call it inside a
     * transaction.
     *
     * Refused with `TAX_VAT_ID_CHECK_NOT_AVAILABLE` where no adapter names a
     * service, and with `SUBSCRIBER_VAT_ID_MISSING` for a subscriber without a
     * number.
     */
    async checkVatIdOf(
        subject: { tenantId: string } | { subscriberId: string },
    ): Promise<SubscriberVatIdCheckResult> {
        const taxes = this.taxes;
        if (!taxes?.adapter) {
            throw new ConflictException(codedError(TAX_ERROR_CODES.TAX_VAT_ID_CHECK_NOT_AVAILABLE));
        }
        const subscriber = await this.requireOf(subject);
        await this.refuseJoined(subscriber.id);
        if (subscriber.vatId === null) {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_VAT_ID_MISSING),
            );
        }
        return this.checkAndRecord(taxes, subscriber.id, subscriber.vatId);
    }

    /**
     * Checks `vatId` with the service the adapter names and records the check
     * if it completed; whether it counts is the repository's to say, from the
     * number the subscriber holds when the check is written.
     */
    private async checkAndRecord(
        taxes: TaxTreatments,
        subscriberId: string,
        vatId: string,
    ): Promise<SubscriberVatIdCheckResult> {
        const outcome = await taxes.checkVatId(vatId);
        if (!outcome.completed) return { completed: false, reason: outcome.reason };
        const recorded = await this.refusedWhereJoined(subscriberId, () =>
            this.repo.recordVatIdCheck(subscriberId, outcome.check),
        );
        if (!recorded) throw subscriberNotFound(subscriberId);
        return {
            completed: true,
            check: recorded.recorded,
            counts: recorded.current?.id === recorded.recorded.id,
        };
    }

    /** Every correction of the subscriber's legal identity, the latest first; on `tx` where given. */
    listCorrections(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberCorrectionRecord[]> {
        return this.repo.listCorrections(subscriberId, tx);
    }

    /**
     * Records whether the subscriber is a business — `true`, `false`, or `null`
     * for not stated — as a change of its tax origin with its date and who made
     * it (`SC-PRIC-043`). It is never derived from a tax identifier: a business
     * outside the European Union may have none. A contract keeps the treatment
     * it was concluded with; the change applies from the next invoice. The
     * change is dated when the write holds the subscriber's lock, so the list
     * of changes reads in the order they were made.
     *
     * Setting the status it already has records nothing and answers the
     * subscriber as it is, with `change` `null`. The reason is asked either way:
     * it is refused with `SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED` when it
     * states none, because the status decides the tax treatment.
     */
    async changeBusinessStatus(
        subscriberId: string,
        change: { business: boolean | null; changedBy: string; reason: string },
    ): Promise<SubscriberBusinessStatusResult> {
        const changedBy = settleActor(change.changedBy);
        const business = settleBusinessStatus(change.business);
        const reason = typeof change.reason === 'string' ? change.reason.trim() : '';
        if (reason === '') {
            throw new UnprocessableEntityException(
                codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED),
            );
        }
        await this.refuseJoined(subscriberId);
        const result = await this.refusedWhereJoined(subscriberId, () =>
            this.repo.changeBusinessStatus(subscriberId, { business, changedBy, reason }),
        );
        if (!result) throw subscriberNotFound(subscriberId);
        return result;
    }

    /**
     * The subscriber `subscriberId` belongs to now: itself, or the one it was
     * joined into (`SC-ADM-027`) — and the one that was joined into in turn.
     * For a reference a join cannot move, because it is kept outside the
     * installation: the subscriber a gateway's session was opened for.
     */
    async currentIdOf(subscriberId: string): Promise<string> {
        if (!this.joins) return subscriberId;
        const followed: string[] = [];
        let current = subscriberId;
        for (;;) {
            followed.push(current);
            const into = await this.joinedInto(current);
            if (into === null) return current;
            // No join can be made into a subscriber joined already, so a
            // cycle is a row nothing here wrote, and following it would not end.
            if (followed.includes(into)) {
                throw new Error(
                    `Subscriber ${subscriberId} is joined in a cycle, ` +
                        `${[...followed, into].join(' → ')}: ` +
                        'subscriber_joins holds a row no join wrote.',
                );
            }
            current = into;
        }
    }

    /** The subscriber `subscriberId` was joined into, or `null` where it was not. */
    private async joinedInto(subscriberId: string): Promise<string | null> {
        const joins = (await this.joins?.listFor([subscriberId])) ?? [];
        return (
            joins.find((join) => join.fromSubscriberId === subscriberId)?.intoSubscriberId ?? null
        );
    }

    /**
     * Refused where the subscriber was joined into another (`SC-ADM-027`): its
     * record stays as it was, an empty one naming where everything went, and a
     * change made to it would reach nobody.
     */
    private async refuseJoined(subscriberId: string): Promise<void> {
        if ((await this.joinedInto(subscriberId)) === null) return;
        const subscriber = await this.repo.findById(subscriberId);
        throw new ConflictException(
            codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOINED, {
                customerNumber: subscriber?.customerNumber ?? subscriberId,
            }),
        );
    }

    /**
     * `write`, answered as `refuseJoined` answers where it failed because the
     * subscriber was joined into another meanwhile. A check made before the
     * write cannot see a join that commits while the write waits for the
     * subscriber's row, and the database refuses the write then — which would
     * otherwise reach the operator as an error of its own.
     */
    private async refusedWhereJoined<T>(subscriberId: string, write: () => Promise<T>): Promise<T> {
        try {
            return await write();
        } catch (error) {
            await this.refuseJoined(subscriberId);
            throw error;
        }
    }

    /**
     * Every recorded change of the subscriber's tax origin — its country,
     * whether it is a business, its VAT identification number — the latest
     * first, whichever way each arrived.
     */
    listTaxOriginChanges(subscriberId: string): Promise<SubscriberTaxOriginChangeRecord[]> {
        return this.repo.listTaxOriginChanges(subscriberId);
    }
}

/**
 * Who makes a change of the subscriber's details, trimmed; refused when it
 * names nobody, since the change of a tax origin has to say who made it.
 */
function settleActor(changedBy: unknown): string {
    const actor = typeof changedBy === 'string' ? changedBy.trim() : '';
    if (actor === '') {
        throw new UnprocessableEntityException(
            codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_CHANGE_ACTOR_REQUIRED),
        );
    }
    return actor;
}

/** The refusal every way a contract arises gives a tenant without its party. */
export function subscriberRequired(tenantId: string): ConflictException {
    return new ConflictException(
        codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_REQUIRED, { tenantId }),
    );
}

/** The refusal for a subscriber id nothing is kept under. */
export function subscriberNotFound(subscriberId: string): NotFoundException {
    return new NotFoundException(
        codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_NOT_FOUND, { subscriberId }),
    );
}
