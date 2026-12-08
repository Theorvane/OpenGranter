import { z } from 'zod';
import { validAuditPrincipalReference } from '../shared/audit/event-projection.ts';

const principal = z.string().refine(validAuditPrincipalReference);
const version = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._+:/@-]*$/u);
const currency = z.string().regex(/^[A-Z]{3}$/u);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const window = integer.min(1);
const configurationSchema = z.strictObject({
  principalId: principal,
  version,
  currency,
  windowMs: window,
  requestLimit: integer,
  budget: z
    .string()
    .max(256)
    .regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,64})?$/u),
  validUntil: integer,
  blocked: z.boolean(),
});
const contextSchema = z.strictObject({
  principalId: principal,
  version,
  currency,
  windowMs: window,
  now: integer,
});

export type ReservationPolicyConfiguration = Readonly<z.infer<typeof configurationSchema>>;
export type ReservationPolicyConfigurationContext = Readonly<z.infer<typeof contextSchema>>;

export class ReservationPolicyConfigurationUnavailable extends Error {
  constructor() {
    super('Reservation policy configuration unavailable');
    this.name = 'ReservationPolicyConfigurationUnavailable';
  }
}

/** Capture data properties without invoking configuration getters. */
function data(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    throw new ReservationPolicyConfigurationUnavailable();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== 'string') throw new ReservationPolicyConfigurationUnavailable();
    const descriptor = descriptors[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value'))
      throw new ReservationPolicyConfigurationUnavailable();
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}

/** Representation/consistency only: no IAM, admission, provisioning or settlement authority. */
export function parseReservationPolicyConfiguration(
  value: unknown,
  context: unknown,
): ReservationPolicyConfiguration {
  try {
    const configuration = configurationSchema.parse(data(value));
    const expected = contextSchema.parse(data(context));
    if (
      configuration.principalId !== expected.principalId ||
      configuration.version !== expected.version ||
      configuration.currency !== expected.currency ||
      configuration.windowMs !== expected.windowMs ||
      configuration.validUntil <= expected.now
    )
      throw new ReservationPolicyConfigurationUnavailable();
    return Object.freeze(configuration);
  } catch {
    throw new ReservationPolicyConfigurationUnavailable();
  }
}
