import { snippetCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';

const javascript = new Set(['js','mjs','cjs','jsx','ts','tsx','mts','cts']);
const cpp = new Set(['c','h','cpp','cc','cxx','hpp']);
const namePattern = /[\p{L}\p{N}_$]*$/u;
const nameOnly = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const ignored = /Comment|String|CharacterLiteral|RegExp/;
const symbols = new Set(['Identifier','VariableName','VariableDefinition','Definition','TypeName','TypeIdentifier','PropertyName']);
const definitions = new Set(['VariableDefinition','Definition','TypeDefinition']);
const members = {
  console:['log','error','warn','info','debug','table'],
  Math:['abs','ceil','floor','round','max','min','pow','random','sqrt','trunc'],
  JSON:['parse','stringify'],
  Array:['from','isArray','of'],
  Object:['assign','entries','fromEntries','hasOwn','keys','values'],
  Promise:['all','allSettled','any','race','reject','resolve'],
  'System.out':['print','println','printf','flush'],
  'System.err':['print','println','printf','flush'],
  System:['out','err','in','arraycopy','currentTimeMillis','lineSeparator','nanoTime'],
  std:['array','cin','cout','cerr','endl','getline','map','pair','set','sort','string','unique_ptr','unordered_map','vector'],
  math:['ceil','floor','sqrt','sin','cos','pi','e','isclose','pow'],
  os:['environ','getcwd','listdir','path'],
  sys:['argv','exit','stdin','stderr','stdout']
};
const globals = {
  js:['Array','Boolean','console','Date','Error','JSON','Map','Math','Number','Object','Promise','Set','String','Symbol','Uint8Array','undefined'],
  java:['ArrayList','Arrays','Collections','HashMap','HashSet','Integer','List','Map','Math','Objects','Optional','Scanner','Set','String','StringBuilder','System'],
  py:['abs','bool','dict','enumerate','float','input','int','len','list','max','min','open','print','range','round','set','sorted','str','sum','tuple','zip'],
  cpp:['bool','char','double','float','int','long','size_t','std','void','nullptr']
};
const keywordLists = {
  js:'async await break case catch class const continue else export extends false finally for function if import let new null return static switch this throw true try typeof while',
  java:'abstract boolean break case catch class continue default else enum extends final finally for if implements import instanceof interface new null package private protected public record return static super switch this throw throws try var void while',
  py:'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None not or pass raise return True try while with yield',
  cpp:'auto break case class const constexpr continue default else enum for if namespace new private protected public return static struct switch template throw try typedef using virtual while'
};
const snippets = {
  java:[
    snippetCompletion('public static void main(String[] args) {\n\t${}\n}',{label:'main',type:'snippet',detail:'método principal',boost:4}),
    snippetCompletion('System.out.println(${valor});',{label:'sout',type:'snippet',detail:'imprimir no terminal',boost:4})
  ],
  cpp:[
    snippetCompletion('int main() {\n\t${}\n\treturn 0;\n}',{label:'main',type:'snippet',detail:'ponto de entrada',boost:4})
  ],
  py:[
    snippetCompletion('def ${nome}(${argumentos}):\n\t${pass}',{label:'def',type:'snippet',detail:'definir função',boost:2})
  ],
  js:[
    snippetCompletion('console.log(${valor});',{label:'log',type:'snippet',detail:'imprimir no terminal',boost:2})
  ]
};

function family(extension) {
  if (javascript.has(extension)) return 'js';
  if (cpp.has(extension)) return 'cpp';
  return extension;
}

function relativeImport(filename,path) {
  const folder = filename.split('/').slice(0,-1);
  const target = path.split('/');
  while (folder.length && target.length > 1 && folder[0] === target[0]) {
    folder.shift();
    target.shift();
  }
  return (folder.length ? '../'.repeat(folder.length) : './')+target.join('/');
}

function importOptions(context, prefix, filename, getPaths) {
  const match = prefix.match(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]((?:\.{1,2}\/)[^'"]*)$/);
  if (!match) return null;
  const options = getPaths().filter(path => path !== filename).map(path => ({
    label:relativeImport(filename,path),type:'namespace',detail:'arquivo do projeto'
  }));
  return {from:context.pos-match[1].length,options,validFor:/^[^'"\n]+$/};
}

function symbolType(node) {
  const parent = node.parent?.name || '';
  if (/Function|Method/.test(parent)) return 'function';
  if (/Class|Interface|Enum|Record|Struct|TypeDeclaration/.test(parent)) return 'class';
  if (/ParamList|Parameter/.test(parent)) return 'variable';
  if (/Property|Field/.test(parent)) return 'property';
  return 'variable';
}

export function workspaceCompletion(getFile,getPaths) {
  let cache;
  function candidates(state,tree) {
    if (cache?.doc === state.doc && cache.tree === tree) return cache.options;
    const options = new Map();
    tree.iterate({enter(ref) {
      if (ignored.test(ref.name)) return false;
      if (!symbols.has(ref.name) || options.size > 4000) return;
      const label = state.sliceDoc(ref.from,ref.to);
      if (!nameOnly.test(label) || label.length > 100) return;
      const node = ref.node;
      const declared = definitions.has(ref.name) || /Declaration|Definition|AssignStatement|ParamList/.test(node.parent?.name || '');
      const current = options.get(label);
      if (current && (!declared || current.declared)) return;
      options.set(label,{label,position:ref.from,type:symbolType(node),declared});
    }});
    cache = {doc:state.doc,tree,options:[...options.values()]};
    return cache.options;
  }

  return context => {
    const {path,extension} = getFile();
    const language = family(extension);
    if (!Object.hasOwn(globals,language)) return null;
    const prefix = context.state.sliceDoc(Math.max(0,context.pos-400),context.pos);
    if (language === 'js') {
      const paths = importOptions(context,prefix,path,getPaths);
      if (paths) return paths;
    }
    const tree = syntaxTree(context.state);
    for (let node=tree.resolveInner(context.pos,-1); node; node=node.parent) {
      if (ignored.test(node.name)) return null;
    }
    const part = prefix.match(namePattern)[0];
    const from = context.pos - part.length;
    const receiver = prefix.slice(0,prefix.length-part.length).match(/([A-Za-z_$][\w$.]*)\s*(?:\.|::)\s*$/)?.[1];
    if (receiver) {
      if (!Object.hasOwn(members,receiver)) return null;
      const known = members[receiver];
      const options = known.map(label => ({label,type:'property',detail:receiver,boost:8}));
      return {from,options,validFor:nameOnly};
    }
    if (!context.explicit && !part.length) return null;
    const options = new Map();
    for (const option of candidates(context.state,tree)) {
      if (option.position === from) continue;
      const near = Math.max(0,5-Math.floor(Math.abs(context.pos-option.position)/180));
      const detail = option.type === 'function' ? 'função' : option.type === 'class' ? 'tipo' :
        option.type === 'property' ? 'propriedade' : 'variável';
      options.set(option.label,{label:option.label,type:option.type,detail:option.declared ? detail : 'neste arquivo',
        boost:(option.declared ? 9 : 3)+near});
    }
    for (const label of globals[language]) {
      if (!options.has(label)) options.set(label,{label,type:'type',detail:'biblioteca padrão'});
    }
    for (const label of keywordLists[language].split(' ')) {
      if (!options.has(label)) options.set(label,{label,type:'keyword',boost:-3});
    }
    for (const option of snippets[language]) if (!options.has(option.label) || options.get(option.label).type === 'keyword') {
      options.set(option.label,option);
    }
    return {from,options:[...options.values()],validFor:/^[\p{L}\p{N}_$]*$/u};
  };
}
