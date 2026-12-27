/**
 * Types for `catalogue-sentences.mjs`, which the component suite of the tenant
 * package imports from TypeScript while the Node tests here import the JavaScript.
 */
export declare function sentencesOf(
    tree: object,
    prefix?: string,
): Array<[key: string, text: string]>;

export declare function retiredNameIn(
    sentence: string,
    names: { spellings?: readonly string[]; words?: readonly string[] },
): string | undefined;
