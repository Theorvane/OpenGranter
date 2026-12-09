import assert from 'node:assert/strict';
import { test } from 'node:test';
import { managementAuthMode } from '../src/gateway/private-management-service.ts';
import {
  hashManagementPassword,
  verifyManagementPassword,
} from '../src/identity/builtin-management-password.ts';

test('targeted management mode defaults to builtin with no issuer configuration', () => {
  assert.equal(managementAuthMode({}), 'builtin');
  assert.equal(managementAuthMode({ OPENGRANTER_MANAGEMENT_AUTH_MODE: 'oidc' }), 'oidc');
  assert.throws(() => managementAuthMode({ OPENGRANTER_MANAGEMENT_AUTH_MODE: 'OIDC' }));
  assert.throws(() => managementAuthMode({ OPENGRANTER_MANAGEMENT_AUTH_MODE: '' }));
});

test('scrypt work has a fixed two-operation concurrency bound without a queue', async () => {
  const work = await Promise.allSettled(
    Array.from({ length: 3 }, () => hashManagementPassword('synthetic concurrent password')),
  );
  assert.equal(work.filter((value) => value.status === 'fulfilled').length, 2);
  assert.equal(work.filter((value) => value.status === 'rejected').length, 1);
});

test('versioned salted scrypt verifies exact passwords and rejects malformed records', async () => {
  const password = 'synthetic password for isolated tests';
  const first = await hashManagementPassword(password);
  const second = await hashManagementPassword(password);
  assert.notEqual(first, second);
  assert.equal(await verifyManagementPassword(password, first), true);
  assert.equal(await verifyManagementPassword(`${password} `, first), false);
  assert.equal(await verifyManagementPassword(password, 'scrypt$unbounded$record'), false);
  await assert.rejects(hashManagementPassword('short'));
  await assert.rejects(hashManagementPassword('x'.repeat(1025)));
});
