import ts from 'typescript';
import { getLanguageService as htmlService } from 'vscode-html-languageservice';
import { getCSSLanguageService } from 'vscode-css-languageservice';
import { ErrorCode as JsonError, getLanguageService as jsonService } from 'vscode-json-languageservice';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { syntaxIntelligence } from './syntax-intelligence.js';

const libs = new Map(Object.entries(__WORKSPACE_LIBS__));
const files = new Map();
const defaults = {
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  allowJs:true,checkJs:true,strict:true,skipLibCheck:true,noEmit:true,resolveJsonModule:true,
  allowImportingTsExtensions:true,jsx:ts.JsxEmit.Preserve
};
const jsFile = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const read = path => files.get(path)?.source ?? libs.get(path);
let version = 0;
let options = defaults;
const tsService = ts.createLanguageService({
  getCompilationSettings:() => options,
  getScriptFileNames:() => [...files.keys()].filter(path => jsFile.test(path)),
  getScriptVersion:path => String(files.get(path)?.version ?? 0),
  getProjectVersion:() => String(version),
  getScriptSnapshot:path => { const value = read(path); return value === undefined ? undefined : ts.ScriptSnapshot.fromString(value); },
  getCurrentDirectory:() => '/',
  getDefaultLibFileName:opts => '/'+ts.getDefaultLibFileName(opts),
  getDefaultLibLocation:() => '/',
  useCaseSensitiveFileNames:() => true,
  fileExists:path => read(path) !== undefined,
  readFile:read,
  getNewLine:() => '\n'
});
const markup = htmlService();
const css = getCSSLanguageService();
const json = jsonService({schemaRequestService(uri) {
  const url = new URL(uri);
  const value = url.protocol === 'file:' && !url.host ? read(decodeURIComponent(url.pathname)) : undefined;
  return value === undefined ? Promise.reject(Error('Schema fora do projeto')) : Promise.resolve(value);
}});
const ruffUrl = '/editor-assets/ruff/ruff_wasm.js';
let ruffWorkspace;
function ruff() {
  ruffWorkspace ??= import(ruffUrl).then(async module => {
    await module.default();
    return new module.Workspace({lint:{select:['E4','E7','E9','F','I','B','UP']}},module.PositionEncoding.Utf16);
  }).catch(error => { ruffWorkspace = undefined; throw error; });
  return ruffWorkspace;
}
async function python(action,path,source,position,extra) {
  if (!['diagnostics','fix','format'].includes(action)) return syntaxIntelligence(action,path,source,position,files);
  try {
    const workspace = await ruff();
    if (action === 'format') return workspace.format(source);
    const document = TextDocument.create(uriOf(path),'python',version,source);
    const offset = ({row,column}) => document.offsetAt({line:row-1,character:column-1});
    const issues = workspace.check(source).slice(0,70);
    if (action === 'diagnostics') return issues.map(issue => ({
      start:offset(issue.start_location),length:offset(issue.end_location)-offset(issue.start_location),
      severity:!issue.code || /^F(?:63|7|8)/.test(issue.code) ? 'error' : 'warning',
      message:issue.message,language:'Ruff',code:issue.fix ? issue.code : issue.code === null ? 'missing-delimiter' : undefined
    }));
    const fix = issues.find(issue => offset(issue.start_location) === position && issue.code === extra.code)?.fix;
    if (fix) return [{title:fix.message || 'Aplicar correção do Ruff',edits:fix.edits.map(edit => ({
      from:offset(edit.location),to:offset(edit.end_location),insert:edit.content ?? ''
    }))}];
  } catch {}
  return syntaxIntelligence(action,path,source,position,files);
}
const pathOf = uri => decodeURIComponent(new URL(uri).pathname).slice(1);
const uriOf = path => 'file://'+path.split('/').map(encodeURIComponent).join('/');
const setFile = (path,source) => {
  if (files.get(path)?.source !== source) files.set(path,{source,version:++version});
};
function settings(path) {
  let folder = path.slice(0,path.lastIndexOf('/')+1);
  while (folder) {
    const configPath = ['tsconfig.json','jsconfig.json'].map(name => folder+name).find(name => files.has(name));
    if (configPath) {
      const parsed = ts.parseConfigFileTextToJson(configPath,read(configPath));
      if (!parsed.error) return {...defaults,...ts.convertCompilerOptionsFromJson(parsed.config?.compilerOptions || {},folder).options};
    }
    folder = folder.slice(0,-1).replace(/[^/]*$/,'');
  }
  return defaults;
}
const typeOf = kind => ({method:'method',function:'function',class:'class',interface:'interface',property:'property',
  keyword:'keyword',const:'constant',alias:'variable',module:'namespace',type:'type',parameter:'variable'}[kind] || 'variable');
