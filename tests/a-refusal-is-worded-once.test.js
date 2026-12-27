// @requirement SC-READ-008 — There is one way to do each thing, not two right answers

// Guard: the English sentence of a refusal is written once, in the catalogue.
//
// A refusal carries its code and a sentence. The interface words the code from
// the catalogue; whoever calls the API, reads a log or has no text of their own
// for the code reads the sentence that came with it. Where the server writes
// that sentence out again, the two part ways as soon as one of them changes,
// and the same refusal says two things. So a sentence beside a code of the
// platform is the catalogue's, best through `codedError()` or `refusal()`,
// which take it from there.
//
// Some sentences have a reason to differ: they name the header an API client
// left out, the method an adapter lacks, the flag that was typed. Those say so
// in front of the sentence — `// Own words: <reason>`.
//
// Read from the syntax tree of every shipped `.ts`: an object literal with a
// `code` and a `message`, and a call that takes a code and a sentence beside
// it, `new CliError('CODE', '…')`. Where the code is not written there but
// handed in, `codes.validFromInvalid`, no catalogue sentence can be compared, so
// a sentence written out beside it is refused as well. What it does not see,
// named rather than implied: a sentence built somewhere else and handed in as a
// variable — the `message` of an error class among them — and the texts of a
// page, which words a refusal for the place it stands in.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ERROR_MESSAGES_EN } from '../packages/core/dist/index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ts = createRequire(join(ROOT, 'package.json'))('typescript');

const OWN_WORDS = '// Own words: ';
const VALUE = '{}';

const isCode = (name) => Object.hasOwn(ERROR_MESSAGES_EN, name);
/** The catalogue's sentence with every value left open, as the source's is read. */
const cataloguedShape = (code) => ERROR_MESSAGES_EN[code].replace(/\{\w+\}/g, VALUE);

/** What stands for the code where the source hands it in rather than writing it. */
const HANDED_IN = 'a code handed in';
const spelledAsACode = (name) => /^[A-Z][A-Z0-9_]*$/.test(name);

/** The codes an expression names: a literal, a constant, a member of a group, or either of two. */
function codesIn(node) {
    if (ts.isStringLiteralLike(node)) return [node.text].filter(isCode);
    if (ts.isIdentifier(node)) return [node.text].filter(isCode);
    if (ts.isPropertyAccessExpression(node)) return [node.name.text].filter(isCode);
    if (ts.isConditionalExpression(node)) {
        return [...codesIn(node.whenTrue), ...codesIn(node.whenFalse)];
    }
    return [];
}

/** Whether an expression carries a code its caller chose: `code`, `codes.validFromInvalid`. */
function handsACodeIn(node) {
    if (ts.isIdentifier(node)) return node.text === 'code';
    return (
        ts.isPropertyAccessExpression(node) &&
        !spelledAsACode(node.name.text) &&
        (node.name.text === 'code' ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'codes'))
    );
}

/** The codes an expression names, or that it is one handed in. */
const codesOrHandedIn = (node) => (handsACodeIn(node) ? [HANDED_IN] : codesIn(node));

/** The sentence an expression writes out, each value as `{}`; `null` where it is not written there. */
function sentenceIn(node) {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isParenthesizedExpression(node)) return sentenceIn(node.expression);
    if (ts.isTemplateExpression(node)) {
        return (
            node.head.text + node.templateSpans.map((span) => VALUE + span.literal.text).join('')
        );
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const [left, right] = [sentenceIn(node.left), sentenceIn(node.right)];
        return left === null && right === null ? null : (left ?? VALUE) + (right ?? VALUE);
    }
    return null;
}

/** Whether the comment in front of `node` says why its sentence is its own. */
function saysWhy(node, text) {
    const comments = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
    return comments.some(({ pos, end }) => {
        const comment = text.slice(pos, end);
        return comment.startsWith(OWN_WORDS) && comment.length > OWN_WORDS.length;
    });
}

/** The property `name` of an object literal, with a value written out. */
const propertyOf = (literal, name) =>
    literal.properties.find(
        (property) => ts.isPropertyAssignment(property) && property.name.getText() === name,
    );

/** The expression an object literal takes its `code` from, written out or in short. */
function codeOf(literal) {
    const written = propertyOf(literal, 'code');
    if (written) return written.initializer;
    const short = literal.properties.find(
        (property) => ts.isShorthandPropertyAssignment(property) && property.name.text === 'code',
    );
    return short?.name ?? null;
}

