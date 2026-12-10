import { icon, iconNode } from './icons.js';
import { mountBookReader } from './book-reader.js';
import { openBookEditor } from './book-editor.js';
import { bookCover } from './book-media.js';
import { shared } from './config.js';
import { examples } from './examples.js';
import { setPortraits, setPortraitPage } from './portraits.js';
import { mountCommunity } from './community.js';
import { mountFocus, mountStudy } from './study.js';
import { mountStudyProfile } from './study-profile.js';
import { mountExercises } from './exercises.js';
import { mountExerciseSolution, showExerciseIllustrations } from './exercise-solutions.js';
import { mountGoalWall, mountPeople } from './study-people.js';
import { mountCalls } from './calls.js';
import { startStudyClock } from './study-clock.js';
import { mountCode } from './code-studio.js';
import { mountFinodromo } from './finodromo.js';
import { play } from './game.js';
import './studio-effects.js';
import './code-appearance.js';

const $ = (selector, node = document) => node.querySelector(selector);
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const norm = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const kinds = {resumo:['Resumo','file-text',''],exercicio:['Exercício','check','mint'],livro:['Livro','library','peach'],arquivo:['Arquivo','file','']};
const routes = {inicio:'Visão geral',pessoas:'Pessoas',biblioteca:'Biblioteca',guias:'Guias de estudo',exercicios:'Exercícios',jogo:'Arena',estudos:'Biblioteca',cartoes:'Cartões de revisão',agenda:'Agenda',codigo:'Código',finodromo:'finodromo ufop',comunidade:'resenhax do clubexxx',perfil:'Perfil',chamadas:'Chamadas'};
const configured = Boolean(shared.url && shared.key);
const dialog = $('#dialog');
const content = $('#dialog-content');
const view = $('#view');
const filters = {search:'',scope:'',favorites:'',sort:'',tag:''};
let items = [];
let shelves = [];
let libraryFilter = 'all';
const exerciseState = {tab:'public',folder:'',publicFolder:'',search:'',area:'',page:1};
let movedBookId;
const movingBooks = new Set();
let scores = [];
let solved = {};
let resolved = new Set();
let client, session, profile, synced = false, disposeView;
let callAccess;
let loading = configured;
let flightIds = null;
let checkingFlight = false;
let activeBookEditor, studyClock, clockOwner;

