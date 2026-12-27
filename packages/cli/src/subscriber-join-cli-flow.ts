// SubscriberJoinCliFlow — `<app> subscribers join`.
//
// Joins a returning customer's new subscriber into the subscriber it had, on
// the operator's command (`SC-ADM-027`), for an installation without the
// administration's resources as well:
//
//     <app> subscribers join --from 10234 --into 10045 \
//         --reason "Returning customer, confirmed by phone"   # shows what moves
//     <app> subscribers join … --apply                       # joins them
//
// Both subscribers are named by their customer number, which is what a support
// call names and what both records show. `--from` is the one with the live
// tenant, `--into` the earlier one. Without `--apply` nothing is written.
// `--apply` declares that both are one legal entity — another one taking over
// is a transfer, not a join —, asks for the second factor (`SC-ADM-019`) and,
// against production, a confirmation; the audit log records the operator and
// the reason (`SC-ADM-020`). A join is not undone.
//
// The join takes back every invoice of the earlier subscriber with something
// written off, owed again, except those `--keep-written-off` keeps written off
// with a reason (`subscriber-join-written-off.ts`, `SC-ADM-065`).

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    LEGAL_IDENTITY_FIELDS,
    SUBSCRIBER_OWNED_TABLES,
    installationZoneOf,
    type PlanCatalogSettings,
} from '@saasicat/core';
import type {
    SubscriberJoinKeep,
    SubscriberJoinPlan,
    SubscriberJoinRecord,
    SubscriberJoinSide,
    SubscriberOwnedTable,
    SubscriberRecord,
} from '@saasicat/core';
import {
    PLAN_CATALOG_SETTINGS_TOKEN,
    SubscriberJoinService,
    subscriberJoinAuditsOf,
    type SubscriberJoinDecision,
} from '@saasicat/nest';

import { CliContextService, CliError } from './cli-context.service.js';
import { refusalsAsCliErrors } from './cli-refusals.js';
import {
    decisionKeeping,
    keepWrittenOffOf,
    keptByNumberOf,
    writtenOffLinesOf,
    type KeptByNumber,
} from './subscriber-join-written-off.js';

/** Exit code per `cli-conventions.md` §6. */
const EXIT_USER_ERROR = 1;

/** What each table that names a subscriber holds, as the preview counts it. */
const MOVING_LABELS: Record<SubscriberOwnedTable, string> = {
    subscriber_tenants: 'tenant links',
    subscriber_corrections: 'corrections',
    subscriber_tax_origin_changes: 'changes of the tax origin',
    subscriber_vat_id_checks: 'checks of the VAT id',
    subscriber_payment_methods: 'payment methods',
    subscriber_payment_method_setups: 'payment method set-ups',
    subscriber_ledger_entries: 'charges',
    subscription_contracts: 'contracts',
    subscription_invoices: 'invoices',
    subscriber_payments: 'payments',
    subscriber_credits: 'credits',
    subscriber_refunds: 'refunds',
    subscriber_reversals: 'reversals',
    subscriber_reconciliation_cases: 'cases to reconcile',
    subscriber_tenant_deletions: 'deletion records',
    subscriber_shrinks: 'reduction records',
};

export interface SubscriberJoinOptions {
    as?: string;
    yes?: boolean;
    /** The customer number of the subscriber with the live tenant. */
    from?: string;
    /** The customer number of the earlier subscriber. */
    into?: string;
    /** Why they are joined; the record keeps it. */
    reason?: string;
    /** Join them; without it nothing is written. */
    apply?: boolean;
    /**
     * Each `<number>=<reason>` of an invoice of the earlier subscriber that
     * stays written off; every other one is taken back.
     */
    keepWrittenOff?: string[];
}

/** A join made from the command line: what was recorded, what it decided, and both subscribers it names. */
export interface JoinedSubscribers {
    join: SubscriberJoinRecord;
    /** What the join decided and wrote, as the preview names it. */
    decision: SubscriberJoinDecision;
    from: SubscriberRecord;
    into: SubscriberRecord;
}