/** Every sentence written beside a code in `text`: its codes, its shape and whether it says why. */
function sentencesBesideACode(text) {
    const file = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true);
    const found = [];
    const add = (codes, sentence, at) => {
        const shape = sentenceIn(sentence);
        if (codes.length === 0 || shape === null) return;
        const line = file.getLineAndCharacterOfPosition(sentence.getStart()).line + 1;
        found.push({ codes, shape, ownWords: saysWhy(at, text), line });
    };
    const visit = (node) => {
        if (ts.isObjectLiteralExpression(node)) {
            const message = propertyOf(node, 'message');
            const code = codeOf(node);
            if (code && message) add(codesOrHandedIn(code), message.initializer, message);
        }
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
            const given = node.arguments ?? [];
            const codes = given.flatMap((argument) => codesOrHandedIn(argument));
            // A sentence has words; a reason such as `'moved'` is no sentence.
            for (const argument of given) {
                if (sentenceIn(argument)?.includes(' ')) add(codes, argument, argument);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
}

/** What is wrong with a sentence beside a code, or `null`. */
function secondWording({ codes, shape, ownWords }) {
    const isTheCatalogues = (code) => code !== HANDED_IN && cataloguedShape(code) === shape;
    if (ownWords || codes.every(isTheCatalogues)) return null;
    return `${codes.join(', ')}: “${shape}”`;
}

const SOURCES = execFileSync('git', ['ls-files', 'packages'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((path) => path.includes('/src/') && path.endsWith('.ts'));

describe('the English sentence of a refusal is written once', () => {
    const sentences = SOURCES.flatMap((path) =>
        sentencesBesideACode(readFileSync(join(ROOT, path), 'utf8')).map((sentence) => ({
            ...sentence,
            where: `${path}:${sentence.line}`,
        })),
    );

    test('the sources write sentences beside codes, in more than one package', () => {
        const packages = new Set(sentences.map(({ where }) => where.split('/')[1]));
        assert.ok(packages.has('nest') && packages.has('cli'), [...packages].join(', '));
    });

    test('each is the catalogue’s, or says why it is its own', () => {
        const second = sentences.flatMap((sentence) => {
            const wrong = secondWording(sentence);
            return wrong ? [`${sentence.where} ${wrong}`] : [];
        });
        assert.deepEqual(
            second,
            [],
            `A refusal is worded a second time:\n  ${second.join('\n  ')}\n` +
                'Take the sentence from the catalogue with codedError() or refusal(), or say ' +
                `why it differs in front of it: ${OWN_WORDS}<reason>`,
        );
    });

    const judged = (source) => sentencesBesideACode(source).map(secondWording);

    test('a sentence that differs from the catalogue is found, however it is written', () => {
        for (const source of [
            "throw new X({ code: AUTH_ERROR_CODES.MFA_FAILED, message: 'Wrong code.' });",
            "throw new X({ code: 'PLAN_NOT_FOUND', message: `No plan ${planId}.` });",
            "return { code: 'MFA_FAILED', message: 'Wrong ' + 'code.', params: {} };",
            "throw new CliError('MFA_FAILED', 'Wrong code.', 3);",
            "f({ code: late ? C.MFA_FAILED : C.PLAN_NOT_FOUND, message: 'Neither of them.' });",
            "f({ code: FEATURE_NOT_LICENSED, message: 'Not in this plan.' });",
            // Which sentence a code handed in has cannot be read here.
            "f({ code: codes.validFromInvalid, message: 'Not a day.' });",
            'f({ code, message: `${field} is not a day.`, params });',
            'throw namingDays(codes.validUntilBeforeFrom, `${until} is too early.`, days);',
            "throw new PersistenceRefusal(refused.code, 'It has moved.');",
            // A comment that gives no reason, or stands elsewhere, excuses nothing.
            "f({ code: 'MFA_FAILED',\n// Own words: \nmessage: 'Wrong code.' });",
            "f({ // Own words: for the log.\ncode: 'MFA_FAILED', message: 'Wrong code.' });",
        ]) {
            const [verdict] = judged(source);
            assert.notEqual(verdict ?? null, null, source);
        }
    });

    test('the catalogue’s own sentence, and one that says why, are accepted', () => {
        for (const source of [
            `f({ code: 'MFA_FAILED', message: ${JSON.stringify(ERROR_MESSAGES_EN.MFA_FAILED)} });`,
            "f({ code: 'MFA_FAILED',\n// Own words: names the header.\nmessage: 'Wrong code.' });",
            "new CliError('MFA_FAILED',\n// Own words: names the command.\n'Wrong code.', 3);",
        ]) {
            assert.deepEqual(judged(source), [null], source);
        }
    });

    test('what is no refusal of the platform’s is left alone', () => {
        for (const source of [
            "f({ code: 'APP_OWN_CODE', message: 'What the application says.' });",
            "f({ code: 'MFA_FAILED', message });",
            'f({ code, message, params });',
            'f(codedError(codes.validFromInvalid, { validFrom }));',
            "refusal(CODES.MFA_FAILED, 'moved', { id });",
        ]) {
            assert.deepEqual(judged(source), [], source);
        }
    });
});
