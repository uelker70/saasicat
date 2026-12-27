import {
    localMomentInZone,
    moneyInFixedForm,
    type AdminTenantDeletionBegun,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type DeletionActorRole,
    type OperatorDeletionCategory,
    type TenantDeletionHeldBeforeBeginning,
} from '@saasicat/core';

import { nextCall } from './next-call.js';

/** What holds a deletion, as the preview names it. */
const HELD_BY: Readonly<Record<TenantDeletionHeldBeforeBeginning['reason'], string>> = {
    'installation-unmarked': 'this database carries no installation mark',
    'installation-differs': 'this database is marked as another installation',
    'no-subscriber': 'it has no subscriber to keep the record with',
    'contract-runs-past-end': 'a contract runs past the end of its subscription',
    pilot: 'its subscription is a pilot',
    'pilot-unknown': 'whether its subscription is a pilot cannot be told',
    suspended: 'the operator has suspended it',
    'plan-change-due':
        'a change of its plan is due and not made, so nothing is charged since the date of the ' +
        'change and deleting the tenant loses what it owes from then on',
    'account-unreadable':
        'what it still owes cannot be worked out, so deleting the tenant loses it and nobody ' +
        'knows how much; the server log says why',
};

/** Who took an export: a role, since the preview names nobody (`SC-PRIV-029`). */
const TAKEN_BY: Readonly<Record<DeletionActorRole, string>> = {
    'tenant-admin': "the tenant's administrator",
    operator: 'the operator',
    run: 'the platform',
};

/** What each kind of reason says. */
const KINDS: Readonly<Record<OperatorDeletionCategory, string>> = {
    abuse: 'the tenant misuses the application',
    'authority-order': 'an authority ordered it',
    'tenant-request': 'the tenant asked for it',
    'other-legal': 'another legal reason',
    due: 'its deletion day has come, and only the platform held it',
};

/**
 * What deleting the tenant now would do, for the terminal, with the call that
 * does it. The call names whom the operator acted `as` where they said so, and
 * leaves the name, the kind of reason and the reason empty: the operator types
 * them. Where the tenant cannot be deleted by hand there is no call, and why is
 * left to the refusal the command ends with, so that it is said once.
 */
export function deleteNowPreviewText(
    preview: AdminTenantDeletionPreview,
    { as, timeZone }: { readonly as?: string; readonly timeZone: string },
): string {
    const standing = standingLines(preview, timeZone);
    if (preview.refusal !== null) {
        return [
            `${whichTenant(preview)} cannot be deleted by hand now; nothing is written.`,
            ...standing,
        ].join('\n');
    }
    return [
        `${whichTenant(preview)} would be deleted ` +
            (preview.dayHasCome
                ? 'although the platform holds it past its deletion day'
                : 'before its deletion day') +
            ' — nothing is written yet.',
        ...standing,
        ...unchargedLines(preview),
        ...keepLines(preview),
        'Kinds of reason:',
        ...kindLines(preview),
        'Confirming closes the tenant for everybody at once, and the next run erases its data. ' +
            'That cannot be undone.',
        'Type the name as it stands above. The reason stays with the record of the deletion; ' +
            'word it so that it names nobody.',
        'To delete it, fill in and run:',
        `  ${confirmingCall(preview, as)}`,
    ].join('\n');
}

/** What was begun, for the terminal. */
export function deletionBegunText(
    slug: string,
    { tenantId, startedAt, deletesOn }: AdminTenantDeletionBegun,
    timeZone: string,
): string {
    return (
        `Tenant ${slug} (id ${tenantId}) is closed for everybody since ` +
        `${moment(startedAt, timeZone)} (${timeZone}); the next run erases its data. ` +
        `Its deletion day was ${deletesOn}.`
    );
}

const whichTenant = ({ tenant }: AdminTenantDeletionPreview): string =>
    `Tenant ${tenant.slug} (id ${tenant.id})`;

/** How the tenant stands, whether or not it can be deleted. */
function standingLines(preview: AdminTenantDeletionPreview, timeZone: string): string[] {
    const { tenant, deletesOn, dayHasCome, heldBy, heldPastDay } = preview;
    return [
        `Name: ${onOneLine(tenant.name)}`,
        'Deletion day: ' +
            (deletesOn === null
                ? 'none, no end of its subscription decides one'
                : `${deletesOn}, ${dayHasCome ? 'which has come' : 'not reached yet'}`),
        `Held by: ${heldBy.length === 0 ? 'nothing' : namesOf(heldBy.map(({ reason }) => reason))}`,
        ...(heldPastDay === null
            ? []
            : [
                  `Held past its day since ${heldPastDay.fromDays.from}, first because ` +
                      `${namesOf(heldPastDay.by)}`,
              ]),
        ...exportLines(preview, timeZone),
    ];
}

