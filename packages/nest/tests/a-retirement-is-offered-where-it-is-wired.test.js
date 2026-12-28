// Where an installation offers its operator to retire a plan version: the
// routes exist where announcements can be kept, and the capability that tells
// the administration to show the action is set only where the operator's terms
// are confirmed to allow it as well — elsewhere the route refuses with a code.
// And an installation whose terms are confirmed, but which has nowhere to keep
// an announcement, does not start.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import {
    BUNDLE_VERSION_RETIREMENT_CAPABILITY,
    VERSION_RETIREMENT_CAPABILITY,
} from '@saasicat/core';

import { AdminManifestService } from '../dist/admin/index.js';
import {
    AddOnsBesideAChangeService,
    BundleRetirementMoveService,
    BundleRetirementReminderService,
    BundleRetirementSwitchService,
    BundleVersionRetirementService,
    ContractsUnderRetirementService,
    PendingPlanMaterializationService,
    PlanChangePreviewService,
    RetirementMoveService,
    RetirementReminderService,
    RetirementSwitchService,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    VersionRetirementService,
} from '../dist/billing/index.js';
import { BundlesService, PlanVersionsService } from '../dist/catalog/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import {
    SignedInGuard,
    bootable,
    controllersIn,
    everythingOnOptions,
    handlersOf,
} from './helpers/operator-routes.js';

const ROUTES = [
    'GET admin/catalog/plan-versions/:id/retirement',
    'POST admin/catalog/plan-versions/:id/retirement',
    'GET admin/catalog/version-retirements',
];

/** The full installation, changed where `change` says. */
function installation(change = (options) => options) {
    return change(everythingOnOptions());
}

const withoutNotices = (options) => {
    const { versionNotices: _, ...tenantBilling } = options.tenantBilling;
    return { ...options, tenantBilling };
};
const bundleWithoutRetirements = (options) => {
    const { versionRetirements: _, ...tenantBilling } = options.persistence.tenantBilling;
    return { ...options, persistence: { ...options.persistence, tenantBilling } };
};
const catalogWithoutOperatorRoutes = (options) => ({
    ...options,
    catalog: { ...options.catalog, adminControllers: false },
});
const termsConfirmed = (options) => ({
    ...options,
    planCatalog: {
        ...options.planCatalog,
        tenantBilling: {
            ...options.planCatalog.tenantBilling,
            orderlyRetirement: { termsConfirmed: true },
        },
    },
});

async function started(options) {
    const root = SaaSiCatModule.forRoot(bootable(options));
    const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
    const manifest = await moduleRef.get(AdminManifestService).getManifest();
    const routes = controllersIn(root)
        .flatMap(handlersOf)
        .map(({ route }) => route)
        .filter((route) => ROUTES.includes(route));
    return { moduleRef, manifest, routes };
}

// @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
describe('retiring a version is offered', () => {
    test('where announcements are kept and the terms are confirmed: routes and capability', async () => {
        const { moduleRef, manifest, routes } = await started(installation(termsConfirmed));

        assert.deepEqual(routes, ROUTES);
        assert.equal(manifest.capabilities[VERSION_RETIREMENT_CAPABILITY], true);
        assert.ok(moduleRef.get(VersionRetirementService, { strict: false }));
        assert.ok(
            manifest.audit.actions.some((action) => action.key === 'PLAN_VERSION_RETIRE'),
            'and the audit log names what it records',
        );
        await moduleRef.close();
    });

    test('while the terms are not confirmed: the routes, but no capability', async () => {
        const { moduleRef, manifest, routes } = await started(installation());

        assert.deepEqual(routes, ROUTES);
        assert.equal(manifest.capabilities[VERSION_RETIREMENT_CAPABILITY], undefined);
        await moduleRef.close();
    });

    // Unconfirmed, because confirmed terms with nowhere to keep an announcement
    // refuse the start — a case of its own below.
    for (const [without, change] of [
        ['version notices', withoutNotices],
        ['a place to keep announcements', bundleWithoutRetirements],
    ]) {
        test(`not without ${without}: neither the routes nor the capability`, async () => {
            const { moduleRef, manifest, routes } = await started(installation(change));

            assert.deepEqual(routes, []);
            assert.equal(manifest.capabilities[VERSION_RETIREMENT_CAPABILITY], undefined);
            await moduleRef.close();
        });
    }

    test("not without the catalogue's operator routes, terms confirmed or not", async () => {
        const { moduleRef, manifest, routes } = await started(
            installation((options) => termsConfirmed(catalogWithoutOperatorRoutes(options))),
        );

        assert.deepEqual(routes, []);
        assert.equal(manifest.capabilities[VERSION_RETIREMENT_CAPABILITY], undefined);
        await moduleRef.close();
    });
});

