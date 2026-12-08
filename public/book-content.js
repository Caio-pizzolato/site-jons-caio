import { dom, labelButton } from './tool-ui.js';
import { iconNode } from './icons.js';
import { validBookImage, resizeBookImage } from './book-media.js';
import { formatBookText } from './editor-assets/book-markdown.js';

const types = {
  text: 'Texto',
  heading: 'Título de seção',
  quote: 'Citação',
  image: 'Imagem',
  separator: 'Divisor',
  note: 'Anotação',
  summary: 'Resumo',
  attachment: 'Arquivo',
  code: 'Código',
  github: 'GitHub',
  slide: 'Slide',
  exercise: 'Exercício',
  link: 'Material externo',
  checklist: 'Checklist',
  shape: 'Forma geométrica',
  chart: 'Gráfico'
};
const fields = {
  text: [['body','Texto']],
  heading: [['body','Título da seção']],
  quote: [['body','Texto da citação']],
  image: [['body','Legenda da imagem (opcional)']],
  separator: [],
  note: [['body','Anotação']],
  summary: [['body','Resumo']],
  attachment: [['body','Descrição do arquivo (opcional)']],
  code: [['language','Linguagem ou extensão'],['body','Código']],
  github: [['url','URL do repositório, pasta ou arquivo'],['body','Contexto (opcional)']],
  slide: [['body','Conteúdo do slide'],['answer','Notas do apresentador (opcional)']],
  exercise: [['body','Enunciado'],['answer','Resposta e explicação']],
  link: [['url','URL do material'],['body','Descrição (opcional)']],
  checklist: [['body','Itens (um por linha)']],
  shape: [['body','Texto da forma (opcional)']],
  chart: [['body','Dados · um par por linha, por exemplo: Janeiro: 12']]
};
const maxCode = 100000;
const shapes = {rectangle:'Retângulo',circle:'Círculo',diamond:'Losango',triangle:'Triângulo'};
const chartStyles = {bars:'Barras',columns:'Colunas',line:'Linha',pie:'Pizza'};
const chartColors = ['#edf0f4','#aab9cc','#8d98ad','#687e96','#c2ad9b','#8ea99e'];

function chartValues(source) {
  const lines = source.split('\n').filter(line => line.trim());
  if (lines.length > 20) throw Error('Use até 20 linhas no gráfico.');
  return lines.map(line => {
    const match = /^(.+):\s*(\d+(?:[.,]\d+)?)\s*$/.exec(line.trim());
    if (!match || !Number.isFinite(Number(match[2].replace(',','.')))) {
      throw Error('Use uma linha por valor, no formato Janeiro: 12.');
    }
    return [match[1].trim(),Number(match[2].replace(',','.'))];
  });
}

