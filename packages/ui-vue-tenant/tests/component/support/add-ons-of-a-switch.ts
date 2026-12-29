// What a switch of the plan version does to the add-ons beside the plan, made
// now or on the day it takes effect, as the server states it on a version offer
// and on a retirement's switch — and how the page reads it back. Shared by the
// offer card and the retirement card, which both say it with `AddOnCredits`.

import type { AddOnEndingView, AddOnsOfAChangeView } from '@saasicat/core';

/** Nothing beside the plan is touched. */
export const NO_ADD_ONS: AddOnsOfAChangeView = {
    addOnsEnding: [],
    addOnsOverlapping: [],
    addOnsKeptForTheirQuota: [],
    creditCurrency: null,
    dueNet: 0,
    creditToAccountNet: 0,
};

/** `bundleName`, included in Standard, ends at the switch, crediting `creditNet`. */
export const ending = (bundleName: string, creditNet: number): AddOnEndingView => ({
    subscriptionBundleId: `booking-${bundleName.toLowerCase()}`,
    bundleName,
    coveredBy: 'Standard',
    endsAt: '2026-11-16T00:00:00.000Z',
    creditNet,
});

/**
 * DMS, which the replacement of the version left was to include from 16 December:
 * ended on that day, before the switch, crediting `creditNet`.
 */
export const endedAtRetirement = (creditNet: number): AddOnEndingView => ({
    ...ending('DMS', creditNet),
    coveredBy: 'Standard Plus',
    endsAt: '2026-12-15T23:00:00.000Z',
    endedOn: '2026-12-16',
});

/** DMS ends, crediting 7.50, of which `toAccountNet` is left for the account (Examples C and G). */
export const dmsEnds = (toAccountNet: number): AddOnsOfAChangeView => ({
    ...NO_ADD_ONS,
    addOnsEnding: [ending('DMS', 7.5)],
    creditCurrency: 'EUR',
    creditToAccountNet: toAccountNet,
});

/** DMS is cancelled to 1 December, which the store cannot bring forward: paid twice until then. */
export const DMS_OVERLAPS: AddOnsOfAChangeView = {
    ...NO_ADD_ONS,
    addOnsOverlapping: [
        {
            subscriptionBundleId: 'booking-dms',
            bundleName: 'DMS',
            coveredBy: 'Standard',
            lastDay: '2026-11-30',
        },
    ],
    dueNet: 3,
};

/** DMS plus adds to a quota, so it stays though Standard includes every feature of it. */
export const DMS_PLUS_KEPT: AddOnsOfAChangeView = {
    ...NO_ADD_ONS,
    addOnsKeptForTheirQuota: [
        { subscriptionBundleId: 'booking-dms-plus', bundleName: 'DMS plus', coveredBy: 'Standard' },
    ],
    dueNet: 3,
};

/** The sentences `DEFAULT_I18N_DE` says for the cases above, with amounts as `€ 0.00`. */
export const SAID = {
    dmsEnds:
        'DMS ist in Standard enthalten. Ihr Zusatzpaket endet mit diesem Wechsel, und für die Zeit danach rechnen wir Ihnen € 7.50 an.',
    dmsEndedAtRetirement:
        'DMS sollte ab dem 2026-12-16 in Standard Plus enthalten sein, weil Ihre bisherige Version eingestellt wird. Ihr Zusatzpaket endet deshalb rückwirkend zu diesem Tag, und für die Zeit danach rechnen wir Ihnen € 7.74 an. Enthält Ihre neue Auswahl es nicht, können Sie es danach neu buchen.',
    dmsEndedAtRetirementUnpaid:
        'DMS sollte ab dem 2026-12-16 in Standard Plus enthalten sein, weil Ihre bisherige Version eingestellt wird. Ihr Zusatzpaket endet deshalb rückwirkend zu diesem Tag. Enthält Ihre neue Auswahl es nicht, können Sie es danach neu buchen.',
    dmsOverlaps:
        'DMS ist gekündigt und läuft bis 2026-11-30; bis dahin bezahlen Sie seine Funktionen doppelt, einmal in Standard.',
    dmsPlusKept:
        'Standard enthält bereits alle Funktionen von DMS plus. DMS plus läuft wegen seines Kontingents weiter.',
    toAccount: (amount: string) =>
        `Nach der Anrechnung zahlen Sie heute nichts; ${amount} werden Ihrem Konto gutgeschrieben.`,
    due: (amount: string) => `Nach der Anrechnung heute zu zahlen ${amount}`,
};

/** What `within` says of the add-ons: each line, and what is left after the credits. */
export function addOnsSaidIn(within: Element | null): { lines: string[]; total: string | null } {
    const block = within?.querySelector('.sp-addon-credits') ?? null;
    if (!block) return { lines: [], total: null };
    const words = (node: Element) => node.textContent!.split(/\s+/).join(' ').trim();
    const total = block.querySelector('.sp-addon-credits__total');
    // What is left to pay sits as a label beside its amount, two elements.
    const due = total?.classList.contains('sp-addon-credits__total--due')
        ? [...total.children].map(words).join(' ')
        : null;
    return {
        lines: [...block.querySelectorAll('li')].map(words),
        total: due ?? (total ? words(total) : null),
    };
}
