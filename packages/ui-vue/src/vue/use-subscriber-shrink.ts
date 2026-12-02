// What a subscriber still keeps once its tenants are gone, as the operator
// reads it in the subscriber's record.
//
// Asked for only where the manifest announces the deletions' view, which the
// same module serves. A subscriber the platform does not have is refused with
// `SUBSCRIBER_NOT_FOUND`; the record that names it says so already, so here
// it is nothing to show.

import { computed, type Ref } from 'vue';
import {
    SUBSCRIBER_ERROR_CODES,
    TENANT_DELETION_CAPABILITY,
    type AdminManifest,
    type AdminSubscriberShrink,
    type AdminSubscriberShrinkStatus,
} from '@saasicat/core';

import { toAdminError } from '../client/admin-error.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { subscribersResource } from '../client/resources/subscribers.resource.js';
import type { PillTone } from './status.js';
import { useAsyncData, type AsyncData } from './use-async-data.js';

/**
 * Tone per state of a reduction. `halted` is `warning`: it waits for the
 * operator's act elsewhere. `held` is `info`: keeping the data while a claim
 * is left is the rule at work, and nothing to act on.
 */
export const SUBSCRIBER_SHRINK_STATE_TONE: Readonly<
    Record<Exclude<AdminSubscriberShrinkStatus['kind'], 'live'>, PillTone>
> = {
    'nothing-held': 'muted',
    held: 'info',
    due: 'primary',
    halted: 'warning',
    running: 'primary',
    shrunk: 'muted',
};

/**
 * What the subscriber keeps, or `null` where there is nothing to show: the
 * platform does not serve the view, or does not have the subscriber.
 */
export function useSubscriberShrink(
    subscriberId: Ref<string>,
    manifest: Ref<AdminManifest | null>,
    subscribers: Pick<Bound<(typeof subscribersResource)['ops']>, 'shrink'>,
): AsyncData<AdminSubscriberShrink | null> {
    const available = computed(
        () => manifest.value?.capabilities?.[TENANT_DELETION_CAPABILITY] === true,
    );
    return useAsyncData(
        async (): Promise<AdminSubscriberShrink | null> => {
            if (!available.value || !subscriberId.value) return null;
            try {
                return await subscribers.shrink(subscriberId.value);
            } catch (err) {
                const refusal = toAdminError(err);
                if (refusal.code === SUBSCRIBER_ERROR_CODES.SUBSCRIBER_NOT_FOUND) return null;
                throw refusal;
            }
        },
        { initial: null, watch: [available], subject: subscriberId },
    );
}
