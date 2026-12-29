// The import of a plan version as both adapters owe it, judged on the rows a
// database holds afterwards.

import assert from 'node:assert/strict';

const VERSION = {
    planKey: 'STANDARD',
    features: ['CORE'],
    quotas: { users: 5 },
    monthlyNet: '19.90',
    yearlyNet: '199.00',
    marketed: true,
    publish: true,
    changeNote: 'import',
};

/** What is on sale among `rows`, by version: published and not superseded. */
function onSale(rows) {
    return rows.filter((row) => row.publishedAt && !row.supersededAt).map((row) => row.version);
}

/** `rows` answers every version stored, the lowest first. */
export async function assertAnImportedVersionIsWrittenWhole(sink, rows) {
    assert.deepEqual(await sink.upsertPlanVersion({ ...VERSION, version: 1 }), { created: true });
    assert.deepEqual(onSale(await rows()), [1]);

    // A price the column cannot hold fails the second write, after the first
    // superseded version 1.
    await assert.rejects(
        sink.upsertPlanVersion({ ...VERSION, version: 2, monthlyNet: '99999999999.00' }),
    );
    assert.deepEqual(onSale(await rows()), [1], 'version 1 is still on sale');
    assert.equal((await rows()).length, 1);

    assert.deepEqual(await sink.upsertPlanVersion({ ...VERSION, version: 2 }), { created: true });
    assert.deepEqual(onSale(await rows()), [2]);

    const draft = { ...VERSION, version: 3, publish: false };
    assert.deepEqual(await sink.upsertPlanVersion(draft), { created: true });
    assert.deepEqual(onSale(await rows()), [2], 'a draft takes nothing off sale');

    const again = await sink.upsertPlanVersion({ ...VERSION, version: 2, monthlyNet: '1.00' });
    assert.deepEqual(again, { created: false, skipReason: 'exists' });
    assert.equal(Number((await rows())[1].monthlyNet), 19.9);
}