function visualBlock(block) {
  if (block.type === 'shape') {
    const figure = dom('figure','book-shape-figure');
    const shape = Object.hasOwn(shapes,block.language) ? block.language : 'rectangle';
    figure.append(dom('span','book-shape book-shape-'+shape));
    figure.append(dom('figcaption','',block.body || shapes[shape]));
    return figure;
  }
  const chart = dom('figure','book-chart');
  let values;
  try { values = chartValues(block.body); }
  catch (error) { chart.append(dom('p','meta',error.message)); return chart; }
  if (!values.length) { chart.append(dom('p','meta','Adicione dados ao gráfico.')); return chart; }
  const largest = Math.max(1,...values.map(([,value]) => value));
  const style = Object.hasOwn(chartStyles,block.language) ? block.language : 'bars';
  if (style === 'pie') {
    const total = values.reduce((sum,[,value]) => sum+value,0);
    if (total > 0) {
      const pie = dom('div','book-chart-pie');
      let from = 0;
      const stops = values.map(([,value],index) => {
        const to = from+value/total*100;
        const stop = chartColors[index%chartColors.length]+' '+from+'% '+to+'%';
        from = to;
        return stop;
      });
      pie.style.background = 'conic-gradient('+stops.join(',')+')';
      pie.setAttribute('aria-hidden','true');
      chart.append(pie);
    }
  }
  if (style === 'columns' || style === 'line') {
    const drawing = document.createElementNS('http://www.w3.org/2000/svg','svg');
    drawing.setAttribute('viewBox','0 0 400 145');
    drawing.setAttribute('aria-hidden','true');
    drawing.classList.add('book-chart-drawing');
    const step = 376/values.length;
    const points = values.map(([,value],i) => [12+step*(i+.5),130-value/largest*111]);
    if (style === 'line') {
      const path = document.createElementNS(drawing.namespaceURI,'polyline');
      path.setAttribute('points',points.map(point => point.join(',')).join(' '));
      path.setAttribute('fill','none');
      path.setAttribute('stroke','currentColor');
      path.setAttribute('stroke-width','2');
      drawing.append(path);
    }
    points.forEach(([x,y]) => {
      const mark = document.createElementNS(drawing.namespaceURI,style==='line' ? 'circle' : 'rect');
      const attributes = style==='line' ? {cx:x,cy:y,r:3} : {x:x-step*.3,y,width:step*.6,height:130-y,rx:2};
      for (const [name,value] of Object.entries(attributes)) mark.setAttribute(name,value);
      mark.setAttribute('fill','currentColor');
      drawing.append(mark);
    });
    chart.append(drawing);
  }
  const list = dom('ul');
  for (const [index,[label,value]] of values.entries()) {
    const row = dom('li');
    const track = dom('span','book-chart-track');
    const bar = dom('span','book-chart-bar');
    bar.style.width = (value/largest*100)+'%';
    track.append(bar);
    track.setAttribute('aria-hidden','true');
    const description = dom('span','',label);
    if (style === 'pie') {
      const swatch = dom('span','book-chart-swatch');
      swatch.style.backgroundColor = chartColors[index%chartColors.length];
      description.prepend(swatch);
    }
    row.append(description,style === 'bars' ? track : dom('span'),dom('strong','',value.toLocaleString('pt-BR')));
    list.append(row);
  }
  chart.append(list);
  return chart;
}

