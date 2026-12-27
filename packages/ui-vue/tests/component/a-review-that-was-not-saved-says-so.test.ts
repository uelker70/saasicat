// What an operator changes in the catalogue saves itself, field by field.
//
// So nothing but the page tells them that a change did not arrive. It names the
// entry, and the field goes back to what is stored — a refused text left in
// place reads as saved. Everything else the operator is typing stays.

// @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import { defineComponent, h, ref, type Component, type ComponentPublicInstance } from 'vue';

import { AdminError } from '../../src/client/admin-error.js';
import DiscoveryPage from '../../src/pages/DiscoveryPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import AdminErrorBanner from '../../src/ui/feedback/AdminErrorBanner.vue';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

interface Row {
    key: string;
    label: string;
    description: string | null;
    discoveryStatus: string;
    i18n: Record<string, Record<string, string>>;
}

interface ServerState {
    /** How many of the next saves are refused. */
    refuse: number;
    /** Whether a refused save was stored all the same, its answer lost on the way back. */
    storesWhatItRefuses: boolean;
    /** Whether the list can be read again. */
    readable: boolean;
    saves: string[];
    /** Holds the answer to the next save back until it resolves. */
    held: Promise<void> | null;
    /** Holds the answer to the next read of the list back; it says what was stored when asked. */
    heldList: Promise<void> | null;
    /** What the scan does, besides finding nothing new. */
    scan: () => Promise<void>;
    /** Another operator gives an entry another name. */
    rename: (key: string, label: string) => void;
    /** What was said outside the page. */
    said: Array<{ kind: string; text: string; caption?: string }>;
}

const REFUSED = new AdminError({ status: 500, detail: 'Internal server error' });
/** Past the page's 500 ms save debounce. */
const SAVED_AFTER_MS = 650;