const namesOf = (reasons: readonly TenantDeletionHeldBeforeBeginning['reason'][]): string =>
    reasons.map((reason) => HELD_BY[reason]).join('; ');

function exportLines(
    { exportOfferedFrom, exportBlockedBySuspension, downloads }: AdminTenantDeletionPreview,
    timeZone: string,
): string[] {
    if (exportOfferedFrom === null) return [];
    return [
        `Export offered since ${moment(exportOfferedFrom, timeZone)} (${timeZone}); ` +
            (downloads.length === 0 ? 'nobody has taken it.' : 'taken:'),
        ...downloads.map(
            ({ at, by, size }) => `  ${moment(at, timeZone)} by ${TAKEN_BY[by]}, ${size} bytes`,
        ),
        ...(exportBlockedBySuspension
            ? ['A suspension kept the export from being taken at some moment since then.']
            : []),
    ];
}

/**
 * What the deletion takes along of the tenant's account, a line for each
 * currency; none where nothing is open, and where it cannot be worked out, which
 * the line of what holds the deletion says (`SC-ADM-077`). While a change of the
 * plan is due and not made it is what is open for the time before the change, and
 * where not knowing whether the tenant is a pilot hides that hold, it is said here
 * that more is lost.
 */
function unchargedLines({ uncharged, heldBy }: AdminTenantDeletionPreviewAllowed): string[] {
    if (!uncharged) return [];
    const { due, awaitingRenewal, upToPlanChange } = uncharged;
    const holdSaysIt = heldBy.some(({ reason }) => reason === 'plan-change-due');
    const forWhen = upToPlanChange ? ' for the time before the change of its plan' : '';
    const catchesUp = upToPlanChange
        ? 'the change of its plan and the renewal are made up for before'
        : 'the renewal catches up before';
    return [
        ...(upToPlanChange && !holdSaysIt ? [`Besides, ${HELD_BY['plan-change-due']}.`] : []),
        ...due.map(
            ({ currency, amountNet }) =>
                `Not ${amountNet > 0 ? 'charged' : 'credited'} yet${forWhen}: ` +
                `${moneyInFixedForm(Math.abs(amountNet), currency)} net. Deleting the tenant ` +
                'loses it, unless its account is charged before.',
        ),
        ...awaitingRenewal.map(
            ({ currency, amountNet }) =>
                `Not renewed and so not charged yet${forWhen}: ` +
                `${moneyInFixedForm(amountNet, currency)} net. Deleting the tenant loses it, ` +
                `unless ${catchesUp}.`,
        ),
    ];
}

function keepLines({ keep }: AdminTenantDeletionPreviewAllowed): string[] {
    if (keep.length === 0) {
        return ['The application reports nothing it has to keep for obligations of its own.'];
    }
    return [
        'It has to keep for obligations of its own, as the application reports:',
        ...keep.map(({ labels, count }) => `  ${labels.en}: ${count}`),
    ];
}

function kindLines({ categories }: AdminTenantDeletionPreviewAllowed): string[] {
    const width = Math.max(...categories.map((category) => category.length));
    return categories.map((category) => `  ${category.padEnd(width)}  ${KINDS[category]}`);
}

function confirmingCall(preview: AdminTenantDeletionPreviewAllowed, as: string | undefined) {
    return nextCall([
        'tenants',
        'delete-now',
        preview.tenant.slug,
        ...(as === undefined ? [] : ['--as', as]),
        '--apply',
        '--preview',
        preview.digest,
        '--name',
        '',
        '--category',
        '',
        '--reason',
        '',
    ]);
}

/** A moment as a clock in `timeZone` shows it. */
const moment = (at: string, timeZone: string): string =>
    localMomentInZone(new Date(at), timeZone).replace('T', ' ');

/**
 * The name a tenant gave itself, as a terminal shows it in one line: a control
 * character is spelled out, so that it neither moves the cursor nor starts a
 * line that reads as the command's own.
 */
function onOneLine(name: string): string {
    return name.replace(
        /\p{Cc}/gu,
        (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
}
