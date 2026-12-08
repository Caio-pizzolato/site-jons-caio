import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { sql } from '@codemirror/lang-sql';
import { markdown } from '@codemirror/lang-markdown';

const c = cpp().language.parser;
const parsers = {py:python().language.parser,java:java().language.parser,c,cpp:c,cc:c,cxx:c,h:c,hpp:c,
  sql:sql().language.parser,md:markdown().language.parser};
const family = extension => parsers[extension];
const cache = new Map();
const extensionOf = file => file.split('.').at(-1).toLowerCase();
const starts = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const wordPattern = /[\p{L}\p{N}_$]/u;
const sqlKeywords = 'SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER GROUP BY HAVING ORDER LIMIT OFFSET INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE VIEW INDEX DROP ALTER WITH UNION DISTINCT AND OR NULL NOT AS CASE WHEN THEN ELSE END COUNT SUM AVG MIN MAX'.split(' ');

function sqlDeclarations(source) {
  return [...source.matchAll(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][\w$]*)/gi)].map(match => {
    const from = match.index+match[0].lastIndexOf(match[1]);
    return {name:match[1],from,to:from+match[1].length,detail:match[0],type:'class'};
  });
}
function record(path,source) {
  const prior = cache.get(path);
  if (prior?.source === source) return prior;
  const extension = extensionOf(path);
  const tree = family(extension).parse(source);
  const definitions = extension === 'sql' ? sqlDeclarations(source) : [];
  if (extension !== 'sql' && extension !== 'md') tree.iterate({enter(ref) {
    const node = ref.node;
    const parent = node.parent;
    if (!parent || definitions.length >= 500) return;
    const pythonDefinition = extension === 'py' && (
      /^(FunctionDefinition|ClassDefinition)$/.test(parent.name) && parent.getChild('VariableName')?.from === node.from ||
      /^(AssignStatement|ParamList)$/.test(parent.name) && (parent.name !== 'AssignStatement' || parent.firstChild?.from === node.from)
    ) && node.name === 'VariableName';
    const nativeDefinition = node.name === 'Identifier' && /^(FunctionDeclarator|ParameterDeclaration|InitDeclarator|TypeDefinition)$/.test(parent.name);
    if (!pythonDefinition && !nativeDefinition && node.name !== 'Definition' && node.name !== 'TypeDefinition') return;
    const name = source.slice(node.from,node.to);
    if (!starts.test(name)) return;
    const owner = parent.name === 'FunctionDeclarator' ? parent.parent || parent : parent;
    const tail = owner.getChild('Body') || owner.getChild('Block') || owner.getChild('CompoundStatement') || owner.getChild('ClassBody');
    const lineBreak = source.indexOf('\n',owner.from);
    const end = Math.min(tail?.from ?? owner.to,lineBreak === -1 ? source.length : lineBreak,owner.from+160);
    definitions.push({name,from:node.from,to:node.to,detail:source.slice(owner.from,end).trim(),
      type:/Function|Method/.test(parent.name) ? 'function' : /Class|Type|Interface/.test(parent.name) ? 'class' : 'variable'});
  }});
  const file = {source,tree,definitions};
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(path,file);
  return file;
}
function wordAt(source,position) {
  let from = position, to = position;
  while (from > 0 && wordPattern.test(source[from-1])) from--;
  while (to < source.length && wordPattern.test(source[to])) to++;
  return {name:source.slice(from,to),from,to};
}
export function syntaxIssues(path,source) {
  const extension = extensionOf(path);
  if (!family(extension) || extension === 'md') return [];
  const issues = [];
  record(path,source).tree.iterate({enter(node) {
    if (node.type.isError && issues.length < 25) issues.push({
      file:path,start:node.from,length:Math.max(1,node.to-node.from),severity:'error',
      language:extension.toUpperCase(),message:'Confira a sintaxe nesta posição.',
      code:extension === 'py' || extension === 'java' || family(extension) === c ? 'missing-delimiter' : undefined
    });
    if (issues.length >= 25 || (extension !== 'java' && family(extension) !== c)) return;
    const declaration = node.node;
    const isJava = extension === 'java';
    if (node.name !== (isJava ? 'VariableDeclarator' : 'InitDeclarator')) return;
    const name = declaration.firstChild;
    let value = declaration.lastChild;
    if (name?.name !== (isJava ? 'Definition' : 'Identifier') || value === name || value?.from === name.from) return;
    if (isJava && !declaration.getChild('AssignOp')) return;
    if (!isJava && !/^\s*=\s*$/.test(source.slice(name.to,value.from))) return;
    while (value?.name === 'ParenthesizedExpression') value = value.firstChild?.nextSibling;
    if (value?.name !== 'Identifier' || source.slice(name.from,name.to) !== source.slice(value.from,value.to)) return;
    const identifier = source.slice(name.from,name.to);
    issues.push({file:path,start:value.from,length:value.to-value.from,
      severity:isJava ? 'error' : 'warning',language:isJava ? 'Java' : 'C/C++',
      message:'“'+identifier+'” referencia a própria variável na inicialização. Use um valor inicial ou outra variável.'});
  }});
  return issues;
}
export function syntaxIntelligence(action,path,source,position,files) {
  const extension = extensionOf(path);
  if (!family(extension)) return null;
  if (action === 'diagnostics') {
    if (extension !== 'md' || files.size < 2) return syntaxIssues(path,source);
    const issues = [];
    const base = 'file://'+path.split('/').map(encodeURIComponent).join('/');
    record(path,source).tree.iterate({enter(node) {
      if (node.name !== 'URL' || node.node.parent?.name !== 'Link' || issues.length >= 30) return;
      const destination = source.slice(node.from,node.to).replace(/^<|>$/g,'');
      if (!/^(?:\.\.?\/)?[^:#\s]+\.md(?:#.*)?$/i.test(destination)) return;
      try {
        const resolved = decodeURIComponent(new URL(destination,base).pathname);
        if (!files.has(resolved)) issues.push({start:node.from,length:node.to-node.from,
          severity:'warning',language:'Markdown',message:'Arquivo Markdown não encontrado no projeto.'});
      } catch {}
    }});
    return issues;
  }
  if (action === 'fix') {
    const mark = extension === 'py' ? ':' : extension === 'java' || family(extension) === c ? ';' : '';
    if (!mark) return [];
    const tree = family(extension);
    const errors = candidate => {
      let count = 0;
      tree.parse(candidate).iterate({enter(node) { if (node.type.isError) count++; }});
      return count;
    };
    const baseline = errors(source);
    if (!baseline) return [];
    const thisLine = source.lastIndexOf('\n',Math.max(0,position-1));
    const eol = source.indexOf('\n',position);
    const endings = [eol === -1 ? source.length : eol,thisLine,position];
    for (const end of new Set(endings)) {
      if (end <= 0 || Math.abs(end-position) > 160) continue;
      const from = source.slice(0,end).replace(/[^\S\n]+$/,'').length;
      if (!from || /[;:{}\n]/.test(source[from-1])) continue;
      if (errors(source.slice(0,from)+mark+source.slice(from)) >= baseline) continue;
      return [{title:mark === ':' ? 'Inserir dois-pontos' : 'Inserir ponto e vírgula',edits:[{from,to:from,insert:mark}]}];
    }
    return [];
  }
  if (extension === 'md') {
    if (action === 'complete') {
      const prefix = source.slice(Math.max(0,position-220),position).match(/\]\(((?:\.\/|\.\.\/)?[^()\s]*)$/)?.[1];
      if (prefix === undefined) return [];
      const folder = path.split('/').slice(1,-1);
      return [...files.keys()].filter(filename => filename !== path).slice(0,100).map(filename => {
        const destination = filename.slice(1).split('/');
        let shared = 0;
        while (shared < folder.length && folder[shared] === destination[shared]) shared++;
        const label = (shared < folder.length ? '../'.repeat(folder.length-shared) : './')+destination.slice(shared).map(encodeURIComponent).join('/');
        return {label,insert:label,range:{from:position-prefix.length,to:position},type:'namespace'};
      });
    }
    if (action !== 'definition') return [];
    let node = record(path,source).tree.resolveInner(position,-1);
    if (node.name !== 'URL' && node.parent?.name === 'Link') node = node.parent.getChild('URL') || node;
    if (node.name !== 'URL') return [];
    try {
      const base = 'file://'+path.split('/').map(encodeURIComponent).join('/');
      const target = new URL(source.slice(node.from,node.to).replace(/^<|>$/g,''),base);
      const filename = decodeURIComponent(target.pathname);
      return target.protocol === 'file:' && !target.host && (filename === path || files.has(filename))
        ? [{path:filename.slice(1),from:0,to:0}] : [];
    } catch { return []; }
  }
  const word = wordAt(source,position);
  const matching = name => extension === 'sql' ? name.toLowerCase() === word.name.toLowerCase() : name === word.name;
  const candidates = [];
  for (const [filename,value] of files) {
    if (family(extensionOf(filename)) !== family(extension)) continue;
    for (const definition of record(filename,value.source).definitions) candidates.push({...definition,path:filename.slice(1)});
  }
  candidates.sort((a,b) => Number(b.path === path.slice(1))-Number(a.path === path.slice(1)));
  if (action === 'definition' || action === 'hover') {
    if (!word.name) return [];
    const matches = candidates.filter(entry => matching(entry.name));
    if (action === 'definition') return matches;
    return matches.length ? {...word,text:matches[0].detail+'\n'+matches[0].path} : null;
  }
  if (action === 'complete') {
    const options = new Map();
    for (const entry of candidates) {
      if (entry.path === path.slice(1) && entry.from === word.from) continue;
      if (!options.has(entry.name)) options.set(entry.name,{label:entry.name,insert:entry.name,detail:entry.path,type:entry.type});
    }
    if (extension === 'sql') {
      for (const keyword of sqlKeywords) options.set(keyword,{label:keyword,insert:keyword,type:'keyword'});
    }
    return [...options.values()].slice(0,350);
  }
  return [];
}
