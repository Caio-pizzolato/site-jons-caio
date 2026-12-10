import { dom, labelButton, checked, wireForm } from './tool-ui.js';
import { icon, iconNode } from './icons.js';
import { validBookImage, resizeBookImage } from './book-media.js';
import { bookLink } from './book-content.js';

const themes = {violet:'Violeta',ocean:'Oceano',forest:'Floresta',sunset:'Pôr do sol',graphite:'Grafite'};
const activity = {studying:'Estudando',together:'Buscando parceria de estudo',projects:'Aberto a projetos'};
const prefsFields = 'display_name,bio,subject,link,cover,theme,status,show_focus,show_learning_summary,weekly_goal,goals';
const defaultPrefs = {display_name:'',bio:'',subject:'',link:'',cover:'',theme:'violet',status:'',show_focus:false,show_learning_summary:false,weekly_goal:0,goals:[]};

function action(label,glyph,handler,tone = 'button') {
  const button = labelButton(label,handler,tone);
  button.prepend(iconNode(glyph));
  return button;
}

function heading(title,glyph) {
  const titleNode = dom('h2','study-profile-section-heading',title);
  titleNode.prepend(iconNode(glyph));
  return titleNode;
}

function hours(total) {
  const minutes = Number(total) || 0;
  const hours = Math.floor(minutes/60);
  return hours ? hours+' h'+(minutes%60 ? ' '+minutes%60+' min' : '') : minutes+' min';
}

function stat(label,glyph,value) {
  const card = dom('div','study-profile-stat');
  const tile = dom('span','study-profile-stat-icon');
  tile.append(iconNode(glyph));
  card.append(tile,dom('strong','',value),dom('span','',label));
  return card;
}

const themeColors = ['#b29af5','#78d6c7','#f1ad87','#8ab5f4','#e589b7','#77728c'];

function learningPanel(summary,own) {
  const panel = dom('section','study-profile-panel');
  panel.append(heading('Atividade de estudo','layers'));
  const books = Number(summary.books) || 0;
  const exercises = Number(summary.exercises) || 0;
  const totals = dom('div','learning-totals');
  totals.append(stat('Livros na biblioteca','book-open',books.toLocaleString('pt-BR')),
    stat('Exercícios respondidos','square-check',exercises.toLocaleString('pt-BR')));
  panel.append(totals);
  const total = books+exercises;
  if (!total) panel.append(dom('p','meta','Os temas aparecem quando houver livros ou exercícios respondidos.'));
  else {
    const themes = [...summary.themes];
    const others = total-themes.reduce((sum,theme) => sum+Number(theme.count),0);
    if (others > 0) themes.push({name:'Outros temas',count:others});
    const chart = dom('div','learning-chart');
    const ring = dom('div','learning-ring');
    ring.setAttribute('aria-hidden','true');
    const center = dom('div','learning-ring-center');
    const centerCount = dom('strong','',total.toLocaleString('pt-BR'));
    const centerLabel = dom('span','','Total');
    center.append(centerCount,centerLabel);
    ring.append(center);
    const legend = dom('ul','learning-legend');
    legend.setAttribute('aria-label','Distribuição por tema');
    let start = 0;
    const slices = [];
    for (const [index,theme] of themes.entries()) {
      const end = start+Number(theme.count)*100/total;
      const color = themeColors[index];
      slices.push(color+' '+start+'% '+end+'%');
      start = end;
      const row = dom('li');
      const item = labelButton('',() => {
        const selected = item.getAttribute('aria-pressed') === 'true';
        for (const button of legend.querySelectorAll('button')) button.setAttribute('aria-pressed','false');
        item.setAttribute('aria-pressed',String(!selected));
        centerCount.textContent = (selected ? total : Number(theme.count)).toLocaleString('pt-BR');
        centerLabel.textContent = selected ? 'Total' : theme.name;
      },'learning-legend-item');
      item.setAttribute('aria-pressed','false');
      const dot = dom('span','learning-color');
      dot.style.background = color;
      dot.setAttribute('aria-hidden','true');
      item.append(dot,dom('span','',theme.name),dom('strong','',Number(theme.count).toLocaleString('pt-BR')));
      row.append(item);
      legend.append(row);
    }
    ring.style.background = 'conic-gradient('+slices.join(',')+')';
    chart.append(ring,legend);
    panel.append(dom('p','meta','Principais temas dos livros e exercícios respondidos'),chart);
  }
  if (own && !summary.shared) panel.append(dom('p','meta','Este resumo está visível só para você.'));
  return panel;
}

