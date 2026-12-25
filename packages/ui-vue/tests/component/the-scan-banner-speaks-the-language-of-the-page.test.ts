// The banner over the features the code declares: what it says beside the time
// of the last scan comes from the catalogue, like the rest of the page.

import { afterEach, describe, expect, test } from 'vitest';
import { ref } from 'vue';

import DiscoveryMetaBanner from '../../src/internal/discovery-page/DiscoveryMetaBanner.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('the banner of the last scan', () => {
    test.each([
        ['en', 'Last scan'],
        ['de', 'Letzter Scan'],
    ])('in %s, says %s', (locale, label) => {
        const wrapper = mountWithQuasar(DiscoveryMetaBanner, {
            props: { appLabel: 'Demo', appKey: 'demo', appVersion: '1.0.0', scanLabel: 'today' },
            global: {
                provide: {
                    [SUPER_ADMIN_I18N_KEY as symbol]: createSuperAdminI18n({ locale: ref(locale) }),
                },
            },
        });
        mounted.push(wrapper);

        expect(wrapper.find('.sa-discovery__banner-time-lbl').text()).toBe(label);
    });
});
