// The add-ons page mounted against a catalogue that keeps what it is sent, and
// driven the way an operator does: a field found by its label and typed into,
// a button found by its words. What a publish puts on sale is read off the
// catalogue, not off the page.

import type {
    BundleRow,
    BundleVersionRow,
    CreateBundleData,
    CreateBundleVersionDraftData,
    PlanVersionRow,
    StrictModeWarning,
    UpdateBundleVersionDraftData,
} from '@saasicat/core';
import { nextTick } from 'vue';

import type { PublishBundleVersionOptions } from '../../../src/client/resources/bundles.resource.js';
import BundlesPage from '../../../src/pages/BundlesPage.vue';
import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_CONFIRM_KEY } from '../../../src/vue/ui-confirm.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
} from '../../../src/vue/use-super-admin-i18n.js';
import { settle } from './dialog-flow.js';
import { manifestIn, type GrantedFeature } from './manifest-of-pages.js';
import { provideStubResources } from './stub-resources.js';

export const ADD_ON = {
    id: 'b-1',
    bundleKey: 'EXTRA',
    label: 'Extra',
    description: null,
    icon: null,
    sortOrder: 0,
    i18n: {},
    createdAt: '2026-01-15T12:00:00.000Z',
    updatedAt: '2026-01-15T12:00:00.000Z',
    deletedAt: null,
};

export const OTHER_ADD_ON = { ...ADD_ON, id: 'b-9', bundleKey: 'ARCHIVE', label: 'Archive' };

/** A version of the add-on: a draft with everything a publish needs, unless said otherwise. */
export function addOnVersion(over: Partial<BundleVersionRow> = {}): BundleVersionRow {
    return {
        id: 'v-1',
        bundleId: ADD_ON.id,
        bundleKey: ADD_ON.bundleKey,
        label: ADD_ON.label,
        version: 1,
        baseVersionId: null,
        publishedAt: null,
        supersededAt: null,
        publishedChanges: null,
        changeNote: 'First version',
        nonRegressive: true,
        validFrom: '2099-03-01T00:00:00.000Z',
        validUntil: null,
        features: ['export'],
        quotas: { notes: 100 },
        compatibility: { planIds: ['PRO'] },
        pricingOverrides: [],
        monthlyNet: '9.90',
        yearlyNet: '99.00',
        marketed: true,
        createdByUserId: null,
        publishedByUserId: null,
        createdAt: '2026-01-15T12:00:00.000Z',
        updatedAt: '2026-01-15T12:00:00.000Z',
        ...over,
    };
}

type FirstVersion = Omit<CreateBundleVersionDraftData, 'bundleId'>;

/** What reached the catalogue, in the order it arrived. */
export type Sent =
    | { kind: 'create'; data: CreateBundleData }
    | { kind: 'draft'; data: FirstVersion }
    | { kind: 'save'; id: string; data: UpdateBundleVersionDraftData }
    | { kind: 'publish'; id: string; opts: PublishBundleVersionOptions; code: string | undefined };

export interface CatalogueOptions {
    versions: BundleVersionRow[];
    /** The add-ons listed; `ADD_ON` alone by default. */
    addOns?: BundleRow[];
    /** What the version of the plan `PRO` on sale contains; none is on sale by default. */
    planOnSale?: Pick<PlanVersionRow, 'features' | 'quotas'>;
    /**
     * Refuses to list the versions of an add-on. Like every refusal here it may
     * be a promise, and then the answer waits for it.
     */
    refuseList?: (bundleId: string) => unknown;
    /** Refuses a save with what it returns; nothing to refuse returns nothing. */
    refuseSave?: () => unknown;
    refusePublish?: () => unknown;
    refuseCreate?: () => unknown;
    /** Refuses the first version of an add-on that was created. */
    refuseDraft?: () => unknown;
    refuseMasterData?: () => unknown;
    refuseDelete?: () => unknown;
    warnings?: StrictModeWarning[];
    /** The features the code declares and the catalogue names; an export and an import by default. */
    features?: KnownFeature[];
    /** Holds every save back until it resolves. */
    holdSave?: Promise<void>;
    locale?: 'de' | 'en';
    /** The currency the manifest names; EUR by default. */
    currency?: string;
    /** The features the manifest carries, as they are granted. */
    granted?: GrantedFeature[];
}

