import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadProtectedImportHandoff } from '../src/configuration/protected-import-file.ts';
import { syntheticHandoff } from './fixtures/protected-handoff.ts';

for (const scenario of ['valid', 'file-mode', 'directory-mode', 'symlink', 'pin', 'cancelled']) {
  test(`bounded private-file handoff: ${scenario}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'protected-import-synthetic-'));
    await chmod(dir, 0o700);
    try {
      const input = syntheticHandoff();
      const manifestPath = join(dir, 'manifest.json');
      const rowsPath = join(dir, 'rows.json');
      const valuesPath = join(dir, 'values.json');
      for (const [path, bytes] of [
        [manifestPath, input.manifestBytes],
        [rowsPath, input.rowsBytes],
        [valuesPath, input.valuesBytes],
      ] as const)
        await writeFile(path, bytes, { mode: 0o600 });
      if (scenario === 'file-mode') await chmod(valuesPath, 0o644);
      if (scenario === 'directory-mode') await chmod(dir, 0o755);
      let selected = valuesPath;
      if (scenario === 'symlink') {
        selected = join(dir, 'linked.json');
        await symlink(valuesPath, selected);
      }
      const signal = scenario === 'cancelled' ? AbortSignal.abort() : new AbortController().signal;
      const result = loadProtectedImportHandoff(
        {
          manifestPath,
          rowsPath,
          valuesPath: selected,
          expectedManifestDigest:
            scenario === 'pin' ? '0'.repeat(64) : input.expectedManifestDigest,
          expectedSnapshotId: input.expectedSnapshotId,
          expectedGeneration: input.expectedGeneration,
        },
        signal,
      );
      if (scenario === 'valid') {
        const captured = await result;
        assert.equal(captured.rows.length, 3);
        assert.equal(JSON.stringify(captured).includes('synthetic-only'), false);
      } else
        await assert.rejects(result, {
          name: 'ProtectedImportUnavailable',
          message: 'Protected import unavailable',
        });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
