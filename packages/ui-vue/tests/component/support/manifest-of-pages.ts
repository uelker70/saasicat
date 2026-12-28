// A manifest that serves the pages a test names, and nothing else.

import type { AdminManifest } from '@saasicat/core';

export type ProjectPage = NonNullable<AdminManifest['navigation']['projectPages']>[number];

/** A manifest with these standard pages, each behind a right of its own name. */
export function manifestOf(
    pages: string[],
    projectPages: ProjectPage[] = [],
    withoutRight: string[] = [],
): AdminManifest {
    return {
        schemaVersion: 1,
        project: { key: 'test', displayName: 'Test' },
        build: { platformPackageVersion: '0.0.0', appVersion: '0.0.0', manifestHash: 'test' },
        planCatalogSnapshot: {
            source: 'test',
            hash: 'test',
            currency: 'EUR',
            vatRate: 19,
            plans: [],
        },
        capabilities: Object.fromEntries(pages.map((id) => [id, !withoutRight.includes(id)])),
        navigation: {
            standardPages: Object.fromEntries(
                pages.map((id) => [id, { enabled: true, requiredCapability: id }]),
            ),
            projectPages,
        },
        dashboard: { kpiCards: [] },
    };
}

/** The features of the plan catalogue, as they are granted. */
export type GrantedFeature = NonNullable<AdminManifest['planCatalogSnapshot']['features']>[number];

/**
 * The manifest of an installation that sells in `currency` and grants
 * `features`; EUR and none named are what `manifestOf` has.
 */
export function manifestIn(
    currency: string,
    pages: string[] = [],
    features?: GrantedFeature[],
): AdminManifest {
    const served = manifestOf(pages);
    return {
        ...served,
        planCatalogSnapshot: { ...served.planCatalogSnapshot, currency, features },
    };
}
