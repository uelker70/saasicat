// The fields of the pricing page save themselves: when they are left or ENTER
// is pressed, never while somebody is still typing, for what stands there in
// between is public.

import { afterEach, describe, expect, test } from 'vitest';

import {
    badge,
    entry,
    field,
    leave,
    mountPricePage,
    openEntry,
    OTHER_PLAN,
    paste,
    PLAN,
    planRow,
    planVersion,
    pressEnter,
    pressNamed,
    settle,
    toggleRow,
    typeKeys,
    type PricePageOptions,
} from './support/price-page.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function open(options: PricePageOptions = {}, plan: typeof PLAN | null = PLAN) {
    const page = mountPricePage(options);
    mounted.push(page.wrapper);
    await openEntry(plan);
    return page;
}

const teaser = () => field('easer');
const trialDays = () => field('Free trial');
const cta = () => field('CTA');
const REFUSED = { status: 403, body: { message: 'The tax office said no' } };
const switchLanguage = async (locale: string) => {
    const pill = [...document.querySelectorAll<HTMLElement>('.sa-marketing-locale-pill-btn')].find(
        (candidate) => candidate.textContent?.trim().toLowerCase().startsWith(locale),
    );
    if (!pill) throw new Error(`no language ${locale}`);
    pill.click();
    await settle();
};

function gate() {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { held, release: () => release() };
}

// @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
describe('typing into a field', () => {
    test.each([
        ['the badge', () => badge(), 'Popular', { badge: 'Popular' }],
        ['the teaser', teaser, 'For larger teams', { description: 'For larger teams' }],
        ['the trial’s days', trialDays, '14', { trialDays: 14 }],
        ['the text of the button', cta, 'Start now', { ctaLabel: 'Start now' }],
    ])('%s: keeps the focus to the end, and is one save', async (_name, input, text, stored) => {
        const { writes } = await open();
        await typeKeys(input, text);
        expect(input().value).toBe(text);
        expect(writes).toEqual([]);
        await leave(input);
        expect(writes).toEqual([{ kind: 'update', at: 'v-pro-1/en', data: stored }]);
    });

    test('the plan’s name in another language', async () => {
        const { writes } = await open({ entries: [entry(), entry({ id: 'e-fr', locale: 'fr' })] });
        await switchLanguage('fr');
        await toggleRow();
        const name = () => field('lan name');
        await typeKeys(name, 'Équipe');
        await leave(name);
        expect(writes).toEqual([
            { kind: 'update', at: 'v-pro-1/fr', data: { displayLabel: 'Équipe' } },
        ]);
    });
});

// @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
describe('when a field is saved', () => {
    test('ENTER saves, and leaving it afterwards does not save again', async () => {
        const { writes } = await open();
        await typeKeys(badge, 'New');
        await pressEnter(badge);
        expect(writes).toHaveLength(1);
        expect(document.activeElement).toBe(badge());
        await leave(badge);
        expect(writes).toHaveLength(1);
    });

    test('ENTER and leaving at once are one save', async () => {
        const waiting = gate();
        const { writes } = await open({ hold: () => waiting.held });
        await typeKeys(badge, 'New');
        await pressEnter(badge);
        await leave(badge);
        waiting.release();
        await settle();
        expect(writes).toHaveLength(1);
    });

    test('ENTER in the teaser is a new line', async () => {
        const { writes } = await open();
        await typeKeys(teaser, 'One');
        await pressEnter(teaser);
        expect(writes).toEqual([]);
    });

    test('nothing changed, nothing sent', async () => {
        const { writes } = await open({ entries: [entry({ badge: 'New' })] });
        badge().focus();
        await leave(badge);
        await typeKeys(badge, 'New');
        await leave(badge);
        expect(writes).toEqual([]);
    });

    test('an emptied button text goes back to the automatic one', async () => {
        const { writes } = await open({ entries: [entry({ ctaLabel: 'Go' })] });
        await typeKeys(cta, '');
        await leave(cta);
        expect(writes[0]?.data).toEqual({ ctaLabel: null });
    });

    test('an emptied teaser goes back to the plan’s own description', async () => {
        const { writes } = await open({ entries: [entry({ description: 'Other' })] });
        await typeKeys(teaser, '');
        await leave(teaser);
        expect(writes[0]?.data).toEqual({ description: 'For teams' });
    });
});

describe('the days of the trial', () => {
    test.each(['0', '366', '1.5', ''])('"%s" is not sent, and says why', async (days) => {
        const { writes } = await open();
        await paste(trialDays, days);
        await leave(trialDays);
        expect(writes).toEqual([]);
        expect(field('Free trial').closest('.sa-marketing-expand-sec')?.textContent).toContain(
            'whole number from 1 to 365',
        );
    });

    test.each([
        ['1', 1],
        ['365', 365],
    ])('"%s" is sent', async (days, stored) => {
        const { writes } = await open();
        await typeKeys(trialDays, days);
        await leave(trialDays);
        expect(writes[0]?.data).toEqual({ trialDays: stored });
    });
});

