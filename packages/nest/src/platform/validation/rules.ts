// The configuration rules `SaaSiCatModule.forRoot` holds its options to,
// written as data rather than as fifteen `if`/`throw` pairs.
//
// Two things follow from the shape that did not follow from the code.
//
// An integrator gets ALL of them at once. As a sequence of throws, the first
// missing binding ends the boot; you fix it, boot again, and the next one ends
// it. Five missing adapters cost five boots and five readings of a stack
// trace. As a table they are one list, and the list is the shape of the work
// left to do.
//
// And each rule can say where it is documented. A message that ends in a link
// is the difference between "adminResources is enabled, but
// persistence.adminResources is missing" — true, and no help if you do not
// already know what a persistence bundle is — and a sentence with somewhere to
// go next.
//
// A rule is deliberately allowed to be silent: `when` decides whether it has
// anything to say about this configuration at all, so "not enabled" and
// "enabled and satisfied" never look alike.

import {
    assertPersistenceCapabilities,
    installationIdentifierProblem,
    type PlanCatalog,
    type SaaSiCatPersistenceAdapter,
} from '@saasicat/core';

import {
    dbCatalogLeftovers,
    dbCatalogNamesAFile,
    dbCatalogNamesAPath,
    type SaaSiCatAdapters,
    type SaaSiCatModuleOptions,
} from '../module-options.js';
import {
    everyMovedNoticeOption,
    movedNoticeOptionsIn,
    noticesNotWired,
} from '../../billing/notice-sender.js';
import {
    declaresAnotherDeliverer,
    exportDeliveredByNobody,
    exportNotWired,
} from '../../billing/tenant-export-option.js';
import { installationNotNamed } from '../../billing/deletion/installation-mark-option.js';
import {
    erasersRefused,
    isListedInPlace,
    keepReportNotWired,
    tenantErasersProblem,
    type TenantErasersProblem,
} from '../../billing/deletion/tenant-deletion-option.js';
import { resolveBundleRepository } from '../compose/bundle-repository-source.js';
import { partsOfPaymentLinks } from '../compose/invoice-documents.js';
import { servesTenantAccess } from '../compose/tenant-access.js';

/** Everything a rule may look at: the options as given, the adapters as resolved. */
export interface PlatformConfiguration {
    readonly options: SaaSiCatModuleOptions;
    /** After the bundle slices and the explicit entries have been merged. */
    readonly adapters: SaaSiCatAdapters;
    /**
     * The catalogue as resolved before the database is asked: `planCatalog`
     * as given, or the file `dbCatalog` names, loaded. Absent where nothing
     * usable was configured — which is for the rules to say.
     */
    readonly catalog?: PlanCatalog;
    /**
     * Why the file `dbCatalog` named did not load, where it did not.
     *
     * A finding rather than a throw from inside the loader: the platform is
     * the caller on this path, so an unreadable file would otherwise end the
     * boot before any other rule had spoken.
     */
    readonly catalogFailure?: Error;
}

export interface PlatformRule {
    /** Stable id — `<area>.<what-it-requires>`. Appears in the boot error. */
    readonly id: string;
    /** Whether this rule has anything to say about this configuration. */
    readonly when: (c: PlatformConfiguration) => boolean;
    /** True when the configuration satisfies it. */
    readonly assert: (c: PlatformConfiguration) => boolean;
    /**
     * What is wrong and what to do about it.
     *
     * A function only where it has to be: several of these name which of a set
     * is missing, and "adapters are missing: subscriptionRepository,
     * transactionRunner" is worth more than "adapters are missing". The rest
     * are the same sentence every time, and a closure that ignores its argument
     * is one more thing a reader has to check for.
     */
    readonly message: string | ((c: PlatformConfiguration) => string);
    /**
     * Where the option is documented.
     *
     * Derived from the id rather than written beside it — see `docsUrlFor`.
     */
    readonly docs: string;
    /**
     * The typed error this rule threw before the table existed, when it has
     * one.
     *
     * Used only when this rule is the ONLY violation — and that is not a
     * compromise, it is the exact set of cases where the typed error was ever
     * observable. A configuration with two problems used to throw whichever
     * check ran first and stop, so nothing could catch the second one by type
     * either. Where a consumer could see `PersistenceCapabilityError`, it still
     * sees it; where it could not, it now gets the full list instead of one
     * arbitrary problem.
     */
    readonly error?: (c: PlatformConfiguration) => Error;
}

