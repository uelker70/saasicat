import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
    PLATFORM_RULES,
    SaaSiCatConfigurationError,
    SaaSiCatModule,
    assertConfiguration,
    findViolations,
} from '../dist/platform/index.js';

// What the rule table is for: an integrator learns everything that is wrong in
// one boot, not one problem per restart.
//
// The old shape was fifteen `if`/`throw` pairs. Five missing bindings cost five
// boots, five stack traces, and no way to know how many were left. Nothing was
// incorrect about it — it just answered a smaller question than the one being
// asked.

const MINIMAL_CATALOG = {
    app: { name: 'TestApp' },
    currency: 'EUR',
    vatRate: 19,
    plans: [],
    features: [],
};

/** A catalogue whose rate comes from a tax adapter rather than from `vatRate`. */
const TAX_CATALOG = {
    app: { name: 'TestApp' },
    currency: 'EUR',
    timeZone: 'Europe/Berlin',
    tax: { adapter: 'test-tax' },
    plans: [],
    features: [],
};

const CORE_ADAPTERS = {
    mfa: { getSecret: async () => null },
    secretSealer: { seal: async (plain) => plain, open: async (sealed) => sealed },
    audit: { record: async () => {} },
    rlsBypass: { run: async (fn) => fn() },
};

/** The error `fn` threw. `assert.throws` returns nothing, so it cannot be used. */
function thrownBy(fn) {
    try {
        fn();
    } catch (err) {
        return err;
    }
    assert.fail('expected a throw, got none');
}

/** A configuration that satisfies every rule, as the starting point to break. */
function sound() {
    return {
        options: { planCatalog: MINIMAL_CATALOG, controller: { guards: [] } },
        adapters: CORE_ADAPTERS,
    };
}