const PLAN_ON_SALE = {
    id: 'pv-1',
    planId: 'PRO',
    version: 1,
    monthlyNet: '29.00',
    yearlyNet: '290.00',
    publishedAt: '2025-01-01T00:00:00.000Z',
    supersededAt: null,
    validFrom: '2025-01-01T00:00:00.000Z',
    validUntil: null,
};

/** A feature as the code declares it and the catalogue words it. */
export interface KnownFeature {
    featureKey: string;
    /** The operator's name for it; the key where the catalogue has none of its own. */
    label?: string;
    /** The keys it replaces in the code. */
    replaces?: string[];
    /** Whether the catalogue says it has no code yet. */
    plannedOnly?: boolean;
}

const FEATURES: KnownFeature[] = [
    { featureKey: 'export', label: 'Export' },
    { featureKey: 'import', label: 'Import' },
];

export function mountAddOnsPage(options: CatalogueOptions) {
    const sent: Sent[] = [];
    const addOns = [...(options.addOns ?? [ADD_ON])];
    const versions = options.versions.map((version) => ({ ...version }));
    /** What the page said in passing rather than at a field. */
    const said: string[] = [];
    /** The versions a publish put on sale, as the catalogue held them then. */
    const onSale: BundleVersionRow[] = [];

    function row(id: string): BundleVersionRow {
        const found = versions.find((version) => version.id === id);
        if (!found) throw new Error(`the catalogue holds no version ${id}`);
        return found;
    }

    const features = options.features ?? FEATURES;

    const stubs = {
        bundles: {
            list: async () => [...addOns],
            update: async () => {
                const refusal = await options.refuseMasterData?.();
                if (refusal) throw refusal;
                return ADD_ON;
            },
            softDelete: async () => {
                const refusal = options.refuseDelete?.();
                if (refusal) throw refusal;
            },
            create: async (data: CreateBundleData) => {
                sent.push({ kind: 'create', data });
                const refusal = await options.refuseCreate?.();
                if (refusal) throw refusal;
                const created: BundleRow = { ...ADD_ON, ...data, id: 'b-2' };
                addOns.push(created);
                return created;
            },
        },
        bundleVersions: {
            listForBundle: async (bundleId: string) => {
                const refusal = await options.refuseList?.(bundleId);
                if (refusal) throw refusal;
                return versions
                    .filter((version) => version.bundleId === bundleId)
                    .map((version) => ({ ...version }));
            },
            createDraft: async (bundleId: string, data: FirstVersion) => {
                sent.push({ kind: 'draft', data });
                const refusal = await options.refuseDraft?.();
                if (refusal) throw refusal;
                const created = addOnVersion({ id: 'v-new', bundleId });
                versions.push(created);
                return { bundleVersion: { ...created }, warnings: [] };
            },
            updateDraft: async (id: string, data: UpdateBundleVersionDraftData) => {
                sent.push({ kind: 'save', id, data });
                await options.holdSave;
                const refusal = options.refuseSave?.();
                if (refusal) throw refusal;
                const stored = Object.assign(row(id), data);
                return { bundleVersion: { ...stored }, warnings: options.warnings ?? [] };
            },
            publish: async (id: string, opts: PublishBundleVersionOptions, code?: string) => {
                sent.push({ kind: 'publish', id, opts, code });
                const refusal = options.refusePublish?.();
                if (refusal) throw refusal;
                const stored = Object.assign(row(id), { publishedAt: '2026-01-20T12:00:00.000Z' });
                onSale.push({ ...stored });
                return { bundleVersion: { ...stored }, warnings: [] };
            },
        },
        catalog: {
            features: async () =>
                features.map(({ featureKey, label = featureKey, plannedOnly = false }) => ({
                    featureKey,
                    label,
                    plannedOnly,
                    i18n: {},
                })),
            quotas: async () => [
                { quotaKey: 'notes', label: 'Notes a month', unit: 'pcs', i18n: {} },
            ],
        },
        plans: {
            list: async () => [
                { id: 'p-1', planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1 },
                { id: 'p-2', planKey: 'MAX', label: 'Max', description: null, sortOrder: 2 },
            ],
        },
        planVersions: {
            listForPlan: async (planId: string) =>
                planId === 'p-1' && options.planOnSale
                    ? [{ ...PLAN_ON_SALE, ...options.planOnSale }]
                    : [],
        },
        discovery: {
            read: async () => ({
                status: 'loaded',
                snapshot: {
                    features: features.map(({ featureKey, replaces = [] }) => ({
                        featureKey,
                        capabilityKeys: [],
                        replaces,
                    })),
                    quotas: [{ quotaKey: 'notes', label: 'notes', unit: 'pcs' }],
                },
            }),
        },
        bundleVersionRetirements: {},
    };

    const i18n = createSuperAdminI18n({ locale: options.locale ?? 'en' });
    const wrapper = mountWithQuasar(BundlesPage, {
        attachTo: document.body,
        global: {
            provide: {
                [SUPER_ADMIN_I18N_KEY]: i18n,
                [SUPER_ADMIN_MANIFEST_KEY]: () =>
                    manifestIn(options.currency ?? 'EUR', [], options.granted),
                // Every question before an irreversible step is answered with yes.
                [SUPER_ADMIN_CONFIRM_KEY]: async () => ({ ok: true }),
                [SUPER_ADMIN_NOTIFY_KEY]: (_kind: string, message: string) => {
                    said.push(message);
                },
                ...provideStubResources(stubs),
            },
        },
    });
    return { wrapper, i18n, sent, onSale, said, catalogue: { addOns, versions } };
}

