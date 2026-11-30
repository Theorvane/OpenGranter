/** Local visual QA only. Synthetic responses supply no session or production authority.
 * Run: node --experimental-strip-types test/owned-configuration-browser-fixture.ts
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function startOwnedConfigurationPreview() {
  const javascript = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { mountOwnedConfigurationPanel } from './src/management/owned-configuration-panel.ts';
        const mode = new URL(location.href).searchParams.get('mode');
        let publication = { revision: 2, generation: 7 };
        const configuration = {
          schemaVersion: 1,
          providers: [
            { id:'openai', kind:'openai', origin:'https://api.openai.com', credentialRef:'fixture-reference-not-for-display' },
            { id:'router', kind:'openrouter', origin:'https://openrouter.ai', credentialRef:'fixture-reference-not-for-display' }
          ],
          routes:[{id:'owned-chat',alias:'chat',strategy:'administrator-priority',
            candidates:[
              {id:'direct',transportProviderId:'openai',providerId:'openai',upstreamModelId:'fixture-model',providerSlug:null,priority:0},
              {id:'router-final',transportProviderId:'router',providerId:'final-provider',upstreamModelId:'vendor/fixture-model',providerSlug:'vendor',priority:10}
            ], research:{enabled:false,environment:'research',sharePrompt:false}}]
        };
        mountOwnedConfigurationPanel(document.getElementById('app'), async (path, init) => {
          if (mode === 'denied') return new Response(null,{status:403});
          if (mode === 'revoked') return new Response(null,{status:401});
          if (mode === 'unavailable') return new Response(null,{status:503});
          const input = JSON.parse(init.body);
          if (path.endsWith('/publish')) {
            if (mode === 'conflict') return new Response(null,{status:409});
            publication = {revision:input.revision,generation:publication.generation+1};
            return Response.json(publication);
          }
          if (input.revision === null) return Response.json({publication});
          return Response.json({publication,configuration,provenance:{routeId:'legacy-chat',version:'v1',kind:'managed',policyVersions:[]}});
        });
      `,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
  });
  const source = javascript.outputFiles[0]?.text;
  if (!source) throw new Error('Preview build failed');
  const server = createServer((request, response) => {
    response.setHeader('cache-control', 'no-store');
    if (request.url === '/app.js') {
      response.setHeader('content-type', 'application/javascript');
      response.end(source);
    } else {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Owned configuration fixture</title></head><body><h1>Local fixture preview</h1><p>Synthetic data only. This preview does not authenticate or change production configuration.</p><main id="app"></main><script type="module" src="/app.js"></script></body></html>',
      );
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Preview unavailable');
  return { server, url: `http://127.0.0.1:${address.port}` };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const preview = await startOwnedConfigurationPreview();
  process.stdout.write(`${preview.url}\n`);
}
