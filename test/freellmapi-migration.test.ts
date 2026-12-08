import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  type FreeLlmApiMigrationMatrix,
  InvalidFreeLlmApiMigration,
  reconcileFreeLlmApiMigration,
} from '../src/providers/freellmapi-migration.ts';

const fixture = readFileSync(
  new URL('./fixtures/freellmapi/provider-matrix.sanitized.json.txt', import.meta.url),
);
const expected = {
  sourceBuild: 'cd65d6485788dfc7828f06c1147cdea207b28322',
  snapshot: '20261201T001521Z',
  credentialRowRefs: Array.from({ length: 69 }, (_, i) => i + 1)
    .filter((i) => i !== 21)
    .map((i) => `credential-row-${i}`),
  platformCount: 63,
  sourceEnabledCount: 67,
  customCount: 6,
  chatCount: 691,
  embeddingCount: 37,
  mediaCount: 57,
  fallbackCount: 691,
  profileEntryCount: 691,
};
function present<T>(value: T | undefined): T {
  assert.ok(value !== undefined);
  return value;
}

function source(): FreeLlmApiMigrationMatrix {
  // The public boundary validates these untrusted bytes; this cast is only a mutation aid.
  return JSON.parse(fixture.toString()) as FreeLlmApiMigrationMatrix;
}

test('reconciles all actual opaque rows and modalities without granting route readiness', () => {
  assert.equal(
    createHash('sha256').update(fixture).digest('hex'),
    '9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a',
  );
  const input = source();
  const result = reconcileFreeLlmApiMigration(input, expected);
  assert.deepEqual(result.matrix, input);
  assert.equal(result.rows.length, 68);
  assert.equal(
    result.rows.every((row) => row.inventoryPreserved === 'metadata-reconciled'),
    true,
  );
  assert.equal(
    result.rows.every((row) => !row.contractMatched && !row.offlineTested),
    true,
  );
  assert.equal(
    result.rows.every((row) => !row.operationallyApproved && !row.liveAccepted),
    true,
  );
  assert.equal(
    result.rows.every((row) => row.authScheme === 'unknown'),
    true,
  );
  assert.equal(
    result.rows.every((row) => row.clientAlias === 'unknown'),
    true,
  );
  assert.equal(result.rows.filter((row) => row.effectiveEndpoint === 'redacted').length, 6);
  assert.equal(result.unboundModelRefs.length, 129);
  assert.equal(result.matrix.rows.filter((row) => !row.sourceEnabled)[0]?.platform, 'linkup');
  assert.equal(result.matrix.rows.filter((row) => row.platform === 'custom').length, 6);
  assert.equal(result.matrix.models.filter((model) => model.endpointScope === '').length, 505);
  assert.equal(
    result.matrix.models.filter((model) => model.endpointScopeSource === 'database-nonempty-string')
      .length,
    243,
  );
  assert.equal(
    result.matrix.models.filter((model) => model.endpointScopeSource === 'column-absent').length,
    37,
  );
  assert.equal(
    result.matrix.models.find((model) => model.rowRef === 'models-363')?.sourceModelId,
    null,
  );
});

test('preserves exact model case, key isolation, priorities and array order in a detached snapshot', () => {
  const input = source();
  const result = reconcileFreeLlmApiMigration(input, expected);
  assert.deepEqual(result.matrix.models, input.models);
  assert.deepEqual(result.matrix.rows, input.rows);
  const custom = result.matrix.models.filter((model) => model.keyRow !== null);
  assert.equal(
    custom.every((model) => model.platform === 'custom'),
    true,
  );
  input.models.reverse();
  input.rows[0]?.linkedModelRefs.reverse();
  assert.notDeepEqual(result.matrix.models, input.models);
  assert.notDeepEqual(result.matrix.rows[0]?.linkedModelRefs, input.rows[0]?.linkedModelRefs);
});

