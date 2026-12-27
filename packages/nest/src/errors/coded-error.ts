import {
    ERROR_MESSAGES_EN,
    formatErrorMessage,
    moneyInFixedForm,
    writeMoneyParams,
} from '@saasicat/core';

import type { PlatformErrorBody, PlatformErrorCode } from '@saasicat/core';

type RefusalValues = NonNullable<PlatformErrorBody['params']>;

/**
 * Builds the body of a coded exception.
 *
 * `PlatformErrorBody` declares `message` as required, but a throw site that
 * passes only `{ code }` produces a body without one — NestJS hands an object
 * argument through verbatim. A consumer typing the response then reads
 * `undefined` where a string was promised, and `body.message.includes(...)`
 * throws. Deriving the message from the shipped English catalogue closes that
 * gap, and keeps the fallback text identical to the shipped default by
 * construction.
 *
 * A refusal that names amounts says which in `moneyParams`, with their
 * currency in `params.currency` (`SC-UI-033`): the body carries both for a
 * page to write them as it writes money, and the message names each amount to
 * the cent with its currency, `19.00 EUR`.
 *
 * Use it wherever there is no reason to word the message differently from the
 * catalogue. Where there is one — the message names a method to implement, or
 * a header a page never sees — the sentence is written out beside the code and
 * the reason in front of it, `// Own words: …`; a test refuses it without:
 *
 *     throw new BadRequestException(codedError(REGISTRATION_ERROR_CODES.OTP_INVALID));
 *     throw new NotFoundException(codedError(BILLING_ERROR_CODES.TENANT_NOT_FOUND, { slug }));
 *     throw new ConflictException(codedError(code, { number, owed, currency }, ['owed']));
 */
export function codedError(
    code: PlatformErrorCode,
): Omit<PlatformErrorBody, 'params' | 'moneyParams'>;
export function codedError<Params extends RefusalValues>(
    code: PlatformErrorCode,
    params: Params,
    moneyParams?: readonly string[],
): Omit<PlatformErrorBody, 'params'> & { params: Params };
export function codedError(
    code: PlatformErrorCode,
    params?: RefusalValues,
    moneyParams?: readonly string[],
): PlatformErrorBody;
export function codedError(
    code: PlatformErrorCode,
    params?: RefusalValues,
    moneyParams?: readonly string[],
): PlatformErrorBody {
    const named =
        params && moneyParams ? writeMoneyParams(params, moneyParams, moneyInFixedForm) : params;
    const message = formatErrorMessage(ERROR_MESSAGES_EN[code], named ?? {});
    if (!params) return { code, message };
    return moneyParams ? { code, message, params, moneyParams } : { code, message, params };
}
