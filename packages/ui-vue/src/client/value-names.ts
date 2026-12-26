// A word of the platform's own (`ACTIVE`, `hard`) as the interface calls it.

/**
 * What `names` calls `value`. A value it does not know is an application's own,
 * or one a newer server sends, and reads as it was sent.
 *
 * Naming the union (`nameOfValue<PromoCodeStatus>(…)`) makes a value of the
 * platform without a name fail to compile.
 */
export function nameOfValue<Known extends string>(
    names: Readonly<Record<Known, string>>,
    value: string,
): string {
    const known = Object.entries<string>(names).find(([key]) => key === value);
    return known?.[1] ?? value;
}

/** A value the platform has no word for, as it was sent; a dash where none was. */
export function asSent(value: unknown): string {
    return typeof value === 'number' || (typeof value === 'string' && value) ? String(value) : '—';
}
