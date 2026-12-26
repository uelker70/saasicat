import type { PlanRow, PlanVersionRow } from '@saasicat/core';

export interface PlanArchiveTarget {
    plan: PlanRow;
    hasLive: boolean;
}

export interface PlanDiscardTarget {
    plan: PlanRow;
    draft: PlanVersionRow;
}
