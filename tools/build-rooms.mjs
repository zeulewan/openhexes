import { build } from 'esbuild';
import { resolve } from 'node:path';

// A single ES module for the Cloudflare Worker upload API and workerd tests.
// Send translation keys to each device. Do not bundle the UI or dictionaries.
export async function bundleRooms() {
  const result = await build({
    absWorkingDir:resolve(import.meta.dirname, '..'),
    entryPoints:['server/rooms.mjs'], format:'esm', platform:'neutral', target:'es2022',
    bundle:true, minify:true, write:false, external:['cloudflare:workers'],
    plugins:[{
      name:'message-keys',
      setup(builder) {
        builder.onLoad({filter:/\/js\/i18n\.js$/}, () => ({
          contents:`export const tk = key => key;
            export const t = (key, params) => key?.replace(/\\{(\\w+)\\}/g, (m,k) => params?.[k] ?? m) ?? '';
            export const tx = message => typeof message === 'string' ? message : t(message.t,message.p);`,
        }));
      },
    }],
  });
  return result.outputFiles[0].text;
}

if (import.meta.filename === process.argv[1]) process.stdout.write(await bundleRooms());
