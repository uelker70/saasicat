import { eq, isNull, type Column, type SQL } from 'drizzle-orm';

/**
 * A column as the caller read it: `null` claims a row where it is empty. `= NULL`
 * is never true in SQL, so an expected null needs `IS NULL` — the typed
 * equivalent of `IS NOT DISTINCT FROM`, with the value mapped by the column.
 */
export function columnIs(column: Column, expected: string | number | Date | null): SQL {
    return expected === null ? isNull(column) : eq(column, expected);
}