const DOCS_BASE = 'https://github.com/uelker70/saasicat/blob/main/docs/reference/options.md';

/**
 * GitHub's heading slug for `text`: lowercased, punctuation dropped, spaces
 * hyphenated.
 *
 * Written out because the anchor has to match a heading nobody types — the
 * page is generated. `tests/options-reference-is-generated.test.js` asserts
 * every rule's anchor is a heading in the file, so a wrong slug fails the build
 * rather than producing a link that lands at the top of the page.
 */
export const headingSlug = (text: string): string =>
    text
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9 -]/g, '')
        .replace(/ /g, '-');

/**
 * The documentation link for a rule.
 *
 * Derived from the id, so the two cannot disagree. They did, on the first
 * attempt: eleven hand-written anchors against headings the generator names
 * after the ids, and every one of them landed at the top of the page.
 */
export const docsUrlFor = (id: string): string => `${DOCS_BASE}#${headingSlug(id)}`;

/**
 * The option object of a `false | true | Options` slot, or `undefined`.
 *
 * Every feature slot on `SaaSiCatModuleOptions` spells "on" three ways —
 * absent, a boolean, or an object — and only the object carries settings. Four
 * rules had to unpack that, so it is unpacked once.
 */
function optionsOf<T extends object>(slot: false | true | T | undefined): T | undefined {
    return typeof slot === 'object' ? slot : undefined;
}

/** What `tenantBilling.subscriptionEnds.export` was given, as it was given. */
const declaredExport = (c: PlatformConfiguration): unknown =>
    optionsOf(c.options.tenantBilling)?.subscriptionEnds?.export;

/** What `tenantBilling.subscriptionEnds.deletion` was given, as it was given. */
const declaredDeletion = (c: PlatformConfiguration) =>
    optionsOf(c.options.tenantBilling)?.subscriptionEnds?.deletion;

/**
 * What is wrong with the erasers as given: all of it where they are listed in
 * place, and only whether there are any where a factory builds them, which
 * `TenantDeletionService` checks once it has.
 */
function erasersProblemOf(erasers: unknown): TenantErasersProblem | null {
    if (erasers === undefined || erasers === null) return { kind: 'missing' };
    return isListedInPlace(erasers) ? tenantErasersProblem(erasers) : null;
}

/** The persistence bundle, or `undefined` when the app binds ports one by one. */
const bundle = (c: PlatformConfiguration): SaaSiCatPersistenceAdapter | undefined =>
    c.options.persistence;

/**
 * Whether the full entitlement stack has to be wired.
 *
 * Not only `entitlement: true`: tenant billing and subscription bundles both
 * resolve entitlements, so enabling either one requires the same repositories.
 */
export const requiresFullEntitlement = (c: PlatformConfiguration): boolean =>
    Boolean(c.options.entitlement || c.options.tenantBilling || c.options.subscriptionBundles);

/** Whether anything can answer "which plan is this tenant on?". */
export const resolvesPlans = (c: PlatformConfiguration): boolean =>
    Boolean(
        c.adapters.planResolver ||
        c.options.defaultPlanId ||
        (c.options.tenantBilling && c.adapters.subscriptionRepository),
    );

/** An option below tenant billing, as the application writes it. */
const tenantBillingOption = (path: string): string => `\`tenantBilling.${path}\``;

/** The notice options tenant billing is still given where they moved from, as refusals. */
const movedNoticeOptions = (c: PlatformConfiguration): string[] =>
    movedNoticeOptionsIn(optionsOf(c.options.tenantBilling) ?? {}, tenantBillingOption);

/** Names the entries of `required` that are absent, in declaration order. */
function absent<T extends Record<string, unknown>>(required: T): string[] {
    return Object.keys(required).filter((key) => !required[key]);
}

const list = (names: string[]): string => names.join(', ');

/** The catalogue a rule may look at, on either path. */
const catalogOf = (c: PlatformConfiguration): PlanCatalog | undefined =>
    c.catalog ?? c.options.planCatalog;

/** The rules, without the field every one of them derives from its own id. */
type RuleSpec = Omit<PlatformRule, 'docs'>;

