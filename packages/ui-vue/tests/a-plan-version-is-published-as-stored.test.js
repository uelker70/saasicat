// The page of a plan leaves writing and publishing to two composables. What
// they send, in which order, and what they say when somebody else was faster is
// held here without a page; how it looks is held by the mounted pages.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ref } from 'vue';

import {
    AdminError,
    DEFAULT_SA_LOCALE,
    formatMessage,
    SA_MESSAGES,
    usePlanPublishDialog,
    usePlanVersionWrites,
} from '../dist/index.js';

const WORDS = SA_MESSAGES[DEFAULT_SA_LOCALE];
const PLAN = { id: 'pl-1', planKey: 'PRO', label: 'Pro' };
const OTHER = { id: 'pl-2', planKey: 'TEAM', label: 'Team' };
const FORM = {
    version: 2,
    features: ['export'],
    bundles: [],
    quotas: { notes: 100 },
    monthlyNet: '19.90',
    yearlyNet: '199.00',
    changeNote: 'More notes.',
    marketed: true,
    validFrom: '2099-01-01',
    validUntil: null,
};
const PUBLISHED = '2026-06-01T00:00:00.000Z';
const CONSENT = { forceRegressive: false, allowZeroPrice: false };
const draft = (differs = {}) => ({ ...FORM, id: 'v-2', publishedAt: null, ...differs });
const refusal = (status, code) => new AdminError({ status, code });

/** The writes of a page whose server holds `held`, and what reached that server. */
function openPage({
    held = [],
    editingId = null,
    refuses = {},
    code = '482159',
    numbered = 2,
    shown = true,
} = {}) {
    const sent = [];
    const said = [];
    const server = { versions: held };
    const versions = ref(held);
    const answer = (what, version) => {
        sent.push(what);
        if (refuses[what]) throw refuses[what];
        server.versions = [
            ...server.versions.filter(({ id }) => id !== version.id),
            { ...server.versions.find(({ id }) => id === version.id), ...version },
        ];
        return { planVersion: server.versions.at(-1), warnings: [] };
    };
    const operations = {
        createDraft: async (entries) =>
            answer('create', { ...draft(), ...entries, version: numbered }),
        updateDraft: async (id, entries) => answer('update', { id, ...entries }),
        publish: async (id, consent, mfaCode) => {
            sent.push({ consent, mfaCode });
            return answer('publish', { id, publishedAt: PUBLISHED });
        },
    };
    const wizard = { editing: ref({ editingId, initialForm: FORM }) };
    const plan = ref(PLAN);
    const reread = [];
    const reload = async (of) => {
        reread.push(of.id);
        versions.value = server.versions;
        return null;
    };
    const writes = usePlanVersionWrites({
        plan,
        operations: ref(operations),
        versions,
        reload,
        wizard,
        mfa: {
            run: async (_what, _again, write) =>
                code === null ? { done: false } : { done: true, value: await write(code) },
        },
        notify: (_kind, message) => said.push(message),
        written: (of) => reread.push(`written ${of.id}`),
        isShown: () => shown,
    });
    return { writes, sent, said, reread, server, versions, wizard, plan, reload };
}

