import { EditorView, basicSetup } from 'codemirror';
import { acceptCompletion, autocompletion, snippet, startCompletion } from '@codemirror/autocomplete';
import { workspaceCompletion } from './workspace-completion.js';
import { Annotation, Compartment, EditorState, Prec, StateEffect, Transaction } from '@codemirror/state';
import { hoverTooltip, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { ensureSyntaxTree, indentRange, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { closeSearchPanel, openSearchPanel, search } from '@codemirror/search';
import { forceLinting, linter, lintGutter, openLintPanel } from '@codemirror/lint';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { sql } from '@codemirror/lang-sql';
import { paintCode, studioEditorTheme, studioSyntax } from './code-palette.js';
import { parse } from 'acorn';

const modes = {
  js: ['JavaScript', javascript, 'babel'],
  mjs: ['JavaScript', javascript, 'babel'],
  cjs: ['JavaScript', javascript, 'babel'],
  jsx: ['JSX', () => javascript({jsx:true}), 'babel'],
  ts: ['TypeScript', () => javascript({typescript:true}), 'typescript'],
  tsx: ['TSX', () => javascript({typescript:true,jsx:true}), 'typescript'],
  mts: ['TypeScript', () => javascript({typescript:true}), 'typescript'],
  cts: ['TypeScript', () => javascript({typescript:true}), 'typescript'],
  py: ['Python', python],
  java: ['Java', java],
  c: ['C', cpp],
  h: ['C/C++', cpp],
  cpp: ['C++', cpp],
  cc: ['C++', cpp],
  cxx: ['C++', cpp],
  hpp: ['C++', cpp],
  html: ['HTML', html, 'html'],
  htm: ['HTML', html, 'html'],
  css: ['CSS', css, 'css'],
  json: ['JSON', json, 'json'],
  jsonc: ['JSON com comentários', () => javascript(), 'json'],
  md: ['Markdown', markdown, 'markdown'],
  sql: ['SQL', sql]
};
const jsFormat=() => Promise.all([import('prettier/plugins/babel'),import('prettier/plugins/estree')]);
export function colorCode(container,source,language,numbered=false) {
  const label = (language || '').trim().toLowerCase().replace(/^\./,'');
  const aliases = {javascript:'js',typescript:'ts',python:'py','c++':'cpp','c/c++':'cpp',markdown:'md',sqlite:'sql'};
  const mode = modes[Object.hasOwn(aliases,label) ? aliases[label] : label];
  paintCode(container,source,mode?.[1]?.().language.parser,numbered);
}
const formatPlugins = {
  babel:jsFormat,json:jsFormat,
  typescript:() => Promise.all([import('prettier/plugins/typescript'),import('prettier/plugins/estree')]),
  html:() => Promise.all([import('prettier/plugins/html')]),
  css:() => Promise.all([import('prettier/plugins/postcss')]),
  markdown:() => Promise.all([import('prettier/plugins/markdown')])
};
const remote = Annotation.define();
const refreshDiagnostics = StateEffect.define();
const phrases = {
  Find:'Buscar', Replace:'Substituir', next:'Próxima', previous:'Anterior',
  all:'Todas', 'match case':'Diferenciar maiúsculas', regexp:'Expressão regular',
  'by word':'Palavra inteira', replace:'Substituir', 'replace all':'Substituir todas',
  close:'Fechar', Diagnostics:'Problemas', 'No diagnostics':'Nenhum problema de sintaxe encontrado',
  'Go to line':'Ir para a linha', go:'Ir', 'current match':'ocorrência atual', 'on line':'na linha'
};


function diagnostic(from,to,message) {
  return {from,to,severity:'error',message,source:'Sintaxe'};
}

const javaTypes = new Set(['ClassDeclaration','InterfaceDeclaration','EnumDeclaration','RecordDeclaration','AnnotationTypeDeclaration']);

function javaFileDiagnostics(state, tree, filename, onRename) {
  const issues = [];
  for (let type = tree?.topNode.firstChild; type; type = type.nextSibling) {
    if (!javaTypes.has(type.name) || !type.getChild('Modifiers')?.getChild('public')) continue;
    const identifier = type.getChild(type.name === 'AnnotationTypeDeclaration' ? 'Identifier' : 'Definition');
    if (!identifier || identifier.from === identifier.to) continue;
    const publicName = state.doc.sliceString(identifier.from,identifier.to);
    const expected = publicName+'.java';
    if (filename === expected) continue;
    const issue = diagnostic(identifier.from,identifier.to,
      'O tipo público “'+publicName+'” deve estar no arquivo “'+expected+'”. O arquivo atual é “'+filename+'”.');
    issue.source = 'Java';
    if (onRename) issue.actions = [{name:'Renomear para '+expected,apply:() => onRename(expected)}];
    issues.push(issue);
  }
  return issues;
}

function validate(view,extension,filename,onRename) {
  const {state} = view;
  const source = state.doc.toString();
  if (extension === 'json') return jsonParseLinter()(view);
  if (extension === 'js' || extension === 'mjs') {
    try { parse(source,{ecmaVersion:'latest',sourceType:'module'}); return []; }
    catch (error) {
      const pos = Math.min(error.pos || 0,source.length);
      return [diagnostic(pos,Math.min(pos+1,source.length),error.message)];
    }
  }
  if (!modes[extension] || extension === 'md' || extension === 'jsonc') return [];
  const tree = ensureSyntaxTree(state,state.doc.length,120);
  const errors = [];
  tree?.iterate({enter(node) {
    if (node.type.isError && errors.length < 30) {
      errors.push(diagnostic(node.from,Math.min(source.length,Math.max(node.to,node.from+1)),'Confira a sintaxe nesta posição.'));
    }
  }});
  if (extension === 'java') errors.push(...javaFileDiagnostics(state,tree,filename,onRename));
  return errors;
}

export function createEditor(parent, callbacks) {
  const language = new Compartment();
  const wrapping = new Compartment();
  const indentation = new Compartment();
  const editable = new Compartment();
  let extension = '';
  let filename = '';
  let path = '';
  const completion = workspaceCompletion(() => ({path,extension}),() => callbacks.projectPaths?.() || []);
  let wrap = false;
  let spaces = 2;
  let documentVersion = 0;
  let workspaceProblems = [];
  let languageProblems = [];
  let analysisTimer;
  let destroyed = false;

  const view = new EditorView({
    parent,
    extensions:baseExtensions()
  });
  const intelligence = (action,position=0,extra,source=view.state.doc.toString()) =>
    callbacks.intelligence?.(action,path,source,position,extra) || Promise.resolve(null);
  function analyze() {
    clearTimeout(analysisTimer);
    const version = documentVersion;
    analysisTimer = setTimeout(async () => {
      try {
        const issues = await intelligence('diagnostics');
        if (destroyed || version !== documentVersion || !issues) return;
        languageProblems = issues.map(issue => {
          const from = Math.min(view.state.doc.length,issue.start);
          const to = Math.min(view.state.doc.length,from+Math.max(1,issue.length));
          return {...diagnostic(from,to,issue.message),severity:issue.severity,source:issue.language,
            actions:issue.code == null ? undefined : [{name:'Correções…',apply:() => corrections(issue)}]};
        });
        refreshProblems();
      } catch {}
    },440);
  }
  function refreshProblems() {
    view.dispatch({effects:refreshDiagnostics.of(null)});
    forceLinting(view);
  }
  function applyEdits(edits) {
    if (!edits.length || view.state.readOnly) return;
    view.dispatch({changes:[...edits].sort((a,b)=>a.from-b.from || a.to-b.to),userEvent:'input.complete'});
  }
  async function corrections(issue) {
    const version = documentVersion;
    try {
      const fixes = await intelligence('fix',issue.start,{end:issue.start+issue.length,code:issue.code});
      if (destroyed || version !== documentVersion) return;
      if (!fixes?.length) { callbacks.notice?.('Nenhuma correção automática para este problema.'); return; }
      callbacks.choose?.('Correções rápidas',fixes.map(fix => ({
        title:fix.title,run:() => {
          if (version !== documentVersion) { callbacks.notice?.('O arquivo mudou. Abra as correções novamente.'); return; }
          applyEdits(fix.edits);
        }
      })));
    } catch { callbacks.notice?.('Não foi possível carregar as correções.'); }
  }
  function localDefinition(position) {
    const word = view.state.wordAt(position);
    if (!word) return null;
    const name = view.state.sliceDoc(word.from,word.to);
    let declaration;
    syntaxTree(view.state).iterate({enter(node) {
      if (!declaration && /^(VariableDefinition|Definition|TypeDefinition)$/.test(node.name) &&
          view.state.sliceDoc(node.from,node.to) === name) {
        declaration = {path,from:node.from,to:node.to};
      }
    }});
    return declaration;
  }
  async function navigateSymbol(action='definition') {
    const version = documentVersion;
    const position = view.state.selection.main.head;
    let result;
    try { result = await intelligence(action,position); } catch {}
    if (destroyed || version !== documentVersion) return;
    const targets = result?.length ? result : action === 'definition' ? [localDefinition(position)].filter(Boolean) : [];
    if (targets.length > 1) callbacks.choose?.(action === 'definition' ? 'Definições encontradas' : 'Referências encontradas',
      targets.map(target => ({title:target.path+' · posição '+(target.from+1),run:() => callbacks.navigate?.(target)})));
    else if (targets.length) callbacks.navigate?.(targets[0]);
    else callbacks.notice?.(action === 'definition' ? 'Definição não encontrada no projeto.' : 'Nenhuma referência do serviço de linguagem.');
  }
  function quickFix() {
    const position = view.state.selection.main.head;
    const issue = [...languageProblems,...validate(view,extension,filename,callbacks.renameFile)]
      .find(problem => problem.from <= position && problem.to >= position && problem.actions?.length);
    if (issue) issue.actions[0].apply(view,issue.from,issue.to);
    else openLintPanel(view);
  }
  async function smartCompletion(context) {
    const fallback = completion(context);
    const token = context.matchBefore(/[\p{L}\p{N}_$-]+/u);
    if (!context.explicit && !token && !/[.<:"'\/#-]$/.test(context.state.sliceDoc(Math.max(0,context.pos-1),context.pos))) return fallback;
    const version = documentVersion;
    let entries;
    try { entries = await intelligence('complete',context.pos,undefined,context.state.doc.toString()); }
    catch { return fallback; }
    if (context.aborted || destroyed || version !== documentVersion) return null;
    if (!entries?.length) return fallback;
    const options = entries.map(entry => ({
      label:entry.label,detail:entry.detail,type:entry.type,
      apply(editor,option,from,to) {
        if (version !== documentVersion) return;
        const range = entry.range || {from,to};
        if (entry.snippet) {
          snippet(entry.insert.replace(/\$([0-9]+)/g,'${$1}'))(editor,option,range.from,range.to);
        } else if (entry.autoImport) {
          void intelligence('import',context.pos,entry.autoImport).then(edits => {
            if (!destroyed && version === documentVersion) applyEdits([...(edits || []),{...range,insert:entry.insert}]);
          }).catch(() => { if (!destroyed && version === documentVersion) applyEdits([{...range,insert:entry.insert}]); });
        } else applyEdits([{...range,insert:entry.insert}]);
      }
    }));
    if (/^(py|java|c|cc|cpp|cxx|h|hpp|sql)$/.test(extension) && fallback?.from === (token?.from ?? context.pos)) {
      const labels = new Set(options.map(option => option.label));
      options.push(...fallback.options.filter(option => !labels.has(option.label)));
    }
    return {from:token?.from ?? context.pos,options};
  }
  async function hover(position) {
    const version = documentVersion;
    let info;
    try { info = await intelligence('hover',position); } catch {}
    if (!info?.text || destroyed || version !== documentVersion) return null;
    return {pos:info.from,end:info.to,above:true,create() {
      const dom = document.createElement('pre');
      dom.className = 'code-intelligence-tooltip';
      dom.textContent = info.text;
      return {dom};
    }};
  }

  function replace(value,selection) {
    const old = view.state.doc.toString();
    if (value === old) return;
    let from = 0, to = old.length, last = value.length;
    while (from < to && from < last && old[from] === value[from]) from++;
    while (to > from && last > from && old[to-1] === value[last-1]) { to--; last--; }
    view.dispatch({
      changes:{from,to,insert:value.slice(from,last)},
      selection:selection ? {anchor:Math.min(selection[0] ?? from,value.length),head:Math.min(selection[1] ?? from,value.length)} : undefined,
      annotations:[remote.of(true),Transaction.addToHistory.of(false)]
    });
  }

  function setFilename(nextPath) {
    path = nextPath;
    documentVersion++;
    workspaceProblems = [];
    languageProblems = [];
    filename = path.split('/').at(-1);
    extension = filename.includes('.') ? filename.split('.').at(-1).toLowerCase() : '';
    spaces = ['py','java','c','h','cpp','hpp'].includes(extension) ? 4 : 2;
    return modes[extension];
  }

  return {
    load(name,value) {
      const mode = setFilename(name);
      view.setState(EditorState.create({
        doc:value,
        extensions:baseExtensions()
      }));
      analyze();
      return mode?.[0] || 'Texto';
    },
    rename(name) {
      const mode = setFilename(name);
      view.dispatch({effects:[
        language.reconfigure(mode?.[1]() || []),
        indentation.reconfigure(indentUnit.of(' '.repeat(spaces))),
        refreshDiagnostics.of(null)
      ]});
      forceLinting(view);
      analyze();
      return mode?.[0] || 'Texto';
    },
    hide() { clearTimeout(analysisTimer); documentVersion++; view.dispatch({effects:editable.reconfigure(EditorState.readOnly.of(true))}); },
    set:replace,
    read:() => view.state.doc.toString(),
    selection:() => [view.state.selection.main.anchor,view.state.selection.main.head],
    focus:() => view.focus(),
    refreshIntelligence:analyze,
    reveal(from,to=from) {
      const end = view.state.doc.length;
      view.dispatch({selection:{anchor:Math.min(end,from),head:Math.min(end,to)},scrollIntoView:true});
      view.focus();
    },
    paste(value) {
      view.dispatch(view.state.replaceSelection(value),{userEvent:'input.paste',scrollIntoView:true});
      view.focus();
    },
    search:() => openSearchPanel(view),
    problems:() => openLintPanel(view),
    definition:() => navigateSymbol(),
    references:() => navigateSymbol('references'),
    quickFix,
    setWorkspaceProblems(issues) {
      workspaceProblems = issues.flatMap(issue => {
        const doc = view.state.doc;
        let start = issue.start;
        if (!Number.isInteger(start) && Number.isInteger(issue.line) && issue.line >= 1 && issue.line <= doc.lines) {
          const line = doc.line(issue.line);
          start = Math.min(line.to,line.from+Math.max(0,Number(issue.column || 1)-1));
        }
        if (!Number.isInteger(start) || start < 0 || start > doc.length) return [];
        const to = Math.min(doc.length,start+Math.max(1,issue.length || 0));
        return [{...diagnostic(start,to,issue.message),severity:issue.severity === 'warning' ? 'warning' : 'error',
          source:issue.language || 'TypeScript TS'+issue.code}];
      });
      view.dispatch({effects:refreshDiagnostics.of(null)});
      forceLinting(view);
    },
    wrap() { wrap = !wrap; view.dispatch({effects:wrapping.reconfigure(wrap ? EditorView.lineWrapping : [])}); return wrap; },
    async format() {
      if (extension === 'py') {
        const version = documentVersion;
        const source = view.state.doc.toString();
        const value = await intelligence('format');
        if (version !== documentVersion) throw Error('O arquivo mudou durante a formatação. Tente novamente.');
        if (typeof value === 'string') {
          if (value !== source) applyEdits([{from:0,to:source.length,insert:value}]);
          return 'Arquivo formatado com Ruff';
        }
      }
      const parser = modes[extension]?.[2];
      if (!parser) {
        const changes = indentRange(view.state,0,view.state.doc.length);
        if (!changes.empty) view.dispatch({changes});
        return 'Indentação ajustada';
      }
      const version = documentVersion;
      const source = view.state.doc.toString();
      const [{format},plugins] = await Promise.all([import('prettier/standalone'),formatPlugins[parser]()]);
      const value = await format(source,{parser,plugins,tabWidth:spaces});
      if (version !== documentVersion) throw Error('O arquivo mudou durante a formatação. Tente novamente.');
      if (value !== source) view.dispatch({changes:{from:0,to:source.length,insert:value}});
      return 'Arquivo formatado';
    },
    destroy:() => { destroyed = true; clearTimeout(analysisTimer); view.destroy(); }
  };

  function baseExtensions() {
    return [
      basicSetup,studioEditorTheme,syntaxHighlighting(studioSyntax),EditorState.phrases.of(phrases),
      autocompletion({activateOnTypingDelay:120,interactionDelay:0,maxRenderedOptions:8}),
      EditorState.languageData.of(() => [{autocomplete:smartCompletion}]),language.of(modes[extension]?.[1]() || []),
      hoverTooltip((_view,position) => hover(position),{hoverTime:350}),
      wrapping.of(wrap ? EditorView.lineWrapping : []),indentation.of(indentUnit.of(' '.repeat(spaces))),
      editable.of(EditorState.readOnly.of(false)),search({top:true}),lintGutter(),
      linter(view => {
        const informed = [...languageProblems,...workspaceProblems];
        const syntax = validate(view,extension,filename,callbacks.renameFile).filter(issue =>
          issue.actions?.length || !informed.some(other => other.from === issue.from && other.severity === issue.severity));
        return [...informed,...syntax];
      },{
        delay:320,needsRefresh:update => update.transactions.some(transaction =>
          transaction.effects.some(effect => effect.is(refreshDiagnostics)))
      }),
      Prec.highest(keymap.of([
        {key:'Tab',run:acceptCompletion},
        {key:'Enter',run:acceptCompletion},
        {key:'Mod-z',run:() => { callbacks.undo(); return true; }},
        {key:'Mod-Shift-z',run:() => { callbacks.redo(); return true; }},
        {key:'Mod-y',run:() => { callbacks.redo(); return true; }}
      ])),
      keymap.of([
        {key:'Mod-s',run:() => { callbacks.save(); return true; }},
        {key:'Mod-f',run:openSearchPanel},
        {key:'Ctrl-Space',run:startCompletion},
        {key:'F12',run:() => { void navigateSymbol(); return true; }},
        {key:'Shift-F12',run:() => { void navigateSymbol('references'); return true; }},
        {key:'Mod-.',run:() => { quickFix(); return true; }},
        {key:'Escape',run:closeSearchPanel},
        indentWithTab
      ]),
      EditorView.contentAttributes.of({'aria-label':'Código do arquivo','spellcheck':'false'}),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          documentVersion++;
          workspaceProblems = [];
          languageProblems = [];
          analyze();
          if (!update.transactions.some(transaction => transaction.annotation(remote))) {
            const separateUndo = update.transactions.some(transaction => transaction.isUserEvent('input.paste'));
            callbacks.change(update.state.doc.toString(),{separateUndo});
          }
        }
        if (update.docChanged || update.selectionSet) {
          const position = update.state.selection.main.head;
          const line = update.state.doc.lineAt(position);
          callbacks.position(line.number,position-line.from+1);
        }
      })
    ];
  }
}
