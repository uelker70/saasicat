// Two tenants in PostgreSQL whose trials ran out on 16 November 2026, on
// STANDARD at 49 a month, and the platform over them as an application starts
// it: `SaaSiCatModule.forRoot` with a persistence bundle. What is seeded and
// what is read back goes past the adapter, as rows, so both shipped adapters
// are held to the same ones.
//
// `installation` is what a suite hands in: the bundle as `persistence`, and a
// `pg` pool on the database it writes, one no row policy applies to, as `pool`.

import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    SubscriptionCancellationService,
    TrialConversionService,
    resolveBundlePriceNet,
} from '../../dist/billing/index.js';
import { SaaSiCatModule, storeSecretsInPlainText } from '../../dist/platform/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import { AN_HOUR_LATE, PLANS, TRIAL_ENDED, catalogPlan, contractOn } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS, LATER_VERSIONS, pricedLine } from './covered-add-ons.js';
import { aDeletion } from './installation-mark.js';
import { lockWatch } from './locks-in-the-database.js';
import { SignedInGuard } from './operator-routes.js';
import { TAX_SETTINGS } from './tax-adapter.js';
import { anExport } from './tenant-data-export.js';
import { followed } from './two-at-one-lock.js';

/** The tenant whose trial is converted, and the one beside it. */
export const TENANT = 't1';
export const NEIGHBOUR = 't2';
const subscriptionOf = (tenantId) => `sub-${tenantId}`;
const LONG_AGO = utc('2026-01-01');
const BOOKED_AT = utc('2026-11-12');

/** The version of the calendar that follows the one booked, at 12 a month. */
export const CALENDAR_2 = {
    ...LATER_VERSIONS.calendarAtTwenty,
    id: 'bv-calendar-2',
    bundleId: ADD_ONS.calendar.bundleId,
    version: 2,
    monthlyNet: '12.00',
};
const SOLD_PLANS = [PLANS.standard, PLANS.business];
const SOLD_ADD_ONS = [ADD_ONS.dms, ADD_ONS.calendar, CALENDAR_2];

/** What a contract on STANDARD from the trial's end was agreed to; its party is read as it is written. */
const { parties: _parties, ...ON_STANDARD } = contractOn(PLANS.standard);
const AGREED_TO = {
    ...ON_STANDARD,
    priceSnapshot: {
        ...ON_STANDARD.priceSnapshot,
        subtotalNet: 49,
        totalNet: 49,
        totalGross: 58.31,
    },
};

const column = (value) => {
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
};
/** A moment as a row holds it, which is UTC without saying so. */
export const storedMoment = (stored) => (stored === null ? null : new Date(`${stored}Z`));
const quoted = (name) => `"${name}"`;

/** Writes `row` into `table`, a moment as UTC and an object as JSON. */
export function inserted(pool, table, row) {
    const names = Object.keys(row);
    return pool.query(
        `INSERT INTO ${quoted(table)} (${names.map(quoted)}) ` +
            `VALUES (${names.map((_, index) => `$${index + 1}`)})`,
        Object.values(row).map(column),
    );
}

/**
 * Empties every table a trial and what becomes of it are written to: every
 * booking, line, charge and redemption refers to a row of one of them.
 */
export const emptied = (pool) =>
    pool.query(
        'TRUNCATE subscribers, subscriptions, subscription_contracts, plan_versions, bundles, ' +
            'promo_codes, audit_logs, subscription_notices, subscription_ends, ' +
            'subscription_end_announcements, tenant_access_holds, feature_withdrawals CASCADE',
    );

const onSaleFrom = (day) => ({ publishedAt: day, validFrom: day, updatedAt: day });

/** Puts a version of a plan on sale from the day `from`. */
export const planOnSale = (
    pool,
    { id, key, version = 1, features, monthlyNet, yearlyNet },
    from = LONG_AGO,
) =>
    inserted(pool, 'plan_versions', {
        id,
        planId: key,
        version,
        features,
        quotas: {},
        monthlyNet,
        yearlyNet,
        changeNote: 'On sale',
        ...onSaleFrom(from),
    });

async function catalogueSeeded(pool, addOns) {
    for (const plan of SOLD_PLANS) await planOnSale(pool, plan);
    for (const { bundleId, bundleKey, label, ...sold } of addOns) {
        if (sold.version === 1) {
            const updatedAt = LONG_AGO;
            await inserted(pool, 'bundles', { id: bundleId, bundleKey, label, updatedAt });
        }
        const { id, version, features, monthlyNet } = sold;
        const pricingOverrides = JSON.stringify(sold.pricingOverrides ?? []);
        const row = { id, bundleId, version, features, monthlyNet, pricingOverrides };
        await inserted(pool, 'bundle_versions', { ...row, ...onSaleFrom(LONG_AGO) });
    }
}

