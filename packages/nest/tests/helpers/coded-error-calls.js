// The refusals the sources word through `codedError(CODE, { … })`, read from
// the syntax tree: which code, and which values go with it. A scan that looks
// for the literal `code:` and `params: {` does not see these.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const ts = createRequire(import.meta.url)('typescript');

/** The nearest `const name = …` above `from`, inside the same functions or at the top of the file. */
function valueOf(name, from) {
    for (let scope = from.parent; scope; scope = scope.parent) {
        if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
        for (const statement of scope.statements) {
            if (!ts.isVariableStatement(statement)) continue;
            for (const declared of statement.declarationList.declarations) {
                if (ts.isIdentifier(declared.name) && declared.name.text === name) {
                    return declared.initializer ?? null;
                }
            }
        }
    }
    return null;
}

/** The codes `node` names; none where a caller hands the code in. */
function codesIn(node) {
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isPropertyAccessExpression(node)) return [node.name.text];
    if (ts.isConditionalExpression(node)) {
        return [...codesIn(node.whenTrue), ...codesIn(node.whenFalse)];
    }
    if (ts.isIdentifier(node)) {
        const value = valueOf(node.text, node);
        return value ? codesIn(value) : [];
    }
    return [];
}

/** The names of the values `node` carries; `null` where they are not written in this file. */
function namesIn(node) {
    if (!node) return new Set();
    if (ts.isIdentifier(node)) {
        const value = valueOf(node.text, node);
        return value ? namesIn(value) : null;
    }
    if (ts.isConditionalExpression(node)) {
        const [one, other] = [namesIn(node.whenTrue), namesIn(node.whenFalse)];
        // What only one of the two carries may be missing.
        return one && other ? one.intersection(other) : null;
    }
    if (!ts.isObjectLiteralExpression(node)) return null;
    const names = new Set();
    for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
            const spread = namesIn(property.expression);
            if (spread === null) return null;
            for (const name of spread) names.add(name);
        } else {
            names.add(property.name.getText());
        }
    }
    return names;
}

/** Whether the call is part of an exception thrown or returned, rather than of an answer. */
function isInAnException(node) {
    for (let at = node.parent; at && !ts.isStatement(at); at = at.parent) {
        if (ts.isNewExpression(at)) return true;
    }
    return false;
}

/**
 * Every `codedError(…)` in the file at `path` whose code and values are written
 * in it, one entry per code: `{ code, params, inAnException, line }`.
 */
export function codedErrorCalls(path) {
    return codedErrorCallsIn(readFileSync(path, 'utf8'));
}

/** As `codedErrorCalls`, of a source given as text. */
export function codedErrorCallsIn(text) {
    const file = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true);
    const calls = [];
    const visit = (node) => {
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'codedError'
        ) {
            const params = namesIn(node.arguments[1]);
            const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            for (const code of params === null ? [] : codesIn(node.arguments[0])) {
                calls.push({ code, params, inAnException: isInAnException(node), line });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(file);
    return calls;
}