export function bookLink(value, github = false) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (github && (url.host !== 'github.com' || url.pathname.split('/').filter(Boolean).length < 2)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function field(label, value, {multiline = false, max = 120, required = false} = {}) {
  const wrapper = dom('label','',label);
  const input = dom(multiline ? 'textarea' : 'input');
  if (multiline) input.rows = 4;
  input.maxLength = max;
  input.value = value || '';
  input.required = required;
  wrapper.append(input);
  return {wrapper,input};
}

const richTypes = new Set(['text','note','summary','quote','slide','exercise']);
const blockIcons = {
  text:'file-text',heading:'bookmark',quote:'message-circle',image:'image',separator:'list-minus',
  note:'notebook-pen',summary:'clipboard-list',attachment:'paperclip',code:'code',github:'git-branch',
  slide:'presentation',exercise:'circle-help',link:'external-link',checklist:'list-checks',shape:'image',chart:'list-checks'
};
const insertOrder = ['text','image','attachment','code','heading','quote','separator','shape','chart','note',
  'summary','github','slide','exercise','link','checklist'];

function insertOption(type, action) {
  const button = labelButton(types[type],action,'book-insert-option');
  button.prepend(iconNode(blockIcons[type]));
  return button;
}

export function bookText(value, formatted = false) {
  const section = dom('div',formatted ? 'book-rich-text' : 'reading');
  if (formatted) section.innerHTML = formatBookText(value);
  else section.textContent = value || '';
  return section;
}

function move(group, direction) {
  const neighbor = direction < 0 ? group.previousElementSibling : group.nextElementSibling;
  if (!neighbor) return false;
  group.parentElement.insertBefore(direction < 0 ? group : neighbor,direction < 0 ? neighbor : group);
  return true;
}

function control(label, symbol, action) {
  const replacement = {'↑':'arrow-up','↓':'arrow-down','×':'x','⧉':'copy','+':'plus'};
  const button = labelButton(Object.hasOwn(replacement,symbol) ? '' : symbol,action,'book-icon-button');
  if (Object.hasOwn(replacement,symbol)) button.append(iconNode(replacement[symbol]));
  button.setAttribute('aria-label',label);
  button.title = label;
  return button;
}

function textTools(target,activate) {
  const bar = dom('div','book-text-tools');
  bar.setAttribute('aria-label','Formatação de texto');
  for (const [label,symbol,before,after,defaultText] of [
    ['Negrito','B','**','**','texto'],
    ['Itálico','I','*','*','texto'],
    ['Lista','≡','- ','','item'],
    ['Código em linha','`','`','`','código'],
    ['Citação','❞','> ','','citação']
  ]) {
    bar.append(control(label,symbol,() => {
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const selected = target.value.slice(start,end) || defaultText;
      target.setRangeText(before+selected+after,start,end,'end');
      target.focus();
      target.setSelectionRange(start+before.length,start+before.length+selected.length);
      activate();
      target.dispatchEvent(new Event('input',{bubbles:true}));
    }));
  }
  return bar;
}

function richMarkdown(root) {
  const text = node => [...node.childNodes].map(serialize).join('');
  function serialize(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/[\\`*_\[\]<>#]/g,'\\$&');
    const tag = node.nodeName;
    const value = text(node);
    if (tag === 'BR') return '\n';
    if (/^H[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1]))+' '+value.trim()+'\n\n';
    if (tag === 'B' || tag === 'STRONG') return value ? '**'+value+'**' : '';
    if (tag === 'I' || tag === 'EM') return value ? '*'+value+'*' : '';
    if (tag === 'A') {
      const url = bookLink(node.getAttribute('href'));
      return url ? '['+value+'](<'+url+'>)' : value;
    }
    if (tag === 'CODE') {
      const raw = node.textContent;
      const fence = '`'.repeat(Math.max(1,...(raw.match(/`+/g)||[]).map(run=>run.length+1)));
      return fence+' '+raw+' '+fence;
    }
    if (tag === 'UL' || tag === 'OL') return [...node.children].map((item,index) =>
      (tag==='UL' ? '- ' : (index+1)+'. ')+text(item).trim().replace(/\n/g,'\n  ')).join('\n')+'\n\n';
    if (tag === 'BLOCKQUOTE') return value.trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
    if (tag === 'P' || tag === 'DIV') return value.trimEnd()+'\n\n';
    return value;
  }
  return text(root).trim();
}

function proseEditor(input,formatted,activate,onInsert) {
  const area = dom('div','book-writing');
  area.contentEditable = 'true';
  area.setAttribute('role','textbox');
  area.setAttribute('aria-multiline','true');
  area.setAttribute('aria-label',input.parentElement.textContent.trim());
  area.dataset.placeholder = input.placeholder || 'Escreva aqui…';
  if (formatted) area.innerHTML = formatBookText(input.value);
  else area.textContent = input.value;
  input.hidden = true;
  input.parentElement.classList.add('book-prose-field');
  const wrapper = dom('div','book-writing-wrap');
  input.parentElement.after(wrapper);
  const formatBar = dom('div','book-writing-format');
  const insertBar = dom('div','book-slash-menu');
  formatBar.hidden = true;
  insertBar.hidden = true;
  formatBar.setAttribute('aria-label','Formatar seleção');
  insertBar.setAttribute('aria-label','Inserir no texto');
  wrapper.append(formatBar,area,insertBar);

  function anEdit() {
    input.value = richMarkdown(area);
    activate();
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  let heldRange;
  for (const [label,cmd,value] of [
    ['Negrito','bold'],['Itálico','italic'],['Título','formatBlock','h2'],
    ['Subtítulo','formatBlock','h3'],['Parágrafo','formatBlock','p'],['Citação','formatBlock','blockquote'],
    ['Marcadores','insertUnorderedList'],['Numeração','insertOrderedList'],
    ['Link','createLink'],['Limpar estilo','removeFormat']
  ]) {
    const button = labelButton(label,() => {
      const argument = cmd === 'createLink' ? bookLink(prompt('Endereço HTTPS do link') || '') : value;
      if (cmd === 'createLink' && !argument) return;
      if (heldRange && area.contains(heldRange.commonAncestorContainer)) {
        area.focus();
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(heldRange);
      }
      document.execCommand(cmd,false,argument);
      anEdit();
    });
    button.onpointerdown = event => event.preventDefault();
    formatBar.append(button);
  }
  const detectSelection = () => {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !area.contains(selection.anchorNode) || !area.contains(selection.focusNode)) {
      formatBar.hidden = true;
      return;
    }
    heldRange = selection.getRangeAt(0).cloneRange();
    formatBar.hidden = false;
  };
  area.addEventListener('mouseup',detectSelection);
  area.addEventListener('keyup',detectSelection);
  area.addEventListener('blur',event => { if (!formatBar.contains(event.relatedTarget)) formatBar.hidden = true; });
  area.addEventListener('paste',event => {
    event.preventDefault();
    const value = event.clipboardData?.getData('text/plain') || '';
    if (value) document.execCommand('insertText',false,value);
  });
  function pick(type,range) {
    if (!range || !area.contains(range.commonAncestorContainer)) return;
    const tail = document.createRange();
    tail.selectNodeContents(area);
    tail.setStart(range.endContainer,range.endOffset);
    const after = richMarkdown(tail.cloneContents());
    tail.setStart(range.startContainer,range.startOffset);
    tail.deleteContents();
    anEdit();
    insertBar.hidden = true;
    onInsert(type,after);
  }
  area.addEventListener('input',event => {
    event.stopPropagation();
    anEdit();
    const selection = getSelection();
    const node = selection?.anchorNode;
    const match = node?.nodeType === Node.TEXT_NODE && /^\/([^/\n]*)$/.exec(node.data.slice(0,selection.anchorOffset));
    insertBar.replaceChildren();
    if (!match || !selection.isCollapsed) { insertBar.hidden = true; return; }
    const range = selection.getRangeAt(0).cloneRange();
    range.setStart(node,0);
    for (const type of insertOrder) {
      const label = types[type];
      if (!label.toLowerCase().includes(match[1].toLowerCase()) && !type.includes(match[1].toLowerCase())) continue;
      insertBar.append(insertOption(type,() => pick(type,range)));
    }
    insertBar.hidden = !insertBar.children.length;
  });
  insertBar.addEventListener('keydown',event => {
    const buttons = [...insertBar.children];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === 'Escape') { insertBar.hidden = true; area.focus(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(index+buttons.length+(event.key === 'ArrowDown' ? 1 : -1))%buttons.length]?.focus();
    }
  });
  area.addEventListener('keydown',event => {
    if (insertBar.hidden) return;
    if (event.key==='Escape') { event.stopPropagation(); insertBar.hidden = true; }
    if (event.key==='ArrowDown') { event.preventDefault(); insertBar.firstElementChild?.focus(); }
    if (event.key==='Enter' && !event.shiftKey) { event.preventDefault(); insertBar.firstElementChild?.click(); }
  });
  return area;
}