const RULE_SPECS: readonly RuleSpec[] = [
    {
        id: 'core.adapters-bound',
        when: () => true,
        assert: (c) => absent(coreAdapters(c)).length === 0,
        message: (c) =>
            `the core adapters are missing: ${list(absent(coreAdapters(c)))}. ` +
            'Bind them through `persistence: prismaPersistence({ client })` or one by one ' +
            'through `adapters`.',
    },
    {
        id: 'core.secret-sealer-bound',
        when: () => true,
        assert: (c) => Boolean(c.adapters.secretSealer),
        message:
            "no secret sealer is bound, and a SuperAdmin's TOTP secret would be stored as it " +
            'is. Bind `adapters.secretSealer: aesGcmSecretSealer(<32-byte key, base64>)` with ' +
            'a key from your configuration, or `storeSecretsInPlainText()` if plain text is ' +
            'what you mean.',
    },
    {
        id: 'catalog.identity-or-sink',
        when: (c) => !c.options.planCatalog,
        assert: (c) => Boolean(c.adapters.planCatalogReadSink && c.options.dbCatalog),
        message:
            'no plan catalogue is reachable. Either set `planCatalog` (the quickstart YAML ' +
            'path) or, for DB hydration, BOTH a `planCatalogReadSink` (via `adapters` or ' +
            "`persistence`) AND `dbCatalog` ({ path: 'config/saas.yaml' }, the file the " +
            'settings are read from). Without the file the app boots with a silently empty ' +
            'catalogue and no settings.',
    },
    {
        id: 'catalog.db-catalog-names-the-file',
        when: (c) => c.options.dbCatalog !== undefined,
        assert: (c) => dbCatalogNamesAFile(c.options.dbCatalog),
        message: (c) => {
            // Two ways to fail it, told apart because the fix differs: no path at
            // all is the old shape whole; a path with a value beside it is an
            // upgrade that stopped halfway, and the value is the one thing to name.
            const given = c.options.dbCatalog;
            const leftovers = dbCatalogNamesAPath(given) ? dbCatalogLeftovers(given) : [];
            if (leftovers.length > 0) {
                return (
                    `\`dbCatalog\` names the file and nothing else, and this one still carries ${list(leftovers)}. ` +
                    'Delete that here; the platform reads the settings from the file it names, and a ' +
                    'value left beside the path would be ignored while looking like the one that ' +
                    'runs. See docs/guides/upgrade-to-1.0.md.'
                );
            }
            return (
                "`dbCatalog` names the file: `dbCatalog: { path: 'config/saas.yaml' }`. It used to " +
                'take `app`, `currency`, `vatRate` and `tenantBilling` as values, and that was a ' +
                'second place a setting could live. Delete the values here; the platform reads ' +
                'them from the file it names — the same one they were forwarded from. See ' +
                'docs/guides/upgrade-to-1.0.md.'
            );
        },
    },
    {
        id: 'catalog.db-catalog-file-loads',
        // Only where a file was named at all. On the quickstart path the
        // consumer calls the loader themselves, and their own stack says where.
        when: (c) => c.options.dbCatalog !== undefined,
        assert: (c) => c.catalogFailure === undefined,
        message: (c) => {
            // The loader's own text names the absolute path, and for a schema
            // failure the field. What it cannot say is which option named the
            // file, or that a relative path was resolved against the directory
            // the process was started in — which is the whole difference
            // between this path and the quickstart one, where the consumer
            // wrote the call and the stack points at their own file.
            const given = c.options.dbCatalog;
            const named = dbCatalogNamesAPath(given) ? given.path : 'config/saas.yaml';
            const why = c.catalogFailure ? `: ${c.catalogFailure.message}` : '';
            return (
                `\`dbCatalog\` names '${named}' and the file did not load${why}. ` +
                'A relative path is resolved against the directory the process was started ' +
                'in, not against the file the option is written in. See ' +
                'docs/guides/wire-the-backend.md.'
            );
        },
    },
    {
        id: 'catalog.app-is-named',
        // Only where a catalogue is reachable at all — otherwise
        // `catalog.identity-or-sink` is the finding, and reporting both would
        // name the same omission twice.
        when: (c) => catalogOf(c) !== undefined,
        assert: (c) => Boolean(catalogOf(c)?.app?.name?.trim()),
        message:
            'the catalogue names no application. `app.name` is the one place an installation ' +
            'names itself — it is the manifest display name, the login-page brand and the ' +
            'discovery snapshot key — so an absent one is not a default to fill in: the app ' +
            'would boot identified by an empty string. Set `app: { name: … }` in ' +
            'config/saas.yaml.',
    },
    {
        id: 'catalog.requires-persistence',
        when: (c) => Boolean(c.options.catalog),
        assert: (c) => Boolean(bundle(c)?.catalog),
        message:
            'catalog is enabled, but `persistence.catalog` is missing. Use a complete ' +
            'persistence bundle, or wire `CatalogModule` directly.',
    },
    {
        id: 'admin-resources.requires-persistence',
        when: (c) => {
            if (!c.options.adminResources) return false;
            // An app that passes its own `resources` implementation has said it
            // does not want the bundle's.
            return !optionsOf(c.options.adminResources)?.resources;
        },
        assert: (c) => Boolean(bundle(c)?.adminResources),
        message: (c) =>
            optionsOf(c.options.adminResources)?.includeController === false
                ? 'adminResources is enabled without its controller, but neither ' +
                  '`adminResources.resources` nor `persistence.adminResources` is given. The ' +
                  'billing pages find a tenant through an AdminTenantLookupPort: pass one with ' +
                  '`getTenantDetail(slug)` and `findTenantsByIds(ids)` as `adminResources.resources`.'
                : 'adminResources is enabled, but `persistence.adminResources` is missing. Use a ' +
                  'complete persistence bundle, or pass your own `adminResources.resources`.',
    },
    {
        id: 'promo-codes.requires-persistence-and-transactions',
        when: (c) => Boolean(c.options.promoCodes),
        assert: (c) => Boolean(bundle(c)?.promo && c.adapters.transactionRunner),
        message: (c) =>
            'promoCodes requires `persistence.promo` and a transactionRunner; missing: ' +
            `${list(
                absent({
                    'persistence.promo': bundle(c)?.promo,
                    transactionRunner: c.adapters.transactionRunner,
                }),
            )}. Redeeming a code writes two rows and must not half-apply.`,
    },
    {
        id: 'setup.requires-provisioning-port',
        when: (c) => Boolean(c.options.setup),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.setup)?.provisioningPort ??
                bundle(c)?.core.superAdminProvisioning,
            ),
        message:
            'setup is enabled, but no provisioningPort is available. Set ' +
            '`setup.provisioningPort` or use a bundle providing ' +
            '`persistence.core.superAdminProvisioning`.',
    },
    {
        id: 'admin-stats.requires-audit-stats-port',
        when: (c) => Boolean(c.options.adminStats),
        assert: (c) =>
            Boolean(optionsOf(c.options.adminStats)?.auditStatsPort ?? bundle(c)?.core.auditStats),
        message:
            'adminStats is enabled, but no auditStatsPort is available. Set ' +
            '`adminStats.auditStatsPort` or use a bundle providing ' +
            '`persistence.core.auditStats`.',
    },
    {
        id: 'maintenance.requires-windows-port',
        when: (c) => Boolean(c.options.maintenance),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.maintenance)?.windows ?? bundle(c)?.core.maintenanceWindows,
            ),
        message:
            'maintenance is enabled, but there is nowhere to keep the windows. Set ' +
            '`maintenance.windows` or use a bundle providing ' +
            '`persistence.core.maintenanceWindows` — both shipped adapters do.',
    },
    {
        id: 'tenant-access.requires-holds-port',
        when: (c) => servesTenantAccess(c.options),
        assert: (c) => Boolean(bundle(c)?.core?.tenantAccessHolds),
        message:
            'tenantBilling or adminResources is on, but there is nowhere to keep the reasons a ' +
            'tenant is held back (SC-ADM-062): a state that is not recorded cannot be enforced, ' +
            'and a suspension has nowhere to go. Use a ' +
            'bundle providing `persistence.core.tenantAccessHolds` — both shipped adapters do, ' +
            'from the `TenantAccessHold` model of `@saasicat/spec`.',
    },
    {
        id: 'subscription-ends.requires-store',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.tenantBilling)?.subscriptionEnds?.store ??
                bundle(c)?.core?.subscriptionEnds,
            ),
        message:
            'tenantBilling is on, but there is nowhere to keep the end of each subscription ' +
            '(SC-CANC-027): a deletion day that is not recorded cannot be told or kept. Set ' +
            '`tenantBilling.subscriptionEnds.store` or use a bundle providing ' +
            '`persistence.core.subscriptionEnds` — both shipped adapters do, from the ' +
            '`SubscriptionEnd` model of `@saasicat/spec`.',
    },
    {
        id: 'subscription-ends.requires-export',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(optionsOf(c.options.tenantBilling)?.subscriptionEnds?.export),
        message: exportNotWired('`tenantBilling.subscriptionEnds.export`'),
    },
    {
        id: 'subscription-ends.export-delivered-by-the-application',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => !declaresAnotherDeliverer(declaredExport(c)),
        // The reference page asks with nothing configured, and reads the
        // sentence for a declaration naming the platform.
        message: (c) => {
            const declared = declaredExport(c);
            return exportDeliveredByNobody(
                '`tenantBilling.subscriptionEnds.export`',
                declaresAnotherDeliverer(declared) ? declared : { deliveredBy: 'platform' },
            );
        },
    },
    {
        id: 'subscription-ends.requires-installation',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => installationIdentifierProblem(declaredDeletion(c)?.installation) === null,
        // The reference page asks with nothing configured, and reads the
        // sentence for an identifier that is missing.
        message: (c) =>
            installationNotNamed(
                '`tenantBilling.subscriptionEnds.deletion.installation`',
                installationIdentifierProblem(declaredDeletion(c)?.installation) ?? 'missing',
            ),
    },
    {
        id: 'subscription-ends.requires-installation-marks',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(declaredDeletion(c)?.marks ?? bundle(c)?.core?.installationMark),
        message:
            'tenantBilling is on, but there is nowhere to read the mark of the installation ' +
            'from (SC-PRIV-021): a tenant is deleted only from a database marked as this ' +
            "installation's own, and a brake that cannot be read cannot hold. Set " +
            '`tenantBilling.subscriptionEnds.deletion.marks` or use a bundle providing ' +
            '`persistence.core.installationMark` — both shipped adapters do, from the ' +
            '`InstallationMark` model of `@saasicat/spec`.',
    },
    {
        id: 'subscription-ends.requires-erasers',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => erasersProblemOf(declaredDeletion(c)?.erasers) === null,
        // The reference page asks with nothing configured, and reads the
        // sentence for erasers that are missing.
        message: (c) =>
            erasersRefused(
                '`tenantBilling.subscriptionEnds.deletion.erasers`',
                erasersProblemOf(declaredDeletion(c)?.erasers) ?? { kind: 'missing' },
            ),
    },
    {
        id: 'subscription-ends.requires-keep-report',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(declaredDeletion(c)?.keep),
        message: keepReportNotWired('`tenantBilling.subscriptionEnds.deletion.keep`'),
    },
    {
        id: 'subscription-ends.requires-tenant-deletions',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(declaredDeletion(c)?.records ?? bundle(c)?.core?.tenantDeletions),
        message:
            'tenantBilling is on, but there is nowhere to record the deletion of a tenant ' +
            '(SC-PRIV-029): a deletion that is not recorded cannot be proved. Set ' +
            '`tenantBilling.subscriptionEnds.deletion.records` or use a bundle providing ' +
            '`persistence.core.tenantDeletions` — both shipped adapters do, from the ' +
            '`SubscriberTenantDeletion` models of `@saasicat/spec`.',
    },
    {
        id: 'subscription-ends.requires-subscriber-shrinks',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(declaredDeletion(c)?.shrinks ?? bundle(c)?.core?.subscriberShrinks),
        message:
            'tenantBilling is on, but there is nowhere to record the reduction of a subscriber ' +
            'to what its documents need: a subscriber with whom nothing is left loses its ' +
            'contact data and payment methods, and a reduction that is not recorded would ' +
            'delete its customer at the gateway from two runs at once. Set ' +
            '`tenantBilling.subscriptionEnds.deletion.shrinks` or use a bundle providing ' +
            '`persistence.core.subscriberShrinks` — both shipped adapters do, from the ' +
            '`SubscriberShrink` model of `@saasicat/spec`, together with `SubscriptionNotice`.',
    },
    {
        id: 'subscription-ends.requires-subscribers',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) =>
            Boolean(
                declaredDeletion(c)?.subscribers ??
                optionsOf(c.options.subscriptionContract)?.subscriberRepository ??
                bundle(c)?.entitlement?.subscriberRepository,
            ),
        message:
            'tenantBilling is on, but there is nowhere to find the subscriber the deletion of a ' +
            'tenant is recorded with (SC-PRIV-029): the record outlives the tenant as the ' +
            "subscriber's invoices do. Set `tenantBilling.subscriptionEnds.deletion.subscribers` " +
            'or use a bundle providing `persistence.entitlement.subscriberRepository` — both ' +
            'shipped adapters do, from the `Subscriber` model of `@saasicat/spec`.',
    },
    {
        id: 'subscription-notices.requires-port',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => Boolean(optionsOf(c.options.tenantBilling)?.notices?.port),
        message: noticesNotWired('`tenantBilling.notices.port`'),
    },
    {
        id: 'subscription-notices.no-moved-options',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) => movedNoticeOptions(c).length === 0,
        // Every one where none is given: what the reference page lists.
        message: (c) =>
            (movedNoticeOptions(c).length > 0
                ? movedNoticeOptions(c)
                : everyMovedNoticeOption(tenantBillingOption)
            ).join(' '),
    },
    {
        id: 'subscription-notices.requires-record',
        when: (c) => Boolean(c.options.tenantBilling),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.tenantBilling)?.notices?.record ??
                bundle(c)?.tenantBilling?.subscriptionNotices,
            ),
        message:
            'tenantBilling is on, but there is nowhere to record the notices sent to a tenant ' +
            '(SC-SUB-023): a notice that is not recorded is sent again by every run. Set ' +
            '`tenantBilling.notices.record` or use a bundle providing ' +
            '`persistence.tenantBilling.subscriptionNotices` — both shipped adapters do, from the ' +
            '`SubscriptionNotice` model of `@saasicat/spec`, unless `notAdopted` leaves it out.',
    },
    {
        id: 'subscriber-joins.requires-join-repository',
        when: (c) => c.options.subscriberJoins === true,
        assert: (c) =>
            Boolean(
                bundle(c)?.entitlement?.subscriberJoinRepository &&
                bundle(c)?.entitlement?.subscriberRepository,
            ),
        message:
            'subscriberJoins is on, but there is nowhere to join subscribers. Use a bundle providing ' +
            '`persistence.entitlement.subscriberJoinRepository` and `subscriberRepository` — both ' +
            'shipped adapters do, unless `notAdopted` leaves `SubscriberJoin` out.',
    },
    {
        id: 'subscription-contract.requires-repository',
        when: (c) => Boolean(c.options.subscriptionContract),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.subscriptionContract)?.subscriptionContractRepository ??
                bundle(c)?.entitlement?.subscriptionContractRepository,
            ),
        message:
            'subscriptionContract is enabled, but no repository is available. Set ' +
            '`subscriptionContract.subscriptionContractRepository` or use a compatible ' +
            'persistence bundle.',
    },
    {
        id: 'subscription-contract.requires-subscriber-repository',
        when: (c) => Boolean(c.options.subscriptionContract),
        assert: (c) =>
            Boolean(
                optionsOf(c.options.subscriptionContract)?.subscriberRepository ??
                bundle(c)?.entitlement?.subscriberRepository,
            ),
        message:
            'subscriptionContract is enabled, but no subscriber repository is available: every ' +
            'contract names the subscriber it is concluded with. Set ' +
            '`subscriptionContract.subscriberRepository` or use a persistence bundle providing ' +
            '`persistence.entitlement.subscriberRepository`.',
    },
    {
        id: 'payments.requires-persistence',
        when: (c) => Boolean(c.options.payments),
        assert: (c) => absent(paymentStores(c)).length === 0,
        message: (c) =>
            'payments is enabled, but these adapters are missing: ' +
            `${list(absent(paymentStores(c)))}. A gateway event is claimed and its effect written on ` +
            'one transaction, so all of them come from one persistence bundle.',
    },
    {
        id: 'payments.requires-accounts-in-the-file',
        when: (c) => Boolean(c.options.payments) && catalogOf(c) !== undefined,
        assert: (c) => Boolean(catalogOf(c)?.payments),
        message:
            'payments is enabled, and config/saas.yaml has no `payments` block naming the gateway ' +
            'accounts the bound gateways belong to.',
    },
    {
        id: 'payments.requires-what-a-payment-link-needs',
        when: (c) => Boolean(catalogOf(c)?.payments?.invoicePaymentLink),
        assert: (c) => absent(partsOfPaymentLinks(c.options)).length === 0,
        message: (c) =>
            'config/saas.yaml#payments.invoicePaymentLink says where a payment link leads, and ' +
            'what sends and serves the links is not wired: ' +
            `${list(absent(partsOfPaymentLinks(c.options)))}. Wire it, or take the block out of the ` +
            'file: the operator would be offered no link, and nothing would say why.',
    },
    {
        id: 'tax.adapter-bound-as-the-file-names',
        when: (c) => Boolean(catalogOf(c)?.tax || c.options.tax),
        assert: (c) =>
            catalogOf(c)?.tax?.adapter !== undefined &&
            catalogOf(c)?.tax?.adapter === c.options.tax?.adapter.adapterName,
        message: (c) =>
            `config/saas.yaml#tax names the tax adapter ${catalogOf(c)?.tax?.adapter ?? '(none)'}, ` +
            `and \`tax.adapter\` binds ${c.options.tax?.adapter.adapterName ?? '(none)'}. Bind the ` +
            'factory of the adapter the file names — `tax: { adapter: germanTaxAdapterFactory() }` ' +
            'for `@saasicat/tax-de` — or name the bound one in the file.',
    },
    {
        id: 'tax.rate-has-one-source',
        when: (c) => Boolean(catalogOf(c)?.tax),
        assert: (c) => optionsOf(c.options.catalog)?.publicMarketingCatalog?.vatRate === undefined,
        message:
            'config/saas.yaml names a tax adapter, and `catalog.publicMarketingCatalog.vatRate` ' +
            'names a rate beside it. The adapter is the one source of every rate, the pricing ' +
            "page's too: delete `vatRate` there.",
    },
    {
        id: 'catalog.public-catalogue-names-a-rate',
        when: (c) =>
            Boolean(optionsOf(c.options.catalog)?.publicMarketingCatalog) &&
            catalogOf(c) !== undefined &&
            !catalogOf(c)?.tax,
        assert: (c) => optionsOf(c.options.catalog)?.publicMarketingCatalog?.vatRate !== undefined,
        message:
            'the public marketing catalogue is mounted without `vatRate`, and config/saas.yaml ' +
            'names no tax adapter to take it from. Pass the rate the pricing page shows.',
    },
    {
        id: 'promo-codes.public-preview-requires-first-time-check',
        when: (c) => {
            const config = optionsOf(c.options.promoCodes);
            // `true` and `undefined` do not reach here: the option object is
            // where a public controller is asked for, and where the check that
            // makes it useful would be passed.
            return config !== undefined && config.includePublicController !== false;
        },
        assert: (c) => Boolean(optionsOf(c.options.promoCodes)?.firstTimeCustomerCheck),
        message:
            'the public promo preview is mounted but has no `firstTimeCustomerCheck`, so every ' +
            'first-time-only code would preview as unavailable. Pass one, or set ' +
            '`promoCodes.includePublicController: false`.',
    },
    {
        id: 'tenant-billing.requires-ports',
        when: (c) => Boolean(c.options.tenantBilling) && !bundle(c)?.tenantBilling,
        assert: (c) => absent(tenantBillingPorts(c)).length === 0,
        message: (c) =>
            'tenantBilling is enabled without a `persistence.tenantBilling` slice, and these ' +
            `adapters are missing: ${list(absent(tenantBillingPorts(c)))}.`,
    },
    {
        id: 'tenant-billing.requires-bundle-catalogue',
        when: (c) =>
            Boolean(c.options.tenantBilling) &&
            Boolean(bundle(c)?.entitlement?.subscriptionBundleRepository),
        assert: (c) => Boolean(resolveBundleRepository(bundle(c))),
        message:
            'tenantBilling reads the add-on bookings of the persistence bundle, but the bundle ' +
            'has no bundle repository. A plan change asks of every add-on still booked whether ' +
            'it can run on the target plan, and that needs the add-on versions the bookings ' +
            'name. Give the bundle a `catalog.bundleRepository`.',
    },
    {
        id: 'subscription-bundles.requires-tenant-billing',
        when: (c) => Boolean(c.options.subscriptionBundles),
        assert: (c) => Boolean(c.options.tenantBilling),
        message:
            'subscriptionBundles requires tenantBilling, so the two share authentication and ' +
            'subscription usage rather than resolving them twice.',
    },
    {
        id: 'subscription-bundles.requires-repositories',
        when: (c) => Boolean(c.options.subscriptionBundles),
        assert: (c) => absent(bundleRepositories(c)).length === 0,
        message: (c) =>
            'subscriptionBundles is enabled, but these persistence adapters are missing: ' +
            `${list(absent(bundleRepositories(c)))}.`,
    },
    {
        id: 'entitlement.requires-adapters',
        when: requiresFullEntitlement,
        assert: (c) => absent(entitlementAdapters(c)).length === 0,
        message: (c) =>
            'entitlement active or required by the standard stack, but adapters are missing: ' +
            `${list(absent(entitlementAdapters(c)))}.`,
    },
    {
        id: 'entitlement.requires-transactional-persistence',
        when: (c) => requiresFullEntitlement(c) && Boolean(bundle(c)),
        assert: (c) => absent(entitlementCapabilities(c)).length === 0,
        message: (c) =>
            'the entitlement stack needs a store that can do ' +
            `${list(absent(entitlementCapabilities(c)))}, and the persistence bundle declares ` +
            'it cannot. `enforceLimit()` reads a counter and writes it back; without a ' +
            'transaction and a row lock two concurrent requests both pass the limit.' +
            (c.options.tenantBilling
                ? ' A change of plan or plan version and the activation at onboarding are ' +
                  "written under a lock on the tenant's subscription; without it a change " +
                  'can be written beside an add-on booked meanwhile that its plan holds.'
                : '') +
            (c.options.subscriptionBundles
                ? ' An add-on booking is written under the same lock, which the conclusion ' +
                  'of a checkout offer takes before it reads the add-ons running; without ' +
                  'it a booking can land beside a contract that does not name it.'
                : ''),
        // `PersistenceCapabilityError` carries `code:
        // 'PERSISTENCE_CAPABILITY_MISSING'`, which is a machine-readable part
        // of the published contract rather than prose. Raising it through the
        // shared helper keeps the class, the code and the wording identical to
        // what a consumer catches today.
        error: (c) => {
            assertPersistenceCapabilities(
                bundle(c)!.capabilities,
                { transactions: true, pessimisticLocking: true },
                'SaaSiCatModule entitlement (transactional enforceLimit)',
            );
            // Unreachable: `assert` returned false, so the call above throws.
            throw new Error('persistence capabilities check did not fail as expected');
        },
    },
    {
        id: 'tenant-manifest.requires-plan-resolution',
        when: (c) => Boolean(c.options.tenantManifest),
        assert: resolvesPlans,
        message:
            'tenantManifest is enabled but nothing can resolve a tenant to a plan, so it could ' +
            'not filter features. Set `defaultPlanId`, `adapters.planResolver`, or enable ' +
            '`tenantBilling`.',
    },
];

