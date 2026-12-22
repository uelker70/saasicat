// What the application's mail says of a message it could not hand on, without
// what must not be kept: the recipient's address, and the token of a payment
// link. A mail server often answers with the recipient in it, and a mail client
// with the message, so what it says is cleaned before it is logged or recorded.
// The address of a page at the gateway is left out of a failed write likewise.

/** Stands in the text for the recipient's address. */
const ADDRESS_LEFT_OUT = '[invoice email]';

/** Stands in the text for the token of a payment link, or a part of it. */
const TOKEN_LEFT_OUT = '[payment link token]';

/** Stands in the text for the address of a page at the gateway. */
const PAGE_LEFT_OUT = '[payment page]';

/**
 * From how many characters on a run of a token counts as part of it: a message
 * cut off, or a line broken inside a link, leaves part of the token, and few
 * enough characters missing can be tried. Fewer than these say nothing, and
 * would be found in ordinary words.
 */
const TOKEN_PART_LENGTH = 8;

/** How deep a chain of causes is followed; one that is its own cause has no end. */
const CAUSES_FOLLOWED = 5;

/**
 * How many characters of a message, and of a stack with its causes, are kept.
 * What a server answers has no bound of its own, each character is compared with
 * the whole token, and nobody reads a log line of megabytes.
 */
const TEXT_KEPT_LENGTH = 10_000;

/** Stands at the end of a text that was longer. */
const CUT_OFF = ' [cut off]';

/** What of a message must not be kept once it could not be handed on. */
export interface MailSecrets {
    /** The token of the payment link it carried. */
    readonly token: string;
    /** Where it was to go. */
    readonly address: string;
}

/**
 * `error` as it can be logged: a new error with the message and the stack of
 * `error` and, in that stack, those of its causes, all without the token —
 * whole, in part, or written as a URL or a mail body writes it — and without
 * the address. A text longer than `TEXT_KEPT_LENGTH` is cut off there.
 * Everything else an error carries, such as the message a mail client could not
 * send, is left behind.
 */
export function withoutMailSecrets(error: unknown, secrets: MailSecrets): Error {
    const kept = new Error(withoutSecrets(messageOf(error), secrets));
    kept.stack = withoutSecrets(stackWithCauses(error), secrets);
    return kept;
}

/** `error` as `withoutMailSecrets` cleans it, of the token of a payment link alone. */
export function withoutPaymentLinkToken(error: unknown, token: string): Error {
    return withoutMailSecrets(error, { token, address: '' });
}

/**
 * `error` as a write of the page at `url` can fail with: a new error with the
 * message and the stack of `error` and of its causes, without the address, which
 * a driver names among the values of the statement that failed. Whoever has it
 * can open the page.
 */
