// Which entry of the menu a path belongs to, and with it which section. The
// menu marks that entry and opens that section, so the two cannot disagree.

/** What the menu knows of an entry. */
export interface NavPlaceEntry {
    readonly to: string;
    /** Only this very address: `/admin/` would otherwise cover every page. */
    readonly exact?: boolean;
}

export interface NavPlaceSection {
    readonly items: readonly NavPlaceEntry[];
}

export interface NavPlace<S extends NavPlaceSection> {
    readonly section: S;
    readonly entry: NavPlaceEntry;
    /** The path is a page below the entry — a record of its list — not the entry's own. */
    readonly below: boolean;
}

function withoutTrailingSlash(path: string): string {
    let end = path.length;
    while (end > 1 && path[end - 1] === '/') end -= 1;
    return path.slice(0, end);
}

/** Where in the menu `path` is: the entry with the longest address that covers it. */
export function navPlaceOf<S extends NavPlaceSection>(
    sections: readonly S[],
    path: string,
): NavPlace<S> | null {
    const here = withoutTrailingSlash(path);
    let best: NavPlace<S> | null = null;
    let bestLength = 0;
    for (const section of sections) {
        for (const entry of section.items) {
            const address = withoutTrailingSlash(entry.to);
            const below = !entry.exact && here.startsWith(`${address}/`);
            if (here !== address && !below) continue;
            if (address.length <= bestLength) continue;
            best = { section, entry, below };
            bestLength = address.length;
        }
    }
    return best;
}
