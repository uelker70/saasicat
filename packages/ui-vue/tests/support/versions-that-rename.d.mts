/**
 * Types for `versions-that-rename.mjs`, which the component suite of the
 * administration imports from TypeScript while the Node tests import the
 * JavaScript.
 */
export interface VersionThatRenames {
    what: string;
    before: string[];
    after: string[];
    replacing: Record<string, string[]>;
    planned?: string[];
    removed?: string[];
    added?: string[];
    renamed?: { from: string[]; to: string[] }[];
    now?: { quotas?: Record<string, number>; monthlyNet?: string };
    changed?: string[];
    asks: boolean;
}

export declare const VERSIONS_THAT_RENAME: VersionThatRenames[];

interface VersionSide {
    features: string[];
    quotas: Record<string, number>;
    monthlyNet: string;
    yearlyNet: string;
}

export declare function sidesOf(version: VersionThatRenames): {
    previous: VersionSide;
    draft: VersionSide;
};