const mounted: VueWrapper[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** A server that holds two entries and answers as its state says. */
function serverWith(kind: 'feature' | 'quota') {
    const row = (key: string, label: string): Row => ({
        key,
        label,
        description: `About ${label}`,
        discoveryStatus: 'pending',
        i18n: {},
    });
    const stored = new Map(
        [row('EXPORT', 'Export'), row('IMPORT', 'Import')].map((r) => [r.key, r]),
    );
    const answerOf = (r: Row) => ({
        ...r,
        featureKey: r.key,
        quotaKey: r.key,
        icon: null,
        tier: null,
        unit: 'notes',
        enforcementMode: 'hard',
        replaces: [],
        successorKey: null,
        approvedAt: null,
    });
    const state: ServerState = {
        refuse: 0,
        storesWhatItRefuses: false,
        readable: true,
        saves: [],
        held: null,
        heldList: null,
        scan: async () => {},
        rename: (key, label) => {
            const entry = stored.get(key);
            if (entry) stored.set(key, { ...entry, label });
        },
        said: [],
    };
    const save = async (key: string, change: Partial<Row>) => {
        const before = stored.get(key);
        if (!before) throw new Error(`no entry ${key}`);
        state.saves.push(`${key} ${JSON.stringify(change)}`);
        const refused = state.refuse > 0;
        if (refused) state.refuse -= 1;
        if (!refused || state.storesWhatItRefuses) stored.set(key, { ...before, ...change });
        const answer = answerOf(stored.get(key) ?? before);
        const held = state.held;
        state.held = null;
        await held;
        if (refused) throw REFUSED;
        return answer;
    };
    const list = async () => {
        if (!state.readable) throw REFUSED;
        const answer = [...stored.values()].map(answerOf);
        const held = state.heldList;
        state.heldList = null;
        await held;
        return answer;
    };
    const ops = {
        review: (key: string, change: Partial<Row>) => save(key, change),
        base: (key: string, change: Partial<Row>) => save(key, change),
        i18n: (key: string, i18n: Row['i18n']) => save(key, { i18n }),
    };
    return {
        state,
        catalog: {
            capabilities: async () => [],
            features: kind === 'feature' ? list : async () => [],
            quotas: kind === 'quota' ? list : async () => [],
            syncDiscovery: async () => ({}),
            reviewFeature: ops.review,
            reviewQuota: ops.review,
            setFeatureBase: ops.base,
            setQuotaBase: ops.base,
            setFeatureI18n: ops.i18n,
            setQuotaI18n: ops.i18n,
        },
        discovery: {
            read: async () => ({ status: 'unchanged' }),
            rescan: async () => {
                await state.scan();
                return { snapshot: null };
            },
        },
    };
}

async function open(kind: 'feature' | 'quota' = 'feature', shown: Component = DiscoveryPage) {
    const server = serverWith(kind);
    const wrapper = mountWithQuasar(shown, {
        attachTo: document.body,
        props: { activeLocales: ['de', 'en', 'fr', 'es'] },
        global: {
            provide: {
                ...provideStubResources({
                    catalog: server.catalog,
                    discovery: server.discovery,
                }),
                // SAFETY: an injection key is a symbol; Vue types it as its own interface.
                [SUPER_ADMIN_NOTIFY_KEY as symbol]: (
                    kind: string,
                    text: string,
                    options?: { caption?: string },
                ) => {
                    server.state.said.push({ kind, text, caption: options?.caption });
                },
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    if (kind === 'quota') {
        await tabNamed(wrapper, 'Quotas')?.trigger('click');
        await settle();
    }
    return { wrapper, server: server.state };
}

/** An application the operator can leave the page in, and come back to it. */
function appWithThePage() {
    const onThePage = ref(true);
    const goTo = async (page: boolean) => {
        onThePage.value = page;
        await settle();
    };
    return {
        app: defineComponent(() => () => (onThePage.value ? h(DiscoveryPage) : null)),
        leave: () => goTo(false),
        comeBack: () => goTo(true),
    };
}

const tabNamed = (wrapper: VueWrapper, name: string) =>
    wrapper.findAll('.q-tab').find((tab) => tab.text().startsWith(name));

/** Opens the entry and shows its texts. */
async function openTexts(wrapper: VueWrapper, key: string): Promise<void> {
    await headOf(wrapper, key)?.trigger('click');
    await settle();
    await tabNamed(wrapper, 'Translations')?.trigger('click');
    await settle();
}

const headOf = (wrapper: VueWrapper, key: string) =>
    wrapper.findAll('.sa-accordion__trigger').find((head) => head.text().includes(key));

/** The input of `field` in the language headed `language`. */
function textOf(wrapper: VueWrapper, language: string, field: string) {
    const block = wrapper
        .findAll('.sa-trans-lang')
        .find((lang) => lang.find('.sa-trans-lang__code').text() === language);
    const input = block
        ?.findAll('.sa-trans-field')
        .find((entry) => entry.find('.sa-trans-field__cap').text() === field)
        ?.find<HTMLInputElement>('input, textarea');
    if (!input) throw new Error(`no field ${field} in ${language}`);
    return input;
}

async function passTheDebounce(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, SAVED_AFTER_MS));
    await settle();
}

const bannerOf = (wrapper: VueWrapper) =>
    wrapper
        .findAllComponents(AdminErrorBanner)
        .map((banner) => banner.text())
        .filter(Boolean)
        .join(' ');

/** A promise, and what resolves it. */
function held(): { until: Promise<void>; release: () => void } {
    let release = () => {};
    const until = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { until, release };
}

/** Reads the catalogue anew, as the button at the top of the page does. */
async function scanAgain(wrapper: VueWrapper): Promise<void> {
    wrapper.findComponent({ name: 'AdminRefreshBtn' }).vm.$emit('refresh');
    await settle();
}

describe.each(['feature', 'quota'] as const)('a text of a %s', (kind) => {
    test('that is saved stays, and the page says nothing', async () => {
        const { wrapper } = await open(kind);
        await openTexts(wrapper, 'EXPORT');

        await textOf(wrapper, 'DE', 'Label').setValue('Ausfuhr');
        await passTheDebounce();

        expect(textOf(wrapper, 'DE', 'Label').element.value).toBe('Ausfuhr');
        expect(bannerOf(wrapper)).toBe('');
    });

    test.each([
        ['DE', 'Export'],
        ['EN', ''],
    ])(
        'that was refused in %s is named, and the field shows what is stored',
        async (language, was) => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            server.refuse = 1;

            await textOf(wrapper, language, 'Label').setValue('Refused');
            await passTheDebounce();

            expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
            expect(bannerOf(wrapper)).toContain('Internal server error');
            expect(textOf(wrapper, language, 'Label').element.value).toBe(was);
            expect(headOf(wrapper, 'EXPORT')?.text()).not.toContain('Refused');
        },
    );

    test.each(['DE', 'EN'])(
        'that the server took in %s although its answer failed stands there, and nothing says otherwise',
        async (language) => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            server.refuse = 1;
            server.storesWhatItRefuses = true;

            await textOf(wrapper, language, 'Label').setValue('Ausfuhr');
            await passTheDebounce();

            expect(server.saves).toHaveLength(1);
            expect(textOf(wrapper, language, 'Label').element.value).toBe('Ausfuhr');
            expect(bannerOf(wrapper)).toBe('');
        },
    );

    test('that was refused leaves the text of another field alone, and its save to come', async () => {
        const { wrapper, server } = await open(kind);
        await openTexts(wrapper, 'EXPORT');
        server.refuse = 1;

        await textOf(wrapper, 'EN', 'Label').setValue('Refused');
        await new Promise((resolve) => setTimeout(resolve, 300));
        await textOf(wrapper, 'DE', 'Description').setValue('Still being typed');
        await new Promise((resolve) => setTimeout(resolve, 300));
        await settle();

        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
        expect(server.saves).toHaveLength(1);
        expect(textOf(wrapper, 'DE', 'Description').element.value).toBe('Still being typed');

        await passTheDebounce();

        expect(server.saves).toHaveLength(2);
        expect(server.saves[1]).toContain('Still being typed');
        expect(textOf(wrapper, 'DE', 'Description').element.value).toBe('Still being typed');
        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
    });
});

/** The translations the last save sent; the server keeps these and no others. */
function textsSentLast(server: ServerState): Row['i18n'] {
    const last = server.saves.at(-1) ?? '';
    return JSON.parse(last.slice(last.indexOf(' ') + 1)).i18n;
}

describe.each(['feature', 'quota'] as const)(
    'two changes to one %s in quick succession',
    (kind) => {
        test('both arrive where the second is due before the first is answered', async () => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            const answer = held();
            server.held = answer.until;

            await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
            await passTheDebounce();
            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();
            answer.release();
            await settle();

            expect(server.saves).toHaveLength(2);
            expect(textsSentLast(server)).toEqual({
                en: { label: 'Export of data' },
                fr: { label: 'Exportation' },
            });
            expect(bannerOf(wrapper)).toBe('');
        });

        test('the second arrives where the first was refused, and only the first is named', async () => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            const answer = held();
            server.held = answer.until;
            server.refuse = 1;

            await textOf(wrapper, 'EN', 'Label').setValue('Refused');
            await passTheDebounce();
            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();
            answer.release();
            await settle();

            expect(textsSentLast(server)).toEqual({ fr: { label: 'Exportation' } });
            expect(textOf(wrapper, 'EN', 'Label').element.value).toBe('');
            expect(textOf(wrapper, 'FR', 'Label').element.value).toBe('Exportation');
            expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
        });

        test('a text saved while the catalogue is read anew is still there for the next one', async () => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            const list = held();
            server.heldList = list.until;
            await scanAgain(wrapper);

            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();
            list.release();
            await settle();
            await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
            await passTheDebounce();

            expect(textsSentLast(server)).toEqual({
                en: { label: 'Export of data' },
                fr: { label: 'Exportation' },
            });
        });

        test('a list read after a text was saved is taken as it is', async () => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();
            server.rename('EXPORT', 'Export, renamed elsewhere');

            await scanAgain(wrapper);

            expect(headOf(wrapper, 'EXPORT')?.text()).toContain('Export, renamed elsewhere');
        });

        test('a text the server took although its answer failed outlasts a list read before it', async () => {
            const { wrapper, server } = await open(kind);
            await openTexts(wrapper, 'EXPORT');
            const listOfTheScan = held();
            server.heldList = listOfTheScan.until;
            await scanAgain(wrapper);
            const readAgain = held();
            server.heldList = readAgain.until;
            server.refuse = 1;
            server.storesWhatItRefuses = true;

            await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
            await passTheDebounce();
            listOfTheScan.release();
            await settle();
            readAgain.release();
            await settle();

            expect(textOf(wrapper, 'EN', 'Label').element.value).toBe('Export of data');
            expect(bannerOf(wrapper)).toBe('');

            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();

            expect(textsSentLast(server)).toEqual({
                en: { label: 'Export of data' },
                fr: { label: 'Exportation' },
            });
        });

        test('all arrive where the operator left the page in between and came back', async () => {
            const { app, leave, comeBack } = appWithThePage();
            const { wrapper, server } = await open(kind, app);
            await openTexts(wrapper, 'EXPORT');
            const answer = held();
            server.held = answer.until;
            await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
            await passTheDebounce();
            await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
            await passTheDebounce();

            await leave();
            await comeBack();
            if (kind === 'quota') await tabNamed(wrapper, 'Quotas')?.trigger('click');
            await settle();
            await openTexts(wrapper, 'EXPORT');
            await textOf(wrapper, 'ES', 'Label').setValue('Exportación');
            await passTheDebounce();
            answer.release();
            await settle();

            expect(textsSentLast(server)).toEqual({
                en: { label: 'Export of data' },
                fr: { label: 'Exportation' },
                es: { label: 'Exportación' },
            });
            expect(textOf(wrapper, 'FR', 'Label').element.value).toBe('Exportation');
        });
    },
);

