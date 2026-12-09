import { fileURLToPath } from 'node:url';
import {
  preparePrivateStagingLauncher,
  readPrivateStagingFile,
  startPrivateStagingLauncher,
} from '../src/gateway/private-staging-launcher.ts';
import { createPrivateStagingTokenTransport } from '../src/gateway/private-staging-token-transport.ts';
import { createPostgresConnection } from '../src/storage/postgres-connection.ts';

// Explicit separate process. No environment-selected module or gateway fallback.
try {
  const [configPath, sha256, deploymentSha256, ...extra] = process.argv.slice(2);
  if (
    !configPath ||
    !sha256 ||
    !deploymentSha256 ||
    extra.length ||
    process.getuid?.() === 0 ||
    process.execArgv.some((value) => value !== '--experimental-strip-types') ||
    [
      'NODE_OPTIONS',
      'NODE_TLS_REJECT_UNAUTHORIZED',
      'NODE_EXTRA_CA_CERTS',
      'SSL_CERT_FILE',
      'SSL_CERT_DIR',
      'NODE_USE_ENV_PROXY',
      'NODE_USE_SYSTEM_CA',
    ].some((key) => process.env[key] !== undefined)
  )
    throw new Error();
  const prepared = await preparePrivateStagingLauncher(
    fileURLToPath(new URL('../', import.meta.url)),
    configPath,
    sha256,
    deploymentSha256,
  );
  const readSecret = async (path: string) => {
    const bytes = await readPrivateStagingFile(path, 4096, true);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } finally {
      bytes.fill(0);
    }
  };
  let stopped = false;
  let close: (() => Promise<void>) | undefined;
  const cancellation = new AbortController();
  const stop = () => {
    stopped = true;
    cancellation.abort();
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    if (close)
      void close().then(
        () => {
          clearTimeout(timer);
          process.exitCode = 0;
        },
        () => {
          clearTimeout(timer);
          process.exitCode = 1;
        },
      );
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const runtime = await startPrivateStagingLauncher(prepared, {
    openConnection: async () => {
      const db = prepared.config.database;
      return createPostgresConnection({
        host: db.host,
        port: db.port,
        database: db.name,
        user: db.role,
        password: await readSecret(db.passwordFile),
        ssl: { rejectUnauthorized: true, servername: db.tlsServername },
        max: 2,
        connectionTimeoutMillis: 10000,
        statement_timeout: 10000,
        query_timeout: 10000,
        options: '-c search_path=pg_catalog,public -c synchronous_commit=on',
      });
    },
    readClientSecret: () => readSecret(prepared.config.clientSecretFile),
    tokenRequest: createPrivateStagingTokenTransport(),
    signal: cancellation.signal,
  });
  close = runtime.close;
  if (stopped) stop();
  else process.stderr.write('Private staging launcher listening\n');
} catch {
  process.stderr.write('Private staging launcher unavailable\n');
  process.exitCode = 1;
}
