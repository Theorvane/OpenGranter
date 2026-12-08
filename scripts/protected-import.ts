import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { executeProtectedImportOperator } from '../src/configuration/protected-import-operator.ts';

// The adapter is reviewed local executable code, never a request-body module or trust claim.
let close: (() => Promise<void>) | undefined;
let result: Awaited<ReturnType<typeof executeProtectedImportOperator>> = {
  status: 503,
  outcome: 'unavailable',
};
const cancellation = new AbortController();
const cancel = () => cancellation.abort();
process.once('SIGINT', cancel);
process.once('SIGTERM', cancel);
try {
  const [adapterPath, ...extra] = process.argv.slice(2);
  if (!adapterPath || !isAbsolute(adapterPath) || extra.length) throw new Error('Unavailable');
  const adapter: unknown = await import(pathToFileURL(adapterPath).href);
  if (
    !adapter ||
    typeof adapter !== 'object' ||
    !('openOperator' in adapter) ||
    typeof adapter.openOperator !== 'function'
  )
    throw new Error('Unavailable');
  const opened: unknown = await adapter.openOperator();
  if (
    !opened ||
    typeof opened !== 'object' ||
    !('ports' in opened) ||
    !('close' in opened) ||
    typeof opened.close !== 'function'
  )
    throw new Error('Unavailable');
  const cleanup = opened.close.bind(opened);
  close = async () => {
    await cleanup();
  };
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of process.stdin) {
      const bytes = Buffer.from(chunk);
      chunks.push(bytes);
      length += bytes.length;
      if (length > 1048576 || cancellation.signal.aborted) throw new Error('Unavailable');
    }
    const bytes = Buffer.concat(chunks);
    try {
      const request: unknown = JSON.parse(bytes.toString('utf8'));
      result = await executeProtectedImportOperator(opened.ports, request, cancellation.signal);
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
  }
} catch {
  result = { status: 503, outcome: 'unavailable' };
} finally {
  try {
    await close?.();
  } catch {
    result = { status: 503, outcome: 'unavailable' };
  }
  process.removeListener('SIGINT', cancel);
  process.removeListener('SIGTERM', cancel);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exitCode = result.status === 200 ? 0 : 1;
