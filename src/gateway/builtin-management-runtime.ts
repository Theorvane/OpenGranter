import { once } from 'node:events';
import { managementBrowserResponse } from '../management/builtin-management-browser.ts';
import type { PostgresConnection } from '../storage/postgres-connection.ts';
import { createBuiltinManagementHandler, managementOrigin } from './builtin-management-http.ts';
import { createBuiltinManagementServer } from './builtin-management-server.ts';

export interface BuiltinManagementBootstrapPorts {
  readonly openConnection: () => PostgresConnection | Promise<PostgresConnection>;
  readonly origin: string;
}
export async function startBuiltinManagementRuntime(
  ports: BuiltinManagementBootstrapPorts & {
    readonly host: string;
    readonly port: number;
    readonly now: () => number;
  },
) {
  const origin = managementOrigin(ports.origin);
  if (!['127.0.0.1', '::1'].includes(ports.host))
    throw new Error('Private management requires loopback binding');
  const client = await ports.openConnection();
  const handle = createBuiltinManagementHandler({ client, origin, now: ports.now });
  const server = createBuiltinManagementServer(
    origin,
    async (request) => managementBrowserResponse(request, origin) ?? (await handle(request)),
    handle.canCommit,
  );
  let closePromise: Promise<void> | undefined;
  const close = () =>
    (closePromise ??= (async () => {
      try {
        if (server.listening) {
          server.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        }
      } finally {
        await client.close();
      }
    })());
  try {
    // Validate installed durable contracts before opening a listener; startup never runs DDL.
    await client.query(
      'SELECT account_name,principal_id,password_record,revision,enabled FROM management_credentials WHERE false',
      [],
    );
    await client.query(
      'SELECT request_id,operation,outcome,principal_id,policy_versions,occurred_at FROM management_auth_audit WHERE false',
      [],
    );
    server.listen(ports.port, ports.host);
    await once(server, 'listening');
    return { close };
  } catch {
    await close();
    throw new Error('Private management startup unavailable');
  }
}
