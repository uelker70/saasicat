// Which features are withdrawn, for every place in the tenant's pages that
// names what a plan or an add-on includes.
//
// Provided once by the component that holds the feature registry and read by
// `WithdrawnFeatureMark` beside each feature it names, so a list of features
// needs no further prop handed down through every level in between, and a
// place that names features shows the mark without being told a second time.

import { inject, provide, type InjectionKey } from 'vue';
import type { FeatureUiRegistry, FeatureWithdrawalMark } from '@saasicat/core';

/** What every feature named below can ask: whether it is withdrawn, and how a day is written. */
export interface WithdrawnFeatures {
    /**
     * Each withdrawal of `featureKey` not over yet, the earliest first; empty
     * where it is not withdrawn.
     */
    of(featureKey: string): readonly FeatureWithdrawalMark[];
    /**
     * A day as the page writes it. It is handed noon of a day the server named
     * (`SC-UI-028`) as an instant, so it reads that instant in the viewer's
     * zone — `toLocaleDateString` without a `timeZone` does.
     */
    formatDate(iso: string): string;
}

const WITHDRAWN_FEATURES_KEY: InjectionKey<WithdrawnFeatures> = Symbol.for(
    'saasicat/ui-vue-tenant/WITHDRAWN_FEATURES',
);

const NOTHING_WITHDRAWN: WithdrawnFeatures = {
    of: () => [],
    formatDate: (iso) => new Date(iso).toLocaleDateString(),
};

/**
 * Makes the withdrawals `registry` marks known to every feature named below,
 * and answers them for the component that provides them, which injects only
 * what stands above it.
 */
export function provideWithdrawnFeatures(
    registry: () => FeatureUiRegistry | null | undefined,
    formatDate: (iso: string) => string,
): WithdrawnFeatures {
    const withdrawn: WithdrawnFeatures = {
        of: (featureKey) => registry()?.[featureKey]?.withdrawn ?? [],
        formatDate,
    };
    provide(WITHDRAWN_FEATURES_KEY, withdrawn);
    return withdrawn;
}

/** What was provided above; where nothing was, no feature is withdrawn. */
export function useWithdrawnFeatures(): WithdrawnFeatures {
    return inject(WITHDRAWN_FEATURES_KEY, NOTHING_WITHDRAWN);
}