const partText = parts => ts.displayPartsToString(parts || []);
const span = value => ({from:value.start,to:value.start+value.length});
const fileChanges = change => change.textChanges.map(edit => ({...span(edit.span),insert:edit.newText}));

function typescript(action,path,position,extra) {
  const next = settings(path);
  if (JSON.stringify(next) !== JSON.stringify(options)) { options = next; version++; }
  if (action === 'diagnostics') {
    return [...tsService.getSyntacticDiagnostics(path),...tsService.getSemanticDiagnostics(path)].slice(0,70).map(issue => ({
      start:issue.start ?? 0,length:issue.length ?? 1,code:issue.code,language:'TypeScript',
      severity:issue.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
      message:ts.flattenDiagnosticMessageText(issue.messageText,'\n')
    }));
  }
  if (action === 'complete') {
    const result = tsService.getCompletionsAtPosition(path,position,{includeCompletionsForModuleExports:true,
      includeCompletionsWithInsertText:true,includeCompletionsForImportStatements:true});
    return result?.entries.slice(0,350).map(entry => ({
      label:entry.name,type:typeOf(entry.kind),detail:entry.source,insert:entry.insertText || entry.name,
      range:entry.replacementSpan ? span(entry.replacementSpan) : result.optionalReplacementSpan && span(result.optionalReplacementSpan),
      autoImport:entry.hasAction ? {name:entry.name,source:entry.source,data:entry.data} : null
    })) || [];
  }
  if (action === 'hover') {
    const result = tsService.getQuickInfoAtPosition(path,position);
    return result && {...span(result.textSpan),text:[partText(result.displayParts),partText(result.documentation)].filter(Boolean).join('\n\n')};
  }
  if (action === 'definition') {
    return tsService.getDefinitionAtPosition(path,position)?.filter(item => files.has(item.fileName))
      .map(item => ({path:item.fileName.slice(1),...span(item.textSpan)})) || [];
  }
  if (action === 'references') {
    return tsService.getReferencesAtPosition(path,position)?.filter(item => files.has(item.fileName))
      .slice(0,100).map(item => ({path:item.fileName.slice(1),...span(item.textSpan)})) || [];
  }
  if (action === 'fix') {
    return tsService.getCodeFixesAtPosition(path,position,extra.end,[extra.code],{},{}).filter(fix =>
      fix.changes.length === 1 && fix.changes[0].fileName === path && !fix.changes[0].isNewFile
    ).map(fix => ({title:fix.description,edits:fileChanges(fix.changes[0])}));
  }
  if (action === 'import') {
    const result = tsService.getCompletionEntryDetails(path,position,extra.name,{},extra.source,{},extra.data);
    return (result?.codeActions || []).flatMap(action => action.changes.filter(change => change.fileName === path).flatMap(fileChanges));
  }
  return [];
}

