// An amount as an operator types it, and as the platform stores it.
//
// The platform keeps an amount as a decimal string with a point and two places
// (`"12345.67"`); an operator writes it the way the interface's language does,
// `12.345,67` or `12,345.67`. A form holds the first and shows the second.
//
// Framework-free, so the rules are tested without a browser.

/** What a typed amount says: an amount, nothing at all, or nothing readable. */
export type PriceReading =
    { readonly readable: true; readonly amount: string | null } | { readonly readable: false };

const DECIMAL_PLACES = 2;
const GROUP_LENGTH = 3;
const SPACE = ' ';
const UNREADABLE: PriceReading = { readable: false };

const DIGITS_ONLY = /^\d+$/;
/** An amount as this module writes it into a form. */
const STORED_AMOUNT = /^\d+\.\d{2}$/;

interface Separators {
    readonly group: string;
    readonly decimal: string;
}

const separatorsByLocale = new Map<string, Separators>();

function separatorsOf(intlLocale: string): Separators {
    let separators = separatorsByLocale.get(intlLocale);
    if (!separators) {
        const parts = new Intl.NumberFormat(intlLocale, {
            useGrouping: true,
            minimumFractionDigits: 1,
        }).formatToParts(1_234_567.8);
        const partOf = (type: Intl.NumberFormatPartTypes): string =>
            parts.find((part) => part.type === type)?.value ?? '';
        separators = { group: partOf('group'), decimal: partOf('decimal') };
        separatorsByLocale.set(intlLocale, separators);
    }
    return separators;
}

/** The whole part without its group signs, or `null` where they are misplaced. */
function ungrouped(whole: string, group: string): string | null {
    const groups = group ? whole.split(group) : [whole];
    if (!groups.every((digits) => DIGITS_ONLY.test(digits))) return null;
    const [first, ...rest] = groups;
    if (first === undefined) return null;
    if (rest.length === 0) return first;
    const wellPlaced =
        first.length <= GROUP_LENGTH && rest.every((digits) => digits.length === GROUP_LENGTH);
    return wellPlaced ? groups.join('') : null;
}

function withoutLeadingZeros(digits: string): string {
    let start = 0;
    while (start < digits.length - 1 && digits[start] === '0') start += 1;
    return digits.slice(start);
}

/**
 * Reads an amount typed in the language of `intlLocale`.
 *
 * The other language's decimal point is taken as one where nothing else can be
 * meant: a single point or comma followed by one or two digits, for a group
 * always has three. `9.90` is nine ninety in German too, while `12.345` is
 * twelve thousand there and no price at all in English, which has three places.
 */
export function readPrice(typed: string, intlLocale: string): PriceReading {
    // Languages that group with a space use a narrow or a no-break one, and a
    // copied amount may carry any of them. As a group sign it is read everywhere,
    // held to groups of three: elsewhere it may stand for a sign that was missed.
    const text = typed.trim().split(/\s/).join(SPACE);
    if (text === '') return { readable: true, amount: null };

    const { group, decimal } = separatorsOf(intlLocale);
    let at = text.indexOf(decimal);
    if (at === -1) {
        const foreign = decimal === ',' ? '.' : ',';
        const only = text.indexOf(foreign);
        const placesAfter = text.length - only - 1;
        const isDecimalPoint =
            only !== -1 &&
            only === text.lastIndexOf(foreign) &&
            placesAfter >= 1 &&
            placesAfter <= DECIMAL_PLACES;
        if (isDecimalPoint) at = only;
    }

    const places = at === -1 ? '' : text.slice(at + 1);
    if (at !== -1 && (!DIGITS_ONLY.test(places) || places.length > DECIMAL_PLACES)) {
        return UNREADABLE;
    }
    const whole = at === -1 ? text : text.slice(0, at);
    const digits = ungrouped(whole, whole.includes(SPACE) ? SPACE : group);
    if (digits === null) return UNREADABLE;
    return {
        readable: true,
        amount: `${withoutLeadingZeros(digits)}.${places.padEnd(DECIMAL_PLACES, '0')}`,
    };
}

/**
 * A stored amount in the one form a draft holds it in, so `"19.9"` from the
 * server and `"19.90"` typed are the same price. Anything that is no amount is
 * handed back as it is.
 */
export function storedPrice(amount: string | null): string | null {
    if (amount === null) return null;
    const reading = readPrice(amount, 'en-US');
    return reading.readable ? reading.amount : amount;
}

/** Whether a draft holds an amount or none, rather than something nobody can read. */
export function isStoredPrice(value: string | null): boolean {
    return value === null || STORED_AMOUNT.test(value);
}

/** Whether a draft names a price and it is zero, which is not the same as naming none. */
export function isZeroPrice(value: string | null): boolean {
    return value !== null && value !== '' && Number(value) === 0;
}

/**
 * An amount as a field shows it, always with its two places. What is no amount
 * stays as it was typed, for the operator to correct.
 */
export function writePrice(value: string | null, intlLocale: string): string {
    if (value === null) return '';
    if (!STORED_AMOUNT.test(value)) return value;
    return new Intl.NumberFormat(intlLocale, {
        minimumFractionDigits: DECIMAL_PLACES,
        maximumFractionDigits: DECIMAL_PLACES,
    }).format(Number(value));
}
