import { highlightTree, tagHighlighter, tags as t } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';

export const studioSyntax = tagHighlighter([
  {tag:[t.keyword,t.operatorKeyword,t.atom,t.bool,t.null],class:'studio-syntax-keyword'},
  {tag:[t.string,t.special(t.string),t.regexp],class:'studio-syntax-string'},
  {tag:[t.number,t.integer,t.float],class:'studio-syntax-number'},
  {tag:[t.comment,t.lineComment,t.blockComment,t.docComment],class:'studio-syntax-comment'},
  {tag:[t.function(t.variableName),t.function(t.propertyName),t.labelName],class:'studio-syntax-function'},
  {tag:[t.definition(t.typeName),t.typeName,t.className,t.namespace,t.tagName],class:'studio-syntax-type'},
  {tag:[t.propertyName,t.attributeName,t.annotation,t.constant(t.variableName)],class:'studio-syntax-member'},
  {tag:[t.heading,t.link,t.url],class:'studio-syntax-link'},
  {tag:t.invalid,class:'studio-syntax-invalid'}
]);

export const studioEditorTheme = EditorView.theme({
  '&':{color:'var(--studio-code-text)',backgroundColor:'var(--studio-code-bg)'},
  '.cm-content':{caretColor:'#f6deb7'},
  '.cm-gutters':{backgroundColor:'var(--studio-code-bg)',color:'#8d929b',borderRight:'1px solid #ffffff14'},
  '.cm-activeLine, .cm-activeLineGutter':{backgroundColor:'#bdc8e013'},
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':{backgroundColor:'#48658180'},
  '.cm-cursor, .cm-dropCursor':{borderLeftColor:'#f6deb7'},
  '.cm-matchingBracket':{backgroundColor:'#d8be7840'},
  '.cm-nonmatchingBracket':{backgroundColor:'#e6757540'},
  '.cm-tooltip, .cm-panels':{backgroundColor:'var(--studio-code-bg)',color:'var(--studio-code-text)',borderColor:'#ffffff24'}
},{dark:true});

export function paintCode(container,source,parser,numbered) {
  const fragment = document.createDocumentFragment();
  let line = numbered ? document.createElement('span') : fragment;
  if (numbered) { line.className = 'book-code-line'; fragment.append(line); }
  function append(value,classes) {
    if (!value) return;
    for (const [index,part] of (numbered ? value.split('\n') : [value]).entries()) {
      if (index) {
        line = document.createElement('span');
        line.className = 'book-code-line';
        fragment.append('\n',line);
      }
      if (!classes) line.append(part);
      else {
        const token = document.createElement('span');
        token.className = classes;
        token.textContent = part;
        line.append(token);
      }
    }
  }
  let position = 0;
  if (parser) highlightTree(parser.parse(source),studioSyntax,(from,to,classes) => {
    append(source.slice(position,from));
    append(source.slice(from,to),classes);
    position = to;
  });
  append(source.slice(position));
  container.replaceChildren(fragment);
}
