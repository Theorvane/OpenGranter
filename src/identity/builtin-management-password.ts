import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const prefix = 'scrypt-v1$32768$8$3$';
const recordPattern = /^scrypt-v1\$32768\$8\$3\$([0-9a-f]{64})\$([0-9a-f]{128})$/u;
let activeHashes = 0;

export function validManagementPassword(password: string): boolean {
  const bytes = Buffer.byteLength(password, 'utf8');
  return bytes >= 15 && bytes <= 1024 && !password.includes('\0');
}
export function validManagementPasswordRecord(record: string): boolean {
  return recordPattern.test(record);
}
async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (activeHashes >= 2) throw new Error('Management password service busy');
  activeHashes++;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password,
        salt,
        64,
        { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
        (error, key) => {
          if (error) reject(new Error('Management password service unavailable'));
          else resolve(key);
        },
      );
    });
  } finally {
    activeHashes--;
  }
}
/** Fixed supported work factors only; never accept work parameters from stored input. */
export async function hashManagementPassword(password: string): Promise<string> {
  if (!validManagementPassword(password)) throw new Error('Invalid management password');
  const salt = randomBytes(32);
  const key = await derive(password, salt);
  return `${prefix}${salt.toString('hex')}$${key.toString('hex')}`;
}
/** Unknown accounts perform the same bounded KDF; this dummy is not an enrolled credential. */
export async function verifyManagementPassword(
  password: string,
  record?: string,
): Promise<boolean> {
  if (!validManagementPassword(password)) return false;
  const match = recordPattern.exec(record ?? '');
  const salt = Buffer.from(match?.[1] ?? '00'.repeat(32), 'hex');
  const expected = Buffer.from(match?.[2] ?? '00'.repeat(64), 'hex');
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected) && match !== null;
}
