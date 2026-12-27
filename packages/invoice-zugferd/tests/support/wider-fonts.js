// A typeface of an application's own that runs wider than the shipped one:
// the shipped pair with fewer units to its em, which draws every glyph, and
// its advance, larger by that share at the same size.

import { readFile } from 'node:fs/promises';

const TABLES_AT = 12;
const TABLE_ENTRY = 16;
/** Where the `head` table states how many units its em has. */
const UNITS_PER_EM = 18;

async function widened(name, factor) {
    const font = await readFile(new URL(`../../fonts/${name}.ttf`, import.meta.url));
    let entry = TABLES_AT;
    while (font.toString('latin1', entry, entry + 4) !== 'head') entry += TABLE_ENTRY;
    const at = font.readUInt32BE(entry + 8) + UNITS_PER_EM;
    font.writeUInt16BE(Math.round(font.readUInt16BE(at) / factor), at);
    return font;
}

/** The `fonts` option of a renderer, its letters `factor` times as wide as the shipped ones. */
export async function fontsWiderBy(factor) {
    return {
        regular: await widened('Roboto-Regular', factor),
        bold: await widened('Roboto-Bold', factor),
    };
}
