import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
    and,
    asc,
    count,
    desc,
    eq,
    gt,
    gte,
    inArray,
    isNull,
    lt,
    lte,
    not,
    notExists,
    or,
    sql,
    type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
    ContractRegisterRecordPage,
    ContractRegisterWindow,
    NewContractLineItemData,
    NewSubscriptionContractData,
    RunningContractIssuers,
    SubscriptionContractFilter,
    SubscriptionContractRecord,
    SubscriptionContractRepository,
    SubscriptionContractStatus,
    SupersedeSubscriptionContractData,
    TerminateSubscriptionContractData,
    TransactionContext,
} from '@saasicat/core';
import {
    ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
    subscriptionContractClosed,
    subscriptionContractGone,
    taxTreatmentToJson,
    toRunningContractIssuer,
    toSubscriptionContractRecord,
} from '@saasicat/core';
import { DRIZZLE_DB_TOKEN, resolveDb, type DrizzleClient } from './client.js';
import { contractLineItems, subscriptionContracts } from './schema.js';

type ContractTableRow = typeof subscriptionContracts.$inferSelect;
type LineItemTableRow = typeof contractLineItems.$inferSelect;

/** The contract a page of the register continues after. */
const afterContract = alias(subscriptionContracts, 'after_contract');

/** Whether the contract a query reads never came into force: it ends no later than it starts. */
const neverInForce: SQL = sql`(${subscriptionContracts.effectiveUntil} IS NOT NULL
    AND ${subscriptionContracts.effectiveUntil} <= ${subscriptionContracts.effectiveFrom})`;

/** The contracts `window` holds, as `ContractRegisterWindow` defines them; `undefined` for all. */
function insideWindow(window: ContractRegisterWindow): SQL | undefined {
    const contract = subscriptionContracts;
    switch (window.kind) {
        case 'all':
            return undefined;
        case 'never-in-force':
            return neverInForce;
        case 'overlapping':
            return and(
                not(neverInForce),
                lt(contract.effectiveFrom, window.until),
                or(isNull(contract.effectiveUntil), gt(contract.effectiveUntil, window.from)),
            );
        case 'ended-by':
            return and(not(neverInForce), lte(contract.effectiveUntil, window.by));
        case 'starting-from':
            return and(not(neverInForce), gte(contract.effectiveFrom, window.from));
    }
}

/**
 * `SubscriptionContractRepository` against `subscription_contracts` and
 * `contract_line_items`.
 *
 * A contract is what a tenant agreed to, frozen: the plan version, the bundles,
 * the prices and the entitlements as they stood the moment it was signed. It is
 * **append-only** — the port offers `create` and `terminate` and nothing else,
 * and there is deliberately no update path here. A contract whose terms could be
 * edited afterwards is not evidence of anything, and the entitlement snapshot on
 * it is what a dispute is settled against.
 *
 * Ending one therefore means writing `effectiveUntil` and letting the active
 * lookup pass it by, not deleting or rewriting it. A replacement is a second
 * row, and the two are distinguished by their windows.
 */
