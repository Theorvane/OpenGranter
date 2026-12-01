/** Offline proposal only: no registration, secret resolution, transport or activation. */
export const gemini35OfflineCandidate = Object.freeze({
  contractVersion: 'gemini35-text-offline-v1',
  candidateId: 'item362-gemini-3.5-flash-lite',
  modelId: 'gemini-3.5-flash-lite',
  origin: 'https://generativelanguage.googleapis.com',
  active: false,
  importedSourceModel: false,
  retrievedOn: '2026-12-01',
});

function invalid(): never {
  throw new Error('Invalid offline Gemini 3.5 request');
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

/** Produce synthetic native payloads for review; never an authorization or token-count attestation. */
export function previewGemini35Text(input: unknown) {
  const request = record(input);
  if (
    Object.keys(request).some(
      (key) => !['model', 'messages', 'max_output_tokens', 'reasoning_effort'].includes(key),
    ) ||
    request.model !== gemini35OfflineCandidate.modelId ||
    !Array.isArray(request.messages) ||
    request.messages.length === 0 ||
    request.messages.length > 4 ||
    typeof request.max_output_tokens !== 'number' ||
    !Number.isSafeInteger(request.max_output_tokens) ||
    request.max_output_tokens < 1 ||
    request.max_output_tokens > 128
  )
    invalid();
  const level = request.reasoning_effort === undefined ? 'minimal' : request.reasoning_effort;
  if (typeof level !== 'string' || !['minimal', 'low', 'medium', 'high'].includes(level)) invalid();
  const system: string[] = [];
  const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
  let bytes = 0;
  for (const value of request.messages) {
    const message = record(value);
    if (
      Object.keys(message).some((key) => key !== 'role' && key !== 'content') ||
      typeof message.role !== 'string' ||
      !['system', 'user', 'assistant'].includes(message.role) ||
      typeof message.content !== 'string' ||
      message.content.trim().length === 0
    )
      invalid();
    bytes += Buffer.byteLength(message.content, 'utf8');
    if (bytes > 2048) invalid();
    if (message.role === 'system') {
      if (contents.length !== 0) invalid();
      system.push(message.content);
    } else {
      contents.push({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      });
    }
  }
  if (contents.length === 0 || contents.at(-1)?.role !== 'user') invalid();
  return {
    url: `${gemini35OfflineCandidate.origin}/v1beta/models/${gemini35OfflineCandidate.modelId}:generateContent`,
    body: {
      ...(system.length ? { systemInstruction: { parts: [{ text: system.join('\n') }] } } : {}),
      contents,
      generationConfig: {
        maxOutputTokens: request.max_output_tokens,
        thinkingConfig: { thinkingLevel: level.toUpperCase() },
      },
    },
  };
}