function grow(input) {
  if (input.tagName !== 'TEXTAREA') return;
  if (!input.getClientRects().length) return;
  input.style.height = 'auto';
  input.style.height = Math.min(560,Math.max(input.scrollHeight,80))+'px';
}

export function editBookChapters(root, chapters, {outline,edited,selected}) {
  const list = dom('div','book-chapters-editor');
  const empty = dom('div','book-empty-page');
  const emptyIcon = dom('span','book-empty-icon');
  emptyIcon.append(iconNode('book-open'));
  empty.append(emptyIcon,dom('h1','','Comece pelo primeiro capítulo'),
    dom('p','','Escreva no seu ritmo. Você também pode guardar este livro vazio.'));
  const first = labelButton('Criar capítulo',() => createChapter(), 'button book-accent');
  empty.append(first);
  root.append(list,empty);
  const navigation = dom('div','book-outline-heading');
  navigation.append(dom('h2','','Capítulos'),control('Adicionar capítulo','+',() => createChapter()));
  const links = dom('div','book-outline-list');
  outline.append(navigation,links);
  let active;
  function drawOutline() {
    links.replaceChildren();
    [...list.children].forEach((chapter,index) => {
      const label = chapter.chapterTitle.value.trim() || 'Capítulo '+(index+1);
      const button = labelButton(label,() => select(chapter),'book-outline-link');
      if (chapter === active) button.setAttribute('aria-current','true');
      links.append(button);
    });
    if (!list.children.length) links.append(dom('p','book-outline-empty','Nenhum capítulo'));
  }
  function select(chapter, focus = false, go = true) {
    active = chapter;
    empty.hidden = Boolean(chapter);
    for (const item of list.children) item.hidden = item !== chapter;
    drawOutline();
    if (go) selected();
    if (chapter) {
      for (const input of chapter.querySelectorAll('textarea')) grow(input);
      if (focus) chapter.chapterWriting.focus();
    }
  }
  function createChapter() {
    const group = addChapter({title:'Capítulo '+(list.children.length+1),format:'markdown'});
    edited();
    select(group,true);
  }
  function addChapter(chapter) {
    const group = dom('section','book-chapter-editor');
    const title = field('Título do capítulo',chapter.title);
    title.input.placeholder = 'Título do capítulo';
    group.chapterTitle = title.input;
    const body = field('Texto do capítulo',chapter.body,{multiline:true,max:24000});
    body.input.placeholder = 'Comece a escrever…';
    body.input.rows = 3;
    let format = chapter.format;
    const blocks = dom('div','book-blocks-editor');
    const heading = dom('header','book-chapter-heading');
    const headingActions = dom('div','book-unit-actions');
    for (const [label,icon,direction] of [['Subir capítulo','↑',-1],['Descer capítulo','↓',1]]) {
      headingActions.append(control(label,icon,() => {
        if (move(group,direction)) { edited(); drawOutline(); }
      }));
    }
    headingActions.append(control('Excluir capítulo','×',() => {
      if ((body.input.value || blocks.children.length) && !confirm('Excluir este capítulo e o conteúdo dele?')) return;
      const next = group.nextElementSibling || group.previousElementSibling;
      group.remove();
      edited();
      select(next);
    }));
    heading.append(title.wrapper,headingActions);
    const textArea = dom('div','book-chapter-intro');
    textArea.append(body.wrapper);
    const toolbar = dom('div','book-content-tools');
    toolbar.setAttribute('aria-label','Adicionar conteúdo ao capítulo');
    for (const type of insertOrder) toolbar.append(insertOption(type,() => insertBlock(type)));
    const insertion = dom('div','book-insert-inline');
    const insert = labelButton('Inserir conteúdo',() => {
      toolbar.hidden = !toolbar.hidden;
      insert.setAttribute('aria-expanded',String(!toolbar.hidden));
    },'book-add-text');
    insert.prepend(iconNode('plus'));
    insert.setAttribute('aria-expanded','false');
    toolbar.hidden = true;
    insertion.addEventListener('keydown',event => {
      if (event.key !== 'Escape' || toolbar.hidden) return;
      toolbar.hidden = true;
      insert.setAttribute('aria-expanded','false');
      insert.focus();
    });
    insertion.append(insert,toolbar);
    group.append(heading,textArea,blocks,insertion);
    body.wrapper.classList.add('book-prose-field');

    const introWriting = proseEditor(body.input,format === 'markdown',() => { format = 'markdown'; },(type,after) => {
      insertBlock(type,after,undefined,true);
    });
    group.chapterWriting = introWriting;
    title.input.oninput = drawOutline;
    group.addEventListener('input',event => grow(event.target));
    list.append(group);

    function insertBlock(type,tail = '',anchor,atStart = false) {
      const inserted = addBlock({type,format:'markdown'},true,anchor,atStart);
      if (type !== 'text' || tail) {
        const continuation = addBlock({type:'text',body:tail,format:'markdown'},false,inserted);
        if (type === 'separator') continuation.querySelector('.book-writing')?.focus();
      }
    }
    function addBlock(block, focus = false, after, atStart = false) {
      if (!Object.hasOwn(types,block.type)) return;
      const container = dom('section','book-block-editor book-edit-'+block.type);
      const id = block.id || crypto.randomUUID();
      let blockFormat = block.format;
      const header = dom('header','book-block-heading');
      const kind = dom('span','book-block-kind',types[block.type]);
      kind.prepend(iconNode(blockIcons[block.type]));
      header.append(kind);
      const actions = dom('div','book-unit-actions');
      for (const [label,icon,direction] of [['Subir bloco','↑',-1],['Descer bloco','↓',1]]) {
        actions.append(control(label,icon,() => { if (move(container,direction)) edited(); }));
      }
      actions.append(control('Duplicar bloco','⧉',async () => {
        try {
          const {id:unused,...copy} = await container.readBlock();
          if (container.isConnected) addBlock(copy,true,container);
        } catch (error) { problem.textContent = error.message; }
      }),control('Excluir bloco','×',() => { container.remove(); edited(); }));
      header.append(actions);
      container.append(header);
      const simple = ['text','heading','quote','separator'].includes(block.type);
      const name = field('Título opcional',block.title);
      const codeOptions = block.type === 'code' ? dom('div','book-code-options') : null;
      if (codeOptions) {
        name.input.placeholder = 'Título opcional';
        codeOptions.append(name.wrapper);
        container.append(codeOptions);
      } else if (!simple) container.append(name.wrapper);
      let upload;
      let uploadedImage;
      const inputs = fields[block.type].map(([key,label]) => {
        const {wrapper,input} = field(label,block[key],{
          multiline:(key === 'body' && block.type !== 'heading') || key === 'answer',
          max:key === 'url' ? 2000 : key === 'language' ? 40 : block.type === 'code' ? maxCode : 24000
        });
        if (codeOptions && key === 'body') {
          input.className = 'book-code-input';
          input.placeholder = 'Escreva ou cole o código…';
          wrapper.classList.add('book-code-field');
        }
        if (key === 'body' && block.type !== 'text' && richTypes.has(block.type)) container.append(textTools(input,() => { blockFormat = 'markdown'; }));
        if (codeOptions && key === 'language') {
          input.placeholder = 'Linguagem';
          codeOptions.append(wrapper);
        } else container.append(wrapper);
        return [key,input];
      });
      let writing;
      if (block.type === 'text') {
        inputs[0][1].placeholder = 'Continue a escrever…';
        writing = proseEditor(inputs[0][1],blockFormat==='markdown',() => { blockFormat='markdown'; },(type,after) => {
          insertBlock(type,after,container);
        });
      }
      if (block.type === 'shape' || block.type === 'chart') {
        const options = block.type === 'shape' ? shapes : chartStyles;
        const label = dom('label','',block.type === 'shape' ? 'Forma' : 'Tipo de gráfico');
        const select = dom('select');
        for (const [key,name] of Object.entries(options)) select.add(new Option(name,key));
        if (Object.hasOwn(options,block.language)) select.value = block.language;
        label.append(select);
        container.append(label);
        inputs.push(['language',select]);
      }
      if (block.type === 'shape' || block.type === 'chart') {
        const preview = dom('div','book-visual-preview');
        const draw = () => preview.replaceChildren(visualBlock({type:block.type,...Object.fromEntries(inputs.map(([key,input])=>[key,input.value]))}));
        container.append(preview);
        container.addEventListener('input',draw);
        draw();
      }
      const problem = dom('p','book-block-error');
      if (block.type === 'attachment' || block.type === 'image') {
        const image = block.type === 'image';
        const preview = image ? dom('img','book-inline-image') : null;
        if (preview) {
          preview.alt = '';
          preview.hidden = !validBookImage(block.image);
          if (!preview.hidden) preview.src = block.image;
          container.append(preview);
        }
        const label = dom('label','',image ? 'Enviar imagem' : block.filename ? 'Substituir '+block.filename : 'Escolher arquivo');
        upload = dom('input');
        upload.type = 'file';
        if (image) {
          upload.accept = 'image/jpeg,image/png,image/webp';
          upload.onchange = () => {
            const file = upload.files?.[0];
            if (!file) return;
            const job = resizeBookImage(file).then(value => ({value}),error => ({error}));
            uploadedImage = job;
            void job.then(result => {
              if (uploadedImage !== job || !container.isConnected) return;
              if (result.error) problem.textContent = result.error.message;
              else {
                preview.src = result.value;
                preview.hidden = false;
                problem.textContent = '';
              }
            });
          };
        }
        label.append(upload);
        container.append(label);
      }
      if (block.type === 'separator') container.append(dom('hr'));
      container.append(problem);
      container.readBlock = async () => {
        try {
          const values = Object.fromEntries(inputs.map(([key,input]) => [key,key === 'body' && block.type === 'code' ? input.value : input.value.trim()]));
          if (block.source) values.source = block.source;
          if (upload) {
            const file = upload.files?.[0];
            if (block.type === 'image') {
              const result = await uploadedImage;
              if (result?.error) throw result.error;
              values.image = result?.value || block.image || '';
            } else {
              if (file?.size > 1048576) throw Error('Cada anexo pode ter até 1 MB.');
              if (file || typeof block.data === 'string') {
                values.filename = file?.name || block.filename;
                values.data = file ? await encodeFile(file) : block.data;
              }
            }
          }
          problem.textContent = '';
          return {id,type:block.type,title:name.input.value.trim(),body:'',...values,
            ...(blockFormat ? {format:blockFormat} : {})};
        } catch (error) {
          problem.textContent = error.message;
          throw Error('No capítulo “'+(title.input.value || 'Sem título')+'”. '+error.message);
        }
      };
      if (after) after.after(container);
      else if (atStart) blocks.prepend(container);
      else blocks.append(container);
      if (focus) { toolbar.hidden = true; insert.setAttribute('aria-expanded','false'); }
      if (focus) {
        edited();
        container.scrollIntoView({block:'nearest'});
        (writing || (block.type === 'code' ? inputs[1][1] : (simple ? inputs[0]?.[1] : name.input)))?.focus();
      }
      for (const [,input] of inputs) grow(input);
      return container;
    }
    for (const block of chapter.blocks || []) addBlock(block);
    group.readChapter = async index => ({
      title:title.input.value.trim() || 'Capítulo '+(index+1),
      body:body.input.value.trim(),
      blocks:await Promise.all([...blocks.children].map(element => element.readBlock())),
      ...(format ? {format} : {})
    });
    return group;
  }
  for (const chapter of chapters || []) addChapter(chapter);
  select(list.firstElementChild,false,false);
  return () => Promise.all([...list.children].map((element,index) => element.readChapter(index)));
}