describe('a plan that has no entry yet', () => {
    test('two fields in quick succession: one entry, which the second one adds to', async () => {
        const waiting = gate();
        const { writes, entries } = await open({
            entries: [],
            hold: (write) => (write.kind === 'create' ? waiting.held : undefined),
        });
        await typeKeys(teaser, 'For larger teams');
        await leave(teaser);
        await typeKeys(cta, 'Start');
        await leave(cta);
        waiting.release();
        await settle();

        expect(writes.map((write) => write.kind)).toEqual(['create', 'update']);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ description: 'For larger teams', ctaLabel: 'Start' });
    });

    test('a field and a switch: one entry too', async () => {
        const { writes, entries } = await open({ entries: [] });
        await typeKeys(badge, 'New');
        badge().blur();
        planRow().querySelectorAll<HTMLElement>('.q-toggle')[1]?.click();
        await settle();
        expect(writes.map((write) => write.kind)).toEqual(['create', 'update']);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ badge: 'New', highlight: true });
    });

    test('the field being typed into stays while the entry is created', async () => {
        const { entries } = await open({ entries: [] });
        await typeKeys(teaser, 'One');
        const next = cta();
        teaser().blur();
        next.focus();
        await settle();
        expect(document.activeElement).toBe(next);
        expect(entries).toHaveLength(1);
    });
});

// @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
describe('a draft that is still open when the page moves on', () => {
    test('another plan: stored for the one it was typed for', async () => {
        const { writes } = await open();
        await typeKeys(teaser, 'For Pro');
        await toggleRow(OTHER_PLAN);
        expect(writes).toEqual([
            { kind: 'update', at: 'v-pro-1/en', data: { description: 'For Pro' } },
        ]);
        expect(teaser().value).toBe('For teams');
    });

    test('another version: stored for the one it was typed for', async () => {
        const { writes } = await open({
            versions: [
                planVersion({ id: 'v-pro-1', validUntil: '2098-12-31T00:00:00.000Z' }),
                planVersion({ id: 'v-pro-2', version: 2, validFrom: '2099-01-01T00:00:00.000Z' }),
            ],
        });
        await typeKeys(teaser, 'For version one');
        document.querySelectorAll<HTMLElement>('.sa-marketing-version-tab')[1]?.click();
        await settle();
        expect(writes.map((write) => write.at)).toEqual(['v-pro-1/en']);
        expect(teaser().value).toBe('For teams');
    });

    test('another language: stored for the one it was typed for', async () => {
        const { writes } = await open();
        await typeKeys(badge, 'Popular');
        await switchLanguage('fr');
        expect(writes).toEqual([{ kind: 'update', at: 'v-pro-1/en', data: { badge: 'Popular' } }]);
        expect(badge().value).toBe('');
    });

    test('another tab, and the page itself', async () => {
        const page = await open();
        await typeKeys(badge, 'One');
        pressNamed('Preview', '.sa-marketing');
        await settle();
        expect(page.writes).toHaveLength(1);
        pressNamed('Manage', '.sa-marketing');
        await settle();
        await typeKeys(badge, 'Two');
        mounted.pop()?.unmount();
        await settle();
        expect(page.writes.map((write) => write.data)).toEqual([
            { badge: 'One' },
            { badge: 'Two' },
        ]);
    });
});

// @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
describe('a save that is refused', () => {
    test('leaves the entry in its field, with the reason beside it', async () => {
        await open({ refuse: () => REFUSED });
        await typeKeys(teaser, 'For Pro');
        await leave(teaser);
        expect(teaser().value).toBe('For Pro');
        const reason = document.getElementById(teaser().getAttribute('aria-describedby') ?? '');
        expect(reason?.textContent).toContain('The tax office said no');
        expect(teaser().getAttribute('aria-invalid')).toBe('true');
    });

    test('is tried again with ENTER, and the reason goes once it is stored', async () => {
        const refusals = [REFUSED];
        const { entries } = await open({ refuse: () => refusals.shift() });
        await typeKeys(badge, 'New');
        await pressEnter(badge);
        expect(badge().getAttribute('aria-invalid')).toBe('true');
        await pressEnter(badge);
        expect(entries[0]?.badge).toBe('New');
        expect(badge().getAttribute('aria-invalid')).not.toBe('true');
    });

    test('after the page moved on is said where the operator is, and the entry waits', async () => {
        const { said } = await open({ refuse: () => REFUSED });
        await typeKeys(teaser, 'For Pro');
        await toggleRow(OTHER_PLAN);
        expect(said).toEqual([
            { kind: 'negative', message: expect.stringContaining('The tax office said no') },
        ]);
        expect(said[0]?.message).toContain('Pro');
        await toggleRow(PLAN);
        expect(teaser().value).toBe('For Pro');
    });
});

