// Where a rendered page sets its text: the box each run of glyphs covers, and
// the runs that leave the margins or stand on another.

export const MM = 72 / 25.4;
const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;
/** DIN 5008: 25 mm from the left edge, 20 mm from the right; the rounding of a right-aligned figure. */
const MARGIN = { left: 25 * MM, right: A4_WIDTH - 20 * MM, slack: 0.01 };

/** The box a run of text covers: its advance across, a quarter below its baseline and three above. */
export const boxOf = ({ x, y, size, width }) => ({
    left: x,
    right: x + width,
    bottom: y - size / 4,
    top: y + (size * 3) / 4,
});

const overlap = (a, b) =>
    a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;

/** A page's runs that pass its margins or its lower edge, and the pairs that stand on each other. */
export function misplacedOn(runs) {
    const outside = runs
        .filter(
            (run) =>
                run.x < MARGIN.left - MARGIN.slack ||
                run.x + run.width > MARGIN.right + MARGIN.slack ||
                run.y - run.size / 4 < 0,
        )
        .map((run) => run.text);
    const boxes = runs.map((run) => ({ text: run.text, ...boxOf(run) }));
    const crowded = boxes.flatMap((box, at) =>
        boxes
            .slice(at + 1)
            .filter((other) => overlap(box, other))
            .map((other) => `${box.text} | ${other.text}`),
    );
    return { outside, crowded };
}

/** What `misplacedOn` answers for a page whose every run keeps to its place. */
export const NOTHING_MISPLACED = { outside: [], crowded: [] };
