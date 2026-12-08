import { copyFile, cp, mkdir } from 'node:fs/promises';

const source = 'node_modules/pdfjs-dist';
const target = 'public/editor-assets/pdf';
await mkdir(target,{recursive:true});
await Promise.all([
  ...['pdf.min.mjs','pdf.worker.min.mjs'].map(name => copyFile(source+'/legacy/build/'+name,target+'/'+name)),
  copyFile(source+'/LICENSE',target+'/LICENSE'),
  ...['cmaps','standard_fonts','wasm','iccs'].map(name => cp(source+'/'+name,target+'/'+name,{recursive:true}))
]);