describe('where retiring is wired, it also takes effect', () => {
    // @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
    test('the run that moves subscriptions at their date, and the switch, are there', async () => {
        const { moduleRef, manifest } = await started(installation(termsConfirmed));

        assert.ok(moduleRef.get(RetirementMoveService, { strict: false }));
        assert.ok(moduleRef.get(RetirementSwitchService, { strict: false }));
        const actions = manifest.audit.actions.map((action) => action.key);
        assert.ok(actions.includes('PLAN_VERSION_RETIREMENT_MOVE'), 'the audit log names the move');
        assert.ok(
            actions.includes('PLAN_VERSION_RETIREMENT_MOVE_FAILED'),
            'and a move that could not be made',
        );
        await moduleRef.close();
    });

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    test('the add-on routes make what is due on the plan by the same runs', async () => {
        const options = installation(termsConfirmed);
        const pendingPlanQueryPort = { findDuePendingPlanChanges: async () => [] };
        const root = SaaSiCatModule.forRoot(
            bootable({
                ...options,
                // The routes resolve the same guards tenant billing does.
                subscriptionBundles: { extraProviders: [SignedInGuard] },
                tenantBilling: { ...options.tenantBilling, pendingPlanQueryPort },
            }),
        );
        const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
        const { controller } = controllersIn(root)
            .flatMap(handlersOf)
            .find(({ route }) => route === 'POST billing/subscription-bundles');
        const { dueMoves, dueChanges } = moduleRef.get(controller, { strict: false });

        assert.ok(dueMoves);
        assert.equal(dueMoves, moduleRef.get(RetirementMoveService, { strict: false }));
        assert.ok(dueChanges);
        assert.equal(
            dueChanges,
            moduleRef.get(PendingPlanMaterializationService, { strict: false }),
        );
        await moduleRef.close();
    });

    // @requirement SC-SUB-034 — Where staying put costs something, a subscription is reminded once
    test('the run that reminds subscriptions before their date is there', async () => {
        const { moduleRef } = await started(installation(termsConfirmed));

        assert.ok(moduleRef.get(RetirementReminderService, { strict: false }));
        await moduleRef.close();
    });

    // @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
    test('what announces and reminds asks who has a contract, over the contracts the platform writes', async () => {
        const { moduleRef } = await started(installation(termsConfirmed));
        const underContract = moduleRef.get(ContractsUnderRetirementService, { strict: false });

        for (const asking of [
            VersionRetirementService,
            BundleVersionRetirementService,
            RetirementReminderService,
            BundleRetirementReminderService,
        ]) {
            assert.equal(
                moduleRef.get(asking, { strict: false }).underContract,
                underContract,
                asking.name,
            );
        }
        underContract.contracts.list = async () => [];
        const withoutContract = await underContract.runningWithoutOne(new Date(), ['t1']);
        assert.equal(withoutContract('t1', { status: 'ACTIVE' }), true);
        await moduleRef.close();
    });

    // @requirement SC-PLAN-029 — A version subscriptions still move onto cannot end before they have
    test('the catalogue asks tenant billing before it ends a version, and nothing without it', async () => {
        const wired = await started(installation(termsConfirmed));
        const unwired = await started(installation(withoutNotices));

        assert.equal(
            wired.moduleRef.get(PlanVersionsService, { strict: false }).endingCheck,
            wired.moduleRef.get(VersionRetirementService, { strict: false }),
        );
        assert.equal(
            unwired.moduleRef.get(PlanVersionsService, { strict: false }).endingCheck,
            null,
        );
        await wired.moduleRef.close();
        await unwired.moduleRef.close();
    });
});

