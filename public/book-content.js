import { dom, labelButton } from './tool-ui.js';

const types = {
  note: 'Anotação',
  summary: 'Resumo',
  attachment: 'Arquivo',
  code: 'Código',
  github: 'GitHub',
  slide: 'Slide',
  exercise: 'Exercício',
  link: 'Material externo',
  checklist: 'Checklist'
};
const fields = {
  note: [['body','Anotação']],
  summary: [['body','Resumo']],
  attachment: [['body','Descrição do arquivo (opcional)']],
  code: [['language','Linguagem ou extensão'],['body','Código']],
  github: [['url','URL do repositório, pasta ou arquivo'],['body','Contexto (opcional)']],
  slide: [['body','Conteúdo do slide'],['answer','Notas do apresentador (opcional)']],
  exercise: [['body','Enunciado'],['answer','Resposta e explicação']],
  link: [['url','URL do material'],['body','Descrição (opcional)']],
  checklist: [['body','Itens (um por linha)']]
};
const maxCode = 100000;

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

function move(group, direction) {
  const neighbor = direction < 0 ? group.previousElementSibling : group.nextElementSibling;
  if (!neighbor) return;
  group.parentElement.insertBefore(direction < 0 ? group : neighbor,direction < 0 ? neighbor : group);
  group.querySelector(direction < 0 ? '[data-move-up]' : '[data-move-down]').focus();
}

function orderActions(group, label, remove) {
  const bar = dom('div','actions');
  const up = labelButton('Subir '+label,() => move(group,-1));
  const down = labelButton('Descer '+label,() => move(group,1));
  up.dataset.moveUp = '';
  down.dataset.moveDown = '';
  bar.append(up,down,labelButton('Remover '+label,remove));
  return bar;
}

export function editBookChapters(root, chapters, notify) {
  const list = dom('div','book-chapters-editor');
  root.append(list,labelButton('Adicionar capítulo',() => addChapter({})));
  function addChapter(chapter) {
    const group = dom('fieldset','book-chapter-editor');
    const title = field('Título do capítulo',chapter.title,{required:true});
    const body = field('Introdução do capítulo (opcional)',chapter.body,{multiline:true,max:24000});
    const blocks = dom('div','book-blocks-editor');
    group.append(dom('legend','','Capítulo'), title.wrapper, body.wrapper, blocks);
    const selector = dom('select');
    selector.setAttribute('aria-label','Tipo de conteúdo');
    for (const [type,label] of Object.entries(types)) {
      const option = dom('option','',label);
      option.value = type;
      selector.append(option);
    }
    const toolbar = dom('div','actions');
    toolbar.append(selector,labelButton('Adicionar conteúdo',() => addBlock({type:selector.value},true)));
    group.append(toolbar,orderActions(group,'capítulo',() => {
      if (list.children.length > 1) group.remove();
      else notify('O livro precisa ter pelo menos um capítulo.');
    }));
    list.append(group);

    function addBlock(block, focus = false) {
      if (!Object.hasOwn(types,block.type)) return;
      const container = dom('fieldset','book-block-editor');
      const id = block.id || crypto.randomUUID();
      const name = field('Título (opcional)',block.title);
      container.append(dom('legend','',types[block.type]),name.wrapper);
      const inputs = fields[block.type].map(([key,label]) => {
        const {wrapper,input} = field(label,block[key],{
          multiline:key === 'body' || key === 'answer',
          max:key === 'url' ? 2000 : key === 'language' ? 40 : block.type === 'code' ? maxCode : 24000
        });
        if (block.type === 'code' && key === 'body') input.className = 'book-code-input';
        container.append(wrapper);
        return [key,input];
      });
      let upload;
      if (block.type === 'attachment') {
        const label = dom('label','',block.filename ? 'Substituir '+block.filename : 'Escolher arquivo');
        upload = dom('input');
        upload.type = 'file';
        upload.required = !block.filename;
        label.append(upload);
        container.append(label);
      }
      container.append(orderActions(container,'bloco',() => container.remove()));
      container.readBlock = async () => {
        const values = Object.fromEntries(inputs.map(([key,input]) => [key,key === 'body' && block.type === 'code' ? input.value : input.value.trim()]));
        if (block.source) values.source = block.source;
        if (upload) {
          const file = upload.files?.[0];
          if (!file && typeof block.data !== 'string') throw Error('Escolha um arquivo para anexar.');
          if (file?.size > 1048576) throw Error('Cada anexo pode ter até 1 MB.');
          values.filename = file?.name || block.filename;
          values.data = file ? await encodeFile(file) : block.data;
        } else if (Object.hasOwn(values,'url')) {
          const url = bookLink(values.url,block.type === 'github');
          if (!url) throw Error(block.type === 'github' ? 'Informe uma URL HTTPS de um repositório do GitHub.' : 'Informe uma URL HTTPS para o material.');
          values.url = url;
        } else if (!values.body.trim() || (block.type === 'exercise' && !values.answer)) {
          throw Error('Preencha o conteúdo de '+types[block.type].toLowerCase()+'. Exercícios também precisam de uma resposta.');
        }
        return {id,type:block.type,title:name.input.value.trim(),...values};
      };
      blocks.append(container);
      if (focus) name.input.focus();
    }

    for (const block of chapter.blocks || []) addBlock(block);
    group.readChapter = async () => {
      const result = {title:title.input.value.trim(),body:body.input.value.trim(),blocks:await Promise.all([...blocks.children].map(element => element.readBlock()))};
      if (!result.title || (!result.body && !result.blocks.length)) throw Error('Cada capítulo precisa de título e de texto ou pelo menos um bloco.');
      return result;
    };
  }
  for (const chapter of chapters?.length ? chapters : [{}]) addChapter(chapter);
  return () => Promise.all([...list.children].map(element => element.readChapter()));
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
    panel.replaceChildren(dom('h4','',slide.title || 'Slide '+(index+1)),dom('p','reading',slide.body));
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
  section.append(dom('h4','',block.title || types[block.type]));
  if (block.type === 'code') {
    if (block.language || block.source) section.append(dom('p','meta',[block.language,block.source].filter(Boolean).join(' · ')));
    const pre = dom('pre','book-code');
    pre.append(dom('code','',block.body));
    section.append(pre);
    if (navigator.clipboard) section.append(labelButton('Copiar código',async event => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(block.body);
        button.textContent = 'Copiado';
      } catch {
        button.textContent = 'Não foi possível copiar';
      }
    }));
  } else if (block.type === 'attachment') {
    if (block.body) section.append(dom('p','reading',block.body));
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
    section.append(dom('p','reading',block.body));
    if (block.type === 'exercise') {
      const response = field('Sua resposta', readProgress(key).response, {multiline:true,max:24000});
      response.input.oninput = () => saveProgress(key,{response:response.input.value});
      section.append(response.wrapper,disclosure('Ver resposta comentada',block.answer));
    }
  }
  return section;
}

export function renderBookChapters(root, chapters, progressKey) {
  for (const chapter of chapters) {
    const details = dom('details','book-chapter');
    details.append(dom('summary','',chapter.title));
    if (chapter.body) details.append(dom('p','reading',chapter.body));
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
