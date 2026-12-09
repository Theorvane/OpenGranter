import { randomUUID } from 'node:crypto';
import { fstat } from 'node:fs';
import { promisify } from 'node:util';
import { hashManagementPassword } from '../src/identity/builtin-management-password.ts';
import { readManagementPassword } from '../src/identity/management-operator-input.ts';
import { createBuiltinManagementStore } from '../src/identity/postgres-builtin-management.ts';
import { createPostgresConnection } from '../src/storage/postgres-connection.ts';

// Explicit operator process only. Never imported by the runtime and never invoked automatically.
try {
  const [account, principalId, ...extra] = process.argv.slice(2);
  if (!account || !principalId || extra.length) throw new Error();
  const descriptor = await promisify(fstat)(0);
  if (
    process.stdin.isTTY ||
    (!descriptor.isFIFO() && !descriptor.isFile()) ||
    (descriptor.isFile() &&
      ((descriptor.mode & 0o077) !== 0 || descriptor.uid !== process.getuid?.()))
  )
    throw new Error();
  const password = await readManagementPassword(process.stdin, false);
  const record = await hashManagementPassword(password);
  const client = createPostgresConnection({});
  try {
    await createBuiltinManagementStore(client).enroll(account, principalId, record, randomUUID());
  } finally {
    await client.close();
  }
  process.stderr.write('Management account enrolled\n');
} catch {
  process.stderr.write('Management enrollment unavailable\n');
  process.exitCode = 1;
}