// @requirement SC-SUB-025 — A version is retired only off sale, and only where the operator's terms allow it
describe('terms confirmed to allow a retirement', () => {
    test('with nowhere to keep one, the installation does not start, naming the setting', async () => {
        await assert.rejects(
            () =>
                started(
                    installation((options) => termsConfirmed(bundleWithoutRetirements(options))),
                ),
            /orderlyRetirement\.termsConfirmed/,
        );
    });

    test('with a place to keep it, it starts', async () => {
        const { moduleRef } = await started(installation(termsConfirmed));
        await moduleRef.close();
    });

    test('unconfirmed, it starts without one too', async () => {
        const { moduleRef } = await started(installation(bundleWithoutRetirements));
        await moduleRef.close();
    });
});

const ADD_ON_ROUTES = [
    'GET admin/catalog/bundle-versions/:id/retirement',
    'POST admin/catalog/bundle-versions/:id/retirement',
    'GET admin/catalog/bundle-version-retirements',
];

const bundleWithoutAddOnRetirements = (options) => {
    const { bundleVersionRetirements: _, ...tenantBilling } = options.persistence.tenantBilling;
    return { ...options, persistence: { ...options.persistence, tenantBilling } };
};
const bundleWithoutBookings = (options) => {
    const { subscriptionBundleRepository: _, ...entitlement } = options.persistence.entitlement;
    return { ...options, persistence: { ...options.persistence, entitlement } };
};

/** The add-on routes an installation mounts, and what its manifest says. */
async function addOnsStarted(options) {
    const root = SaaSiCatModule.forRoot(bootable(options));
    const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
    const manifest = await moduleRef.get(AdminManifestService).getManifest();
    const routes = controllersIn(root)
        .flatMap(handlersOf)
        .map(({ route }) => route)
        .filter((route) => ADD_ON_ROUTES.includes(route));
    return { moduleRef, manifest, routes };
}

// @requirement SC-BUN-038 — An add-on version is retired only off sale, onto a version of the same add-on on sale
describe('retiring an add-on version is offered', () => {
    test('where add-on announcements are kept and the terms are confirmed: routes and capability', async () => {
        const { moduleRef, manifest, routes } = await addOnsStarted(installation(termsConfirmed));

        assert.deepEqual(routes, ADD_ON_ROUTES);
        assert.equal(manifest.capabilities[BUNDLE_VERSION_RETIREMENT_CAPABILITY], true);
        assert.ok(moduleRef.get(BundleVersionRetirementService, { strict: false }));
        assert.ok(
            manifest.audit.actions.some((action) => action.key === 'BUNDLE_VERSION_RETIRE'),
            'and the audit log names what it records',
        );
        await moduleRef.close();
    });

    test('while the terms are not confirmed: the routes, but no capability', async () => {
        const { moduleRef, manifest, routes } = await addOnsStarted(installation());

        assert.deepEqual(routes, ADD_ON_ROUTES);
        assert.equal(manifest.capabilities[BUNDLE_VERSION_RETIREMENT_CAPABILITY], undefined);
        await moduleRef.close();
    });

    for (const [without, change] of [
        ['a place to keep add-on announcements', bundleWithoutAddOnRetirements],
        ['bookings to reach', bundleWithoutBookings],
    ]) {
        test(`not without ${without}, while plan versions still are`, async () => {
            const { moduleRef, manifest, routes } = await addOnsStarted(
                installation((options) => termsConfirmed(change(options))),
            );

            assert.deepEqual(routes, []);
            assert.equal(manifest.capabilities[BUNDLE_VERSION_RETIREMENT_CAPABILITY], undefined);
            assert.equal(manifest.capabilities[VERSION_RETIREMENT_CAPABILITY], true);
            await moduleRef.close();
        });
    }
});