function documentation(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(documentation).filter(Boolean).join('\n\n');
  return value?.value || '';
}
async function web(action,path,source,position,extension,extra) {
  const service = extension === 'css' ? css : extension === 'json' || extension === 'jsonc' ? json : markup;
  const doc = TextDocument.create(uriOf(path),extension,version,source);
  const tree = service === css ? css.parseStylesheet(doc) : service === json ? json.parseJSONDocument(doc) : markup.parseHTMLDocument(doc);
  const location = doc.positionAt(position);
  const range = value => ({from:doc.offsetAt(value.start),to:doc.offsetAt(value.end)});
  if (action === 'diagnostics') {
    if (service === markup) {
      const issues = [];
      function embedded(node) {
        if (node.endTagStart != null && node.startTagEnd != null) {
          const body = source.slice(node.startTagEnd,node.endTagStart);
          if (node.tag === 'style') {
            const stylesheet = TextDocument.create(doc.uri+'.css','css',version,body);
            for (const issue of css.doValidation(stylesheet,css.parseStylesheet(stylesheet))) {
              const start = stylesheet.offsetAt(issue.range.start);
              issues.push({start:node.startTagEnd+start,length:stylesheet.offsetAt(issue.range.end)-start,
                message:issue.message,language:'CSS',severity:issue.severity > 1 ? 'warning' : 'error'});
            }
          }
          if (node.tag === 'script' && ['', 'module','text/javascript','application/javascript'].includes(node.attributes?.type?.replace(/['"]/g,'') || '')) {
            const script = ts.createSourceFile('inline.js',body,ts.ScriptTarget.Latest,true);
            for (const issue of script.parseDiagnostics) issues.push({start:node.startTagEnd+(issue.start || 0),
              length:issue.length || 1,message:ts.flattenDiagnosticMessageText(issue.messageText,'\n'),language:'JavaScript',severity:'error'});
          }
        }
        if (issues.length < 70) node.children.forEach(embedded);
      }
      tree.roots.forEach(embedded);
      return issues.slice(0,70);
    }
    const issues = await service.doValidation(doc,tree);
    return issues.slice(0,70).map(issue => ({start:doc.offsetAt(issue.range.start),
      length:doc.offsetAt(issue.range.end)-doc.offsetAt(issue.range.start),message:issue.message,
      severity:issue.severity > 1 ? 'warning' : 'error',language:extension.toUpperCase(),code:issue.code}));
  }
  if (action === 'complete') {
    const result = await service.doComplete(doc,location,tree);
    return (result?.items || []).slice(0,300).map(item => ({label:item.label,detail:item.detail,
      insert:item.textEdit?.newText ?? item.insertText ?? item.label,snippet:item.insertTextFormat === 2,
      range:item.textEdit && range(item.textEdit.range || item.textEdit.replace),type:'property'}));
  }
  if (action === 'hover') {
    const result = await service.doHover(doc,location,tree);
    return result && {...(result.range ? range(result.range) : {from:position,to:position}),text:documentation(result.contents)};
  }
  if (action === 'definition') {
    if (service === css) {
      const item = css.findDefinition(doc,location,tree);
      return item && item.uri === doc.uri ? [{path:path.slice(1),...range(item.range)}] : [];
    }
    if (service === markup) {
      const links = markup.findDocumentLinks(doc,{resolveReference:(ref,base) => {
        try { return new URL(ref,base).href; } catch { return ''; }
      }});
      return links.filter(item => {
        const area = range(item.range);
        return item.target?.startsWith('file:///') && position >= area.from && position <= area.to;
      }).map(item => ({path:pathOf(item.target),from:0,to:0})).filter(item => files.has('/'+item.path));
    }
  }
  if (action === 'fix' && service === css) {
    const selection = {start:location,end:doc.positionAt(extra.end)};
    const issues = css.doValidation(doc,tree).filter(issue => issue.code === extra.code && doc.offsetAt(issue.range.start) === position);
    const fixes = css.doCodeActions2(doc,selection,{diagnostics:issues},tree);
    return fixes.flatMap(fix => {
      const edits = fix.edit?.changes?.[doc.uri] || fix.edit?.documentChanges?.find(change => change.textDocument?.uri === doc.uri)?.edits;
      return edits?.length ? [{title:fix.title,edits:edits.map(edit => ({...range(edit.range),insert:edit.newText}))}] : [];
    });
  }
  if (action === 'fix' && service === json && extra.code === JsonError.TrailingComma && source[position] === ',') {
    return [{title:'Remover vírgula final',edits:[{from:position,to:position+1,insert:''}]}];
  }
  return [];
}

self.onmessage = async ({data:{id,action,path,source,position,extra,project}}) => {
  try {
    if (project) {
      files.clear();
      version++;
      for (const [name,value] of project) setFile('/'+name,value);
    }
    const filename = '/'+path;
    setFile(filename,source);
    if (action === 'sync') { self.postMessage({id,value:null}); return; }
    const extension = path.split('.').at(-1).toLowerCase();
    const value = jsFile.test(filename) ? typescript(action,filename,position,extra) : extension === 'py'
      ? await python(action,filename,source,position,extra) :
      ['html','htm','css','json','jsonc'].includes(extension) ? await web(action,filename,source,position,extension,extra) :
        syntaxIntelligence(action,filename,source,position,files);
    self.postMessage({id,value});
  } catch (error) {
    self.postMessage({id,error:error.message});
  }
};
