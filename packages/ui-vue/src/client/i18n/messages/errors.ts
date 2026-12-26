// translation-catalogue: the German half of this file is German on purpose.
// What to tell a user when a request failed. `codes` is the platform's own
// catalogue of refusals, the one its routes word their English messages from,
// so a refusal reads in the interface's language with its values. `values` names
// those of them that are a word of the platform's own, `MONTHLY` or
// `PLAN_MISMATCH`, which the sentence would otherwise repeat; the ones another
// page already names are taken from there (`errorWordingOf`). The rest is
// for when the failing side said nothing itself; each of those keys answers
// one question — "what went wrong" — so none of them says what was being done;
// the heading beside it does, `common.errorLoadFailed` where a page read.
//
// `adminErrorMessage()` reaches exactly one of these per error: a code's
// sentence where the refusal carries every value it names, and a key below
// only when the response carried no message of its own.
//
// `network`, `emptyResponse` and `unexpected` all describe a request with no
// HTTP status and must not be swapped. The first two are reached only when a
// seam declared which one it was (`markTransportFailure`, `markEmptyResponse`);
// `unexpected` is what is left when nothing knows — including the JavaScript
// faults that used to be reported as connection problems.

import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    REFUSAL_VALUE_NAMES_DE,
    REFUSAL_VALUE_NAMES_EN,
} from '@saasicat/core';

import { defineMessages } from '../define.js';

export const errorsMessages = defineMessages(
    {
        network: 'Die Anfrage konnte nicht abgeschlossen werden. Bitte Verbindung prüfen.',
        emptyResponse:
            'Der Server hat nichts zurückgegeben. Bitte prüfen, ob die Änderung angekommen ist.',
        unauthorized: 'Die Sitzung ist abgelaufen. Bitte erneut anmelden.',
        forbidden: 'Für diese Aktion fehlt die Berechtigung.',
        notFound: 'Der angeforderte Eintrag existiert nicht mehr.',
        conflict: 'Der Eintrag wurde zwischenzeitlich geändert. Bitte neu laden.',
        validation: 'Die Eingaben wurden nicht akzeptiert.',
        rateLimited: 'Zu viele Anfragen. Bitte kurz warten und erneut versuchen.',
        server: 'Der Server konnte die Anfrage nicht verarbeiten.',
        httpStatus: 'Die Anfrage ist fehlgeschlagen (HTTP {status}).',
        unexpected: 'Es ist ein unerwarteter Fehler aufgetreten. Bitte erneut versuchen.',
        codes: ERROR_MESSAGES_DE,
        values: REFUSAL_VALUE_NAMES_DE,
    },
    {
        network: 'The request could not be completed. Please check your connection.',
        emptyResponse: 'The server returned nothing. Please check whether the change was applied.',
        unauthorized: 'Your session has expired. Please sign in again.',
        forbidden: 'You do not have permission for this action.',
        notFound: 'The requested entry no longer exists.',
        conflict: 'The entry changed in the meantime. Please reload.',
        validation: 'The input was not accepted.',
        rateLimited: 'Too many requests. Please wait a moment and try again.',
        server: 'The server could not process the request.',
        httpStatus: 'The request failed (HTTP {status}).',
        unexpected: 'Something went wrong. Please try again.',
        codes: ERROR_MESSAGES_EN,
        values: REFUSAL_VALUE_NAMES_EN,
    },
);