// @requirement SC-BUN-080 — A booking continues on the replacement at the date it was told
// @requirement SC-BUN-051 — A retirement keeps its promise, and the add-on stays until its bookings have moved
describe('where add-on versions are retired, they also take effect', () => {
    test('the run that moves bookings at their date is there, and the catalogue asks before it deletes an add-on', async () => {
        const wired = await addOnsStarted(installation(termsConfirmed));
        const unwired = await addOnsStarted(
            installation((options) => termsConfirmed(bundleWithoutAddOnRetirements(options))),
        );

        assert.ok(wired.moduleRef.get(BundleRetirementMoveService, { strict: false }));
        assert.equal(
            wired.moduleRef.get(BundlesService, { strict: false }).deletionCheck,
            wired.moduleRef.get(BundleVersionRetirementService, { strict: false }),
        );
        assert.equal(unwired.moduleRef.get(BundlesService, { strict: false }).deletionCheck, null);
        assert.ok(
            ['BUNDLE_VERSION_RETIREMENT_MOVE', 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED'].every(
                (key) => wired.manifest.audit.actions.some((action) => action.key === key),
            ),
            'and the audit log names what the move records',
        );
        await wired.moduleRef.close();
        await unwired.moduleRef.close();
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('the early switch names a plan that holds the replacement by the name the catalogue gives it', async () => {
        const wired = await addOnsStarted(installation(termsConfirmed));

        const { catalogs } = wired.moduleRef.get(BundleRetirementSwitchService, { strict: false });

        assert.ok(catalogs, 'the early switch reads the plan catalogue');
        assert.equal(typeof catalogs.current, 'function');
        await wired.moduleRef.close();
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('the retirement reads the plan version a change binds, to ask whether it holds the replacement', async () => {
        const wired = await addOnsStarted(installation(termsConfirmed));

        const { plans, catalogs } = wired.moduleRef.get(BundleVersionRetirementService, {
            strict: false,
        });

        assert.equal(typeof plans?.findVersionById, 'function', 'the plan versions');
        assert.equal(typeof catalogs?.current, 'function', 'the plan catalogue');
        await wired.moduleRef.close();
    });
});

// @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
describe('where add-on versions are retired, every plan change asks about the replacements', () => {
    /** A booking of the subscription told that version bv-1 continues on bv-2. */
    const TOLD = {
        id: 'notice-1',
        subscriptionId: 'sub-1',
        kind: 'bundle-version-retired',
        subject: 'bv-1',
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
        deliveredAt: new Date('2026-10-01T00:00:00.000Z'),
        delivery: { recipients: ['admin@example.com'], channel: 'email' },
        content: {
            subscriptionBundleId: 'sb-1',
            retired: { bundleVersionId: 'bv-1' },
            replacement: { bundleVersionId: 'bv-2' },
            effectiveAt: '2027-02-01T00:00:00.000Z',
        },
    };
    /** What each way a plan changes is told lies ahead for the bookings of sub-1. */
    async function asking(options) {
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(options))],
        })
            .overrideProvider(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
            .useValue({ listForSubscription: async () => [TOLD] })
            .compile();
        const handed = await Promise.all(
            [
                PlanChangePreviewService,
                VersionRetirementService,
                RetirementSwitchService,
                AddOnsBesideAChangeService,
            ].map((service) => moduleRef.get(service, { strict: false }).addOnsAhead?.of('sub-1')),
        );
        await moduleRef.close();
        return handed;
    }

    test('the tenant’s own change, a plan version’s retirement, the early switch, and what a change ends', async () => {
        const ahead = [
            {
                subscriptionBundleId: 'sb-1',
                retiredBundleVersionId: 'bv-1',
                replacementBundleVersionId: 'bv-2',
                effectiveAt: '2027-02-01T00:00:00.000Z',
            },
        ];

        assert.deepEqual(await asking(installation(termsConfirmed)), [ahead, ahead, ahead, ahead]);
    });

    test('and none of them where add-on retirements are not wired', async () => {
        assert.deepEqual(
            await asking(
                installation((options) => termsConfirmed(bundleWithoutAddOnRetirements(options))),
            ),
            [undefined, undefined, undefined, undefined],
        );
    });
});
