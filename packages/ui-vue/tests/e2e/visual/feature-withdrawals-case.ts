import { defineComponent, h } from 'vue';

import FeatureWithdrawalsPage from '../../../src/pages/FeatureWithdrawalsPage.vue';

// The withdrawn features in the room the shell leaves them: whether a list of
// seven columns fits is only true beside the menu.
export default defineComponent({
    setup: () => () =>
        h('div', { class: 'in-the-shell beside-the-menu' }, [h(FeatureWithdrawalsPage)]),
});
