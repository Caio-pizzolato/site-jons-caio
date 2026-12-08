import { icon as glyph, iconNode } from './icons.js';
import { bookCover, validBookImage } from './book-media.js';
import { openSharedBook } from './book-reader.js';

const reactions = {
  heart: ['❤️', 'Curtir'],
  laugh: ['😂', 'Rir'],
  clap: ['👏', 'Aplaudir']
};
const messageFields = 'id,user_id,created_at,body,image,book,flight_profiles!community_messages_user_id_fkey(username)';
const dayFormat = new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'long',year:'numeric'});
const timeFormat = new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'});
function avatarFor(author) {
  const circle = document.createElement('span');
  circle.className = 'chat-avatar';
  circle.setAttribute('aria-hidden','true');
  circle.textContent = author.username.slice(0,2).toUpperCase();
  if (author.avatar) {
    const image = document.createElement('img');
    image.alt = '';
    image.hidden = true;
    image.addEventListener('load', () => { image.hidden = false; }, {once:true});
    image.src = author.avatar;
    circle.append(image);
  }
  return circle;
}

const validPhoto = file => ['image/jpeg','image/png','image/webp'].includes(file.type) && file.size <= 512*1024;

function photoData(file) {
  if (!validPhoto(file)) {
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
  if (validBookImage(book.cover)) {
    const art = document.createElement('div');
    art.className = 'book-reader-cover';
    art.append(bookCover(book));
    details.append(art);
  }
  if (book.introduction) {
    const intro = document.createElement('p');
    intro.className = 'reading';
    intro.textContent = book.introduction;
    details.append(intro);
  }
  const read = document.createElement('button');
  read.type = 'button';
  read.className = 'button';
  read.textContent = 'Ler em tela cheia';
  read.onclick = () => openSharedBook(book);
  details.append(read);
  return details;
}

export function mountCommunity(root, client, userId, openProfile) {
  root.innerHTML = `
    <section class="community chat-room" aria-labelledby="club-title">
      <header class="chat-room-header">
        <span class="chat-room-icon">${glyph('chat')}</span>
        <div><h1 id="club-title">resenhax do clubexxx</h1><p>Conversa geral</p></div>
      </header>
      <div class="chat-scroll-area">
        <div class="community-feed" role="region" aria-label="Mensagens recentes" tabindex="0">
          <p class="chat-loading">Carregando conversa…</p>
        </div>
        <button class="button chat-jump" type="button" hidden>${glyph('down')} Ir para o fim</button>
      </div>
      <form class="chat-composer">
        <div class="chat-attachment" hidden></div>
        <div class="chat-entry">
          <label class="chat-pick" title="Anexar foto">
            ${glyph('photo')}
            <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Anexar foto">
          </label>
          <textarea name="body" rows="1" maxlength="2000" aria-label="Mensagem" placeholder="Escreva uma mensagem…"></textarea>
          <button class="chat-send" type="submit" aria-label="Enviar mensagem">${glyph('send')}<span>Enviar</span></button>
        </div>
        <p class="chat-notice" role="status"></p>
      </form>
    </section>
    <dialog class="chat-photo-dialog" aria-labelledby="chat-photo-title">
      <div class="dialog-header"><h2 id="chat-photo-title"></h2><button type="button" class="button close" aria-label="Fechar foto">${glyph('x')}</button></div>
      <img alt="">
    </dialog>`;
  const feed = root.querySelector('.community-feed');
  const form = root.querySelector('form');
  const status = root.querySelector('[role="status"]');
  const jumpButton = root.querySelector('.chat-jump');
  const attachment = form.querySelector('.chat-attachment');
  const photoInput = form.elements.photo;
  const textbox = form.elements.body;
  const submit = form.querySelector('[type="submit"]');
  const photoDialog = root.querySelector('.chat-photo-dialog');
  photoDialog.querySelector('button').onclick = () => photoDialog.close();
  let previewUrl, hasOlder = false;
  const authors = new Map();
  const messages = new Map();
  let oldest, newest, busy = false, disposed = false, firstLoad = true;
  let signature, pending;
  let visibleMessages;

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

  function nearLatest() {
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
  }
  function syncJump() { jumpButton.hidden = nearLatest(); }
  function scrollToLatest() { feed.scrollTop = feed.scrollHeight; syncJump(); }
  feed.addEventListener('scroll',syncJump,{passive:true});
  jumpButton.onclick = scrollToLatest;

  function draw(rows, counts, jump) {
    const previous = feed.scrollHeight;
    const nearBottom = nearLatest();
    const historyButton = feed.querySelector('.chat-history');
    const openBooks = new Set([...feed.querySelectorAll('details[open][data-section]')].map(section => section.dataset.section));
    feed.replaceChildren();
    if (hasOlder) {
      const history = historyButton || button('Ver mensagens anteriores','Ver mensagens anteriores',() => refresh('older'));
      history.classList.add('chat-history');
      feed.append(history);
    }
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.innerHTML = '<span class="chat-room-icon">' + glyph('chat') + '</span><strong>A conversa começa aqui</strong><p>Mande uma mensagem, uma foto ou compartilhe um livro da biblioteca.</p>';
      feed.append(empty);
    }
    let previousDay;
    for (const row of rows) {
      const date = new Date(row.created_at);
      const day = dayFormat.format(date);
      if (day !== previousDay) {
        const divider = document.createElement('div');
        divider.className = 'chat-day';
        divider.textContent = day;
        feed.append(divider);
        previousDay = day;
      }
      const author = authors.get(row.user_id) || {username:row.flight_profiles?.username || 'Conta do Estúdio'};
      const article = document.createElement('article');
      article.className = 'chat-message' + (row.user_id === userId ? ' chat-mine' : '');
      if (visibleMessages && !visibleMessages.has(row.id) && jump !== 'older') {
        article.classList.add('chat-message-arriving');
      }
      const line = document.createElement('div');
      line.className = 'chat-line';
      const byline = document.createElement('div');
      byline.className = 'chat-byline';
      const title = button(author.username,'Abrir perfil de '+author.username,() => openProfile(row.user_id));
      title.classList.add('profile-link');
      const time = document.createElement('time');
      time.dateTime = row.created_at;
      time.textContent = timeFormat.format(date);
      byline.append(title,time);
      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble';
      line.append(byline,bubble);
      article.append(avatarFor(author),line);
      if (row.body) {
        const paragraph = document.createElement('p');
        paragraph.className = 'reading';
        paragraph.textContent = row.body;
        bubble.append(paragraph);
      }
      if (row.image) {
        const image = document.createElement('img');
        image.src = row.image;
        image.alt = 'Foto enviada por ' + author.username;
        image.loading = 'lazy';
        const zoom = button('', 'Ampliar foto de ' + author.username, () => {
          photoDialog.querySelector('h2').textContent = 'Foto de ' + author.username;
          const fullImage = photoDialog.querySelector('img');
          fullImage.src = row.image;
          fullImage.alt = image.alt;
          photoDialog.showModal();
        });
        zoom.className = 'chat-image-button';
        zoom.append(image);
        bubble.append(zoom);
      }
      if (row.book) {
        const book = bookPreview(row.book);
        [book,...book.querySelectorAll('details')].forEach((section,index) => {
          section.dataset.section = row.id + '-' + index;
          section.open = openBooks.has(section.dataset.section);
        });
        bubble.append(book);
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
        reaction.title = label;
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
      line.append(actions);
      feed.append(article);
    }
    visibleMessages = new Set(rows.map(row => row.id));
    if (jump === 'older') feed.scrollTop += feed.scrollHeight - previous;
    else if (jump === 'newest' || nearBottom) scrollToLatest();
    syncJump();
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
        hasOlder = page.length === 30;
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
      const missing = [...new Set([...messages.values()].map(row => row.user_id))].filter(id => !authors.has(id));
      for (let i=0;i<missing.length;i+=25) {
        const batch = missing.slice(i,i+25);
        const profiles = check(await client.from('flight_profiles').select('user_id,username,avatar').in('user_id',batch));
        profiles.forEach(author => authors.set(author.user_id,author));
      }
      if (disposed) return;
      const rows = [...messages.values()].sort((a,b) => a.id-b.id);
      const next = JSON.stringify([hasOlder,rows.map(row => row.id),[...counts].map(([id,values]) => [id,[...values]])]);
      if (next !== signature) {
        draw(rows,counts,direction);
        signature = next;
      }
    } catch (error) {
      report(error);
      const loading = feed.querySelector('.chat-loading');
      if (loading) loading.textContent = 'Não foi possível carregar a conversa. Tentaremos novamente.';
    }
    finally {
      busy = false;
      if (pending) {
        const nextDirection = pending;
        pending = undefined;
        void refresh(nextDirection);
      }
    }
  }

  function clearAttachment() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    photoInput.value = '';
    attachment.replaceChildren();
    attachment.hidden = true;
  }

  photoInput.addEventListener('change', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const file = photoInput.files[0];
    if (!file) { clearAttachment(); return; }
    if (!validPhoto(file)) {
      clearAttachment();
      report(new Error('Escolha uma foto JPG, PNG ou WebP de até 512 KB.'));
      return;
    }
    previewUrl = URL.createObjectURL(file);
    const preview = document.createElement('img');
    preview.src = previewUrl;
    preview.alt = 'Prévia do anexo';
    const fileName = document.createElement('span');
    fileName.textContent = file.name;
    const remove = button('','Remover foto',clearAttachment);
    remove.append(iconNode('x'));
    attachment.replaceChildren(preview,fileName,remove);
    attachment.hidden = false;
    status.textContent = '';
    textbox.focus();
  });

  textbox.addEventListener('keydown',event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!submit.disabled) form.requestSubmit();
    }
  });

  form.onsubmit = async event => {
    event.preventDefault();
    const body = textbox.value.trim();
    const file = photoInput.files[0];
    if (submit.disabled) return;
    if (!body && !file) { status.textContent = 'Escreva uma mensagem ou selecione uma foto.'; return; }
    submit.disabled = photoInput.disabled = textbox.disabled = true;
    try {
      const image = file ? await photoData(file) : null;
      check(await client.from('community_messages').insert({body,image}));
      form.reset();
      clearAttachment();
      status.textContent = 'Mensagem enviada.';
      await refresh('newest');
    } catch (error) { report(error); }
    finally {
      submit.disabled = photoInput.disabled = textbox.disabled = false;
      if (!disposed) textbox.focus();
    }
  };

  refresh('newest');
  const timer = setInterval(() => { if (!document.hidden) refresh(); },5000);
  return () => {
    disposed = true;
    clearAttachment();
    clearInterval(timer);
  };
}
