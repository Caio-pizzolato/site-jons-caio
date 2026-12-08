import ts from 'typescript';
import Sk from 'skulpt';
import initSqlJs from 'sql.js';
import sqlite from 'sql.js/dist/sql-wasm-browser.wasm';
import lodash from 'lodash';
import dayjs from 'dayjs';
import * as zod from 'zod';
import { syntaxIssues } from './syntax-intelligence.js';

const libraries = {lodash,dayjs,zod};
const send = self.postMessage.bind(self);
const compilerOptions = {
  target:ts.ScriptTarget.ES2022,
  module:ts.ModuleKind.CommonJS,
  moduleResolution:ts.ModuleResolutionKind.Node10,
  lib:['lib.es2022.d.ts'],
  esModuleInterop:true,
  allowJs:true,
  checkJs:true,
  strict:true,
  skipLibCheck:true,
  noEmit:true
};

function sourcePath(path) {
  const parts = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return '/'+parts.join('/');
}

function format(error) {
  const message = ts.flattenDiagnosticMessageText(error.messageText,'\n');
  if (!error.file || error.start == null) return {message,code:error.code};
  const {line,character} = error.file.getLineAndCharacterOfPosition(error.start);
  return {file:error.file.fileName.replace(/^\//,''),line:line+1,column:character+1,
    start:error.start,length:error.length,message,code:error.code};
}

function display(error) {
  return (error.file ? error.file+':'+error.line+':'+error.column+' ' : '')+'TS'+error.code+' '+error.message;
}

function program(files) {
  const declarations = `
    declare const console: { log(...value: unknown[]): void; info(...value: unknown[]): void; warn(...value: unknown[]): void; error(...value: unknown[]): void; table(value: unknown): void };
    declare function setTimeout(callback: () => void, milliseconds?: number): number;
    declare function clearTimeout(handle: number): void;
    declare function readLine(prompt?: string): string;
    declare module 'lodash';
    declare module 'dayjs';
    declare module 'zod';
  `;
  const contents = new Map(Object.entries(__WORKSPACE_LIBS__));
  for (const [name,text] of files) contents.set(sourcePath(name),text);
  contents.set('/__workspace.d.ts',declarations);
  const rootNames = ['/__workspace.d.ts',...[...files.keys()].map(sourcePath).filter(path => /\.(?:[cm]?js|ts)$/.test(path))];
  const host = {
    getSourceFile:(name,target) => contents.has(name) ? ts.createSourceFile(name,contents.get(name),target,true) : undefined,
    getDefaultLibFileName:() => '/lib.es2022.d.ts',
    getDefaultLibLocation:() => '/',
    getCurrentDirectory:() => '/',
    getCanonicalFileName:name => name,
    fileExists:name => contents.has(name),
    readFile:name => contents.get(name),
    useCaseSensitiveFileNames:() => true,
    getNewLine:() => '\n',
    writeFile:() => {}
  };
  return ts.createProgram(rootNames,compilerOptions,host);
}

function check(files) {
  return ts.getPreEmitDiagnostics(program(files))
    .filter(item => item.category === ts.DiagnosticCategory.Error)
    .slice(0,100).map(format);
}

function javascript(files, entry, line, print, compileOnly) {
  const cache = new Map();
  const prepared = new Map();
  const waiting = [];
  const console = {log:print,info:print,warn:print,error:print,table:print,debug:print};
  function prepare(path) {
    if (prepared.has(path)) return prepared.get(path);
    const source = files.get(path);
    if (path.endsWith('.json')) return JSON.parse(source);
    const compiled = ts.transpileModule(source,{compilerOptions:{...compilerOptions,noEmit:false,sourceMap:false},
      fileName:path,reportDiagnostics:true});
    const errors = compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error);
    if (errors.length) throw Error(errors.map(error => display(format(error))).join('\n'));
    prepared.set(path,compiled.outputText);
    return compiled.outputText;
  }
  function load(path) {
    if (cache.has(path)) return cache.get(path).exports;
    const module = {exports:{}};
    cache.set(path,module);
    if (path.endsWith('.json')) module.exports = prepare(path);
    else {
      function require(name) {
        if (Object.hasOwn(libraries,name)) return libraries[name];
        if (!name.startsWith('./') && !name.startsWith('../')) throw Error('Biblioteca indisponível: '+name);
        const base = sourcePath(path.slice(0,path.lastIndexOf('/')+1)+name).slice(1);
        const extensions = ['.ts','.js','.mjs','.cjs','.json'];
        const candidates = [base,...extensions.map(ext => base+ext),...extensions.map(ext => base+'/index'+ext)];
        const match = candidates.find(candidate => files.has(candidate));
        if (!match) throw Error('Módulo não encontrado: '+name+' em '+path);
        return load(match);
      }
      const execute = new Function('module','exports','require','console','readLine','setTimeout','clearTimeout',
        prepare(path)+'\n//# sourceURL=workspace/'+encodeURI(path.replace(/[\r\n]/g,'')));
      const timers = new Map();
      function later(callback, delay) {
        let resolveTask, rejectTask;
        waiting.push(new Promise((resolve,reject) => { resolveTask = resolve; rejectTask = reject; }));
        const id = setTimeout(async () => {
          timers.delete(id);
          try { await callback(); resolveTask(); }
          catch (error) { rejectTask(error); }
        },delay);
        timers.set(id,resolveTask);
        return id;
      }
      function cancel(id) {
        clearTimeout(id);
        timers.get(id)?.();
        timers.delete(id);
      }
      execute(module,module.exports,require,console,line,later,cancel);
    }
    return module.exports;
  }
  if (compileOnly) return prepare(entry);
  load(entry);
  return (async () => {
    while (waiting.length) await Promise.all(waiting.splice(0));
  })();
}