describe('the wizard of a plan version', () => {
    test('stores a new draft, and goes on with it', async () => {
        const page = openPage();
        assert.equal(await page.writes.save(FORM, null), true);
        assert.deepEqual(page.sent, ['create']);
        assert.equal(page.wizard.editing.value.editingId, 'v-2');
        assert.deepEqual(page.said, [
            formatMessage(WORDS.plans.page.toastDraftSaved, { version: 2, planKey: 'PRO' }),
        ]);
    });

    test('stores the form before it publishes, with the consent and the code', async () => {
        const page = openPage({ held: [draft()], editingId: 'v-2' });
        const consent = { forceRegressive: true, allowZeroPrice: false };
        assert.equal(await page.writes.saveAndPublish(FORM, 'v-2', consent), true);
        assert.deepEqual(page.sent, ['update', { consent, mfaCode: '482159' }, 'publish']);
    });

    test('names a version that is published already as saved, not as a draft', async () => {
        const page = openPage({ held: [draft({ publishedAt: PUBLISHED })], editingId: 'v-2' });
        assert.equal(await page.writes.save(FORM, 'v-2'), true);
        assert.deepEqual(page.said, [
            formatMessage(WORDS.plans.page.toastVersionSaved, { version: 2, planKey: 'PRO' }),
        ]);
    });

    test('publishes nothing that somebody else has published meanwhile', async () => {
        const page = openPage({ held: [draft()], editingId: 'v-2' });
        page.server.versions = [draft({ publishedAt: PUBLISHED })];
        assert.equal(await page.writes.saveAndPublish(FORM, 'v-2', CONSENT), false);
        assert.deepEqual(page.sent, ['update']);
        assert.equal(page.writes.refusal.value, WORDS.plans.page.publishedMeanwhileAndStored);
    });

    test('keeps the form of a draft somebody else has discarded, as a new one', async () => {
        const page = openPage({
            held: [draft()],
            editingId: 'v-2',
            refuses: { update: refusal(404, 'PLAN_VERSION_NOT_FOUND') },
        });
        assert.equal(await page.writes.saveAndPublish(FORM, 'v-2', CONSENT), false);
        assert.equal(page.wizard.editing.value.editingId, null);
        assert.equal(page.writes.refusal.value, WORDS.plans.page.discardedMeanwhileKept);
    });

    describe('of a new one the server numbers otherwise than the review showed', () => {
        const moved = () =>
            formatMessage(WORDS.plans.page.numberedMeanwhile, { version: 3, planKey: 'PRO' });

        test('is not published before it was looked at under its number', async () => {
            const page = openPage({ numbered: 3 });
            assert.equal(await page.writes.saveAndPublish(FORM, null, CONSENT), false);
            assert.deepEqual(page.sent, ['create']);
            assert.equal(page.writes.refusal.value, moved());
            const { editingId, initialForm } = page.wizard.editing.value;
            assert.deepEqual([editingId, initialForm.version], ['v-2', 3]);

            // The review shows v3 now, so this is the confirmation.
            assert.equal(await page.writes.saveAndPublish(initialForm, editingId, CONSENT), true);
            assert.deepEqual(page.sent.slice(1), [
                'update',
                { consent: CONSENT, mfaCode: '482159' },
                'publish',
            ]);
        });

        test('is saved all the same where only that was asked', async () => {
            const page = openPage({ numbered: 3 });
            assert.equal(await page.writes.save(FORM, null), true);
            assert.deepEqual(page.said, [
                formatMessage(WORDS.plans.page.toastDraftSaved, { version: 3, planKey: 'PRO' }),
            ]);
        });
    });

    test('goes on with the plan it began with, whichever is open by then', async () => {
        const page = openPage({ held: [draft()], editingId: 'v-2' });
        const publishing = page.writes.saveAndPublish(FORM, 'v-2', CONSENT);
        page.plan.value = OTHER;
        assert.equal(await publishing, true);
        assert.deepEqual(page.reread, ['pl-1', 'pl-1', 'written pl-1']);
        assert.deepEqual(page.said, [
            formatMessage(WORDS.plans.page.toastPlanPublished, { version: 2, planKey: 'PRO' }),
        ]);
    });

    test('says a refusal aloud where nobody looks at the version any more', async () => {
        const page = openPage({ refuses: { create: refusal(403) }, shown: false });
        assert.equal(await page.writes.save(FORM, null), false);
        assert.equal(page.writes.refusal.value, null);
        assert.deepEqual(page.said, [
            formatMessage(WORDS.plans.page.refusedElsewhere, {
                plan: 'Pro',
                reason: WORDS.errors.forbidden,
            }),
        ]);
    });

    test('says why a write was refused, and forgets it with the next draft', async () => {
        const page = openPage({ refuses: { create: refusal(403) } });
        assert.equal(await page.writes.save(FORM, null), false);
        assert.equal(page.writes.refusal.value, WORDS.errors.forbidden);
        assert.equal(page.writes.saving.value, false);
        page.writes.forget();
        assert.equal(page.writes.refusal.value, null);
    });

    test('publishes nothing where the second factor was not given', async () => {
        const page = openPage({ held: [draft()], editingId: 'v-2', code: null });
        assert.equal(await page.writes.saveAndPublish(FORM, 'v-2', CONSENT), false);
        assert.deepEqual(page.sent, ['update']);
    });

    test('takes one write at a time', async () => {
        const page = openPage();
        const both = [page.writes.save(FORM, null), page.writes.save(FORM, null)];
        assert.deepEqual(await Promise.all(both), [true, false]);
        assert.deepEqual(page.sent, ['create']);
    });
});

