/**
 * Every sentence of a catalogue as `[key, text]`. A leaf of any other kind fails:
 * skipped, a sentence built by a function would leave the checks unnoticed.
 */
export function sentencesOf(tree, prefix = '') {
    return Object.entries(tree).flatMap(([name, value]) => {
        const key = `${prefix}${name}`;
        if (typeof value === 'string') return [[key, value]];
        if (typeof value !== 'object' || value === null) {
            throw new TypeError(
                `${key} is a ${typeof value}, which this check cannot read as a sentence`,
            );
        }
        return sentencesOf(value, `${key}.`);
    });
}

/** The words of a sentence, one space around each, without its placeholders. */
function wordsOf(sentence) {
    const words = sentence
        .replace(/\{\w+\}/g, ' ')
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter((word) => word !== '');
    return ` ${words.join(' ')} `;
}

/**
 * The retired name a sentence says, or `undefined`. Both lists are lower-case
 * with one space where the text has anything between two words. A `spelling` is
 * found inside a longer word too, so its stem covers an inflection and a
 * compound; a `word` only as a whole one, for the ones another word contains:
 * “diff” in “Differenz”, “key” in “Keycloak”.
 */
export function retiredNameIn(sentence, { spellings = [], words = [] }) {
    const said = wordsOf(sentence);
    return (
        spellings.find((spelling) => said.includes(spelling)) ??
        words.find((word) => said.includes(` ${word} `))
    );
}
