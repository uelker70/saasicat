import { Inject, Injectable } from '@nestjs/common';
import { promotionValueOf } from '@saasicat/core';
import type {
    CreatePromotionData,
    PromotionBillingCycle,
    PromotionI18n,
    PromotionRepository,
    PromotionRow,
    PromotionTargetType,
    PromotionType,
    UpdatePromotionData,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';
import { toStringArray } from './tx.js';

/** DB columns this repository reads from `promotions`. */
interface PromotionDbRow {
    id: string;
    internalLabel: string;
    type: string;
    value: unknown;
    targetType: string;
    appliesTo: unknown;
    billingCycle: string;
    validFrom: Date;
    validTo: Date;
    priority: number;
    onlyLocales: unknown;
    requiresCoupon: boolean;
    codes: unknown;
    color: string;
    i18n: unknown;
    createdAt: Date;
    updatedAt: Date;
}

/** Narrow view of the injected client, or of a transaction on it, used by this repository. */
interface PromotionPrisma {
    promotion: PrismaModelDelegateLike<PromotionDbRow>;
    $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

interface PromotionRepositoryClient {
    promotion: unknown;
    $executeRaw: unknown;
    $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

/**
 * `PromotionRepository` against the canonical `promotions` table. Not
 * versioned: promotions are edited directly.
 *
 * The nullable `onlyLocales` JSON column cannot be set to null through Prisma's
 * query API without the `Prisma.DbNull` sentinel — which this Prisma-agnostic
 * package deliberately does not import. On `create` a null restriction is
 * therefore written by omission (the column defaults to SQL NULL); on `update`
 * an explicit null clear runs as a raw statement, in one transaction with the
 * rest of the update.
 */
@Injectable()
export class PrismaPromotionRepository implements PromotionRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN)
        private readonly prisma: PromotionRepositoryClient,
    ) {}

    private get db(): PromotionPrisma {
        return this.prisma as unknown as PromotionPrisma;
    }

    async list(): Promise<PromotionRow[]> {
        const rows = await this.db.promotion.findMany({
            orderBy: [{ validFrom: 'desc' }],
        });
        return rows.map(toRow);
    }

    async findById(id: string): Promise<PromotionRow | null> {
        const row = await this.db.promotion.findUnique({ where: { id } });
        return row ? toRow(row) : null;
    }

    async create(data: CreatePromotionData): Promise<PromotionRow> {
        const row = await this.db.promotion.create({
            data: {
                internalLabel: data.internalLabel,
                type: data.type,
                value: data.value,
                targetType: data.targetType ?? 'PLAN',
                appliesTo: data.appliesTo ?? [],
                billingCycle: data.billingCycle ?? 'both',
                validFrom: new Date(data.validFrom),
                validTo: new Date(data.validTo),
                priority: data.priority ?? 0,
                requiresCoupon: data.requiresCoupon ?? false,
                codes: data.codes ?? [],
                color: data.color ?? '#2563eb',
                i18n: data.i18n ?? {},
                // Null/undefined restriction is left off so the nullable column
                // stays SQL NULL (= all locales).
                ...(Array.isArray(data.onlyLocales) ? { onlyLocales: data.onlyLocales } : {}),
            },
        });
        return toRow(row);
    }

    async update(id: string, data: UpdatePromotionData): Promise<PromotionRow> {
        if (data.onlyLocales !== null) return this.updateOn(this.db, id, data);
        // Explicit `null` clears the locale restriction — not expressible via the
        // Prisma query API without the DbNull sentinel, so it runs as raw SQL
        // before the field update. A following (possibly empty) Prisma update
        // then returns the fresh row with the cleared value.
        return this.prisma.$transaction(async (tx) => {
            // SAFETY: a Prisma transaction client carries the delegates and the
            // raw access of the client it was opened on.
            const db = tx as PromotionPrisma;
            await db.$executeRaw`
                UPDATE promotions SET "onlyLocales" = NULL, "updatedAt" = NOW() WHERE id = ${id}`;
            return this.updateOn(db, id, data);
        });
    }

    private async updateOn(
        db: PromotionPrisma,
        id: string,
        data: UpdatePromotionData,
    ): Promise<PromotionRow> {
        const row = await db.promotion.update({
            where: { id },
            data: {
                ...(data.internalLabel !== undefined ? { internalLabel: data.internalLabel } : {}),
                ...(data.type !== undefined ? { type: data.type } : {}),
                ...(data.value !== undefined ? { value: data.value } : {}),
                ...(data.appliesTo !== undefined ? { appliesTo: data.appliesTo } : {}),
                ...(data.targetType !== undefined ? { targetType: data.targetType } : {}),
                ...(data.billingCycle !== undefined ? { billingCycle: data.billingCycle } : {}),
                ...(data.validFrom !== undefined ? { validFrom: new Date(data.validFrom) } : {}),
                ...(data.validTo !== undefined ? { validTo: new Date(data.validTo) } : {}),
                ...(data.priority !== undefined ? { priority: data.priority } : {}),
                ...(data.requiresCoupon !== undefined
                    ? { requiresCoupon: data.requiresCoupon }
                    : {}),
                ...(data.codes !== undefined ? { codes: data.codes } : {}),
                ...(data.color !== undefined ? { color: data.color } : {}),
                ...(data.i18n !== undefined ? { i18n: data.i18n } : {}),
                ...(Array.isArray(data.onlyLocales) ? { onlyLocales: data.onlyLocales } : {}),
            },
        });
        return toRow(row);
    }

    async delete(id: string): Promise<void> {
        await this.db.promotion.delete({ where: { id } });
    }
}

function toNullableStringArray(value: unknown): string[] | null {
    return Array.isArray(value) ? (value as string[]) : null;
}

function toPromotionI18n(value: unknown): PromotionI18n {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return value as PromotionI18n;
    }
    return {};
}

function toRow(row: PromotionDbRow): PromotionRow {
    // SAFETY: the platform writes the column, and only with a `PromotionType`.
    const type = row.type as PromotionType;
    return {
        id: row.id,
        internalLabel: row.internalLabel,
        type,
        value: promotionValueOf(type, row.value),
        appliesTo: toStringArray(row.appliesTo),
        targetType: row.targetType as PromotionTargetType,
        billingCycle: row.billingCycle as PromotionBillingCycle,
        validFrom: row.validFrom.toISOString().slice(0, 10),
        validTo: row.validTo.toISOString().slice(0, 10),
        priority: row.priority,
        onlyLocales: toNullableStringArray(row.onlyLocales),
        requiresCoupon: row.requiresCoupon,
        codes: toStringArray(row.codes),
        color: row.color,
        i18n: toPromotionI18n(row.i18n),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}
