// A page left while it holds what nothing can read back loses it: a password a
// server just generated is on that page and nowhere else. A dialog that cannot
// be dismissed does not cover this, because the browser's way back, a link and
// a reload take the whole page away.

import { inject, onBeforeUnmount, watch } from 'vue';
import { matchedRouteKey, onBeforeRouteLeave } from 'vue-router';

function askBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
}

/**
 * Keeps the operator on the page for as long as `held` is true: Vue Router goes
 * nowhere else, and the browser asks before it reloads or closes the tab.
 */
export function useStayWhile(held: () => boolean): void {
    // A page mounted without a route has none to leave.
    if (inject(matchedRouteKey, null)?.value) onBeforeRouteLeave(() => !held());

    const letGo = () => window.removeEventListener('beforeunload', askBeforeUnload);
    watch(
        held,
        (holds) => {
            if (holds) window.addEventListener('beforeunload', askBeforeUnload);
            else letGo();
        },
        { immediate: true, flush: 'sync' },
    );
    onBeforeUnmount(letGo);
}
