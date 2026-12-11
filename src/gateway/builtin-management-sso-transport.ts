import { request as nativeRequest, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import type { HttpsRequestPort } from '../providers/public-endpoint-network.ts';

export interface BuiltinManagementSsoTransportTlsOptions {
  readonly ca?: string | Buffer | readonly (string | Buffer)[];
  readonly pinnedAddress?: { readonly address: string; readonly family: 4 | 6 };
  readonly localAddress?: string;
  readonly servername?: string;
  readonly request?: HttpsRequestPort;
}

export type BuiltinManagementSsoTokenRequest = (
  url: string,
  init: RequestInit & { readonly cache: 'no-store' },
) => Promise<Response>;

function validHttpsEndpoint(value: string): URL {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 2048 ||
    /[\s\p{Cc}]/u.test(value)
  )
    throw new Error('Invalid management SSO configuration');
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    value.includes('?') ||
    value.includes('#')
  )
    throw new Error('Invalid management SSO configuration');
  return url;
}

function validCa(ca: unknown): string | Buffer | (string | Buffer)[] | undefined {
  if (ca === undefined) return undefined;
  if (typeof ca === 'string' && ca.length > 0) return ca;
  if (Buffer.isBuffer(ca) && ca.length > 0) return Buffer.from(ca);
  if (
    Array.isArray(ca) &&
    ca.length > 0 &&
    ca.length <= 16 &&
    ca.every(
      (item) =>
        (typeof item === 'string' && item.length > 0) || (Buffer.isBuffer(item) && item.length > 0),
    )
  )
    return ca.map((item) => (Buffer.isBuffer(item) ? Buffer.from(item) : (item as string)));
  throw new Error('Invalid management SSO configuration');
}

/**
 * Bounded HTTPS token exchange transport for one exact validated operator token endpoint.
 * Enforces 10s deadline, <=64 KiB JSON response, no redirects, TLS verification, and optional CA/IP pin.
 */
export function createBuiltinManagementSsoTokenTransport(options: {
  readonly tokenEndpoint: string;
  readonly tls?: BuiltinManagementSsoTransportTlsOptions;
}): BuiltinManagementSsoTokenRequest {
  const endpointUrl = validHttpsEndpoint(options.tokenEndpoint);
  const endpoint = options.tokenEndpoint;
  const tls = options.tls;
  if (tls !== undefined && (!tls || typeof tls !== 'object' || Array.isArray(tls)))
    throw new Error('Invalid management SSO configuration');

  const ca = validCa(tls?.ca);
  const pinned = tls?.pinnedAddress;
  if (pinned !== undefined) {
    if (
      !pinned ||
      typeof pinned !== 'object' ||
      typeof pinned.address !== 'string' ||
      (pinned.family !== 4 && pinned.family !== 6) ||
      isIP(pinned.address) !== pinned.family
    )
      throw new Error('Invalid management SSO configuration');
  }
  const localAddress = tls?.localAddress;
  if (localAddress !== undefined && (typeof localAddress !== 'string' || isIP(localAddress) === 0))
    throw new Error('Invalid management SSO configuration');
  const bareHost =
    endpointUrl.hostname.startsWith('[') && endpointUrl.hostname.endsWith(']')
      ? endpointUrl.hostname.slice(1, -1)
      : endpointUrl.hostname;
  const servername = tls?.servername ?? (isIP(bareHost) === 0 ? endpointUrl.hostname : undefined);
  if (
    servername !== undefined &&
    (typeof servername !== 'string' || servername.length === 0 || /[\s\p{Cc}]/u.test(servername))
  )
    throw new Error('Invalid management SSO configuration');
  const requestPort = tls?.request ?? nativeRequest;
  if (typeof requestPort !== 'function') throw new Error('Invalid management SSO configuration');

  const port = endpointUrl.port ? Number(endpointUrl.port) : 443;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid management SSO configuration');
  const path = endpointUrl.pathname;
  const hostHeader = endpointUrl.host;
  const hostname = bareHost;

  return async (url, init) => {
    const fail = () => new Error('Management SSO token exchange unavailable');
    const headers = new Headers(init.headers);
    const authorization = headers.get('authorization');
    if (
      url !== endpoint ||
      init.method !== 'POST' ||
      init.redirect !== 'error' ||
      init.cache !== 'no-store' ||
      !init.signal ||
      init.signal.aborted ||
      typeof init.body !== 'string' ||
      Buffer.byteLength(init.body) > 32768 ||
      headers.get('content-type') !== 'application/x-www-form-urlencoded' ||
      !authorization ||
      !/^Basic [A-Za-z0-9+/]+=*$/u.test(authorization) ||
      [...headers.keys()].some(
        (name) => !['authorization', 'content-type', 'accept'].includes(name),
      )
    )
      throw fail();

    const body = init.body;
    const signal = AbortSignal.any([init.signal, AbortSignal.timeout(10000)]);
    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      let outgoing: ReturnType<HttpsRequestPort> | undefined;
      let incoming: Parameters<Parameters<HttpsRequestPort>[1]>[0] | undefined;
      const abort = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', abort);
        outgoing?.destroy();
        incoming?.destroy();
        reject(fail());
      };
      signal.addEventListener('abort', abort, { once: true });
      try {
        const requestOptions: RequestOptions = {
          protocol: 'https:',
          hostname,
          ...(servername !== undefined ? { servername } : {}),
          port,
          path,
          method: 'POST',
          rejectUnauthorized: true,
          agent: false,
          ...(ca !== undefined ? { ca } : {}),
          ...(localAddress !== undefined ? { localAddress } : {}),
          ...(pinned !== undefined
            ? {
                lookup: (_host, lookupOptions, callback) => {
                  if (lookupOptions.all)
                    callback(null, [{ address: pinned.address, family: pinned.family }]);
                  else callback(null, pinned.address, pinned.family);
                },
              }
            : {}),
          headers: {
            host: hostHeader,
            authorization,
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
            'content-length': Buffer.byteLength(body),
          },
        };
        outgoing = requestPort(requestOptions, (response) => {
          incoming = response;
          response.on('error', abort);
          if (
            signal.aborted ||
            response.statusCode !== 200 ||
            response.headers.location !== undefined ||
            response.headers['content-encoding'] !== undefined ||
            !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(
              String(response.headers['content-type'] ?? ''),
            )
          ) {
            abort();
            return;
          }
          const chunks: Buffer[] = [];
          let count = 0;
          response.on('data', (chunk: unknown) => {
            if (settled) return;
            if (!Buffer.isBuffer(chunk) || count + chunk.length > 65536) {
              abort();
              return;
            }
            count += chunk.length;
            chunks.push(Buffer.from(chunk));
          });
          response.once('aborted', abort);
          response.once('close', () => {
            if (!settled && !response.complete) abort();
          });
          response.once('end', () => {
            if (settled) return;
            settled = true;
            signal.removeEventListener('abort', abort);
            resolve(
              new Response(Buffer.concat(chunks, count), {
                status: 200,
                headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
              }),
            );
          });
        });
        outgoing.once('error', abort);
        outgoing.end(body);
        if (signal.aborted) abort();
      } catch {
        abort();
      }
    });
  };
}