// @requirement SC-CFG-005 — A missing required setting stops the installation, naming the file and the field
// @requirement SC-CFG-006 — A misconfigured installation is told everything that is wrong at once
describe('the rule table', () => {
    test('a sound configuration violates nothing', () => {
        assert.deepEqual(findViolations(sound()), []);
    });

    test('every rule has a distinct id, a message and a docs link', () => {
        const ids = PLATFORM_RULES.map((r) => r.id);
        assert.deepEqual([...new Set(ids)], ids, 'duplicate rule id');
        for (const rule of PLATFORM_RULES) {
            assert.match(rule.id, /^[a-z-]+\.[a-z-]+$/, `${rule.id} is not <area>.<what>`);
            assert.match(rule.docs, /^https:\/\/[^#]+#.+$/, `${rule.id} has no anchored docs link`);
        }
    });

    test('a rule that does not apply stays silent', () => {
        // "Not enabled" and "enabled and satisfied" must not look alike, or the
        // table would report every optional feature nobody switched on.
        const quiet = findViolations(sound());
        assert.equal(quiet.length, 0);
        const applicable = PLATFORM_RULES.filter((r) => r.when(sound()));
        assert.ok(applicable.length > 0, 'no rule applies at all — the probe is wrong');
        assert.ok(
            applicable.length < PLATFORM_RULES.length,
            'every rule applies to a minimal configuration — `when` is not narrowing anything',
        );
    });
});

// @requirement SC-CFG-006 — A misconfigured installation is told everything that is wrong at once
describe('all of them at once', () => {
    test('independent mistakes are reported together', () => {
        const violations = findViolations({
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                // Each of these needs something the configuration does not have.
                catalog: {},
                adminResources: true,
                setup: true,
                subscriptionBundles: true,
            },
            adapters: CORE_ADAPTERS,
        });

        const ids = violations.map((v) => v.id).sort();
        assert.deepEqual(ids, [
            'admin-resources.requires-persistence',
            'catalog.requires-persistence',
            'entitlement.requires-adapters',
            'setup.requires-provisioning-port',
            'subscription-bundles.requires-repositories',
            'subscription-bundles.requires-tenant-billing',
            // The administration suspends tenants, with nowhere to keep it.
            'tenant-access.requires-holds-port',
        ]);
    });

    test('the error names every one of them, numbered, each with its link', () => {
        const broken = {
            options: { planCatalog: MINIMAL_CATALOG, controller: { guards: [] }, catalog: {} },
            adapters: {},
        };
        const error = thrownBy(() => assertConfiguration(broken));

        assert.ok(error instanceof SaaSiCatConfigurationError);
        assert.equal(error.violations.length, 3);
        assert.match(error.message, /3 configuration problems/);
        assert.match(error.message, /1\. \[core\.adapters-bound\]/);
        assert.match(error.message, /2\. \[core\.secret-sealer-bound\]/);
        assert.match(error.message, /3\. \[catalog\.requires-persistence\]/);
        // Three links, one per violation — not one link for the set.
        assert.equal(error.message.match(/→ https:/g).length, 3);
    });

    test('one problem is still phrased as one', () => {
        const error = thrownBy(() =>
            assertConfiguration({
                options: { planCatalog: MINIMAL_CATALOG, controller: { guards: [] } },
                adapters: { secretSealer: CORE_ADAPTERS.secretSealer, audit: {}, rlsBypass: {} },
            }),
        );
        assert.match(error.message, /1 configuration problem:/);
        assert.match(error.message, /core adapters are missing: mfa/);
    });

    test('a message names which of a set is missing, not that some are', () => {
        const [violation] = findViolations({
            options: { planCatalog: MINIMAL_CATALOG, controller: { guards: [] } },
            adapters: { audit: {} },
        });
        assert.match(violation.message, /mfa, rlsBypass/);
    });
});

// @requirement SC-CFG-005 — A missing required setting stops the installation, naming the file and the field
describe('the typed errors that predate the table', () => {
    test('a lone capability failure still raises PersistenceCapabilityError', () => {
        // `code` is machine-readable and published; the table must not turn it
        // into prose. See `PlatformRule.error`.
        const bundle = {
            core: { mfa: {}, audit: {}, rlsBypass: {}, transactionRunner: {} },
            entitlement: { subscriptionRepository: {}, planVersionRepository: {} },
            capabilities: { transactions: true, pessimisticLocking: false },
        };
        const error = thrownBy(() =>
            assertConfiguration({
                options: {
                    planCatalog: MINIMAL_CATALOG,
                    controller: { guards: [] },
                    persistence: bundle,
                    entitlement: {},
                },
                adapters: {
                    ...CORE_ADAPTERS,
                    subscriptionRepository: {},
                    planVersionRepository: {},
                    transactionRunner: {},
                },
            }),
        );
        assert.equal(error.code, 'PERSISTENCE_CAPABILITY_MISSING');
        assert.match(error.message, /pessimisticLocking/);
    });

    test('the same failure alongside another is reported as one of two', () => {
        // The carve-out is "sole violation", and this is the case it excludes:
        // before the table this configuration threw whichever check ran first,
        // so no consumer could have caught the capability error here either.
        const bundle = {
            core: { mfa: {}, audit: {}, rlsBypass: {}, transactionRunner: {} },
            entitlement: { subscriptionRepository: {}, planVersionRepository: {} },
            capabilities: { transactions: true, pessimisticLocking: false },
        };
        const error = thrownBy(() =>
            assertConfiguration({
                options: {
                    planCatalog: MINIMAL_CATALOG,
                    controller: { guards: [] },
                    persistence: bundle,
                    entitlement: {},
                    catalog: {},
                },
                adapters: {
                    ...CORE_ADAPTERS,
                    subscriptionRepository: {},
                    planVersionRepository: {},
                    transactionRunner: {},
                },
            }),
        );
        assert.ok(error instanceof SaaSiCatConfigurationError);
        assert.deepEqual(error.violations.map((v) => v.id).sort(), [
            'catalog.requires-persistence',
            'entitlement.requires-transactional-persistence',
        ]);
    });
});

// @requirement SC-SEC-016 — An administrator's second factor is stored sealed, keyed outside the database
describe('a second factor with nothing to seal it', () => {
    const { mfa, audit, rlsBypass } = CORE_ADAPTERS;
    const unsealed = { mfa, audit, rlsBypass };

    test('is a finding of its own, naming both ways to bind one', () => {
        const violations = findViolations({
            options: { planCatalog: MINIMAL_CATALOG, controller: { guards: [] } },
            adapters: unsealed,
        });

        assert.deepEqual(
            violations.map((v) => v.id),
            ['core.secret-sealer-bound'],
        );
        assert.match(violations[0].message, /aesGcmSecretSealer/);
        assert.match(violations[0].message, /storeSecretsInPlainText/);
    });

    test('stops the boot', () => {
        const error = thrownBy(() =>
            SaaSiCatModule.forRoot({
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                adapters: unsealed,
            }),
        );
        assert.match(error.message, /\[core\.secret-sealer-bound\]/);
    });
});

// @requirement SC-CFG-010 — An installation that declares a protection and enforces nothing does not start
describe('forRoot runs the table', () => {
    test('the same configuration fails through the module', () => {
        // The rules are only worth anything where they are actually consulted.
        const error = thrownBy(() =>
            SaaSiCatModule.forRoot({
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                adapters: CORE_ADAPTERS,
                catalog: {},
                adminResources: true,
            }),
        );
        // The catalogue and the administration need persistence, and the
        // administration's suspensions need a place to be kept.
        assert.match(error.message, /3 configuration problems/);
    });

    test('tenantManifest without plan resolution fails before anything is assembled', () => {
        // It used to be checked at the very end of `forRoot`, after twelve
        // modules had been constructed. Same verdict, less work, and it is now
        // reported together with whatever else is wrong.
        const error = thrownBy(() =>
            SaaSiCatModule.forRoot({
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                adapters: CORE_ADAPTERS,
                tenantManifest: true,
            }),
        );
        assert.match(error.message, /tenant-manifest\.requires-plan-resolution/);
    });
});

// @requirement SC-CFG-005 — A missing required setting stops the installation, naming the file and the field
describe('every rule can actually fail', () => {
    // A rule nothing can trigger is not a rule, and a table makes that easy to
    // acquire: `when` narrowed a little too far, and the entry sits there
    // looking like enforcement forever. So rather than fifteen hand-written
    // "make this one fail" cases — the same defect one level up — one
    // configuration turns every feature on and binds nothing, and the
    // expectation is derived: whatever `when` admits must also fail here.

    /** Everything enabled, nothing bound. */
    const EVERYTHING_ON = {
        options: {
            controller: { guards: [] },
            catalog: {},
            tenantBilling: { versionNotices: {} },
            subscriptionBundles: {},
            payments: {},
            adminResources: true,
            promoCodes: {},
            setup: true,
            adminStats: {},
            subscriptionContract: true,
            tenantManifest: true,
            entitlement: {},
            maintenance: true,
            subscriberJoins: true,
        },
        adapters: {},
    };

    /**
     * Probes, not per-rule expectations.
     *
     * One configuration cannot fail every rule, because some rules fail on an
     * option being ABSENT — `subscriptionBundles` without `tenantBilling` is
     * satisfied by the first probe precisely because it turns both on. So the
     * claim is "each rule fails in at least one of these", and what is derived
     * is which rule that turns out to be.
     */
    const PROBES = [
        EVERYTHING_ON,
        // Bundles without the billing they share auth and usage with.
        {
            options: { controller: { guards: [] }, subscriptionBundles: true },
            adapters: CORE_ADAPTERS,
        },
        // A bundle that says it cannot do what the entitlement stack needs.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                entitlement: {},
                persistence: {
                    core: {},
                    entitlement: {},
                    capabilities: { transactions: false, pessimisticLocking: false },
                },
            },
            adapters: CORE_ADAPTERS,
        },
        // Gateways bound for accounts the file does not name.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                payments: { gateways: {} },
            },
            adapters: CORE_ADAPTERS,
        },
        // A catalogue that names no application.
        {
            options: {
                planCatalog: { currency: 'EUR', vatRate: 19, plans: [] },
                controller: { guards: [] },
            },
            adapters: CORE_ADAPTERS,
        },
        // A dbCatalog that still carries the values instead of naming the file.
        {
            options: {
                dbCatalog: { app: { name: 'Typed' }, currency: 'EUR', vatRate: 19 },
                controller: { guards: [] },
            },
            adapters: { ...CORE_ADAPTERS, planCatalogReadSink: {} },
        },
        // A dbCatalog naming a file the platform could not read.
        {
            options: { dbCatalog: { path: 'config/saas.yaml' }, controller: { guards: [] } },
            adapters: { ...CORE_ADAPTERS, planCatalogReadSink: {} },
            catalogFailure: new Error("ENOENT: no such file or directory, open '/app/saas.yaml'"),
        },
        // A file naming a tax adapter the application binds no factory for.
        {
            options: {
                planCatalog: { ...TAX_CATALOG },
                controller: { guards: [] },
            },
            adapters: CORE_ADAPTERS,
        },
        // A tax adapter, and a pricing-page rate passed beside it.
        {
            options: {
                planCatalog: { ...TAX_CATALOG },
                controller: { guards: [] },
                tax: { adapter: { adapterName: 'test-tax', create: () => ({}) } },
                catalog: { publicMarketingCatalog: { guards: [], currency: 'EUR', vatRate: 19 } },
            },
            adapters: CORE_ADAPTERS,
        },
        // A pricing page with no rate, and no tax adapter to take one from.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                catalog: { publicMarketingCatalog: { guards: [], currency: 'EUR' } },
            },
            adapters: CORE_ADAPTERS,
        },
        // Tenant billing over add-on bookings, with no add-on versions to read them by.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                tenantBilling: {},
                persistence: {
                    capabilities: { transactions: true, pessimisticLocking: true },
                    entitlement: { subscriptionBundleRepository: {} },
                },
            },
            adapters: CORE_ADAPTERS,
        },
        // Notice options given where tenant billing no longer reads them.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                tenantBilling: {
                    versionNotices: { port: {}, notices: {} },
                    chargeJournal: { invoices: { notices: {} } },
                },
            },
            adapters: CORE_ADAPTERS,
        },
        // Where a payment link leads, with nothing that mails or serves one.
        {
            options: {
                planCatalog: {
                    ...MINIMAL_CATALOG,
                    payments: { accounts: {}, invoicePaymentLink: {} },
                },
                controller: { guards: [] },
            },
            adapters: CORE_ADAPTERS,
        },
        // A declaration of who delivers the tenant's export naming anybody but the application.
        {
            options: {
                planCatalog: MINIMAL_CATALOG,
                controller: { guards: [] },
                tenantBilling: { subscriptionEnds: { export: { deliveredBy: 'app' } } },
            },
            adapters: CORE_ADAPTERS,
        },
    ];

    test('every rule fails in at least one probe', () => {
        const reported = new Set(PROBES.flatMap((p) => findViolations(p).map((v) => v.id)));
        const unreachable = PLATFORM_RULES.map((r) => r.id).filter((id) => !reported.has(id));
        assert.deepEqual(
            unreachable,
            [],
            'a rule no configuration can trigger is enforcement in name only',
        );
    });

    /** A rule's message, whichever of the two forms it carries. */
    const messageOf = (rule, c) =>
        typeof rule.message === 'string' ? rule.message : rule.message(c);

    for (const rule of PLATFORM_RULES) {
        test(`${rule.id} renders a message a reader can act on`, () => {
            const message = messageOf(rule, EVERYTHING_ON);
            assert.ok(message.length > 40, `${rule.id}: "${message}" says too little`);
            assert.doesNotMatch(
                message,
                /undefined|\[object Object\]/,
                `${rule.id} interpolated a value it did not have`,
            );
            // Ends in a full stop, so the boot error reads as sentences rather
            // than as fragments glued to a URL.
            assert.match(message.trim(), /\.$/, `${rule.id} does not end in a full stop`);
        });
    }

    test('the capability rule names both capabilities it is missing', () => {
        const [rule] = PLATFORM_RULES.filter(
            (r) => r.id === 'entitlement.requires-transactional-persistence',
        );
        assert.match(messageOf(rule, PROBES[2]), /transactions, pessimistic locking/);
    });

    test('the capability rule names the add-on booking where add-ons are booked, and only there', () => {
        const [rule] = PLATFORM_RULES.filter(
            (r) => r.id === 'entitlement.requires-transactional-persistence',
        );
        const booking = /An add-on booking is written under the same lock/;
        const withAddOns = {
            ...PROBES[2],
            options: { ...PROBES[2].options, subscriptionBundles: true },
        };
        assert.match(messageOf(rule, withAddOns), booking);
        assert.doesNotMatch(messageOf(rule, PROBES[2]), booking);
    });
});

