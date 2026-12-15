import type { AdminActor } from '@saasicat/core';

import type { CliContextService } from './cli-context.service.js';

/**
 * The operator behind a command that writes what cannot be taken back: known by
 * identity and role, with the second factor and, against production, a
 * confirmation (`cli-conventions.md` §1 to §3) — asked in this order, and all of
 * it before the command looks at anything.
 */
export async function confirmedOperator(
    ctx: CliContextService,
    options: { readonly as?: string; readonly yes?: boolean },
): Promise<AdminActor> {
    const identity = ctx.resolveIdentity(options.as);
    const user = await ctx.ensureSuperAdmin(identity);
    await ctx.requireMfa(user.id);
    await ctx.ensureProductionConfirmation({ yes: options.yes });
    return { userId: user.id, email: identity.email, source: 'cli', context: identity.host };
}
