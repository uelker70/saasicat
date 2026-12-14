// What held a deletion past its day, as an answer carries it: the moment as ISO
// 8601 text with the installation's days beside it. The preview the operator
// confirms and the record they read afterwards write it alike, so the day a
// page shows is one day.

import {
    withDays,
    type AdminTenantDeletionHeldPastDay,
    type TenantDeletionHeldPastDay,
} from '@saasicat/core';

export function heldPastDayAsText(
    held: TenantDeletionHeldPastDay | null,
    timeZone: string,
): AdminTenantDeletionHeldPastDay | null {
    if (!held) return null;
    return withDays({ from: held.from.toISOString(), by: held.by }, ['from'], timeZone);
}