@Injectable()
export class DrizzleSubscriptionContractRepository implements SubscriptionContractRepository {
    constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleClient) {}

    async list(
        filter: SubscriptionContractFilter,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord[]> {
        const db = resolveDb(this.db, tx);
        const rows = await db
            .select()
            .from(subscriptionContracts)
            .where(
                and(
                    ...(filter.tenantId
                        ? [eq(subscriptionContracts.tenantId, filter.tenantId)]
                        : []),
                    ...(filter.tenantIds
                        ? [inArray(subscriptionContracts.tenantId, [...filter.tenantIds])]
                        : []),
                    ...(filter.subscriberId
                        ? [eq(subscriptionContracts.subscriberId, filter.subscriberId)]
                        : []),
                    ...(filter.status ? [eq(subscriptionContracts.status, filter.status)] : []),
                    ...(filter.asOf ? [inWindowAt(filter.asOf)] : []),
                    ...(filter.runningFrom ? [runningFrom(filter.runningFrom)] : []),
                ),
            )
            .orderBy(
                desc(subscriptionContracts.effectiveFrom),
                desc(subscriptionContracts.createdAt),
            );
        return this.withLineItems(db, rows);
    }

    async listRegister(page: {
        window: ContractRegisterWindow;
        limit: number;
        after?: string;
    }): Promise<ContractRegisterRecordPage> {
        const contract = subscriptionContracts;
        const rows = await this.db
            .select()
            .from(contract)
            .where(
                and(
                    insideWindow(page.window),
                    page.after
                        ? notExists(
                              this.db
                                  .select({ id: afterContract.id })
                                  .from(afterContract)
                                  .where(
                                      and(
                                          eq(afterContract.id, page.after),
                                          sql`(${contract.effectiveFrom}, ${contract.createdAt}, ${contract.id})
                                              >= (${afterContract.effectiveFrom}, ${afterContract.createdAt}, ${afterContract.id})`,
                                      ),
                                  ),
                          )
                        : undefined,
                ),
            )
            .orderBy(desc(contract.effectiveFrom), desc(contract.createdAt), desc(contract.id))
            .limit(page.limit + 1);
        return {
            contracts: await this.withLineItems(this.db, rows.slice(0, page.limit)),
            hasMore: rows.length > page.limit,
        };
    }

    async findById(
        contractId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return this.firstWithLines(
            resolveDb(this.db, tx),
            eq(subscriptionContracts.id, contractId),
            [asc(subscriptionContracts.id)],
        );
    }

    async findActiveByTenantId(
        tenantId: string,
        asOf: Date = new Date(),
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        // On the caller's transaction when it has one: this runs inside
        // `enforceLimit`'s interactive transaction, and drawing a second pool
        // connection there is how a request pool starves itself.
        const db = resolveDb(this.db, tx);
        const rows = await db
            .select()
            .from(subscriptionContracts)
            .where(
                and(
                    eq(subscriptionContracts.tenantId, tenantId),
                    inArray(subscriptionContracts.status, [
                        ...ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
                    ]),
                    inWindowAt(asOf),
                ),
            )
            .orderBy(
                desc(subscriptionContracts.effectiveFrom),
                desc(subscriptionContracts.createdAt),
            )
            .limit(1);
        return (await this.withLineItems(db, rows))[0] ?? null;
    }

    async findByOriginalOfferId(
        offerId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        return this.firstWithLines(
            resolveDb(this.db, tx),
            eq(subscriptionContracts.originalOfferId, offerId),
            [asc(subscriptionContracts.createdAt), asc(subscriptionContracts.id)],
        );
    }

    async create(
        data: NewSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord> {
        const now = new Date();
        const contractId = randomUUID();
        // The contract and its lines are one document: a contract without its
        // line items prices nothing, and lines without their contract belong to
        // nobody. Both or neither — on the caller's transaction when it has one,
        // where this becomes a savepoint and is undone with the rest.
        return resolveDb(this.db, tx).transaction(async (transaction) => {
            const db = transaction as unknown as DrizzleClient;
            const rows = await db
                .insert(subscriptionContracts)
                .values({
                    id: contractId,
                    tenantId: data.tenantId,
                    status: data.status ?? 'active',
                    effectiveFrom: data.effectiveFrom,
                    effectiveUntil: data.effectiveUntil ?? null,
                    originalOfferId: data.originalOfferId ?? null,
                    originalPlanVersionId: data.originalPlanVersionId ?? null,
                    originalBundleVersionIds: data.originalBundleVersionIds ?? [],
                    entitlementSnapshot: data.entitlementSnapshot ?? null,
                    priceSnapshot: data.priceSnapshot,
                    promotionSnapshots: data.promotionSnapshots ?? [],
                    promoCodeSnapshots: data.promoCodeSnapshots ?? [],
                    termsSnapshot: data.termsSnapshot ?? null,
                    subscriberId: data.parties.subscriberId,
                    subscriberSnapshot: data.parties.subscriber,
                    issuerSnapshot: data.parties.issuer,
                    partiesMigrated: data.partiesMigrated ?? false,
                    taxTreatment: data.taxTreatment ? taxTreatmentToJson(data.taxTreatment) : null,
                    cancellationNoticeDays: data.cancellationNoticeDays,
                    termsVersion: data.termsVersion,
                    agreedAt: data.agreedAt,
                    // Every contract written is confirmed to its subscriber
                    // (`SC-AUD-016`); the column's default is for those before.
                    confirmationDue: true,
                    createdAt: now,
                    updatedAt: now,
                })
                .returning();
            const lineRows =
                data.lineItems.length === 0
                    ? []
                    : await db
                          .insert(contractLineItems)
                          .values(
                              data.lineItems.map((item) => toLineItemInsert(item, contractId, now)),
                          )
                          .returning();
            return toSubscriptionContractRecord(rows[0], lineRows);
        });
    }

    async listRunningIssuers(
        limit: number,
        asOf: Date = new Date(),
    ): Promise<RunningContractIssuers> {
        const running = runningFrom(asOf);
        const [totals, rows] = await Promise.all([
            this.db.select({ value: count() }).from(subscriptionContracts).where(running),
            // Oldest first, and `id` last so two contracts that start in the
            // same moment are still listed in one order — a refusal that names
            // a different pair on every restart is one an operator cannot act
            // on.
            this.db
                .select({
                    id: subscriptionContracts.id,
                    tenantId: subscriptionContracts.tenantId,
                    issuerSnapshot: subscriptionContracts.issuerSnapshot,
                    effectiveFrom: subscriptionContracts.effectiveFrom,
                })
                .from(subscriptionContracts)
                .where(running)
                .orderBy(
                    asc(subscriptionContracts.effectiveFrom),
                    asc(subscriptionContracts.createdAt),
                    asc(subscriptionContracts.id),
                )
                .limit(limit),
        ]);
        return { total: totals[0]?.value ?? 0, contracts: rows.map(toRunningContractIssuer) };
    }

    async terminate(
        contractId: string,
        data: TerminateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord> {
        const db = resolveDb(this.db, tx);
        const ofTheTenant = and(
            eq(subscriptionContracts.id, contractId),
            eq(subscriptionContracts.tenantId, data.tenantId),
        );
        const rows = await db
            .update(subscriptionContracts)
            .set({
                effectiveUntil: data.effectiveUntil,
                // A null status leaves the column alone: the contract keeps
                // whatever it had — `active`, usually — and the new
                // `effectiveUntil` is what takes it out of the active lookup
                // once that moment arrives.
                ...(data.status === null ? {} : { status: data.status }),
                updatedAt: new Date(),
            })
            .where(
                and(
                    ofTheTenant,
                    // In the statement, where PostgreSQL re-reads it under the
                    // row's lock: a successor that takes the contract's place
                    // first leaves nothing to end here.
                    inArray(subscriptionContracts.status, [
                        ...ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
                    ]),
                ),
            )
            .returning();
        if (!rows[0]) {
            const [closed] = await db
                .select({ status: subscriptionContracts.status })
                .from(subscriptionContracts)
                .where(ofTheTenant);
            if (!closed) throw subscriptionContractGone(contractId);
            // SAFETY: `status` is written only from `SubscriptionContractStatus` values.
            const status = closed.status as SubscriptionContractStatus;
            throw subscriptionContractClosed(contractId, status);
        }
        return (await this.withLineItems(db, rows))[0];
    }

    async supersede(
        contractId: string,
        data: SupersedeSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null> {
        const db = resolveDb(this.db, tx);
        // One conditional statement: PostgreSQL re-reads the row under its lock
        // before it writes, so a second caller superseding the same contract
        // finds the first one's status here and returns nothing.
        const rows = await db
            .update(subscriptionContracts)
            .set({
                effectiveUntil: data.at,
                status: 'superseded',
                confirmationDue: data.confirmationDue,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionContracts.id, contractId),
                    eq(subscriptionContracts.tenantId, data.tenantId),
                    inArray(
                        subscriptionContracts.status,
                        data.readStatus
                            ? [data.readStatus]
                            : [...ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES],
                    ),
                    data.readEffectiveUntil === null
                        ? isNull(subscriptionContracts.effectiveUntil)
                        : eq(subscriptionContracts.effectiveUntil, data.readEffectiveUntil),
                ),
            )
            .returning();
        if (!rows[0]) return null;
        return (await this.withLineItems(db, rows))[0];
    }

    /** The first contract `where` selects on `db` in `order`, with its lines; null where there is none. */
    private async firstWithLines(
        db: DrizzleClient,
        where: SQL,
        order: readonly SQL[],
    ): Promise<SubscriptionContractRecord | null> {
        const rows = await db
            .select()
            .from(subscriptionContracts)
            .where(where)
            .orderBy(...order)
            .limit(1);
        return (await this.withLineItems(db, rows))[0] ?? null;
    }

    /**
     * The lines for a batch of contracts in one query rather than one per
     * contract: `list` is the operator's contract history and would otherwise
     * be an N+1 over a table that only grows.
     */
    private async withLineItems(
        db: DrizzleClient,
        rows: ContractTableRow[],
    ): Promise<SubscriptionContractRecord[]> {
        if (rows.length === 0) return [];
        const lines = await db
            .select()
            .from(contractLineItems)
            .where(
                inArray(
                    contractLineItems.contractId,
                    rows.map((row) => row.id),
                ),
            );
        const byContract = new Map<string, LineItemTableRow[]>();
        for (const line of lines) {
            const bucket = byContract.get(line.contractId);
            if (bucket) bucket.push(line);
            else byContract.set(line.contractId, [line]);
        }
        return rows.map((row) => toSubscriptionContractRecord(row, byContract.get(row.id) ?? []));
    }
}

/** In force at `at` or beginning after it: a running status, and no end or one after `at`. */
function runningFrom(at: Date) {
    return and(
        inArray(subscriptionContracts.status, [...ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES]),
        or(
            isNull(subscriptionContracts.effectiveUntil),
            gt(subscriptionContracts.effectiveUntil, at),
        ),
    );
}

/** In force at `asOf`: started, and not yet ended. */
function inWindowAt(asOf: Date) {
    return and(
        lte(subscriptionContracts.effectiveFrom, asOf),
        or(
            isNull(subscriptionContracts.effectiveUntil),
            gt(subscriptionContracts.effectiveUntil, asOf),
        ),
    );
}

function toLineItemInsert(item: NewContractLineItemData, contractId: string, createdAt: Date) {
    return {
        id: randomUUID(),
        contractId,
        kind: item.kind,
        sourceKey: item.sourceKey,
        sourceVersionId: item.sourceVersionId ?? null,
        titleSnapshot: item.titleSnapshot,
        descriptionSnapshot: item.descriptionSnapshot ?? null,
        quantity: item.quantity,
        unit: item.unit ?? null,
        // Money as a decimal string all the way to the column: passing a JS
        // number here would round it on the way in, before anybody could
        // notice.
        priceNet: item.priceNet.toFixed(2),
        priceGross: item.priceGross.toFixed(2),
        billingCycle: item.billingCycle,
        currency: item.currency,
        taxRate: item.taxRate.toFixed(2),
        taxAmount: item.taxAmount.toFixed(2),
        minimumTermUntil: item.minimumTermUntil ?? null,
        featuresSnapshot: item.featuresSnapshot,
        quotaEffectsSnapshot: item.quotaEffectsSnapshot,
        metadata: item.metadata ?? null,
        createdAt,
    };
}
