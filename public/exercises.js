import { checked, dom, labelButton, wireForm } from './tool-ui.js';
import { icon, iconNode } from './icons.js';

const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const collectionKey = item => item.sourceTitle ? JSON.stringify([item.author,item.sourceTitle]) : '';
const questionCount = count => count + (count === 1 ? ' exercício' : ' exercícios');

export function mountExercises(root,client,{own,examples,showCards,createExercise,loadAll,state,onFolderRemoved}) {
  root.classList.add('exercise-workspace');
  root.innerHTML = `<header class="page-heading"><h1>Exercícios</h1><p>Organize suas questões e pratique com exercícios compartilhados.</p></header>
    <div class="library-toolbar">
      <div class="shelf-options" role="group" aria-label="Exercícios">
        <button class="button" type="button" data-exercise-tab="mine">${icon('folder')} Meus exercícios</button>
        <button class="button" type="button" data-exercise-tab="public">${icon('users')} Públicos</button>
      </div>
      <button class="button primary" type="button" data-new-exercise>${icon('plus')} Novo exercício</button>
    </div>
    <div class="filters">
      <input type="search" data-exercise-search placeholder="Buscar por título ou matéria" aria-label="Buscar exercícios">
      <select data-exercise-area aria-label="Área"><option value="">Todas as áreas</option><option>Faculdade</option><option>Estudo pessoal</option></select>
    </div>
    <div class="exercise-folders" data-folders></div>
    <div class="exercise-folder-grid" data-folder-grid aria-label="Pastas de exercícios" hidden></div>
    <form class="exercise-folder-form" data-folder-form hidden>
      <label>Nome da pasta<input name="name" required maxlength="80"></label>
      <button class="button primary" type="submit">Criar pasta</button>
      <button class="button" type="button" data-folder-cancel>Cancelar</button>
      <p class="meta" role="status"></p>
    </form>
    <p class="meta" data-exercise-status role="status"></p>
    <div class="grid exercise-glass-list" data-exercise-list></div><nav class="exercise-pagination" data-exercise-pages aria-label="Páginas de exercícios" hidden></nav>`;
  const find = selector => root.querySelector(selector);
  const form = find('[data-folder-form]');
  const folders = find('[data-folders]');
  const folderGrid = find('[data-folder-grid]');
  const status = find('[data-exercise-status]');
  const list = find('[data-exercise-list]');
  const pagination = find('[data-exercise-pages]');
  const pageSize = 12;
  const search = find('[data-exercise-search]');
  const area = find('[data-exercise-area]');
  let available = [], publicItems, loading = false, disposed = false;
  search.value = state.search;
  area.value = state.area;

  function render() {
    const isPublic = state.tab === 'public';
    for (const tab of root.querySelectorAll('[data-exercise-tab]')) {
      const selected = tab.dataset.exerciseTab === state.tab;
      tab.setAttribute('aria-pressed',String(selected));
      tab.classList.toggle('primary',selected);
    }
    form.hidden = true;
    const query = normalize(search.value.trim());
    const source = isPublic ? [...(publicItems || []),...examples] : own();
    const folderNames = new Map(available.map(folder => [folder.id,folder.name]));
    const matching = source.filter(item => (!area.value || item.scope === area.value) &&
      normalize([item.title,item.subject,item.sourceTitle || '',item.author || '',
        isPublic ? '' : folderNames.get(item.exerciseFolderId) || ''].join(' ')).includes(query));
    const groups = isPublic ? publicGroups(publicItems || []) : available.map(folder => ({...folder,
      entries:source.filter(item => item.exerciseFolderId === folder.id)}));
    const selected = groups.find(folder => folder.id === (isPublic ? state.publicFolder : state.folder));
    drawFolders(isPublic,selected);
    const groupKey = item => isPublic ? collectionKey(item) : item.exerciseFolderId || '';
    const visible = new Set(matching.map(item => groupKey(item)));
    drawFolderCards(selected ? [] : groups.filter(folder => (!query && !area.value) ||
      visible.has(folder.id) || (query && normalize(folder.name).includes(query))),isPublic);
    const filtered = matching.filter(item => selected ? groupKey(item) === selected.id : !groupKey(item));
    status.textContent = isPublic && loading ? 'Carregando exercícios públicos…' : '';
    const count = Math.max(1,Math.ceil(filtered.length/pageSize));
    state.page = Math.min(state.page || 1,count);
    const start = (state.page-1)*pageSize;
    showCards(list,filtered.slice(start,start+pageSize));
    pagination.hidden = count === 1;
    pagination.replaceChildren();
    if (count > 1) {
      const go = page => { state.page = page; render(); list.scrollIntoView({block:'start'}); };
      const previous = labelButton('Anterior',() => go(state.page-1));
      previous.disabled = state.page === 1;
      const next = labelButton('Próxima',() => go(state.page+1));
      next.disabled = state.page === count;
      pagination.append(previous,dom('span','','Página '+state.page+' de '+count+' · '+questionCount(filtered.length)),next);
    }
    list.hidden = !filtered.length && (!folderGrid.hidden || loading);
    if (!filtered.length && !loading && !list.hidden) list.querySelector('.empty').textContent =
      isPublic ? 'Nenhum exercício público encontrado.' : 'Nenhum exercício nesta seleção.';
  }

  function publicGroups(entries) {
    const all = new Map();
    for (const item of entries) {
      const id = collectionKey(item);
      if (!id) continue;
      if (!all.has(id)) all.set(id,{id,name:item.sourceTitle,author:item.author,entries:[]});
      all.get(id).entries.push(item);
    }
    return [...all.values()].sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
  }

  function selectFolder(isPublic,id) {
    if (isPublic) state.publicFolder = id;
    else state.folder = id;
    state.page = 1;
    render();
  }

  function drawFolderCards(groups,isPublic) {
    folderGrid.replaceChildren();
    folderGrid.hidden = groups.length === 0;
    for (const group of groups) {
      const button = labelButton('',() => selectFolder(isPublic,group.id),'exercise-folder-card');
      const art = dom('span','exercise-folder-icon');
      art.append(iconNode('folder'));
      const copy = dom('span','exercise-folder-copy');
      const detail = questionCount(group.entries.length)+(group.author ? ' · @'+group.author : '');
      copy.append(dom('strong','',group.name),dom('small','',detail));
      button.append(art,copy,iconNode('chevron-right'));
      folderGrid.append(button);
    }
  }

  function drawFolders(isPublic,selected) {
    folders.replaceChildren();
    folders.hidden = isPublic && !selected;
    if (selected) {
      const back = labelButton('Pastas de exercícios',() => selectFolder(isPublic,''));
      back.prepend(iconNode('arrow-left'));
      const title = dom('h2','exercise-folder-title',selected.name);
      folders.append(back,title);
    }
    if (isPublic) return;
    const add = labelButton('Nova pasta',() => { form.hidden = false; form.elements.name.focus(); });
    add.prepend(iconNode('folder-plus'));
    folders.append(add);
    if (selected) {
      const remove = labelButton('Excluir pasta',async () => {
        if (!confirm('Excluir a pasta “'+selected.name+'”? Os exercícios ficarão em Sem pasta.')) return;
        try {
          checked(await client.from('exercise_folders').delete().eq('id',selected.id).select('id').single());
          if (disposed) return;
          onFolderRemoved(selected.id);
          available = available.filter(folder => folder.id !== selected.id);
          state.folder = '';
          render();
        } catch (error) { if (!disposed) status.textContent = error.message; }
      });
      remove.prepend(iconNode('trash-2'));
      folders.append(remove);
    }
  }

  async function loadPublic() {
    if (loading) { render(); return; }
    loading = true;
    render();
    try {
      const rows = await loadAll(() => client.rpc('list_public_exercises'));
      if (disposed) return;
      const personal = new Map(own().map(item => [item.id,item]));
      publicItems = rows.map(({payload,author}) => ({...payload,...personal.get(payload.id),
        author,publicExercise:true,remoteExercise:!personal.has(payload.id)}));
      loading = false;
      render();
    } catch (error) {
      loading = false;
      if (disposed) return;
      render();
      if (state.tab === 'public') status.textContent = error.message || 'Não foi possível carregar os exercícios públicos.';
    }
  }

  for (const tab of root.querySelectorAll('[data-exercise-tab]')) tab.onclick = () => {
    state.tab = tab.dataset.exerciseTab;
    state.page = 1;
    if (state.tab === 'public') void loadPublic();
    else render();
  };
  search.oninput = () => { state.search = search.value; state.page = 1; render(); };
  area.onchange = () => { state.area = area.value; state.page = 1; render(); };
  find('[data-new-exercise]').onclick = () => createExercise({type:'exercicio',
    exerciseFolderId:state.tab === 'mine' && available.some(folder => folder.id === state.folder) ? state.folder : null,
    publicExercise:state.tab === 'public'});
  find('[data-folder-cancel]').onclick = () => { form.reset(); form.hidden = true; };
  wireForm(form,form.querySelector('[role="status"]'),async values => {
    const name = values.get('name').trim();
    if (!name) throw Error('Informe o nome da pasta.');
    const row = checked(await client.from('exercise_folders').insert({name}).select('id,name').single());
    if (disposed) return;
    available = [...available,row].sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
    state.folder = row.id;
    state.page = 1;
    form.reset();
    render();
  });

  render();
  if (state.tab === 'public') void loadPublic();
  void loadAll(() => client.from('exercise_folders').select('id,name').order('name').order('id'))
    .then(rows => {
      if (disposed) return;
      const known = new Map(rows.map(folder => [folder.id,folder]));
      for (const folder of available) known.set(folder.id,folder);
      available = [...known.values()].sort((a,b) => a.name.localeCompare(b.name,'pt-BR'));
      if (state.folder && !known.has(state.folder)) state.folder = '';
      if (state.tab === 'mine' && form.hidden) render();
    }).catch(error => { if (!disposed) status.textContent = error.message; });
  return () => { disposed = true; root.classList.remove('exercise-workspace'); };
}
