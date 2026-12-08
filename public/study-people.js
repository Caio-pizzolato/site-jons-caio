import { checked, dom, labelButton } from './tool-ui.js';
import { validBookImage } from './book-media.js';
import { iconNode } from './icons.js';

const fields = 'user_id,username,avatar,display_name,subject,completed,total,progress';

function personCard(person,rank) {
  const link = dom('a','study-person-card');
  link.href = '#perfil/'+encodeURIComponent(person.user_id);
  const photo = dom('span','study-person-photo',person.username.slice(0,2).toUpperCase());
  if (validBookImage(person.avatar)) {
    const image = dom('img');
    image.src = person.avatar;
    image.alt = '';
    image.loading = 'lazy';
    photo.replaceChildren(image);
  }
  const info = dom('div','study-person-info');
  info.append(dom('strong','',person.display_name || person.username),dom('span','meta','@'+person.username));
  if (person.subject && rank === undefined) info.append(dom('span','meta',person.subject));
  if (rank !== undefined) link.append(dom('span','study-person-rank','#'+rank));
  link.append(photo,info);
  if (person.total > 0) {
    const progress = dom('progress');
    progress.max = person.total;
    progress.value = person.completed;
    progress.setAttribute('aria-label','Metas concluídas');
    const tally = dom('div','study-person-tally');
    tally.append(dom('span','',person.completed+' de '+person.total+' metas'),progress);
    link.append(tally);
  }
  return link;
}

export function mountPeople(root,client) {
  root.innerHTML = '<header class="page-heading"><h1>Pessoas</h1><p>Encontre alguém e abra o perfil para acompanhar suas metas.</p></header><label class="study-people-search">Buscar perfis<input type="search" maxlength="80" placeholder="Nome ou @usuário"></label><p class="meta" role="status"></p><div class="study-people-grid"></div>';
  const search = root.querySelector('input');
  const status = root.querySelector('[role=status]');
  const grid = root.querySelector('.study-people-grid');
  const more = labelButton('Ver mais pessoas',() => void load(false));
  more.hidden = true;
  grid.after(more);
  const pageSize = 12;
  let offset = 0, request = 0, debounce, disposed = false;
  async function load(reset) {
    if (disposed) return;
    const ticket = ++request;
    const start = reset ? 0 : offset;
    more.hidden = true;
    status.textContent = 'Carregando pessoas…';
    try {
      let query = client.from('study_people').select(fields).order('username').order('user_id');
      const term = search.value.trim().replace(/^@/,'').replace(/[\\%_*]/g,'\\$&');
      if (term) query = query.ilike('search_name','%'+term+'%');
      const data = checked(await query.range(start,start+pageSize));
      if (disposed || ticket !== request) return;
      const people = data.slice(0,pageSize);
      if (reset) grid.replaceChildren();
      for (const person of people) grid.append(personCard(person));
      offset = start+people.length;
      status.textContent = offset ? '' : 'Nenhum perfil encontrado.';
      more.hidden = data.length <= pageSize;
    } catch {
      if (disposed || ticket !== request) return;
      status.textContent = 'Não foi possível carregar os perfis.';
      more.hidden = true;
      status.append(' ',labelButton('Tentar novamente',() => void load(reset)));
    }
  }
  search.oninput = () => {
    clearTimeout(debounce);
    request++;
    more.hidden = true;
    debounce = setTimeout(() => void load(true),200);
  };
  void load(true);
  return () => { disposed = true; clearTimeout(debounce); };
}

export function mountGoalWall(root,client) {
  const header = dom('header','section-heading');
  const title = dom('h2','icon-heading','Mural de metas');
  title.prepend(iconNode('list-checks'));
  const people = dom('a','button','Ver todas as pessoas');
  people.href = '#pessoas';
  header.append(title,people);
  const body = dom('div','study-goal-rows');
  const explanation = dom('p','meta','Classificação por metas concluídas. Em caso de empate, vale o percentual de conclusão.');
  const status = dom('p','meta','Carregando mural…');
  status.setAttribute('role','status');
  root.append(header,explanation,status,body);
  async function load() {
    status.textContent = 'Carregando mural…';
    try {
      const leaders = checked(await client.from('study_people').select(fields).gt('completed',0)
        .order('completed',{ascending:false}).order('progress',{ascending:false}).order('username').order('user_id').limit(5));
      if (!root.isConnected) return;
      status.textContent = leaders.length ? '' : 'O mural aparece assim que alguém concluir a primeira meta.';
      body.replaceChildren(...leaders.map((person,index) => personCard(person,index+1)));
    } catch {
      if (!root.isConnected) return;
      status.textContent = 'Não foi possível carregar o mural.';
      status.append(' ',labelButton('Tentar novamente',() => void load()));
    }
  }
  void load();
}