// @requirement SC-COMP-024 — An installation that bills its tenants does not start on a store that cannot lock
describe('an installation with tenant billing, and no add-ons', () => {
    /** Tenant billing — or, `billing: false`, the entitlement stack alone — on a bundle that can do `capabilities`. */
    const billingOn = (capabilities, { billing = true } = {}) => ({
        options: {
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [] },
            ...(billing ? { tenantBilling: {} } : { entitlement: {} }),
            persistence: { core: {}, entitlement: {}, capabilities },
        },
        adapters: CORE_ADAPTERS,
    });
    const [rule] = PLATFORM_RULES.filter(
        (r) => r.id === 'entitlement.requires-transactional-persistence',
    );
    const messageOf = (c) => rule.message(c);
    const planChange = /A change of plan or plan version and the activation at onboarding/;
    const cannotLock = { transactions: true, pessimisticLocking: false };

    test('does not start on a store that cannot lock a row, and says a change of plan is written under the lock', () => {
        const onAStoreThatCannotLock = billingOn(cannotLock);

        assert.ok(
            findViolations(onAStoreThatCannotLock).some((v) => v.id === rule.id),
            'it started',
        );
        assert.match(messageOf(onAStoreThatCannotLock), planChange);
    });

    test('without tenant billing, the refusal says nothing of a change of plan', () => {
        assert.doesNotMatch(messageOf(billingOn(cannotLock, { billing: false })), planChange);
    });
});

