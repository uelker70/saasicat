// Finds, in the sources of `@saasicat/nest`, each call that queries beside a
// transaction that is open or at hand where it is made. Read with the
// TypeScript compiler and its types, so a port is recognised however the
// constructor narrows it (`Pick`), renames it or makes it optional.
//
// A transaction is at hand in a function that takes one — as a parameter, or
// as a field of one (`options.tx`) — and in a callback that is handed one,
// whether or not it names it, with everything written inside either. There:
//
//   rule 1: a port method that takes a transaction, called without one
//   rule 2: a port method that takes none
//   rule 3: a function of the platform that does 1 or 2 itself or through
//           what it calls, and is not handed the transaction
//
// A port is what an installation implements and the platform only declares:
// every interface of `@saasicat/core`, and an interface of `@saasicat/nest`
// that no class of it implements. One that a class implements is followed into
// that class. A port method that answers at once, without a promise, cannot
// wait for a query and is none of the three; opening a transaction
// (`TransactionRunner.run`) is a port method like any other, so one opened
// inside another is rule 2.
//
// A callback is judged where it is written, with what is at hand there. What
// cannot be judged is a call of a function that has no body here: one a
// function was given and runs where a transaction is at hand, which may have
// been written where none was, or one that was stored or returned. Those made
// without the transaction are `unjudged`, so a reader judges them.

import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const PACKAGE = fileURLToPath(new URL('../..', import.meta.url));
const ROOT = join(PACKAGE, '..', '..');
const NEST = join(PACKAGE, 'src');
const CORE = join(ROOT, 'packages', 'core', 'src');
const TRANSACTION = 'TransactionContext';

/** Every source of `@saasicat/nest` but the stores it ships for tests. */
function shippedSources(dir = NEST, found = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (full === join(NEST, 'testing')) continue;
        if (entry.isDirectory()) shippedSources(full, found);
        else if (entry.name.endsWith('.ts')) found.push(full);
    }
    return found;
}

/** The package's own compiler settings, with `@saasicat/core` read from its sources. */
function compilerOptions() {
    const path = join(PACKAGE, 'tsconfig.json');
    const { config, error } = ts.readConfigFile(path, ts.sys.readFile);
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
    const { options } = ts.parseJsonConfigFileContent(config, ts.sys, PACKAGE);
    return {
        ...options,
        rootDir: undefined,
        noEmit: true,
        paths: { '@saasicat/core': [join(CORE, 'index.ts')] },
    };
}

/** A program over the shipped sources, or over `sources` alone: text by a path under `src/`. */
function programOver(sources) {
    const options = compilerOptions();
    if (!sources) return ts.createProgram(shippedSources(), options);
    const texts = new Map(Object.entries(sources).map(([name, text]) => [join(NEST, name), text]));
    const host = ts.createCompilerHost(options);
    const { fileExists, readFile, getSourceFile } = host;
    host.fileExists = (name) => texts.has(name) || fileExists(name);
    host.readFile = (name) => texts.get(name) ?? readFile(name);
    host.getSourceFile = (name, target, ...rest) =>
        texts.has(name)
            ? ts.createSourceFile(name, texts.get(name), target, true)
            : getSourceFile.call(host, name, target, ...rest);
    return ts.createProgram([...texts.keys()], options, host);
}

const isUnder = (dir, node) => node.getSourceFile().fileName.startsWith(dir + sep);
const isFunctionWithBody = (node) => ts.isFunctionLike(node) && node.body !== undefined;

/** `node` without the parentheses, assertions and `await` around it. */
function unwrapped(node) {
    let current = node;
    while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isNonNullExpression(current) ||
        ts.isSatisfiesExpression(current) ||
        ts.isAwaitExpression(current)
    ) {
        current = current.expression;
    }
    return current;
}

/** The name a reader finds a declaration by: `Class.method.localFunction`. */
function nameOf(node) {
    const names = [];
    for (let at = node; at && !ts.isSourceFile(at); at = at.parent) {
        if (ts.isConstructorDeclaration(at)) names.unshift('constructor');
        else if (
            (isFunctionWithBody(at) ||
                ts.isClassDeclaration(at) ||
                ts.isInterfaceDeclaration(at) ||
                ts.isMethodSignature(at) ||
                ts.isPropertySignature(at) ||
                ((ts.isVariableDeclaration(at) || ts.isPropertyDeclaration(at)) &&
                    at.initializer &&
                    isFunctionWithBody(unwrapped(at.initializer)))) &&
            at.name
        ) {
            names.unshift(at.name.getText());
        }
    }
    return names.join('.') || 'the module';
}

