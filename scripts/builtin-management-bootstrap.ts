import { createBuiltinManagementPortsFromEnv } from '../src/gateway/builtin-management-bootstrap-config.ts';

/** Explicit trusted operator module; does not read issuer/Keycloak configuration. */
export function createBuiltinManagementPorts() {
  return createBuiltinManagementPortsFromEnv(process.env);
}
