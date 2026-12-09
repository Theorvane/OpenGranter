# Opt-in private synthetic staging launcher (#1126)

This separate entry composes only `createPostgresPrivateStagingBrowserServer`. It does not activate the gateway, production SSO, FreeLLMAPI, providers or any existing database. Local synthetic tests are authorized; non-test execution requires independent review of the exact executable, recipe, dedicated database and configuration, and later the actual merged artifact. A populated review-reference string is not approval: the expected configuration SHA256 must arrive through the trusted out-of-band review/release process. Missing inputs deny startup.

Invoke explicitly as non-root in the independently pinned Linux amd64 Node22 runtime:

```sh
node --experimental-strip-types scripts/start-private-staging.ts /reviewed/operator.json REVIEWED_CONFIG_SHA256 REVIEWED_DEPLOYMENT_SHA256
```

There is no environment-selected bootstrap module or fallback. Additional Node flags, NODE_OPTIONS, custom CA/TLS overrides and environment proxy/root switches are refused. Runtime output is limited to constant listening/unavailable diagnostics; file paths, raw driver failures, configuration, credentials and protocol values are not printed. SIGTERM/SIGINT cancel startup, dispose BFF sessions/transactions/read authority, close sockets and drain the owned DB pool, with a ten-second process deadline. Committed network bytes remain unretractable. No memory-zeroization or OS dump/swap guarantee is made.

## Required reviewed operator inputs

Owner deployment target is `https://login.sanhouse.kr`, with exact callback `https://login.sanhouse.kr/management/auth/callback`, pending Infra ownership/collision and dedicated-host/TLS/routing verification. This is deployment configuration, not a public default or authorization to expose endpoints/change DNS. The launcher has no BFF hostname constant: one canonical dedicated HTTPS DNS origin is selected only when the externally pinned operator configuration agrees with the separately pinned deployment contract. Under that selection the earlier host is not an alias. Issuer validation, fixed callback construction and CSP/Origin rules remain unchanged.

The strict JSON contract rejects unknown properties and supplies no DB/trust/runtime defaults:

| Field | Required value or reviewed evidence |
| --- | --- |
| purpose, reviewReference | `private-synthetic-staging-932` and external review receipt reference |
| origin, callback | One canonical HTTPS/default-port dedicated DNS origin and its exact `/management/auth/callback`; must equal the independently pinned deployment contract, never incoming requests |
| deployment | Manifest-covered relative public contract path and SHA256; digest must also equal the separately supplied third CLI pin |
| issuer, clientId, audience | Existing exact approved issuer/client/API audience from [contract](../../contracts/private-staging-bff.md); validation unchanged |
| host, port, tokenPeer | Exact reserved BFF `172.29.49.5`, reviewed unprivileged port, sole issuer TLS proxy `172.29.49.4`; no wildcard/loopback production bind |
| runtime | Exact Node version, linux/x64, Node executable SHA256, package-lock SHA256, installed dependency-tree SHA256, bundled TLS root-list SHA256 and reviewed target-platform image digest (hex only) |
| manifest | Relative regular-file manifest path and SHA256, transitively pinned by the reviewed config |
| browser, jwks, schema | Manifest-covered relative paths for exact private JS, minimal reviewed public RSA snapshot and ordered schema check manifest; no discovery or automatic trust |
| database | Explicit reviewed dedicated BFF private IPv4, TLS server hostname with a normally trusted matching certificate, port, database name/OID, PostgreSQL server-version number, least-privilege login role, private password file and dedicatedReview receipt; never infer issuer/existing management DB reuse |
| clientSecretFile | Private credential file reference under `/run/secrets/`; no credentials inside public JSON |

Artifact manifest is an array of `{path,sha256}` with unique rooted relative paths. It must cover package.json/lock, the launcher, every actual source file and all selected public artifacts. Paths, file kinds, bounds and hashes are checked before secret/DB access. Runtime dependency digest is produced by `privateStagingDependencyDigest`: sorted recursive regular-file path/SHA256 list, JSON-serialized and hashed; symlinks and oversized trees deny. TLS root digest hashes JSON of Node's `rootCertificates`; the Node executable and prohibited override flags bind its use. The image digest is a mandatory external review pin, not container self-attestation; Infra must verify actual image/platform/config identity independently before non-test use. The private password and client-secret files must be bounded regular non-symlink files owned by the non-root process with no group/other permissions. Only synthetic fixtures are used in this change.