export function withoutPageAddress(error: unknown, url: string): Error {
    const kept = new Error(messageOf(error).replaceAll(url, PAGE_LEFT_OUT));
    kept.stack = stackWithCauses(error).replaceAll(url, PAGE_LEFT_OUT);
    return kept;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The stack of `error`, and below it that of each cause: a mail client often says there what went wrong. */
function stackWithCauses(error: unknown): string {
    const stacks: string[] = [];
    let current = error;
    while (current !== undefined && stacks.length <= CAUSES_FOLLOWED) {
        stacks.push(
            current instanceof Error ? (current.stack ?? current.message) : messageOf(current),
        );
        current = current instanceof Error ? current.cause : undefined;
    }
    return stacks.join('\nCaused by: ');
}

/**
 * `text` without `secrets`, cut off beyond `TEXT_KEPT_LENGTH`. A longer text is
 * cut before it is cleaned, so the work has a bound, and an address that cut
 * runs through is no longer found: a margin as long as an address is written is
 * read as well, and left out afterwards with whatever part of one it ends on.
 */
function withoutSecrets(text: string, { token, address }: MailSecrets): string {
    const writtenAddress = encodeURIComponent(address);
    const margin = Math.max(address.length, writtenAddress.length, TOKEN_PART_LENGTH);
    const read = text.slice(0, TEXT_KEPT_LENGTH + margin);
    const isReadWhole = read.length === text.length;
    const withoutTheToken = [token, ...inBase64(token)].reduce(withoutToken, read);
    const cleaned = withoutAddress(withoutAddress(withoutTheToken, address), writtenAddress);
    const kept = isReadWhole ? cleaned : cleaned.slice(0, -margin);
    if (isReadWhole && kept.length <= TEXT_KEPT_LENGTH) return kept;
    return `${kept.slice(0, TEXT_KEPT_LENGTH)}${CUT_OFF}`;
}

/**
 * How `token` reads in a text written as base64 — which a mail body of other
 * than ASCII letters often is —, by how many bytes past a multiple of three it
 * begins at. The characters it shares with what stands before or after it are
 * left out: they are not its own.
 */
function inBase64(token: string): string[] {
    return [0, 1, 2].map((before) => {
        const bytes = Buffer.concat([Buffer.alloc(before), Buffer.from(token)]);
        const own = Math.floor((bytes.length * 8) / 6);
        return bytes.toString('base64').slice(Math.ceil((before * 8) / 6), own);
    });
}

/**
 * `message` with every occurrence of `address` in it, whatever its case,
 * replaced. Each window of the message is compared on its own rather than the
 * whole message lower-cased at once: a letter such as `İ` lower-cases into two
 * code units, and the positions found in the lower-cased copy would no longer
 * be the message's.
 */
export function withoutAddress(message: string, address: string): string {
    const sought = address.toLowerCase();
    if (sought === '') return message;
    let kept = '';
    let from = 0;
    let at = 0;
    while (at + address.length <= message.length) {
        if (message.slice(at, at + address.length).toLowerCase() !== sought) {
            at += 1;
            continue;
        }
        kept += `${message.slice(from, at)}${ADDRESS_LEFT_OUT}`;
        at += address.length;
        from = at;
    }
    return kept + message.slice(from);
}

/** One character as the text means it, and where the text writes it. */
interface WrittenCharacter {
    readonly character: string;
    readonly from: number;
    readonly to: number;
}

/** `text` with every run of `token` in it, however it is written, replaced. */
function withoutToken(text: string, token: string): string {
    const written = charactersOf(text);
    let kept = '';
    let from = 0;
    let at = 0;
    while (at < written.length) {
        const length = longestPartAt(written, at, token);
        const first = written[at];
        const last = written[at + length - 1];
        if (length < TOKEN_PART_LENGTH || !first || !last) {
            at += 1;
            continue;
        }
        kept += `${text.slice(from, first.from)}${TOKEN_LEFT_OUT}`;
        from = last.to;
        at += length;
    }
    return kept + text.slice(from);
}

/** How many characters from `at` on are a run of `token`, wherever in it the run begins. */
function longestPartAt(written: readonly WrittenCharacter[], at: number, token: string): number {
    let longest = 0;
    for (let start = 0; start < token.length; start += 1) {
        let length = 0;
        while (
            start + length < token.length &&
            written[at + length]?.character === token[start + length]
        ) {
            length += 1;
        }
        longest = Math.max(longest, length);
    }
    return longest;
}

/**
 * The characters `text` means: an escape of a URL (`%5F`, escaped again as
 * `%255F`) or of a mail body (`=5F`) is the one character it stands for.
 */
function charactersOf(text: string): WrittenCharacter[] {
    const written: WrittenCharacter[] = [];
    let at = 0;
    while (at < text.length) {
        const from = at;
        const escape = escapeAt(text, at);
        const character = escape?.character ?? text.charAt(at);
        at += escape?.length ?? 1;
        written.push({ character, from, to: at });
    }
    return written;
}

/** The character an escape at `at` stands for, with the length it is written in; `null` where none is. */
function escapeAt(text: string, at: number): { character: string; length: number } | null {
    const sign = text.charAt(at);
    if (sign !== '%' && sign !== '=') return null;
    let digits = at + 1;
    // An escape escaped again writes its own sign as `%25`.
    while (sign === '%' && text.startsWith('25', digits)) digits += 2;
    const code = byteOf(text.slice(digits, digits + 2));
    if (code === null) return null;
    return { character: String.fromCharCode(code), length: digits + 2 - at };
}

/** The byte two hexadecimal digits write; `null` for anything else. */
function byteOf(digits: string): number | null {
    return /^[0-9a-f]{2}$/i.test(digits) ? Number.parseInt(digits, 16) : null;
}
