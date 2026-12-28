import { defineComponent, h, type VNode } from 'vue';
import { standingNamesOfCatalogue, type PlanVersionRow } from '@saasicat/core';

import PlanDetail from '../../../src/features/plan/PlanDetail.vue';
import PlanVersionEditor from '../../../src/features/plan/PlanVersionEditor.vue';
import AdminBody from '../../../src/ui/page/AdminBody.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import { FIXTURE_DISCOVERY, FIXTURE_PLAN_VERSIONS, FIXTURE_PLANS } from './fixture-data.js';

// A plan whose draft writes a feature with the key that replaced its old one,
// on the plan's page and in the comparison its editor opens. Both features bear
// one name, so the line says by the keys alone what changed, and the keys are
// long words that offer no place to break.

const [PLAN] = FIXTURE_PLANS;
const [VERSION] = FIXTURE_PLAN_VERSIONS;

const OLD = 'ACCOUNTING_EXPORT';
const NEW = 'ACCOUNTING_EXPORT_DATEV';

const ON_SALE: PlanVersionRow = {
    ...VERSION,
    id: 'renames-v1',
    version: 1,
    features: [OLD],
    bundles: [],
    validFrom: '2025-03-01T00:00:00.000Z',
};
const DRAFT: PlanVersionRow = {
    ...ON_SALE,
    id: 'renames-v2',
    version: 2,
    features: [NEW],
    publishedAt: null,
    validFrom: '2026-03-01T00:00:00.000Z',
};

const NAMED = {
    featureRegistry: {
        [OLD]: { label: 'Buchhaltungsexport' },
        [NEW]: { label: 'Buchhaltungsexport' },
    },
    standingNames: standingNamesOfCatalogue([{ featureKey: NEW, replaces: [OLD] }], []),
    availableQuotas: FIXTURE_DISCOVERY.quotas,
    availableBundles: [],
};

const quotas = VERSION.quotas ?? {};

const inTheShell = (page: () => VNode) =>
    defineComponent({
        setup: () => () => h('div', { class: 'in-the-shell' }, [h(AdminPage, page)]),
    });

export const planPage = inTheShell(() =>
    h(AdminBody, () => h(PlanDetail, { ...NAMED, plan: PLAN, versions: [ON_SALE, DRAFT] })),
);

const { features, monthlyNet, yearlyNet, validFrom, validUntil } = DRAFT;

export const draftEditor = inTheShell(() =>
    h(PlanVersionEditor, {
        ...NAMED,
        planKey: PLAN.planKey,
        editingId: DRAFT.id,
        saving: false,
        availableFeatures: [{ featureKey: NEW }],
        initialForm: {
            version: DRAFT.version,
            features,
            quotas,
            monthlyNet,
            yearlyNet,
            changeNote: 'The new name.',
            marketed: true,
            validFrom,
            validUntil,
        },
        predecessorVersion: {
            version: ON_SALE.version,
            features: ON_SALE.features,
            quotas,
            monthlyNet: ON_SALE.monthlyNet,
            yearlyNet: ON_SALE.yearlyNet,
            validFrom: ON_SALE.validFrom,
            validUntil: ON_SALE.validUntil,
            endsAt: null,
        },
    }),
);
