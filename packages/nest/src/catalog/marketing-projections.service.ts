// MarketingProjectionsService — CRUD for `marketing_projections`.
//
// Unlike Bundles, **without versioning**: marketing edits go
// live directly, because they only control the public-catalog display, not
// existing subscriptions. Per (targetType, targetVersionId, locale) there is
// exactly one active row; the triple is unique in the DB schema.

import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CATALOG_ERROR_CODES } from '@saasicat/core';
import type {
    CreateMarketingProjectionData,
    MarketingProjectionFilter,
    MarketingProjectionRepository,
    MarketingProjectionRow,
    UpdateMarketingProjectionData,
} from '@saasicat/core';

import { answeringRefusals } from '../errors/answering-refusals.js';
import { codedError } from '../errors/coded-error.js';
import { MARKETING_PROJECTION_REPOSITORY_TOKEN } from './catalog.tokens.js';

@Injectable()
export class MarketingProjectionsService {
    constructor(
        @Inject(MARKETING_PROJECTION_REPOSITORY_TOKEN)
        private readonly repo: MarketingProjectionRepository,
    ) {}

    list(filter: MarketingProjectionFilter): Promise<MarketingProjectionRow[]> {
        return this.repo.list(filter);
    }

    async getById(id: string): Promise<MarketingProjectionRow> {
        const row = await this.repo.findById(id);
        if (!row) {
            throw new NotFoundException(
                codedError(CATALOG_ERROR_CODES.MARKETING_PROJECTION_NOT_FOUND, {
                    projectionId: id,
                }),
            );
        }
        return row;
    }

    async create(data: CreateMarketingProjectionData): Promise<MarketingProjectionRow> {
        const locale = data.locale ?? 'de';
        const taken = () =>
            new ConflictException(
                codedError(CATALOG_ERROR_CODES.MARKETING_PROJECTION_ALREADY_EXISTS, {
                    targetType: data.targetType,
                    targetVersionId: data.targetVersionId,
                    locale,
                }),
            );
        if (await this.repo.findByTarget(data.targetType, data.targetVersionId, locale)) {
            throw taken();
        }
        return answeringRefusals(() => this.repo.create({ ...data, locale }), {
            [CATALOG_ERROR_CODES.MARKETING_PROJECTION_ALREADY_EXISTS]: taken,
        });
    }

    async update(id: string, data: UpdateMarketingProjectionData): Promise<MarketingProjectionRow> {
        const existing = await this.repo.findById(id);
        if (!existing) {
            throw new NotFoundException(
                codedError(CATALOG_ERROR_CODES.MARKETING_PROJECTION_NOT_FOUND, {
                    projectionId: id,
                }),
            );
        }
        return this.repo.update(id, data);
    }

    async delete(id: string): Promise<void> {
        const existing = await this.repo.findById(id);
        if (!existing) {
            throw new NotFoundException(
                codedError(CATALOG_ERROR_CODES.MARKETING_PROJECTION_NOT_FOUND, {
                    projectionId: id,
                }),
            );
        }
        await this.repo.delete(id);
    }
}
