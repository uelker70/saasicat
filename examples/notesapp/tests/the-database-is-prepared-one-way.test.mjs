// `db push` cannot create the triggers and constraints the platform refuses to
// start without, so a start that runs it alone fails on a fresh database.

import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

/** The commands of the first shell block under the heading `title`. */
function commandsUnder(readme, title) {
    const section = readme.slice(readme.indexOf(`\n## ${title}\n`));
    const [, block] = section.split('```bash\n');
    return block
        .slice(0, block.indexOf('```'))
        .split('\n')
        .map((line) => line.split('#')[0].trim());
}

describe('the database of the notes app is prepared one way', () => {
    test('by the container as by the script', async () => {
        const { scripts } = JSON.parse(await read('package.json'));
        const lines = (await read('docker-entrypoint.sh')).split('\n');

        assert.equal(scripts['db:prepare'], 'sh prepare-database.sh');
        assert.ok(lines.includes('sh prepare-database.sh'));
    });

    test('and by whoever follows the README outside of a container, before the seed', async () => {
        const commands = commandsUnder(await read('README.md'), 'Run it locally');

        const prepared = commands.indexOf('pnpm run db:prepare');
        assert.ok(prepared >= 0, commands.join('\n'));
        assert.ok(prepared < commands.indexOf('pnpm run db:seed'), commands.join('\n'));
    });
});
