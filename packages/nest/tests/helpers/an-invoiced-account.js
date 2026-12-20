// A subscriber's account whose invoices are issued and cancelled by the
// services that do it in production: the journal `SubscriberChargeService`
// writes, the invoice run that issues what it finds there, and the operator's
// cancellation, all over one journal, one set of contracts and one subscriber.
//
// April 2026 in Berlin, thirty days, on STANDARD at 49 a month.

import { contractPartiesOf } from '@saasicat/core';

import { aJournal, anAccount, line } from './charge-journal.js';
import { aCollectingInstallation } from './invoice-collection.js';
import { ISSUER } from './invoice-run.js';

/** Midnight in Berlin of `day` in 2026, while it keeps summer time. */
export const on = (day) => new Date(`2026-${day}T00:00:00.000+02:00`);

export const APRIL = on('04-01');
export const MAY = on('05-01');

/** The subscription as it runs in April: that month its first, on the calendar of Berlin. */
export const APRILS_WINDOW = {
    startedAt: APRIL,
    currentPeriodStart: APRIL,
    currentPeriodEnd: MAY,
    billingTimeZone: 'Europe/Berlin',
};

/** The withdrawal of EXPORT, in effect from 16 April unless a test says otherwise. */
export const EXPORT_WITHDRAWN = {
    id: 'fw-1',
    featureKey: 'EXPORT',
    effectiveFrom: on('04-16'),
    liftedFrom: null,
    liftedAt: null,
};

/** STANDARD at `priceNet` a month, granting EXPORT. */
export const standard = (priceNet = 49, overrides = {}) =>
    line('plan', 'STANDARD', priceNet, {
        sourceVersionId: 'pv-standard',
        featuresSnapshot: ['EXPORT'],
        ...overrides,
    });

/** The add-on EXPORT is withdrawn from where the plan keeps it: 10 a month. */
export const archive = (priceNet = 10) =>
    line('bundle', 'ARCHIVE', priceNet, { sourceVersionId: 'bv-archive' });

const cents = (amount) => Math.round(amount * 100);
const sum = (amounts) => amounts.reduce((total, amount) => total + cents(amount), 0) / 100;

/** The services over one journal: `account` beside the installation that invoices it. */
export async function anInvoicedAccount({ subscription = {} } = {}) {
    const installation = aCollectingInstallation();
    const subscriber = await installation.aSubscriber('t1', { invoiceEmail: 'billing@t1.example' });
    const ledger = aJournal(installation.journal);
    const account = anAccount({
        subscription: { ...APRILS_WINDOW, ...subscription },
        subscriber,
        parties: contractPartiesOf(subscriber, ISSUER),
        contracts: installation.contracts,
        ledger,
    });
    const cancellation = installation.cancellationOver(ledger, account.service);
    const { store, journal } = installation;

    /** The quarter-hourly invoice run at `at`: the invoices it issued, their documents delivered. */
    const invoiced = async (at) => {
        const before = store.invoices.length;
        await installation.run(at);
        const issued = store.invoices.slice(before);
        for (const { id } of issued) installation.mailed(id, at);
        return issued;
    };
    /** The lines owed of `invoice`, as the operator names them: `owed` by what each charge is for. */
    const linesOwed = (invoice, owed) =>
        invoice.lines
            .filter((one) => one.source !== 'discount' && one.origin !== 'correction')
            .flatMap((one) => {
                const still = typeof owed === 'number' ? owed : owed[one.source];
                return still === undefined ? [] : [{ position: one.position, owed: still }];
            });
    const request = (invoice, owed) => ({
        reason: 'Not owed in full',
        lines: owed === null ? [] : linesOwed(invoice, owed),
    });

    return {
        installation,
        account,
        ledger,
        store,
        cancellation,
        subscriber,
        /** Brings the account up to date at `at` and issues what it wrote: the invoices. */
        async run(at) {
            await account.charge(at);
            return invoiced(at);
        },
        invoiced,
        /**
         * Ends the subscription at once at `at` under the withdrawal `fw-1`, as
         * the tenant's page does, and issues the credit: the end's invoice.
         */
        async endedAtOnce(at) {
            account.endAtOnce(at);
            return this.run(at);
        },
        /**
         * Opens a plan period of its own at `at`, running until `until`, under a
         * contract of `lines` — an upgrade into a longer rhythm, or a return
         * after an end — and issues what it costs: its invoice.
         */
        async opensAPeriod(at, until, lines) {
            const plan = lines.find((one) => one.kind === 'plan');
            await account.supersede(at);
            await account.contract({ effectiveFrom: at, lineItems: lines });
            Object.assign(account.subscription, {
                status: 'ACTIVE',
                canceledAt: null,
                canceledEffectiveAt: null,
                billingCycle: plan.billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
                billingAnchorDay: null,
            });
            account.roll(at, until);
            return this.run(at);
        },
        /** Deletes the tenant: the application knows neither it nor its subscription any more. */
        tenantDeleted() {
            account.deleteTenant();
        },
        /**
         * What cancelling `invoice` would write at `at`, its lines owed at `owed`:
         * a figure for every line that asks for something, one per source, or
         * null for an invoice whose charges are all owed.
         */
        preview(invoice, owed, at) {
            return cancellation.preview(invoice.id, request(invoice, owed), at);
        },
        /** Cancels `invoice` at `at`, its lines owed at `owed` as `preview` reads it. */
        async cancel(invoice, owed, at, more = {}) {
            const written = await cancellation.cancel(
                invoice.id,
                { ...request(invoice, owed), ...more },
                'anna',
                at,
            );
            if (written.replacement) installation.mailed(written.replacement.id, at);
            return written;
        },
        /** The entries of `origin`, as `[source, from, amount]`. */
        of: (origin) =>
            journal
                .filter((row) => row.origin === origin)
                .map((row) => [row.source, dayOf(row.periodStart), row.amountNet]),
        /** What the account asks in all. */
        asks: () => sum(journal.map((row) => row.amountNet)),
        /** What every document issued says in all: a cancellation states its invoice reversed. */
        documentsSay: () => sum(store.invoices.map((invoice) => invoice.totalNet)),
    };
}

const dayOf = (date) =>
    new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Berlin',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);

/**
 * April charged on its first day under a contract of `lines`, and invoiced:
 * the account, and April's invoice. EXPORT is withdrawn from `withdrawnFrom`:
 * a reduction among `lines` is charged with April, or — `toldLater` —
 * credited on an invoice of its own on the day the withdrawal takes effect.
 * Nothing is withdrawn where `withdrawnFrom` is null.
 */
export async function anAprilInvoiced({
    lines = [standard()],
    withdrawnFrom = EXPORT_WITHDRAWN.effectiveFrom,
    toldLater = false,
    subscription,
} = {}) {
    const world = await anInvoicedAccount({ subscription });
    const { account } = world;
    const contract = await account.contract({ effectiveFrom: APRIL, lineItems: lines });
    if (lines.some((one) => one.kind === 'bundle')) {
        account.book({
            startedAt: APRIL,
            currentPeriodStart: APRIL,
            currentPeriodEnd: MAY,
            createdAt: APRIL,
        });
    }
    const withdrawal = { ...EXPORT_WITHDRAWN, effectiveFrom: withdrawnFrom };
    if (withdrawnFrom && !toldLater) account.toldOfWithdrawal(withdrawal);
    const [april] = await world.run(APRIL);
    if (toldLater) {
        account.toldOfWithdrawal(withdrawal);
        await world.run(withdrawnFrom);
    }
    return { ...world, contract, withdrawal, april };
}
