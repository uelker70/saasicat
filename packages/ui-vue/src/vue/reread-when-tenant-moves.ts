// How a composable that shows what follows from the tenant's state keeps up
// with a change made on the page (`announceTenantAccessChanged`): a
// subscription taken out again after it ended, cancelled or ended at once, its
// plan or its version changed, an add-on booked or cancelled, a payment
// started. Decided here once for all of them:
//
// - Whatever writes such a change sends it through `changing`, which tells the
//   page once it came to an end: gone through, scheduled for later, which moves
//   what the page shows too, or refused, since the state usually moved
//   meanwhile. A preview writes nothing and does not.
// - It reads again only what it has read before. A reader nobody has asked yet
//   shows nothing that could be out of date, and may be one whose route this
//   user is refused on.
// - It hears for as long as the effect scope it was created in lives. Created
//   outside one it hears nothing, since nothing would ever stop it — unless it
//   says it belongs to the whole application (`forTheWholeApp`), as the
//   entitlements an application reads once at its start do.
// - The one that made the change does not hear its own announcement: it reads
//   again by itself.
// - Only the latest read counts, so an answer from before the change that
//   arrives after it does not put the old state back.
//
// What it shows meanwhile is the reader's: what was read stays until the new
// answer is there, and where reading again fails.
//
// Not every composable of the tenant's follows. The public catalogue is the
// same for every tenant; the payment method and the billing details are moved
// by none of these changes, and the details are a form that reading again
// would overwrite; what a tenant keeps follows the state it is handed.

import { getCurrentScope, onScopeDispose } from 'vue';

import {
    announceTenantAccessChanged,
    onTenantAccessChanged,
} from '../client/tenant-access-changed.js';

export interface TenantStateReads {
    /** Begins a read; what it answers says whether that read is still the latest one. */
    begin(): () => boolean;
    /**
     * Sends a change of the tenant's state and answers what it did, or fails as
     * it did; either way every other reader on the page is told. The caller's
     * own is left to it, to read again once it went through.
     */
    changing<T>(send: () => Promise<T>): Promise<T>;
}

/** Calls `reread` whenever the tenant's state moved on this page and something was read before. */
export function rereadWhenTenantMoves(
    reread: () => void,
    { forTheWholeApp = false }: { forTheWholeApp?: boolean } = {},
): TenantStateReads {
    let latest = 0;
    const hear = () => {
        if (latest > 0) reread();
    };
    if (getCurrentScope() !== undefined) onScopeDispose(onTenantAccessChanged(hear));
    else if (forTheWholeApp) onTenantAccessChanged(hear);
    return {
        begin() {
            latest += 1;
            const read = latest;
            return () => read === latest;
        },
        async changing(send) {
            try {
                return await send();
            } finally {
                announceTenantAccessChanged(hear);
            }
        },
    };
}
