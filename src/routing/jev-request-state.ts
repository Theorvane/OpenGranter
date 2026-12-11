export const DEFAULT_MAX_JEV_MESSAGES = 8;
export const DEFAULT_MAX_JEV_MESSAGE_CHARS = 2000;
export const DEFAULT_MAX_JEV_TOTAL_CHARS = 8000;

export interface JevRequestMessage {
  readonly role: string;
  readonly text: string;
}

export interface JevRequestSignals {
  readonly hasTools: boolean;
  readonly hasImage: boolean;
  readonly messageCount: number;
  readonly estimatedContextTokens: number;
  readonly isToolContinuation: boolean;
  readonly requestedMaxOutput?: number;
}

export interface JevRequestState {
  readonly signals: JevRequestSignals;
  readonly messages?: readonly JevRequestMessage[];
}

interface JevMessageLike {
  readonly role: string;
  readonly content?: unknown;
  readonly tool_call_id?: unknown;
  readonly tool_calls?: readonly {
    readonly id?: unknown;
    readonly type?: unknown;
    readonly function?: { readonly name?: unknown; readonly arguments?: unknown };
  }[];
}

export interface JevChatRequestLike {
  readonly messages: readonly JevMessageLike[];
  readonly tools?: readonly unknown[];
  readonly tool_choice?: unknown;
  readonly parallel_tool_calls?: unknown;
  readonly max_tokens?: number;
  readonly max_completion_tokens?: number;
}

const HARNESS_NOISE_PATTERNS: readonly RegExp[] = [
  /<system[-_]reminder>[\s\S]*?<\/system[-_]reminder>/giu,
  /<current_datetime>[\s\S]*?<\/current_datetime>/giu,
  /<environment_context>[\s\S]*?<\/environment_context>/giu,
];

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gu,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/gu,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/gu,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/giu,
];

const SECRET_ASSIGNMENT_PATTERN =
  /\b([\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie|(?:private|access|signing|encryption|deploy|ssh)[_-]?key)[\w.-]*)(["']?\s*[=:]\s*["']?)(?!(?:string|number|boolean|null|undefined|true|false|any|object)\b)[^\s"',;}]{3,}/giu;

const URL_CREDENTIAL_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+):[^\s@/]+@/giu;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Remove client harness wrappers and redact credentials/tokens before sending text to Jev. */
export function redactJevText(text: string): string {
  let cleaned = text;
  for (const pattern of HARNESS_NOISE_PATTERNS) cleaned = cleaned.replace(pattern, '');
  for (const pattern of SECRET_PATTERNS) cleaned = cleaned.replace(pattern, '[redacted]');
  cleaned = cleaned
    .replace(SECRET_ASSIGNMENT_PATTERN, '$1$2[redacted]')
    .replace(URL_CREDENTIAL_PATTERN, '$1:[redacted]@');
  return cleaned.trim();
}

function contentHasImage(content: unknown): boolean {
  if (!Array.isArray(content)) return false;
  return content.some(
    (part) => isRecord(part) && (part.type === 'image_url' || part.type === 'input_image'),
  );
}

function contentHasToolResult(content: unknown): boolean {
  if (!Array.isArray(content)) return false;
  return content.some((part) => isRecord(part) && part.type === 'tool_result');
}

function extractMessageText(message: JevMessageLike): string {
  const { content } = message;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (!isRecord(part)) continue;
      if ((part.type === 'text' || part.type === 'input_text') && typeof part.text === 'string') {
        parts.push(part.text);
      } else if (part.type === 'image_url' || part.type === 'input_image') {
        parts.push('[image]');
      }
    }
    return parts.join(' ').trim();
  }
  if (
    message.role === 'assistant' &&
    Array.isArray(message.tool_calls) &&
    message.tool_calls.length > 0
  ) {
    const names = message.tool_calls
      .map((call) => (typeof call.function?.name === 'string' ? call.function.name : ''))
      .filter(Boolean);
    return names.length > 0 ? `[tool_calls: ${names.join(', ')}]` : '[tool_calls]';
  }
  return '';
}

/** Detect multi-step tool-result continuations so routing avoids mid-turn model flips. */
export function isToolContinuationRequest(request: JevChatRequestLike): boolean {
  const last = request.messages.at(-1);
  if (!last) return false;
  if (last.role === 'tool') return true;
  return last.role === 'user' && contentHasToolResult(last.content);
}

/** Build a bounded, sanitized, non-credential state object for Jev Choice routing. */
export function buildJevRequestState(input: {
  readonly request: JevChatRequestLike;
  readonly sharePrompt: boolean;
  readonly maxMessages?: number;
  readonly maxCharsPerMessage?: number;
  readonly maxTotalChars?: number;
}): JevRequestState {
  const { request, sharePrompt } = input;
  const maxMessages = input.maxMessages ?? DEFAULT_MAX_JEV_MESSAGES;
  const maxCharsPerMessage = input.maxCharsPerMessage ?? DEFAULT_MAX_JEV_MESSAGE_CHARS;
  const maxTotalChars = input.maxTotalChars ?? DEFAULT_MAX_JEV_TOTAL_CHARS;

  let rawChars = 0;
  let hasImage = false;
  for (const message of request.messages) {
    if (contentHasImage(message.content)) hasImage = true;
    rawChars += extractMessageText(message).length;
  }

  const hasTools =
    (Array.isArray(request.tools) && request.tools.length > 0) ||
    request.tool_choice !== undefined ||
    request.parallel_tool_calls !== undefined ||
    request.messages.some(
      (message) =>
        message.role === 'tool' ||
        (Array.isArray(message.tool_calls) && message.tool_calls.length > 0),
    );

  const outputLimit = request.max_completion_tokens ?? request.max_tokens;
  const requestedMaxOutput =
    typeof outputLimit === 'number' && Number.isSafeInteger(outputLimit) && outputLimit > 0
      ? outputLimit
      : undefined;

  const signals: JevRequestSignals = Object.freeze({
    hasTools,
    hasImage,
    messageCount: request.messages.length,
    estimatedContextTokens: Math.ceil(rawChars / 4),
    isToolContinuation: isToolContinuationRequest(request),
    ...(requestedMaxOutput === undefined ? {} : { requestedMaxOutput }),
  });

  if (!sharePrompt) return Object.freeze({ signals });

  const recent = request.messages.slice(-Math.max(1, maxMessages));
  const boundedReversed: JevRequestMessage[] = [];
  let remaining = Math.max(1, maxTotalChars);
  for (let i = recent.length - 1; i >= 0 && remaining > 0; i--) {
    const message = recent[i];
    if (!message) continue;
    const redacted = redactJevText(extractMessageText(message));
    const perMessageCap = Math.min(Math.max(1, maxCharsPerMessage), remaining);
    const text = redacted.slice(0, perMessageCap);
    remaining -= text.length;
    boundedReversed.push(Object.freeze({ role: String(message.role), text }));
  }
  boundedReversed.reverse();

  return Object.freeze({
    signals,
    messages: Object.freeze(boundedReversed),
  });
}
