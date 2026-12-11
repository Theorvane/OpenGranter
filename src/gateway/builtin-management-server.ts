import { createServer, type Server } from 'node:http';
import { managementOrigin } from './builtin-management-http.ts';

const paths = new Set([
  '/management',
  '/management.js',
  '/management.css',
  '/management/auth/bootstrap',
  '/management/auth/login',
  '/management/auth/logout',
  '/management/auth/session',
  '/management/auth/signup',
  '/management/v1/me',
  '/management/v1/models',
]);

/** Separate bounded buffered socket bridge; legacy streaming adapter remains unchanged. */
export function createBuiltinManagementServer(
  originInput: string,
  handle: (request: Request) => Promise<Response>,
  canCommit: (response: Response) => boolean,
): Server {
  if (typeof canCommit !== 'function') throw new Error('Private management commit guard required');
  const origin = managementOrigin(originInput),
    host = new URL(origin).host;
  let pending = 0;
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 10000 },
    async (incoming, outgoing) => {
      let counted = false;
      const abort = new AbortController();
      const cancel = () => abort.abort();
      outgoing.once('close', cancel);
      const deadline = setTimeout(() => {
        cancel();
        incoming.destroy();
      }, 10000);
      try {
        const counts = new Map<string, number>();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
          const name = incoming.rawHeaders[index]?.toLowerCase() ?? '';
          counts.set(name, (counts.get(name) ?? 0) + 1);
        }
        const path = incoming.url ?? '';
        const length = incoming.headers['content-length'];
        const mutation = incoming.method === 'POST';
        if (
          pending >= 64 ||
          !paths.has(path) ||
          !['GET', 'POST'].includes(incoming.method ?? '') ||
          incoming.headers.host !== host ||
          [...counts.values()].some((count) => count !== 1) ||
          incoming.headers['transfer-encoding'] !== undefined ||
          incoming.headers.authorization !== undefined ||
          (mutation
            ? typeof length !== 'string' ||
              !/^[1-9][0-9]{0,3}$/u.test(length) ||
              Number(length) > 4096
            : length !== undefined && length !== '0')
        ) {
          outgoing.shouldKeepAlive = false;
          outgoing.writeHead(403, {
            'cache-control': 'no-store',
            'content-type': 'application/json',
            'x-content-type-options': 'nosniff',
          });
          outgoing.end('{"error":"forbidden"}');
          return;
        }
        pending++;
        counted = true;
        const chunks: Buffer[] = [];
        let size = 0;
        if (mutation) {
          for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
            const bytes = Buffer.from(chunk as Uint8Array);
            size += bytes.length;
            if (size > 4096) throw new Error();
            chunks.push(bytes);
          }
          if (size !== Number(length)) throw new Error();
        }
        const headers = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
          const name = incoming.rawHeaders[index],
            value = incoming.rawHeaders[index + 1];
          if (name && value !== undefined) headers.append(name, value);
        }
        const result = await handle(
          new Request(`${origin}${path}`, {
            method: incoming.method ?? 'GET',
            headers,
            signal: abort.signal,
            ...(mutation ? { body: Buffer.concat(chunks) } : {}),
          }),
        );
        // Every supported response is deliberately small, non-streaming and private.
        const body = await result.text();
        if (abort.signal.aborted || Buffer.byteLength(body) > 1024 * 1024 || !canCommit(result))
          throw new Error();
        outgoing.statusCode = result.status;
        result.headers.forEach((value, name) => {
          outgoing.setHeader(name, value);
        });
        outgoing.setHeader('cache-control', 'no-store');
        outgoing.setHeader('x-content-type-options', 'nosniff');
        outgoing.end(body);
      } catch {
        if (!outgoing.destroyed && !outgoing.headersSent) {
          for (const name of outgoing.getHeaderNames()) outgoing.removeHeader(name);
          outgoing.shouldKeepAlive = false;
          outgoing.writeHead(503, {
            'cache-control': 'no-store',
            'content-type': 'application/json',
            'x-content-type-options': 'nosniff',
          });
          outgoing.end('{"error":"unavailable"}');
        } else outgoing.destroy();
      } finally {
        clearTimeout(deadline);
        outgoing.removeListener('close', cancel);
        if (counted) pending--;
      }
    },
  );
  server.maxConnections = 64;
  server.maxHeadersCount = 64;
  server.keepAliveTimeout = 1000;
  return server;
}
