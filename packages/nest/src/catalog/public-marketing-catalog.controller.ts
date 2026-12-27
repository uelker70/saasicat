// PublicMarketingCatalogController — auth-free endpoint for the
// website pricing page: `GET /public/marketing-catalog?lang=de`.
//
// `currency` and `vatRate` are bound at build time (app identity); the
// website passes only `?lang=`.

import { type CanActivate, Controller, Get, Inject, Query, type Type } from '@nestjs/common';

import { SaaSiCatPublicRoute } from '../core/public-route.js';
import { PublicMarketingCatalogService } from './public-marketing-catalog.service.js';
import { UseRouteGuards } from '../admin/use-route-guards.decorator.js';

export function buildPublicMarketingCatalogController(
    guards: Array<Type<CanActivate>>,
    currency: string,
    vatRate: number | null,
): Type {
    @Controller('public/marketing-catalog')
    @SaaSiCatPublicRoute()
    @UseRouteGuards(...guards)
    class GeneratedPublicMarketingCatalogController {
        constructor(
            @Inject(PublicMarketingCatalogService)
            private readonly service: PublicMarketingCatalogService,
        ) {}

        /**
         * `?lang=de|tr|en` — alias `locale` accepted.
         * `?asOf=YYYY-MM-DD` — preview of a future or past catalog variant.
         *   Default = today. Returns the PlanVersion whose `validFrom`/`validUntil`
         *   span `asOf` inclusively by day (the validUntil day still counts,
         *   cf. buildActivePlanVersionWhere). The description and the
         *   translations of an add-on are in it only while the catalogue of today
         *   shows that add-on too; a marketing entry of the version is there for
         *   any day.
         */
        @Get()
        getCatalog(
            @Query('lang') lang?: string,
            @Query('locale') localeParam?: string,
            @Query('asOf') asOfParam?: string,
        ) {
            const locale = lang || localeParam || 'de';
            return this.service.getCatalog(locale, currency, vatRate, parseAsOf(asOfParam));
        }
    }

    return GeneratedPublicMarketingCatalogController;
}

/**
 * Accepts an ISO date (`2026-06-30`) or ISO datetime. None, or an invalid one,
 * is undefined: the catalogue of this moment. Deliberately no 400, because
 * `asOf` is a preview convenience param — the default response is still correct.
 */
function parseAsOf(raw: string | undefined): Date | undefined {
    if (!raw) return undefined;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? undefined : d;
}