@Injectable()
export class SubscriberJoinCliFlow {
    constructor(
        @Inject(CliContextService) private readonly ctx: CliContextService,
        @Inject(SubscriberJoinService) private readonly joins: SubscriberJoinService,
        // The installation's zone, for the day an earlier join kept an invoice
        // written off; without it, the platform's default zone, as the join
        // counts it then.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
    ) {}

    /**
     * What joining the two would do, keeping what `--keep-written-off` names.
     * Writes nothing; asks for the operator's identity, because it reads two
     * subscribers' records, and for neither the second factor nor a
     * confirmation.
     */
    async preview(options: SubscriberJoinOptions): Promise<SubscriberJoinDecision> {
        const kept = keptByNumberOf(options.keepWrittenOff ?? []);
        await this.ctx.ensureSuperAdmin(this.ctx.resolveIdentity(options.as));
        const { from, into } = await this.subscribersOf(options);
        const decision = await this.previewOf(from, into);
        return decisionKeeping(decision, keepWrittenOffOf(kept, decision.state.writtenOff));
    }

    /**
     * Joins them, with the second factor and, against production, a
     * confirmation, and records it in the audit log under the operator.
     * Refused as the route refuses: exit code 6 where the subscribers are not
     * what a join needs, 1 for what the command was given.
     */
    async apply(options: SubscriberJoinOptions): Promise<JoinedSubscribers> {
        const reason = required(options.reason, '--reason "<why>"');
        const kept = keptByNumberOf(options.keepWrittenOff ?? []);
        const identity = this.ctx.resolveIdentity(options.as);
        const user = await this.ctx.ensureSuperAdmin(identity);
        const { from, into } = await this.subscribersOf(options);
        const keepWrittenOff = await this.keptAt(from, into, kept);
        await this.ctx.requireMfa(user.id);
        await this.ctx.ensureProductionConfirmation({ yes: options.yes });
        const outcome = await refusalsAsCliErrors('SUBSCRIBER_JOIN_REFUSED', () =>
            this.joins.join(
                from.id,
                into.id,
                { kind: 'same-entity', reason, keepWrittenOff },
                identity.actor,
            ),
        );
        for (const entry of subscriberJoinAuditsOf(outcome)) {
            await this.ctx.log({ identity, userId: user.id, ...entry });
        }
        return { join: outcome.join, decision: outcome, from, into };
    }

    /** What the preview shows, for the terminal. */
    formatPreview(decision: SubscriberJoinDecision): string {
        const { from, into } = decision.state;
        return [
            `${described(from)} would be joined into ${described(into)} — nothing is written yet.`,
            `Moves: ${movedOf(decision.plan)}`,
            ...decidedOf(decision),
            ...writtenOffLinesOf(decision, this.timeZone, true),
            'Joining declares that both are one legal entity, and is not undone.',
            'Run again with --apply to join them.',
        ].join('\n');
    }

    /**
     * What the join wrote, for the terminal: as the preview names it, since
     * `--apply` is held to no preview and something may have changed between
     * the two runs.
     */
    formatJoined(joined: JoinedSubscribers): string {
        return [
            `Joined ${joined.from.customerNumber} into ${joined.into.customerNumber} ` +
                `(${joined.into.legalName}): ${movedOf({ moving: joined.join.moved })}.`,
            ...decidedOf(joined.decision),
            ...writtenOffLinesOf(joined.decision, this.timeZone, false),
            `The record of ${joined.from.customerNumber} names ${joined.into.customerNumber} ` +
                'from now on, and takes no change.',
        ].join('\n');
    }

    private previewOf(
        from: SubscriberRecord,
        into: SubscriberRecord,
    ): Promise<SubscriberJoinDecision> {
        return refusalsAsCliErrors('SUBSCRIBER_JOIN_REFUSED', () =>
            this.joins.preview(from.id, into.id),
        );
    }

    /**
     * What the join is asked to keep written off, by the invoices' ids: read off
     * a preview where anything is kept, so a number the earlier subscriber has
     * nothing written off of is refused before the second factor is asked.
     */
    private async keptAt(
        from: SubscriberRecord,
        into: SubscriberRecord,
        kept: readonly KeptByNumber[],
    ): Promise<SubscriberJoinKeep[]> {
        if (kept.length === 0) return [];
        return keepWrittenOffOf(kept, (await this.previewOf(from, into)).state.writtenOff);
    }

