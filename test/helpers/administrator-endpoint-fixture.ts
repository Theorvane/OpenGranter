import {
  digestEndpointRecord,
  digestEndpointRequest,
} from '../../src/providers/administrator-endpoint-binding.ts';

export const request = {
  model: 'mistral-text',
  messages: [{ role: 'user', content: 'Synthetic' }],
  max_tokens: 8,
};
export function record() {
  const unsigned = {
    version: 'admitted-endpoint-record-v1',
    binding: {
      version: 'administrator-chat-endpoint-v1',
      bindingId: 'synthetic-binding',
      registryPin: { revision: 'r1', digest: 'a'.repeat(64) },
      generation: 1,
      sourceContract: {
        family: 'openai-compatible',
        digest: 'ff4f8cd985d7ebae66fda504efd1600f544af81f2eac8aecbf736ad9d9946b60',
      },
      sourceCredentialRowRef: 'credential-row-9',
      sourceModelRowRef: 'models-127',
      candidateId: 'slot',
      modelAlias: 'mistral-text',
      upstreamModelId: 'ministral-8b-latest',
      transportProviderId: 'mistral',
      finalProviderId: 'mistral',
      credentialRef: 'secret:synthetic',
      endpoint: { origin: 'https://api.mistral.ai', path: '/v1/chat/completions' },
      auth: { scheme: 'bearer' },
      capability: 'nonstream-text-v1',
      maxInputBytes: 2048,
      maxWireBytes: 4096,
      maxResponseBytes: 8192,
      maxMessages: 4,
      maxOutputTokens: 32,
      deadlineMs: 1000,
    },
    attempt: {
      admissionId: 'admission',
      requestId: 'request',
      routeVersion: 'route-v1',
      principalId: 'user',
      proxyCredentialId: 'token',
      reservationId: 'reservation',
      reservationOwner: { principalId: 'user', credentialId: 'token' },
      fencingToken: 'owner-token-v1',
      attemptId: 'attempt',
      intentId: 'intent',
      candidateId: 'slot',
      modelAlias: 'mistral-text',
      upstreamModelId: 'ministral-8b-latest',
      transportProviderId: 'mistral',
      finalProviderId: 'mistral',
      credentialRef: 'secret:synthetic',
    },
    requestDigest: digestEndpointRequest(request),
    requestBinding: `hmac-sha256/v1/server-key_1/${'c'.repeat(64)}`,
    expiresAtMs: 5000,
    liability: {
      currency: 'USD',
      ceiling: '0.0125',
      attestationId: 'synthetic-attestation',
      validUntilMs: 5000,
      maxInputBytes: 2048,
      maxWireBytes: 4096,
      maxMessages: 4,
      maxOutputTokens: 32,
    },
  };
  return { ...unsigned, digest: digestEndpointRecord(unsigned) };
}
