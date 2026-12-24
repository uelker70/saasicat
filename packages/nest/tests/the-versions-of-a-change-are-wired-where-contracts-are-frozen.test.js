// The contract of a plan change is composed from the plan version the change is
// about to bind, so an installation that freezes contracts has to be able to
// read plan versions. What `SaaSiCatModule.forRoot` finds of a plan repository,
// and the start it refuses without one:
//
// | contracts frozen | `catalog` option | plan repository                | the start |
// | ---------------- | ---------------- | ------------------------------ | --------- |
// | yes              | off              | the bundle's                   | starts    |
// | yes              | on               | the bundle's, by the catalogue | starts    |
// | yes              | off              | `tenantBilling.planRepository` | starts    |
// | yes              | off              | none                           | refused   |
// | yes              | off              | one without either read        | refused   |
// | no               | off              | none                           | starts    |

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import { PLAN_REPOSITORY_TOKEN } from '../dist/catalog/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { bootable, withoutPaymentLinks } from './helpers/operator-routes.js';
import { planVersionReads } from './helpers/subscription-fixtures.js';

/**
 * The platform with every port answering, its bundle's plan repository
 * `inTheBundle` and the one tenant billing names `named`; without the
 * `catalog` option unless `catalogue`, freezing contracts where `freezes`.
 */
function options({ inTheBundle, named, catalogue = false, freezes = true }) {
    const { catalog, tenantBilling, ...rest } = withoutPaymentLinks(bootable());
    const { planRepository: _bundles, ...others } = rest.persistence.catalog;
    // The version notices read plan versions of their own, and a charge journal
    // and the invoices over it need the contracts.
    const { contractFreeze, chargeJournal, versionNotices: _off, ...billing } = tenantBilling;
    const { invoicing, ...planCatalog } = rest.planCatalog;
    return {
        ...rest,
        planCatalog: { ...planCatalog, ...(freezes && { invoicing }) },
        ...(catalogue && { catalog }),
        persistence: {
            ...rest.persistence,
            catalog: { ...others, ...(inTheBundle && { planRepository: inTheBundle }) },
        },
        tenantBilling: {
            ...billing,
            ...(freezes && { contractFreeze, chargeJournal }),
            ...(named && { planRepository: named }),
        },
    };
}

const compiled = (given) =>
    Test.createTestingModule({ imports: [SaaSiCatModule.forRoot(options(given))] }).compile();

/** The plan repository in scope. */
const repositoryOf = (moduleRef) => moduleRef.get(PLAN_REPOSITORY_TOKEN, { strict: false });

// @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
describe('an installation that freezes contracts', () => {
    test('without the `catalog` option reads the plan versions of its persistence bundle', async () => {
        const inTheBundle = planVersionReads();
        assert.equal(repositoryOf(await compiled({ inTheBundle })), inTheBundle);
    });

    test('reads those of the repository tenant billing names, before the bundle’s', async () => {
        const named = planVersionReads();
        const moduleRef = await compiled({ inTheBundle: planVersionReads(), named });
        assert.equal(repositoryOf(moduleRef), named);
    });

    test('with it starts on what the catalogue exports', async () => {
        const inTheBundle = bootable().persistence.catalog.planRepository;
        await compiled({ inTheBundle, catalogue: true });
    });

    const { findVersionById, findActivePlanVersion } = planVersionReads();
    for (const [what, inTheBundle, says] of [
        ['with no plan repository', undefined, /no PlanRepository is in scope/],
        [
            'with one that finds no version by its id',
            { findActivePlanVersion },
            /the PlanRepository in scope has no `findVersionById`\./,
        ],
        [
            'with one that finds no version on sale',
            { findVersionById },
            /the PlanRepository in scope has no `findActivePlanVersion`\./,
        ],
        [
            'with one that finds neither',
            {},
            /the PlanRepository in scope has no `findVersionById` and no `findActivePlanVersion`\./,
        ],
    ]) {
        test(`${what} does not start, and is told what to wire`, async () => {
            await assert.rejects(compiled({ inTheBundle }), (error) => {
                assert.match(error.message, /^TenantBillingModule: `contractFreeze` needs/);
                assert.match(error.message, says);
                assert.match(error.message, /Pass `planRepository` with `findVersionById` and/);
                assert.match(error.message, /`persistence\.catalog\.planRepository`/);
                return true;
            });
        });
    }
});

describe('an installation that freezes no contracts', () => {
    test('starts without a plan repository, and is given none', async () => {
        const moduleRef = await compiled({ freezes: false });
        assert.throws(() => repositoryOf(moduleRef), { name: 'Error' });
    });
});
