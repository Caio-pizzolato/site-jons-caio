import { renderBookChapters } from './book-content.js';
import { openBookEditor } from './book-editor.js';
import { bookCover } from './book-media.js';
import { shared } from './config.js';
import { examples } from './examples.js';
import { setPortraits, setPortraitPage } from './portraits.js';
import { mountCommunity } from './community.js';
import { mountStudy } from './study.js';
import { mountCode } from './code-studio.js';
import { mountFinodromo } from './finodromo.js';
import { play } from './game.js';

const paths = {
  book:'<path d="M12 7C8 4 5 4 3 5v14c3-1 6 0 9 2 3-2 6-3 9-2V5c-2-1-5-1-9 2v14"/>',
  home:'<path d="m3 10 9-7 9 7v10H3z M9 20v-6h6v6"/>',
  library:'<path d="M4 4h4v16H4z M10 4h4v16h-4z M16 5l3-1 4 15-3 1z"/>',
  check:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  settings:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  file:'<path d="M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h8"/>',
  chat:'<path d="M4 4h16v12H9l-5 4V4z M8 9h8m-8 3h5"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h3"/>',
  code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-14-4 16"/>',
  game:'<path d="M8 7h8c3 0 4 2 5 6l1 4c0 2-2 3-4 1l-3-3H9l-3 3c-2 2-4 1-4-1l1-4c1-4 2-6 5-6z M6 11h5m-2.5-2.5v5M16 11h.01m3 2h.01"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const $ = (selector, node = document) => node.querySelector(selector);
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const norm = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const kinds = {resumo:['Resumo','book',''],exercicio:['Exercício','check','mint'],livro:['Livro','library','peach'],arquivo:['Arquivo','file','']};
const routes = {inicio:'Visão geral',biblioteca:'Biblioteca',exercicios:'Exercícios',jogo:'Arena',estudos:'Estudos',codigo:'Código',finodromo:'finodromo ufop',comunidade:'resenhax do clubexxx'};
const configured = Boolean(shared.url && shared.key);
const dialog = $('#dialog');
const content = $('#dialog-content');
const view = $('#view');
const filters = {search:'',scope:'',type:'',favorites:'',sort:'',tag:''};
let items = [];
let scores = [];
let solved = {};
let client, session, profile, synced = false, disposeView;
let loading = configured;
let flightIds = null;
let checkingFlight = false;
let activeBookEditor;

const notify = message => { $('#status').textContent = message; };
const allItems = () => [...items, ...examples];
const canWrite = () => Boolean(session && profile && synced);
const currentRoute = () => Object.hasOwn(routes, location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';

function open(title, body) {
  content.innerHTML = '<div class="dialog-header"><h2 id="dialog-title">' + safe(title) + '</h2><button class="button close" type="button" id="close" aria-label="Fechar">×</button></div>' + body;
  $('#close').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
}

function card(item) {
  const [label, symbol, tone] = kinds[item.type];
  const description = item.type === 'livro' ? (item.chapters.length ? item.chapters.length + (item.chapters.length === 1 ? ' capítulo' : ' capítulos') : 'Sem capítulos') : item.type === 'arquivo' ? item.filename : item.body;
  const book = item.type === 'livro';
  const art = book ? '<div class="book-card-art">'+bookCover(item).outerHTML+'</div>' : '<span class="tile ' + tone + '">' + icon(symbol) + '</span>';
  return '<article class="card' + (book ? ' book-card' : '') + '"><div class="card-top">' + art + '<span class="badge">' + (item.favorite ? '★ · ' : '') + label + '</span></div><div><div class="meta">' + safe(item.subject) + ' · ' + safe(item.scope) + '</div><h3>' + safe(item.title) + '</h3><p>' + safe(description.slice(0, 125)) + (description.length > 125 ? '…' : '') + '</p></div><button class="button" data-open="' + safe(item.id) + '">' + ({exercicio:'Praticar',arquivo:'Abrir arquivo',livro:'Ler livro',resumo:'Ler resumo'}[item.type]) + '</button>' + (book && items.includes(item) ? '<button class="button book-card-edit" data-edit-book="'+safe(item.id)+'">Editar</button>' : '') + '</article>';
}

function showCards(target, entries) {
  target.innerHTML = entries.length ? entries.map(card).join('') : '<p class="empty">Nenhum material encontrado.</p>';
  target.querySelectorAll('[data-open]').forEach(button => {
    button.onclick = () => showItem(entries.find(item => item.id === button.dataset.open));
  });
  target.querySelectorAll('[data-edit-book]').forEach(button => {
    button.onclick = () => editor(entries.find(item => item.id === button.dataset.editBook));
  });
}

function render() {
  disposeView?.();
  disposeView = undefined;
  const page = currentRoute();
  document.body.classList.toggle('workspace-full', canWrite() && (page === 'codigo' || page === 'comunidade'));
  document.body.classList.toggle('code-full', canWrite() && page === 'codigo');
  $('#location').innerHTML = 'Espaço de estudos <span>/</span> ' + routes[page];
  document.querySelectorAll('[data-view]').forEach(link => {
    if (link.dataset.view === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('#account-name').textContent = profile?.username || 'Minha conta';
  $('#mode').textContent = session ? 'Meu perfil' : 'Entrar';
  $('.sidebar nav').hidden = !canWrite();
  $('#add').hidden = !canWrite();
  const showFaces = canWrite() && page === 'inicio';
  $('#portrait-toggle').hidden = !showFaces;
  setPortraitPage(showFaces);
  if (!canWrite()) {
    view.innerHTML = '<section class="hero"><div class="hero-copy"><h1>Estúdio Pessoal</h1><p>' + (loading ? 'Carregando sua conta…' : configured ? 'Entre para acessar seu espaço privado de estudos.' : 'O banco de dados ainda precisa ser conectado para abrir os cadastros.') + '</p>' + (loading || !configured ? '' : '<button class="button primary" id="start-account">' + (session ? 'Continuar para meu perfil' : 'Entrar ou criar conta') + '</button>') + '</div></section>';
    const button = $('#start-account');
    if (button) button.onclick = () => account();
    return;
  }
  if (page === 'estudos') {
    disposeView = mountStudy(view,client,session.user.id,{openBooks:showMyBooks,findProfiles:showPeople});
    return;
  }
  if (page === 'codigo') {
    disposeView = mountCode(view,client,session.user.id,addLiveCodeToBook);
    return;
  }
  if (page === 'finodromo') {
    disposeView = mountFinodromo(view);
    return;
  }
  if (page === 'comunidade') {
    disposeView = mountCommunity(view,client,session.user.id,showPublicProfile);
    return;
  }
  if (page === 'jogo') {
    view.innerHTML = '<div class="page-heading"><h1>Arena</h1><p>Pilote um vaga-lume entre cristais e dispute o recorde.</p></div><div id="game"></div>';
    disposeView = play($('#game'), scores, canWrite(), saveScore, session.user.id);
    return;
  }

  const entries = allItems();
  if (page === 'inicio') {
    const stats = [[entries.length,'Materiais','library',''],[new Set(entries.map(item => item.subject)).size,'Matérias','book','peach'],[entries.filter(item => item.type === 'exercicio' && solved[item.id] === item.answer).length,'Exercícios acertados','check','mint']];
    view.innerHTML = '<section class="hero"><div class="hero-copy"><h1>Seu espaço para<br>aprender mais.</h1><p>Da faculdade aos estudos por conta própria. Encontre seus materiais, faça exercícios e monte seus próprios livros.</p><a class="button primary" href="#biblioteca">Abrir biblioteca</a></div><div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><b>' + icon('book') + '</b><em>✦</em><em>✧</em></div></section><div class="stats">' + stats.map(([count,label,symbol,tone]) => '<div class="stat"><span class="tile ' + tone + '">' + icon(symbol) + '</span><div><strong>' + count + '</strong><small>' + label + '</small></div></div>').join('') + '</div><section><div class="section-heading"><div><h2>Na biblioteca</h2><p>' + (items.length ? 'Materiais adicionados recentemente.' : 'Materiais de exemplo para começar.') + '</p></div><a class="button" href="#biblioteca">Ver tudo</a></div><div class="grid" id="cards"></div></section>';
    $('#cards').closest('section').insertAdjacentHTML('beforebegin','<div class="quick-links"><a class="card" href="#estudos"><span class="tile mint">' + icon('calendar') + '</span><strong>Painel de estudos</strong><small>Agenda, cartões e foco</small></a><a class="card" href="#codigo"><span class="tile peach">' + icon('code') + '</span><strong>Estúdio de código</strong><small>Projetos e arquivos compartilhados</small></a></div>');
    showCards($('#cards'), entries.slice(0, 3));
    return;
  }

  view.innerHTML = '<div class="page-heading"><h1>' + routes[page] + '</h1><p>' + (page === 'biblioteca' ? 'Encontre resumos, livros, arquivos e exercícios por matéria.' : 'Pratique com questões comentadas.') + '</p></div><div class="filters"><input type="search" id="search" placeholder="Buscar por título ou matéria" aria-label="Buscar por título ou matéria"><select id="scope" aria-label="Área"><option value="">Todas as áreas</option><option>Faculdade</option><option>Estudo pessoal</option></select>' + (page === 'biblioteca' ? '<select id="type" aria-label="Tipo de material"><option value="">Todos os tipos</option>' + Object.entries(kinds).map(([key,[label]]) => '<option value="' + key + '">' + label + '</option>').join('') + '</select><select id="tag" aria-label="Etiqueta"><option value="">Todas as etiquetas</option>' + [...new Set(entries.flatMap(item => item.tags || []))].sort((a,b) => a.localeCompare(b,'pt-BR')).map(tag => '<option>' + safe(tag) + '</option>').join('') + '</select><select id="favorites" aria-label="Favoritos"><option value="">Todos os materiais</option><option value="yes">Só favoritos</option></select><select id="sort" aria-label="Ordenação"><option value="">Mais recentes</option><option value="title">Título A–Z</option><option value="subject">Por matéria</option></select>' : '') + '</div><div class="grid" id="cards"></div>';
  const update = () => {
    const matching = entries.filter(item =>
      (page === 'exercicios' ? item.type === 'exercicio' : !filters.type || item.type === filters.type) &&
      (!filters.scope || item.scope === filters.scope) &&
      (page !== 'biblioteca' || ((!filters.favorites || item.favorite) && (!filters.tag || item.tags?.includes(filters.tag)))) &&
      norm([item.title,item.subject,item.filename || '',...(item.tags || [])].join(' ')).includes(norm(filters.search.trim()))
    );
    if (page === 'biblioteca' && filters.sort) {
      matching.sort((a,b) => a[filters.sort].localeCompare(b[filters.sort],'pt-BR'));
    }
    showCards($('#cards'),matching);
  };
  for (const key of Object.keys(filters)) {
    const input = $('#' + key);
    if (!input) continue;
    input.value = filters[key];
    if (input instanceof HTMLSelectElement && input.selectedIndex < 0) { input.selectedIndex = 0; filters[key] = ''; }
    input.oninput = () => { filters[key] = input.value; update(); };
  }
  update();
}

function showItem(item) {
  const editable = canWrite() && items.some(entry => entry.id === item.id);
  let body = '<p class="meta">' + safe(item.subject) + ' · ' + safe(item.scope) + '</p>';
  if (item.type === 'exercicio') {
    body += '<p class="reading">' + safe(item.body) + '</p><form id="answer"><fieldset><legend>Escolha uma alternativa</legend>' + item.options.map((option, index) => '<label class="option"><input required type="radio" name="option" value="' + index + '"' + (solved[item.id] === index ? ' checked' : '') + '>' + safe(option) + '</label>').join('') + '</fieldset><button class="button primary">Conferir resposta</button><p class="feedback" id="feedback" role="status" hidden></p></form>';
  } else if (item.type === 'livro') {
    body += '<div class="book-reader-cover">'+bookCover(item).outerHTML+'</div><p class="reading">' + safe(item.body) + '</p><div id="book-chapters"></div>';
  } else {
    body += '<p class="reading">' + safe(item.body) + '</p>';
    if (item.type === 'arquivo') body += '<button class="button primary" id="download">Baixar ' + safe(item.filename) + '</button>';
  }
  if (item.tags?.length) body += '<p class="meta">' + safe(item.tags.join(' · ')) + '</p>';
  if (editable) body += '<div class="actions">' + (item.type === 'livro' ? '<button class="button primary" id="share-book">Compartilhar no chat</button><button class="button" id="book-visibility">' + (item.publicBook ? 'Tornar privado' : 'Publicar no perfil') + '</button>' : '') + '<button class="button" id="edit">Editar</button><button class="button" id="remove">Excluir</button></div>';
  open(item.title, body);
  if (item.type === 'livro') {
    const chapters = $('#book-chapters');
    renderBookChapters(chapters,item.chapters,session?.user.id+':'+item.id);
    if (!item.chapters.length) chapters.textContent = 'Este livro ainda não tem capítulos.';
  }
  if (item.type === 'exercicio') $('#answer').onsubmit = async event => {
    event.preventDefault();
    const answer = Number(new FormData(event.target).get('option'));
    const {error} = await client.from('personal_answers').upsert({exercise_id:item.id, answer});
    if (error) { notify('Não foi possível salvar a resposta.'); return; }
    solved = {...solved, [item.id]:answer};
    const feedback = $('#feedback');
    feedback.hidden = false;
    feedback.textContent = (answer === item.answer ? 'Resposta certa! ' : 'Resposta correta: ' + item.options[item.answer] + '. ') + item.explanation;
    if (currentRoute() === 'inicio') render();
  };
  if (item.type === 'arquivo') $('#download').onclick = () => {
    const bytes = Uint8Array.from(atob(item.data), char => char.charCodeAt(0));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], {type:'application/octet-stream'}));
    link.download = item.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };
  if (editable) {
    if (item.type === 'livro') {
      $('#share-book').onclick = () => shareBook(item);
      $('#book-visibility').onclick = () => changeBookVisibility(item);
    }
    $('#edit').onclick = () => editor(item);
    $('#remove').onclick = () => {
      open('Excluir material?', '<p>' + safe(item.title) + '</p><form id="delete"><button class="button primary">Confirmar exclusão</button><p class="meta" role="status"></p></form>');
      $('#delete').onsubmit = event => runForm(event, async () => {
        if (configured) {
          const {error} = await client.from('personal_materials').delete().eq('id', item.id).select('id').single();
          if (error) throw error;
        }
        const next = items.filter(entry => entry.id !== item.id);
        items = next;
        dialog.close();
        render();
        notify('Material excluído.');
      });
    };
  }
}

function showMyBooks() {
  const books = items.filter(item => item.type === 'livro');
  open('Meus livros','<div id="owned-books" class="book-shelf-list"></div><button class="button" id="new-study-book">Criar livro</button>');
  const list = $('#owned-books');
  if (!books.length) list.textContent = 'Você ainda não criou ou adicionou livros.';
  for (const book of books) addShelfBook(list,book,book.publicBook ? 'Público' : 'Privado',() => showItem(book));
  $('#new-study-book').onclick = () => editor({type:'livro'});
}

function addLiveCodeToBook({name,content,project}) {
  if (!content.trim()) { notify('Escreva algum código antes de adicioná-lo a um livro.'); return; }
  const books = items.filter(item => item.type === 'livro');
  const extension = name.split('/').at(-1).split('.');
  const block = {type:'code',title:name,body:content,language:extension.length > 1 ? extension.at(-1).slice(0,40) : '',source:project};
  open('Adicionar código ao livro','<p class="reading">'+safe(name)+'</p><p>O livro recebe uma cópia do código atual. Se o livro estiver público, quem visitar seu perfil poderá ler essa cópia depois que você salvar.</p><form id="attach-live-code"><label>Livro<select name="book"><option value="">Novo livro</option></select></label><label id="attach-chapter" hidden>Capítulo<select name="chapter"></select></label><button class="button primary">Continuar para o livro</button><p class="meta" role="status"></p></form>');
  const form = $('#attach-live-code');
  const bookSelect = form.elements.book;
  const chapterSelect = form.elements.chapter;
  for (const book of books) bookSelect.add(new Option(book.title,book.id));
  function updateChapters() {
    const book = books.find(entry => entry.id === bookSelect.value);
    chapterSelect.replaceChildren(new Option('Novo capítulo',''));
    if (book) book.chapters.forEach((chapter,index) => chapterSelect.add(new Option(chapter.title,String(index))));
    $('#attach-chapter').hidden = !book;
  }
  bookSelect.onchange = updateChapters;
  updateChapters();
  form.onsubmit = event => {
    event.preventDefault();
    const book = books.find(entry => entry.id === bookSelect.value);
    const chapters = [...(book?.chapters || [])];
    if (book && chapterSelect.value !== '') {
      const index = Number(chapterSelect.value);
      const chapter = chapters[index];
      chapters[index] = {...chapter,blocks:[...(chapter.blocks || []),block]};
    } else chapters.push({title:'Código de '+name.split('/').at(-1).slice(0,100),body:'',blocks:[block]});
    editor({...book,type:'livro',chapters,unsaved:true});
  };
}

function addShelfBook(container, book, detail, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'book-shelf-item';
  button.append(bookCover(book));
  const title = document.createElement('strong');
  title.textContent = book.title;
  button.append(title);
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    button.append(small);
  }
  button.onclick = action;
  container.append(button);
}

function addProfileButton(container, title, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button';
  button.textContent = title;
  button.onclick = action;
  container.append(button);
}

function changeBookVisibility(item) {
  const publish = !item.publicBook;
  open(publish ? 'Publicar no perfil' : 'Tornar livro privado',
    '<p>'+safe(item.title)+'</p><p>'+(publish ? 'Pessoas cadastradas poderão ler todo o conteúdo, inclusive os códigos que você adicionou, e salvar uma cópia na biblioteca delas.' : 'O livro sairá do seu perfil. As cópias que outras pessoas já adicionaram continuarão nas bibliotecas delas.')+'</p><form id="book-public-form"><button class="button primary">Confirmar</button><p class="meta" role="status"></p></form>');
  $('#book-public-form').onsubmit = event => runForm(event,async () => {
    const {error} = await client.from('personal_materials').update({public_book:publish})
      .eq('id',item.id).eq('user_id',session.user.id).select('id').single();
    if (error) throw error;
    const updated = {...item,publicBook:publish};
    items = items.map(book => book.id === item.id ? updated : book);
    showItem(updated);
    notify(publish ? 'Livro publicado no perfil.' : 'Livro removido do perfil.');
  });
}

function showPeople() {
  open('Perfis do Estúdio','<label>Buscar por nome de usuário<input id="people-search" type="search" maxlength="24"></label><div id="people-list" class="profile-results"></div><p id="people-status" class="meta" role="status"></p>');
  const search = $('#people-search');
  const list = $('#people-list');
  const status = $('#people-status');
  let request = 0;
  async function load(after = '') {
    const latest = ++request;
    const name = search.value.trim().toLowerCase();
    if (!after) list.replaceChildren();
    if (!/^[a-z0-9_]*$/.test(name)) {
      status.textContent = 'Busque por letras, números ou _.';
      return;
    }
    status.textContent = 'Carregando perfis…';
    let query = client.from('flight_profiles').select('user_id,username').order('username').limit(21);
    if (name) query = query.ilike('username','%'+name.replaceAll('_','\\_')+'%');
    if (after) query = query.gt('username',after);
    const {data,error} = await query;
    if (request !== latest || !list.isConnected) return;
    status.textContent = error ? error.message : data.length ? '' : 'Nenhum perfil encontrado.';
    if (error) return;
    for (const person of data.slice(0,20)) addProfileButton(list,'@'+person.username,() => showPublicProfile(person.user_id));
    if (data.length > 20) addProfileButton(list,'Mais perfis',event => {
      event.currentTarget.remove();
      void load(data[19].username);
    });
  }
  search.oninput = () => void load();
  void load();
}

async function showPublicProfile(userId) {
  if (!canWrite()) return;
  open('Perfil','<p id="public-profile-status" class="meta" role="status">Carregando perfil…</p><div id="public-profile-books" class="book-shelf-list"></div>');
  const list = $('#public-profile-books');
  const status = $('#public-profile-status');
  try {
    const [person,books] = await Promise.all([
      client.from('flight_profiles').select('user_id,username,avatar').eq('user_id',userId).single(),
      queryAll(() => client.from('personal_materials').select('id,title:payload->>title,subject:payload->>subject,cover:payload->>cover')
        .eq('user_id',userId).eq('public_book',true).order('created_at',{ascending:false}).order('id'))
    ]);
    if (!list.isConnected || !dialog.open) return;
    if (person.error) throw person.error;
    const heading = document.createElement('div');
    heading.className = 'public-profile-heading';
    const picture = document.createElement('img');
    picture.src = person.data.avatar;
    picture.alt = '';
    heading.append(picture,'@'+person.data.username);
    list.before(heading);
    status.textContent = books.length ? 'Livros públicos' : 'Nenhum livro público neste perfil.';
    for (const book of books) addShelfBook(list,book,book.subject,() => openPublicBook(userId,book.id));
  } catch (error) {
    if (list.isConnected) status.textContent = error.message;
  }
}

async function openPublicBook(owner, id) {
  open('Livro público','<p id="public-book-status" role="status">Carregando livro…</p>');
  const status = $('#public-book-status');
  const {data,error} = await client.from('personal_materials').select('payload')
    .eq('id',id).eq('user_id',owner).eq('public_book',true).maybeSingle();
  if (!status.isConnected || !dialog.open) return;
  if (error || !data) {
    status.textContent = error?.message || 'Este livro não está mais disponível no perfil.';
    return;
  }
  const book = data.payload;
  const copy = owner !== session.user.id && !items.some(item => item.copiedFrom === id);
  open(book.title,'<p class="meta">'+safe(book.subject)+'</p><div class="book-reader-cover">'+bookCover(book).outerHTML+'</div><p class="reading">'+safe(book.body)+'</p>'+
    '<div id="public-book-chapters"></div>'+
    (copy ? '<form id="copy-public-book"><button class="button primary">Adicionar à minha biblioteca</button><p class="meta" role="status"></p></form>' : '')+
    '<button type="button" class="button" id="back-to-profile">Voltar ao perfil</button>');
  const chapters = $('#public-book-chapters');
  renderBookChapters(chapters,book.chapters,session.user.id+':'+id);
  if (!book.chapters.length) chapters.textContent = 'Este livro ainda não tem capítulos.';
  $('#back-to-profile').onclick = () => showPublicProfile(owner);
  const copyForm = $('#copy-public-book');
  if (copyForm) copyForm.onsubmit = event => runForm(event,async () => {
    const {data:source,error:readError} = await client.from('personal_materials').select('payload')
      .eq('id',id).eq('user_id',owner).eq('public_book',true).maybeSingle();
    if (readError || !source) throw readError || Error('Este livro não está mais disponível no perfil.');
    const {title,subject,scope,body,chapters,tags,cover} = source.payload;
    const record = {id:crypto.randomUUID(),type:'livro',title,subject,scope,body,chapters,tags,cover,copiedFrom:id};
    const {error} = await client.from('personal_materials').insert({id:record.id,payload:record});
    if (error?.code === '23505') {
      await refresh();
      notify('Este livro já está na sua biblioteca.');
    } else if (error) throw error;
    else {
      items = [record,...items];
      notify('Livro adicionado à sua biblioteca.');
    }
    if (dialog.open && copyForm.isConnected) void openPublicBook(owner,id);
  });
}

function shareBook(item) {
  open('Compartilhar livro', '<p class="reading">' + safe(item.title) + '</p><p>Uma cópia dos capítulos e de todo o conteúdo ficará disponível na conversa geral. Só compartilhe o que você quer que os outros participantes leiam.</p><form id="publish-book"><label>Mensagem opcional<textarea name="message" maxlength="2000" rows="3"></textarea></label><button class="button primary">Publicar no chat</button><p class="meta" role="status"></p></form>');
  $('#publish-book').onsubmit = event => runForm(event, async () => {
    const message = new FormData(event.target).get('message').trim();
    const book = {
      title:item.title,
      subject:item.subject,
      introduction:item.body,
      cover:item.cover,
      chapters:item.chapters
    };
    const {error} = await client.from('community_messages').insert({body:message || 'Compartilhou um livro.',book});
    if (error) throw error;
    dialog.close();
    if (currentRoute() === 'comunidade') render();
    else location.hash = '#comunidade';
    notify('Livro publicado em resenhax do clubexxx.');
  });
}

const input = (name, label, value = '', extra = '') => '<label>' + label + '<input name="' + name + '" value="' + safe(value) + '" ' + extra + '></label>';
const area = (name, label, value = '', extra = '') => '<label>' + label + '<textarea name="' + name + '" rows="4" maxlength="24000" ' + extra + '>' + safe(value) + '</textarea></label>';

function editor(item = {}) {
  if (!canWrite()) { account(); return; }
  if (!item.type || item.type === 'livro') {
    if (activeBookEditor) return;
    dialog.close();
    const accountId = session.user.id;
    let saved = false;
    activeBookEditor = openBookEditor(item,{
      async save(record) {
        if (session?.user.id !== accountId) throw Error('Entre novamente na sua conta.');
        const {error} = await client.from('personal_materials').upsert({id:record.id,payload:record}).select('id').single();
        if (error) throw error;
        if (session?.user.id !== accountId) throw Error('A conta mudou durante o salvamento.');
        const existing = items.find(entry => entry.id === record.id);
        items = [{...record,publicBook:existing?.publicBook ?? item.publicBook},...items.filter(entry => entry.id !== record.id)];
        saved = true;
      },
      closed() {
        activeBookEditor = undefined;
        if (saved && currentRoute() !== 'codigo') render();
      }
    });
    return;
  }
  open('Editar material', '<form id="editor"><input name="type" type="hidden" value="' + safe(item.type) + '">' + input('title','Título',item.title,'required maxlength="120"') + input('subject','Matéria ou assunto',item.subject,'required maxlength="80"') + input('tags','Etiquetas separadas por vírgula',(item.tags || []).join(', '),'maxlength="240"') + '<label class="option"><input type="checkbox" name="favorite"' + (item.favorite ? ' checked' : '') + '> Marcar como favorito</label>' + '<label>Área<select name="scope"><option>Faculdade</option><option' + (item.scope === 'Estudo pessoal' ? ' selected' : '') + '>Estudo pessoal</option></select></label><div id="fields"></div><button class="button primary">Salvar material</button><p class="meta" role="status"></p></form>');
  const form = $('#editor');
  const fields = $('#fields');
  const type = form.elements.type;
  function drawFields() {
    const kind = type.value;
    fields.innerHTML = area('body', ({exercicio:'Enunciado',livro:'Apresentação',arquivo:'Descrição',resumo:'Resumo'}[kind]),item.body,kind === 'resumo' || kind === 'exercicio' ? 'required' : '');
    if (kind === 'exercicio') {
      fields.innerHTML += Array.from({length:4}, (_, index) => input('option','Alternativa ' + (index + 1),item.options?.[index],'required maxlength="240"')).join('') + '<label>Alternativa correta<select name="answer">' + Array.from({length:4}, (_, index) => '<option value="' + index + '"' + (item.answer === index ? ' selected' : '') + '>' + (index+1) + '</option>').join('') + '</select></label>' + area('explanation','Explicação do gabarito',item.explanation,'required');
    }
    if (kind === 'arquivo') fields.innerHTML += '<label>' + (item.filename ? 'Substituir ' + safe(item.filename) : 'Arquivo') + ' (até 1 MB)<input name="file" type="file" ' + (item.filename ? '' : 'required') + '></label>';
  }
  drawFields();
  form.onsubmit = event => runForm(event, async () => {
    const data = new FormData(form);
    const text = key => data.get(key).trim();
    const record = {id:item.id || crypto.randomUUID(),type:type.value,title:text('title'),subject:text('subject'),scope:text('scope'),body:text('body')};
    record.tags = [...new Set(text('tags').split(',').map(tag => tag.trim()).filter(Boolean))];
    record.favorite = data.has('favorite');
    if (item.copiedFrom) record.copiedFrom = item.copiedFrom;
    if (!record.title || !record.subject || (['resumo','exercicio'].includes(record.type) && !record.body)) throw Error('Preencha os campos obrigatórios.');
    if (record.type === 'exercicio') {
      Object.assign(record, {options:data.getAll('option').map(value => value.trim()),answer:Number(data.get('answer')),explanation:text('explanation')});
      if (record.options.some(value => !value) || !record.explanation) throw Error('Preencha as alternativas e a explicação.');
    }
    if (record.type === 'arquivo') {
      const file = data.get('file');
      Object.assign(record,{filename:item.filename,data:item.data});
      if (file.name) {
        if (file.size > 1048576) throw Error('Escolha um arquivo de até 1 MB.');
        record.filename = file.name;
        record.data = await new Promise((resolve,reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = () => reject(Error('Não foi possível ler o arquivo.'));
          reader.readAsDataURL(file);
        });
      }
    }
    if (configured) {
      const {error} = await client.from('personal_materials').upsert({id:record.id,payload:record}).select('id').single();
      if (error) throw error;
    }
    const next = [{...record,publicBook:item.publicBook}, ...items.filter(entry => entry.id !== record.id)];
    items = next;
    dialog.close();
    if (currentRoute() !== 'codigo') render();
    notify('Material salvo.');
  });
}

async function runForm(event, task) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('button:not([type="button"])', form);
  const status = $('[role="status"]', form);
  button.disabled = true;
  try { await task(); }
  catch (error) {
    status.textContent = error.name === 'QuotaExceededError' ? 'O armazenamento do navegador está cheio.' : error.message || 'Não foi possível concluir.';
  } finally { button.disabled = false; }
}

