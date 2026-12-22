/** Express's response and Fastify's reply both say `header(name, value)`. */
export interface ResponseWithHeaders {
    header?: (name: string, value: string) => unknown;
    setHeader?: (name: string, value: string) => unknown;
}

/** Sets a header of `response`, whichever web framework it is of. */
export function setResponseHeader(
    response: ResponseWithHeaders,
    name: string,
    value: string,
): void {
    if (typeof response.header === 'function') response.header(name, value);
    else if (typeof response.setHeader === 'function') response.setHeader(name, value);
}
