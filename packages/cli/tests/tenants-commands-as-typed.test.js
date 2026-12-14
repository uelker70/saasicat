// `<app> tenants …` as it is typed into a shell: an application's command line
// run as a process, with every switch parsed by the program, the operator's
// second factor checked by the platform over their own secret, and the exit code
// a script branches on.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { REASON as LOSS_REASON } from '../../nest/tests/helpers/halted-deletion.js';
import { REASON, TENANT } from '../../nest/tests/helpers/operator-deletion.js';
import { anEnrolledSecret, codeFor } from '../../nest/tests/helpers/second-factor.js';
import { nextCallIn } from './helpers/tenants-cli.js';

const execFileAsync = promisify(execFile);
const PROGRAM = fileURLToPath(new URL('helpers/tenants-program.js', import.meta.url));
const SECRET = anEnrolledSecret();
const OPS = 'ops@example.com';

/** Runs `tenants …args` over the tenant in `state`; `reply` answers every question it asks. */
async function tenants(args, { state = 'ended', reply, production = false, as = OPS } = {}) {
    const env = {
        ...process.env,
        PROGRAM_STATE: state,
        PROGRAM_SECRET: SECRET,
        PROGRAM_ADMIN_EMAIL: as,
        PROGRAM_PRODUCTION: production ? '1' : '',
        // Read in place of a terminal (`CliContextService.prompt`).
        SAAS_PLATFORM_CLI_PROMPT_REPLY: reply ?? 'never asked',
    };
    const { stdout, stderr, code } = await execFileAsync(
        process.execPath,
        [PROGRAM, 'tenants', ...args],
        { env, timeout: 60_000 },
    ).then(
        (done) => ({ ...done, code: 0 }),
        (failed) => failed,
    );
    const lines = stderr.trimEnd().split('\n');
    return { stdout, code, written: JSON.parse(lines.pop()), said: lines.join('\n') };
}

/** The digest in the call `stdout` names next. */
const digestIn = (stdout) => nextCallIn(stdout).split(' --preview ')[1].split(' ')[0];

const NOTHING = { begun: 0, resumed: 0, audited: [] };
const ACTOR = { userId: 'user-ops', email: OPS, source: 'cli', context: hostname() };

let firstLook;
/** The tenant looked at before it is deleted, once: it stands the same in every process. */
const look = () => (firstLook ??= tenants(['delete-now', TENANT.slug]));

/** What is typed to delete the tenant as it was looked at, with `given` in place of some of it. */
async function toDelete(given = {}) {
    const looked = await look();
    const typed = {
        '--preview': digestIn(looked.stdout),
        '--name': TENANT.name,
        '--category': 'authority-order',
        '--reason': REASON,
        ...given,
    };
    return ['delete-now', TENANT.slug, '--apply', ...Object.entries(typed).flat()];
}

