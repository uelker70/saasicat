import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_MESSAGES_EN, PlatformUserExistsError } from '@saasicat/core';

import { SetupService } from '../dist/platform/index.js';

const TOKEN_VARIABLE = 'SAASICAT_TEST_SETUP_TOKEN';
const TOKEN = 'a-token-of-this-test';

describe('the first administrator under an address that has an account', () => {
    beforeEach(() => {
        process.env[TOKEN_VARIABLE] = TOKEN;
    });
    afterEach(() => {
        delete process.env[TOKEN_VARIABLE];
    });

    test('is refused in the catalogue’s words, without the account’s role', async () => {
        const users = {
            countSuperAdmins: async () => 0,
            createSuperAdmin: async ({ email }) => {
                throw new PlatformUserExistsError(email, 'USER');
            },
        };
        const service = new SetupService(users, { setupTokenEnvVar: TOKEN_VARIABLE }, {});

        await assert.rejects(service.setup({ token: TOKEN, email: 'taken@example.com' }), (err) => {
            assert.equal(err.getStatus(), 409);
            assert.deepEqual(err.getResponse(), {
                code: 'EMAIL_EXISTS',
                message: ERROR_MESSAGES_EN.EMAIL_EXISTS,
            });
            return true;
        });
    });
});