const fields = 'user_id,username,avatar,sound';
const accountDomain = '@estudio-pessoal.example.com';
const usernamePattern = /^[a-z0-9_]{3,24}$/;

async function queryAll(build) {
  const results = [];
  for (let offset = 0; ; offset += 20) {
    const {data,error} = await build().range(offset,offset+19);
    if (error) throw error;
    results.push(...data);
    if (data.length < 20) return results;
  }
}

async function refresh() {
  const own = await client.from('flight_profiles').select(fields).eq('user_id',session.user.id).maybeSingle();
  if (own.error) throw own.error;
  profile = own.data;
  if (!profile) return;
  const [materials, ranking, answers, portraits] = await Promise.all([
    queryAll(() => client.from('personal_materials').select('payload,public_book').eq('user_id',session.user.id).order('created_at',{ascending:false}).order('id')),
    client.from('personal_ranking').select('user_id,name,score').order('score',{ascending:false}).limit(10),
    queryAll(() => client.from('personal_answers').select('exercise_id,answer').order('exercise_id')),
    queryAll(() => client.from('flight_profiles').select(fields).eq('appears_in_flight',true).order('user_id'))
  ]);
  if (ranking.error) throw ranking.error;
  items = materials.map(row => ({...row.payload,publicBook:row.public_book}));
  scores = ranking.data;
  solved = Object.fromEntries(answers.map(row => [row.exercise_id,row.answer]));
  flightIds = portraits.map(row => row.user_id).join(',');
  setPortraits(portraits);
  synced = true;
}

