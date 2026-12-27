import type { PromotionType } from '@saasicat/core';

import type { SaMessages } from './i18n/messages.js';

/** What each type of promotion is called, for the choice between them and for a refusal that names one. */
export function promotionTypeNames(
    texts: SaMessages['marketing']['promotionsTab'],
): Record<PromotionType, string> {
    return {
        percent: texts.typePercent,
        amount: texts.typeAmount,
        intro: texts.typeIntro,
        freeMonths: texts.typeFreeMonths,
    };
}
