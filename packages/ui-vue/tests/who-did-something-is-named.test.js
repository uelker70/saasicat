// Who did something, as every page but the audit log names them, from the tag
// a record keeps — in the words of both shipped languages.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { createApp, ref } from 'vue';

import { UNKNOWN_ACTOR } from '@saasicat/core';

import { actorName } from '../dist/client/index.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY, useActorName } from '../dist/vue/index.js';

const WORDS = {
    commandLine: '{email} at a terminal',
    platform: 'the platform',
    unknown: 'nobody known',
    roles: { 'tenant-admin': 'an administrator', operator: 'an operator', run: 'a run' },
};

describe('the name of whoever did something', () => {
    for (const [tag, name] of [
        ['web:anna@ops.example:session-1', 'anna@ops.example'],
        ['web:"anna:ops"@ops.example:session-1', '"anna:ops"@ops.example'],
        ['cli:anna@ops.example:deploy-runner', 'anna@ops.example at a terminal'],
        // An address is data, not a template.
        ['cli:{email}@ops.example:deploy-runner', '{email}@ops.example at a terminal'],
        ['job:platform:renewals', 'the platform'],
        // A request that named no address, as the platform tags it.
        [`web:${UNKNOWN_ACTOR}:tenant-self-service`, 'nobody known'],
        [`cli:${UNKNOWN_ACTOR}:deploy-runner`, 'nobody known at a terminal'],
        ['web:unknown@ops.example:session-1', 'unknown@ops.example'],
        ['tenant-admin', 'an administrator'],
        ['operator', 'an operator'],
        ['run', 'a run'],
        ['anna@ops.example', 'anna@ops.example'],
        ['support desk', 'support desk'],
        ['constructor', 'constructor'],
        ['web:', 'web:'],
        ['web::session-1', 'web::session-1'],
    ]) {
        test(`"${tag}" is ${name}`, () => {
            assert.equal(actorName(tag, WORDS), name);
        });
    }
});

describe('the same on a page', () => {
    const namedIn = (locale) => {
        const app = createApp({ render: () => null });
        app.provide(SUPER_ADMIN_I18N_KEY, createSuperAdminI18n({ locale: ref(locale) }));
        return app.runWithContext(() => useActorName());
    };

    for (const [locale, names] of [
        [
            'de',
            [
                'anna@ops.example (Kommandozeile)',
                'Plattform',
                'Unbekannt',
                'Betreiber',
                '—',
                '—',
                '—',
            ],
        ],
        [
            'en',
            ['anna@ops.example (command line)', 'Platform', 'Unknown', 'Operator', '—', '—', '—'],
        ],
    ]) {
        test(`is written in ${locale}, with a dash for nobody`, () => {
            const nameOf = namedIn(locale);
            assert.deepEqual(
                [
                    'cli:anna@ops.example:host',
                    'job:platform:renewals',
                    `web:${UNKNOWN_ACTOR}:tenant-self-service`,
                    'operator',
                    '',
                    null,
                    undefined,
                ].map(nameOf),
                names,
            );
        });
    }
});
