const reactions = {
  heart: ['❤️', 'Curtir'],
  laugh: ['😂', 'Rir'],
  clap: ['👏', 'Aplaudir']
};
const messageFields = 'id,user_id,created_at,body,image,book,flight_profiles!community_messages_user_id_fkey(username)';
const dateFormat = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'});

function photoData(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 512*1024) {
    throw new Error('Escolha uma foto JPG, PNG ou WebP de até 512 KB.');
  }
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    reader.readAsDataURL(file);
  });
}

function bookPreview(book) {
  const details = document.createElement('details');
  details.className = 'chat-book';
  const summary = document.createElement('summary');
  summary.textContent = book.title;
  const info = document.createElement('p');
  info.className = 'meta';
  info.textContent = book.subject + ' · ' + book.chapters.length + (book.chapters.length === 1 ? ' capítulo' : ' capítulos');
  details.append(summary,info);
  if (book.introduction) {
    const intro = document.createElement('p');
    intro.className = 'reading';
    intro.textContent = book.introduction;
    details.append(intro);
  }
  for (const chapter of book.chapters) {
    const section = document.createElement('details');
    const heading = document.createElement('summary');
    const text = document.createElement('p');
    heading.textContent = chapter.title;
    text.className = 'reading';
    text.textContent = chapter.body;
    section.append(heading,text);
    details.append(section);
  }
  return details;
}