/** What the application says a contract is frozen from, read as the notes app reads it. */
function contractSourceOf({ entitlement, catalog, tenantBilling }) {
    return {
        async findBoundPlanVersion(tenantId) {
            const subscription = await tenantBilling.subscriptionUsagePort.findForTenant(tenantId);
            return catalog.planRepository.findVersionById(subscription.planVersion.id);
        },
        async loadBookedBundles(tenantId) {
            const { id, plan } = await tenantBilling.subscriptionUsagePort.findForTenant(tenantId);
            const booked =
                await entitlement.subscriptionBundleRepository.listActiveBySubscription(id);
            const lineItems = await Promise.all(
                booked.map(async ({ bundleVersionId }) => {
                    const version =
                        await entitlement.bundleRepository.findVersionById(bundleVersionId);
                    const priceNet = resolveBundlePriceNet(version, plan, 'MONTHLY');
                    return { ...pricedLine(version), priceNet };
                }),
            );
            return { lineItems, bundleVersionIds: booked.map((one) => one.bundleVersionId) };
        },
    };
}

/** How the application says a message went out. */
const DELIVERED = { recipients: ['anna@kundin.example'], channel: 'email' };

/** The scheduled plan changes that are due, read as an application reads its own table. */
const changesDueIn = (pool) => ({
    async findDuePendingPlanChanges(now) {
        const { rows: due } = await pool.query(
            `SELECT to_jsonb(s) AS row FROM "subscriptions" s
             WHERE s."pendingPlan" IS NOT NULL AND s."pendingEffectiveAt" <= $1`,
            [now.toISOString()],
        );
        return due.map(({ row }) => ({
            tenantId: row.tenantId,
            pendingPlan: row.pendingPlan,
            pendingBillingCycle: row.pendingBillingCycle,
            pendingChangeVersionId: row.pendingChangeVersionId,
            pendingEffectiveAt: storedMoment(row.pendingEffectiveAt),
            canceledAt: storedMoment(row.canceledAt),
            canceledEffectiveAt: storedMoment(row.canceledEffectiveAt),
        }));
    },
});

/** The platform an application starts over `persistence`: contracts, an account, add-ons and promo codes, no runs. */
async function started(persistence, pendingPlanQueryPort, retiresVersions) {
    const { entitlement } = persistence;
    const guards = [SignedInGuard];
    const moduleRef = await Test.createTestingModule({
        imports: [
            SaaSiCatModule.forRoot({
                planCatalog: {
                    schemaVersion: 1,
                    app: { name: 'Test App', version: '1.0.0' },
                    currency: 'EUR',
                    vatRate: 19,
                    timeZone: 'UTC',
                    issuer: TAX_SETTINGS.issuer,
                    tenantBilling: {
                        cancellationNoticeDays: { monthly: 0, yearly: 0 },
                        selfServiceBlockedPlans: { asTarget: [], asSource: [] },
                        endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [10] },
                    },
                    plans: SOLD_PLANS.map(catalogPlan),
                },
                controller: { guards },
                discoverySnapshotPath: null,
                persistence,
                adapters: { secretSealer: storeSecretsInPlainText() },
                catalog: { strictModeCheckMode: 'warn-only' },
                tenantBilling: {
                    authGuards: guards,
                    extraProviders: guards,
                    contractFreeze: {
                        sourcePort: contractSourceOf(persistence),
                        subscriptionContractRepository: entitlement.subscriptionContractRepository,
                        subscriberRepository: entitlement.subscriberRepository,
                    },
                    chargeJournal: { ledgerRepository: entitlement.subscriberLedgerRepository },
                    pendingPlanQueryPort,
                    notices: { port: { deliver: async () => DELIVERED } },
                    versionNotices: retiresVersions ? { includeCron: false } : undefined,
                    subscriptionEnds: {
                        export: anExport(),
                        deletion: aDeletion(),
                        includeCron: false,
                    },
                },
                subscriptionBundles: { extraProviders: guards },
                promoCodes: true,
            }),
        ],
    }).compile();
    await moduleRef.init();
    return moduleRef;
}