    private get timeZone(): string {
        return installationZoneOf(this.settings);
    }

    /** Both subscribers, by the customer numbers the options name. */
    private async subscribersOf(
        options: SubscriberJoinOptions,
    ): Promise<{ from: SubscriberRecord; into: SubscriberRecord }> {
        return {
            from: await this.numbered(required(options.from, '--from <customer number>')),
            into: await this.numbered(required(options.into, '--into <customer number>')),
        };
    }

    private async numbered(customerNumber: string): Promise<SubscriberRecord> {
        const subscriber = await this.joins.subscriberNumbered(customerNumber);
        if (subscriber) return subscriber;
        throw new CliError(
            'SUBSCRIBER_NOT_FOUND',
            // Own words: names the number that was typed; the catalogue names the id.
            `No subscriber has the customer number ${customerNumber}.`,
            EXIT_USER_ERROR,
        );
    }
}

function required(value: string | undefined, flag: string): string {
    if (value !== undefined && value.trim() !== '') return value;
    throw new CliError('CLI_OPTION_REQUIRED', `${flag} is required.`, EXIT_USER_ERROR);
}

/** A subscriber as the preview names it: its number, its name and its live tenant. */
function described(side: SubscriberJoinSide): string {
    const live = side.links.find((link) => link.unlinkedAt === null);
    return (
        `${side.subscriber.customerNumber} ${side.subscriber.legalName}` +
        (live ? ` (tenant ${live.tenantId})` : ' (no live tenant)')
    );
}

function movedOf(plan: Pick<SubscriberJoinPlan, 'moving'>): string {
    const counted = SUBSCRIBER_OWNED_TABLES.flatMap(({ table }) => {
        const count = plan.moving[table] ?? 0;
        return count > 0 ? [`${count} ${MOVING_LABELS[table]}`] : [];
    });
    return counted.length > 0 ? counted.join(', ') : 'nothing';
}

/** What the earlier record takes, and how the check of the VAT id and the payment methods are decided. */
function decidedOf({ plan, state }: SubscriberJoinDecision): string[] {
    const lines = [...replacedOf(plan), ...correctedOf(plan), vatIdCheckOf(plan)];
    if (plan.paymentMethodsOutOfUse === 0) return lines;
    const earlier = state.into.subscriber.customerNumber;
    const joined = state.from.subscriber.customerNumber;
    lines.push(
        state.from.paymentMethodsInUse > 0
            ? `The payment method in use at ${earlier} goes out of use; the one of ${joined} is used from now on.`
            : `The payment method in use at ${earlier} goes out of use, and ${joined} brings none: ` +
                  'none is in use until one is given.',
    );
    return lines;
}

function replacedOf(plan: SubscriberJoinPlan): string[] {
    return plan.replaced.map(
        ({ field, previous, next }) => `Replaced: ${field} ${shown(previous)} → ${shown(next)}`,
    );
}

function correctedOf(plan: SubscriberJoinPlan): string[] {
    if (!plan.identity) return [];
    const { previous, corrected } = plan.identity;
    return LEGAL_IDENTITY_FIELDS.filter((field) => corrected[field] !== undefined).map(
        (field) =>
            `Corrected as the same legal entity: ${field} ${shown(previous[field] ?? null)} → ` +
            shown(corrected[field] ?? null),
    );
}

function vatIdCheckOf(plan: SubscriberJoinPlan): string {
    if (plan.vatIdCheck === 'adopted') {
        return 'VAT id: the check made for the subscriber joined counts for the number taken over.';
    }
    if (plan.vatIdCheck === 'ended') {
        return 'VAT id: the number changes and no check comes with it; none counts until the next one.';
    }
    return 'VAT id: the number stays, and so does the check that counts for it.';
}

function shown(value: string | boolean | null): string {
    return value === null ? '—' : String(value);
}