export function mountStudyProfile(root,client,{userId,viewer,flushClock,loadBooks,addBook,openBook,account,avatar}) {
  const page = dom('section','study-profile-page');
  page.setAttribute('aria-label','Perfil de estudos');
  root.replaceChildren(page);
  const message = dom('p','meta','Carregando perfil…');
  message.setAttribute('role','status');
  page.append(message);
  const own = userId === viewer;
  let disposed = false, request = 0, profile, books = [], preferences, learning;
  const active = version => !disposed && request === version;
  const status = dom('p','study-profile-feedback');
  status.setAttribute('role','status');

  async function load({retryClock = false} = {}) {
    const version = ++request;
    try {
      if (own && retryClock) await flushClock?.().catch(() => {});
      if (!active(version)) return;
      const [about,shelf,privatePrefs,summary] = await Promise.all([
        client.rpc('read_study_profile',{target_user:userId}).then(checked),
        loadBooks(),
        own ? client.from('study_profile_preferences').select(prefsFields).eq('user_id',userId).maybeSingle().then(checked) : null,
        client.rpc('read_learning_summary',{target_user:userId}).then(checked)
      ]);
      if (!active(version)) return;
      if (!about) { message.textContent = 'Perfil não encontrado.'; return; }
      profile = about;
      books = shelf;
      learning = summary;
      preferences = {...defaultPrefs,...privatePrefs};
      paint();
    } catch (error) {
      if (active(version)) {
        message.textContent = error.message || 'Não foi possível abrir o perfil.';
        page.replaceChildren(message,action('Tentar novamente','undo-2',() => void load({retryClock:true})));
      }
    }
  }

  function banner() {
    const container = dom('header','study-profile-hero');
    const cover = dom('div','study-profile-banner');
    cover.dataset.theme = Object.hasOwn(themes,profile.theme) ? profile.theme : 'violet';
    if (validBookImage(profile.cover)) {
      const img = dom('img');
      img.alt = '';
      img.src = profile.cover;
      cover.append(img);
    }
    const identity = dom('div','study-profile-identity');
    const photo = dom('span','study-profile-photo',profile.username.slice(0,2).toUpperCase());
    if (validBookImage(profile.avatar)) {
      const img = dom('img');
      img.src = profile.avatar;
      img.alt = '';
      photo.replaceChildren(img);
    }
    const title = dom('div','study-profile-title');
    const name = dom('h1','',profile.display_name || profile.username);
    const handle = dom('p','study-profile-handle','@'+profile.username);
    title.append(name,handle);
    if (Object.hasOwn(activity,profile.status)) {
      const badge = dom('p','study-profile-availability',activity[profile.status]);
      badge.prepend(iconNode(profile.status === 'together' ? 'users' : profile.status === 'projects' ? 'layers' : 'book-open'));
      title.append(badge);
    }
    const controls = dom('div','study-profile-actions');
    controls.append(action('Copiar link','copy',async () => {
      try { await navigator.clipboard.writeText(location.href); status.textContent = 'Link do perfil copiado.'; }
      catch { status.textContent = 'Copie o endereço da página na barra do navegador.'; }
    }));
    if (own) controls.prepend(action('Editar perfil','pencil',showEditor,'button primary'),
      action('Conta','settings',account));
    identity.append(photo,title,controls);
    container.append(cover,identity);
    return container;
  }

  function paint() {
    page.replaceChildren(banner(),status);
    const content = dom('div','study-profile-content');
    const side = dom('div','study-profile-side');
    const about = dom('section','study-profile-panel');
    about.append(heading('Sobre','notebook-pen'));
    if (profile.bio) about.append(dom('p','study-profile-bio',profile.bio));
    if (profile.subject) {
      const interest = dom('p','study-profile-interest',profile.subject);
      interest.prepend(iconNode('bookmark'));
      about.append(interest);
    }
    const safeUrl = bookLink(profile.link);
    if (safeUrl) {
      const link = dom('a','button study-profile-link','Abrir link');
      link.prepend(iconNode('external-link'));
      link.href = safeUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      about.append(link);
    }
    if (about.children.length === 1) about.append(dom('p','meta',own ? 'Adicione uma bio e conte o que você está estudando.' : 'Nenhuma apresentação cadastrada.'));
    if (own) about.append(action('Editar foto e áudio','image',avatar));
    side.append(about);
    if (profile.focus) {
      const focus = dom('section','study-profile-panel');
      focus.append(heading('Ritmo de estudo','timer'));
      const stats = dom('div','study-profile-stats');
      stats.append(stat('Tempo de foco', 'timer', hours(profile.focus.minutes)),
        stat('Sessões concluídas','check', Number(profile.focus.sessions).toLocaleString('pt-BR')),
        stat('Nesta semana','calendar-days',hours(profile.focus.weekly_minutes)));
      focus.append(stats);
      if (profile.focus.weekly_goal > 0) {
        const weekly = dom('div','study-profile-week');
        const info = dom('div','study-profile-week-label');
        info.append(dom('strong','','Meta semanal'),dom('span','meta',hours(profile.focus.weekly_minutes)+' / '+hours(profile.focus.weekly_goal)));
        const progress = dom('progress');
        progress.max = profile.focus.weekly_goal;
        progress.value = Math.min(profile.focus.weekly_minutes,progress.max);
        progress.setAttribute('aria-label','Progresso da meta semanal');
        weekly.append(info,progress);
        focus.append(weekly);
      }
      if (own && !profile.focus.shared) focus.append(dom('p','meta','Seu histórico de foco é privado.'));
      side.append(focus);
    }

    const collection = dom('div','study-profile-collection');
    const goals = dom('section','study-profile-panel');
    goals.append(heading('Metas públicas','list-checks'));
    if (profile.weekly_goal > 0 && !profile.focus) {
      goals.append(dom('p','meta','Meta semanal de foco: '+hours(profile.weekly_goal)+'.'));
    }
    if (!profile.goals?.length) goals.append(dom('p','meta',own
      ? 'Adicione suas metas em Editar perfil.' : 'Nenhuma meta cadastrada por enquanto.'));
    else {
      const list = dom('ul','study-profile-goals');
      for (const goal of profile.goals) {
        const item = dom('li',goal.done ? 'goal-complete' : '');
        item.append(iconNode(goal.done ? 'square-check' : 'square'),dom('span','',goal.title),
          dom('small','meta',goal.done ? 'Concluída' : 'Em andamento'));
        list.append(item);
      }
      goals.append(list);
    }
    const shelf = dom('section','study-profile-panel');
    shelf.append(heading('Livros públicos','book-open'));
    if (!books.length) shelf.append(dom('p','meta','Nenhum livro publicado neste perfil.'));
    else {
      const list = dom('div','book-shelf-list study-profile-books');
      for (const book of books) addBook(list,book,book.subject,() => openBook(book.id));
      shelf.append(list);
    }
    if (learning) collection.append(learningPanel(learning,own));
    collection.append(goals,shelf);
    content.append(side,collection);
    page.append(content);
  }

  function showEditor() {
    const version = ++request;
    const current = preferences;
    const head = banner();
    head.querySelector('.study-profile-actions').replaceChildren(action('Voltar ao perfil','arrow-left',() => paint()));
    const form = dom('form','study-profile-edit');
    form.innerHTML = `
      <section class="study-profile-panel study-profile-edit-main">
        <h2 class="study-profile-section-heading">${icon('pencil')} Personalizar perfil</h2>
        <label>Nome de exibição<input name="display_name" maxlength="60" placeholder="Como quer aparecer"></label>
        <label>Bio<textarea name="bio" rows="4" maxlength="700" placeholder="Conte um pouco sobre você"></textarea></label>
        <label>O que você está estudando<input name="subject" maxlength="80" placeholder="Ex.: Engenharia e programação"></label>
        <label>Link no perfil<input name="link" type="url" maxlength="500" placeholder="https://"></label>
        <label>Status<select name="status"><option value="">Sem status</option></select></label>
        <label>Cor do perfil<select name="theme"></select></label>
        <label>Imagem de capa<input name="cover" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <div class="study-profile-actions" data-profile-media></div>
        <div class="study-profile-cover-preview" data-profile-cover></div>
      </section>
      <section class="study-profile-panel study-profile-edit-goals">
        <h2 class="study-profile-section-heading">${icon('list-checks')} Metas públicas</h2>
        <p class="meta">Todas as metas aparecem no seu perfil para quem tem conta no Estúdio.</p>
        <label class="option"><input name="show_focus" type="checkbox"> Mostrar meu tempo de estudo no perfil</label>
        <label class="option"><input name="show_learning_summary" type="checkbox"> Mostrar meu resumo de livros, exercícios e temas no perfil</label>
        <label>Meta semanal de foco em minutos<input name="weekly_goal" type="number" min="0" max="6000" step="1" placeholder="0"></label>
        <p class="meta">Use 0 se quiser deixar a meta semanal em branco.</p>
        <div class="study-profile-goal-editor" data-goals></div>
        <button type="button" class="button" data-add-goal>${icon('plus')} Adicionar meta</button>
      </section>
      <div class="study-profile-form-footer">
        <p class="study-profile-feedback" role="status"></p>
        <button class="button primary" type="submit">${icon('save')} Salvar perfil</button>
      </div>`;
    const fields = form.elements;
    for (const key of ['display_name','bio','subject','link']) fields[key].value = current[key];
    for (const [key,label] of Object.entries(themes)) fields.theme.add(new Option(label,key));
    for (const [key,label] of Object.entries(activity)) fields.status.add(new Option(label,key));
    fields.theme.value = current.theme;
    fields.status.value = current.status;
    fields.show_focus.checked = current.show_focus;
    fields.show_learning_summary.checked = current.show_learning_summary;
    fields.weekly_goal.value = current.weekly_goal || '';
    const note = form.querySelector('[role="status"]');
    const goals = form.querySelector('[data-goals]');
    const coverPreview = form.querySelector('[data-profile-cover]');
    const removeCover = action('Remover capa','trash-2',() => {
      cover = '';
      coverTask = undefined;
      fields.cover.value = '';
      updateCover();
    });
    form.querySelector('[data-profile-media]').append(removeCover);
    let cover = current.cover, coverTask;
    function updateCover() {
      coverPreview.dataset.theme = fields.theme.value;
      coverPreview.replaceChildren();
      if (validBookImage(cover)) {
        const image = dom('img');
        image.src = cover;
        image.alt = 'Prévia da capa';
        coverPreview.append(image);
      }
      removeCover.hidden = !cover;
    }
    fields.theme.onchange = updateCover;
    fields.cover.onchange = () => {
      const file = fields.cover.files[0];
      if (!file) return;
      const job = resizeBookImage(file,{edge:1400,max:215000}).then(value => ({value}), error => ({error}));
      coverTask = job;
      void job.then(result => {
        if (!active(version) || coverTask !== job) return;
        if (result.error) note.textContent = result.error.message;
        else { cover = result.value; note.textContent = ''; updateCover(); }
      });
    };

    function addGoal(goal = {},focus = false) {
      if (goals.children.length >= 8) { note.textContent = 'Você pode criar até 8 metas.'; return; }
      const row = dom('fieldset','study-profile-goal-field');
      const title = dom('input');
      title.maxLength = 160;
      title.placeholder = 'Ex.: Concluir o curso de Java';
      title.setAttribute('aria-label','Título da meta');
      title.value = goal.title || '';
      function option(label,value) {
        const wrapper = dom('label','option');
        const input = dom('input');
        input.type = 'checkbox';
        input.checked = Boolean(value);
        wrapper.append(input,label);
        return [wrapper,input];
      }
      const [progress,done] = option('Concluída',goal.done);
      const deleteButton = action('Remover','x',() => row.remove());
      const options = dom('div','study-profile-goal-options');
      options.append(progress,deleteButton);
      row.append(dom('legend','','Meta'),title,options);
      row.readGoal = () => ({title:title.value.trim(),done:done.checked,shared:true});
      goals.append(row);
      if (focus) title.focus();
    }
    for (const goal of current.goals) addGoal(goal);
    form.querySelector('[data-add-goal]').onclick = () => addGoal({},true);
    wireForm(form,note,async () => {
      const uploaded = await coverTask;
      if (uploaded?.error && coverTask) throw uploaded.error;
      const fieldsValue = Object.fromEntries(['display_name','bio','subject','link','theme','status']
        .map(name => [name,fields[name].value.trim()]));
      if (fieldsValue.link && !bookLink(fieldsValue.link)) throw Error('Use um link HTTPS válido.');
      const values = {
        ...fieldsValue,cover,show_focus:fields.show_focus.checked,show_learning_summary:fields.show_learning_summary.checked,weekly_goal:Number(fields.weekly_goal.value || 0),
        goals:[...goals.children].map(row => row.readGoal()).filter(goal => goal.title)
      };
      checked(await client.from('study_profile_preferences').upsert({user_id:userId,...values}).select('user_id').single());
      if (!active(version)) return;
      status.textContent = 'Perfil atualizado.';
      await load();
    });
    page.replaceChildren(head,form);
    updateCover();
  }

  void load({retryClock:true});
  return () => { disposed = true; request++; };
}
