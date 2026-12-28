// A plan version and an add-on version name a feature by the key it had when
// they were written. A newer version that names it by the key that replaced it
// takes nothing away: the subscriber is granted the feature by its new name
// either way. So two versions are compared by the names features go by today,
// and what a subscriber reads of them names a rename neither as lost nor as
// gained.
//
// Plan: Standard v1 at 49 a month, its term running to the end of 2026.
// Add-on: Reports v1 at 9.90, its period to 1 November. It is 15 October.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { VersionOfferService, givenPlanCatalogSource } from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import { offering, offerOf, offeredVersion } from './helpers/add-on-offer-fixtures.js';
import { ACTOR, REPLACEMENT, RETIRED, retiring } from './helpers/add-on-retirement-fixtures.js';
import { discoveryWhere, namesUntilReplaced, namesWhere } from './helpers/features-of-the-code.js';
import {
    NOW,
    PERIOD_END,
    V2,
    repositoryWith,
    subscription,
    version,
} from './helpers/version-offers.js';

const RENAMED = { NEW: 'OLD' };
const RENAMED_TWICE = { MID: 'OLD', NEW: 'MID' };

/** The changes `said` names, a feature by its key. */
const changesIn = (said) =>
    said.changes.map(({ field, oldValue, newValue }) =>
        field.startsWith('features.') ? [field, ...oldValue, ...newValue] : field,
    );
/** What an offer says of the two versions: how it is judged, what it changes, and what each holds. */
const readOf = (offer) => [
    offer.class,
    changesIn(offer),
    offer.bound.features,
    offer.offered.features,
];

/** The offer of `live` to a subscription on v1, which holds `features`, where `replacing` were replaced. */
const planOffer = (features, live, replacing) =>
    new VersionOfferService(
        { findForTenant: async () => subscription() },
        repositoryWith([version({ features })], V2(live)),
        ...Array(6).fill(null),
        namesWhere(replacing),
    ).offerFor('t1', NOW);

/** The offer of `live` to a booking of v1, which holds `features`, where `replacing` were replaced. */
const addOnOffer = (features, live, replacing) =>
    offerOf(
        offering({
            versions: [{ ...RETIRED, features }, offeredVersion(live)],
            names: namesWhere(replacing),
        }),
    );

const ENDS = { plan: PERIOD_END, 'add-on': new Date('2026-11-01T00:00:00.000Z') };

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
for (const [kind, offer] of [
    ['plan', planOffer],
    ['add-on', addOnOffer],
]) {
    describe(`a newer ${kind} version that names a feature by the key that replaced it`, () => {
        test('at the same price is no offer, over a chain of replacements too', async () => {
            assert.equal(await offer(['OLD', 'A'], { features: ['NEW', 'A'] }, RENAMED), null);
            assert.equal(await offer(['OLD'], { features: ['NEW'] }, RENAMED_TWICE), null);
        });

        test('and brings another, dearer, is more for more: taken at once, and only what is new is named', async () => {
            const live = { features: ['NEW', 'X'], monthlyNet: '52.00' };

            const made = await offer(['OLD'], live, RENAMED);

            assert.deepEqual(readOf(made), [
                'more-for-more',
                [['features.added', 'X'], 'monthlyNet'],
                ['NEW'],
                ['NEW', 'X'],
            ]);
            assert.equal(made.takesEffectAt, NOW.toISOString());
        });

        test('and drops another takes that one away, and waits for the end of the term', async () => {
            const made = await offer(['OLD', 'A'], { features: ['NEW'] }, RENAMED);

            assert.deepEqual(readOf(made), [
                'takes-something-away',
                [['features.removed', 'A']],
                ['NEW', 'A'],
                ['NEW'],
            ]);
            assert.equal(made.takesEffectAt, ENDS[kind].toISOString());
        });

        test('takes it away where nothing was replaced', async () => {
            const made = await offer(['OLD'], { features: ['NEW'] }, {});

            assert.equal(made.class, 'takes-something-away');
            assert.deepEqual(changesIn(made), [
                ['features.removed', 'OLD'],
                ['features.added', 'NEW'],
            ]);
        });
    });
}

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
test('a subscriber left on the version that names the feature by its old key is granted it by the new one', async () => {
    const bound = version({ features: ['OLD'] });
    const entitlements = new EntitlementService(
        givenPlanCatalogSource({ plans: [{ id: 'STANDARD', features: [], quotas: {} }] }),
        { findByTenantId: async () => ({ ...subscription(), planVersion: bound }) },
        { findActive: async () => bound },
        ...Array(5).fill(null),
        discoveryWhere(RENAMED),
    );

    const { features } = await entitlements.computeLimits('t1', NOW);

    assert.ok(features.has('NEW'));
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
test('the retirement of an add-on version whose replacement renames a feature names the price alone', async () => {
    const retired = { ...RETIRED, features: ['OLD'] };
    const replacement = { ...REPLACEMENT, features: ['NEW'] };
    const { service, port } = retiring({
        versions: [retired, replacement],
        names: namesWhere(RENAMED),
    });

    const preview = await service.preview(retired.id, replacement.id, NOW);
    await service.announce(retired.id, replacement.id, ['sb-t1', 'sb-t2'], ACTOR, NOW);

    for (const said of [preview, port.sent[0]]) {
        assert.deepEqual(changesIn(said), ['monthlyNet', 'yearlyNet']);
        assert.deepEqual([said.retired.features, said.replacement.features], [['NEW'], ['NEW']]);
    }
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
test('an add-on retirement told before the feature was replaced reads as changing the price alone', async () => {
    const retired = { ...RETIRED, features: ['OLD'] };
    const replacement = { ...REPLACEMENT, features: ['NEW'] };
    const names = namesUntilReplaced();
    const { service, notices } = retiring({ versions: [retired, replacement], names });
    await service.announce(retired.id, replacement.id, ['sb-t1', 'sb-t2'], ACTOR, NOW);
    const [asTold] = await service.toldForSubscription('sub-t1');
    assert.ok(
        asTold.changes.some(({ field }) => field === 'features.removed'),
        'premise: told as taking the feature away',
    );
    names.replace(RENAMED);

    const [listed] = await service.toldForSubscription('sub-t1');
    const pending = await service.pendingForBooking('sub-t1', 'sb-t1', NOW);

    for (const said of [listed, pending]) {
        assert.deepEqual(changesIn(said), ['monthlyNet', 'yearlyNet']);
        assert.deepEqual([said.retired.features, said.replacement.features], [['NEW'], ['NEW']]);
    }
    const [record] = await notices.listForSubscription('sub-t1');
    assert.deepEqual(record.content, asTold, 'the record keeps what was told');
});
