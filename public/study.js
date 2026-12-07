import { checked, dom, labelButton, wireForm } from './tool-ui.js';
import { icon, iconNode } from './icons.js';

const focusLength = 25*60;
const breakLength = 5*60;

export function mountStudy(root, client, userId, {openBooks, findProfiles}) {
  root.innerHTML = `<header class="page-heading tools-heading"><h1>Painel de estudos</h1><p>Planeje o próximo passo, revise e reserve tempo para se concentrar.</p></header>
    <div class="actions"><button class="button" id="study-books">Meus livros</button><button class="button" id="study-people">Explorar perfis</button></div>
    <div class="tool-columns">
      <section class="card study-panel">
        <div class="tool-title"><h2 class="icon-heading">${icon('calendar-days')} Agenda</h2><span id="agenda-count" class="badge"></span></div>
        <form id="task-form" class="tool-form">
          <label>Tarefa<input name="title" required maxlength="240" placeholder="Ex.: Resolver a lista de exercícios"></label>
          <div class="tool-form-row"><label>Assunto<input name="subject" maxlength="80"></label><label>Prazo<input type="date" name="due"></label></div>
          <button type="submit" class="button primary">Adicionar tarefa</button>
        </form>
        <ul id="tasks" class="study-list"></ul>
      </section>
      <section class="card study-panel">
        <div class="tool-title"><h2 class="icon-heading">${icon('layers')} Cartões de revisão</h2><span id="review-count" class="badge"></span></div>
        <div id="review" class="review-card"></div>
        <details class="study-details"><summary>Criar cartão</summary>
          <form id="flash-form" class="tool-form">
            <label>Pergunta<input name="title" required maxlength="240"></label>
            <label>Resposta<textarea name="detail" required maxlength="4000" rows="3"></textarea></label>
            <label>Assunto<input name="subject" maxlength="80"></label>
            <button type="submit" class="button primary">Salvar cartão</button>
          </form>
        </details>
      </section>
      <section class="card study-panel focus-panel">
        <h2 class="icon-heading">${icon('timer')} Timer de foco</h2><p id="focus-mode" class="meta"></p><div id="focus-clock" aria-label="Tempo restante"></div>
        <div class="actions"><button id="focus-start" class="button primary" type="button"></button><button id="focus-reset" class="button" type="button">Reiniciar</button><button id="focus-swap" class="button" type="button"></button></div>
      </section>
    </div><p class="status" role="status"></p>`;
  const find = selector => root.querySelector(selector);
  find('#study-books').onclick = openBooks;
  find('#study-people').onclick = findProfiles;
  const status = find('[role="status"]');
  let rows = [], cardIndex = 0, revealed = false, disposed = false;
  const clockKey = 'estudio-focus-' + userId;
  let focus = true, remaining = focusLength, endsAt = null;
  try {
    const clock = JSON.parse(sessionStorage.getItem(clockKey));
    if (clock) ({focus,remaining,endsAt} = clock);
  } catch { /* Start a fresh timer if the saved state is unavailable. */ }

  function saveClock() {
    try { sessionStorage.setItem(clockKey,JSON.stringify({focus,remaining,endsAt})); }
    catch { /* The timer still runs for this view. */ }
  }

  function tick() {
    if (endsAt) {
      remaining = Math.max(0,Math.ceil((endsAt-Date.now())/1000));
      if (!remaining) {
        endsAt = null;
        saveClock();
        status.textContent = focus ? 'Seu tempo de foco terminou.' : 'Sua pausa terminou.';
      }
    }
    find('#focus-mode').textContent = focus ? 'Sessão de foco · 25 minutos' : 'Pausa · 5 minutos';
    find('#focus-clock').textContent = Math.floor(remaining/60) + ':' + String(remaining%60).padStart(2,'0');
    find('#focus-start').textContent = endsAt ? 'Pausar' : 'Iniciar';
    find('#focus-swap').textContent = focus ? 'Ir para pausa' : 'Voltar ao foco';
  }

  find('#focus-start').onclick = () => {
    if (endsAt) endsAt = null;
    else {
      if (!remaining) remaining = focus ? focusLength : breakLength;
      endsAt = Date.now()+remaining*1000;
    }
    tick();
    saveClock();
  };
  find('#focus-reset').onclick = () => { endsAt = null; remaining = focus ? focusLength : breakLength; tick(); saveClock(); };
  find('#focus-swap').onclick = () => { focus = !focus; find('#focus-reset').click(); };
  tick();
  const interval = setInterval(tick,250);

  async function mutate(query, message) {
    try { checked(await query); await load(); status.textContent = message; }
    catch (error) { status.textContent = error.message || 'A mudança falhou.'; }
  }

  function draw() {
    const tasks = rows.filter(row => row.kind === 'task').sort((a,b) => Number(a.done)-Number(b.done) || (a.due_on || '9999').localeCompare(b.due_on || '9999'));
    const cards = rows.filter(row => row.kind === 'flashcard');
    find('#agenda-count').textContent = tasks.filter(row => !row.done).length + ' pendentes';
    find('#review-count').textContent = cards.length + ' cartões';
    const list = find('#tasks');
    list.replaceChildren();
    if (!tasks.length) list.append(dom('li','meta','Nenhuma tarefa cadastrada.'));
    for (const task of tasks) {
      const item = dom('li','study-task');
      const details = dom('div');
      const title = dom('strong',task.done ? 'task-done' : '',task.title);
      const meta = [task.subject,task.due_on?.split('-').reverse().join('/')].filter(Boolean).join(' · ');
      details.append(title,dom('p','meta',meta));
      const toggle = labelButton(task.done ? 'Reabrir' : 'Concluir',() => mutate(client.from('study_tools').update({done:!task.done}).eq('id',task.id),'Agenda atualizada.'));
      const remove = labelButton('Excluir',() => {
        if (confirm('Excluir esta tarefa?')) mutate(client.from('study_tools').delete().eq('id',task.id),'Tarefa excluída.');
      });
      const actions = dom('div','actions');
      toggle.prepend(iconNode(task.done ? 'undo-2' : 'check'));
      remove.prepend(iconNode('trash-2'));
      actions.append(toggle,remove);
      item.append(details,actions);
      list.append(item);
    }
    const deck = find('#review');
    deck.replaceChildren();
    cardIndex = Math.min(cardIndex,Math.max(0,cards.length-1));
    if (!cards.length) { deck.append(dom('p','meta','Crie um cartão para começar a revisar.')); return; }
    const card = cards[cardIndex];
    deck.append(dom('p','meta',[card.subject,(cardIndex+1)+' de '+cards.length].filter(Boolean).join(' · ')));
    deck.append(dom('h3','',card.title));
    if (revealed) deck.append(dom('p','reading',card.detail));
    const controls = dom('div','actions');
    const move = offset => { cardIndex = (cardIndex+offset+cards.length)%cards.length; revealed = false; draw(); };
    controls.append(labelButton('Anterior',() => move(-1)), labelButton(revealed ? 'Ocultar resposta' : 'Revelar resposta',() => { revealed = !revealed; draw(); },'button primary'), labelButton('Próximo',() => move(1)), labelButton('Excluir',() => {
      if (confirm('Excluir este cartão?')) { revealed = false; mutate(client.from('study_tools').delete().eq('id',card.id),'Cartão excluído.'); }
    }));
    deck.append(controls);
  }

  async function load() {
    rows = checked(await client.from('study_tools').select('*').order('created_at').limit(1000));
    if (!disposed) draw();
  }

  for (const kind of ['task','flashcard']) {
    const form = find(kind === 'task' ? '#task-form' : '#flash-form');
    wireForm(form,status,async values => {
      const title = values.get('title').trim();
      const detail = (values.get('detail') || '').trim();
      if (!title || (kind === 'flashcard' && !detail)) throw Error('Preencha os campos do cartão ou da tarefa.');
      checked(await client.from('study_tools').insert({kind,title,detail,subject:values.get('subject').trim(),due_on:values.get('due') || null}));
      form.reset();
      await load();
      status.textContent = kind === 'task' ? 'Tarefa adicionada.' : 'Cartão salvo.';
    });
  }

  load().catch(error => { status.textContent = error.message; });
  return () => { disposed = true; clearInterval(interval); };
}
