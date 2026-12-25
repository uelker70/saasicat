// Which entry of the menu a path belongs to, and with it which section. The
// menu marks that entry and opens that section, so the two cannot disagree.

/** What the menu knows of an entry. */
export interface NavPlaceEntry {
    /** Where it leads, with the query and the hash that belong to it. */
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

/**
 * The letters a browser escapes in the address it shows, written out. An escaped
 * slash stays one: it belongs to a name and parts nothing.
 */
function writtenOut(escaped: string): string {
    try {
        return decodeURI(escaped);
    } catch {
        // `decodeURI` refuses a lone `%`, which a link may hold all the same.
        return escaped;
    }
}

/** An address taken apart, each part in the one spelling that can be compared. */
interface AddressParts {
    readonly path: string;
    /** One `name=value` each. */
    readonly query: readonly string[];
    readonly hash: string;
}

function partsOf(address: string): AddressParts {
    const [beforeHash, hash] = splitAt(address, '#');
    const [path, query] = splitAt(beforeHash, '?');
    return {
        path: withoutTrailingSlash(writtenOut(path)),
        query: new URLSearchParams(query).toString().split('&').filter(Boolean),
        hash: writtenOut(hash),
    };
}

/** What stands before the first `mark` and what after it, blank without one. */
function splitAt(text: string, mark: string): [before: string, after: string] {
    const at = text.indexOf(mark);
    return at === -1 ? [text, ''] : [text.slice(0, at), text.slice(at + 1)];
}

/** The page an address shows, whatever its query and hash say of it. */
export function navPathOf(address: string): string {
    return partsOf(address).path;
}

/** An entry that names a view of the page which is not the one shown. */
const ANOTHER_VIEW = -1;

/**
 * How closely an entry names the page shown, among those with its path: the more
 * of the query it asks for, the closer, and a hash decides between equals. One
 * that asks for nothing names the page whatever is shown of it.
 */
function closenessOf(entry: AddressParts, shown: AddressParts): number {
    const isShown =
        entry.query.every((pair) => shown.query.includes(pair)) &&
        (entry.hash === '' || entry.hash === shown.hash);
    return isShown ? entry.query.length * 2 + (entry.hash === '' ? 0 : 1) : ANOTHER_VIEW;
}

/**
 * Where in the menu `address` is: of the entries that cover it, the one with the
 * longest path, and of several with that path the one that asks for the most of
 * the query and hash shown. A page below an entry belongs to it only where the
 * entry asks for neither. An entry that names another view of the page stands
 * back behind all of these. `address` may be the path alone.
 */
export function navPlaceOf<S extends NavPlaceSection>(
    sections: readonly S[],
    address: string,
): NavPlace<S> | null {
    const here = partsOf(address);
    const listAlone: AddressParts = { path: here.path, query: [], hash: '' };
    let best: NavPlace<S> | null = null;
    let bestLength = 0;
    let bestCloseness = ANOTHER_VIEW;
    for (const section of sections) {
        for (const entry of section.items) {
            const parts = partsOf(entry.to);
            const below = !entry.exact && here.path.startsWith(`${parts.path}/`);
            if (here.path !== parts.path && !below) continue;
            const closeness = closenessOf(parts, below ? listAlone : here);
            const isShown = closeness !== ANOTHER_VIEW;
            const bestIsShown = bestCloseness !== ANOTHER_VIEW;
            const isBetter =
                isShown === bestIsShown
                    ? parts.path.length > bestLength ||
                      (parts.path.length === bestLength && closeness > bestCloseness)
                    : isShown;
            if (!isBetter) continue;
            best = { section, entry, below };
            bestLength = parts.path.length;
            bestCloseness = closeness;
        }
    }
    return best;
}
