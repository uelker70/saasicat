// Two repositories an operator's catalogue is written through, against
// PostgreSQL: the import of a plan version, which supersedes one version and
// writes the next, and the promotions, whose value is JSON a price is worked
// out from.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops and recreates the `public` schema.

import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { promotionOnPrice } from '@saasicat/core';

import { PrismaPlanCatalogImportSink, PrismaPromotionRepository } from '../../dist/index.js';
import { assertAnImportedVersionIsWrittenWhole } from '../../../nest/tests/helpers/an-imported-version-is-written-whole.js';
import { generatedPrismaClient, rebuildFromReferenceSchema } from './database.js';

const PrismaClient = generatedPrismaClient();
const prisma = new PrismaClient();

before(() => rebuildFromReferenceSchema(prisma));
after(() => prisma.$disconnect());
beforeEach(async () => {
    await prisma.promotion.deleteMany();
    await prisma.planVersion.deleteMany();
});

// @requirement SC-PLAN-033 — An imported version takes the place of the one on sale whole, or not at all
describe('the import of a plan version', () => {
    test('supersedes the version on sale and writes the next, or does neither', () =>
        assertAnImportedVersionIsWrittenWhole(new PrismaPlanCatalogImportSink(prisma), () =>
            prisma.planVersion.findMany({ orderBy: { version: 'asc' } }),
        ));
});

const promotions = new PrismaPromotionRepository(prisma);

const WINTER = {
    internalLabel: 'Winter',
    type: 'percent',
    value: 20,
    appliesTo: ['STANDARD'],
    validFrom: '2026-12-01',
    validTo: '2026-12-31',
};
const ON_A_DAY_OF_IT = new Date('2026-12-15T12:00:00.000Z');

/** The promotion a monthly price of 49 for `STANDARD` carries that day, as a checkout offer reads it. */
async function onThePrice() {
    return promotionOnPrice(
        await promotions.list(),
        'STANDARD',
        'de',
        'monthly',
        49,
        ON_A_DAY_OF_IT,
    );
}

describe('a promotion in the database', () => {
    for (const [type, value, discounted] of [
        ['percent', 20, 39.2],
        ['amount', 15, 34],
        ['intro', { price: 9, months: 3 }, 9],
        ['freeMonths', 2, 0],
    ]) {
        // @requirement SC-MKT-026 — A promotion is saved only with a value its type can take
        test(`of type ${type} is read with the value it was written with`, async () => {
            const { id } = await promotions.create({ ...WINTER, type, value });

            assert.deepEqual((await promotions.findById(id)).value, value);
            assert.equal((await onThePrice()).result.discounted, discounted);
        });
    }

    test('is read with its defaults, and with every field a change sets', async () => {
        const created = await promotions.create(WINTER);
        assert.deepEqual(
            [created.targetType, created.billingCycle, created.onlyLocales, created.validTo],
            ['PLAN', 'both', null, '2026-12-31'],
        );

        const change = {
            internalLabel: 'Spring',
            type: 'intro',
            value: { price: 5, months: 2 },
            appliesTo: ['PRO'],
            targetType: 'BUNDLE',
            billingCycle: 'yearly',
            validFrom: '2027-03-01',
            validTo: '2027-03-31',
            priority: 7,
            onlyLocales: ['de'],
            requiresCoupon: true,
            codes: ['SPRING'],
            color: '#111111',
            i18n: { de: { badge: 'Neu' } },
        };
        const { id, createdAt, updatedAt, ...changed } = await promotions.update(
            created.id,
            change,
        );
        assert.deepEqual(changed, change);
        assert.equal(id, created.id);
        assert.equal(createdAt, created.createdAt);
        assert.ok(updatedAt >= created.updatedAt);
    });

    test('loses its restriction to languages together with the rest of the change', async () => {
        const { id } = await promotions.create({ ...WINTER, onlyLocales: ['en'] });

        const freed = await promotions.update(id, { onlyLocales: null, internalLabel: 'All' });
        assert.deepEqual([freed.onlyLocales, freed.internalLabel], [null, 'All']);

        await promotions.update(id, { onlyLocales: ['en'] });
        // A priority no integer column holds: the second write fails.
        await assert.rejects(promotions.update(id, { onlyLocales: null, priority: 2 ** 40 }));
        assert.deepEqual((await promotions.findById(id)).onlyLocales, ['en']);
    });

    // @requirement SC-MKT-041 — A promotion whose stored value is damaged applies to nothing and stops nothing else
    test('with a damaged value is listed as damaged, hides no other, and is corrected or deleted', async () => {
        const damaged = await promotions.create({ ...WINTER, priority: 9 });
        await promotions.create({ ...WINTER, internalLabel: 'Whole', value: 10 });
        for (const stored of ['"20"', '{"price":9,"months":3}', 'null', '[20]', '0']) {
            await prisma.$executeRaw`
                UPDATE promotions SET value = ${stored}::jsonb WHERE id = ${damaged.id}`;

            assert.equal((await promotions.findById(damaged.id)).value, null, stored);
            assert.equal((await promotions.list()).length, 2, stored);
            assert.equal((await onThePrice()).promotion.internalLabel, 'Whole', stored);
        }

        assert.equal((await promotions.update(damaged.id, { value: 30 })).value, 30);
        assert.equal((await onThePrice()).promotion.id, damaged.id);
        await promotions.delete(damaged.id);
        assert.equal(await promotions.findById(damaged.id), null);
    });
});
