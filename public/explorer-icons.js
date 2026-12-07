import { iconNode } from './icons.js';

const languageGroups = [
  ['js mjs cjs jsx','JS','amber'],['ts tsx mts cts','TS','sky'],['py pyw ipynb','Py','teal'],
  ['java','JV','coral'],['c h','C','sky'],['cc cpp cxx hpp','C+','violet'],
  ['cs','C#','violet'],['rb','Rb','coral'],['go','Go','sky'],['rs','Rs','coral'],
  ['php','PHP','violet'],['kt kts','Kt','violet'],['swift','Sw','coral'],
  ['sh bash zsh fish ps1 bat cmd','terminal','teal'],['sql sqlite db','layers','pink'],
  ['html htm vue svelte xml svg','code-xml','coral'],['css scss sass less','braces','sky'],
  ['json jsonc yaml yml toml ini cfg conf','file-json','amber'],
  ['png jpeg jpg gif webp avif bmp ico','file-image','pink'],
  ['wav mp3 ogg flac','file-audio','teal'],['mp4 webm mov','file-video','pink'],
  ['zip gz bz2 xz tar 7z rar jar','file-archive','amber'],['lock','file-lock','muted'],
  ['diff patch','file-diff','coral'],['csv tsv xlsx','file-spreadsheet','teal'],
  ['md mdx rst','book-open','sky'],['txt log pdf doc docx','file-text','muted']
];
const overrides = {
  'readme.md':['book-open','sky'],'package.json':['file-json','teal'],
  'package-lock.json':['file-lock','muted'],'dockerfile':['settings','sky'],
  'makefile':['settings','amber'],'.gitignore':['git-branch','coral'],
  '.gitattributes':['git-branch','coral'],'.env':['file-lock','amber'],
  '.env.example':['file-lock','amber'],'license':['file-text','amber']
};

function wrap(tone) {
  const span = document.createElement('span');
  span.className = 'explorer-glyph';
  span.dataset.tone = tone;
  span.setAttribute('aria-hidden','true');
  return span;
}

export function fileGlyph(name) {
  const label = name.toLowerCase();
  const extension = label.includes('.') ? label.split('.').at(-1) : '';
  const group = languageGroups.find(([extensions]) => extensions.split(' ').includes(extension));
  const [symbol,tone] = Object.hasOwn(overrides,label) ? overrides[label] : group?.slice(1) || ['file','muted'];
  const span = wrap(tone);
  if (/^[A-Z][A-Za-z+#]{0,2}$/.test(symbol)) {
    span.classList.add('explorer-badge');
    span.textContent = symbol;
  } else span.append(iconNode(symbol));
  return span;
}

export function folderGlyph(name, expandable = false) {
  const label = name.toLowerCase();
  const tone = /^(src|source|lib|app|components)$/.test(label) ? 'sky' :
    /^(test|tests|spec|__tests__|public)$/.test(label) ? 'teal' :
    /^(assets|images|styles|docs|examples)$/.test(label) ? 'coral' : 'violet';
  const span = wrap(tone);
  const closed = iconNode('folder');
  span.append(closed);
  if (expandable) {
    const opened = iconNode('folder-open');
    opened.classList.add('explorer-folder-open');
    span.append(opened);
  }
  return span;
}
