// The two sentences of the price page that name the length of a trial. A trial
// may last a single day, which German and English word differently from several.

import { formatMessage } from '../../client/i18n/format.js';
import type { marketingMessages } from '../../client/i18n/messages/marketing.js';

type MarketingWords = (typeof marketingMessages)['de'];

/** What the button of a plan with a trial says. */
export function trialCtaText(words: MarketingWords['cta'], days: number): string {
    return formatMessage(days === 1 ? words.trialOne : words.trial, { days });
}

/** The line below that button. */
export function trialNoteText(words: MarketingWords['preview'], days: number): string {
    return formatMessage(days === 1 ? words.trialNoteOne : words.trialNote, { days });
}
