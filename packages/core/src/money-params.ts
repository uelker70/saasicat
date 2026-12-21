// The values of a refusal that are money.
//
// A refusal carries the values its sentence names beside it (`params`), so a
// reader's catalogue can build the sentence in their language. An amount among
// them is a number in the currency the refusal names beside it
// (`params.currency`); how a reader sees it written is the application's
// business, as for every other amount it shows. So a refusal names which of its
// values are amounts (`moneyParams`), and a page writes exactly those with its
// own formatter in that currency (`SC-UI-033`), rather than guessing from a
// value's shape — a count or a limit is a number as well. The server's own
// English sentence, which a log and a command line read, names each amount to
// the cent with its currency after it: `19.00 EUR`.

import { toCents } from './money.js';

/** How a page writes `amount` in `currency`. */
export type MoneyWriter = (amount: number, currency: string) => string;

/**
 * `params` with each value `moneyParams` names written by `write`, in the
 * currency `params.currency` names. A name that is not there, or whose value is
 * no finite number, is left as it is, and so is every value where `params`
 * names no currency; `moneyParams` arrives in a response, so anything but a
 * list of names names nothing.
 */
export function writeMoneyParams<Value>(
    params: Readonly<Record<string, Value>>,
    moneyParams: unknown,
    write: MoneyWriter,
): Record<string, Value | string> {
    const currency = params.currency;
    if (!Array.isArray(moneyParams) || typeof currency !== 'string') return { ...params };
    const written: Record<string, Value | string> = { ...params };
    for (const name of moneyParams) {
        if (typeof name !== 'string') continue;
        const amount = written[name];
        if (typeof amount === 'number' && Number.isFinite(amount)) {
            written[name] = write(amount, currency);
        }
    }
    return written;
}

/**
 * An amount as the server's own sentence names it: to the cent, a point
 * before the cents, a minus before a negative one and its currency after it —
 * `19.00 EUR`, `-0.01 EUR`. The same in every installation, so a log reads
 * alike wherever it was written.
 */
export function moneyInFixedForm(amount: number, currency: string): string {
    const cents = toCents(amount);
    const unsigned = Math.abs(cents);
    const sign = cents < 0 ? '-' : '';
    const units = Math.trunc(unsigned / 100);
    const rest = String(unsigned % 100).padStart(2, '0');
    return `${sign}${units}.${rest} ${currency}`;
}