Deployment contract is strict JSON: version1, purpose `private-synthetic-staging-932`, reviewReference, canonical origin, exact callback, dedicatedHost:true and ownershipReceiptSha256. Its bytes are covered by the artifact manifest and operator configuration, and independently compared with the third out-of-band CLI digest. Do not derive that trusted digest from unreviewed configuration at launch. Missing/mismatched pins, callback variants, wildcard/IP/shared-port origins, conflicting issuer host, false dedication or invalid ownership receipt identity deny. Review/dedication fields identify required external evidence; they do not prove ownership by themselves. No concrete non-test deployment/ownership receipt has been supplied by this change. Existing exact Host and Origin checks use only the selected configured origin, with no old/new dual allowance.

## Read-only schema and audit gate

Schema JSON has version 1, reviewReference, and exactly three ordered `{id,sha256}` checks: columns, constraints, indexes. The fixed queries are exported as `privateStagingSchemaQueries`; operators cannot supply SQL. SHA256 is over UTF-8 JSON of their ordered `rows`. The reviewed expected descriptors must be prepared separately from approved migration/installation evidence; startup must never learn and trust a descriptor from the database it is validating.

On a pinned transaction, startup first sets READ ONLY, checks actual database name/OID, server IP/port/version, current and session role, actual TLS and absence of superuser/create-db/create-role/replication/bypass-RLS flags. Then it checks ordered schema hashes and exact read/audit privileges. The role needs SELECT on required IAM/catalog/binding tables; SELECT/INSERT and identity-sequence USAGE for both audit tables, without unnecessary write/create privileges. Any mismatch or permission/query failure refuses before listener/client-secret access; no DDL, audit test insertion or migration history writes occur.

Required reviewed schema sources are 004 IAM, 005 catalog, 006 optional managed route constraint, 010 discovery metadata, 011 identity bindings, 012 catalog audit and the separately installed `contracts/sql/current-principal-audit.sql`. Startup does not run either a partial installer or the all-migrations runner. The schema descriptor binds exact installed columns, constraints and indexes, including the standalone audit identity/defaults/checks. Migration017 is unrelated inventory and is not a BFF precondition. Schema/index ordering and definitions are PostgreSQL-version-sensitive, which is why the actual version and reviewed fingerprint must match. This imposes no schema change on any existing store.

### Effective local audit durability

Schema fingerprints alone cannot distinguish logged from unlogged storage. Before listen, both audit relations must be permanent logged regular tables with no partition/inheritance expansion; owned identity sequences, TOAST and index storage must also be logged and indexes valid/ready. Missing or unsupported scope denies. Effective `synchronous_commit=on`, `fsync=on` and `full_page_writes=on` are mandatory. Other commit modes are not silently accepted. See [PostgreSQL17 WAL settings](https://www.postgresql.org/docs/17/runtime-config-wal.html) and [relation persistence](https://www.postgresql.org/docs/17/catalog-pg-class.html).

The CLI explicitly requests synchronous_commit=on for every new pool connection. It does not alter a server, table, role or global setting. Every canonical statement, including both audit INSERTs, then leases its own connection/transaction with durability checks before execution and before its owned commit. A later connection with unsafe effective settings, a changed relation or failed commit returns no result. No caller transaction is adopted; each statement still has the existing separate policy-read/commit window, not an atomic policy-revocation transaction. This preserves awaiting committed audit before releasing private results and audit-failure denial.

These checks rely on independently reviewed stable server configuration and storage honoring PostgreSQL's sync operations. They do not lock privileged administrators out of global settings, prove hardware flushes, certify historical cluster integrity, or guarantee replica/PITR durability. The opt-in `scripts/check-private-staging-durability-postgres.ts` creates only its own disposable PostgreSQL17/Node containers, tmpfs data and a private Unix-socket volume with network none/no published ports. It proves the metadata/settings denials and real writer commits with synthetic data, not crash recovery or real staging acceptance. Embedded tests substitute only their fixed-off fsync predicate; native tests exercise the real settings.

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

The input export path must already be canonical: the selected root and any ancestor alias are rejected rather than silently followed (use an explicitly reviewed physical path, including on systems with temporary-directory aliases). Every selected directory/file ancestor inside that export must be regular, confined and not symlinked. All selected roots and explicit script parents are checked before walking/building, then entries are rechecked before reading. Destination-parent canonicalization also refuses aliases back into the export. This assumes an immutable authorized export and trusted directory custody during the build; it is not an atomic snapshot against a concurrent privileged writer. Final Git-blob/tree comparison remains required.

No operator configuration, actual public trust snapshot, schema fingerprint or private credentials are fabricated in the executable package. Before future use, review those public inputs and the completed manifest/config hashes together with exact runtime/platform/CA/dependency receipts. The executable must fail closed without them. Package provenance must be checked against the exact final Git tree; a later squash/merge identity requires rebuild/equivalence review. No publication, linking, release or deployment follows local green tests.
