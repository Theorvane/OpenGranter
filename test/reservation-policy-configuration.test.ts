import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseReservationPolicyConfiguration,
  ReservationPolicyConfigurationUnavailable,
} from '../src/usage/reservation-policy-configuration.ts';

const policy = {
  principalId: '人 α/one ',
  version: 'limits/v1',
  currency: 'USD',
  windowMs: 1000,
  requestLimit: 2,
  budget: '0.0100',
  validUntil: 2000,
  blocked: false,
};
const context = {
  principalId: policy.principalId,
  version: policy.version,
  currency: policy.currency,
  windowMs: policy.windowMs,
  now: 100,
};

test('explicit configuration preserves exact identity and money without granting admission', () => {
  const parsed = parseReservationPolicyConfiguration(policy, context);
  assert.deepEqual(parsed, policy);
  assert.notEqual(parsed, policy);
  assert.ok(Object.isFrozen(parsed));
  assert.equal(parsed.budget, '0.0100');
  assert.equal(parsed.principalId, '人 α/one ');
  const restrictive = { ...policy, blocked: true, requestLimit: 0, budget: '0' };
  assert.deepEqual(parseReservationPolicyConfiguration(restrictive, context), restrictive);
});

for (const [field, value] of [
  ['principalId', 'other'],
  ['version', 'limits/v2'],
  ['currency', 'EUR'],
  ['windowMs', 2000],
] as const) {
  test(`configuration rejects wrong expected ${field}`, () => {
    assert.throws(
      () => parseReservationPolicyConfiguration({ ...policy, [field]: value }, context),
      ReservationPolicyConfigurationUnavailable,
    );
  });
}

test('expiry is strict at now and cannot be extended by validation', () => {
  assert.equal(
    parseReservationPolicyConfiguration({ ...policy, validUntil: 101 }, context).validUntil,
    101,
  );
  for (const validUntil of [0, 99, 100]) {
    assert.throws(
      () => parseReservationPolicyConfiguration({ ...policy, validUntil }, context),
      ReservationPolicyConfigurationUnavailable,
    );
  }
});

const invalidFields: readonly (readonly [string, unknown])[] = [
  ['principalId', ' '],
  ['principalId', 'a\nb'],
  ['principalId', 'a'.repeat(257)],
  ['version', 'limits version'],
  ['version', ''],
  ['currency', 'usd'],
  ['currency', 'USD '],
  ['windowMs', 0],
  ['windowMs', -1],
  ['windowMs', '1000'],
  ['windowMs', 1.5],
  ['windowMs', Number.MAX_SAFE_INTEGER + 1],
  ['requestLimit', -1],
  ['requestLimit', '2'],
  ['requestLimit', Number.POSITIVE_INFINITY],
  ['budget', 0.01],
  ['budget', '-1'],
  ['budget', '01'],
  ['budget', '1e-3'],
  ['budget', '1.'],
  ['budget', 'NaN'],
  ['budget', `0.${'1'.repeat(65)}`],
  ['budget', '1'.repeat(257)],
  ['validUntil', '2000'],
  ['validUntil', 1.5],
  ['validUntil', Number.MAX_SAFE_INTEGER + 1],
  ['blocked', 'false'],
  ['blocked', null],
];
for (const [field, value] of invalidFields) {
  test(`malformed ${field}=${String(value).slice(0, 28)} fails safely`, () => {
    assert.throws(
      () => parseReservationPolicyConfiguration({ ...policy, [field]: value }, context),
      ReservationPolicyConfigurationUnavailable,
    );
  });
}

test('complete explicit fields are required and unknown inputs cannot supply hidden defaults', () => {
  for (const field of Object.keys(policy)) {
    const value: Record<string, unknown> = { ...policy };
    delete value[field];
    assert.throws(
      () => parseReservationPolicyConfiguration(value, context),
      ReservationPolicyConfigurationUnavailable,
    );
  }
  for (const value of [null, [], 'policy', { ...policy, unlimited: true }]) {
    assert.throws(
      () => parseReservationPolicyConfiguration(value, context),
      ReservationPolicyConfigurationUnavailable,
    );
  }
});

test('context must be complete, representable and supplied independently', () => {
  for (const now of [-1, Number.NaN, Number.POSITIVE_INFINITY, 0.5, '100']) {
    assert.throws(
      () => parseReservationPolicyConfiguration(policy, { ...context, now }),
      ReservationPolicyConfigurationUnavailable,
    );
  }
  for (const field of Object.keys(context)) {
    const expected: Record<string, unknown> = { ...context };
    delete expected[field];
    assert.throws(
      () => parseReservationPolicyConfiguration(policy, expected),
      ReservationPolicyConfigurationUnavailable,
    );
  }
  assert.throws(
    () => parseReservationPolicyConfiguration(policy, { ...context, trusted: true }),
    ReservationPolicyConfigurationUnavailable,
  );
});

test('safe integer and exact decimal representation boundaries are retained', () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  const parsed = parseReservationPolicyConfiguration(
    {
      ...policy,
      requestLimit: maximum,
      windowMs: maximum,
      validUntil: maximum,
      budget: `${'1'.repeat(191)}.${'9'.repeat(64)}`,
    },
    { ...context, windowMs: maximum, now: maximum - 1 },
  );
  assert.equal(parsed.budget.length, 256);
  assert.equal(parsed.requestLimit, maximum);
  assert.equal(parsed.validUntil, maximum);
});

test('configuration errors contain no supplied fields or exception causes', () => {
  const privateText = 'fixture-private-configuration';
  const value = new Proxy(
    {},
    {
      ownKeys: () => {
        throw new Error(privateText);
      },
    },
  );
  for (const input of [value, { ...policy, version: privateText, extra: privateText }]) {
    assert.throws(
      () => parseReservationPolicyConfiguration(input, context),
      (error: unknown) => {
        assert.ok(error instanceof ReservationPolicyConfigurationUnavailable);
        assert.equal(error.message, 'Reservation policy configuration unavailable');
        assert.equal(error.cause, undefined);
        assert.doesNotMatch(String(error.stack), /fixture-private-configuration/);
        return true;
      },
    );
  }
});

test('accessors and inherited fields cannot become configuration authority', () => {
  let reads = 0;
  const accessor = {
    ...policy,
    get budget() {
      reads++;
      return '1';
    },
  };
  for (const value of [accessor, Object.create(policy), { ...policy, [Symbol('hidden')]: true }]) {
    assert.throws(
      () => parseReservationPolicyConfiguration(value, context),
      ReservationPolicyConfigurationUnavailable,
    );
  }
  assert.equal(reads, 0);
});
