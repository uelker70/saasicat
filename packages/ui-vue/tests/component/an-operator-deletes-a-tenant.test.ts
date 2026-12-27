// The operator deletes a tenant from its page: where the button stands, what
// the dialog shows before it asks for anything, what it asks for, what is sent
// behind the second factor, and what is left on screen when the server says no.
//
// Mounted through a router, the way an app mounts the page, against a stubbed
// registry: the test says what the server answers, clicks and types as the
// operator does, and reads what they are shown and what is sent.

import { afterEach, describe, expect, test } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import {
    OPERATOR_DELETION_CATEGORIES,
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    TENANT_DELETION_ERROR_CODES,
    type AdminTenantDeletion,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type PlatformErrorBody,
} from '@saasicat/core';

import { AdminError } from '../../src/client/admin-error.js';
import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { dialog, enterTheCode, fieldOf, settle, typeInto } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

const CODE = '123456';
const DAY = '2026-12-01';
const DIGEST = '1'.repeat(64);
const OTHER_DIGEST = '2'.repeat(64);

const TENANT = { id: 't-1', slug: 'wien', name: 'Wien', isActive: true, users: [] };

type Status = AdminTenantDeletion['status'];
const deletionOf = (status: Status): AdminTenantDeletion => ({
    tenantId: 't-1',
    status,
    record: null,
});
const PILOT = { reason: 'pilot' } as const;
const PILOT_UNKNOWN = { reason: 'pilot-unknown' } as const;
const SUSPENDED = { reason: 'suspended' } as const;
const CONTRACT = { reason: 'contract-runs-past-end' } as const;
const UNMARKED = { reason: 'installation-unmarked', expected: 'ahp-prod' } as const;

const SCHEDULED = deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy: [] });
const DUE = deletionOf({ kind: 'due', deletesOn: DAY });
const HELD = deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [PILOT] });

const STARTED = '2026-11-10T09:00:00.000Z';
const BEGUN = { tenantId: 't-1', deletesOn: DAY, startedAt: STARTED };
const COUNTS = { subscriber: 1, contracts: 2, charges: 5, invoices: 3, payments: 3, credits: 0 };
/** The deletion as the page reads it once the operator has begun it. */
const RUNNING: AdminTenantDeletion = {
    tenantId: 't-1',
    status: {
        kind: 'running',
        deletesOn: DAY,
        startedAt: STARTED,
        storesErased: 0,
        storesTotal: 1,
        lastFailure: null,
    },
    record: {
        exportOfferedFrom: '2026-10-31T23:00:00.000Z',
        exportBlockedBySuspension: false,
        announcedOn: '2026-10-31',
        keep: [],
        stores: [{ store: 'files', position: 0, countedAt: null, counts: [], erasedAt: null }],
        commercialBefore: COUNTS,
        commercialAfter: null,
        startedAt: STARTED,
        closedAt: null,
        attempts: 0,
        lastFailure: null,
        byOperator: {
            category: 'abuse',
            reason: 'Spam',
            confirmedAt: STARTED,
            confirmedDays: { until: '2026-11-09', from: '2026-11-10' },
        },
        heldPastDay: null,
        resumptions: [],
        reminders: [],
        downloads: [],
    },
};

const ALLOWED: AdminTenantDeletionPreviewAllowed = {
    tenant: { id: 't-1', slug: 'wien', name: 'Wien' },
    deletesOn: DAY,
    dayHasCome: false,
    heldBy: [],
    heldPastDay: null,
    exportOfferedFrom: '2026-10-31T23:00:00.000Z',
    exportBlockedBySuspension: false,
    downloads: [{ at: '2026-11-03T10:00:00.000Z', size: 48_000_000, by: 'tenant-admin' }],
    refusal: null,
    uncharged: { due: [], awaitingRenewal: [], upToPlanChange: false },
    keep: [],
    categories: ['abuse', 'authority-order', 'tenant-request', 'other-legal'],
    digest: DIGEST,
};
const HELD_PREVIEW: AdminTenantDeletionPreviewAllowed = {
    ...ALLOWED,
    dayHasCome: true,
    heldBy: [PILOT],
    categories: OPERATOR_DELETION_CATEGORIES,
};

function refusedOf(refusal: PlatformErrorBody): AdminTenantDeletionPreview {
    const {
        uncharged: _uncharged,
        keep: _keep,
        categories: _categories,
        digest: _digest,
        ...shown
    } = ALLOWED;
    return { ...shown, refusal };
}

