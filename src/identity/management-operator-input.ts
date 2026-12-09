import type { Readable } from 'node:stream';
import { validManagementPassword } from './builtin-management-password.ts';

/** Never prompt or echo. Caller verifies the operator-owned input descriptor before reading. */
export async function readManagementPassword(input: Readable, isTTY: boolean): Promise<string> {
  if (isTTY) throw new Error('Private password input required');
  const timeout = setTimeout(
    () => input.destroy(new Error('Private password input expired')),
    30000,
  );
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const value of input) {
      const chunk: unknown = value;
      if (!(chunk instanceof Uint8Array) && typeof chunk !== 'string') throw new Error();
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > 1024) throw new Error();
      chunks.push(bytes);
    }
    const password = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    if (!validManagementPassword(password)) throw new Error();
    return password;
  } catch {
    throw new Error('Invalid private password input');
  } finally {
    clearTimeout(timeout);
    for (const chunk of chunks) chunk.fill(0);
  }
}