async function encodeFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset+=8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset,offset+8192)));
  }
  return btoa(chunks.join(''));
}

function downloadAttachment(block) {
  if (typeof block.data !== 'string' || typeof block.filename !== 'string') return;
  const bytes = Uint8Array.from(atob(block.data),character => character.charCodeAt(0));
  const link = dom('a');
  link.href = URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  link.download = block.filename.split(/[\\/]/).at(-1);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),10000);
}

function slideDeck(slides) {
  const deck = dom('section','book-deck');
  deck.setAttribute('aria-label','Apresentação de slides');
  const panel = dom('div','book-slide');
  const count = dom('span','meta');
  count.setAttribute('aria-live','polite');
  const previous = labelButton('Anterior',() => { index--; show(); });
  const next = labelButton('Próximo',() => { index++; show(); });
  const actions = dom('div','actions');
  actions.append(previous,count,next);
  deck.append(panel,actions);
  let index = 0;
  function show() {
    const slide = slides[index];
    panel.replaceChildren(dom('h4','',slide.title || 'Slide '+(index+1)),bookText(slide.body,slide.format === 'markdown'));
    if (slide.answer) panel.append(disclosure('Notas do apresentador',slide.answer));
    count.textContent = (index+1)+' de '+slides.length;
    previous.disabled = index === 0;
    next.disabled = index === slides.length-1;
    if (previous.disabled && document.activeElement === previous && !next.disabled) next.focus();
    if (next.disabled && document.activeElement === next && !previous.disabled) previous.focus();
  }
  show();
  return deck;
}

