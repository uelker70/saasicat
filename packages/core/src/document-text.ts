// What a document states in both its languages: German first, with English
// beside it, so that a subscriber abroad reads it too. Used by the shipped
// renderer for what it writes itself, and for the titles the platform gives a
// contract line of its own, which reach the page as they were frozen.

import type { CalendarDay } from './zoned-day.js';

/** A text in German and in English. */
export interface DocumentText {
    readonly de: string;
    readonly en: string;
}

/** Both languages as one text, as a document shows it: `Rechnung / Invoice`. */
export function bilingual(text: DocumentText): string {
    return `${text.de} / ${text.en}`;
}

/** A day as a document shows it, in either language: `01.02.2026`. */
export function dayOnDocument(day: CalendarDay): string {
    const [year, month, date] = day.split('-');
    return `${date}.${month}.${year}`;
}
