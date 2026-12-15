// What the administration answers, held to `admin-api.openapi.yaml`: a page and
// a client of somebody else's are written from that document.

import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import yaml from 'js-yaml';

const DOCUMENT = new URL('../../../spec/admin-api.openapi.yaml', import.meta.url);

/**
 * The schemas with every object that lists its fields closed to any other, so
 * that a field the platform answers and the document does not name is found as
 * well as one it names and the platform does not answer.
 */
function closed(node) {
    if (Array.isArray(node)) return node.map(closed);
    if (!node || typeof node !== 'object') return node;
    const entries = Object.entries(node).map(([key, child]) => [key, closed(child)]);
    const schema = Object.fromEntries(entries);
    if (schema.type === 'object' && schema.properties && !('additionalProperties' in schema)) {
        schema.additionalProperties = false;
    }
    return schema;
}

const { components } = yaml.load(readFileSync(DOCUMENT, 'utf8'), { schema: yaml.JSON_SCHEMA });
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ $id: 'admin-api', components: { schemas: closed(components.schemas) } });

/** What of `value` does not fit the document's schema `name`, one line per finding; empty where it fits. */
export function misfitsOf(name, value) {
    const fits = ajv.compile({ $ref: `admin-api#/components/schemas/${name}` });
    if (fits(value)) return [];
    return fits.errors.map(
        ({ instancePath, message, params }) =>
            `${name}${instancePath}: ${message} ${JSON.stringify(params)}`,
    );
}
