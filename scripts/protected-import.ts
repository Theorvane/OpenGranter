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
// Persistent handlers: a repeated signal must not bypass close() and buffer clearing.
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);
// Interrupt a blocked stdin read so cancellation reaches cleanup immediately.
const interrupt = () => process.stdin.destroy();
cancellation.signal.addEventListener('abort', interrupt, { once: true });
const received: Uint8Array[] = [];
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
  if (cancellation.signal.aborted) throw new Error('Unavailable');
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
  if (cancellation.signal.aborted) throw new Error('Unavailable');
  let length = 0;
  for await (const chunk of process.stdin) {
    // Each chunk is retained exactly once. A non-Buffer Uint8Array is wrapped as a view over
    // the same memory, so clearing the retained bytes clears the original stream chunk.
    const bytes: Buffer = Buffer.isBuffer(chunk)
      ? chunk
      : chunk instanceof Uint8Array
        ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
        : Buffer.from(chunk);
    received.push(bytes);
    length += bytes.length;
    if (length > 1048576 || cancellation.signal.aborted) throw new Error('Unavailable');
  }
  if (cancellation.signal.aborted) throw new Error('Unavailable');
  const bytes = Buffer.concat(received);
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (cancellation.signal.aborted) throw new Error('Unavailable');
    const request: unknown = JSON.parse(text);
    result = await executeProtectedImportOperator(opened.ports, request, cancellation.signal);
  } finally {
    bytes.fill(0);
  }
} catch {
  result = { status: 503, outcome: 'unavailable' };
} finally {
  for (const chunk of received) chunk.fill(0);
  try {
    await close?.();
  } catch {
    result = { status: 503, outcome: 'unavailable' };
  }
  cancellation.signal.removeEventListener('abort', interrupt);
  process.removeListener('SIGINT', cancel);
  process.removeListener('SIGTERM', cancel);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exitCode = result.status === 200 ? 0 : 1;