describe('the dialog that publishes a stored draft', () => {
    /** The dialog of that page; `meanwhile` happens while the versions are read again. */
    function openDialog(setting = {}, { meanwhile = () => {}, unreadable = null } = {}) {
        const page = openPage({ held: [draft()], ...setting });
        const { plan, versions, writes } = page;
        const dialog = usePlanPublishDialog({
            plan,
            versions,
            writes,
            reload: async (of) => {
                await page.reload(of);
                meanwhile(page);
                return unreadable;
            },
        });
        return { ...page, dialog };
    }

    test('shows the draft as it is stored now', async () => {
        const { dialog, server } = openDialog();
        server.versions = [draft({ monthlyNet: '29.90' })];
        await dialog.ask(draft());
        assert.equal(dialog.open.value, true);
        assert.equal(dialog.target.value.monthlyNet, '29.90');
    });

    test('closes once the version is published', async () => {
        const { dialog, sent } = openDialog();
        await dialog.ask(draft());
        await dialog.confirm();
        assert.equal(sent.at(-1), 'publish');
        assert.equal(dialog.open.value, false);
    });

    test('stays open with the refusal, and opens without it the next time', async () => {
        const refused = refusal(422, 'STRICT_MODE_VIOLATIONS');
        const { dialog } = openDialog({ refuses: { publish: refused } });
        await dialog.ask(draft());
        dialog.consent.value = { forceRegressive: true, allowZeroPrice: true };
        await dialog.confirm();
        assert.equal(dialog.open.value, true);
        assert.equal(dialog.refusal.value, refused);

        dialog.open.value = false;
        await dialog.ask(draft());
        assert.equal(dialog.refusal.value, null);
        assert.deepEqual(dialog.consent.value, CONSENT);
    });

    const { publishedMeanwhile, discardedMeanwhile } = WORDS.plans.page;
    for (const [what, now, sentence] of [
        ['published', [draft({ publishedAt: PUBLISHED })], publishedMeanwhile],
        ['discarded', [], discardedMeanwhile],
    ]) {
        test(`does not open for a draft that was ${what} meanwhile`, async () => {
            const { dialog, server } = openDialog();
            server.versions = now;
            await dialog.ask(draft());
            assert.equal(dialog.open.value, false);
            assert.equal(dialog.hindrance.value, sentence);
        });
    }

    test('does not open where the draft cannot be read', async () => {
        const { dialog } = openDialog({}, { unreadable: refusal(500) });
        await dialog.ask(draft());
        assert.equal(dialog.open.value, false);
        assert.equal(dialog.hindrance.value, WORDS.errors.server);
    });

    for (const [where, next] of [
        ['another plan', OTHER],
        ['the list', null],
    ]) {
        test(`says nothing about it once ${where} is open`, async () => {
            const { dialog } = openDialog(
                {},
                { meanwhile: ({ plan }) => Object.assign(plan, { value: next }) },
            );
            await dialog.ask(draft());
            assert.equal(dialog.open.value, false);
            assert.equal(dialog.hindrance.value, null);
        });
    }
});
