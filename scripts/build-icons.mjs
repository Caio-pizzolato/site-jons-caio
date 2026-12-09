import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const names = `
arrow-down arrow-left arrow-right arrow-up book book-open bookmark braces calendar-days check
chevron-down chevron-right circle-help clipboard-list clipboard-paste code-xml coffee command
copy download ellipsis external-link eye file file-archive file-audio file-code file-diff file-image
file-json file-lock file-plus file-spreadsheet file-text file-video folder folder-code folder-open
folder-plus gamepad-2 git-branch highlighter house image images layers library list-checks list-minus
message-circle notebook-pen panel-left paperclip pencil play plus presentation redo-2 save search send
settings sliders-horizontal square square-check terminal timer trash-2 undo-2 upload users x
headphones maximize mic mic-off monitor-up phone-call phone-off volume-2 volume-x
`.trim().split(/\s+/);

const root = 'node_modules/lucide-static';
const paths = Object.fromEntries(await Promise.all(names.map(async name => {
  const source = await readFile(root+'/icons/'+name+'.svg','utf8');
  const body = source.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/)?.[1].trim();
  if (!body) throw Error('Invalid icon: '+name);
  return [name,body.replace(/\s+</g,'<')];
})));
const output = 'public/editor-assets';
await mkdir(output,{recursive:true});
await writeFile(output+'/icon-paths.js','/* Lucide (ISC). See lucide-license.txt. */\nexport const paths = '+JSON.stringify(paths)+';\n');
await copyFile(root+'/LICENSE',output+'/lucide-license.txt');