const LEFT_TO_THE_RUN = {
    code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_LEFT_TO_THE_RUN,
    message: 'left to the run',
    params: { deletesOn: DAY },
    dayParams: ['deletesOn'],
};
const changedTo = (preview: AdminTenantDeletionPreview) =>
    new AdminError({
        status: 409,
        code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_PREVIEW_CHANGED,
        body: {
            code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_PREVIEW_CHANGED,
            message: 'changed',
            preview,
        },
    });
const KEEP_NOT_ANSWERED = new AdminError({
    status: 503,
    code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_KEEP_NOT_ANSWERED,
    body: { code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_KEEP_NOT_ANSWERED },
});

const SERVING = { 'deletions.read': true, 'deletions.deleteNow': true };

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** One answer after another, the last one staying; an `Error` is thrown, a promise awaited. */
function answering<T>(answers: readonly (T | Error | Promise<T>)[]): () => Promise<T> {
    const left = [...answers];
    return async () => {
        const next = left.length > 1 ? left.shift() : left[0];
        if (next === undefined) throw new Error('test fixture: nothing to answer with');
        if (next instanceof Error) throw next;
        return next;
    };
}

/** The page of `wien`, every request of the deletion recorded. */
async function mountPage({
    capabilities = SERVING,
    deletions = [SCHEDULED, RUNNING],
    previews = [ALLOWED],
    answers = [BEGUN],
    locale = 'en',
}: {
    capabilities?: Record<string, boolean>;
    deletions?: (AdminTenantDeletion | null | Promise<AdminTenantDeletion>)[];
    previews?: (AdminTenantDeletionPreview | Error | Promise<AdminTenantDeletionPreview>)[];
    answers?: (typeof BEGUN | Error | Promise<typeof BEGUN>)[];
    locale?: string;
} = {}) {
    const calls: unknown[][] = [];
    const notices: [string, string][] = [];
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/admin/tenants/:slug', component: TenantDetailPage },
            { path: '/:rest(.*)', component: { template: '<div />' } },
        ],
    });
    await router.push('/admin/tenants/wien');
    await router.isReady();
    const stands = [...deletions];
    const previewed = answering(previews);
    const begun = answering(answers);
    // SAFETY: the three keys are the symbols the page injects its manifest, its
    // notify port and its language under, typed as Vue's injection keys rather
    // than as symbols.
    const manifestKey = SUPER_ADMIN_MANIFEST_KEY as symbol;
    // SAFETY: as above, for the notify port.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    // SAFETY: as above, for the language.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const wrapper = mountWithQuasar(defineComponent({ template: '<router-view />' }), {
        attachTo: document.body,
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    tenants: {
                        detail: async (slug: string) => {
                            calls.push(['detail', slug]);
                            return { ...TENANT, slug };
                        },
                        deletion: async () => (stands.length > 1 ? stands.shift() : stands[0]),
                        previewDeletion: async (...args: unknown[]) => {
                            calls.push(['preview', ...args]);
                            return previewed();
                        },
                        deleteNow: async (...args: unknown[]) => {
                            calls.push(['delete', ...args]);
                            return begun();
                        },
                    },
                }),
                [manifestKey]: () => ({ capabilities }),
                [notifyKey]: (kind: string, message: string) => notices.push([kind, message]),
                [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    const section = () => wrapper.find('.sa-tenant-deletion');
    // A button's label, without the name of its icon.
    const offered = () =>
        section()
            .findAll('button')
            .map((button) => button.find('.block').text());
    const open = async () => {
        await section().get('button').trigger('click');
        await settle();
    };
    return { wrapper, router, calls, notices, section, offered, open };
}

const shown = () => dialog().node?.textContent ?? '';
const buttons = () =>
    [...(dialog().node?.querySelectorAll('.sa-dialog__actions button') ?? [])].map((button) =>
        button.textContent?.trim(),
    );