/** The mounted controller named `name`: a module reference finds providers only. */
function routesOf(moduleRef, name) {
    for (const { controllers } of moduleRef.container.getModules().values()) {
        for (const { name: mounted, instance } of controllers.values()) {
            if (mounted === name) return instance;
        }
    }
    throw new Error(`${name} is not mounted.`);
}

/** The rows a tenant's subscription, contracts, bookings and account are kept in. */
const ROWS_OF_A_TENANT = {
    subscriptions: '"tenantId" = $1',
    subscription_bundles:
        '"subscriptionId" IN (SELECT "id" FROM "subscriptions" WHERE "tenantId" = $1)',
    subscription_contracts: '"tenantId" = $1',
    contract_line_items:
        '"contractId" IN (SELECT "id" FROM "subscription_contracts" WHERE "tenantId" = $1)',
    subscriber_ledger_entries: '"tenantId" = $1',
    audit_logs: '"tenantId" = $1',
};

/**
 * The trials of `TENANT` and `NEIGHBOUR`, written to the empty database of
 * `installation`, and the platform started over it an hour after they ended,
 * where the clock then stands. `subscription` overrides columns of the
 * subscription of `TENANT`, `addOns` are the versions it has booked, each with
 * columns of its own beside it, and `contract` says whether one on STANDARD
 * was concluded in its trial. `makesScheduledChanges` names the plan changes
 * that are due to the platform, as an application with a run for them does.
 * `retiresVersions` turns on what tells a tenant that their version is retired,
 * and `alsoSold` are add-on versions on sale beside the calendar's and DMS.
 */
export async function aTrialInTheDatabase(
    t,
    { persistence, pool },
    {
        subscription = {},
        addOns = [],
        contract = false,
        makesScheduledChanges = false,
        retiresVersions = false,
        alsoSold = [],
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: AN_HOUR_LATE.getTime() });
    await catalogueSeeded(pool, [...SOLD_ADD_ONS, ...alsoSold]);
    const across = (work) => persistence.core.rlsBypass.runWithBypass(work);
    const moduleRef = await across(() =>
        started(
            persistence,
            makesScheduledChanges ? changesDueIn(pool) : undefined,
            retiresVersions,
        ),
    );
    t.after(() => moduleRef.close());
    const { subscriberRepository } = persistence.entitlement;

    const trials = [
        [TENANT, { subscription, addOns, contract }],
        [NEIGHBOUR, { subscription: {}, addOns: [[ADD_ONS.calendar]], contract: true }],
    ];
    for (const [tenantId, trial] of trials) {
        await across(() =>
            subscriberRepository.createForTenant({ tenantId, legalName: `Tenant ${tenantId}` }),
        );
        await inserted(pool, 'subscriptions', {
            id: subscriptionOf(tenantId),
            tenantId,
            plan: PLANS.standard.key,
            planVersionId: PLANS.standard.id,
            billingCycle: 'MONTHLY',
            status: 'TRIAL',
            trialEndsAt: TRIAL_ENDED,
            updatedAt: BOOKED_AT,
            ...trial.subscription,
        });
        for (const [version, columns = {}] of trial.addOns) {
            await inserted(pool, 'subscription_bundles', {
                id: bookingOf(version, tenantId),
                subscriptionId: subscriptionOf(tenantId),
                bundleVersionId: version.id,
                startedAt: BOOKED_AT,
                billingCycle: 'MONTHLY',
                updatedAt: BOOKED_AT,
                ...columns,
            });
        }
        if (trial.contract) {
            const contracts = moduleRef.get(SubscriptionContractService, { strict: false });
            await across(() => contracts.create({ ...AGREED_TO, tenantId }));
        }
    }

    const rows = async (table, tenantId) => {
        const { rows: found } = await pool.query(
            `SELECT to_jsonb(r) AS row FROM ${quoted(table)} r ` +
                `WHERE ${ROWS_OF_A_TENANT[table]} ORDER BY r."id"`,
            [tenantId],
        );
        return found.map(({ row }) => row);
    };
    const request = { user: { tenantId: TENANT, sub: 'user-1' }, headers: {} };
    const conversions = moduleRef.get(TrialConversionService, { strict: false });
    const cancellations = moduleRef.get(SubscriptionCancellationService, { strict: false });
    const addOnRoutes = routesOf(moduleRef, 'GeneratedTenantSubscriptionBundlesController');
    return {
        pool,
        watch: lockWatch(pool),
        convert: (tenantId = TENANT) => conversions.convert(tenantId, {}, AN_HOUR_LATE),
        cancel: (now = AN_HOUR_LATE) =>
            cancellations.declare(
                TENANT,
                {},
                { userId: 'user-1', email: null, source: 'web', context: 'tenant-billing' },
                now,
            ),
        book: (version) => addOnRoutes.add(request, { bundleVersionId: version.id }),
        /** The provider `token` names in the platform started. */
        provided: (token) => moduleRef.get(token, { strict: false }),
        /** The mounted controller named `name`. */
        routes: (name) => routesOf(moduleRef, name),
        /** A request of a user of `TENANT`. */
        request,
        rows,
        /** Everything stored for `tenantId`, by table, to compare before and after. */
        async stored(tenantId = TENANT) {
            const tables = Object.keys(ROWS_OF_A_TENANT);
            return Object.fromEntries(
                await Promise.all(
                    tables.map(async (table) => [table, await rows(table, tenantId)]),
                ),
            );
        },
    };
}

