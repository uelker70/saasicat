// translation-catalogue: the German half of this file is German on purpose.
//
// What a version's draft says about itself before it goes on sale: the same
// for a plan's version and an add-on's.

import type { StrictModeWarningCode } from '@saasicat/core';

import { defineMessages } from '../define.js';

/**
 * The hints the check of a version can give. The five codes left out are
 * declared and set nowhere, so there is no sentence to write for them.
 */
export type StrictModeHintCode = Exclude<
    StrictModeWarningCode,
    | 'CAPABILITY_MISSING'
    | 'CAPABILITY_RETIRED'
    | 'FEATURE_MISSING'
    | 'FEATURE_PLANNED_ONLY'
    | 'VERSION_PUBLISH_OVERLAP'
>;

const FEATURE_UNKNOWN_DE = 'Die Funktion „{value}“ gibt es im Code nicht oder nicht mehr.';
const FEATURE_NOT_APPROVED_DE =
    'Die Funktion „{value}“ ist noch nicht freigegeben. Freigeben lässt sie sich auf der Seite „Funktionen“.';
const FEATURE_DEPENDENCY_DE =
    'Eine ausgewählte Funktion braucht „{value}“, das hier nicht ausgewählt ist. Der Mandant muss es dann auf anderem Weg haben, aus seinem Plan oder einem Zusatzpaket.';

const FEATURE_UNKNOWN_EN = 'The feature “{value}” does not exist in the code, or no longer does.';
const FEATURE_NOT_APPROVED_EN =
    'The feature “{value}” is not approved yet. It can be approved on the “Features” page.';
const FEATURE_DEPENDENCY_EN =
    'A chosen feature needs “{value}”, which is not chosen here. The tenant then has to get it another way, from the plan or an add-on.';

const hintsDe: Record<StrictModeHintCode, string> = {
    BUNDLE_FEATURE_UNKNOWN: FEATURE_UNKNOWN_DE,
    PLAN_FEATURE_UNKNOWN: FEATURE_UNKNOWN_DE,
    BUNDLE_FEATURE_NOT_APPROVED: FEATURE_NOT_APPROVED_DE,
    PLAN_FEATURE_NOT_APPROVED: FEATURE_NOT_APPROVED_DE,
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED: FEATURE_DEPENDENCY_DE,
    PLAN_FEATURE_DEPENDENCY_UNSATISFIED: FEATURE_DEPENDENCY_DE,
    QUOTA_MISSING: 'Das Kontingent „{value}“ gibt es im Code nicht oder nicht mehr.',
    QUOTA_NOT_APPROVED:
        'Das Kontingent „{value}“ ist noch nicht freigegeben. Freigeben lässt es sich auf der Seite „Funktionen“.',
    BUNDLE_PLAN_KEY_UNKNOWN: 'Den Plan „{value}“, mit dem es buchbar sein soll, gibt es nicht.',
};

const hintsEn: Record<StrictModeHintCode, string> = {
    BUNDLE_FEATURE_UNKNOWN: FEATURE_UNKNOWN_EN,
    PLAN_FEATURE_UNKNOWN: FEATURE_UNKNOWN_EN,
    BUNDLE_FEATURE_NOT_APPROVED: FEATURE_NOT_APPROVED_EN,
    PLAN_FEATURE_NOT_APPROVED: FEATURE_NOT_APPROVED_EN,
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED: FEATURE_DEPENDENCY_EN,
    PLAN_FEATURE_DEPENDENCY_UNSATISFIED: FEATURE_DEPENDENCY_EN,
    QUOTA_MISSING: 'The quota “{value}” does not exist in the code, or no longer does.',
    QUOTA_NOT_APPROVED:
        'The quota “{value}” is not approved yet. It can be approved on the “Features” page.',
    BUNDLE_PLAN_KEY_UNKNOWN: 'The plan “{value}” it should be bookable with does not exist.',
};

export const versionDraftMessages = defineMessages(
    {
        // A sentence for each `VersionDraftProblem`, said at its field.
        problems: {
            'monthly-price-unreadable':
                'Monatspreis: bitte einen Betrag mit höchstens zwei Nachkommastellen, zum Beispiel 9,90.',
            'yearly-price-unreadable':
                'Jahrespreis: bitte einen Betrag mit höchstens zwei Nachkommastellen, zum Beispiel 99,00.',
            'valid-from-missing': 'Bitte „Gültig ab“ angeben.',
            'valid-until-not-after-valid-from': '„Gültig bis“ muss nach „Gültig ab“ liegen.',
            'change-note-missing':
                'Bitte in einem Satz angeben, was sich ändert. Eine veröffentlichte Version braucht eine Änderungsnotiz.',
        },
        hintsTitle: 'Hinweise der Prüfung: {count}',
        hints: hintsDe,
    },
    {
        problems: {
            'monthly-price-unreadable':
                'Monthly price: please give an amount with at most two decimal places, for example 9.90.',
            'yearly-price-unreadable':
                'Yearly price: please give an amount with at most two decimal places, for example 99.00.',
            'valid-from-missing': 'Please give “Valid from”.',
            'valid-until-not-after-valid-from': '“Valid until” must be after “Valid from”.',
            'change-note-missing':
                'Please say in a sentence what changes. A published version needs a change note.',
        },
        hintsTitle: 'Hints from the check: {count}',
        hints: hintsEn,
    },
);
