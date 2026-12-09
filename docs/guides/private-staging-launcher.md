# Opt-in private synthetic staging launcher (#1126)

This separate entry composes only `createPostgresPrivateStagingBrowserServer`. It does not activate the gateway, production SSO, FreeLLMAPI, providers or any existing database. Local synthetic tests are authorized; non-test execution requires independent review of the exact executable, recipe, dedicated database and configuration, and later the actual merged artifact. A populated review-reference string is not approval: the expected configuration SHA256 must arrive through the trusted out-of-band review/release process. Missing inputs deny startup.

Invoke explicitly as non-root in the independently pinned Linux amd64 Node22 runtime:

```sh
node --experimental-strip-types scripts/start-private-staging.ts /reviewed/operator.json REVIEWED_CONFIG_SHA256
```

There is no environment-selected bootstrap module or fallback. Additional Node flags, NODE_OPTIONS, custom CA/TLS overrides and environment proxy/root switches are refused. Runtime output is limited to constant listening/unavailable diagnostics; file paths, raw driver failures, configuration, credentials and protocol values are not printed. SIGTERM/SIGINT cancel startup, dispose BFF sessions/transactions/read authority, close sockets and drain the owned DB pool, with a ten-second process deadline. Committed network bytes remain unretractable. No memory-zeroization or OS dump/swap guarantee is made.

## Required reviewed operator inputs

The strict JSON contract rejects unknown properties and supplies no DB/trust/runtime defaults:

| Field | Required value or reviewed evidence |
| --- | --- |
| purpose, reviewReference | `private-synthetic-staging-932` and external review receipt reference |
| origin, issuer, clientId, audience | Exact approved dedicated BFF/issuer/client/API audience from [contract](../../contracts/private-staging-bff.md) |
| host, port, tokenPeer | Exact reserved BFF `172.29.49.5`, reviewed unprivileged port, sole issuer TLS proxy `172.29.49.4`; no wildcard/loopback production bind |
| runtime | Exact Node version, linux/x64, Node executable SHA256, package-lock SHA256, installed dependency-tree SHA256, bundled TLS root-list SHA256 and reviewed target-platform image digest (hex only) |
| manifest | Relative regular-file manifest path and SHA256, transitively pinned by the reviewed config |
| browser, jwks, schema | Manifest-covered relative paths for exact private JS, minimal reviewed public RSA snapshot and ordered schema check manifest; no discovery or automatic trust |
| database | Explicit reviewed dedicated BFF private IPv4, TLS server hostname with a normally trusted matching certificate, port, database name/OID, PostgreSQL server-version number, least-privilege login role, private password file and dedicatedReview receipt; never infer issuer/existing management DB reuse |
| clientSecretFile | Private credential file reference under `/run/secrets/`; no credentials inside public JSON |

Artifact manifest is an array of `{path,sha256}` with unique rooted relative paths. It must cover package.json/lock, the launcher, every actual source file and all selected public artifacts. Paths, file kinds, bounds and hashes are checked before secret/DB access. Runtime dependency digest is produced by `privateStagingDependencyDigest`: sorted recursive regular-file path/SHA256 list, JSON-serialized and hashed; symlinks and oversized trees deny. TLS root digest hashes JSON of Node's `rootCertificates`; the Node executable and prohibited override flags bind its use. The image digest is a mandatory external review pin, not container self-attestation; Infra must verify actual image/platform/config identity independently before non-test use. The private password and client-secret files must be bounded regular non-symlink files owned by the non-root process with no group/other permissions. Only synthetic fixtures are used in this change.

## Read-only schema and audit gate

Schema JSON has version 1, reviewReference, and exactly three ordered `{id,sha256}` checks: columns, constraints, indexes. The fixed queries are exported as `privateStagingSchemaQueries`; operators cannot supply SQL. SHA256 is over UTF-8 JSON of their ordered `rows`. The reviewed expected descriptors must be prepared separately from approved migration/installation evidence; startup must never learn and trust a descriptor from the database it is validating.

On a pinned transaction, startup first sets READ ONLY, checks actual database name/OID, server IP/port/version, current and session role, actual TLS and absence of superuser/create-db/create-role/replication/bypass-RLS flags. Then it checks ordered schema hashes and exact read/audit privileges. The role needs SELECT on required IAM/catalog/binding tables; SELECT/INSERT and identity-sequence USAGE for both audit tables, without unnecessary write/create privileges. Any mismatch or permission/query failure refuses before listener/client-secret access; no DDL, audit test insertion or migration history writes occur.

Required reviewed schema sources are 004 IAM, 005 catalog, 006 optional managed route constraint, 010 discovery metadata, 011 identity bindings, 012 catalog audit and the separately installed `contracts/sql/current-principal-audit.sql`. Startup does not run either a partial installer or the all-migrations runner. The schema descriptor binds exact installed columns, constraints and indexes, including the standalone audit identity/defaults/checks. Migration017 is unrelated inventory and is not a BFF precondition. Schema/index ordering and definitions are PostgreSQL-version-sensitive, which is why the actual version and reviewed fingerprint must match. This imposes no schema change on any existing store.

## Issuer transport and lifecycle

The only transport target is the approved exact HTTPS token endpoint, POST, Basic authentication, form-urlencoded body. It sets fixed Host/SNI, pins connection to `.4` from `.5`, uses normal certificate verification, disables pooling and refuses redirect/encoding/other status or content type. Requests and responses are bounded to 32/64 KiB; cancellation and a ten-second deadline destroy transport. No DNS, arbitrary URL, browser header forwarding, provider or proxy fallback is added. The existing BFF still validates one-use callback state/issuer/nonce/PKCE, exact issuer Origin, untouched access/ID-token profile, generations/clocks, fresh binding/IAM and mandatory audit. Approved CSP/referrer policies are untouched.

## Reproducible local package recipe

Use an authorized clean source export from the exact reviewed commit with normal Git ownership checks. If export access fails, stop; no workspace path or safe.directory override is built into the recipe. The source commit/tree arguments are externally reviewed identities, not a self-attestation by the packager.

```sh
git archive --format=tar REVIEWED_COMMIT > source.tar
mkdir source-export
tar -xf source.tar -C source-export
node --experimental-strip-types scripts/package-private-staging.ts source-export NEW_OUTPUT_DIRECTORY REVIEWED_COMMIT REVIEWED_TREE
```

Run the reviewed builder with lock-installed esbuild0.25.12. The helper refuses a working repository, copies no secrets/node_modules/default launcher, includes exact selected sources and separate entry, and requires the pinned private JS hash. It records source blob identities and builder/lock identities. It emits normalized regular-file USTAR/gzip with sorted paths, mode0644, zero owner/time and no shell or platform tar dependency. Two runs with identical inputs and builder must yield identical bytes; native tar independently checks archive interoperability in tests. Package manifests contain no absolute author workspace. Production dependencies and reviewed runtime image remain explicit external inputs; no image, runtime or existing service is mutated.

No operator configuration, actual public trust snapshot, schema fingerprint or private credentials are fabricated in the executable package. Before future use, review those public inputs and the completed manifest/config hashes together with exact runtime/platform/CA/dependency receipts. The executable must fail closed without them. Package provenance must be checked against the exact final Git tree; a later squash/merge identity requires rebuild/equivalence review. No publication, linking, release or deployment follows local green tests.
