import { checked, dom, labelButton, wireForm } from './tool-ui.js';
import { icon } from './icons.js';

import { focusSounds } from './study-clock.js';

export function mountFocus(root,clock) {
  root.innerHTML = `<section class="library-focus" aria-label="Timer de foco">
    <div><h2 class="icon-heading">${icon('timer')} Timer de foco</h2><p id="focus-mode" class="meta"></p></div>
    <div class="focus-dial"><div id="focus-clock" aria-label="Tempo restante"></div></div>
    <div class="actions"><button id="focus-start" class="button primary"></button><button id="focus-reset" class="button">Reiniciar etapa</button><button id="focus-next" class="button">Próxima etapa</button><button id="focus-settings" class="button" aria-expanded="false">Editar cronograma</button></div>
    <p class="meta" role="status"></p>
    <form class="focus-planner" hidden>
      <h3>Cronograma de foco</h3><ol class="focus-stages"></ol>
      <button class="button" type="button" data-add>Adicionar etapa</button>
      <div class="focus-audio"><label>Som ao terminar<select name="sound"></select></label><button class="button" type="button" data-preview>Ouvir som</button></div>
      <label class="option"><input type="checkbox" name="autoAdvance"> Iniciar a próxima etapa automaticamente</label>
      <div class="actions"><button class="button primary" type="submit">Salvar cronograma</button><button class="button" type="button" data-cancel>Cancelar</button></div><p class="meta" role="status"></p>
    </form>
  </section>`;
  const find = id => root.querySelector('#focus-'+id);
  const form = root.querySelector('form');
  const list = form.querySelector('ol');
  const status = root.querySelector('[role=status]');
  const panel = root.querySelector('.library-focus');
  const dial = root.querySelector('.focus-dial');
  const feedback = form.querySelector('[role=status]');
  const sounds = form.elements.sound;
  for (const [key,label] of Object.entries(focusSounds)) sounds.add(new Option(label,key));
  function addStage(stage) {
    const row = dom('li','focus-stage');
    row.innerHTML = '<label>Nome<input maxlength="45" required></label><label>Tipo<select><option value="focus">Estudo</option><option value="break">Pausa</option></select></label><label>Minutos<input type="number" min="1" max="180" required></label>';
    row.querySelector('input').value = stage.name;
    row.querySelector('select').value = stage.kind;
    row.querySelector('[type=number]').value = stage.minutes;
    const buttons = dom('div','focus-stage-actions');
    for (const [label,description,action] of [
      ['↑','Subir etapa',() => row.previousElementSibling?.before(row)],
      ['↓','Descer etapa',() => row.nextElementSibling?.after(row)],
      ['×','Remover etapa',() => { if (list.children.length > 1) row.remove(); }]
    ]) {
      const button = labelButton(label,action);
      button.setAttribute('aria-label',description);
      buttons.append(button);
    }
    row.append(buttons);
    list.append(row);
  }
  function showSettings(show) {
    if (show) {
      const options = clock.settings();
      list.replaceChildren();
      options.stages.forEach(addStage);
      sounds.value = options.sound;
      form.elements.autoAdvance.checked = options.autoAdvance;
      feedback.textContent = '';
    }
    form.hidden = !show;
    find('settings').setAttribute('aria-expanded',String(show));
    if (show) form.querySelector('input').focus();
    else find('settings').focus();
  }
  find('start').onclick = () => clock.toggle();
  find('reset').onclick = () => clock.reset();
  find('next').onclick = () => clock.next();
  find('settings').onclick = () => showSettings(form.hidden);
  form.querySelector('[data-cancel]').onclick = () => showSettings(false);
  form.querySelector('[data-preview]').onclick = () => clock.preview(sounds.value);
  form.querySelector('[data-add]').onclick = () => {
    if (list.children.length >= 16) { feedback.textContent = 'O cronograma aceita até 16 etapas.'; return; }
    const kind = list.lastElementChild.querySelector('select').value === 'focus' ? 'break' : 'focus';
    addStage({kind,name:kind === 'focus' ? 'Estudo' : 'Pausa',minutes:kind === 'focus' ? 25 : 5});
    list.lastElementChild.querySelector('input').focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    const stages = [...list.children].map(row => ({
      name:row.querySelector('input').value.trim() || (row.querySelector('select').value === 'focus' ? 'Estudo' : 'Pausa'),
      kind:row.querySelector('select').value,
      minutes:row.querySelector('[type=number]').valueAsNumber
    }));
    try {
      clock.configure({stages,sound:sounds.value,autoAdvance:form.elements.autoAdvance.checked});
      showSettings(false);
      status.textContent = 'Cronograma salvo.';
    } catch (error) { feedback.textContent = error.message; }
  };
  return clock.subscribe(({index,stage,stages,remaining,running,completed,finished}) => {
    if (completed) {
      status.textContent = finished ? 'Cronograma concluído.' : 'Etapa concluída: '+completed+'.';
      if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
        find('clock').animate([{opacity:1,scale:1},{opacity:.8,scale:1.085},{opacity:1,scale:1}],{duration:480,easing:'ease-out'});
      }
    }
    panel.classList.toggle('focus-running',running);
    panel.classList.toggle('focus-break',stage.kind === 'break');
    dial.style.setProperty('--studio-progress',360*(1-remaining/(stage.minutes*60))+'deg');
    find('mode').textContent = stage.name+' · '+stage.minutes+' min · '+(index+1)+'/'+stages.length;
    find('clock').textContent = Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
    find('start').textContent = running ? 'Pausar' : finished ? 'Recomeçar cronograma' : remaining < stage.minutes*60 ? 'Continuar' : 'Iniciar';
    find('next').disabled = index === stages.length-1;
  });
}