const notify = message => { $('#status').textContent = message; };
const heroBrand = '<span class="studio-brand-mark studio-hero-brand"><img src="/molezapura.png" width="2172" height="724" alt="MolezaPura"></span>';
const allItems = () => [...items, ...examples];
const canWrite = () => Boolean(session && profile && synced);
const profileRoute = () => location.hash.match(/^#perfil\/([a-f0-9-]{36})$/i)?.[1]?.toLowerCase();
const currentRoute = () => profileRoute() ? 'perfil' : Object.hasOwn(routes, location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';

function syncStudyClock() {
  const userId = canWrite() ? session.user.id : undefined;
  if (clockOwner === userId) return;
  studyClock?.close();
  studyClock = undefined;
  clockOwner = userId;
  if (userId) studyClock = startStudyClock(client,userId);
}

function open(title, body) {
  dialog.classList.remove('book-reading-dialog','exercise-glass-dialog','exercise-resolved');
  content.innerHTML = '<div class="dialog-header"><h2 id="dialog-title">' + safe(title) + '</h2><button class="button close" type="button" id="close" aria-label="Fechar">' + icon('x') + '</button></div>' + body;
  $('#close').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
}

function card(item) {
  const [label, symbol, tone] = kinds[item.type];
  const exerciseLabel = item.type === 'exercicio' && (item.author ? '@'+item.author : items.includes(item) ? (item.publicExercise ? 'Público' : 'Privado') : 'Exemplo');
  const description = item.type === 'livro' ? (item.chapters.length ? item.chapters.length + (item.chapters.length === 1 ? ' capítulo' : ' capítulos') : 'Sem capítulos') : item.type === 'arquivo' ? item.filename : item.body;
  const book = item.type === 'livro';
  const art = book ? '<div class="book-card-art">'+bookCover(item).outerHTML+'</div>' : '<span class="tile ' + tone + '">' + icon(symbol) + '</span>';
  return '<article class="card' + (book ? ' book-card' : '') + '"><div class="card-top">' + art + '<span class="badge">' + (item.favorite ? '★ · ' : '') + label + '</span></div><div><div class="meta">' + safe(item.subject) + ' · ' + safe(item.scope) + (exerciseLabel ? ' · '+safe(exerciseLabel) : '') + '</div><h3>' + safe(item.title) + '</h3><p>' + safe(description.slice(0, 125)) + (description.length > 125 ? '…' : '') + '</p></div><button class="button" data-open="' + safe(item.id) + '">' + ({exercicio:'Praticar',arquivo:'Abrir arquivo',livro:'Ler livro',resumo:'Ler resumo'}[item.type]) + '</button>' + (book && items.includes(item) ? '<button class="button book-card-edit" data-edit-book="'+safe(item.id)+'">Editar</button>' : '') + '</article>';
}

function paintExerciseProgress(button) {
  const marked = resolved.has(button.dataset.exerciseProgress);
  button.setAttribute('aria-pressed',String(marked));
  button.textContent = marked ? 'Resolvido' : 'Marcar como resolvido';
  button.title = marked ? 'Desmarcar como resolvido' : 'Marcar como resolvido';
  button.closest('.exercise-glass,.exercise-glass-dialog')?.classList.toggle('exercise-resolved',marked);
}

function syncExerciseProgress(id) {
  for (const button of document.querySelectorAll('[data-exercise-progress]')) {
    if (button.dataset.exerciseProgress === id) paintExerciseProgress(button);
  }
}

function mountExerciseProgress(root,item) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button exercise-progress';
  button.dataset.exerciseProgress = item.id;
  const status = document.createElement('span');
  status.className = 'exercise-progress-status';
  status.setAttribute('role','status');
  root.append(button,status);
  paintExerciseProgress(button);
  button.onclick = async () => {
    const userId = session?.user.id;
    if (!userId) return;
    const marked = !resolved.has(item.id);
    button.disabled = true;
    status.textContent = '';
    try {
      const {error} = await client.from('personal_answers').upsert(
        {user_id:userId,exercise_id:item.id,resolved:marked},
        {onConflict:'user_id,exercise_id'}
      );
      if (error) throw error;
      if (session?.user.id !== userId) return;
      if (marked) resolved.add(item.id);
      else resolved.delete(item.id);
      syncExerciseProgress(item.id);
    } catch {
      status.textContent = 'Não foi possível salvar o progresso. Tente novamente.';
    } finally {
      button.disabled = false;
    }
  };
}

function showExerciseCards(target,entries) {
  showCards(target,entries);
  target.querySelectorAll('article.card').forEach((card,index) => {
    const item = entries[index];
    card.classList.add('exercise-glass');
    const button = card.querySelector('[data-open]');
    const controls = document.createElement('div');
    controls.className = 'exercise-card-actions';
    button.before(controls);
    controls.append(button);
    if (item.sourceTitle) {
      const source = document.createElement('p');
      source.className = 'meta';
      source.textContent = item.sourceTitle;
      controls.before(source);
    }
    mountExerciseProgress(controls,item);
    mountExerciseSolution(controls,client,item);
  });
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
  syncStudyClock();
  document.body.classList.toggle('study-profile-full',canWrite() && page === 'perfil');
  document.body.classList.toggle('workspace-full', canWrite() && (page === 'codigo' || page === 'comunidade'));
  document.body.classList.toggle('code-full', canWrite() && page === 'codigo');
  document.body.classList.toggle('calls-full',canWrite() && page === 'chamadas');
  $('#location').innerHTML = 'Espaço de estudos <span>/</span> ' + routes[page];
  document.querySelectorAll('[data-view]').forEach(link => {
    if (link.dataset.view === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('#account-name').textContent = profile?.username || 'Minha conta';
  $('#mode').textContent = session ? 'Meu perfil' : 'Entrar';
  $('#account').setAttribute('aria-label',canWrite() ? 'Meu perfil' : 'Minha conta');
  $('.sidebar nav').hidden = !canWrite();
  $('[data-view="chamadas"]').hidden = !canWrite();
  $('#add').hidden = !canWrite();
  const showFaces = canWrite() && page === 'inicio';
  $('#portrait-toggle').hidden = !showFaces;
  setPortraitPage(showFaces);
  if (!canWrite()) {
    view.innerHTML = '<section class="hero"><div class="hero-copy"><h1>Estúdio Pessoal</h1><p>' + (loading ? 'Carregando sua conta…' : configured ? 'Entre para acessar seu espaço privado de estudos.' : 'O banco de dados ainda precisa ser conectado para abrir os cadastros.') + '</p>' + (loading || !configured ? '' : '<button class="button primary" id="start-account">' + (session ? 'Continuar para meu perfil' : 'Entrar ou criar conta') + '</button>') + '</div></section>';
    const button = $('#start-account');
    view.querySelector('.hero-copy').insertAdjacentHTML('afterbegin',heroBrand);
    if (button) button.onclick = () => account();
    return;
  }
  if (page === 'estudos') {
    location.replace('#biblioteca');
    return;
  }
  if (page === 'cartoes' || page === 'agenda') {
    disposeView = mountStudy(view,client,page === 'cartoes' ? 'flashcard' : 'task');
    return;
  }
  if (page === 'pessoas') {
    disposeView = mountPeople(view,client);
    return;
  }
  if (page === 'chamadas') {
    disposeView = mountCalls(view,client,callAccess,session.user.id);
    return;
  }
  if (page === 'perfil') {
    const userId = profileRoute() || session.user.id;
    disposeView = mountStudyProfile(view,client,{
      userId,viewer:session.user.id,flushClock:() => studyClock.flush(),
      loadBooks:() => queryAll(() => client.from('personal_materials').select('id,title:payload->>title,subject:payload->>subject,cover:payload->>cover')
        .eq('user_id',userId).eq('public_book',true).order('created_at',{ascending:false}).order('id')),
      addBook:addShelfBook,openBook:id => openPublicBook(userId,id),
      account:() => account(),avatar:profileEditor
    });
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
  if (page === 'exercicios') {
    disposeView = mountExercises(view,client,{
      own:() => items.filter(item => item.type === 'exercicio'),
      examples:examples.filter(item => item.type === 'exercicio'),
      showCards:showExerciseCards,createExercise:editor,loadAll:queryAll,state:exerciseState,
      onFolderRemoved:id => {
        items = items.map(item => item.exerciseFolderId === id ? {...item,exerciseFolderId:null} : item);
      }
    });
    return;
  }
  if (page === 'jogo') {
    view.innerHTML = '<div class="page-heading"><h1>Arena</h1><p>Pilote um vaga-lume entre cristais e dispute o recorde.</p></div><div id="game"></div>';
    disposeView = play($('#game'), scores, canWrite(), saveScore, session.user.id);
    return;
  }

  const books = items.filter(item => item.type === 'livro');
  if (page === 'guias') {
    view.innerHTML = '<header class="page-heading"><h1>Guias de estudo</h1><p>Planeje suas sessões e pratique estratégias de revisão.</p></header><div class="grid" id="study-guides"></div><section id="personal-materials" hidden><div class="section-heading"><h2>Meus resumos e arquivos</h2></div><div class="grid" id="study-materials"></div></section>';
    showCards($('#study-guides'),examples);
    const personal = items.filter(item => ['resumo','arquivo'].includes(item.type));
    if (personal.length) {
      $('#personal-materials').hidden = false;
      showCards($('#study-materials'),personal);
    }
    return;
  }
  const entries = page === 'biblioteca' ? books : allItems();
  if (page === 'inicio') {
    const correctAnswers = entries.filter(item => item.type === 'exercicio' &&
      Number.isInteger(item.answer) && Object.hasOwn(solved,item.id) && solved[item.id] === item.answer).length;
    const stats = [[entries.length,'Materiais','library',''],[new Set(entries.map(item => item.subject)).size,'Matérias','book','peach'],[correctAnswers,'Exercícios acertados','check','mint']];
    view.innerHTML = '<section class="hero"><div class="hero-copy"><h1>Seu espaço de estudos</h1><p>Da faculdade aos estudos por conta própria. Encontre seus materiais, faça exercícios e monte seus próprios livros.</p><a class="button primary" href="#biblioteca">Abrir biblioteca</a></div></section><div class="stats">' + stats.map(([count,label,symbol,tone]) => '<div class="stat"><span class="tile ' + tone + '">' + icon(symbol) + '</span><div><strong>' + count + '</strong><small>' + label + '</small></div></div>').join('') + '</div><section><div class="section-heading"><div><h2>Meus livros</h2><p>' + (books.length ? 'Livros adicionados recentemente.' : 'Crie seu primeiro livro ou veja os guias de estudo.') + '</p></div><a class="button" href="#biblioteca">Ver tudo</a></div><div class="grid" id="cards"></div></section>';
    $('#cards').closest('section').insertAdjacentHTML('beforebegin','<div class="quick-links"><a class="card" href="#cartoes"><span class="tile mint">' + icon('calendar') + '</span><strong>Cartões de revisão</strong><small>Revise por assunto</small></a><a class="card" href="#codigo"><span class="tile peach">' + icon('code') + '</span><strong>Estúdio de código</strong><small>Projetos e arquivos compartilhados</small></a></div>');
    const scene = document.createElement('div');
    scene.className = 'studio-orbit-scene';
    scene.setAttribute('aria-hidden','true');
    scene.innerHTML = '<div class="studio-orbit-system"><i></i><i></i><i></i><b></b></div>';
    view.querySelector('.hero').prepend(scene);
    view.querySelector('.hero-copy').insertAdjacentHTML('afterbegin',heroBrand);
    showCards($('#cards'),books.slice(0,3));
    const wall = document.createElement('section');
    wall.className = 'study-goal-wall';
    view.querySelector('.stats').after(wall);
    mountGoalWall(wall,client);
    return;
  }

  view.innerHTML = '<div class="page-heading"><h1>' + routes[page] + '</h1><p>' + (page === 'biblioteca' ? 'Encontre seus livros por título, matéria ou etiqueta.' : 'Pratique com questões comentadas.') + '</p></div><div class="filters"><input type="search" id="search" placeholder="Buscar por título ou matéria" aria-label="Buscar por título ou matéria"><select id="scope" aria-label="Área"><option value="">Todas as áreas</option><option>Faculdade</option><option>Estudo pessoal</option></select>' + (page === 'biblioteca' ? '<select id="tag" aria-label="Etiqueta"><option value="">Todas as etiquetas</option>' + [...new Set(entries.flatMap(item => item.tags || []))].sort((a,b) => a.localeCompare(b,'pt-BR')).map(tag => '<option>' + safe(tag) + '</option>').join('') + '</select><select id="favorites" aria-label="Favoritos"><option value="">Todos os livros</option><option value="yes">Só favoritos</option></select><select id="sort" aria-label="Ordenação"><option value="">Mais recentes</option><option value="title">Título A–Z</option><option value="subject">Por matéria</option></select>' : '') + '</div><div class="grid" id="cards"></div>';
  if (page === 'biblioteca' && studyClock) {
    const focus = document.createElement('div');
    view.querySelector('.filters').before(focus);
    disposeView = mountFocus(focus,studyClock);
  }
  if (page === 'biblioteca') {
    const toolbar = document.createElement('div');
    toolbar.className = 'library-toolbar';
    toolbar.innerHTML = '<div class="shelf-options" role="group" aria-label="Exibir na biblioteca"></div><button class="button" id="new-shelf">Nova estante</button>';
    for (const [value,label] of [['all','Tudo'],['loose','Só avulsos'],['shelves','Só estantes']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button shelf-option';
      button.setAttribute('aria-pressed',String(libraryFilter === value));
      button.textContent = label;
      button.onclick = () => {
        libraryFilter = value;
        for (const option of toolbar.querySelectorAll('.shelf-option')) option.setAttribute('aria-pressed',String(option === button));
        update();
      };
      toolbar.firstElementChild.append(button);
    }
    toolbar.querySelector('#new-shelf').onclick = createShelf;
    view.querySelector('.filters').after(toolbar);
  }
  const update = () => {
    const matching = entries.filter(item =>
      (!filters.scope || item.scope === filters.scope) &&
      (page !== 'biblioteca' || ((!filters.favorites || item.favorite) && (!filters.tag || item.tags?.includes(filters.tag)))) &&
      norm([item.title,item.subject,item.filename || '',...(item.tags || [])].join(' ')).includes(norm(filters.search.trim()))
    );
    if (page === 'biblioteca' && filters.sort) {
      matching.sort((a,b) => a[filters.sort].localeCompare(b[filters.sort],'pt-BR'));
    }
    if (page === 'biblioteca') drawLibrary($('#cards'),matching);
    else showCards($('#cards'),matching);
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

function drawLibrary(root,books) {
  root.className = 'library-collection';
  root.replaceChildren();
  let dragged;
  const sections = [
    ...(libraryFilter !== 'shelves' ? [{id:null,name:'Livros avulsos'}] : []),
    ...(libraryFilter !== 'loose' ? shelves : [])
  ];
  for (const shelf of sections) {
    const entries = books.filter(book => (book.shelfId || null) === shelf.id);
    const section = document.createElement('section');
    section.className = 'library-shelf';
    section.innerHTML = '<header class="section-heading"><div><h2></h2><p class="meta"></p></div><button class="button" type="button"></button></header><div class="grid"></div>';
    section.querySelector('h2').textContent = shelf.name;
    section.querySelector('p').textContent = entries.length+' '+(entries.length === 1 ? 'livro' : 'livros');
    const create = section.querySelector('button');
    create.textContent = shelf.id ? 'Novo livro nesta estante' : 'Novo livro avulso';
    create.onclick = () => editor({type:'livro',shelfId:shelf.id});
    if (shelf.id) {
      const actions = document.createElement('div');
      actions.className = 'shelf-actions';
      create.before(actions);
      actions.append(create,deleteButton('Apagar estante',shelf.name,() => deleteShelf(shelf)));
    }
    const grid = section.querySelector('.grid');
    showCards(grid,entries);
    if (!entries.length) grid.querySelector('.empty').textContent = filters.search || filters.scope || filters.tag || filters.favorites
      ? 'Nenhum livro corresponde aos filtros.' : shelf.id ? 'Arraste um livro para cá ou escreva um novo.' : 'Nenhum livro avulso.';
    grid.querySelectorAll('.book-card').forEach((card,index) => {
      const book = entries[index];
      card.draggable = true;
      for (const image of card.querySelectorAll('img')) image.draggable = false;
      if (book.id === movedBookId) card.classList.add('book-landed');
      const move = document.createElement('button');
      move.type = 'button';
      move.className = 'button book-card-move';
      move.textContent = 'Mover';
      move.setAttribute('aria-label','Mover '+book.title);
      move.onclick = () => moveBook(book);
      const actions = document.createElement('div');
      actions.className = 'shelf-actions';
      actions.append(move,deleteButton('Apagar livro',book.title,() => deleteMaterial(book)));
      card.append(actions);
      card.ondragstart = event => {
        if (movingBooks.has(book.id)) { event.preventDefault(); return; }
        dragged = book;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain',book.id);
        requestAnimationFrame(() => { if (dragged === book) card.classList.add('is-dragging'); });
      };
      card.ondragend = () => {
        dragged = undefined;
        card.classList.remove('is-dragging');
        for (const target of root.querySelectorAll('.is-drop-target')) target.classList.remove('is-drop-target');
      };
    });
    section.ondragover = event => {
      if (!dragged || (dragged.shelfId || null) === shelf.id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      section.classList.add('is-drop-target');
    };
    section.ondragleave = event => {
      if (!(event.relatedTarget instanceof Node) || !section.contains(event.relatedTarget)) section.classList.remove('is-drop-target');
    };
    section.ondrop = async event => {
      if (!dragged || (dragged.shelfId || null) === shelf.id) return;
      event.preventDefault();
      const book = dragged;
      section.classList.remove('is-drop-target');
      section.classList.add('is-receiving');
      try {
        await saveBookLocation(book,shelf.id);
        if (currentRoute() === 'biblioteca') render();
        notify(shelf.id ? 'Livro movido para '+shelf.name+'.' : 'Livro devolvido aos avulsos.');
      } catch (error) {
        section.classList.remove('is-receiving');
        notify(error.message || 'Não foi possível mover o livro.');
      }
    };
    root.append(section);
  }
  movedBookId = undefined;
  if (!sections.length) root.innerHTML = '<p class="empty">Você ainda não criou nenhuma estante.</p>';
}

async function saveBookLocation(book,shelfId) {
  if (movingBooks.has(book.id)) throw Error('Este livro já está sendo movido.');
  const accountId = session.user.id;
  movingBooks.add(book.id);
  try {
    const {data,error} = await client.from('personal_materials').update({shelf_id:shelfId}).eq('id',book.id).select('shelf_id').single();
    if (error) throw error;
    if (session?.user.id !== accountId) return;
    items = items.map(item => item.id === book.id ? {...item,shelfId:data.shelf_id} : item);
    movedBookId = book.id;
  } finally {
    movingBooks.delete(book.id);
  }
}

function createShelf() {
  open('Nova estante','<form id="create-shelf"><label>Nome da estante<input name="name" required maxlength="80" placeholder="Ex.: Programação"></label><button class="button primary" type="submit">Criar estante</button><p class="meta" role="status"></p></form>');
  $('#create-shelf').onsubmit = event => runForm(event,async () => {
    const name = new FormData(event.target).get('name').trim();
    if (!name) throw Error('Informe o nome da estante.');
    const {data,error} = await client.from('book_shelves').insert({name}).select('id,name').single();
    if (error?.code === '23505') throw Error('Já existe uma estante com esse nome.');
    if (error) throw error;
    shelves = [...shelves,data].sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
    if (libraryFilter === 'loose') libraryFilter = 'all';
    dialog.close();
    render();
    notify('Estante criada.');
  });
}

function moveBook(item) {
  const choices = [{id:'',name:'Livros avulsos'},...shelves].map(shelf =>
    '<option value="'+safe(shelf.id)+'"'+((item.shelfId || '')===shelf.id?' selected':'')+'>'+safe(shelf.name)+'</option>').join('');
  open('Mover livro','<p>'+safe(item.title)+'</p><form id="move-book-form"><label>Destino<select name="shelf">'+choices+'</select></label><button class="button primary" type="submit">Mover livro</button><p class="meta" role="status"></p></form>');
  $('#move-book-form').onsubmit = event => runForm(event,async () => {
    const shelfId = new FormData(event.target).get('shelf') || null;
    await saveBookLocation(item,shelfId);
    dialog.close();
    render();
    notify(shelfId?'Livro movido para a estante.':'Livro devolvido aos avulsos.');
  });
}

function deleteButton(label,name,action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button library-delete';
  button.textContent = label;
  button.setAttribute('aria-label',label+' '+name);
  button.onclick = action;
  return button;
}

function confirmDeletion({kind,name,description},remove) {
  if (!canWrite()) return;
  const accountId = session.user.id;
  function step(final) {
    open(final ? 'Confirmação final' : 'Apagar '+kind+'?',
      '<p class="meta">Confirmação '+(final ? '2' : '1')+' de 2</p>'+
      '<p><strong>'+safe(name)+'</strong></p><p>'+safe(description)+'</p>'+
      '<form id="confirm-deletion"><div class="actions"><button class="button" type="button" data-cancel>Cancelar</button>'+
      '<button class="button '+(final ? 'library-delete-final' : 'primary')+'" type="submit">'+
      (final ? 'Apagar '+kind+' definitivamente' : 'Sim, continuar')+
      '</button></div><p class="meta" role="status"></p></form>');
    const form = $('#confirm-deletion');
    const cancel = form.querySelector('[data-cancel]');
    cancel.onclick = () => dialog.close();
    cancel.focus();
    form.onsubmit = event => {
      event.preventDefault();
      if (!final) { step(true); return; }
      return runForm(event,async () => {
        if (session?.user.id !== accountId) throw Error('Entre novamente na sua conta.');
        await remove(accountId);
        if (session?.user.id !== accountId) return;
        if (form.isConnected) dialog.close();
        render();
        notify(kind === 'estante' ? 'Estante apagada. Os livros voltaram para os avulsos.' : 'Exclusão concluída.');
      });
    };
  }
  step(false);
}

function deleteMaterial(item) {
  confirmDeletion({
    kind:item.type === 'livro' ? 'livro' : 'material',
    name:item.title,
    description:'A exclusão é definitiva.'
  },async accountId => {
    const {error} = await client.from('personal_materials').delete().eq('id',item.id).eq('user_id',accountId).select('id').single();
    if (error) throw error;
    if (session?.user.id === accountId) items = items.filter(entry => entry.id !== item.id);
  });
}

function deleteShelf(shelf) {
  confirmDeletion({kind:'estante',name:shelf.name,description:'Os livros da estante voltarão para Livros avulsos.'},async accountId => {
    const {error} = await client.from('book_shelves').delete().eq('id',shelf.id).eq('user_id',accountId).select('id').single();
    if (error) throw error;
    if (session?.user.id !== accountId) return;
    shelves = shelves.filter(entry => entry.id !== shelf.id);
    items = items.map(item => item.shelfId === shelf.id ? {...item,shelfId:null} : item);
    if (libraryFilter === 'shelves') libraryFilter = 'all';
  });
}

function showItem(item) {
  const editable = canWrite() && items.some(entry => entry.id === item.id);
  let body = '<p class="meta">' + safe(item.subject) + ' · ' + safe(item.scope) + '</p>';
  if (item.type === 'exercicio') {
    const openQuestion = item.questionStyle === 'open';
    body += '<div id="exercise-question"><p class="exercise-question-text">'+safe(item.body)+'</p></div>'+
      '<form id="answer">'+(openQuestion
        ? '<label>Minha resposta<textarea name="draft" rows="4" maxlength="12000" placeholder="Espaço para rascunhar sua resolução"></textarea></label>'
        : '<fieldset><legend>Escolha uma alternativa</legend>' + item.options.map((option,index) =>
          '<label class="option"><input required type="radio" name="option" value="'+index+'"'+(solved[item.id] === index ? ' checked' : '')+'>'+safe(option)+'</label>'
        ).join('')+'</fieldset>')+
      '<div class="actions">'+(openQuestion ? '' : '<button class="button primary" type="submit">Conferir resposta</button>')+'</div>'+
      '<p class="feedback" id="feedback" role="status" hidden></p></form>';
  } else if (item.type === 'livro') {
    body = '';
  } else {
    body += '<p class="reading">' + safe(item.body) + '</p>';
    if (item.type === 'arquivo') body += '<button class="button primary" id="download">Baixar ' + safe(item.filename) + '</button>';
  }
  if (item.tags?.length) body += '<p class="meta">' + safe(item.tags.join(' · ')) + '</p>';
  if (editable) body += '<div class="actions">' + (item.type === 'livro' ? '<button class="button" id="move-book">Mover livro</button><button class="button primary" id="share-book">Compartilhar no chat</button><button class="button" id="book-visibility">' + (item.publicBook ? 'Tornar privado' : 'Publicar no perfil') + '</button>' : '') + '<button class="button" id="edit">Editar</button><button class="button" id="remove">Excluir</button></div>';
  open(item.title, body);
  if (item.type === 'livro') {
    mountBookReader(dialog,content,item,session?.user.id+':'+item.id);
  }
  if (item.type === 'exercicio') {
    dialog.classList.add('exercise-glass-dialog');
    const form = $('#answer');
    const openQuestion = item.questionStyle === 'open';
    mountExerciseProgress($('.actions',form),item);
    const showSolution = mountExerciseSolution($('.actions',form),client,item);
    void showExerciseIllustrations($('#exercise-question'),client,item).catch(() => {});
    form.onsubmit = event => runForm(event,async () => {
      if (openQuestion) return;
      const answer = Number(new FormData(event.currentTarget).get('option'));
      const feedback = $('#feedback',form);
      feedback.hidden = false;
      let result = item;
      if (item.remoteExercise) {
        const {data,error} = await client.rpc('grade_public_exercise',{exercise:item.id,choice:answer});
        if (error) throw error;
        result = data;
      } else {
        const {error} = await client.from('personal_answers').upsert({exercise_id:item.id,answer,resolved:true});
        if (error) throw error;
      }
      solved = {...solved,[item.id]:answer};
      resolved.add(item.id);
      syncExerciseProgress(item.id);
      feedback.textContent = answer === result.answer ? 'Resposta certa!' : 'Confira a resposta correta no gabarito.';
      showSolution(result);
      if (currentRoute() === 'inicio') render();
    });
  }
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
      $('#move-book').onclick = () => moveBook(item);
      $('#share-book').onclick = () => shareBook(item);
      $('#book-visibility').onclick = () => changeBookVisibility(item);
    }
    $('#edit').onclick = () => editor(item);
    $('#remove').onclick = () => deleteMaterial(item);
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

function showPublicProfile(userId) {
  if (!canWrite()) return;
  dialog.close();
  const destination = '#perfil/'+userId;
  if (location.hash !== destination) location.hash = destination;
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
  open(book.title,
    (copy ? '<form id="copy-public-book"><button class="button primary">Adicionar à minha biblioteca</button><p class="meta" role="status"></p></form>' : '')+
    '<button type="button" class="button" id="back-to-profile">Voltar ao perfil</button>');
  mountBookReader(dialog,content,book,session.user.id+':'+id);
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
      draftScope:accountId+':',
      async save(record) {
        if (session?.user.id !== accountId) throw Error('Entre novamente na sua conta.');
        const write = {id:record.id,payload:record};
        if (!item.id && !saved && item.shelfId) write.shelf_id = item.shelfId;
        const materials = client.from('personal_materials');
        const request = item.id || saved
          ? materials.update({payload:record}).eq('id',record.id).eq('user_id',accountId)
          : materials.upsert(write);
        const {data,error} = await request.select('id,shelf_id').single();
        if (error) throw error;
        if (session?.user.id !== accountId) throw Error('A conta mudou durante o salvamento.');
        const existing = items.find(entry => entry.id === record.id);
        items = [{...record,shelfId:data.shelf_id,publicBook:existing?.publicBook ?? item.publicBook},...items.filter(entry => entry.id !== record.id)];
        saved = true;
      },
      closed() {
        activeBookEditor = undefined;
        if (saved && currentRoute() !== 'codigo') render();
      }
    });
    return;
  }
  open(item.type === 'exercicio' ? (item.id ? 'Editar exercício' : 'Novo exercício') : 'Editar material', '<form id="editor"><input name="type" type="hidden" value="' + safe(item.type) + '">' + input('title','Título',item.title,'required maxlength="120"') + input('subject','Matéria ou assunto',item.subject,'required maxlength="80"') + input('tags','Etiquetas separadas por vírgula',(item.tags || []).join(', '),'maxlength="240"') + '<label class="option"><input type="checkbox" name="favorite"' + (item.favorite ? ' checked' : '') + '> Marcar como favorito</label>' + '<label>Área<select name="scope"><option>Faculdade</option><option' + (item.scope === 'Estudo pessoal' ? ' selected' : '') + '>Estudo pessoal</option></select></label><div id="fields"></div><button class="button primary">Salvar material</button><p class="meta" role="status"></p></form>');
  const form = $('#editor');
  const fields = $('#fields');
  const type = form.elements.type;
  function drawFields() {
    const kind = type.value;
    fields.innerHTML = area('body', ({exercicio:'Enunciado',livro:'Apresentação',arquivo:'Descrição',resumo:'Resumo'}[kind]),item.body,kind === 'resumo' || kind === 'exercicio' ? 'required' : '');
    if (kind === 'exercicio') {
      fields.innerHTML += Array.from({length:4}, (_, index) => input('option','Alternativa ' + (index + 1),item.options?.[index],'required maxlength="240"')).join('') + '<label>Alternativa correta<select name="answer">' + Array.from({length:4}, (_, index) => '<option value="' + index + '"' + (item.answer === index ? ' selected' : '') + '>' + (index+1) + '</option>').join('') + '</select></label>' + area('explanation','Explicação do gabarito',item.explanation,'required');
    }
    if (kind === 'exercicio') {
      const optionFields = [...fields.querySelectorAll('input[name="option"],select[name="answer"]')];
      fields.insertAdjacentHTML('afterbegin','<label>Tipo de questão<select name="questionStyle"><option value="choice">Múltipla escolha</option><option value="open">Discursiva</option></select></label>');
      const style = form.elements.questionStyle;
      style.value = item.questionStyle === 'open' ? 'open' : 'choice';
      const showOptions = () => {
        for (const field of optionFields) field.disabled = field.closest('label').hidden = style.value === 'open';
      };
      style.onchange = showOptions;
      showOptions();
      fields.insertAdjacentHTML('beforeend','<label>Visibilidade<select name="visibility"><option value="private">Privado · só eu</option><option value="public">Público · pessoas cadastradas</option></select></label><label>Pasta<select name="folder"><option value="">Sem pasta</option></select></label>');
      form.elements.visibility.value = item.publicExercise ? 'public' : 'private';
      const select = form.elements.folder;
      if (item.exerciseFolderId) select.add(new Option('Pasta atual',item.exerciseFolderId,true,true));
      void queryAll(() => client.from('exercise_folders').select('id,name').order('name').order('id')).then(folders => {
        if (!form.isConnected) return;
        const previous = select.value;
        select.replaceChildren(new Option('Sem pasta',''));
        for (const folder of folders) select.add(new Option(folder.name,folder.id));
        select.value = folders.some(folder => folder.id === previous) ? previous : '';
      }).catch(error => { if (form.isConnected) $('[role="status"]',form).textContent = error.message; });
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
      record.questionStyle = data.get('questionStyle');
      record.explanation = text('explanation');
      if (!record.explanation) throw Error('Preencha a explicação do gabarito.');
      if (record.questionStyle !== 'open') {
        record.options = data.getAll('option').map(value => value.trim());
        record.answer = Number(data.get('answer'));
        if (record.options.some(value => !value)) throw Error('Preencha todas as alternativas.');
      }
      if (item.sourceTitle) Object.assign(record,{sourceTitle:item.sourceTitle,sourceBookId:item.sourceBookId,sourceNumber:item.sourceNumber});
      if (item.questionImages && item.body === record.body) record.questionImages = item.questionImages;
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
    const exercise = record.type === 'exercicio' ? {
      public_exercise:data.get('visibility') === 'public',
      exercise_folder_id:data.get('folder') || null
    } : {};
    if (configured) {
      const {error} = await client.from('personal_materials').upsert({id:record.id,payload:record,...exercise}).select('id').single();
      if (error) throw error;
    }
    const next = [{...record,publicBook:item.publicBook,publicExercise:exercise.public_exercise,exerciseFolderId:exercise.exercise_folder_id}, ...items.filter(entry => entry.id !== record.id)];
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
  const [materials, ranking, answers, portraits, savedShelves] = await Promise.all([
    queryAll(() => client.from('personal_materials').select('payload,public_book,shelf_id,public_exercise,exercise_folder_id').eq('user_id',session.user.id).order('created_at',{ascending:false}).order('id')),
    client.from('personal_ranking').select('user_id,name,score').order('score',{ascending:false}).limit(10),
    queryAll(() => client.from('personal_answers').select('exercise_id,answer,resolved').order('exercise_id')),
    queryAll(() => client.from('flight_profiles').select(fields).eq('appears_in_flight',true).order('user_id')),
    queryAll(() => client.from('book_shelves').select('id,name').eq('user_id',session.user.id).order('name').order('id'))
  ]);
  if (ranking.error) throw ranking.error;
  items = materials.map(row => ({...row.payload,publicBook:row.public_book,shelfId:row.shelf_id,publicExercise:row.public_exercise,exerciseFolderId:row.exercise_folder_id}));
  shelves = savedShelves;
  scores = ranking.data;
  solved = Object.fromEntries(answers.map(row => [row.exercise_id,row.answer]));
  resolved = new Set(answers.filter(row => row.resolved).map(row => row.exercise_id));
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

async function refreshCallAccess() {
  const account = session?.user.id;
  if (!account || !profile) return;
  const {data,error} = await client.from('call_access').select('role').eq('user_id',account).maybeSingle();
  if (error || session?.user.id !== account) return;
  const next = data?.role;
  if (callAccess === next) return;
  callAccess = next;
  if (currentRoute() === 'chamadas') render();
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
      callAccess = undefined;
      synced = false;
      items = [];
      shelves = [];
      libraryFilter = 'all';
      scores = [];
      solved = {};
      resolved = new Set();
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
    void refreshCallAccess().catch(() => {});
    if (profile) dialog.close();
    else profileEditor();
  });
}

document.querySelectorAll('[data-icon]').forEach(node => { node.replaceChildren(iconNode(node.dataset.icon)); });
$('#account').onclick = () => canWrite() ? showPublicProfile(session.user.id) : account();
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
        callAccess = undefined;
        synced = false;
        items = [];
        shelves = [];
        libraryFilter = 'all';
        scores = [];
        solved = {};
        resolved = new Set();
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
  setInterval(() => { if (!document.hidden) void refreshCallAccess().catch(() => {}); },15000);
  document.addEventListener('visibilitychange',refreshFlight);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) void refreshCallAccess().catch(() => {}); });
  loading = false;
  render();
  void refreshCallAccess().catch(() => {});
}
