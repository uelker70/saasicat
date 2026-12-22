// TenantAccessService — what a tenant's users may do, asked on every request
// (`SC-ADM-062`).
//
// The application calls `enforce` at the end of its own authentication guard,
// once the tenant of the request is known, and `assertAllowed` where there is
// no request to read a method from: a sign-in, a scheduled job. The platform
// does the same behind the application's guards on its own tenant routes. A
// session opened before the state changed is held to it on its next request,
// since nothing is cached between two.
//
// Every read and write here goes through `RlsBypassPort` where one is bound
// (`SC-SEC-022`). The check runs in guards, and the application opens its
// tenant frame in an interceptor, after every guard: a policy on the
// platform's tables does not see the request's tenant before that frame is
// opened. Read through the bypass, the state is the same in a guard, in a
// handler, in a job and on an operator's route. Each read names its tenant,
// the one the session names, and the state follows from that tenant's own
// reasons alone.

import {
    ConflictException,
    type ExecutionContext,
    Inject,
    Injectable,
    Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
    KINDS_HOLDING_EVERYONE_BACK,
    TENANT_ACCESS_ERROR_CODES,
    type CalendarDay,
    type SubscriptionEnd,
    type TenantAccess,
    type TenantAccessHold,
    type TenantAccessActor,
    type TenantAccessHoldPort,
    type TenantAccessView,
    type TenantAccessViewOptions,
    type TenantExportDeliverer,
    type TenantExportDownload,
    type TransactionContext,
    type TransactionRunner,
    type RlsBypassPort,
    requestWrites,
    tenantAccessOf,
    tenantAccessRefusal,
    tenantAccessViewOf,
    tenantsBeingDeleted,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { decidingEnds } from '../billing/deciding-end.js';
import { codedError } from '../errors/coded-error.js';
import { heldBackRefusal } from './held-back-refusal.js';
import { referencesOf } from './hold-references.js';
import { tenantAccessMarkOf } from './tenant-access-marks.js';
import {
    TENANT_ACCESS_HOLDS_TOKEN,
    TENANT_ACCESS_TRANSACTION_RUNNER_TOKEN,
} from './tenant-access.tokens.js';

/** What a request asks to do, where there is no request to read it from. */
export interface TenantAccessIntent extends TenantAccessActor {
    writes: boolean;
    /**
     * It starts a payment — pays now, or replaces the payment method: one of
     * the three kinds of write a read-only tenant may make, while one of its
     * subscriber's invoices is open, or while it can come back, which takes a
     * payment method first (`SC-ADM-062`).
     */
    startsPayment?: boolean;
    /**
     * It lets the tenant leave — declares the cancellation of its
     * subscription, cancels an add-on, or ends either at once while a feature
     * is withdrawn: the second kind of write a read-only tenant may make
     * (`SC-ADM-062`, `SC-CANC-001`).
     */
    leaves?: boolean;
    /**
     * It lets the tenant come back — takes out a new subscription after its
     * own ended: the third kind of write a read-only tenant may make, until
     * the deletion day of that end, and a pilot the platform holds past it as
     * well (`SC-ADM-062`, `SC-CANC-039`).
     */
    returns?: boolean;
}

/**
 * Whether a tenant's subscriber has an invoice open, as the tenant's own list
 * of invoices shows it. Answered by the invoices where they are wired.
 */
export interface OpenInvoiceSource {
    hasOpenInvoice(tenantId: string): Promise<boolean>;
}

/**
 * Whether a tenant whose subscription ended can come back now
 * (`subscriptionReturnRefusal`, `SC-CANC-039`), so that a read-only tenant may
 * take out a new subscription, and enter the payment method it needs first,
 * until its deletion day, and as a pilot after it too. Answered by the return
 * wherever the ends are kept.
 */
export interface SubscriptionReturnSource {
    /** Whether `tenantId` can come back at `now`. */
    mayComeBack(tenantId: string, now: Date): Promise<boolean>;
    /** Refuses, as a return is refused, where `tenantId` cannot come back at `now`. */
    assertMayComeBack(tenantId: string, now: Date): Promise<void>;
    /**
     * Whether a contract of `tenantId` runs at `now` or begins after it, which
     * keeps a tenant whose subscription ended from coming back until the
     * operator ends it.
     */
    contractStillRuns(tenantId: string, now: Date): Promise<boolean>;
}

/** An invoice a reason names, by what tells it apart and whose record lists it. */
export interface NamedInvoice {
    id: string;
    number: string;
    subscriberId: string;
}

/** What the invoices a reason names are called. Answered by the invoices where they are wired. */
export interface InvoiceNameSource {
    invoicesNamed(invoiceIds: readonly string[]): Promise<NamedInvoice[]>;
}

/**
 * What is kept of the subscriptions the `ended` reasons name: each end with its
 * deletion day, and every download of the tenant's export taken for it.
 * Answered by the tenant's export, which the application wires wherever the
 * ends are kept — so where it answers, the export can be delivered, and it says
 * by whom.
 */
export interface EndedSubscriptionSource {
    /** Who delivers the export: the platform from its own route, or the application. */
    readonly exportDeliveredBy: TenantExportDeliverer;
    /** The recorded ends of `tenantId` among `subscriptionIds`, as its own users read them, in one read. */
    endsOf(tenantId: string, subscriptionIds: readonly string[]): Promise<SubscriptionEnd[]>;
    /**
     * Whether each of `subscriptionIds` is a pilot of `tenantId`, by its id,
     * whose deletion the platform holds (`SC-PRIV-030`); null where that is
     * not known. Never throws, so a subscription that cannot be read costs its
     * tenant the day and not the view.
     */
    pilotsOf(
        tenantId: string,
        subscriptionIds: readonly string[],
    ): Promise<ReadonlyMap<string, boolean | null>>;
    /**
     * The same ends as the operator reads them, each with every download of
     * the export taken for it.
     */
    endsWithDownloadsOf(tenantId: string, subscriptionIds: readonly string[]): Promise<NamedEnd[]>;
}

/** An ended subscription a reason names, as the operator reads it: its deletion day and the downloads of the export. */
export interface NamedEnd {
    subscriptionId: string;
    deletesOn: CalendarDay;
    /** The oldest first. */
    downloads: TenantExportDownload[];
}

interface RequestLike {
    method?: string;
}

/** The tenant a request was checked for, once it passed, and whether as the operator acting as it. */
interface PassedCheck {
    tenantId: string;
    actingAsOperator: boolean;
}

@Injectable()
export class TenantAccessService {
    /**
     * The requests that passed a check, by request object, kept on the server
     * and gone with the request. Only the application can say that a request
     * is the operator acting as the tenant, and it says so to `enforce`; the
     * platform's own check on the same request then trusts what passed rather
     * than asking again without knowing who is asking.
     */
    private readonly passed = new WeakMap<object, PassedCheck>();

    /**
     * Where an open invoice is looked up. Registered by the invoices rather
     * than injected, since they are composed inside tenant billing and this
     * service is global; without invoices no invoice can be open, and a
     * read-only tenant starts no payment.
     */
    private openInvoices: OpenInvoiceSource | null = null;

    /** Where an invoice a reason names is looked up by its id, registered as `openInvoices` is. */
    private invoiceNames: InvoiceNameSource | null = null;

    /**
     * Where an ended subscription a reason names is looked up, registered by
     * the tenant's export as `openInvoices` is by the invoices; without it no
     * end is read and no export offered.
     */
    private endedSubscriptions: EndedSubscriptionSource | null = null;

    /**
     * Whether a tenant can come back, registered by the return as
     * `openInvoices` is by the invoices; without it no tenant comes back.
     */
    private returns: SubscriptionReturnSource | null = null;

    constructor(
        @Inject(TENANT_ACCESS_HOLDS_TOKEN) private readonly holds: TenantAccessHoldPort,
        @Inject(Reflector) private readonly reflector: Reflector,
        // Absent only where this module is wired by hand without one in
        // scope; `SaaSiCatModule` provides it. Every read then runs in the
        // caller's frame.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Present wherever tenants are billed. Without it no subscription ends
        // and no deletion begins, so there is none to suspend a tenant against.
        @Optional()
        @Inject(TENANT_ACCESS_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
    ) {}

    /** Runs `work` inside the bypass where one is bound, and plainly where none is. */
    private throughTheBypass<T>(work: () => Promise<T>): Promise<T> {
        return readAcrossTenants(this.rlsBypass, work);
    }

    /** Lets `source` say whether a tenant's subscriber has an invoice open. */
    answerOpenInvoicesFrom(source: OpenInvoiceSource): void {
        this.openInvoices = source;
    }

    /** Lets `source` say what the invoices a reason names are called. */
    nameInvoicesFrom(source: InvoiceNameSource): void {
        this.invoiceNames = source;
    }

    /** Lets `source` say what is kept of the ended subscriptions the reasons name, and offer the export. */
    answerEndsFrom(source: EndedSubscriptionSource): void {
        this.endedSubscriptions = source;
    }

    /** Lets `source` say whether a tenant whose subscription ended can come back. */
    answerReturnsFrom(source: SubscriptionReturnSource): void {
        this.returns = source;
    }

    /**
     * The invoices among `invoiceIds` that can be read, by number and the
     * subscriber whose record lists them; none where invoices are not wired.
     */
    async invoicesNamed(invoiceIds: readonly string[]): Promise<NamedInvoice[]> {
        const names = this.invoiceNames;
        if (invoiceIds.length === 0 || !names) return [];
        return this.throughTheBypass(() => names.invoicesNamed(invoiceIds));
    }

    /** The state of `tenantId` and the open reasons it follows from. */
    async accessOf(tenantId: string): Promise<TenantAccess> {
        return tenantAccessOf(await this.throughTheBypass(() => this.holds.listOpen(tenantId)));
    }

    /**
     * What a user of `tenantId` is told of its state (`SC-ADM-054`), as
     * `asked` says who they are: the invoices its reasons name are read by
     * number only for a user who holds the billing permission, and the ends of
     * the subscriptions they name, for their days, and whether those are
     * pilots, which are told none, only where one ended (`SC-CANC-037`) — once
     * each, whatever the number of reasons. Whether a contract still runs is
     * read there too, for a user who may take a subscription out.
     */
    async viewOf(
        tenantId: string,
        asked: Omit<
            TenantAccessViewOptions,
            | 'invoiceNumbers'
            | 'deletionDays'
            | 'pilotSubscriptions'
            | 'exportWired'
            | 'exportDeliveredBy'
            | 'contractRuns'
        >,
    ): Promise<TenantAccessView> {
        const access = await this.accessOf(tenantId);
        const ended = referencesOf(access.holds, 'ended');
        // Both before the ends: a conclusion beside this read lifts the end
        // together with writing its contract
        // (`SubscriptionReturnInput.contractRuns`) and ending the pilot.
        const contractRuns =
            ended.length > 0 &&
            asked.mayTakeOutSubscription === true &&
            (await this.contractStillRuns(tenantId, asked.now));
        const pilotSubscriptions = await this.pilotsOf(tenantId, ended);
        const [named, ends] = await Promise.all([
            asked.holdsBillingPermission
                ? this.invoicesNamed(referencesOf(access.holds, 'overdue'))
                : [],
            this.endsOf(tenantId, ended),
        ]);
        return tenantAccessViewOf(access, {
            ...asked,
            contractRuns,
            invoiceNumbers: new Map(named.map((invoice) => [invoice.id, invoice.number])),
            deletionDays: new Map(ends.map((end) => [end.subscriptionId, end.deletesOn])),
            pilotSubscriptions,
            exportWired: this.endedSubscriptions !== null,
            exportDeliveredBy: this.endedSubscriptions?.exportDeliveredBy,
        });
    }

    /**
     * The ended subscriptions among `subscriptionIds` whose end is recorded for
     * `tenantId`, each with its deletion day and every download of the export
     * taken for it, as the operator reads them (`SC-CANC-037`, `SC-PRIV-020`);
     * none where nothing answers for the ends. One read of the ends and one of
     * the downloads.
     */
    async endsNamed(tenantId: string, subscriptionIds: readonly string[]): Promise<NamedEnd[]> {
        const ends = this.endedSubscriptions;
        if (subscriptionIds.length === 0 || !ends) return [];
        return this.throughTheBypass(() => ends.endsWithDownloadsOf(tenantId, subscriptionIds));
    }

    private async endsOf(
        tenantId: string,
        subscriptionIds: readonly string[],
    ): Promise<SubscriptionEnd[]> {
        const ends = this.endedSubscriptions;
        if (subscriptionIds.length === 0 || !ends) return [];
        return this.throughTheBypass(() => ends.endsOf(tenantId, subscriptionIds));
    }

    private async pilotsOf(
        tenantId: string,
        subscriptionIds: readonly string[],
    ): Promise<ReadonlyMap<string, boolean | null>> {
        const ends = this.endedSubscriptions;
        if (subscriptionIds.length === 0 || !ends) return new Map();
        return this.throughTheBypass(() => ends.pilotsOf(tenantId, subscriptionIds));
    }

    /** Every tenant nobody of which acts at all: suspended, or being deleted. */
    async tenantsHeldBack(): Promise<string[]> {
        return this.throughTheBypass(() =>
            this.holds.listTenantIdsHeldBy(KINDS_HOLDING_EVERYONE_BACK),
        );
    }

    /** The state of each of `tenantIds`, from one read; a tenant without an open reason is open. */
    async accessOfEach(tenantIds: readonly string[]): Promise<Map<string, TenantAccess>> {
        const holds = await this.throughTheBypass(() => this.holds.listOpenFor(tenantIds));
        return new Map(
            tenantIds.map((tenantId) => [
                tenantId,
                tenantAccessOf(holds.filter((hold) => hold.tenantId === tenantId)),
            ]),
        );
    }

    /**
     * Records the operator's suspension of `tenantId` with their `note`, or
     * null where the tenant is suspended already: the suspension that stands
     * keeps its own note and moment. Written through the bypass, as the
     * operator writes for the platform rather than for a tenant: the same
     * row is written whichever frame the caller is in.
     *
     * Refused with `TENANT_DELETION_BEGUN` once the tenant's deletion has
     * begun: the deletion already holds it back more strictly, and from then
     * on only the deletion changes its reasons, but for the operator lifting
     * a suspension that stands, so none is left open, or naming a person,
     * after the tenant is gone (`SC-PRIV-025`).
     *
     * A suspension holds the deletion (`SC-PRIV-030`), which cannot be taken
     * back, so an operator whose suspension is confirmed must not find that it
     * began at the same moment. Where an end decides one, the suspension is
     * therefore recorded in a transaction that first locks the reason the
     * deletion begins on, the one reason `TenantDeletionService` locks first
     * as well: whichever of the two comes second waits for the first and sees
     * what it wrote. Only that reason, so the two never wait for each other.
     */
    async suspend(
        tenantId: string,
        note: string,
        recordedBy: string,
        at: Date,
    ): Promise<TenantAccessHold | null> {
        const recordUnlessDeleting = async (
            tx?: TransactionContext,
        ): Promise<TenantAccessHold | null> => {
            if (tenantsBeingDeleted(await this.holds.listOpen(tenantId, tx)).has(tenantId)) {
                throw new ConflictException(
                    codedError(TENANT_ACCESS_ERROR_CODES.TENANT_DELETION_BEGUN, { tenantId }),
                );
            }
            return this.holds.record(
                { tenantId, kind: 'suspended', reference: null, note, since: at, recordedBy },
                tx,
            );
        };
        return this.throughTheBypass(async () => {
            const transactions = this.transactions;
            const beginsOn = transactions && (await this.reasonADeletionBeginsOn(tenantId));
            if (!beginsOn) return recordUnlessDeleting();
            return transactions.run(async (tx) => {
                await this.holds.lockOpen(beginsOn.id, tx);
                return recordUnlessDeleting(tx);
            });
        });
    }

    /**
     * The open reason the deletion of `tenantId` begins on once its day comes,
     * found as the deletion finds it (`decidingEnds`); null where no recorded
     * end decides one.
     */
    private async reasonADeletionBeginsOn(tenantId: string): Promise<TenantAccessHold | null> {
        const open = await this.holds.listOpen(tenantId);
        const ends = await this.endsOf(tenantId, referencesOf(open, 'ended'));
        return decidingEnds(open, ends).get(tenantId)?.ended ?? null;
    }

    /**
     * Lifts the suspension of `tenantId` and no other reason, or answers null
     * where the tenant is not suspended. An overdue invoice or an ended
     * subscription keeps the tenant where that reason puts it.
     *
     * The suspension is found and lifted in one bypass frame. A lift outside
     * the frame the read ran in could not reach the row the read found: a
     * policy hides it from the update, which then changes nothing and raises
     * nothing, and the tenant would read as not suspended.
     */
    async reactivate(
        tenantId: string,
        liftedBy: string,
        at: Date,
    ): Promise<TenantAccessHold | null> {
        return this.throughTheBypass(async () => {
            const open = await this.holds.listOpen(tenantId);
            const suspension = open.find((hold) => hold.kind === 'suspended');
            return suspension ? this.holds.lift(suspension.id, at, liftedBy) : null;
        });
    }

    /**
     * Refuses the current request where `tenantId`'s state does not allow it.
     * Whether it writes is its route's mark, or else its method; a request
     * whose method cannot be read counts as a write. A route marked
     * `@ReadsItsState()` passes in every state, without the state being read.
     */
    async enforce(
        context: ExecutionContext,
        tenantId: string,
        actor: TenantAccessActor = {},
    ): Promise<void> {
        const request = context.switchToHttp().getRequest<RequestLike>();
        const mark = tenantAccessMarkOf(this.reflector, context);
        if (mark === 'reads-its-state') {
            this.passedFor(request, tenantId, actor);
            return;
        }
        const writes =
            typeof request.method === 'string'
                ? requestWrites(request.method, mark)
                : mark !== 'writes-nothing';
        await this.assertAllowed(tenantId, {
            ...actor,
            writes,
            startsPayment: mark === 'starts-payment',
            leaves: mark === 'leaves',
            returns: mark === 'returns',
        });
        this.passedFor(request, tenantId, actor);
    }

    private passedFor(request: unknown, tenantId: string, actor: TenantAccessActor): void {
        if (typeof request !== 'object' || request === null) return;
        this.passed.set(request, { tenantId, actingAsOperator: actor.actingAsOperator === true });
    }

    /**
     * Whether the check of `request` let it through as the operator acting as
     * the tenant (`SC-ADM-005`), as the application said when it asked
     * `enforce`. Known only once the check has run, so it is a route's handler
     * that asks, never a guard that may run before the application's.
     */
    actsAsOperator(request: unknown): boolean {
        if (typeof request !== 'object' || request === null) return false;
        return this.passed.get(request)?.actingAsOperator === true;
    }

    /**
     * Refuses the current request as `enforce` does, unless the application
     * already checked it for `tenantId` and it passed — with the operator
     * acting as the tenant, where the application said so. A request the
     * application did not check, or checked for another tenant, is checked here
     * as a tenant user's. The platform's tenant routes ask this.
     */
    async enforceUnlessChecked(context: ExecutionContext, tenantId: string): Promise<void> {
        const request = context.switchToHttp().getRequest<RequestLike>();
        const checked =
            typeof request === 'object' && request !== null ? this.passed.get(request) : undefined;
        if (checked?.tenantId === tenantId) return;
        await this.enforce(context, tenantId);
    }

    /** Refuses what `intent` describes where `tenantId`'s state does not allow it. */
    async assertAllowed(tenantId: string, intent: TenantAccessIntent): Promise<void> {
        const access = await this.accessOf(tenantId);
        const refusal = tenantAccessRefusal(access, intent.writes, intent);
        if (!refusal) return;
        // A suspension or a deletion under way has none of read-only's
        // exceptions.
        if (refusal === 'read-only' && (await this.readOnlyLetsThrough(tenantId, intent))) return;
        throw heldBackRefusal(refusal, access.holds);
    }

    /** Whether read-only lets `intent` through for `tenantId`, asked only where it decides. */
    private async readOnlyLetsThrough(
        tenantId: string,
        intent: TenantAccessIntent,
    ): Promise<boolean> {
        // A tenant is never told it may not leave, whatever it owes; who may
        // cancel is the administrator's guard's.
        if (intent.leaves === true) return true;
        // A tenant whose subscription ended may come back until its deletion
        // day, a held pilot after it as well, and where it cannot it is told
        // why as the return tells it — not merely that it is read-only.
        if (intent.returns === true) return this.letsComeBack(tenantId);
        // A payment is started while an invoice is open, or where the tenant
        // can come back, which takes a payment method first. Whether the user
        // may pay at all is the billing permission's.
        if (intent.startsPayment !== true) return false;
        return (await this.hasOpenInvoice(tenantId)) || (await this.mayComeBack(tenantId));
    }

    /** Whether a contract of `tenantId` still runs; not where nothing answers for a return. */
    private async contractStillRuns(tenantId: string, now: Date): Promise<boolean> {
        const returns = this.returns;
        if (!returns) return false;
        return this.throughTheBypass(() => returns.contractStillRuns(tenantId, now));
    }

    /** Whether `tenantId` can come back now; never where nothing answers for a return. */
    private async mayComeBack(tenantId: string): Promise<boolean> {
        const returns = this.returns;
        if (!returns) return false;
        return this.throughTheBypass(() => returns.mayComeBack(tenantId, new Date()));
    }

    /**
     * True where `tenantId` can come back now; refused as a return is refused
     * where it cannot. False where nothing answers for a return.
     */
    private async letsComeBack(tenantId: string): Promise<boolean> {
        const returns = this.returns;
        if (!returns) return false;
        await this.throughTheBypass(() => returns.assertMayComeBack(tenantId, new Date()));
        return true;
    }

    /** Whether `tenantId`'s subscriber has an invoice open; never where invoices are not wired. */
    private async hasOpenInvoice(tenantId: string): Promise<boolean> {
        const invoices = this.openInvoices;
        if (!invoices) return false;
        return (await this.throughTheBypass(() => invoices.hasOpenInvoice(tenantId))) === true;
    }
}