// @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
describe('what was not stored is said once its field is out of sight', () => {
    test('a badge refused while the language is switched', async () => {
        const { said } = await open({ refuse: () => REFUSED });
        await typeKeys(badge, 'Popular');
        await switchLanguage('fr');

        expect(said).toEqual([
            {
                kind: 'negative',
                message: 'Pro: not stored. The tax office said no',
            },
        ]);
    });

    const NOT_DAYS = 'Pro: not stored. Please give a whole number from 1 to 365.';
    const typeWrongDays = async () => {
        await paste(trialDays, '400');
        await leave(trialDays);
    };

    test.each([
        ['another plan opened', () => toggleRow(OTHER_PLAN)],
        ['another language', () => switchLanguage('fr')],
        [
            'another tab',
            async () => {
                pressNamed('Preview', '.sa-marketing');
                await settle();
            },
        ],
        [
            'the page left',
            async () => {
                mounted.pop()?.unmount();
                await settle();
            },
        ],
    ])('days that are none, then %s', async (_where, goOn) => {
        const { said, writes } = await open();
        await typeWrongDays();
        expect(said).toEqual([]);
        await goOn();

        expect(said.map(({ message }) => message)).toEqual([NOT_DAYS]);
        expect(writes).toEqual([]);
    });

    test('is not said again before it is typed into again', async () => {
        const { said } = await open();
        await typeWrongDays();
        await toggleRow(OTHER_PLAN);
        await toggleRow(PLAN);
        expect(trialDays().value).toBe('400');
        await toggleRow(OTHER_PLAN);
        expect(said).toHaveLength(1);

        await toggleRow(PLAN);
        await typeWrongDays();
        await toggleRow(OTHER_PLAN);
        expect(said).toHaveLength(2);
    });

    test('corrected before going on: nothing is said', async () => {
        const { said, writes } = await open();
        await typeWrongDays();
        await typeKeys(trialDays, '40');
        await leave(trialDays);
        await toggleRow(OTHER_PLAN);

        expect(said).toEqual([]);
        expect(writes).toHaveLength(1);
    });
});

describe('an entry somebody else removed meanwhile', () => {
    test('is refused once, and written anew by the next attempt', async () => {
        const { entries, writes } = await open();
        entries.length = 0;
        await typeKeys(badge, 'New');
        await pressEnter(badge);
        expect(badge().getAttribute('aria-invalid')).toBe('true');
        expect(entries).toEqual([]);

        await pressEnter(badge);
        expect(writes.map((write) => write.kind)).toEqual(['create']);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ badge: 'New', targetVersionId: 'v-pro-1' });
    });

    test('any other refusal keeps writing to the entry there is', async () => {
        const refusals = [REFUSED];
        const { writes } = await open({ refuse: () => refusals.shift() });
        await typeKeys(badge, 'New');
        await pressEnter(badge);
        await pressEnter(badge);
        expect(writes.map((write) => write.kind)).toEqual(['update', 'update']);
    });
});

