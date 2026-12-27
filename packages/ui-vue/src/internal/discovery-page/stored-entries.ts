// What the server holds of the catalogue, as far as this application knows, and
// the order in which it writes there.
//
// Both outlive the page. A save goes on after the operator went elsewhere, and
// the page they come back to edits the same entries: a translation is saved as
// all of the entry's translations together, so a save built from what only one
// of the two pages knows would delete what the other one saved.

import type { FeatureCatalogEntryRow, QuotaCatalogEntryRow } from '@saasicat/core';
import { getCurrentInstance, shallowReactive, type App } from 'vue';

export interface StoredEntries<Row> {
    /**
     * The point in time of a row that is asked for now; later ones are higher. A
     * save's answer is as of its arrival: a list asked for while the save ran may
     * have been read before it.
     */
    now: () => number;
    /** Takes over `row` as of `asOf`, unless a later one is known already. */
    learn: (key: string, row: Row, asOf: number) => void;
    rowOf: (key: string) => Row | undefined;
    /** Runs `task` once every earlier task of the same entry is done, however that one ended. */
    inTurn: (key: string, task: () => Promise<void>) => void;
}

export interface StoredCatalogue {
    features: StoredEntries<FeatureCatalogEntryRow>;
    quotas: StoredEntries<QuotaCatalogEntryRow>;
}

function storedEntries<Row>(): StoredEntries<Row> {
    const known = shallowReactive(new Map<string, { row: Row; asOf: number }>());
    const lastTask = new Map<string, Promise<void>>();
    let clock = 0;
    return {
        now: () => {
            clock += 1;
            return clock;
        },
        learn: (key, row, asOf) => {
            if ((known.get(key)?.asOf ?? 0) <= asOf) known.set(key, { row, asOf });
        },
        rowOf: (key) => known.get(key)?.row,
        inTurn: (key, task) => {
            const before = lastTask.get(key);
            const turn = before ? before.then(task, task) : task();
            lastTask.set(key, turn);
            const done = () => {
                if (lastTask.get(key) === turn) lastTask.delete(key);
            };
            turn.then(done, done);
        },
    };
}

const catalogues = new WeakMap<App, StoredCatalogue>();

/** The catalogue of the application the calling component is mounted in. */
export function useStoredCatalogue(): StoredCatalogue {
    const app = getCurrentInstance()?.appContext.app;
    if (!app) throw new Error('useStoredCatalogue: call it in the setup of a mounted component.');
    let catalogue = catalogues.get(app);
    if (!catalogue) {
        catalogue = { features: storedEntries(), quotas: storedEntries() };
        catalogues.set(app, catalogue);
    }
    return catalogue;
}