describe('tenants delete-now, typed into a shell', () => {
    // @requirement SC-ADM-061 — The operator deletes a tenant held past its day with the safeguards of an early deletion
    test('shown first, then confirmed with the code of the operator: the deletion begins', async () => {
        const looked = await look();
        assert.equal(looked.code, 0, looked.said);
        assert.deepEqual(looked.written, NOTHING);

        const done = await tenants([...(await toDelete()), '--yes'], {
            reply: await codeFor(SECRET),
            production: true,
        });

        assert.equal(done.code, 0, done.said);
        assert.deepEqual(done.written, {
            begun: 1,
            resumed: 0,
            audited: [['TENANT_DELETION_BROUGHT_FORWARD', ACTOR]],
        });
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('writes nothing without the second factor: a wrong code, or none enrolled', async () => {
        const typed = [...(await toDelete()), '--yes'];

        const wrong = await tenants(typed, { reply: '000000', production: true });
        const none = await tenants([...typed, '--as', 'new@example.com'], { reply: '000000' });

        assert.deepEqual([wrong.code, wrong.written], [3, NOTHING], wrong.said);
        assert.deepEqual([none.code, none.written], [3, NOTHING], none.said);
        assert.match(wrong.said, /Invalid TOTP code/);
        assert.match(none.said, /MFA is not configured/);
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('writes nothing against production that is not confirmed, and does where there is none to confirm', async () => {
        const typed = await toDelete();
        const reply = await codeFor(SECRET);

        const declined = await tenants(typed, { reply, production: true });
        assert.deepEqual([declined.code, declined.written], [1, NOTHING], declined.said);
        assert.match(declined.said, /Production confirmation aborted/);

        const elsewhere = await tenants(typed, { reply });
        assert.deepEqual([elsewhere.code, elsewhere.written.begun], [0, 1], elsewhere.said);
    });

    test('reads nothing for somebody who may not', async () => {
        for (const as of ['support@example.com', 'nobody@example.com', '']) {
            const { code, stdout, written } = await tenants(['delete-now', TENANT.slug], { as });
            assert.deepEqual([code, stdout, written], [2, '', NOTHING], as);
        }
    });

    test('the call it names, run as it was copied, deletes nothing', async () => {
        const looked = await look();
        assert.ok(nextCallIn(looked.stdout).endsWith('--name "" --category "" --reason ""'));
        const copied = await toDelete({ '--name': '', '--category': '', '--reason': '' });

        const { code, said, written } = await tenants(copied, { reply: await codeFor(SECRET) });

        assert.deepEqual([code, written], [1, NOTHING], said);
        assert.match(said, /^✖ /m);
    });

    test('a preview that stands no longer ends with exit code 6 and the one that does', async () => {
        const typed = await toDelete({ '--preview': 'f'.repeat(64) });
        const { code, said, written } = await tenants(typed, { reply: await codeFor(SECRET) });
        assert.deepEqual([code, written], [6, NOTHING], said);
        assert.equal(digestIn(said), (await toDelete()).at(4));
    });

    test('-o json leaves stdout to the answer', async () => {
        const { stdout } = await tenants(['delete-now', TENANT.slug, '-o', 'json']);
        assert.equal(JSON.parse(stdout).tenant.slug, TENANT.slug);
    });

    test('a slug left out ends with exit code 1', async () => {
        const { code, written, said } = await tenants(['delete-now']);
        assert.deepEqual([code, written], [1, NOTHING], said);
        assert.match(said, /slug/);
    });
});

describe('tenants resume-deletion, typed into a shell', () => {
    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('shown first, then confirmed with the loss accepted: the deletion is resumed', async () => {
        const looked = await tenants(['resume-deletion', TENANT.id], { state: 'halted' });
        assert.equal(looked.code, 0, looked.said);
        assert.deepEqual(looked.written, NOTHING);
        const typed = ['resume-deletion', TENANT.id, '--apply'];
        const preview = ['--preview', digestIn(looked.stdout)];
        const reply = await codeFor(SECRET);

        const without = await tenants([...typed, ...preview], { state: 'halted', reply });
        assert.deepEqual([without.code, without.written], [6, NOTHING], without.said);

        const done = await tenants(
            [...typed, ...preview, '--accept-loss', '--reason', LOSS_REASON],
            { state: 'halted', reply },
        );
        assert.equal(done.code, 0, done.said);
        assert.deepEqual(done.written, {
            begun: 0,
            resumed: 1,
            audited: [['TENANT_DELETION_RESUMED', ACTOR]],
        });
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('writes nothing with a wrong code', async () => {
        const looked = await tenants(['resume-deletion', TENANT.id], { state: 'halted' });
        const typed = ['--apply', '--preview', digestIn(looked.stdout), '--accept-loss'];
        const { code, written } = await tenants(
            ['resume-deletion', TENANT.id, ...typed, '--reason', LOSS_REASON],
            { state: 'halted', reply: '000000' },
        );
        assert.deepEqual([code, written], [3, NOTHING]);
    });
});

describe('tenants alone', () => {
    test('names the sub-commands and ends with exit code 2', async () => {
        const { code, said } = await tenants([]);
        assert.equal(code, 2);
        assert.match(said, /delete-now, resume-deletion/);
    });
});