/**
 * Every call the three rules name, over the shipped sources or over `sources`
 * alone, and the calls nothing here can judge.
 */
export function queriesBesideATransaction(sources) {
    const program = programOver(sources);
    const checker = program.getTypeChecker();
    const inspected = program
        .getSourceFiles()
        .filter((file) => isUnder(NEST, file) && !file.isDeclarationFile);

    const declarationOf = (symbol) => {
        if (!symbol) return undefined;
        const resolved =
            symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        return resolved.valueDeclaration ?? resolved.declarations?.[0];
    };

    // ── What is a transaction, and what carries one ──────────────────────

    /** Whether a type is written as the transaction, alone or in a union. */
    const isWrittenAsTransaction = (type) => {
        if (!type) return false;
        if (ts.isParenthesizedTypeNode(type)) return isWrittenAsTransaction(type.type);
        if (ts.isUnionTypeNode(type)) return type.types.some(isWrittenAsTransaction);
        // `Parameters<Repository['hold']>[2]`: the name is lost, and what is
        // left of the transaction is that nothing is known of it.
        if (ts.isIndexedAccessTypeNode(type)) {
            return (checker.getTypeFromTypeNode(type).flags & ts.TypeFlags.Unknown) !== 0;
        }
        if (!ts.isTypeReferenceNode(type)) return false;
        const alias = declarationOf(checker.getSymbolAtLocation(type.typeName));
        if (!alias || !ts.isTypeAliasDeclaration(alias)) return false;
        if (alias.name.text === TRANSACTION && isUnder(CORE, alias)) return true;
        return isWrittenAsTransaction(alias.type);
    };

    const carrying = new Map();
    /** Whether an object of `type` has a field, or a field of a field, that is a transaction. */
    const typeCarries = (type, depth = 2) => {
        if (depth === 0) return false;
        const known = carrying.get(type);
        if (known?.depth === depth) return known.carries;
        const carries = checker
            .getNonNullableType(type)
            .getProperties()
            .some((property) => {
                const declaration = declarationOf(property);
                if (!declaration || !ts.isPropertySignature(declaration)) return false;
                if (!isUnder(NEST, declaration) && !isUnder(CORE, declaration)) return false;
                if (isWrittenAsTransaction(declaration.type)) return true;
                return typeCarries(checker.getTypeOfSymbol(property), depth - 1);
            });
        carrying.set(type, { depth, carries });
        return carries;
    };

    /** The signature a function expression is written against, where it is given as one. */
    const contextualSignatureOf = (fn) => {
        if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return undefined;
        const type = checker.getContextualType(fn);
        return type && checker.getNonNullableType(type).getCallSignatures()[0];
    };

    const parameterCarries = (parameter) =>
        isWrittenAsTransaction(parameter.type) || typeCarries(checker.getTypeAtLocation(parameter));

    /** Whether the parameter `symbol` of a contextual signature is a transaction or carries one. */
    const contextualCarries = (symbol) => {
        const declaration = symbol && declarationOf(symbol);
        return (
            declaration !== undefined &&
            ts.isParameter(declaration) &&
            parameterCarries(declaration)
        );
    };

    const isTransactionDeclaration = (declaration) => {
        if (!declaration) return false;
        if (ts.isParameter(declaration)) {
            if (declaration.type) return isWrittenAsTransaction(declaration.type);
            const signature = contextualSignatureOf(declaration.parent);
            const index = declaration.parent.parameters.indexOf(declaration);
            return isTransactionParameter(signature?.parameters[index]);
        }
        if (ts.isBindingElement(declaration)) {
            const key = declaration.propertyName ?? declaration.name;
            if (!ts.isIdentifier(key)) return false;
            const from = checker.getNonNullableType(checker.getTypeAtLocation(declaration.parent));
            return isTransactionDeclaration(declarationOf(from.getProperty(key.text)));
        }
        if (ts.isVariableDeclaration(declaration)) {
            if (declaration.type) return isWrittenAsTransaction(declaration.type);
            return declaration.initializer !== undefined && carries(declaration.initializer);
        }
        return ts.isPropertySignature(declaration) && isWrittenAsTransaction(declaration.type);
    };
    const isTransactionParameter = (symbol) => {
        const declaration = symbol && declarationOf(symbol);
        return (
            declaration !== undefined &&
            ts.isParameter(declaration) &&
            isWrittenAsTransaction(declaration.type)
        );
    };

    /** Whether an expression hands over a transaction, itself or in a field. */
    const carries = (expression) => {
        const node = unwrapped(expression);
        if (ts.isConditionalExpression(node)) {
            return carries(node.whenTrue) || carries(node.whenFalse);
        }
        if (ts.isObjectLiteralExpression(node)) {
            return node.properties.some((property) => {
                if (ts.isShorthandPropertyAssignment(property)) {
                    return isTransactionDeclaration(
                        declarationOf(checker.getShorthandAssignmentValueSymbol(property)),
                    );
                }
                if (ts.isPropertyAssignment(property)) return carries(property.initializer);
                return ts.isSpreadAssignment(property) && carries(property.expression);
            });
        }
        if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
            if (isTransactionDeclaration(declarationOf(checker.getSymbolAtLocation(node)))) {
                return true;
            }
        }
        return typeCarries(checker.getTypeAtLocation(node));
    };

    /** Whether `fn` is handed a transaction, by its own parameters or by what it is given as. */
    const takesTransaction = (fn) => {
        if (!taking.has(fn)) {
            taking.set(
                fn,
                fn.parameters.some(parameterCarries) ||
                    (contextualSignatureOf(fn)?.parameters ?? []).some(contextualCarries),
            );
        }
        return taking.get(fn);
    };
    const taking = new Map();

    /** The outermost function around `node` that is handed a transaction. */
    const scopeOf = (node) => {
        let scope;
        for (let at = node.parent; at; at = at.parent) {
            if (isFunctionWithBody(at) && takesTransaction(at)) scope = at;
        }
        return scope;
    };

    // ── What a call reaches ──────────────────────────────────────────────

    /** The classes of the platform that say they implement an interface. */
    const implementations = new Map();
    for (const file of inspected) {
        const visit = (node) => {
            if (ts.isClassDeclaration(node)) {
                for (const clause of node.heritageClauses ?? []) {
                    for (const { expression } of clause.types) {
                        const named = declarationOf(checker.getSymbolAtLocation(expression));
                        if (!named || !ts.isInterfaceDeclaration(named)) continue;
                        implementations.set(named, [...(implementations.get(named) ?? []), node]);
                    }
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(file);
    }

    const answersWithAPromise = (signature) => {
        const type = checker.getReturnTypeOfSignature(signature);
        return (type.isUnion() ? type.types : [type]).some(
            (part) => checker.getNonNullableType(part).getProperty('then') !== undefined,
        );
    };

    /** The interface member a signature is written as, whether `m(): T` or `m: () => T`. */
    const interfaceMemberOf = (declaration) => {
        const member = ts.isFunctionTypeNode(declaration) ? declaration.parent : declaration;
        if (!ts.isMethodSignature(member) && !ts.isPropertySignature(member)) return undefined;
        return ts.isInterfaceDeclaration(member.parent) ? member : undefined;
    };

    const FOREIGN = { kind: 'foreign' };

    /** Whether a call runs, or a value hands on, a function its own function was given. */
    const runsAParameter = (node) => {
        const callee = unwrapped(ts.isCallExpression(node) ? node.expression : node);
        if (!ts.isIdentifier(callee)) return false;
        let from = declarationOf(checker.getSymbolAtLocation(callee));
        while (from && (ts.isBindingElement(from) || ts.isObjectBindingPattern(from))) {
            from = from.parent;
        }
        return from !== undefined && ts.isParameter(from);
    };

    /** What a call or a function handed on runs: a port method, functions of the platform, or neither. */
    const targetOf = (signature) => {
        const declaration = signature?.declaration;
        if (!declaration || (!isUnder(NEST, declaration) && !isUnder(CORE, declaration))) {
            return FOREIGN;
        }
        if (isFunctionWithBody(declaration)) return { kind: 'own', functions: [declaration] };
        const member = interfaceMemberOf(declaration);
        if (!member) return answersWithAPromise(signature) ? { kind: 'unknown' } : FOREIGN;
        const classes = isUnder(NEST, member) ? (implementations.get(member.parent) ?? []) : [];
        const functions = classes.flatMap((node) =>
            node.members.filter(
                (own) => isFunctionWithBody(own) && own.name?.getText() === member.name.getText(),
            ),
        );
        if (functions.length > 0) return { kind: 'own', functions };
        return answersWithAPromise(signature) ? { kind: 'port', member, declaration } : FOREIGN;
    };

    /** Each call under `node`, and each function of the platform handed on as a value. */
    const callsUnder = (node) => {
        const found = [];
        const visit = (at) => {
            if (ts.isCallExpression(at)) {
                found.push({
                    node: at,
                    args: at.arguments,
                    target: targetOf(checker.getResolvedSignature(at)),
                });
                for (const argument of at.arguments) {
                    const handed = unwrapped(argument);
                    if (!ts.isIdentifier(handed) && !ts.isPropertyAccessExpression(handed)) {
                        continue;
                    }
                    const signature = checker.getTypeAtLocation(handed).getCallSignatures()[0];
                    const target = targetOf(signature);
                    if (target.kind !== 'foreign') found.push({ node: handed, args: [], target });
                }
            }
            ts.forEachChild(at, visit);
        };
        visit(node);
        return found;
    };

    const callsIn = new Map();
    const callsOf = (fn) => {
        if (!callsIn.has(fn)) callsIn.set(fn, callsUnder(fn.body));
        return callsIn.get(fn);
    };

    const reaches = new Map();
    /**
     * Every port method `fn` reaches (`ports`) and every call on the way that
     * nothing here can judge (`unknown`), each by name with the shortest way
     * there, itself the first step.
     */
    const reachedFrom = (fn) => {
        if (reaches.has(fn)) return reaches.get(fn);
        const reached = { ports: new Map(), unknown: new Map() };
        for (const { current, via } of breadthFirst(fn)) {
            for (const { target, node } of callsOf(current)) {
                if (target.kind === 'port') {
                    const name = nameOf(target.member);
                    if (!reached.ports.has(name)) reached.ports.set(name, [...via, name]);
                }
                if (target.kind === 'unknown' && !runsAParameter(node)) {
                    const name = node.getText();
                    if (!reached.unknown.has(name)) reached.unknown.set(name, [...via, name]);
                }
            }
        }
        reaches.set(fn, reached);
        return reached;
    };

    /** `fn` and every function of the platform it calls, nearest first, with the names on the way. */
    function* breadthFirst(fn) {
        const seen = new Set([fn]);
        const queue = [{ current: fn, via: [nameOf(fn)] }];
        for (const step of queue) {
            yield step;
            for (const { target } of callsOf(step.current)) {
                for (const callee of target.functions ?? []) {
                    if (seen.has(callee)) continue;
                    seen.add(callee);
                    queue.push({ current: callee, via: [...step.via, nameOf(callee)] });
                }
            }
        }
    }

    /** Whether every parameter of `declaration` that carries a transaction is given one. */
    const isHanded = (declaration, args) => {
        const taking = declaration.parameters.filter(parameterCarries);
        return (
            taking.length > 0 &&
            taking.every((parameter) => {
                const given = args[declaration.parameters.indexOf(parameter)];
                return given !== undefined && carries(given);
            })
        );
    };

    // ── The three rules ──────────────────────────────────────────────────

    const hits = [];
    const unjudged = [];
    let judged = 0;
    for (const file of inspected) {
        for (const { node, args, target } of callsUnder(file)) {
            if (target.kind === 'foreign') continue;
            const scope = scopeOf(node);
            if (!scope) continue;
            judged += 1;
            const callee = ts.isCallExpression(node) ? node.expression : node;
            const at = {
                file: relative(ROOT, file.fileName),
                line:
                    file.getLineAndCharacterOfPosition(
                        (ts.isPropertyAccessExpression(callee) ? callee.name : callee).getStart(
                            file,
                        ),
                    ).line + 1,
                within: nameOf(node),
            };
            if (target.kind === 'unknown') {
                if (!args.some(carries)) unjudged.push({ ...at, calls: callee.getText(file) });
                continue;
            }
            if (target.kind === 'port') {
                if (isHanded(target.declaration, args)) continue;
                const takesOne = target.declaration.parameters.some(parameterCarries);
                hits.push({ ...at, rule: takesOne ? 1 : 2, calls: nameOf(target.member) });
                continue;
            }
            for (const fn of target.functions) {
                // Written inside the same transaction's scope, its own calls are judged there.
                if (isHanded(fn, args) || scopeOf(fn)) continue;
                const { ports, unknown } = reachedFrom(fn);
                const called = { ...at, calls: nameOf(fn) };
                if (ports.size > 0) {
                    const paths = [...ports.values()].map((path) => path.slice(1));
                    hits.push({ ...called, rule: 3, reaches: [...ports.keys()], paths });
                }
                for (const path of unknown.values()) {
                    unjudged.push({ ...at, calls: path.join(' → ') });
                }
            }
        }
    }
    return { hits, unjudged, judged, files: inspected.length };
}

/** A call found, as one line: where it is, by which rule, what it calls and the ports that reaches. */
export function described({ file, line, within, rule, calls, paths = [] }) {
    const by = rule ? `rule ${rule}` : 'cannot be judged here';
    const reaching = paths.map((path) => path.join(' → ')).join('; ');
    return `${file}:${line} ${within}: ${by}, ${calls}${reaching && `, which reaches ${reaching}`}`;
}
