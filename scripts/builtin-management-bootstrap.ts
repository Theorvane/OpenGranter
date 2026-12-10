import { managementOrigin } from '../src/gateway/builtin-management-http.ts';
import { createPostgresConnection } from '../src/storage/postgres-connection.ts';

/** Explicit trusted operator module; does not read issuer/Keycloak configuration. */
export function createBuiltinManagementPorts() {
  const origin = managementOrigin(process.env.OPENGRANTER_MANAGEMENT_ORIGIN ?? '');
  return { origin, openConnection: () => createPostgresConnection({}) };
}
