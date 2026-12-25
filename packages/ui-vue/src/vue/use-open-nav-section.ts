// Which section of the menu stands open: one at a time, the one the page shown
// belongs to until the reader opens or closes another, and the page's again as
// soon as they go to another page.

import { computed, shallowRef, watch, type ComputedRef } from 'vue';

import { navPathOf, navPlaceOf, type NavPlace, type NavPlaceSection } from '../client/nav-place.js';

export interface UseOpenNavSectionResult<S extends NavPlaceSection> {
    /** Where the page shown stands in the menu, `null` where the menu does not name it. */
    place: ComputedRef<NavPlace<S> | null>;
    /** The section that stands open, `null` where none does. */
    open: ComputedRef<S | null>;
    /** Opens `section` in place of the open one, or closes it where it is the open one. */
    toggle: (section: S) => void;
}

/**
 * What a section is remembered by. Its name is translated and an own section
 * has no other word, but the addresses of its entries stay.
 */
function addressesOf(section: NavPlaceSection): ReadonlySet<string> {
    return new Set(section.items.map((item) => item.to));
}

/**
 * The section that holds most of the `remembered` addresses, `null` where none
 * holds any. Of several it is the first with the fewest others: an address may
 * stand in two sections, and the one the reader chose holds nothing else.
 * Entries come and go with a right, a manifest or a language in which an own
 * page meets another section by name.
 */
function sectionOf<S extends NavPlaceSection>(
    remembered: ReadonlySet<string>,
    sections: readonly S[],
): S | null {
    let best: S | null = null;
    let mostShared = 0;
    let fewestOthers = 0;
    for (const section of sections) {
        const addresses = addressesOf(section);
        const shared = [...addresses].filter((address) => remembered.has(address)).length;
        const others = addresses.size - shared;
        const isBetter = shared > mostShared || (shared === mostShared && others < fewestOthers);
        if (shared === 0 || !isBetter) continue;
        best = section;
        mostShared = shared;
        fewestOthers = others;
    }
    return best;
}

/**
 * @param address the address shown, as `useRoute().fullPath` gives it. Its query
 *   and hash tell entries of the same path apart. Where only they change, the
 *   section the reader chose stays open: a filter that writes itself into the
 *   address is not another page.
 */
export function useOpenNavSection<S extends NavPlaceSection>(
    sections: () => readonly S[],
    address: () => string,
): UseOpenNavSectionResult<S> {
    // The addresses of the section the reader chose, `null` where they closed the
    // open one, and `undefined` while the page decides. They stay as they were
    // when it was chosen: a language that gives the section other entries is
    // often left again.
    const chosen = shallowRef<ReadonlySet<string> | null | undefined>(undefined);
    const place = computed(() => navPlaceOf(sections(), address()));

    const open = computed<S | null>(() => {
        if (chosen.value === null) return null;
        const ofPage = place.value?.section ?? null;
        if (chosen.value === undefined) return ofPage;
        return sectionOf(chosen.value, sections()) ?? ofPage;
    });

    watch(
        () => navPathOf(address()),
        () => {
            chosen.value = undefined;
        },
    );

    function toggle(section: S): void {
        chosen.value = open.value === section ? null : addressesOf(section);
    }

    return { place, open, toggle };
}
