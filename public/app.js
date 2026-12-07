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
  const description = item.type === 'livro' ? item.chapters.length + ' capítulos' : item.type === 'arquivo' ? item.filename : item.body;
  return '<article class="card"><div class="card-top"><span class="tile ' + tone + '">' + icon(symbol) + '</span><span class="badge">' + (item.favorite ? '★ · ' : '') + label + '</span></div><div><div class="meta">' + safe(item.subject) + ' · ' + safe(item.scope) + '</div><h3>' + safe(item.title) + '</h3><p>' + safe(description.slice(0, 125)) + (description.length > 125 ? '…' : '') + '</p></div><button class="button" data-open="' + safe(item.id) + '">' + ({exercicio:'Praticar',arquivo:'Abrir arquivo',livro:'Ler livro',resumo:'Ler resumo'}[item.type]) + '</button></article>';
}

function showCards(target, entries) {
  target.innerHTML = entries.length ? entries.map(card).join('') : '<p class="empty">Nenhum material encontrado.</p>';
  target.querySelectorAll('[data-open]').forEach(button => {
    button.onclick = () => showItem(entries.find(item => item.id === button.dataset.open));
  });
}

function render() {
  disposeView?.();
  disposeView = undefined;
  const page = currentRoute();
  document.body.classList.toggle('workspace-full', canWrite() && (page === 'codigo' || page === 'comunidade'));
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
    disposeView = mountStudy(view,client,session.user.id);
    return;
  }
  if (page === 'codigo') {
    disposeView = mountCode(view,client,session.user.id);
    return;
  }
  if (page === 'finodromo') {
    disposeView = mountFinodromo(view);
    return;
  }
  if (page === 'comunidade') {
    disposeView = mountCommunity(view,client,session.user.id);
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
    body += '<p class="reading">' + safe(item.body) + '</p>' + item.chapters.map(chapter => '<details><summary>' + safe(chapter.title) + '</summary><p class="reading">' + safe(chapter.body) + '</p></details>').join('');
  } else {
    body += '<p class="reading">' + safe(item.body) + '</p>';
    if (item.type === 'arquivo') body += '<button class="button primary" id="download">Baixar ' + safe(item.filename) + '</button>';
  }
  if (item.tags?.length) body += '<p class="meta">' + safe(item.tags.join(' · ')) + '</p>';
  if (editable) body += '<div class="actions">' + (item.type === 'livro' ? '<button class="button primary" id="share-book">Compartilhar no chat</button>' : '') + '<button class="button" id="edit">Editar</button><button class="button" id="remove">Excluir</button></div>';
  open(item.title, body);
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
    if (item.type === 'livro') $('#share-book').onclick = () => shareBook(item);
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

function shareBook(item) {
  open('Compartilhar livro', '<p class="reading">' + safe(item.title) + '</p><p>Uma cópia dos capítulos ficará disponível na conversa geral. Só compartilhe o que você quer que os outros participantes leiam.</p><form id="publish-book"><label>Mensagem opcional<textarea name="message" maxlength="2000" rows="3"></textarea></label><button class="button primary">Publicar no chat</button><p class="meta" role="status"></p></form>');
  $('#publish-book').onsubmit = event => runForm(event, async () => {
    const message = new FormData(event.target).get('message').trim();
    const book = {
      title:item.title,
      subject:item.subject,
      introduction:item.body,
      chapters:item.chapters.map(({title,body}) => ({title,body}))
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
  open(item.id ? 'Editar material' : 'Novo material', '<form id="editor"><label>Tipo<select name="type" ' + (item.id ? 'disabled' : '') + '>' + Object.entries(kinds).map(([key,[label]]) => '<option value="' + key + '"' + (item.type === key ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>' + input('title','Título',item.title,'required maxlength="120"') + input('subject','Matéria ou assunto',item.subject,'required maxlength="80"') + input('tags','Etiquetas separadas por vírgula',(item.tags || []).join(', '),'maxlength="240"') + '<label class="option"><input type="checkbox" name="favorite"' + (item.favorite ? ' checked' : '') + '> Marcar como favorito</label>' + '<label>Área<select name="scope"><option>Faculdade</option><option' + (item.scope === 'Estudo pessoal' ? ' selected' : '') + '>Estudo pessoal</option></select></label><div id="fields"></div><button class="button primary">Salvar material</button><p class="meta" role="status"></p></form>');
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
    if (kind === 'livro') {
      fields.innerHTML += '<div id="chapters"></div><button type="button" class="button" id="add-chapter">Adicionar capítulo</button>';
      const addChapter = (chapter = {}) => {
        const group = document.createElement('fieldset');
        group.innerHTML = '<legend>Capítulo</legend>' + input('chapterTitle','Título',chapter.title,'required maxlength="120"') + area('chapterBody','Conteúdo',chapter.body,'required') + '<button class="button" type="button">Remover capítulo</button>';
        $('button', group).onclick = () => {
          if ($('#chapters').children.length > 1) group.remove();
          else notify('O livro precisa ter pelo menos um capítulo.');
        };
        $('#chapters').append(group);
      };
      (item.chapters || [{}]).forEach(addChapter);
      $('#add-chapter').onclick = () => addChapter();
    }
  }
  type.onchange = drawFields;
  drawFields();
  form.onsubmit = event => runForm(event, async () => {
    const data = new FormData(form);
    const text = key => data.get(key).trim();
    const record = {id:item.id || crypto.randomUUID(),type:type.value,title:text('title'),subject:text('subject'),scope:text('scope'),body:text('body')};
    record.tags = [...new Set(text('tags').split(',').map(tag => tag.trim()).filter(Boolean))];
    record.favorite = data.has('favorite');
    if (!record.title || !record.subject || (['resumo','exercicio'].includes(record.type) && !record.body)) throw Error('Preencha os campos obrigatórios.');
    if (record.type === 'exercicio') {
      Object.assign(record, {options:data.getAll('option').map(value => value.trim()),answer:Number(data.get('answer')),explanation:text('explanation')});
      if (record.options.some(value => !value) || !record.explanation) throw Error('Preencha as alternativas e a explicação.');
    }
    if (record.type === 'livro') {
      const bodies = data.getAll('chapterBody');
      record.chapters = data.getAll('chapterTitle').map((title,index) => ({title:title.trim(),body:bodies[index].trim()}));
      if (record.chapters.some(chapter => !chapter.title || !chapter.body)) throw Error('Preencha o título e o conteúdo de todos os capítulos.');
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
    const next = [record, ...items.filter(entry => entry.id !== record.id)];
    items = next;
    dialog.close();
    render();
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
    queryAll(() => client.from('personal_materials').select('payload').order('created_at',{ascending:false}).order('id')),
    client.from('personal_ranking').select('user_id,name,score').order('score',{ascending:false}).limit(10),
    queryAll(() => client.from('personal_answers').select('exercise_id,answer').order('exercise_id')),
    queryAll(() => client.from('flight_profiles').select(fields).eq('appears_in_flight',true).order('user_id'))
  ]);
  if (ranking.error) throw ranking.error;
  items = materials.map(row => row.payload);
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
$('#add').onclick = () => editor();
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