async function refreshFlight() {
  if (!canWrite() || checkingFlight || document.hidden) return;
  const userId = session.user.id;
  checkingFlight = true;
  try {
    const visible = () => client.from('flight_profiles').select('user_id').eq('appears_in_flight',true).order('user_id');
    const rows = await queryAll(visible);
    const ids = rows.map(row => row.user_id).join(',');
    if (session?.user.id !== userId || flightIds === ids) return;
    const profiles = await queryAll(() => client.from('flight_profiles').select(fields).eq('appears_in_flight',true).order('user_id'));
    if (session?.user.id !== userId) return;
    flightIds = profiles.map(row => row.user_id).join(',');
    setPortraits(profiles);
  } catch {
    // Keep existing faces visible if the next refresh fails.
  } finally {
    checkingFlight = false;
  }
}

async function saveScore(_name, score) {
  if (!canWrite()) throw Error('Entre no seu perfil para registrar a pontuação.');
  const {error} = await client.rpc('save_personal_score', {new_score:score});
  if (error) throw error;
  const ranking = await client.from('personal_ranking').select('user_id,name,score').order('score',{ascending:false}).limit(10);
  if (ranking.error) throw ranking.error;
  scores = ranking.data;
  return scores;
}

function mediaData(file, allowed, maxBytes, label) {
  if (!file?.size || !allowed.includes(file.type) || file.size > maxBytes) {
    throw Error('Escolha ' + label + ' no formato e tamanho indicados.');
  }
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

function profileEditor() {
  const username = session.user.email.split('@')[0];
  open(profile ? 'Editar foto e áudio' : 'Complete seu perfil',
    '<p>Outras pessoas logadas poderão ver a foto e tocar o áudio que você escolher aqui.</p><form id="profile-editor"><label>Foto JPG, PNG ou WebP (até 250 KB)<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" ' + (profile ? '' : 'required') + '></label><label>Áudio do rosto<select name="soundChoice">' + (profile ? '<option value="keep">Manter áudio atual</option>' : '') + '<option value="default">Você vem almoçar?</option><option value="upload">Enviar meu MP3</option></select></label><label id="mp3" hidden>MP3 (até 1 MB)<input type="file" name="sound" accept="audio/mpeg,.mp3"></label><button class="button primary">Salvar perfil</button><p class="meta" role="status"></p></form><button type="button" class="button" id="profile-back">Voltar</button>');
  const form = $('#profile-editor');
  form.elements.soundChoice.onchange = () => {
    const upload = form.elements.soundChoice.value === 'upload';
    $('#mp3').hidden = !upload;
    form.elements.sound.required = upload;
  };
  $('#profile-back').onclick = () => profile ? account() : dialog.close();
  form.onsubmit = event => runForm(event, async () => {
    const data = new FormData(form);
    const file = data.get('avatar');
    const avatar = file.size ? await mediaData(file,['image/jpeg','image/png','image/webp'],250*1024,'uma foto') : profile?.avatar;
    const choice = data.get('soundChoice');
    const sound = choice === 'upload' ? await mediaData(data.get('sound'),['audio/mpeg','audio/mp3'],1048576,'um MP3') :
      choice === 'keep' ? profile.sound : null;
    const result = await client.from('flight_profiles').upsert({user_id:session.user.id,username,avatar,sound});
    if (result.error) throw result.error;
    await refresh();
    render();
    dialog.close();
  });
}

function account(signingUp = false) {
  if (!client) {
    open('Estúdio Pessoal', '<p>' + (configured ? 'Não foi possível conectar. Recarregue a página para tentar novamente.' : 'O cadastro estará disponível quando o Supabase for configurado.') + '</p>');
    return;
  }
  if (session) {
    open(profile ? 'Meu perfil' : 'Minha conta', '<p>' + safe(session.user.email.split('@')[0]) + '</p><div class="actions"><button class="button primary" id="edit-profile">' + (profile ? 'Editar foto e áudio' : 'Completar perfil') + '</button></div><form id="logout" class="actions"><button class="button">Sair</button><p class="meta" role="status"></p></form>' + (profile && !synced ? '<form id="retry" class="actions"><button class="button">Tentar carregar novamente</button><p class="meta" role="status"></p></form>' : ''));
    $('#edit-profile').onclick = profileEditor;
    const retry = $('#retry');
    if (retry) retry.onsubmit = event => runForm(event, async () => { await refresh(); render(); dialog.close(); });
    $('#logout').onsubmit = event => runForm(event, async () => {
      const {error} = await client.auth.signOut({scope:'local'});
      if (error) throw error;
      session = profile = undefined;
      synced = false;
      items = [];
      scores = [];
      solved = {};
      setPortraits(null);
      dialog.close();
      render();
    });
    return;
  }
  const action = signingUp ? 'Criar conta' : 'Entrar';
  open(action, '<form id="login">' + input('username','Nome de usuário','','required minlength="3" maxlength="24" autocomplete="username"') + '<p class="meta">Use de 3 a 24 letras sem acento, números ou _. Seu nome de usuário aparecerá com o rosto voador e no placar.</p>' + input('password','Senha','','type="password" required minlength="8" maxlength="72" autocomplete="' + (signingUp ? 'new-password' : 'current-password') + '"') + '<button class="button primary">' + action + '</button><p class="meta" role="status"></p></form><button type="button" class="button" id="switch-auth">' + (signingUp ? 'Já tenho conta' : 'Criar conta') + '</button>');
  $('#switch-auth').onclick = () => account(!signingUp);
  $('#login').onsubmit = event => runForm(event, async () => {
    const values = new FormData(event.target);
    const username = values.get('username').trim().toLowerCase();
    if (!usernamePattern.test(username)) throw Error('Confira o formato do nome de usuário.');
    const credentials = {email:username + accountDomain,password:values.get('password')};
    const result = signingUp ? await client.auth.signUp(credentials) : await client.auth.signInWithPassword(credentials);
    if (result.error) throw Error(signingUp ? 'Não foi possível criar a conta. Verifique se o nome está disponível e tente novamente.' : 'Confira o usuário e a senha.');
    if (!result.data.session) throw Error('O cadastro está aguardando a configuração de autenticação.');
    session = result.data.session;
    try { await refresh(); }
    finally { render(); }
    if (profile) dialog.close();
    else profileEditor();
  });
}

document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
$('#account').onclick = () => account();
$('#add').onclick = () => editor({type:'livro'});
window.addEventListener('hashchange', () => { if (location.hash !== '#conteudo') render(); });
render();
if (configured) {
  try {
    const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    client = createClient(shared.url, shared.key);
    client.auth.onAuthStateChange((event, nextSession) => {
      if (session && (event === 'SIGNED_OUT' ||
        (event === 'SIGNED_IN' && nextSession.user.id !== session.user.id))) {
        session = profile = undefined;
        synced = false;
        items = [];
        scores = [];
        solved = {};
        setPortraits(null);
        activeBookEditor?.close(true);
        dialog.close();
        render();
      }
    });
    const {data,error} = await client.auth.getSession();
    if (error) throw error;
    if (data.session?.user.email?.endsWith(accountDomain)) session = data.session;
    if (session) await refresh();
  } catch (error) { notify('Falha ao carregar o espaço compartilhado.'); }
  setInterval(refreshFlight,15000);
  document.addEventListener('visibilitychange',refreshFlight);
  loading = false;
  render();
}