/** The id of the booking of `version`, seeded for `tenantId`. */
export const bookingOf = (version, tenantId = TENANT) => `booking-${tenantId}-${version.id}`;

/** The day of a moment as a row holds it. */
export const day = (stored) => stored?.slice(0, 'YYYY-MM-DD'.length) ?? null;

/** The charges of `TENANT`, each as `[source, net, from, until]`. */
export async function charged({ rows }) {
    const entries = await rows('subscriber_ledger_entries', TENANT);
    return entries.map((entry) => [
        entry.source,
        entry.amountNet,
        day(entry.periodStart),
        day(entry.periodEnd),
    ]);
}

/** The contracts of `TENANT` in force on some day, each with the versions its lines name, and their prices. */
export async function contractsOf({ rows }) {
    const lines = await rows('contract_line_items', TENANT);
    const contracts = await rows('subscription_contracts', TENANT);
    return contracts
        .filter(({ effectiveFrom, effectiveUntil }) => effectiveUntil !== effectiveFrom)
        .map(({ id, status, effectiveFrom, effectiveUntil }) => ({
            id,
            status,
            from: day(effectiveFrom),
            until: day(effectiveUntil),
            names: lines
                .filter((line) => line.contractId === id)
                .map((line) => [line.sourceVersionId, line.priceNet])
                .sort(),
        }));
}

/**
 * Runs `first` until it is stopped at its write to `table`, inside its
 * transaction, starts `second`, and lets `first` go on once `second` is seen
 * waiting for it. Both have ended when this answers, or throws: a transaction
 * left open would hold up the next test's empty database.
 */
export async function secondWaitsForFirst({ watch }, table, first, second) {
    const gate = await watch.gate(table);
    const earlier = followed(first());
    let later;
    try {
        await watch.untilWaiting(1, `the first call at ${table}`, [earlier]);
        later = followed(second());
        await watch.untilWaiting(2, 'the second call at the subscription', [earlier, later]);
    } finally {
        await gate.open();
        await earlier.outcome;
        await later?.outcome;
    }
    return { earlier, later };
}

const REFUSES_EVERY_ROW = 'refuses_every_row';

/**
 * Runs `work` while the database refuses every row written to `table`, but those
 * `unless` holds for, handing it the name of what refuses them.
 */
export async function withEveryRowRefused({ pool }, table, work, unless = 'false') {
    // Not checked against the rows that stand, so only what is written from now on fails.
    await pool.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT ${REFUSES_EVERY_ROW} CHECK (${unless}) NOT VALID`,
    );
    try {
        return await work(REFUSES_EVERY_ROW);
    } finally {
        await pool.query(`ALTER TABLE "${table}" DROP CONSTRAINT ${REFUSES_EVERY_ROW}`);
    }
}

const REFUSES_THE_COMMIT = 'refuses_the_commit';

/**
 * Runs `work` while the database refuses to commit any transaction that
 * changed a row of `table`, a subscription unless named: every write in it goes
 * through, and what refuses it is asked only as it commits. A write made beside
 * that transaction stands.
 */
export async function withEveryCommitRefused({ pool }, work, table = 'subscriptions') {
    await pool.query(
        `CREATE FUNCTION ${REFUSES_THE_COMMIT}() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION '${REFUSES_THE_COMMIT}'; END $$`,
    );
    await pool.query(
        `CREATE CONSTRAINT TRIGGER ${REFUSES_THE_COMMIT} AFTER UPDATE ON "${table}"
         DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${REFUSES_THE_COMMIT}()`,
    );
    try {
        return await work();
    } finally {
        await pool.query(`DROP FUNCTION ${REFUSES_THE_COMMIT} CASCADE`);
    }
}
