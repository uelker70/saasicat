// Fields that save themselves: what is kept, what is sent, and how often.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { useFieldDrafts } from '../dist/index.js';

function gate() {
    let settle;
    const held = new Promise((resolve, reject) => {
        settle = { resolve, reject };
    });
    return { held, ...settle };
}

function field({ stored = 'old', save, problemOf } = {}) {
    const sent = [];
    const drafts = useFieldDrafts((refusal) => `because: ${refusal.message}`);
    return {
        drafts,
        sent,
        type: (typed, name = 'a') =>
            drafts.type(name, typed, () => ({
                stored,
                problemOf,
                save: async (text) => {
                    sent.push([name, text]);
                    await save?.(text);
                },
            })),
    };
}

test('without a draft a field shows what is stored, and has nothing to send', async () => {
    const { drafts, sent } = field();
    assert.equal(drafts.textOf('a', 'old'), 'old');
    await drafts.commit('a');
    assert.deepEqual(sent, []);
    assert.deepEqual(drafts.open(), []);
});

test('typing sends nothing; leaving sends once and lets go of the draft', async () => {
    const { drafts, sent, type } = field();
    type('n');
    type('new');
    assert.equal(drafts.textOf('a', 'old'), 'new');
    assert.deepEqual(sent, []);
    await drafts.commit('a');
    await drafts.commit('a');
    assert.deepEqual(sent, [['a', 'new']]);
    assert.equal(drafts.textOf('a', 'stored since'), 'stored since');
});

test('typed back to what is stored, blanks aside, nothing is sent', async () => {
    const { drafts, sent, type } = field();
    type('new');
    type(' old ');
    await drafts.commit('a');
    assert.deepEqual(sent, []);
    assert.equal(drafts.textOf('a', 'old'), 'old');
});

describe('while a save is under way', () => {
    test('the same text is not sent again', async () => {
        const { held, resolve } = gate();
        const { drafts, sent, type } = field({ save: () => held });
        type('new');
        const first = drafts.commit('a');
        await drafts.commit('a');
        resolve();
        await first;
        assert.equal(sent.length, 1);
    });

    test('what is typed on stays, and is sent when the field is left', async () => {
        const { held, resolve } = gate();
        const { drafts, sent, type } = field({
            save: (text) => (text === 'one' ? held : undefined),
        });
        type('one');
        const first = drafts.commit('a');
        type('one two');
        resolve();
        await first;
        assert.equal(drafts.textOf('a', 'one'), 'one two');
        await drafts.commit('a');
        assert.deepEqual(
            sent.map(([, text]) => text),
            ['one', 'one two'],
        );
    });

    test('going back to the old text sends the old text', async () => {
        const { held, resolve } = gate();
        const { drafts, sent, type } = field({
            save: (text) => (text === 'new' ? held : undefined),
        });
        type('new');
        const first = drafts.commit('a');
        type('old');
        const second = drafts.commit('a');
        resolve();
        await Promise.all([first, second]);
        assert.deepEqual(
            sent.map(([, text]) => text),
            ['new', 'old'],
        );
        assert.deepEqual(drafts.open(), []);
    });
});

test('the first of two saves stored and the second refused: back to the old text is sent', async () => {
    const { held, resolve } = gate();
    const { drafts, sent, type } = field({
        save: (text) => {
            if (text === 'one') return held;
            return text === 'two' ? Promise.reject(new Error('no')) : undefined;
        },
    });
    type('one');
    const first = drafts.commit('a');
    type('two');
    const second = drafts.commit('a');
    resolve();
    await Promise.all([first, second]);
    assert.equal(drafts.errorOf('a'), 'because: no');
    type('old');
    await drafts.commit('a');
    assert.deepEqual(
        sent.map(([, text]) => text),
        ['one', 'two', 'old'],
    );
});

describe('a draft that is refused', () => {
    test('stays with the reason, which goes as soon as it is typed on', async () => {
        const { drafts, type } = field({ save: () => Promise.reject(new Error('no')) });
        type('new');
        await drafts.commit('a');
        assert.equal(drafts.textOf('a', 'old'), 'new');
        assert.equal(drafts.errorOf('a'), 'because: no');
        assert.deepEqual(drafts.open(), []);
        assert.deepEqual(drafts.refused(), ['a']);
        type('newer');
        assert.deepEqual(drafts.refused(), []);
        assert.equal(drafts.errorOf('a'), null);
        assert.deepEqual(drafts.open(), ['a']);
    });

    test('by its own rule is never sent', async () => {
        const { drafts, sent, type } = field({
            problemOf: (text) => (text === '0' ? 'too few' : null),
        });
        type('0');
        await drafts.commit('a');
        assert.equal(drafts.errorOf('a'), 'too few');
        assert.deepEqual(sent, []);
        type('1');
        await drafts.commit('a');
        assert.deepEqual(sent, [['a', '1']]);
    });
});

test('two fields keep their drafts apart', async () => {
    const { drafts, sent, type } = field();
    type('one', 'a');
    type('two', 'b');
    await drafts.commit('b');
    assert.equal(drafts.textOf('a', 'old'), 'one');
    assert.deepEqual(sent, [['b', 'two']]);
});