describe('the top features', () => {
    const list = [{ label: 'Exports', strong: 'all' }];
    const labels = () =>
        [...document.querySelectorAll<HTMLInputElement>('.sa-marketing-tf-label input')].at(0) ??
        fail();
    const strong = () =>
        [...document.querySelectorAll<HTMLInputElement>('.sa-marketing-tf-strong input')].at(0) ??
        fail();
    const fail = (): never => {
        throw new Error('no top feature');
    };

    test('from one field to the next keeps the focus', async () => {
        const { writes } = await open({ entries: [entry({ topFeatures: list })] });
        await typeKeys(labels, 'Imports');
        labels().blur();
        strong().focus();
        await settle();
        expect(document.activeElement).toBe(strong());
        expect(writes[0]?.data).toEqual({ topFeatures: [{ label: 'Imports', strong: 'all' }] });
    });

    test('left as they are, nothing is sent', async () => {
        const { writes } = await open({ entries: [entry({ topFeatures: list })] });
        labels().focus();
        await leave(labels);
        expect(writes).toEqual([]);
    });

    test('another version shows its own, and none are written to it', async () => {
        const { writes } = await open({
            versions: [
                planVersion({ id: 'v-pro-1', validUntil: '2098-12-31T00:00:00.000Z' }),
                planVersion({ id: 'v-pro-2', version: 2, validFrom: '2099-01-01T00:00:00.000Z' }),
            ],
            entries: [entry({ topFeatures: list })],
        });
        await typeKeys(labels, 'Imports');
        document.querySelectorAll<HTMLElement>('.sa-marketing-version-tab')[1]?.click();
        await settle();
        expect(writes.map((write) => write.at)).toEqual(['v-pro-1/en']);
        expect(document.querySelectorAll('.sa-marketing-tf-row')).toHaveLength(0);
    });

    // @requirement SC-UI-037 — A field of the pricing page is stored when it is left, not while it is typed into
    describe('refused', () => {
        const REASON = 'Pro: not stored. The tax office said no';
        const reasonAtTheList = () => {
            const group = document.querySelector('.sa-marketing-tf-list');
            const id = group?.getAttribute('aria-describedby');
            return id ? document.getElementById(id)?.textContent?.trim() : undefined;
        };
        const refusing = (refuse: PricePageOptions['refuse'] = () => REFUSED) =>
            open({ entries: [entry({ topFeatures: list })], refuse });

        test('stay in their fields with the reason beside them, whatever is switched next', async () => {
            const { said } = await refusing((write) =>
                write.data.topFeatures ? REFUSED : undefined,
            );
            await typeKeys(labels, 'Imports');
            await leave(labels);
            expect(reasonAtTheList()).toBe('The tax office said no');
            planRow().querySelectorAll<HTMLElement>('.q-toggle')[1]?.click();
            await settle();

            expect(labels().value).toBe('Imports');
            expect(reasonAtTheList()).toBe('The tax office said no');
            expect(said).toEqual([]);
        });

        test('are tried again when a field is left again, and the reason goes', async () => {
            const refusals = [REFUSED];
            const { entries } = await refusing(() => refusals.shift());
            await typeKeys(labels, 'Imports');
            await leave(labels);
            expect(reasonAtTheList()).toBe('The tax office said no');
            labels().focus();
            await leave(labels);

            expect(reasonAtTheList()).toBeUndefined();
            expect(entries[0]?.topFeatures).toEqual([{ label: 'Imports', strong: 'all' }]);
        });

        test('and set back to what is stored: nothing is sent, and the reason goes', async () => {
            const { writes } = await refusing();
            await typeKeys(labels, 'Imports');
            await leave(labels);
            expect(reasonAtTheList()).toBe('The tax office said no');
            await typeKeys(labels, 'Exports');
            await leave(labels);

            expect(reasonAtTheList()).toBeUndefined();
            expect(writes).toHaveLength(1);
        });

        test('while the page is left: said, naming the plan', async () => {
            const waiting = gate();
            const { said } = await open({
                entries: [entry({ topFeatures: list })],
                refuse: () => REFUSED,
                hold: () => waiting.held,
            });
            await typeKeys(labels, 'Imports');
            await leave(labels);
            mounted.pop()?.unmount();
            waiting.release();
            await settle();

            expect(said.map(({ message }) => message)).toEqual([REASON]);
        });

        test('while another plan is opened: said once, and they wait there', async () => {
            const { said, writes } = await refusing();
            await typeKeys(labels, 'Imports');
            await toggleRow(OTHER_PLAN);
            expect(said.map(({ message }) => message)).toEqual([REASON]);
            await toggleRow(PLAN);
            expect(labels().value).toBe('Imports');
            await toggleRow(OTHER_PLAN);

            expect(said).toHaveLength(1);
            expect(writes).toHaveLength(1);
        });
    });
});

test('a switch refused after the page was left is said, naming the plan', async () => {
    const waiting = gate();
    const { said } = await open({ refuse: () => REFUSED, hold: () => waiting.held });
    planRow().querySelectorAll<HTMLElement>('.q-toggle')[1]?.click();
    await settle();
    mounted.pop()?.unmount();
    waiting.release();
    await settle();

    expect(said.map(({ message }) => message)).toEqual(['Pro: not stored. The tax office said no']);
});

test('a language that cannot be read is said, and nothing can be written over it', async () => {
    await open({ unreadable: (locale) => locale === 'fr' }, null);
    await switchLanguage('fr');
    expect(document.querySelector('.sa-marketing-banner--error')).not.toBeNull();
    expect(badge().disabled).toBe(true);
});

// @requirement SC-UI-005 — A failure appears where the person was looking
test('versions that cannot be read are said to be that, not to be missing', async () => {
    await open({ versionsUnreadable: () => true }, null);
    expect(document.querySelector('.sa-marketing')?.textContent).toContain('Down for now');
    expect(planRow().textContent).toContain('versions unknown');
    expect(planRow().textContent).not.toContain('no version');
});

// @requirement SC-UI-005 — A failure appears where the person was looking
test('versions of one plan that cannot be read leave the other to be worked on', async () => {
    const page = await open({ versionsUnreadable: () => true }, OTHER_PLAN);
    await paste(() => badge(OTHER_PLAN), 'New');
    await leave(() => badge(OTHER_PLAN));
    expect(page.writes).toMatchObject([{ at: 'v-max-1/en', data: { badge: 'New' } }]);
});