// @requirement SC-COMP-024 — An installation that bills its tenants does not start on a store that cannot lock
describe('an installation that books add-ons and enforces no limit itself', () => {
    /** Add-on bookings and the tenant billing they need, on a bundle that can do `capabilities`. */
    const bookingOn = (capabilities) => ({
        options: {
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [] },
            tenantBilling: {},
            subscriptionBundles: {},
            persistence: { core: {}, entitlement: {}, capabilities },
        },
        adapters: CORE_ADAPTERS,
    });
    const refusedAtStart = (c) =>
        findViolations(c).some((v) => v.id === 'entitlement.requires-transactional-persistence');

    test('does not start on a store that cannot lock a row', () => {
        assert.equal(
            refusedAtStart(bookingOn({ transactions: true, pessimisticLocking: false })),
            true,
        );
    });

    test('nor on one that cannot run a transaction', () => {
        assert.equal(
            refusedAtStart(bookingOn({ transactions: false, pessimisticLocking: true })),
            true,
        );
    });

    test('is not refused for its store on one that can do both', () => {
        assert.equal(
            refusedAtStart(bookingOn({ transactions: true, pessimisticLocking: true })),
            false,
        );
    });
});

// @requirement SC-CFG-037 — An installation whose plans live in the database reads its settings from the file
describe('a dbCatalog that still carries the values', () => {
    // The option takes the path of the file now. A block with the values is
    // the shape every consumer had before, and the values in it are the ones
    // an operator believes are running — so it is refused by name rather than
    // read, and refused once: the name it also carries is not a second
    // finding on top.
    const WITH_VALUES = { app: { name: 'Typed' }, currency: 'EUR', vatRate: 19 };
    const SINK = { ...CORE_ADAPTERS, planCatalogReadSink: {} };

    test('is a finding of its own, and the only one', () => {
        const violations = findViolations({
            options: { dbCatalog: WITH_VALUES, controller: { guards: [] } },
            adapters: SINK,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.db-catalog-names-the-file'],
        );
        assert.match(violations[0].message, /dbCatalog: \{ path: 'config\/saas\.yaml' \}/);
    });

    test('a path with a value left beside it is refused too, and the finding names the value', () => {
        const violations = findViolations({
            options: {
                dbCatalog: {
                    path: 'config/saas.yaml',
                    vatRate: 19,
                    marketing: { availableLocales: ['en'] },
                },
                controller: { guards: [] },
            },
            adapters: SINK,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.db-catalog-names-the-file'],
        );
        assert.match(violations[0].message, /still carries vatRate, marketing/);
        assert.doesNotMatch(violations[0].message, /used to take/);
    });

    test('an env beside the path is what the option takes', () => {
        const violations = findViolations({
            options: {
                dbCatalog: { path: 'config/saas.yaml', env: {} },
                controller: { guards: [] },
            },
            adapters: SINK,
            catalog: { schemaVersion: 1, app: { name: 'FromFile' }, currency: 'EUR', vatRate: 19 },
        });
        assert.deepEqual(violations, []);
    });

    test('a blank path is the same omission spelled differently', () => {
        const violations = findViolations({
            options: { dbCatalog: { path: '   ' }, controller: { guards: [] } },
            adapters: SINK,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.db-catalog-names-the-file'],
        );
    });

    test('a path is what the option takes, so the rule has nothing to say', () => {
        const violations = findViolations({
            options: { dbCatalog: { path: 'config/saas.yaml' }, controller: { guards: [] } },
            adapters: SINK,
            catalog: { schemaVersion: 1, app: { name: 'FromFile' }, currency: 'EUR', vatRate: 19 },
        });
        assert.deepEqual(violations, []);
    });
});

// @requirement SC-CFG-006 — A misconfigured installation is told everything that is wrong at once
describe('a dbCatalog whose file did not load', () => {
    // The platform calls the loader on this path, so a throw from inside it
    // would end the boot before any other rule had spoken — and the loader's
    // own text names an absolute path without naming the option that produced
    // it, or the directory the relative one was resolved against.
    const FAILURE = new Error("ENOENT: no such file or directory, open '/app/config/saas.yaml'");
    const NAMES_THE_FILE = { path: 'config/saas.yaml' };
    const SINK = { ...CORE_ADAPTERS, planCatalogReadSink: {} };

    test('is a finding of its own, naming the option, the path and where it was resolved', () => {
        const violations = findViolations({
            options: { dbCatalog: NAMES_THE_FILE, controller: { guards: [] } },
            adapters: SINK,
            catalogFailure: FAILURE,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.db-catalog-file-loads'],
        );
        assert.match(violations[0].message, /`dbCatalog` names 'config\/saas\.yaml'/);
        assert.match(violations[0].message, /ENOENT/);
        assert.match(violations[0].message, /directory the process was started in/);
    });

    test('is reported beside whatever else is wrong, not instead of it', () => {
        const violations = findViolations({
            options: { dbCatalog: NAMES_THE_FILE, controller: { guards: [] }, catalog: {} },
            adapters: CORE_ADAPTERS,
            catalogFailure: FAILURE,
        });
        assert.deepEqual(violations.map((v) => v.id).sort(), [
            'catalog.db-catalog-file-loads',
            'catalog.identity-or-sink',
            'catalog.requires-persistence',
        ]);
    });

    test('says nothing where the file loaded, and nothing on the quickstart path', () => {
        assert.deepEqual(
            findViolations({
                options: { dbCatalog: NAMES_THE_FILE, controller: { guards: [] } },
                adapters: SINK,
                catalog: {
                    schemaVersion: 1,
                    app: { name: 'FromFile' },
                    currency: 'EUR',
                    vatRate: 19,
                },
            }),
            [],
        );
        assert.deepEqual(findViolations(sound()), []);
    });
});

// @requirement SC-SCOPE-003 — An installation that does not name its application does not start
describe('a catalogue that names no application', () => {
    // `app.name` is the one place an installation names itself, and it feeds
    // the manifest display name, the login-page brand and the discovery key.
    // Before this rule an absent one was a silent empty string all the way
    // through — the app booted, and nothing on screen or in the snapshot said
    // the identity was missing.

    const NAMELESS = { schemaVersion: 1, currency: 'EUR', vatRate: 19, plans: [] };

    test('is a violation of its own, named', () => {
        const violations = findViolations({
            options: { planCatalog: NAMELESS, controller: { guards: [] } },
            adapters: CORE_ADAPTERS,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.app-is-named'],
        );
        assert.match(violations[0].message, /app\.name/);
    });

    test('and so is a blank one, which is the same omission spelled differently', () => {
        const violations = findViolations({
            options: {
                planCatalog: { ...NAMELESS, app: { name: '   ' } },
                controller: { guards: [] },
            },
            adapters: CORE_ADAPTERS,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.app-is-named'],
        );
    });

    test('a named one passes', () => {
        const violations = findViolations({
            options: {
                planCatalog: { ...NAMELESS, app: { name: 'MyApp' } },
                controller: { guards: [] },
            },
            adapters: CORE_ADAPTERS,
        });
        assert.deepEqual(violations, []);
    });

    test('the DB-hydration path is held to it too', () => {
        // `forRoot` resolves the catalogue from the file `dbCatalog` names
        // before the rules run; here the resolved catalogue is handed in, so
        // the rule sees what it would see.
        const violations = findViolations({
            options: {
                dbCatalog: { path: 'config/saas.yaml' },
                controller: { guards: [] },
            },
            adapters: { ...CORE_ADAPTERS, planCatalogReadSink: {} },
            catalog: NAMELESS,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.app-is-named'],
        );
    });

    test('and a configuration with no catalogue at all is the other finding, not both', () => {
        // Reporting the missing name as well would name one omission twice.
        const violations = findViolations({
            options: { controller: { guards: [] } },
            adapters: CORE_ADAPTERS,
        });
        assert.deepEqual(
            violations.map((v) => v.id),
            ['catalog.identity-or-sink'],
        );
    });
});

describe('the rules answer the same through CJS', () => {
    // The package ships ESM and CommonJS, and the CJS side is a separately
    // built bundle — the arrangement `cjs-entry-identity.test.js` exists to
    // keep honest. Everything above drives the ESM copy.
    //
    // The rules are pure functions over plain objects, so there is no class
    // identity to lose here; what there is to lose is a build that stops
    // including them, or a table that ends up differently ordered in one
    // output. Both would reach a consumer as "my app booted fine in dev".

    const requireCjs = createRequire(import.meta.url);
    const cjs = requireCjs('../dist/platform/index.cjs');

    const BROKEN = {
        options: {
            controller: { guards: [] },
            catalog: {},
            adminResources: true,
            setup: true,
            subscriptionBundles: true,
        },
        adapters: {},
    };

    test('the same table, in the same order', () => {
        assert.deepEqual(
            cjs.PLATFORM_RULES.map((r) => r.id),
            PLATFORM_RULES.map((r) => r.id),
        );
    });

    test('the same violations, with the same messages and links', () => {
        assert.deepEqual(cjs.findViolations(BROKEN), findViolations(BROKEN));
    });

    test('and the same error when it throws', () => {
        const viaCjs = thrownBy(() => cjs.assertConfiguration(BROKEN));
        const viaEsm = thrownBy(() => assertConfiguration(BROKEN));
        assert.equal(viaCjs.message, viaEsm.message);
        assert.equal(viaCjs.name, viaEsm.name);
    });
});