export function mountCommunity(root, client, userId) {
  root.innerHTML = '<div class="page-heading"><h1>Comunidade</h1><p>Converse com quem tem conta no Estúdio e compartilhe fotos.</p></div><section class="community card" aria-label="Conversa geral"><button type="button" class="button" id="chat-history" hidden>Ver mensagens anteriores</button><div class="community-feed" role="region" aria-label="Mensagens recentes" tabindex="0"></div><form class="chat-composer"><label>Mensagem<textarea name="body" rows="2" maxlength="2000" placeholder="Escreva uma mensagem"></textarea></label><div class="actions"><label class="chat-file">Foto (até 512 KB)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><button class="button primary">Enviar</button></div></form><p class="meta" role="status"></p></section>';
  const feed = root.querySelector('.community-feed');
  const form = root.querySelector('form');
  const status = root.querySelector('[role="status"]');
  const history = root.querySelector('#chat-history');
  const messages = new Map();
  let oldest, newest, busy = false, disposed = false, firstLoad = true;
  let signature, pending;

  const report = error => { if (!disposed) status.textContent = error.message || 'Ocorreu um erro na conversa.'; };
  const check = ({data,error}) => { if (error) throw error; return data; };

  function button(text, label, task) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'button';
    element.textContent = text;
    element.setAttribute('aria-label',label);
    element.onclick = async () => {
      element.disabled = true;
      try { await task(); }
      catch (error) { report(error); }
      finally { element.disabled = false; }
    };
    return element;
  }

  function draw(rows, counts, jump) {
    const previous = feed.scrollHeight;
    const nearBottom = previous - feed.scrollTop - feed.clientHeight < 45;
    const openBooks = new Set([...feed.querySelectorAll('details[open][data-section]')].map(section => section.dataset.section));
    feed.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'meta';
      empty.textContent = 'A conversa ainda está vazia.';
      feed.append(empty);
    }
    for (const row of rows) {
      const article = document.createElement('article');
      article.className = 'chat-message';
      const title = document.createElement('strong');
      title.textContent = row.flight_profiles?.username || 'Conta do Estúdio';
      const time = document.createElement('time');
      time.dateTime = row.created_at;
      time.textContent = dateFormat.format(new Date(row.created_at));
      article.append(title,time);
      if (row.body) {
        const paragraph = document.createElement('p');
        paragraph.className = 'reading';
        paragraph.textContent = row.body;
        article.append(paragraph);
      }
      if (row.image) {
        const image = document.createElement('img');
        image.src = row.image;
        image.alt = 'Foto enviada por ' + title.textContent;
        image.loading = 'lazy';
        article.append(image);
      }
      if (row.book) {
        const book = bookPreview(row.book);
        [book,...book.querySelectorAll('details')].forEach((section,index) => {
          section.dataset.section = row.id + '-' + index;
          section.open = openBooks.has(section.dataset.section);
        });
        article.append(book);
      }
      const actions = document.createElement('div');
      actions.className = 'actions chat-reactions';
      for (const [key,[emoji,label]] of Object.entries(reactions)) {
        const group = counts.get(row.id)?.get(key) || {count:0,mine:false};
        const reaction = button(emoji + (group.count ? ' ' + group.count : ''), label + ' · ' + group.count, async () => {
          const query = client.from('community_reactions');
          check(await (group.mine ? query.delete().eq('message_id',row.id).eq('user_id',userId).eq('emoji',key) : query.insert({message_id:row.id,emoji:key})));
          await refresh();
        });
        reaction.setAttribute('aria-pressed',String(group.mine));
        actions.append(reaction);
      }
      if (row.user_id === userId) {
        actions.append(button('Excluir','Excluir sua mensagem',async () => {
          if (!window.confirm('Excluir esta mensagem da conversa?')) return;
          check(await client.from('community_messages').delete().eq('id',row.id));
          await refresh();
        }));
      }
      article.append(actions);
      feed.append(article);
    }
    if (jump === 'older') feed.scrollTop += feed.scrollHeight - previous;
    else if (jump || nearBottom) feed.scrollTop = feed.scrollHeight;
  }

  async function refresh(direction) {
    if (disposed) return;
    if (busy) { pending = direction || pending || 'latest'; return; }
    busy = true;
    try {
      if (firstLoad || direction === 'older') {
        let query = client.from('community_messages').select(messageFields).order('id',{ascending:false}).limit(30);
        if (direction === 'older') query = query.lt('id',oldest);
        const page = check(await query);
        if (page.length) oldest = page.at(-1).id;
        if (firstLoad && page.length) newest = page[0].id;
        page.forEach(row => messages.set(row.id,row));
        firstLoad = false;
        history.hidden = page.length < 30;
      } else {
        const query = client.from('community_messages').select(messageFields).order('id').limit(30);
        const page = check(await (newest ? query.gt('id',newest) : query));
        if (page.length) newest = page.at(-1).id;
        if (!oldest && page.length) oldest = page[0].id;
        page.forEach(row => messages.set(row.id,row));
      }

      const counts = new Map();
      const ids = [...messages.keys()];
      for (let i=0;i<ids.length;i+=50) {
        const batch = ids.slice(i,i+50);
        const existing = check(await client.from('community_messages').select('id').in('id',batch));
        const found = new Set(existing.map(row => row.id));
        batch.filter(id => !found.has(id)).forEach(id => messages.delete(id));
        const query = () => client.from('community_reactions').select('message_id,user_id,emoji').in('message_id',batch).order('message_id').order('user_id').order('emoji');
        for (let offset=0;;offset+=500) {
          const votes = check(await query().range(offset,offset+499));
          for (const vote of votes) {
            if (!counts.has(vote.message_id)) counts.set(vote.message_id,new Map());
            const values = counts.get(vote.message_id);
            const value = values.get(vote.emoji) || {count:0,mine:false};
            value.count++;
            if (vote.user_id === userId) value.mine = true;
            values.set(vote.emoji,value);
          }
          if (votes.length < 500) break;
        }
      }
      if (disposed) return;
      const rows = [...messages.values()].sort((a,b) => a.id-b.id);
      const next = JSON.stringify([rows.map(row => row.id),[...counts].map(([id,values]) => [id,[...values]])]);
      if (next !== signature) {
        draw(rows,counts,direction);
        signature = next;
      }
    } catch (error) { report(error); }
    finally {
      busy = false;
      if (pending) {
        const nextDirection = pending;
        pending = undefined;
        void refresh(nextDirection);
      }
    }
  }

  history.onclick = () => refresh('older');
  form.onsubmit = async event => {
    event.preventDefault();
    const body = form.elements.body.value.trim();
    const file = form.elements.photo.files[0];
    if (!body && !file) { status.textContent = 'Escreva uma mensagem ou selecione uma foto.'; return; }
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const image = file ? await photoData(file) : null;
      check(await client.from('community_messages').insert({body,image}));
      form.reset();
      status.textContent = 'Mensagem enviada.';
      await refresh('newest');
    } catch (error) { report(error); }
    finally { submit.disabled = false; }
  };

  refresh('newest');
  const timer = setInterval(() => { if (!document.hidden) refresh(); },5000);
  return () => { disposed = true; clearInterval(timer); };
}
