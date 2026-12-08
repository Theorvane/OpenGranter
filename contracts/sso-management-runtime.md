# Owned PostgreSQL SSO management runtime

Trusted deployment code may call `startPostgresSsoManagementGateway` with an explicit host, port, PostgreSQL connection factory, server clock, request ID factory, exact SSO issuer/API audience and registered RS256 public keys. The runtime loads and applies the bundled migrations, creates the existing configured SSO management Node server on that connection, binds the requested address and returns its actual address plus an idempotent asynchronous close operation.

The management server exposes the existing `POST /management/v1/proxy-tokens` and `/management/v1/proxy-tokens/revoke` contract. It authenticates SSO before reading the body, resolves the current active-human binding, then applies current owner-scoped IAM, mandatory audit and atomic credential lifecycle behavior. Anonymous failed authentication is audited; all HTTP outcomes retain fixed no-store responses. No inference route or provider secret is reachable through this server.

Invalid host/port fails before connection opening. Source, connection, migration, configuration and bind failures expose only the safe startup error and close an opened connection; a successfully started runtime closes its server before its connection and shares one close promise. The runtime is opt-in and separate from existing inference runtimes. It does not provision bindings, rotate or refresh signing keys, mount itself on a proxy listener, retry issuance or deduplicate a lost secret response.

## Durable catalog reads (#641)

The same owned listener dispatches exact /management/v1/models and its slash-prefixed detail paths to the durable registered-key SSO catalog boundary. Both token and catalog handlers share the single migrated connection, issuer, API audience, keys, clock and request-ID factory. Every catalog request resolves fresh human bindings, IAM and catalog state and awaits attributed durable audit; catalog authentication/audit errors remain fail-closed. Unrelated paths remain with the token handler, never an inference server. Optional static browser assets wrap the combined application without granting a session or changing authentication. No browser credential bridge or deployment activation is introduced.

## Dedicated Usage and Audit listener (#642)

The canonical read-only review service serves the exact Usage and Audit paths with the existing signed JSON and CSV contracts, fresh SSO binding and IAM, and mandatory durable access audit. Its public browser artifact serves on the same review origin. The management listener and its optional browser bootstrap return 404 with no-store for both history paths.

The management listener continues to serve Account, catalog and token operations, and owns its existing connection and shutdown lifecycle. The canonical review listener remains read-only. This routing change requires no runtime activation or data migration.