export function mountStudy(root,client,kind) {
  const cards = kind === 'flashcard';
  const noun = cards ? 'cartão' : 'tarefa';
  root.innerHTML = `<header class="page-heading tools-heading"><h1>${cards?'Cartões de revisão':'Agenda'}</h1><p>${cards?'Teste o que você lembra e acompanhe o seu progresso.':'Organize as próximas entregas e sessões de estudo.'}</p></header>
  <div class="study-workspace">
    <section class="card study-panel">
      <div class="tool-title"><h2>${cards?'Revisão':'Minhas tarefas'}</h2><span class="badge" id="study-count"></span></div>
      <div class="filters"><input type="search" id="study-search" placeholder="Pesquisar" aria-label="Pesquisar"><select id="study-subject" aria-label="Assunto"></select><select id="study-state" aria-label="Situação"><option value="">Todos</option><option value="pending">${cards?'Para revisar':'Pendentes'}</option><option value="done">${cards?'Dominados':'Concluídas'}</option>${cards?'':'<option value="today">Vencem hoje</option><option value="late">Atrasadas</option>'}</select></div>
      <div id="study-results"></div>
    </section>
    <section class="card study-panel">
      <h2 id="study-form-title">${cards?'Novo cartão':'Nova tarefa'}</h2>
      <form id="study-form" class="tool-form">
        <label>${cards?'Pergunta':'Tarefa'}<input name="title" required maxlength="240"></label>
        <label>Assunto<input name="subject" maxlength="80"></label>
        ${cards?'':'<label>Prazo<input name="due" type="date"></label>'}
        <label>${cards?'Resposta':'Notas'}<textarea name="detail" rows="4" maxlength="4000" ${cards?'required':''}></textarea></label>
        <div class="actions"><button type="submit" class="button primary">Salvar</button><button type="button" class="button" id="study-cancel" hidden>Cancelar edição</button></div>
      </form>
      <p class="status" role="status"></p>
    </section>
  </div>`;
  const find = selector => root.querySelector(selector);
  const form = find('#study-form'), result = find('#study-results'), status = find('[role=status]');
  const subject = find('#study-subject'), search = find('#study-search'), state = find('#study-state');
  let rows = [], selected, revealed = false, editing, disposed = false, busy = false;
  const normalized = value => value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();

  function edit(item) {
    editing = item?.id;
    form.reset();
    if (item) {
      for (const name of ['title','subject','detail']) form.elements[name].value = item[name] || '';
      if (!cards) form.elements.due.value = item.due_on || '';
      form.elements.title.focus();
    }
    find('#study-form-title').textContent = item ? 'Editar '+noun : cards ? 'Novo cartão' : 'Nova tarefa';
    find('#study-cancel').hidden = !item;
  }

  async function mutate(query,message) {
    if (busy) return;
    busy = true;
    try { checked(await query); await load(); status.textContent = message; }
    catch(error) { status.textContent = error.message; }
    finally { busy = false; }
  }

  function actions(item,area) {
    area.append(labelButton(cards ? item.done?'Revisar de novo':'Marcar como dominado' : item.done?'Reabrir':'Concluir',
      () => mutate(client.from('study_tools').update({done:!item.done}).eq('id',item.id),'Progresso atualizado.')));
    area.append(labelButton('Editar',() => edit(item)),labelButton('Excluir',() => {
      if (confirm('Excluir este '+noun+'?')) void mutate(client.from('study_tools').delete().eq('id',item.id).select('id').single(),'Item excluído.');
    }));
  }

  function draw() {
    const today = new Date().toLocaleDateString('sv-SE');
    const q = normalized(search.value.trim());
    const matching = rows.filter(item => (!subject.value || item.subject===subject.value) &&
      normalized([item.title,item.detail,item.subject].join(' ')).includes(q) &&
      (!state.value || (state.value==='done' ? item.done : !item.done &&
        (state.value==='pending' || (state.value==='today' ? item.due_on===today : item.due_on && item.due_on<today)))));
    find('#study-count').textContent = rows.filter(row => row.done).length+' de '+rows.length+(cards?' dominados':' concluídas');
    result.replaceChildren();
    if (!matching.length) { result.append(dom('p','empty',rows.length?'Nenhum resultado para os filtros.':cards?'Crie seu primeiro cartão.':'Adicione sua primeira tarefa.')); return; }
    if (cards) {
      let index = matching.findIndex(item => item.id===selected);
      if (index<0) { index=0; selected=matching[0].id; revealed=false; }
      const item=matching[index], surface=dom('article','review-sheet');
      surface.append(dom('p','meta',[item.subject,(index+1)+' / '+matching.length,item.done?'Dominado':''].filter(Boolean).join(' · ')));
      surface.append(dom('h3','',item.title));
      if (revealed) surface.append(dom('p','reading',item.detail));
      const controls=dom('div','actions');
      const move = next => { selected=matching[next].id; revealed=false; draw(); };
      controls.append(labelButton('Anterior',() => move((index+matching.length-1)%matching.length)),
        labelButton(revealed?'Ocultar resposta':'Revelar resposta',() => { revealed=!revealed; draw(); },'button primary'),
        labelButton('Próximo',() => move((index+1)%matching.length)));
      if (matching.length>1) controls.append(labelButton('Aleatório',() => move((index+1+Math.floor(Math.random()*(matching.length-1)))%matching.length)));
      const manage=dom('div','actions study-management');
      actions(item,manage);
      result.append(surface,controls,manage);
    } else {
      const list=dom('ul','study-list');
      matching.sort((a,b) => Number(a.done)-Number(b.done)||(a.due_on||'9999').localeCompare(b.due_on||'9999'));
      for (const item of matching) {
        const row=dom('li','study-task');
        row.append(dom('strong',item.done?'task-done':'',item.title));
        row.append(dom('p','meta',[item.subject,item.due_on?.split('-').reverse().join('/'),!item.done&&item.due_on&&item.due_on<today?'Atrasada':''].filter(Boolean).join(' · ')));
        if (item.detail) row.append(dom('p','reading',item.detail));
        const controls=dom('div','actions');
        actions(item,controls);
        row.append(controls); list.append(row);
      }
      result.append(list);
    }
  }

  async function load() {
    rows = checked(await client.from('study_tools').select('*').eq('kind',kind).order('created_at').limit(1000));
    if (disposed) return;
    const before=subject.value;
    subject.replaceChildren(new Option('Todos os assuntos',''));
    [...new Set(rows.map(row => row.subject).filter(Boolean))].sort((a,b) => a.localeCompare(b,'pt-BR')).forEach(value => subject.add(new Option(value,value)));
    subject.value=[...subject.options].some(option=>option.value===before)?before:'';
    draw();
  }

  find('#study-cancel').onclick = () => edit();
  for (const filter of [search,subject,state]) filter.oninput = () => { revealed=false; draw(); };
  wireForm(form,status,async data => {
    const title=data.get('title').trim(), detail=data.get('detail').trim();
    if (!title || (cards && !detail)) throw Error('Preencha os campos obrigatórios.');
    const record={title,detail,subject:data.get('subject').trim(),due_on:data.get('due')||null};
    const query=client.from('study_tools');
    if (editing) checked(await query.update(record).eq('id',editing).select('id').single());
    else checked(await query.insert({kind,...record}));
    edit(); await load(); status.textContent='Alteração salva.';
  });
  load().catch(error => { if (!disposed) status.textContent=error.message; });
  return () => { disposed=true; };
}
