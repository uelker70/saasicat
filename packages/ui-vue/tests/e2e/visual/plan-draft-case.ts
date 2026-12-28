import { defineComponent, h } from 'vue';

import PlanVersionEditor from '../../../src/features/plan/PlanVersionEditor.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import {
    FIXTURE_BUNDLE_VERSIONS,
    FIXTURE_DISCOVERY,
    FIXTURE_PLAN_VERSIONS,
    FIXTURE_PLANS,
} from './fixture-data.js';

// The editor of a plan's draft with nothing open over it: features, quotas and
// an add-on in the basket and in the pool beside it, and prices of five digits.
// It stands inside the frame the shell and the page put it in.

const [PLAN] = FIXTURE_PLANS;
const [ON_SALE] = FIXTURE_PLAN_VERSIONS;

const { features, quotas = {} } = ON_SALE;

const EDITOR = {
    planKey: PLAN.planKey,
    editingId: 'plv-draft',
    saving: false,
    availableFeatures: FIXTURE_DISCOVERY.features,
    availableQuotas: FIXTURE_DISCOVERY.quotas,
    availableBundles: FIXTURE_BUNDLE_VERSIONS,
    initialForm: {
        version: ON_SALE.version + 1,
        features,
        quotas,
        monthlyNet: '12345.67',
        yearlyNet: '123456.70',
        changeNote: 'Kosten je Fahrzeug',
        marketed: true,
        validFrom: '2026-02-01',
        validUntil: null,
    },
};

export default defineComponent({
    setup: () => () =>
        h('div', { class: 'in-the-shell' }, [h(AdminPage, () => h(PlanVersionEditor, EDITOR))]),
});