test('changes to two entries do not wait for each other', async () => {
    const { wrapper, server } = await open();
    const answer = held();
    server.held = answer.until;
    await openTexts(wrapper, 'EXPORT');
    await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
    await passTheDebounce();

    await openTexts(wrapper, 'IMPORT');
    await textOf(wrapper, 'EN', 'Label').setValue('Import of data');
    await passTheDebounce();

    expect(server.saves.map((save) => save.split(' ')[0])).toEqual(['EXPORT', 'IMPORT']);
    answer.release();
    await settle();
});

describe('a decision on an entry', () => {
    const decide = async (wrapper: VueWrapper, key: string) => {
        // SAFETY: the page's own handler, named by the test that keeps the first edit too;
        // the control that calls it opens a menu Quasar renders elsewhere.
        const page = wrapper.vm as ComponentPublicInstance & {
            onFeatureReview: (key: string, target: string) => void;
        };
        page.onFeatureReview(key, 'approved');
        await settle();
    };
    const approved = (wrapper: VueWrapper) =>
        wrapper
            .findAllComponents({ name: 'DiscoveryFeatureCard' })
            .filter((card) => card.props('feature').discoveryStatus === 'approved')
            .map((card) => card.props('feature').featureKey);

    test('that was refused names the entry, and the entry stays as it was', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;

        await decide(wrapper, 'EXPORT');

        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
        expect(approved(wrapper)).toEqual([]);
    });

    test('of which the first is refused and the second saved names only the first', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;

        await decide(wrapper, 'EXPORT');
        await decide(wrapper, 'IMPORT');

        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
        expect(bannerOf(wrapper)).not.toContain('IMPORT');
        expect(approved(wrapper)).toEqual(['IMPORT']);
    });

    test('refused twice for two entries names both', async () => {
        const { wrapper, server } = await open();
        server.refuse = 2;

        await decide(wrapper, 'EXPORT');
        await decide(wrapper, 'IMPORT');

        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT, IMPORT');
    });

    test('that goes through the second time is no longer named', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;

        await decide(wrapper, 'EXPORT');
        await decide(wrapper, 'EXPORT');

        expect(bannerOf(wrapper)).toBe('');
        expect(approved(wrapper)).toEqual(['EXPORT']);
    });

    test('that the server took although its answer failed is shown as taken, and as nothing else', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;
        server.storesWhatItRefuses = true;

        await decide(wrapper, 'EXPORT');

        expect(bannerOf(wrapper)).toBe('');
        expect(approved(wrapper)).toEqual(['EXPORT']);
    });

    test('stands, where a text sent before it is answered only after it', async () => {
        const { wrapper, server } = await open();
        await openTexts(wrapper, 'EXPORT');
        const answer = held();
        server.held = answer.until;
        await textOf(wrapper, 'EN', 'Label').setValue('Export of data');
        await passTheDebounce();

        await decide(wrapper, 'EXPORT');
        answer.release();
        await settle();

        expect(approved(wrapper)).toEqual(['EXPORT']);
    });

    test('is forgotten once the catalogue is read anew', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;
        await decide(wrapper, 'EXPORT');

        await scanAgain(wrapper);

        expect(bannerOf(wrapper)).toBe('');
    });

    test('is still named where reading the catalogue anew fails, beside that failure', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;
        await decide(wrapper, 'EXPORT');
        server.scan = async () => {
            throw REFUSED;
        };

        await scanAgain(wrapper);

        expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
        expect(bannerOf(wrapper)).toContain('Scan failed');
    });

    test('refused while the catalogue is read anew is named after it', async () => {
        const { wrapper, server } = await open();
        server.refuse = 1;
        await decide(wrapper, 'EXPORT');
        const scan = held();
        server.scan = () => scan.until;
        await scanAgain(wrapper);

        server.refuse = 1;
        await decide(wrapper, 'IMPORT');
        scan.release();
        await settle();

        expect(bannerOf(wrapper)).toContain('Not saved: IMPORT');
        expect(bannerOf(wrapper)).not.toContain('EXPORT');
    });
});

