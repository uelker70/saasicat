// Which section of the menu stands open: one at a time, the one the page shown
// belongs to until the reader opens or closes another, and the page's again as
// soon as they go to another page.

import { computed, shallowRef, watch, type ComputedRef } from 'vue';

import { navPlaceOf, type NavPlace, type NavPlaceSection } from '../client/nav-place.js';

export interface UseOpenNavSectionResult<S extends NavPlaceSection> {
    /** Where the page shown stands in the menu, `null` where the menu does not name it. */
    place: ComputedRef<NavPlace<S> | null>;
    /** The section that stands open, `null` where none does. */
    open: ComputedRef<S | null>;
    /** Opens `section` in place of the open one, or closes it where it is the open one. */
    toggle: (section: S) => void;
}

/**
 * What tells one section from another while the language changes under it: its
 * name is translated and an own section has no other word, but the addresses of
 * its entries stay.
 */
function addressesOf(section: NavPlaceSection): string {
    return section.items.map((item) => item.to).join('\n');
}

/**
 * @param path the path alone, without query or hash: a filter that writes
 *   itself into the address is not another page.
 */
export function useOpenNavSection<S extends NavPlaceSection>(
    sections: () => readonly S[],
    path: () => string,
): UseOpenNavSectionResult<S> {
    // The section the reader chose, `null` where they closed the open one, and
    // `undefined` while the page decides.
    const chosen = shallowRef<string | null | undefined>(undefined);
    const place = computed(() => navPlaceOf(sections(), path()));

    const open = computed<S | null>(() => {
        if (chosen.value === null) return null;
        const ofPage = place.value?.section ?? null;
        if (chosen.value === undefined) return ofPage;
        // A section that is gone — a right withdrawn, another manifest — gives
        // way to the page's.
        return sections().find((section) => addressesOf(section) === chosen.value) ?? ofPage;
    });

    watch(path, () => {
        chosen.value = undefined;
    });

    function toggle(section: S): void {
        chosen.value = open.value === section ? null : addressesOf(section);
    }

    return { place, open, toggle };
}
