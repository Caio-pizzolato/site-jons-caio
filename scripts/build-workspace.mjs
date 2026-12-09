import { build } from 'esbuild';
import { copyFile, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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

const nativeRoot = 'public/editor-assets/native';
await build({
  entryPoints:['src/call-media.js'],outfile:'public/editor-assets/call-media.js',
  bundle:true,minify:true,platform:'browser',format:'esm'
});
const fontRoot = 'node_modules/@fontsource/jetbrains-mono';
await copyFile(fontRoot+'/files/jetbrains-mono-latin-400-normal.woff2','public/editor-assets/jetbrains-mono.woff2');
await copyFile(fontRoot+'/LICENSE','public/editor-assets/jetbrains-mono-license.txt');
const ruffRoot = 'public/editor-assets/ruff';
await mkdir(ruffRoot,{recursive:true});
for (const name of ['ruff_wasm.js','ruff_wasm_bg.wasm','LICENSE']) {
  await copyFile('node_modules/@astral-sh/ruff-wasm-web/'+name,ruffRoot+'/'+name);
}
const editorLibraries = {...libraries};
for (const name of await readdir(libraryDir)) {
  if (/^lib\.(?:dom|webworker|scripthost)[\w.]*\.d\.ts$/.test(name)) {
    editorLibraries['/'+name] = await readFile(join(libraryDir,name),'utf8');
  }
}
await build({
  entryPoints:['src/language-worker.js'],
  outfile:'public/editor-assets/language-worker.js',
  bundle:true,minify:true,platform:'browser',format:'iife',
  define:{__WORKSPACE_LIBS__:JSON.stringify(editorLibraries)}
});

await mkdir(nativeRoot+'/cpp',{recursive:true});
const cppRoot = 'node_modules/browsercc';
for (const name of ['index.js','clang.js','lld.js','clang.wasm','lld.wasm','sysroot.tar']) {
  await copyFile(cppRoot+'/dist/'+name,nativeRoot+'/cpp/'+name);
}
await copyFile(cppRoot+'/LICENSE',nativeRoot+'/cpp/LICENSE');
const javaRoot = 'node_modules/@project516/java-web';
await mkdir(nativeRoot+'/java',{recursive:true});
for (const name of ['java-web-worker.js','boot.pack']) {
  await copyFile(javaRoot+'/dist/'+name,nativeRoot+'/java/'+name);
}
await cp(javaRoot+'/dist/jdk',nativeRoot+'/java/jdk',{recursive:true});
await copyFile(javaRoot+'/LICENSE',nativeRoot+'/java/LICENSE');
await writeFile(nativeRoot+'/java/SOURCE.txt',
  'java-web 0.1.3 (AGPL-3.0) and OpenJDK 25 class libraries.\n'+
  'Corresponding source and build instructions:\n'+
  'https://github.com/Project516/java-web/tree/b875737a0100280959461560296c0467c28d5921\n'+
  'OpenJDK notices are in jdk/legal/.\n');
await writeFile(nativeRoot+'/cpp/SOURCE.txt',
  'browsercc 0.1.1 with LLVM/Clang and WASI libraries.\n'+
  'Sources and toolchain build instructions:\n'+
  'https://github.com/BertalanD/browsercc/tree/86168bacf0fe7c662e3e65a2e3006ceb159cd0dc\n');
await build({
  entryPoints:['src/native-workspace-worker.js'],
  outfile:'public/editor-assets/native-workspace-worker.js',
  bundle:true,
  minify:true,
  platform:'browser',
  format:'iife'
});

await build({
  entryPoints:['src/book-markdown.js'],
  outfile:'public/editor-assets/book-markdown.js',
  bundle:true,
  minify:true,
  platform:'browser',
  format:'esm'
});
