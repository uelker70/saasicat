// Whoever did something is kept as a tag, `<source>:<email>:<context>`. What
// shows a person reads the address out of it here, and a value of any other
// form — an application writes its own — is told apart rather than cut up.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { readActorTag } from '../dist/index.js';

describe('an actor tag taken apart', () => {
    for (const [tag, parts] of [
        [
            'web:anna@ops.example:admin',
            { source: 'web', email: 'anna@ops.example', context: 'admin' },
        ],
        [
            'cli:anna@ops.example:deploy-runner',
            { source: 'cli', email: 'anna@ops.example', context: 'deploy-runner' },
        ],
        [
            'job:platform:tenant-deletions',
            { source: 'job', email: 'platform', context: 'tenant-deletions' },
        ],
        // The quoted part of an address may hold a colon.
        [
            'web:"anna:ops"@ops.example:s-1',
            { source: 'web', email: '"anna:ops"@ops.example', context: 's-1' },
        ],
        ['web:anna@ops.example:', { source: 'web', email: 'anna@ops.example', context: '' }],
    ]) {
        test(`${tag} names its source, its address and its context`, () => {
            assert.deepEqual(readActorTag(tag), parts);
        });
    }

    for (const other of [
        '',
        'anna@ops.example',
        'operator',
        'web:anna@ops.example',
        'web::admin',
        'web: :admin',
        'web:',
        'WEB:anna@ops.example:admin',
        'import:anna@ops.example:nightly',
        ':anna@ops.example:admin',
    ]) {
        test(`"${other}" is no tag`, () => {
            assert.equal(readActorTag(other), null);
        });
    }

    test('a long value of colons is read in one pass', () => {
        const long = ':'.repeat(200_000);
        assert.equal(readActorTag(`web${long}`)?.email.length, long.length - 2);
    });
});