test('a refused text goes even where the entry cannot be read again', async () => {
    const { wrapper, server } = await open();
    await openTexts(wrapper, 'EXPORT');
    server.refuse = 1;
    server.readable = false;

    await textOf(wrapper, 'DE', 'Label').setValue('Refused');
    await passTheDebounce();

    expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
    expect(textOf(wrapper, 'DE', 'Label').element.value).toBe('Export');
});

test('a save refused after the operator typed on leaves the newer text, whose own save decides', async () => {
    const { wrapper, server } = await open();
    await openTexts(wrapper, 'EXPORT');
    server.refuse = 1;
    const answer = held();
    server.held = answer.until;

    await textOf(wrapper, 'DE', 'Label').setValue('First');
    await passTheDebounce();
    expect(server.saves).toHaveLength(1);
    await textOf(wrapper, 'DE', 'Label').setValue('First and more');
    answer.release();
    await settle();

    expect(textOf(wrapper, 'DE', 'Label').element.value).toBe('First and more');
    expect(bannerOf(wrapper)).toBe('');

    await passTheDebounce();
    expect(server.saves).toHaveLength(2);
    expect(textOf(wrapper, 'DE', 'Label').element.value).toBe('First and more');
    expect(bannerOf(wrapper)).toBe('');
});