function disclosure(title, body) {
  const details = dom('details','');
  details.append(dom('summary','',title),dom('p','reading',body));
  return details;
}

function readProgress(key) {
  if (!key) return {};
  try { return JSON.parse(localStorage.getItem(key)) || {}; }
  catch { return {}; }
}

function saveProgress(key, value) {
  if (!key) return;
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch { /* The content remains usable when browser storage is unavailable. */ }
}

function renderBlock(block, key) {
  const section = dom('section','book-block');
  if (block.type === 'separator') return dom('hr','book-reader-divider');
  if (block.type === 'heading') return dom('h3','book-reader-heading',block.body);
  if (block.type === 'text') return bookText(block.body,block.format === 'markdown');
  if (block.type === 'quote') {
    const quote = dom('blockquote','book-reader-quote');
    quote.append(bookText(block.body,block.format === 'markdown'));
    return quote;
  }
  if (block.type === 'image') {
    const figure = dom('figure','book-reader-figure');
    if (validBookImage(block.image)) {
      const img = dom('img','book-inline-image');
      img.alt = block.body || '';
      img.src = block.image;
      img.loading = 'lazy';
      figure.append(img);
    }
    if (block.body) figure.append(dom('figcaption','',block.body));
    return figure;
  }
  section.classList.add('book-block-'+block.type);
  const heading = dom('h4','',block.title || types[block.type]);
  section.append(heading);
  if (block.type === 'shape' || block.type === 'chart') {
    section.append(visualBlock(block));
  } else if (block.type === 'code') {
    const header = dom('header','book-code-heading');
    header.append(heading);
    section.append(header);
    if (block.language || block.source) header.append(dom('span','meta',[block.language,block.source].filter(Boolean).join(' · ')));
    if (!block.body.trim()) {
      section.append(dom('p','meta book-code-empty','Sem código neste bloco.'));
      return section;
    }
    if (navigator.clipboard) header.append(labelButton('Copiar',async event => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(block.body);
        button.textContent = 'Copiado';
      } catch {
        button.textContent = 'Não foi possível copiar';
      }
    }));
    const pre = dom('pre','book-code');
    const code = dom('code');
    block.body.split('\n').forEach((line,index) => {
      if (index) code.append('\n');
      code.append(dom('span','book-code-line',line));
    });
    pre.append(code);
    section.append(pre);
  } else if (block.type === 'attachment') {
    if (block.body) section.append(dom('p','reading',block.body));
    if (typeof block.data !== 'string') return section;
    const download = labelButton('Baixar '+(block.filename || 'arquivo'),() => {
      try { downloadAttachment(block); }
      catch { download.textContent = 'Arquivo indisponível'; }
    });
    section.append(download);
  } else if (block.type === 'github' || block.type === 'link') {
    const url = bookLink(block.url,block.type === 'github');
    if (url) {
      const link = dom('a','button',block.type === 'github' ? 'Abrir no GitHub' : 'Abrir material');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      section.append(link);
    }
    if (block.body) section.append(dom('p','reading',block.body));
  } else if (block.type === 'checklist') {
    const list = dom('ul','book-checklist');
    const progress = readProgress(key);
    const lines = block.body.split('\n').map(line => line.trim()).filter(Boolean);
    lines.forEach((text,index) => {
      const row = dom('li');
      const label = dom('label','option');
      const check = dom('input');
      check.type = 'checkbox';
      check.checked = progress[index] === text;
      check.onchange = () => {
        if (check.checked) progress[index] = text;
        else delete progress[index];
        saveProgress(key,progress);
      };
      label.append(check,text);
      row.append(label);
      list.append(row);
    });
    section.append(list);
  } else {
    section.append(bookText(block.body,block.format === 'markdown'));
    if (block.type === 'exercise') {
      const response = field('Sua resposta', readProgress(key).response, {multiline:true,max:24000});
      response.input.oninput = () => saveProgress(key,{response:response.input.value});
      section.append(response.wrapper,disclosure('Ver resposta comentada',block.answer));
    }
  }
  return section;
}

export function renderBookChapters(root, chapters, progressKey, expanded = false) {
  for (const chapter of chapters) {
    const details = dom(expanded ? 'section' : 'details','book-chapter');
    details.append(dom(expanded ? 'h2' : 'summary','',chapter.title));
    if (chapter.body) details.append(bookText(chapter.body,chapter.format === 'markdown'));
    let slides = [];
    for (const block of Array.isArray(chapter.blocks) ? chapter.blocks : []) {
      if (!block || !Object.hasOwn(types,block.type) || typeof block.body !== 'string') continue;
      if (block.type === 'slide') {
        slides.push(block);
        continue;
      }
      if (slides.length) details.append(slideDeck(slides));
      slides = [];
      const key = progressKey && typeof block.id === 'string'
        ? 'study-book:'+progressKey+':'+block.id
        : null;
      details.append(renderBlock(block,key));
    }
    if (slides.length) details.append(slideDeck(slides));
    root.append(details);
  }
}
