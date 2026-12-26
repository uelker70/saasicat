// The second factor's prompt is a form: ENTER in its field confirms, as it does
// wherever a code is asked for, and only once there is a whole code.

import { afterEach, describe, expect, test } from 'vitest';
import { nextTick } from 'vue';

import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import MfaPromptDialog from '../../src/ui/overlay/MfaPromptDialog.vue';
import { settle } from './support/dialog-flow.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function prompt(code: string) {
    const wrapper = mountWithQuasar(MfaPromptDialog, { props: { modelValue: true } });
    mounted.push(wrapper);
    await settle();
    const field = document.querySelector<HTMLInputElement>('.mfa-card input');
    if (!field) throw new Error('the prompt shows no field');
    field.value = code;
    field.dispatchEvent(new Event('input'));
    await nextTick();
    return { wrapper, field };
}

/**
 * ENTER in a field presses the form's submit button, unless it is disabled —
 * what a browser does and this DOM does not.
 */
async function pressEnter(field: HTMLInputElement): Promise<void> {
    const button = field.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button && !button.disabled) button.click();
    await settle();
}

function press(label: string): void {
    const button = [...document.querySelectorAll<HTMLElement>('.mfa-card button')].find(
        (candidate) => candidate.textContent?.includes(label),
    );
    if (!button) throw new Error(`no button ${label}`);
    button.click();
}

describe('ENTER in the second factor’s field', () => {
    test('with six digits confirms, exactly once', async () => {
        const { wrapper, field } = await prompt('123456');
        await pressEnter(field);
        expect(wrapper.emitted('confirm')).toEqual([['123456']]);
    });

    test('with five digits does nothing', async () => {
        const { wrapper, field } = await prompt('12345');
        await pressEnter(field);
        expect(wrapper.emitted('confirm')).toBeUndefined();
    });

    test('without a digit does nothing', async () => {
        const { wrapper, field } = await prompt('');
        await pressEnter(field);
        expect(wrapper.emitted('confirm')).toBeUndefined();
    });
});

test('the button confirms exactly once too', async () => {
    const { wrapper } = await prompt('123456');
    press('Confirm');
    await settle();
    expect(wrapper.emitted('confirm')).toEqual([['123456']]);
});

test('cancelling sends nothing', async () => {
    const { wrapper } = await prompt('123456');
    press('Cancel');
    await settle();
    expect(wrapper.emitted('confirm')).toBeUndefined();
});
