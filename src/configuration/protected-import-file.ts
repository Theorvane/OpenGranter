import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { ProtectedImportUnavailable } from './protected-import-errors.ts';
import { captureProtectedHandoff } from './protected-import-manifest.ts';

export interface ProtectedHandoffFileConfiguration {
  readonly manifestPath: string;
  readonly rowsPath: string;
  readonly valuesPath: string;
  readonly expectedManifestDigest: string;
  readonly expectedSnapshotId: string;
  readonly expectedGeneration: number;
}
function owner(uid: number): boolean {
  return uid === 0 || (typeof process.getuid === 'function' && uid === process.getuid());
}
async function readProtectedFile(
  path: string,
  maximum: number,
  signal: AbortSignal,
): Promise<Buffer> {
  if (!['linux', 'darwin'].includes(process.platform) || !isAbsolute(path) || signal.aborted)
    throw new ProtectedImportUnavailable();
  const directory = await lstat(dirname(path));
  if (!directory.isDirectory() || directory.mode & 0o077 || !owner(directory.uid))
    throw new ProtectedImportUnavailable();
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let buffer: Buffer | undefined;
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.mode & 0o077 ||
      !owner(stat.uid) ||
      stat.size < 1 ||
      stat.size > maximum
    )
      throw new ProtectedImportUnavailable();
    buffer = Buffer.alloc(maximum + 1);
    let length = 0;
    while (length < buffer.length) {
      if (signal.aborted) throw new ProtectedImportUnavailable();
      const { bytesRead } = await file.read(buffer, length, buffer.length - length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length < 1 || length > maximum || signal.aborted) throw new ProtectedImportUnavailable();
    return buffer.subarray(0, length);
  } catch {
    buffer?.fill(0);
    throw new ProtectedImportUnavailable();
  } finally {
    await file.close();
  }
}

/** Operator-owned paths/pins only. No source-value object or credential bytes escape. */
export async function loadProtectedImportHandoff(
  configuration: ProtectedHandoffFileConfiguration,
  signal: AbortSignal,
) {
  const buffers: Buffer[] = [];
  try {
    const captured = { ...configuration };
    const manifestBytes = await readProtectedFile(captured.manifestPath, 65536, signal);
    buffers.push(manifestBytes);
    const rowsBytes = await readProtectedFile(captured.rowsPath, 16777216, signal);
    buffers.push(rowsBytes);
    const valuesBytes = await readProtectedFile(captured.valuesPath, 16777216, signal);
    buffers.push(valuesBytes);
    if (signal.aborted) throw new ProtectedImportUnavailable();
    return captureProtectedHandoff({ ...captured, manifestBytes, rowsBytes, valuesBytes });
  } catch {
    // Driver, filesystem and JSON errors can contain paths or protected values.
    throw new ProtectedImportUnavailable();
  } finally {
    for (const buffer of buffers) buffer.fill(0);
  }
}
