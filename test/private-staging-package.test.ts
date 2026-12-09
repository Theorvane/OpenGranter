import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packagePrivateStaging } from '../scripts/package-private-staging.ts';

test('packaging refuses a working repository rather than overriding Git ownership', async () => {
  await assert.rejects(
    packagePrivateStaging(process.cwd(), '/unused', 'a'.repeat(40), 'b'.repeat(40)),
    /Private staging package unavailable/u,
  );
});
test('authorized clean-export package bytes reproduce and native tar reads the separate launcher', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'og-private-package-'));
  const root = join(directory, 'export');
  try {
    for (const path of [
      'src',
      'migrations',
      'contracts/sql',
      'package.json',
      'package-lock.json',
      'scripts/start-private-staging.ts',
      'scripts/package-private-staging.ts',
      'scripts/build-management-browser.ts',
    ])
      await cp(join(process.cwd(), path), join(root, path), { recursive: true });
    const first = await packagePrivateStaging(
      root,
      join(directory, 'one'),
      'a'.repeat(40),
      'b'.repeat(40),
    );
    const second = await packagePrivateStaging(
      root,
      join(directory, 'two'),
      'a'.repeat(40),
      'b'.repeat(40),
    );
    assert.deepEqual(first, second);
    assert.deepEqual(
      await readFile(join(directory, 'one/private-staging.tar.gz')),
      await readFile(join(directory, 'two/private-staging.tar.gz')),
    );
    const listing = execFileSync('tar', ['-tzf', join(directory, 'one/private-staging.tar.gz')], {
      encoding: 'utf8',
    });
    assert.ok(listing.includes('scripts/start-private-staging.ts\n'));
    assert.ok(!listing.includes('node_modules/'));
    assert.ok(!listing.includes('.git/'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
