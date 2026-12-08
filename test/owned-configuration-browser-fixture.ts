/** Local visual QA only. Synthetic responses supply no session or production authority.
 * Run: node --experimental-strip-types test/owned-configuration-browser-fixture.ts
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createManagementBrowserServer } from '../src/management/browser-http.ts';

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
        if (mode === 'copy-collision') {
          configuration.routes[0].id = 'second';
          configuration.routes[0].alias = 'first';
          configuration.routes.push({...structuredClone(configuration.routes[0]),id:'route-1',alias:'third'});
        }
        mountOwnedConfigurationPanel(document.getElementById('app'), async (path, init) => {
          if (mode === 'denied') return new Response(null,{status:403});
          if (mode === 'revoked') return new Response(null,{status:401});
          if (mode === 'unavailable') return new Response(null,{status:503});
          const input = JSON.parse(init.body);
          if (input.view === 'revisions') {
            if (mode === 'list-loading') return new Promise(() => {});
            if (mode === 'list-denied') return new Response(null,{status:403});
            if (mode === 'list-error') return new Response(null,{status:503});
            if (mode === 'list-empty') return Response.json({revisions:[],nextCursor:null});
            if (input.cursor !== null) {
              if (mode === 'list-stale') return new Response(null,{status:400});
              return Response.json({revisions:[{revision:2,createdAtMs:1000},{revision:1,createdAtMs:0}],nextCursor:null});
            }
            return Response.json({revisions:Array.from({length:20},(_,i)=>({revision:22-i,createdAtMs:1796025000000-i*1000})),nextCursor:'v1:20:3'});
          }
          if (input.view === 'approved-registry') {
            if (mode === 'registration-denied') return new Response(null, {status:403});
            const mappings = configuration.routes.flatMap(route => route.candidates.map(candidate => ({alias:route.alias,transportProviderId:candidate.transportProviderId,providerId:candidate.providerId,upstreamModelId:candidate.upstreamModelId,providerSlug:candidate.providerSlug,verified:true})));
            if (mode === 'copy-collision') mappings.push(...mappings.filter(mapping => mapping.alias === 'first').map(mapping => ({...mapping,alias:'second'})));
            return Response.json({registry:{version:'fixture-v1',providers:configuration.providers,mappings:mode === 'copy-blocked' ? [] : mappings}});
          }
          if (path.endsWith('/create')) {
            if (mode === 'save-unavailable') return new Response(null, {status:503});
            configuration.providers = input.configuration.providers;
            configuration.routes = input.configuration.routes;
            return Response.json({revision:3},{status:201});
          }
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
  const assets = createManagementBrowserServer({
    javascript: source,
    application: async () => new Response(null, { status: 404 }),
  });
  await new Promise<void>((resolve) => assets.listen(0, '127.0.0.1', resolve));
  const assetAddress = assets.address();
  if (!assetAddress || typeof assetAddress === 'string') throw new Error('Assets unavailable');
  const server = createServer(async (request, response) => {
    response.setHeader('cache-control', 'no-store');
    const pathname = new URL(request.url ?? '/', 'http://fixture.local').pathname;
    const path = pathname.startsWith('/management/') ? pathname : '/management/';
    const upstream = await fetch(`http://127.0.0.1:${assetAddress.port}${path}`);
    for (const [key, value] of upstream.headers) response.setHeader(key, value);
    response.statusCode = upstream.status;
    response.end(Buffer.from(await upstream.arrayBuffer()));
  });
  server.on('close', () => assets.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Preview unavailable');
  return { server, url: `http://127.0.0.1:${address.port}` };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const preview = await startOwnedConfigurationPreview();
  process.stdout.write(`${preview.url}\n`);
}
