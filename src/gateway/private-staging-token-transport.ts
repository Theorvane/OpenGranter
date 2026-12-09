import { request as nativeRequest } from 'node:https';
import type { HttpsRequestPort } from '../providers/public-endpoint-network.ts';
import type { PrivateStagingBffPorts } from './private-staging-bff.ts';

/** One exact isolated issuer POST; normal CA/SNI validation, no DNS/proxy/redirect fallback. */
export function createPrivateStagingTokenTransport(
  request: HttpsRequestPort = nativeRequest,
): PrivateStagingBffPorts['tokenRequest'] {
  return async (url, init) => {
    const fail = () => new Error('Private staging token exchange unavailable');
    const endpoint =
      'https://og-issuer.handgarden.kr/realms/opengranter-staging-932/protocol/openid-connect/token';
    const headers = new Headers(init.headers);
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
      !/^Basic [A-Za-z0-9+/]+=*$/u.test(headers.get('authorization') ?? '') ||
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
        outgoing = request(
          {
            protocol: 'https:',
            hostname: 'og-issuer.handgarden.kr',
            servername: 'og-issuer.handgarden.kr',
            port: 443,
            path: '/realms/opengranter-staging-932/protocol/openid-connect/token',
            method: 'POST',
            localAddress: '172.29.49.5',
            rejectUnauthorized: true,
            agent: false,
            lookup: (_hostname, options, callback) => {
              if (options.all) callback(null, [{ address: '172.29.49.4', family: 4 }]);
              else callback(null, '172.29.49.4', 4);
            },
            headers: {
              host: 'og-issuer.handgarden.kr',
              authorization: headers.get('authorization')!,
              'content-type': 'application/x-www-form-urlencoded',
              accept: 'application/json',
              'content-length': Buffer.byteLength(body),
            },
          },
          (response) => {
            incoming = response;
            response.on('error', abort);
            if (
              signal.aborted ||
              response.statusCode !== 200 ||
              response.headers['content-encoding'] ||
              !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(
                String(response.headers['content-type'] ?? ''),
              )
            )
              return abort();
            const chunks: Buffer[] = [];
            let count = 0;
            response.on('data', (chunk: unknown) => {
              if (settled) return;
              if (!Buffer.isBuffer(chunk) || count + chunk.length > 65536) return abort();
              count += chunk.length;
              chunks.push(chunk);
            });
            response.once('end', () => {
              if (settled) return;
              settled = true;
              signal.removeEventListener('abort', abort);
              resolve(
                new Response(Buffer.concat(chunks), {
                  status: 200,
                  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
                }),
              );
            });
          },
        );
        outgoing.once('error', abort);
        outgoing.end(body);
        if (signal.aborted) abort();
      } catch {
        abort();
      }
    });
  };
}
