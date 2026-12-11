import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import type { PoolConfig } from 'pg';
import {
  createPostgresConnection,
  type PostgresConnection,
} from '../storage/postgres-connection.ts';
import { managementOrigin } from './builtin-management-http.ts';

export interface BuiltinManagementBootstrapSignupPort {
  readonly tokenSha256: Uint8Array;
  readonly openBootstrapConnection: () => PostgresConnection | Promise<PostgresConnection>;
}

export interface ParsedBootstrapSignupConfig {
  readonly tokenSha256: Buffer;
  readonly pgConfig: PoolConfig;
}

const tokenPattern = /^[\x21-\x7e]{32,256}$/u;
const maxTokenFileBytes = 4096;

function invalidConfig(): Error {
  return new Error('Invalid management bootstrap signup configuration');
}

function validNonEmptyIdentifier(value: string | undefined, maxLength = 256): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) return false;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code <= 32 || code === 127) return false;
  }
  return true;
}

function readBootstrapToken(env: NodeJS.ProcessEnv): Buffer {
  const tokenFile = env.OPENGRANTER_MANAGEMENT_BOOTSTRAP_TOKEN_FILE;
  const inlineToken = env.OPENGRANTER_MANAGEMENT_BOOTSTRAP_TOKEN;
  if (
    (tokenFile !== undefined && inlineToken !== undefined) ||
    (tokenFile === undefined && inlineToken === undefined)
  ) {
    throw invalidConfig();
  }
  let rawToken: string;
  if (tokenFile !== undefined) {
    if (tokenFile.length === 0 || tokenFile.includes('\0')) throw invalidConfig();
    try {
      const stats = statSync(tokenFile);
      if (
        !stats.isFile() ||
        stats.size === 0 ||
        stats.size > maxTokenFileBytes ||
        (stats.mode & 0o007) !== 0
      ) {
        throw invalidConfig();
      }
      const content = readFileSync(tokenFile, 'utf8');
      if (content.includes('\0')) throw invalidConfig();
      rawToken = content.trim();
    } catch {
      throw invalidConfig();
    }
  } else {
    if (inlineToken === undefined || inlineToken.includes('\0')) throw invalidConfig();
    rawToken = inlineToken;
  }
  if (!tokenPattern.test(rawToken)) throw invalidConfig();
  return createHash('sha256').update(rawToken, 'utf8').digest();
}

function readWriterPgConfig(
  env: NodeJS.ProcessEnv,
  prefix: 'OPENGRANTER_MANAGEMENT_BOOTSTRAP' | 'OPENGRANTER_MANAGEMENT_WRITER',
  max: number,
): PoolConfig {
  const user = env[`${prefix}_PGUSER`];
  const password = env[`${prefix}_PGPASSWORD`];
  if (
    !validNonEmptyIdentifier(user, 128) ||
    typeof password !== 'string' ||
    password.length === 0 ||
    password.includes('\0')
  ) {
    throw invalidConfig();
  }
  const host = env[`${prefix}_PGHOST`] ?? env.PGHOST;
  if (host !== undefined && (host.length === 0 || host.includes('\0'))) throw invalidConfig();
  const database = env[`${prefix}_PGDATABASE`] ?? env.PGDATABASE;
  if (database !== undefined && (database.length === 0 || database.includes('\0')))
    throw invalidConfig();
  const portRaw = env[`${prefix}_PGPORT`] ?? env.PGPORT;
  let port: number | undefined;
  if (portRaw !== undefined) {
    if (!/^[0-9]+$/u.test(portRaw)) throw invalidConfig();
    port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw invalidConfig();
  }
  return {
    user,
    password,
    max,
    ...(host !== undefined ? { host } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(database !== undefined ? { database } : {}),
  };
}

function readBootstrapPgConfig(env: NodeJS.ProcessEnv): PoolConfig {
  return readWriterPgConfig(env, 'OPENGRANTER_MANAGEMENT_BOOTSTRAP', 1);
}

/**
 * Opt-in proxy-token issue/revoke from /management. Disabled when
 * OPENGRANTER_MANAGEMENT_TOKEN_WRITES is unset or empty; requires a separate writer role.
 */
export function parseTokenWriterConfig(env: NodeJS.ProcessEnv): PoolConfig | undefined {
  const flag = env.OPENGRANTER_MANAGEMENT_TOKEN_WRITES;
  if (flag === undefined || flag === '') return undefined;
  if (flag !== '1') throw invalidConfig();
  return readWriterPgConfig(env, 'OPENGRANTER_MANAGEMENT_WRITER', 2);
}

/** Writer ports are optional objects with an explicit connection factory. */
export function isValidWriterPort(value: unknown, requireRegistry = false): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.openConnection === 'function' &&
    (!requireRegistry || typeof row.loadRegistry === 'function')
  );
}

export function isValidBootstrapSignupPort(
  value: unknown,
): value is BuiltinManagementBootstrapSignupPort {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.openBootstrapConnection === 'function' &&
    row.tokenSha256 instanceof Uint8Array &&
    row.tokenSha256.byteLength === 32 &&
    row.tokenSha256.some((byte) => byte !== 0)
  );
}

/**
 * Disabled by default when OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP is unset or empty.
 * Fails closed on any invalid, weak, world-readable, or partial configuration.
 */
export function parseBootstrapSignupConfig(
  env: NodeJS.ProcessEnv,
): ParsedBootstrapSignupConfig | undefined {
  const flag = env.OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP;
  if (flag === undefined || flag === '') return undefined;
  if (flag !== '1') throw invalidConfig();
  const tokenSha256 = readBootstrapToken(env);
  const pgConfig = readBootstrapPgConfig(env);
  return { tokenSha256, pgConfig };
}

export function createBuiltinManagementPortsFromEnv(env: NodeJS.ProcessEnv) {
  const origin = managementOrigin(env.OPENGRANTER_MANAGEMENT_ORIGIN ?? '');
  const bootstrapConfig = parseBootstrapSignupConfig(env);
  const tokenWriter = parseTokenWriterConfig(env);
  return {
    origin,
    openConnection: () => createPostgresConnection({}),
    ...(tokenWriter
      ? { tokenWrites: { openConnection: () => createPostgresConnection(tokenWriter) } }
      : {}),
    ...(bootstrapConfig
      ? {
          bootstrapSignup: {
            tokenSha256: bootstrapConfig.tokenSha256,
            openBootstrapConnection: () => createPostgresConnection(bootstrapConfig.pgConfig),
          },
        }
      : {}),
  };
}
