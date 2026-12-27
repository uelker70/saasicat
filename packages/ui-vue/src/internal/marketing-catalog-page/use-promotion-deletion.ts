// Deleting a promotion from the price page: asked for by name, sent once, and
// said where the server refuses.

import type { PromotionRow } from '@saasicat/core';
import { ref, type Ref } from 'vue';

import { formatMessage } from '../../client/i18n/format.js';
import { useSuperAdminConfirm } from '../../quasar/confirm.js';
import { useSuperAdminNotify } from '../../quasar/notify.js';
import { useAdminErrorText, useSaMessages } from '../../vue/use-super-admin-i18n.js';

export interface PromotionDeletion {
    /** The promotions the server is deleting right now. */
    readonly deletingIds: Ref<readonly string[]>;
    remove: (promotion: PromotionRow) => Promise<void>;
}

export function usePromotionDeletion(deleteById: (id: string) => Promise<void>): PromotionDeletion {
    const msg = useSaMessages('marketing');
    const common = useSaMessages('common');
    const askConfirm = useSuperAdminConfirm();
    const notify = useSuperAdminNotify();
    const errorText = useAdminErrorText();

    const deletingIds = ref<readonly string[]>([]);
    /** From the question to the answer, which a second click on the same row waits for too. */
    const underWay = new Set<string>();

    async function isConfirmed({ internalLabel }: PromotionRow): Promise<boolean> {
        const texts = msg.value.promotionsTab;
        const { ok } = await askConfirm({
            // The internal label may be left empty, and quotation marks around nothing name nothing.
            title: internalLabel.trim()
                ? formatMessage(texts.deleteTitle, { label: internalLabel })
                : texts.delete,
            message: texts.deleteMessage,
            confirmLabel: texts.delete,
            cancelLabel: common.value.cancel,
            tone: 'negative',
        });
        return ok;
    }

    async function remove(promotion: PromotionRow): Promise<void> {
        const { id } = promotion;
        if (underWay.has(id)) return;
        underWay.add(id);
        try {
            if (!(await isConfirmed(promotion))) return;
            deletingIds.value = [...deletingIds.value, id];
            await deleteById(id);
        } catch (err) {
            notify('negative', errorText(err));
        } finally {
            underWay.delete(id);
            deletingIds.value = deletingIds.value.filter((deleting) => deleting !== id);
        }
    }

    return { deletingIds, remove };
}
