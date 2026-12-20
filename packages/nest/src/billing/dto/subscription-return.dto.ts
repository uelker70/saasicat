import { IsISO8601, IsNumber, IsOptional, IsString, Matches } from 'class-validator';
import { CALENDAR_DAY_PATTERN, type CalendarDay } from '@saasicat/core';

import { ChangePlanDto } from './tenant-billing.dto.js';

/**
 * Coming back names the plan, the rhythm and the version its preview showed
 * (`planVersionId`, the preview's own), as a plan change does, and never the
 * tenant: that is the session's. The server binds that version only while it
 * is still the one on sale, and has to be told it wherever the return binds
 * one.
 */
export class SubscriptionReturnDto extends ChangePlanDto {
    /**
     * What the page showed of the deletion day, the preview's `deletesOn`: the
     * day, `YYYY-MM-DD`, or `null` where it showed none because the platform
     * holds the deletion. Where the tenant is told anything else now, the
     * return is refused with the day that applies, or without one, and nothing
     * is written. `null` says that no day was shown; left out, nothing is said
     * and nothing is compared.
     */
    @IsOptional()
    @IsString()
    @Matches(CALENDAR_DAY_PATTERN, { message: 'expectedDeletesOn must be a day, YYYY-MM-DD' })
    @IsISO8601({ strict: true })
    expectedDeletesOn?: CalendarDay | null;

    /**
     * What the page showed is due, the preview's `dueNet`, or `null` where it
     * showed none. Where the first invoice would ask anything else now, the
     * return is refused with the preview as it stands, and nothing is written.
     * Left out, nothing is compared.
     */
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    expectedDueNet?: number | null;
}
