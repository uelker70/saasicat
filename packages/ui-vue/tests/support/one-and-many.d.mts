/**
 * Types for `one-and-many.mjs`, which the component suite of the tenant package
 * imports from TypeScript while the Node tests here import the JavaScript.
 */
export type Sentence = readonly [key: string, text: string];

export declare const NEVER_A_COUNT: ReadonlySet<string>;

export declare function numbersThatNeedSeveral(
    sentence: string,
    locale: 'de' | 'en',
    neverACount?: ReadonlySet<string>,
): Array<[name: string, word: string]>;

export declare function readsWrongForOne(
    sentences: readonly Sentence[],
    locale: 'de' | 'en',
    kept?: Readonly<Record<string, string>>,
): { wrong: string[]; unneeded: string[] };
