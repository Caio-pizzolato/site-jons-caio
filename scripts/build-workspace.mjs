import { build } from 'esbuild';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const libraryDir = dirname(require.resolve('typescript'));
const libraries = {};
for (const name of await readdir(libraryDir)) {
  if (/^lib\.(?:es[\w.]*|decorators[\w.]*)\.d\.ts$/.test(name)) {
    libraries['/'+name] = await readFile(join(libraryDir,name),'utf8');
  }
}

await build({
  entryPoints:['src/workspace-worker.js'],
  outfile:'public/editor-assets/workspace-worker.js',
  bundle:true,
  minify:true,
  platform:'browser',
  format:'iife',
  define:{__WORKSPACE_LIBS__:JSON.stringify(libraries)},
  loader:{'.wasm':'binary'},
  external:['node:crypto','node:fs','node:path','fs','path','crypto']
});