/** Opens the add-on's row, which shows its versions with the draft chosen. */
export async function openTheAddOn(addOn: Pick<BundleRow, 'label'> = ADD_ON): Promise<void> {
    await settle();
    press('.sa-bd-card__head', addOn.label);
    await settle();
}

/** Presses the first of `selector` that reads `words`. */
export function press(selector: string, words: string): void {
    const found = [...document.querySelectorAll<HTMLElement>(selector)].find((node) =>
        node.textContent?.includes(words),
    );
    if (!found) throw new Error(`nothing reading "${words}" in ${selector}`);
    found.click();
}

/** The field labelled `label` below `root`. */
export function fieldNamed(label: string, root = '.bve'): HTMLInputElement {
    const candidates = document.querySelectorAll<HTMLElement>(`${root} label, ${root} .sa-field`);
    const field = [...candidates].find((candidate) => candidate.textContent?.includes(label));
    const holder = field?.closest('.sa-field') ?? field;
    const input = holder?.querySelector<HTMLInputElement>('input, textarea');
    if (!input) throw new Error(`no field ${label}`);
    return input;
}

/** Types into the field and leaves it, as somebody who goes on to the next one does. */
export async function type(label: string, value: string, root = '.bve'): Promise<void> {
    const input = fieldNamed(label, root);
    input.dispatchEvent(new Event('focus'));
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new Event('blur'));
    await nextTick();
}

/** What a field says about itself: the message its control points at. */
export function messageAt(label: string, root = '.bve'): string {
    const id = fieldNamed(label, root).getAttribute('aria-describedby');
    return id ? (document.getElementById(id)?.textContent?.trim() ?? '') : '';
}

/** The button reading `words` below `root`. */
export function buttonNamed(words: string, root = 'body'): HTMLButtonElement {
    const found = [...document.querySelectorAll<HTMLButtonElement>(`${root} button`)].find(
        (button) => button.textContent?.trim().endsWith(words),
    );
    if (!found) throw new Error(`no button "${words}" below ${root}`);
    return found;
}

export const publishButton = (): HTMLButtonElement => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('.bve-actions button')].at(-1);
    if (!found) throw new Error('the editor offers no publishing');
    return found;
};

/** Presses the editor's publish button and lets the page answer. */
export async function pressPublish(): Promise<void> {
    publishButton().click();
    await settle();
}

/** The panel an add-on is created in. */
export const CREATE = '.bcp';

export async function openCreating(): Promise<void> {
    await settle();
    document.querySelector<HTMLElement>('.sa-bundles__toolbar .q-btn')?.click();
    await settle();
}

export async function pressCreate(): Promise<void> {
    [...document.querySelectorAll<HTMLElement>(`${CREATE} .bcp-foot button`)].at(-1)?.click();
    await settle();
}