const kinds = () => [...(dialog().node?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
const chosen = () =>
    kinds()
        .filter((kind) => kind.getAttribute('aria-checked') === 'true')
        .map((kind) => kind.getAttribute('aria-label') ?? kind.textContent?.trim());
async function choose(label: string): Promise<void> {
    const kind = kinds().find(
        (each) => (each.getAttribute('aria-label') ?? each.textContent)?.trim() === label,
    );
    if (!kind) throw new Error(`no kind of reason ${label}`);
    kind.click();
    await nextTick();
}
const NAME = "To confirm, type the tenant's name";

/** Chooses a kind, writes a reason and types the name, as the operator does. */
async function fillIn({ kind = 'Abuse', reason = 'Spam', name = 'Wien' } = {}): Promise<void> {
    await choose(kind);
    await typeInto('Reason', reason);
    await typeInto(NAME, name);
}
const typedBack = () => [chosen(), fieldOf('Reason').value, fieldOf(NAME).value];

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('the button at the tenant’s deletion', () => {
    test.each([
        ['before its day', SCHEDULED, 'Delete early …'],
        ['past its day, held by a pilot', HELD, 'Delete now …'],
        [
            'past its day, where nobody can tell whether it is a pilot, and suspended',
            deletionOf({
                kind: 'halted',
                deletesOn: DAY,
                heldBy: [PILOT_UNKNOWN, SUSPENDED],
            }),
            'Delete now …',
        ],
    ])('%s it is there', async (_what, deletion, label) => {
        const { offered } = await mountPage({ deletions: [deletion] });

        expect(offered()).toEqual([label]);
    });

    test.each([
        ['without the capability', SCHEDULED, { 'deletions.read': true }],
        ['where the next run deletes it', DUE, SERVING],
        [
            'in a database marked as no installation, before its day',
            deletionOf({ kind: 'scheduled', deletesOn: DAY, wouldBeHeldBy: [UNMARKED] }),
            SERVING,
        ],
        ['once it has begun', RUNNING, { ...SERVING }],
    ])('%s there is none', async (_what, deletion, capabilities) => {
        const { section, offered } = await mountPage({ deletions: [deletion], capabilities });

        expect(section().exists()).toBe(true);
        expect(offered()).toEqual([]);
    });

    test('a pilot with a contract ahead: no button, and each reason says what to do', async () => {
        const { section, offered } = await mountPage({
            deletions: [deletionOf({ kind: 'halted', deletesOn: DAY, heldBy: [CONTRACT, PILOT] })],
        });

        expect(offered()).toEqual([]);
        const reasons = section()
            .findAll('li')
            .map((line) => line.text());
        expect(reasons).toHaveLength(2);
        expect(reasons[1]).toContain('the next run deletes the tenant without another reminder');
    });

    test('a tenant no end decides a deletion for has no such section', async () => {
        const { section } = await mountPage({ deletions: [null] });

        expect(section().exists()).toBe(false);
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what the dialog shows before it asks', () => {
    test('while the preview is read it says so, and offers nothing to confirm', async () => {
        let answer: (preview: AdminTenantDeletionPreview) => void = () => undefined;
        const { open } = await mountPage({
            previews: [
                new Promise((resolve) => {
                    answer = resolve;
                }),
            ],
        });
        await open();

        expect(dialog().node?.querySelector('[role="status"]')?.textContent).toContain('Loading');
        expect(buttons()).toEqual(['Cancel', 'Delete the tenant']);
        expect(dialog().submit?.disabled).toBe(true);
        answer(ALLOWED);
        await settle();
        expect(buttons()).toEqual(['Cancel', 'Delete the tenant']);
        expect(dialog().submit?.disabled).toBe(true);
    });

    test('first what happens and what the tenant has not fetched, then the questions', async () => {
        const { open } = await mountPage({
            previews: [
                {
                    ...ALLOWED,
                    downloads: [],
                    exportBlockedBySuspension: true,
                    keep: [{ category: 'invoices', count: 1204, labels: { en: 'Invoices' } }],
                },
            ],
        });
        await open();

        const inOrder = [
            'Delete the tenant early',
            'the next run erases its data. That cannot be undone.',
            'The tenant has not downloaded its export yet.',
            'A suspension kept the export from being taken for a while.',
            'Announced deletion day',
            '12/01/2026',
            'Invoices: 1,204',
            'Kind of reason',
            'Reason',
            'To confirm, type the tenant',
        ].map((part) => shown().indexOf(part));
        expect(inOrder).not.toContain(-1);
        expect(inOrder).toEqual(inOrder.toSorted((a, b) => a - b));
    });

    // @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
    test('an amount that is not charged yet, in its own currency, before the questions', async () => {
        const uncharged = {
            due: [
                { currency: 'CHF', amountNet: 49.5 },
                { currency: 'EUR', amountNet: 9 },
            ],
            awaitingRenewal: [{ currency: 'CHF', amountNet: 20 }],
            upToPlanChange: false,
        };
        const { open } = await mountPage({ previews: [{ ...ALLOWED, uncharged }] });
        await open();

        const inOrder = [
            'Not charged yet: CHF 49.50 net. The deletion loses this amount.',
            'Not charged yet: €9 net. The deletion loses this amount.',
            'For the time that is missing, CHF 20 net is not charged yet',
            'Kind of reason',
        ].map((part) => shown().replaceAll('\u00a0', ' ').indexOf(part));
        expect(inOrder).not.toContain(-1);
        expect(inOrder).toEqual(inOrder.toSorted((a, b) => a - b));
    });

    test('of a held tenant: what holds it, and that the day has come', async () => {
        const { open } = await mountPage({
            deletions: [HELD],
            previews: [{ ...HELD_PREVIEW, heldBy: [PILOT, SUSPENDED] }],
        });
        await open();

        expect(shown()).toContain('Delete the tenant now');
        expect(shown()).toContain('12/01/2026, which has come');
        expect(shown()).toContain("The tenant's subscription is a pilot.");
        expect(shown()).toContain('The tenant is suspended.');
        expect(shown()).not.toContain('without another reminder');
    });

    test('a preview that cannot be read is said, and read again on request', async () => {
        const { open, calls } = await mountPage({ previews: [KEEP_NOT_ANSWERED, ALLOWED] });
        await open();

        expect(shown()).toContain('What the deletion would do could not be read.');
        expect(shown()).toContain(
            'The application did not say what this tenant has to keep itself',
        );
        expect(buttons()).toEqual(['Cancel', 'Delete the tenant']);
        expect(dialog().submit?.disabled).toBe(true);
        [...(dialog().node?.querySelectorAll<HTMLElement>('button') ?? [])]
            .find((button) => button.textContent === 'Retry')
            ?.click();
        await settle();

        expect(calls.filter(([what]) => what === 'preview')).toHaveLength(2);
        expect(kinds()).toHaveLength(4);
    });

    test('a tenant that cannot be deleted by hand now: the sentence, and no form', async () => {
        const { open, offered } = await mountPage({
            deletions: [HELD, DUE],
            previews: [refusedOf(LEFT_TO_THE_RUN)],
        });
        await open();

        expect(shown()).toContain('The deletion day, 12/01/2026, has come and nothing holds');
        expect(kinds()).toEqual([]);
        expect(dialog().node?.querySelector('input, textarea')).toBeNull();
        expect(buttons()).toEqual(['Cancel', 'Delete the tenant']);
        expect(dialog().submit?.disabled).toBe(true);
        expect(offered()).toEqual([]);
    });

    test('in German, all of it in German', async () => {
        const { open, offered } = await mountPage({
            locale: 'de',
            deletions: [HELD],
            previews: [{ ...HELD_PREVIEW, downloads: [] }],
        });
        expect(offered()).toEqual(['Jetzt löschen …']);
        await open();

        for (const part of [
            'Mandanten jetzt löschen',
            'der nächste Lauf löscht seine Daten. Das lässt sich nicht rückgängig machen.',
            'Der Mandant hat seinen Export noch nicht heruntergeladen.',
            '01.12.2026, erreicht',
            'Das Abonnement des Mandanten ist ein Pilot.',
            'Nichts genannt.',
            'Löschtag ist erreicht',
            'Bitte keine Person nennen.',
            'Zur Bestätigung den Namen des Mandanten eingeben: Wien',
            '0 von 500 Zeichen',
        ]) {
            expect(shown()).toContain(part);
        }
        expect(buttons()).toEqual(['Abbrechen', 'Mandanten löschen']);
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what the operator gives', () => {
    test('the kinds the preview offers and no others, none of them chosen', async () => {
        const { open } = await mountPage();
        await open();

        expect(kinds().map((kind) => kind.getAttribute('aria-label'))).toEqual([
            'Abuse',
            'Order of an authority',
            'Request of the tenant',
            'Other legal reason',
        ]);
        expect(chosen()).toEqual([]);
    });

    test('the only kind there is stands chosen', async () => {
        const { open } = await mountPage({
            deletions: [HELD],
            previews: [{ ...HELD_PREVIEW, categories: ['due'] }],
        });
        await open();

        expect(chosen()).toEqual(['Deletion day has come']);
    });

    test('each of the three is needed: the kind, the reason and the name', async () => {
        const { open } = await mountPage();
        await open();
        expect(dialog().submit?.disabled).toBe(true);

        await choose('Abuse');
        await typeInto('Reason', 'Spam');
        expect(dialog().submit?.disabled).toBe(true);
        await typeInto(NAME, 'wien');
        expect(dialog().submit?.disabled).toBe(true);
        await typeInto(NAME, 'Wien');
        expect(dialog().submit?.disabled).toBe(false);
        await typeInto('Reason', '   ');
        expect(dialog().submit?.disabled).toBe(true);
    });

    test('the reason is counted as it is kept, and a longer one is not cut but said', async () => {
        const { open } = await mountPage();
        await open();
        await fillIn({ reason: '\u{1F5D1}'.repeat(OPERATOR_DELETION_REASON_MAX_LENGTH) });

        expect(shown()).toContain('500 of 500 characters');
        expect(dialog().submit?.disabled).toBe(false);
        expect(fieldOf('Reason').getAttribute('maxlength')).toBeNull();

        await typeInto('Reason', 'a'.repeat(OPERATOR_DELETION_REASON_MAX_LENGTH + 1));
        expect(shown()).toContain('501 of 500 characters');
        expect(shown()).toContain('The reason may have 500 characters at most.');
        expect(dialog().submit?.disabled).toBe(true);
    });

    test('every field says what it is and what to mind to whoever cannot see it', async () => {
        const { open } = await mountPage();
        await open();
        const describedBy = (element: Element | null | undefined) =>
            document.getElementById(element?.getAttribute('aria-describedby') ?? '')?.textContent;
        const labelOf = (input: HTMLElement) =>
            document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim();

        expect(
            dialog().node?.querySelector('[role="radiogroup"]')?.getAttribute('aria-label'),
        ).toBe('Kind of reason');
        expect(labelOf(fieldOf('Reason'))).toMatch(/^Reason/);
        expect(describedBy(fieldOf('Reason'))).toContain('Please name no person.');
        expect(labelOf(fieldOf(NAME))).toContain(`${NAME}: Wien`);
        expect(describedBy(fieldOf(NAME))).toBe('Capitals count.');
    });

    test('the first thing focused is the dialog, not the field at its end', async () => {
        const { open } = await mountPage();
        await open();
        await new Promise((resolve) => setTimeout(resolve, 350));

        const focused = document.activeElement;
        expect(focused?.closest('.q-dialog')).toBeTruthy();
        expect(focused?.matches('input, textarea, [role="radio"]')).toBe(false);
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('confirming', () => {
    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('asks for the second factor, sends what was shown and given, and the page says it has begun', async () => {
        const { open, calls, notices, section, offered } = await mountPage();
        await open();
        await fillIn({ reason: 'Spam, reported twice' });

        dialog().submit?.click();
        await settle();
        expect(document.querySelector('.mfa-card')?.textContent).toContain('Delete tenant “Wien”.');
        expect(calls.some(([what]) => what === 'delete')).toBe(false);
        await enterTheCode(CODE);

        expect(calls.filter(([what]) => what === 'delete')).toEqual([
            [
                'delete',
                'wien',
                {
                    previewDigest: DIGEST,
                    typedName: 'Wien',
                    category: 'abuse',
                    reason: 'Spam, reported twice',
                },
                CODE,
            ],
        ]);
        expect(notices).toEqual([
            ['positive', 'The deletion of tenant “Wien” has begun. The next run erases its data.'],
        ]);
        expect(section().text()).toContain('Begun by the operator on');
        expect(section().text()).toContain("The next run erases the tenant's data.");
        expect(offered()).toEqual([]);
        expect(calls.filter(([what]) => what === 'detail')).toHaveLength(2);
    });

    test('afterwards focus is at the deletion, whose button is gone', async () => {
        const { open, section, wrapper } = await mountPage();
        const button = section().get('button').element;
        if (button instanceof HTMLElement) button.focus();
        await open();
        await fillIn();
        dialog().submit?.click();
        await enterTheCode(CODE);
        await new Promise((resolve) => setTimeout(resolve, 700));

        expect(wrapper.element.ownerDocument.activeElement).toBe(section().element);
    });

    test('a button that goes while it has focus hands it to the deletion', async () => {
        let answer: (deletion: AdminTenantDeletion) => void = () => undefined;
        const later = new Promise<AdminTenantDeletion>((resolve) => {
            answer = resolve;
        });
        const { open, section } = await mountPage({ deletions: [SCHEDULED, later] });
        await open();
        await fillIn();
        dialog().submit?.click();
        await enterTheCode(CODE);
        await new Promise((resolve) => setTimeout(resolve, 700));
        const button = section().get('button').element;
        if (button instanceof HTMLElement) button.focus();
        expect(document.activeElement).toBe(button);

        answer(RUNNING);
        await settle();

        expect(document.activeElement).toBe(section().element);
    });

    test('stepping back from the second factor leaves everything typed as it was', async () => {
        const { open, calls } = await mountPage();
        await open();
        await fillIn();

        dialog().submit?.click();
        await settle();
        document.querySelector<HTMLElement>('.mfa-card button')?.click();
        await settle();

        expect(calls.some(([what]) => what === 'delete')).toBe(false);
        expect(typedBack()).toEqual([['Abuse'], 'Spam', 'Wien']);
        expect(dialog().submit?.disabled).toBe(false);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('what changed since is shown in its place and said so; kind, reason and name stay', async () => {
        const { open, calls } = await mountPage({
            deletions: [SCHEDULED],
            answers: [changedTo({ ...ALLOWED, downloads: [], digest: OTHER_DIGEST }), BEGUN],
        });
        await open();
        await fillIn();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(shown()).toContain('What was shown of this deletion has changed since.');
        expect(shown()).toContain('The tenant has not downloaded its export yet.');
        expect(typedBack()).toEqual([['Abuse'], 'Spam', 'Wien']);

        dialog().submit?.click();
        await enterTheCode(CODE);
        expect(calls.at(-2)?.[2]).toMatchObject({ previewDigest: OTHER_DIGEST });
    });

    test('a tenant renamed meanwhile has its new name typed, and nothing else again', async () => {
        const { open } = await mountPage({
            deletions: [SCHEDULED],
            answers: [
                changedTo({
                    ...ALLOWED,
                    tenant: { ...ALLOWED.tenant, name: 'Wien Nord' },
                    digest: OTHER_DIGEST,
                }),
            ],
        });
        await open();
        await fillIn();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(shown()).toContain(`${NAME}: Wien Nord`);
        expect(typedBack()).toEqual([['Abuse'], 'Spam', '']);
        expect(dialog().submit?.disabled).toBe(true);
        await typeInto(NAME, 'Wien Nord');
        expect(dialog().submit?.disabled).toBe(false);
    });

    test('a tenant that cannot be deleted any more: the sentence in place of the form', async () => {
        const { open, offered } = await mountPage({
            deletions: [HELD, DUE],
            previews: [HELD_PREVIEW],
            answers: [
                new AdminError({ status: 409, code: LEFT_TO_THE_RUN.code, body: LEFT_TO_THE_RUN }),
            ],
        });
        await open();
        await fillIn({ kind: 'Deletion day has come' });
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(shown()).toContain('The deletion day, 12/01/2026, has come and nothing holds');
        expect(kinds()).toEqual([]);
        expect(buttons()).toEqual(['Cancel', 'Delete the tenant']);
        expect(dialog().submit?.disabled).toBe(true);
        expect(offered()).toEqual([]);
    });

    test.each([
        [
            'the application does not say what the tenant keeps',
            KEEP_NOT_ANSWERED,
            'The application did not say what this tenant has to keep itself',
        ],
        [
            'the operator lacks the right',
            new AdminError({ status: 403 }),
            'You do not have permission for this action.',
        ],
    ])('%s: the sentence is there, and so is the form as it was', async (_what, failure, text) => {
        const { open } = await mountPage({ deletions: [SCHEDULED], answers: [failure] });
        await open();
        await fillIn();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(shown()).toContain(text);
        expect(typedBack()).toEqual([['Abuse'], 'Spam', 'Wien']);
        expect(dialog().submit?.disabled).toBe(false);
    });
});

// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('opened again', () => {
    test('it is empty, and asks the server anew', async () => {
        const { open, calls } = await mountPage({ deletions: [SCHEDULED] });
        await open();
        await fillIn();
        dialog().node?.querySelector<HTMLElement>('.sa-dialog__actions button')?.click();
        await new Promise((resolve) => setTimeout(resolve, 350));
        expect(dialog().node).toBeUndefined();

        await open();

        expect(calls.filter(([what]) => what === 'preview')).toHaveLength(2);
        expect(typedBack()).toEqual([[], '', '']);
    });

    test('another tenant under the same page has the dialog of neither', async () => {
        const { open, router } = await mountPage({ deletions: [SCHEDULED] });
        await open();

        await router.push('/admin/tenants/graz');
        await settle();
        await new Promise((resolve) => setTimeout(resolve, 350));

        expect(dialog().node).toBeUndefined();
    });
});