export const PLATFORM_RULES: readonly PlatformRule[] = RULE_SPECS.map((spec) => ({
    ...spec,
    docs: docsUrlFor(spec.id),
}));

// The per-rule detail sets. Separate functions because each is read twice —
// once to decide whether the rule holds, once to name what is missing — and a
// rule whose message re-derives its own condition is a rule that can disagree
// with itself.

const coreAdapters = (c: PlatformConfiguration) => ({
    mfa: c.adapters.mfa,
    audit: c.adapters.audit,
    rlsBypass: c.adapters.rlsBypass,
});

const tenantBillingPorts = (c: PlatformConfiguration) => {
    const config = optionsOf(c.options.tenantBilling);
    return {
        subscriptionUsagePort: config?.subscriptionUsagePort,
        subscriptionWritePort: config?.subscriptionWritePort,
    };
};

const paymentStores = (c: PlatformConfiguration) => ({
    paymentEventLog: bundle(c)?.payments?.paymentEventLog,
    subscriberPaymentMethodRepository: bundle(c)?.payments?.subscriberPaymentMethodRepository,
    subscriberRepository: bundle(c)?.entitlement?.subscriberRepository,
    transactionRunner: c.adapters.transactionRunner,
});

const bundleRepositories = (c: PlatformConfiguration) => ({
    subscriptionBundleRepository: bundle(c)?.entitlement?.subscriptionBundleRepository,
    bundleRepository: resolveBundleRepository(bundle(c)),
});

const entitlementAdapters = (c: PlatformConfiguration) => ({
    subscriptionRepository: c.adapters.subscriptionRepository,
    planVersionRepository: c.adapters.planVersionRepository,
    transactionRunner: c.adapters.transactionRunner,
});

const entitlementCapabilities = (c: PlatformConfiguration) => ({
    transactions: bundle(c)?.capabilities.transactions,
    'pessimistic locking': bundle(c)?.capabilities.pessimisticLocking,
});