async function python(files, entry, line, output) {
  Sk.configure({
    __future__:Sk.python3,
    output,
    inputfun:line,
    read(name) {
      const relative = name.replace(/^\.\//,'');
      const dir = entry.slice(0,entry.lastIndexOf('/')+1);
      const local = files.get(dir+relative) ?? files.get(relative);
      if (local !== undefined && relative.endsWith('.py')) return local;
      if (!Object.hasOwn(Sk.builtinFiles.files,name)) throw Error('Módulo Python não encontrado: '+name);
      return Sk.builtinFiles.files[name];
    },
    execLimit:6500
  });
  await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody(entry,false,files.get(entry),true));
}

async function sql(source, print) {
  const SQL = await initSqlJs({wasmBinary:sqlite});
  const db = new SQL.Database();
  try {
    for (const result of db.exec(source)) {
      print(result.columns.join(' | '));
      for (const row of result.values.slice(0,200)) print(row.map(value => value ?? 'NULL').join(' | '));
      if (result.values.length > 200) print('… saída limitada a 200 linhas por resultado');
    }
  } finally {
    db.close();
  }
}

async function checkSql(source,entry) {
  const SQL = await initSqlJs({wasmBinary:sqlite});
  const db = new SQL.Database();
  const issues = [];
  const tokens = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|;/g;
  let start = 0;
  const ends = [...source.matchAll(tokens)].filter(token => token[0] === ';').map(token => token.index+1);
  try {
    for (const end of [...ends,source.length]) {
      const offset = start;
      const statement = source.slice(start,end);
      start = end;
      if (!statement.trim()) continue;
      try { db.prepare('EXPLAIN '+statement).free(); }
      catch (error) {
        const message = error.message || String(error);
        if (!/syntax error|incomplete input|unrecognized token/i.test(message)) continue;
        const reported = message.match(/near "([^"]+)"/)?.[1];
        const relative = reported ? statement.indexOf(reported) : -1;
        const begin = relative < 0 ? offset+(statement.match(/^\s*/)?.[0].length || 0) : offset+relative;
        issues.push({file:entry,start:begin,length:reported?.length || 1,language:'SQLite',severity:'error',message});
        if (issues.length === 50) break;
      }
    }
  } finally { db.close(); }
  return issues;
}

self.onmessage = async ({data}) => {
  const {action,entry,input} = data;
  const files = new Map(data.files);
  let remaining = 60000;
  const output = string => {
    if (remaining <= 0) return;
    send({type:'output',value:string.slice(0,remaining)});
    remaining -= string.length;
    if (remaining <= 0) send({type:'output',value:'\n… saída limitada pelo terminal\n'});
  };
  const print = (...values) => output(values.map(value => {
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value) ?? String(value); }
    catch { return String(value); }
  }).join(' ')+'\n');
  const lines = input.split(/\r?\n/);
  const line = prompt => {
    if (prompt) output(String(prompt));
    return lines.shift() ?? '';
  };
  try {
    if (action === 'analyze' || action === 'check') {
      const diagnostics = /\.sql$/i.test(entry) ? await checkSql(files.get(entry) || '',entry) :
        /\.(?:py|md)$/i.test(entry) ? syntaxIssues(entry,files.get(entry) || '') : check(files);
      send({type:'diagnostics',value:diagnostics});
      for (const issue of diagnostics) print(issue.language ? issue.language+': '+issue.message : display(issue));
      if (!diagnostics.length) print('Nenhum erro encontrado nesta verificação.');
    } else if (action === 'build') {
      const diagnostics = check(files);
      send({type:'diagnostics',value:diagnostics});
      if (diagnostics.length) throw Error(diagnostics.map(display).join('\n'));
      const value = javascript(files,entry,line,print,true);
      send({type:'artifact',value});
      print('Arquivo compilado. O JavaScript está disponível para download.');
    } else if (/\.[cm]?js$|\.ts$/.test(entry)) await javascript(files,entry,line,print,false);
    else if (entry.endsWith('.py')) await python(files,entry,line,output);
    else if (entry.endsWith('.sql')) await sql(files.get(entry),print);
    else throw Error('Use um arquivo .js, .mjs, .cjs, .ts, .py ou .sql.');
    send({type:'done'});
  } catch (error) {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    output(message+'\n');
    send({type:'done',failed:true});
  }
};
