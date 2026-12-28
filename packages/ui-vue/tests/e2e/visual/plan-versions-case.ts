import { computed, defineComponent, h, ref } from 'vue';
import type { PlanRow, PlanVersionRow, VersionRetirementView } from '@saasicat/core';

import PlanDetail from '../../../src/features/plan/PlanDetail.vue';
import AdminBody from '../../../src/ui/page/AdminBody.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import type { VersionRetirementFlow } from '../../../src/vue/use-version-retirement.js';
import { FIXTURE_PLAN_VERSIONS, FIXTURE_PLANS } from './fixture-data.js';

// The page of one plan, whose table of versions holds every state an operator
// can meet: a draft, a version to come that can still be edited, the one on sale
// until that one starts, one that was replaced, one on sale with nothing after
// it, one on sale until a day the operator set, one that can be retired, and one
// that is retired with subscriptions in every state of the move. Each row is
// dated as publishing dates it. Only the last published version of a plan has
// nothing after it: versions 3 and 4 stand here beside a later one, so that one
// table shows what each of them offers.

const PLAN: PlanRow = { ...FIXTURE_PLANS[0], label: 'Professional Plus' };
const [VERSION] = FIXTURE_PLAN_VERSIONS;

const LONG_WORD = 'Donaudampfschifffahrtsgesellschaftskapitänsvereinigung';

const version = (over: Partial<PlanVersionRow> & { version: number }): PlanVersionRow => ({
    ...VERSION,
    id: `versions-v${over.version}`,
    bundles: [],
    isLatestInChain: false,
    subscriptionCount: 0,
    ...over,
});

const VERSIONS: PlanVersionRow[] = [
    version({
        version: 8,
        monthlyNet: '12999.90',
        yearlyNet: '129999.00',
        publishedAt: null,
        validFrom: '2026-12-01T00:00:00.000Z',
        validUntil: '2027-11-30T00:00:00.000Z',
        changeNote: LONG_WORD,
    }),
    version({
        version: 7,
        monthlyNet: '14.90',
        yearlyNet: '149.00',
        validFrom: '2026-01-17T00:00:00.000Z',
        changeNote: 'Kosten je Fahrzeug',
        isLatestInChain: true,
    }),
    version({
        version: 6,
        monthlyNet: '14.90',
        yearlyNet: '149.00',
        validFrom: '2026-01-14T00:00:00.000Z',
        validUntil: '2026-01-16T00:00:00.000Z',
        supersededAt: '2026-01-15T08:00:00.000Z',
        changeNote: 'Neuer Preis ab Dezember',
    }),
    version({
        version: 5,
        monthlyNet: '9.90',
        yearlyNet: '99.00',
        validFrom: '2025-06-18T00:00:00.000Z',
        validUntil: '2026-01-13T00:00:00.000Z',
        supersededAt: '2026-01-10T00:00:00.000Z',
        changeNote: 'Initiale Version',
    }),
    version({
        version: 4,
        monthlyNet: '249.90',
        yearlyNet: '2499.00',
        validFrom: '2025-05-01T00:00:00.000Z',
        changeNote: 'Preis angepasst',
    }),
    version({
        version: 3,
        monthlyNet: '12499.90',
        yearlyNet: '124999.00',
        validFrom: '2025-03-01T00:00:00.000Z',
        endsAt: '2026-10-31T23:59:59.999Z',
        changeNote:
            'Preis angepasst und den Bereich für den Vorstand um die Unterschriftenmappe ' +
            'erweitert, wie im Beirat besprochen.',
    }),
    version({
        version: 2,
        monthlyNet: '11999.90',
        yearlyNet: '119999.00',
        validFrom: '2024-10-01T00:00:00.000Z',
        validUntil: '2025-02-28T00:00:00.000Z',
        supersededAt: '2025-02-10T00:00:00.000Z',
        changeNote: undefined,
        subscriptionCount: 12,
    }),
    version({
        version: 1,
        monthlyNet: '10999.90',
        yearlyNet: '109999.00',
        validFrom: '2024-01-01T00:00:00.000Z',
        validUntil: '2024-09-30T00:00:00.000Z',
        supersededAt: '2024-09-10T00:00:00.000Z',
        changeNote: 'Erste Fassung.',
        subscriptionCount: 1284,
    }),
];

const [, , , , , , RETIRABLE, RETIRED] = VERSIONS;

const RETIREMENT: VersionRetirementView = {
    id: 'retirement-1',
    retired: { planKey: PLAN.planKey, planVersionId: RETIRED.id, version: RETIRED.version },
    replacement: { planKey: 'ENTERPRISE', planVersionId: 'enterprise-v14', version: 14 },
    announcedAt: new Date('2025-12-20T09:00:00.000Z'),
    announcedBy: 'web:ops@example.com:s-1',
    progress: {
        moved: 912,
        waiting: 240,
        overdue: 3,
        ended: 17,
        notTold: 112,
        notToldReasons: {
            noLongerReached: 1,
            doesNotFit: 40,
            covered: 0,
            twelveMonths: 66,
            nobodyYet: 5,
        },
        reminded: 84,
    },
};

/** What the page binds for retiring, with its dialog shut. */
const FLOW: VersionRetirementFlow = {
    available: computed(() => true),
    canRetire: ({ id }) => id === RETIRABLE.id,
    retirementOf: ({ id }) => (id === RETIRED.id ? RETIREMENT : null),
    recordsError: ref(null),
    target: ref(null),
    plans: ref([]),
    replacementPlanId: ref(null),
    replacement: ref(null),
    preview: ref(null),
    loading: ref(false),
    announcing: ref(false),
    error: ref(null),
    result: ref(null),
    open: async () => {},
    close: () => {},
    choosePlan: async () => {},
    announce: async () => {},
};

/** The page inside everything that takes its share of the width. */
export default defineComponent({
    setup: () => () =>
        h('div', { class: 'in-the-shell beside-the-menu' }, [
            h(AdminPage, () => h(AdminBody, () => h(PlanDetail, PAGE))),
        ]),
});

const PAGE = { plan: PLAN, versions: VERSIONS, tenantCount: 1296, retirement: FLOW };
