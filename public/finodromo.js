import { dom, labelButton } from './tool-ui.js';
import { icon, iconNode } from './icons.js';
import { fileGlyph, folderGlyph } from './explorer-icons.js';

const source = 'https://drive.google.com/drive/folders/1548tekfIAGSu8-NSXAir4wflZcM1RbkF';
const normal = value => value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const checkHost = value => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['drive.google.com','docs.google.com','forms.google.com'].includes(url.hostname)) throw Error('Origem não reconhecida.');
  return url;
};

function driveLink(url,label) {
  const link = dom('a','button',label);
  link.prepend(iconNode('external-link'));
  link.href = checkHost(url);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function previewAddress(item) {
  const url = checkHost(item.url);
  const drive = url.pathname.match(/^\/file\/d\/([\w-]+)/);
  if (url.hostname === 'drive.google.com' && drive) return 'https://drive.google.com/file/d/'+drive[1]+'/preview';
  const doc = url.pathname.match(/^\/(document|spreadsheets|presentation)\/d\/([\w-]+)/);
  return url.hostname === 'docs.google.com' && doc ? 'https://docs.google.com/'+doc[1]+'/d/'+doc[2]+'/preview' : '';
}

export function mountFinodromo(root) {
  root.innerHTML = `<section class="ufop-page">
    <header class="page-heading tools-heading"><h1>finodromo ufop</h1><p>Materiais organizados por disciplina e pasta.</p></header>
    <div class="ufop-toolbar"><input type="search" id="ufop-search" placeholder="Buscar arquivo ou disciplina" aria-label="Buscar arquivo ou disciplina"></div>
    <nav class="ufop-path" aria-label="Caminho da pasta"></nav><p class="meta" id="ufop-count" role="status">Carregando acervo…</p>
    <div class="ufop-list"></div>
  </section>
  <dialog class="ufop-preview" aria-labelledby="ufop-preview-title"><div class="dialog-header"><h2 id="ufop-preview-title"></h2><button type="button" class="button close" aria-label="Fechar prévia">${icon('x')}</button></div><div class="ufop-preview-body"></div></dialog>`;
  const get = selector => root.querySelector(selector);
  const nav = get('.ufop-path'), list = get('.ufop-list'), search = get('#ufop-search'), count = get('#ufop-count');
  const dialog = get('.ufop-preview'), pane = get('.ufop-preview-body');
  let tree, trail, index = [], disposed = false;
  get('.ufop-toolbar').append(driveLink(source,'Pasta original'));
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('close',() => pane.replaceChildren());

  function scan(folder,parents) {
    const path = [...parents,folder];
    for (const item of folder.children || []) {
      index.push({item,path,terms:normal([...path.slice(1).map(node => node.name),item.name].join(' '))});
      if (item.kind === 'folder') scan(item,path);
    }
  }

  function select(path) {
    trail = path;
    search.value = '';
    render();
  }

  function preview(item) {
    const url = previewAddress(item);
    get('#ufop-preview-title').textContent = item.name;
    pane.replaceChildren();
    if (url) {
      const frame = dom('iframe','ufop-frame');
      frame.title = 'Prévia de '+item.name;
      frame.src = url;
      pane.append(frame);
    }
    pane.append(driveLink(item.url,'Abrir no Google Drive'));
    dialog.showModal();
  }

  function render() {
    if (!tree) return;
    const terms = normal(search.value.trim()).split(/\s+/).filter(Boolean);
    const current = trail.at(-1);
    nav.replaceChildren();
    for (const [i,folder] of trail.entries()) {
      const button = labelButton(folder.name,() => select(trail.slice(0,i+1)),'ufop-crumb');
      if (i===trail.length-1) button.setAttribute('aria-current','location');
      nav.append(button);
    }

    const results = terms.length ? index.filter(row => terms.every(term => row.terms.includes(term))) :
      (current.children || []).map(item => ({item,path:trail}));
    list.replaceChildren();
    const files = results.filter(row => row.item.kind!=='folder').length;
    const folders = results.length-files;
    count.textContent = terms.length ? results.length+(results.length===1?' resultado':' resultados') :
      folders+(folders===1?' pasta':' pastas')+' · '+files+(files===1?' arquivo':' arquivos') + (trail.length===1 ? ' neste nível' : '');
    if (!results.length) { list.append(dom('p','empty',terms.length?'Nenhum item encontrado.':'Esta pasta está vazia.')); return; }

    for (const {item,path} of results) {
      const isFolder = item.kind === 'folder';
      const card = dom('article','card ufop-item');
      const symbol = dom('span','tile '+(isFolder?'mint':'peach'));
      symbol.append(isFolder ? folderGlyph(item.name) : fileGlyph(item.name));
      symbol.setAttribute('aria-hidden','true');
      const text = dom('div');
      const name = labelButton(item.name,() => isFolder?select([...path,item]):preview(item),'ufop-name');
      const location = terms.length ? path.slice(1).map(folder => folder.name).join(' / ') : '';
      const children = item.children?.length || 0;
      const meta = isFolder ? 'Pasta · '+children+(children===1?' item':' itens') : (item.kind || 'Arquivo');
      text.append(name,dom('p','meta',location ? location+' · '+meta : meta));
      card.append(symbol,text,driveLink(item.url,'Abrir no Drive'));
      list.append(card);
    }
  }

  search.addEventListener('input',render);
  fetch('/finodromo.json').then(response => {
    if (!response.ok) throw Error('Não foi possível carregar o acervo.');
    return response.json();
  }).then(data => {
    if (disposed) return;
    tree = data;
    trail = [tree];
    scan(tree,[]);
    render();
    const total = index.filter(({item}) => item.kind !== 'folder').length;
    get('.page-heading p').textContent = total+' arquivos, organizados por disciplina e pasta.';
  }).catch(error => { if (!disposed) count.textContent = error.message; });

  return () => { disposed = true; dialog.close(); pane.replaceChildren(); };
}