test('a list read before another text was saved does not take that text back', async () => {
    const { wrapper, server } = await open();
    await openTexts(wrapper, 'EXPORT');
    const list = held();
    server.refuse = 1;
    server.heldList = list.until;

    await textOf(wrapper, 'EN', 'Label').setValue('Refused');
    await passTheDebounce();
    await textOf(wrapper, 'FR', 'Label').setValue('Exportation');
    await passTheDebounce();
    list.release();
    await settle();
    await textOf(wrapper, 'EN', 'Description').setValue('Everything as a file');
    await passTheDebounce();

    expect(server.saves).toHaveLength(3);
    expect(server.saves[2]).toContain('"fr":{"label":"Exportation"}');
    expect(server.saves[2]).toContain('Everything as a file');
});

describe('a text whose page was left before it was saved', () => {
    /** Types a text, leaves the page at once, and waits for the save. */
    async function leaveBehind(set: Partial<ServerState>): Promise<ServerState> {
        const { wrapper, server } = await open();
        await openTexts(wrapper, 'EXPORT');
        Object.assign(server, set);
        await textOf(wrapper, 'DE', 'Label').setValue('Ausfuhr');
        wrapper.unmount();
        await passTheDebounce();
        expect(server.saves).toEqual(['EXPORT {"label":"Ausfuhr"}']);
        return server;
    }

    test.each([
        ['', {}],
        [' and cannot be read again', { readable: false }],
    ])('and that is refused%s is named wherever the operator went', async (_and, set) => {
        const server = await leaveBehind({ refuse: 1, ...set });

        expect(server.said).toEqual([
            { kind: 'negative', text: 'Not saved: EXPORT', caption: 'Internal server error' },
        ]);
    });

    test.each([
        ['is saved', {}],
        ['is taken although its answer failed', { refuse: 1, storesWhatItRefuses: true }],
    ])('and that %s is not worth a word', async (_what, set) => {
        const server = await leaveBehind(set);

        expect(server.said).toEqual([]);
    });
});

test('a refusal the page itself names is not said a second time', async () => {
    const { wrapper, server } = await open();
    await openTexts(wrapper, 'EXPORT');
    server.refuse = 1;

    await textOf(wrapper, 'DE', 'Label').setValue('Refused');
    await passTheDebounce();

    expect(bannerOf(wrapper)).toContain('Not saved: EXPORT');
    expect(server.said).toEqual([]);
});
