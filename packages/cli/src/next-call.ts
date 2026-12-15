/** Text a POSIX shell reads as one word as it stands. */
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

/**
 * The call to run next, as an operator copies it into their shell from what a
 * command printed: each of `words` one word of it. An empty one stays visible
 * as `""`, a place for the operator to fill in.
 */
export function nextCall(words: readonly string[]): string {
    return ['<app>', ...words.map(asOneWord)].join(' ');
}

function asOneWord(text: string): string {
    if (text === '') return '""';
    if (PLAIN_WORD.test(text)) return text;
    // Nothing is special between single quotes, and a single quote cannot stand
    // there: it is written between two quoted parts, escaped.
    return `'${text.split("'").join(`'\\''`)}'`;
}