for (const [name, mutate] of Object.entries<(matrix: FreeLlmApiMigrationMatrix) => void>({
  'missing credential': (matrix) => {
    matrix.rows.pop();
  },
  'duplicate credential': (matrix) => {
    matrix.rows[1] = structuredClone(present(matrix.rows[0]));
  },
  'unexpected credential': (matrix) => {
    present(matrix.rows[0]).rowRef = 'credential-row-21';
  },
  'wrong enabled count': (matrix) => {
    present(matrix.rows[0]).sourceEnabled = false;
  },
  'active destination': (matrix) => {
    Object.assign(present(matrix.rows[0]), { destinationEnabled: true });
  },
  'credential value': (matrix) => {
    Object.assign(present(matrix.rows[0]), { apiKey: 'synthetic-secret' });
  },
  'header values': (matrix) => {
    Object.assign(present(matrix.rows[0]), { headers: { Authorization: 'synthetic-secret' } });
  },
  'header value in name': (matrix) => {
    present(matrix.rows[0]).headerNames.push('Authorization: synthetic-secret');
  },
  'readiness inflation': (matrix) => {
    Object.assign(present(matrix.rows[0]), { operationallyApproved: true });
  },
  'userinfo origin': (matrix) => {
    present(present(matrix.rows[0]).staticEndpointEvidence[0]).origin =
      'https://synthetic-secret@provider.invalid';
  },
  'query origin': (matrix) => {
    present(present(matrix.rows[0]).staticEndpointEvidence[0]).origin =
      'https://provider.invalid?key=synthetic-secret';
  },
  'query path': (matrix) => {
    present(present(matrix.rows[0]).staticEndpointEvidence[0]).path = '/v1?key=synthetic-secret';
  },
  'absolute path': (matrix) => {
    present(present(matrix.rows[0]).staticEndpointEvidence[0]).path = '//provider.invalid/v1';
  },
  'duplicate model': (matrix) => {
    matrix.models[1] = structuredClone(present(matrix.models[0]));
  },
  'missing modality model': (matrix) => {
    matrix.models.pop();
  },
  'dangling model link': (matrix) => {
    present(matrix.rows[0]).linkedModelRefs.push('models-999999');
  },
  'wrong key scope': (matrix) => {
    present(matrix.models[0]).keyRow = 'credential-row-64';
  },
  'dangling key': (matrix) => {
    present(matrix.models[0]).keyRow = 'credential-row-21';
  },
  'missing fallback': (matrix) => {
    present(matrix.models[0]).fallback.pop();
  },
  'missing profile': (matrix) => {
    present(matrix.models[0]).profileOrder.pop();
  },
  'empty scope conflated with null': (matrix) => {
    present(matrix.models[0]).endpointScope = null;
  },
  'absent scope conflated with database null': (matrix) => {
    present(
      matrix.models.find((model) => model.endpointScopeSource === 'column-absent'),
    ).endpointScopeSource = 'database-null';
  },
})) {
  test(`rejects ${name} with a constant error containing no input`, () => {
    const input = source();
    mutate(input);
    assert.throws(
      () => reconcileFreeLlmApiMigration(input, expected),
      (error: unknown) => {
        assert.ok(error instanceof InvalidFreeLlmApiMigration);
        assert.equal(error.message, 'Invalid FreeLLMAPI migration inventory');
        assert.equal(JSON.stringify(error).includes('synthetic-secret'), false);
        assert.equal(error.cause, undefined);
        return true;
      },
    );
  });
}

test('rejects invalid expected manifest and malformed input instead of self-certifying counts', () => {
  assert.throws(
    () =>
      reconcileFreeLlmApiMigration(source(), {
        ...expected,
        credentialRowRefs: [...expected.credentialRowRefs, expected.credentialRowRefs[0]],
      }),
    InvalidFreeLlmApiMigration,
  );
  assert.throws(
    () =>
      reconcileFreeLlmApiMigration(source(), {
        ...expected,
        sourceBuild: '0'.repeat(40),
      }),
    InvalidFreeLlmApiMigration,
  );
  for (const input of [null, {}, [], { apiKey: 'synthetic-secret' }]) {
    assert.throws(() => reconcileFreeLlmApiMigration(input, expected), InvalidFreeLlmApiMigration);
  }
});
