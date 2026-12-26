import { defineComponent, h, type VNode } from 'vue';
import type { BundleVersionRow } from '@saasicat/core';

import BundleVersionInlineEditor from '../../../src/features/bundle/BundleVersionInlineEditor.vue';
import BundleCreatePanel from '../../../src/features/bundle/internal/BundleCreatePanel.vue';
import AdminBody from '../../../src/ui/page/AdminBody.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import AdminSection from '../../../src/ui/page/AdminSection.vue';
import {
    FIXTURE_BUNDLES,
    FIXTURE_BUNDLE_VERSIONS,
    FIXTURE_DISCOVERY,
    FIXTURE_PLAN_VERSIONS,
    FIXTURE_PLANS,
} from './fixture-data.js';

// An add-on's draft and the panel a new add-on is created in, inside the frame
// the shell and the page put them in, so at any window width they have the room
// they have there with the menu shut.

const [BUNDLE] = FIXTURE_BUNDLES;
const [ON_SALE] = FIXTURE_BUNDLE_VERSIONS;
const [PLAN] = FIXTURE_PLANS;
const [PLAN_ON_SALE] = FIXTURE_PLAN_VERSIONS;

const DRAFT: BundleVersionRow = {
    ...ON_SALE,
    id: 'bv-draft',
    version: 3,
    monthlyNet: '1234.56',
    yearlyNet: '12345.67',
    publishedAt: null,
    publishedByUserId: null,
    changeNote: '',
};

const LIBRARY = {
    availableFeatures: FIXTURE_DISCOVERY.features,
    availableQuotas: FIXTURE_DISCOVERY.quotas,
    plans: FIXTURE_PLANS,
    livePlanVersions: { [PLAN.planKey]: PLAN_ON_SALE },
};

const inTheShell = (form: () => VNode) =>
    defineComponent({
        setup: () => () =>
            h('div', { class: 'in-the-shell' }, [
                h(AdminPage, () => h(AdminBody, () => h(AdminSection, form))),
            ]),
    });

export const draftForm = inTheShell(() =>
    h(BundleVersionInlineEditor, { ...LIBRARY, version: DRAFT }),
);

export const createForm = inTheShell(() =>
    h(BundleCreatePanel, {
        ...LIBRARY,
        existingBundleKeys: [BUNDLE.bundleKey],
        create: async () => BUNDLE,
        createDraft: async () => ({ bundleVersion: DRAFT, warnings: [] }),
    }),
);
