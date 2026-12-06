import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildManagementBrowser,
  publishManagementBrowserArtifact,
} from './build-management-browser.ts';

export async function publishManagementWorkspace(root: string, output: string) {
  const entry = 'src/management/workspace-entry.ts';
  const javascript = await buildManagementBrowser({ root, entry });
  const artifactPath = resolve(output);
  await publishManagementBrowserArtifact(javascript, artifactPath);
  return {
    profile: 'sso-workspace-v1',
    entry,
    bytes: Buffer.byteLength(javascript, 'utf8'),
    sha256: createHash('sha256').update(javascript, 'utf8').digest('hex'),
    artifactPath,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [flag, output, ...extra] = process.argv.slice(2);
    if (flag !== '--output' || !output || output.startsWith('-') || extra.length) throw new Error();
    const receipt = await publishManagementWorkspace(process.cwd(), output);
    process.stdout.write(JSON.stringify(receipt) + '\n');
  } catch {
    process.stderr.write('Management workspace build failed. Supply --output with a new path.\n');
    process.exitCode = 1;
  }
}
