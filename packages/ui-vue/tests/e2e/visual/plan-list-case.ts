import { defineComponent, h } from 'vue';
import type { PlanRow, PlanVersionRow } from '@saasicat/core';

import PlanList from '../../../src/features/plan/PlanList.vue';
import AdminBody from '../../../src/ui/page/AdminBody.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import AdminSection from '../../../src/ui/page/AdminSection.vue';
import { FIXTURE_PLAN_VERSIONS, FIXTURE_PLANS } from './fixture-data.js';

// The list of plans with what makes it hard to fit: long names and
// descriptions, words that offer no place to break, large amounts, a version
// on sale until a day, drafts and scheduled versions, thousands of tenants, and
// the plan just created. It stands in the frame the shell and the plans page put
// it in, so at any window width it has the room it has there with the menu shut.

const [PLAN] = FIXTURE_PLANS;
const [VERSION] = FIXTURE_PLAN_VERSIONS;

const LONG_WORD = 'Donaudampfschifffahrtsgesellschaftskapitänsvereinigung';

const plan = (id: string, over: Partial<PlanRow>): PlanRow => ({ ...PLAN, id, ...over });

const version = (planId: string, over: Partial<PlanVersionRow>): PlanVersionRow => ({
    ...VERSION,
    id: `${planId}-v${over.version}`,
    planId,
    bundles: [],
    validFrom: '2025-03-01T00:00:00.000Z',
    ...over,
});

const PLANS: PlanRow[] = [
    plan('long', {
        planKey: 'PRO',
        label: 'Professional Plus für wachsende Vereine und ihre Verbände',
        description:
            'Alles aus Starter, dazu Beitragsläufe mit Mahnwesen, Spendenbescheinigungen, ' +
            'Rollen je Abteilung und ein eigener Bereich für den Vorstand. Für Vereine ab ' +
            '500 Mitgliedern, die mehrere Sparten gemeinsam verwalten.',
        sortOrder: 1,
    }),
    plan('word', {
        planKey: 'ENTERPRISE',
        label: LONG_WORD,
        description: `https://example.com/${LONG_WORD.toLowerCase()}/${LONG_WORD.toLowerCase()}`,
        sortOrder: 2,
    }),
    plan('new', { planKey: 'STARTER', label: 'Starter', description: null, sortOrder: 3 }),
    plan('soon', {
        planKey: 'BASIS',
        label: 'Basis',
        description: 'Für den Einstieg.',
        sortOrder: 4,
    }),
];

const VERSIONS: Record<string, PlanVersionRow[]> = {
    long: [
        version('long', { version: 12, monthlyNet: '1249.00', yearlyNet: '12490.00' }),
        version('long', {
            version: 13,
            monthlyNet: '1299.00',
            yearlyNet: '12990.00',
            validFrom: '2026-09-30T00:00:00.000Z',
            changeNote:
                'Preis angepasst und den Bereich für den Vorstand um die Unterschriftenmappe ' +
                'erweitert, wie im Beirat besprochen.',
        }),
        version('long', {
            version: 14,
            monthlyNet: '1349.00',
            yearlyNet: '13490.00',
            publishedAt: null,
            validFrom: null,
            changeNote: undefined,
        }),
    ],
    word: [
        version('word', {
            version: 3,
            monthlyNet: '124999.90',
            yearlyNet: '1499998.80',
            marketed: false,
            validUntil: '2026-12-31T00:00:00.000Z',
        }),
        version('word', {
            version: 4,
            monthlyNet: '124999.90',
            yearlyNet: '1499998.80',
            publishedAt: null,
            validFrom: '2027-01-01T00:00:00.000Z',
            changeNote: LONG_WORD,
        }),
    ],
    new: [
        version('new', {
            version: 1,
            monthlyNet: '0.00',
            yearlyNet: '0.00',
            publishedAt: null,
            validFrom: null,
            changeNote: 'Erste Fassung.',
        }),
    ],
    soon: [
        version('soon', {
            version: 1,
            monthlyNet: '9.00',
            yearlyNet: '90.00',
            validFrom: '2026-11-30T00:00:00.000Z',
        }),
    ],
};

/** The list inside everything that takes its share of the width. */
export default defineComponent({
    setup: () => () => h('div', { class: 'in-the-shell' }, h(AdminPage, inPage)),
});

const inPage = () => h(AdminBody, () => h(AdminSection, () => h(PlanList, LIST)));

const LIST = {
    plans: PLANS,
    versionsByPlanId: VERSIONS,
    tenantCountsByPlanKey: { PRO: 1284, ENTERPRISE: 12845, STARTER: 0 },
    highlightPlanKey: 'STARTER',
};
