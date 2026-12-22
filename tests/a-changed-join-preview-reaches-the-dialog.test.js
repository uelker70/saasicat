import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { aPlatform } from '../packages/nest/tests/helpers/operator-subscriber-platform.js';
import { AdminError, changedJoinPreviewOf } from '../packages/ui-vue/dist/index.js';

// The platform refuses a join whose preview changed with the preview as it
// stands now, and the dialog shows that one in place of the one it had. Either
// side can be right by its own tests and mean another place of the body, and
// then the dialog keeps the old preview and every further attempt is refused.
// So what the platform answers here is what the dialog reads, as JSON carries
// it, neither side's shape written down.

const JOIN = 'POST admin/subscribers/:id/join';
const REQUEST = { user: { sub: 'op-1', email: 'anna@ops.example' }, headers: {} };

/** What the platform refuses a join with whose digest names another preview, and what it previews now. */
async function refusedJoin() {
    const platform = await aPlatform({ joins: true });
    const [from, into] = [platform.idOf('wien'), platform.idOf('fabrikam')];
    platform.repo.closeTenantLink(into, new Date('2026-03-31T00:00:00.000Z'));
    const target = { intoSubscriberId: into };
    const request = {
        ...target,
        kind: 'same-entity',
        reason: 'Returning customer, confirmed by phone',
        previewDigest: 'a'.repeat(64),
    };
    const refusal = await platform
        .call(JOIN)(from, request, REQUEST)
        .then(
            () => assert.fail('the join was made'),
            (error) => error,
        );
    return { refusal, stands: await platform.call(`${JOIN}/preview`)(from, target) };
}

const asJson = (value) => JSON.parse(JSON.stringify(value));

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe('the preview a refused join carries', () => {
    test('is read by the dialog where the platform puts it', async () => {
        const { refusal, stands } = await refusedJoin();
        const body = asJson(refusal.getResponse());

        const shown = changedJoinPreviewOf(
            new AdminError({
                status: refusal.getStatus(),
                code: body.code,
                body,
                url: '/api/v1/admin/subscribers/s-new/join',
                method: 'POST',
            }),
        );

        assert.deepEqual(shown, asJson(stands));
    });
});
