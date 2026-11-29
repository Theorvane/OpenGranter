import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createPostgresGatewayAuditStore } from '../src/audit/postgres-gateway-audit.ts';
import { createAttachmentAuthenticator } from '../src/gateway/attachment-authenticator.ts';
import { type ChatHandlerPorts, createChatHandler } from '../src/gateway/chat-handler.ts';
import { createNodeRequestServer } from '../src/gateway/node-request-server.ts';
import { createPostgresProxyCredentialStore } from '../src/gateway/postgres-proxy-credentials.ts';
import { createProxyTokenService } from '../src/gateway/proxy-tokens.ts';
import { createPostgresIdentitySnapshotStore } from '../src/identity/postgres-snapshots.ts';
import type { ChatCompletion } from '../src/providers/direct-chat.ts';
import { loadPostgresMigrationSources } from '../src/storage/postgres-migration-sources.ts';
import { applyPostgresMigrations } from '../src/storage/postgres-migrations.ts';
import { createPostgresUsageLedger } from '../src/usage/postgres-ledger.ts';

test('both real HTTP chat bases dispatch a persisted published owned route without legacy execution', async () => {
  const db = new PGlite();
  const client = {
    query: (sql: string, params: readonly unknown[]) => db.query(sql, [...params]),
  };
  // Real migrations, proxy credentials and current IAM; no provider or live reader exists.
  await applyPostgresMigrations(
    {
      transaction: (callback) =>
        db.transaction((tx) =>
          callback({
            exec: (sql) => tx.exec(sql),
            query: (sql, params) => tx.query(sql, [...params]),
          }),
        ),
    },
    await loadPostgresMigrationSources(),
    () => 1000,
  );
  await db.exec(`INSERT INTO iam_principals VALUES ('person','service',true);
    INSERT INTO iam_policies VALUES ('invoke','v1','[{"effect":"Allow","actions":["llm:*"],"resources":["*"]}]');
    INSERT INTO iam_principal_policies VALUES ('person','invoke');`);
  const configuration = {
    schemaVersion: 1,
    providers: [
      {
        id: 'openai',
        kind: 'openai',
        origin: 'https://api.openai.com',
        credentialRef: 'secret:fixture',
      },
    ],
    routes: [
      {
        id: 'owned-chat',
        alias: 'chat',
        strategy: 'administrator-priority',
        candidates: [
          {
            id: 'a',
            transportProviderId: 'openai',
            providerId: 'openai',
            upstreamModelId: 'fixture',
            providerSlug: null,
            priority: 0,
          },
        ],
      },
    ],
  };
  await db.query(
    `INSERT INTO owned_configuration_revisions(schema_version,configuration,registry_version,created_at_ms,principal_id,policy_versions)
    VALUES(1,$1::jsonb,'registry-v1',1000,'administrator','[]')`,
    [JSON.stringify(configuration)],
  );
  await db.exec(
    'UPDATE owned_configuration_publication SET revision_id=1,generation=1 WHERE singleton=true',
  );
  const tokens = createProxyTokenService({
    store: createPostgresProxyCredentialStore(client),
    now: () => 1000,
    random: (bytes) => Buffer.alloc(bytes, 251),
  });
  const issued = await tokens.issue({
    principalId: 'person',
    actorId: 'administrator',
    requestId: 'issue',
    expiresAt: 10000,
  });
  const identity = createPostgresIdentitySnapshotStore(client);
  const reference = Object.freeze({});
  const candidate = {
    id: 'a',
    kind: 'managed' as const,
    providerId: 'openai',
    upstreamModelId: 'fixture',
  };
  let legacyCalls = 0;
  let ownedCalls = 0;
  let requests = 0;
  const completion: ChatCompletion = {
    id: 'completion',
    object: 'chat.completion',
    created: 1,
    model: 'chat',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: 'fixture response' },
        finish_reason: 'stop',
      },
    ],
  };
  const ports = {
    newRequestId: () => `owned-${++requests}`,
    authenticate: createAttachmentAuthenticator({
      verifyCredential: tokens.verifyCredential,
      loadSnapshot: identity.loadSnapshot,
    }),
    resolveRoute: async () => {
      const result = await db.query(
        'SELECT r.configuration FROM owned_configuration_publication p JOIN owned_configuration_revisions r ON r.revision_id=p.revision_id WHERE p.singleton=true',
      );
      assert.deepEqual(result.rows, [{ configuration }]);
      return { kind: 'owned', version: 'publication-v1', reference };
    },
    invokeOwned: async () => {
      ownedCalls++;
      return { status: 'invoked', candidate, decision: { source: 'order' }, response: completion };
    },
    checkLimit: async () => false,
    resolveSecret: async () => {
      legacyCalls++;
      throw new Error('Legacy secret must not be used');
    },
    invokeDirect: async () => {
      legacyCalls++;
      throw new Error('Legacy inference must not be used');
    },
    writeUsage: createPostgresUsageLedger(client),
    writeAudit: createPostgresGatewayAuditStore(client, () => 1000).append,
  };
  // The cast describes the proposed internal route/port until its public type is added.
  const handler = createChatHandler(ports as unknown as ChatHandlerPorts<ChatCompletion>);
  const server = createNodeRequestServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    for (const path of ['/v1/chat/completions', '/api/v1/chat/completions']) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${issued.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'chat',
          messages: [{ role: 'user', content: 'private prompt' }],
          max_tokens: 8,
        }),
      });
      assert.equal(legacyCalls, 0);
      assert.equal(response.status, 200);
      assert.equal(
        ((await response.json()) as ChatCompletion).choices[0].message.content,
        'fixture response',
      );
    }
    assert.equal(ownedCalls, 2);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
