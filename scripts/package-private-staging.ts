import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { buildManagementBrowser } from './build-management-browser.ts';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
/** Deterministic regular-file USTAR, normalized ownership/mode/time; no shell or Git override. */
function archive(entries: readonly { path: string; bytes: Buffer }[]) {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512);
    let name = entry.path,
      prefix = '';
    if (Buffer.byteLength(name) > 100) {
      const slash = name.lastIndexOf('/');
      prefix = name.slice(0, slash);
      name = name.slice(slash + 1);
    }
    if (Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) throw Error();
    header.write(name, 0);
    header.write('0000644\0', 100);
    header.write('0000000\0', 108);
    header.write('0000000\0', 116);
    header.write(entry.bytes.length.toString(8).padStart(11, '0') + '\0', 124);
    header.write('00000000000\0', 136);
    header.fill(32, 148, 156);
    header.write('0', 156);
    header.write('ustar\0', 257);
    header.write('00', 263);
    header.write(prefix, 345);
    header.write(
      header
        .reduce((sum, byte) => sum + byte, 0)
        .toString(8)
        .padStart(6, '0') + '\0 ',
      148,
    );
    chunks.push(header, entry.bytes, Buffer.alloc((512 - (entry.bytes.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]), { level: 9 });
}
export async function packagePrivateStaging(
  source: string,
  destination: string,
  commit: string,
  tree: string,
) {
  try {
    const sourcePath = resolve(source);
    if (!(await lstat(sourcePath)).isDirectory()) throw Error();
    const root = await realpath(sourcePath);
    if (root !== sourcePath) throw Error();
    const output = resolve(await realpath(dirname(resolve(destination))), basename(destination));
    if (
      !/^[a-f0-9]{40}$/u.test(commit) ||
      !/^[a-f0-9]{40}$/u.test(tree) ||
      output === root ||
      output.startsWith(root + '/')
    )
      throw Error();
    if (
      await lstat(resolve(root, '.git')).then(
        () => true,
        () => false,
      )
    )
      throw Error();
    const selected: string[] = [];
    async function confined(path: string, directory: boolean) {
      const parts = path.split('/');
      let current = root;
      for (let index = 0; index < parts.length; index++) {
        const part = parts[index]!;
        if (!part || part === '.' || part === '..') throw Error();
        current = resolve(current, part);
        const stat = await lstat(current);
        if (
          stat.isSymbolicLink() ||
          (await realpath(current)) !== current ||
          !current.startsWith(root + '/')
        )
          throw Error();
        if (index < parts.length - 1 || directory) {
          if (!stat.isDirectory()) throw Error();
        } else if (!stat.isFile()) throw Error();
      }
      return current;
    }
    const explicit = [
      'package.json',
      'package-lock.json',
      'scripts/start-private-staging.ts',
      'scripts/package-private-staging.ts',
      'scripts/build-management-browser.ts',
    ];
    // Validate every selected root and explicit parent before walking or building.
    for (const directory of ['src', 'migrations', 'contracts/sql']) await confined(directory, true);
    for (const path of explicit) await confined(path, false);
    async function walk(path: string) {
      await confined(path, true);
      for (const entry of await readdir(resolve(root, path), { withFileTypes: true })) {
        const next = path + '/' + entry.name;
        if (entry.isDirectory()) await walk(next);
        else if (entry.isFile()) selected.push(next);
        else throw Error();
      }
    }
    for (const directory of ['src', 'migrations', 'contracts/sql']) await walk(directory);
    selected.push(...explicit);
    const entries: { path: string; bytes: Buffer }[] = [];
    for (const path of selected.sort()) {
      entries.push({ path, bytes: await readFile(await confined(path, false)) });
    }
    const javascript = await buildManagementBrowser({
      root,
      entry: 'src/management/private-staging-entry.ts',
    });
    if (
      digest(Buffer.from(javascript)) !==
      'd952779e49e699ed9b8fdc523b03cf1f0a91f7411553ea0b2a8386e66d8f0f55'
    )
      throw Error();
    entries.push({ path: 'artifacts/private-staging-app.js', bytes: Buffer.from(javascript) });
    const metadata = {
      kind: 'private-synthetic-staging-executable-candidate',
      sourceCommit: commit,
      sourceTree: tree,
      sourceIdentity: 'operator-supplied-requires-independent-Git-tree-comparison',
      sourceBlobs: Object.fromEntries(
        entries
          .filter((entry) => !entry.path.startsWith('artifacts/'))
          .map((entry) => [
            entry.path,
            createHash('sha1')
              .update(`blob ${entry.bytes.length}\0`)
              .update(entry.bytes)
              .digest('hex'),
          ]),
      ),
      builderNode: process.version,
      builderPlatform: process.platform,
      builderArch: process.arch,
      lockSha256: digest(entries.find((entry) => entry.path === 'package-lock.json')!.bytes),
      activation: false,
      operatorInputsIncluded: false,
    };
    entries.push({
      path: 'release-metadata.json',
      bytes: Buffer.from(JSON.stringify(metadata, null, 2) + '\n'),
    });
    entries.sort((a, b) => (a.path < b.path ? -1 : 1));
    const manifest = entries.map((entry) => ({ path: entry.path, sha256: digest(entry.bytes) }));
    entries.push({
      path: 'release-manifest.json',
      bytes: Buffer.from(JSON.stringify(manifest, null, 2) + '\n'),
    });
    entries.sort((a, b) => (a.path < b.path ? -1 : 1));
    const bytes = archive(entries);
    await mkdir(output);
    await writeFile(resolve(output, 'private-staging.tar.gz'), bytes, { flag: 'wx' });
    await writeFile(
      resolve(output, 'receipt.json'),
      JSON.stringify(
        {
          ...metadata,
          archiveSha256: digest(bytes),
          files: entries.length,
          manifestSha256: digest(
            entries.find((entry) => entry.path === 'release-manifest.json')!.bytes,
          ),
        },
        null,
        2,
      ) + '\n',
      { flag: 'wx' },
    );
    return { sha256: digest(bytes), files: entries.length };
  } catch {
    throw Error('Private staging package unavailable');
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [source, destination, commit, tree, ...extra] = process.argv.slice(2);
    if (!source || !destination || !commit || !tree || extra.length) throw Error();
    console.log(JSON.stringify(await packagePrivateStaging(source, destination, commit, tree)));
  } catch {
    process.stderr.write('Private staging package unavailable\n');
    process.exitCode = 1;
  }
}
