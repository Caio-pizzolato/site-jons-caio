import { dom, labelButton } from './tool-ui.js';
import { icon } from './icons.js';

const table = 'call_youtube';
const idPattern = /^[\w-]{11}$/;
let iframeApi;

export function youtubeId(input) {
  try {
    const url = new URL(input.includes('://') ? input : 'https://'+input);
    if (!['http:','https:'].includes(url.protocol)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    const host = url.hostname.toLowerCase().replace(/^www\./,'');
    const id = host === 'youtu.be' ? parts[0] : ['youtube.com','m.youtube.com','music.youtube.com'].includes(host)
      ? (parts[0] === 'watch' ? url.searchParams.get('v') : ['shorts','embed','live'].includes(parts[0]) ? parts[1] : null)
      : null;
    return id && idPattern.test(id) ? id : null;
  } catch { return null; }
}

function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  iframeApi ??= new Promise((resolve,reject) => {
    const script = dom('script');
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(Error('Não foi possível carregar o player do YouTube.'));
    };
    const timer = setTimeout(fail,12000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      resolve(window.YT);
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => { iframeApi = undefined; throw error; });
  return iframeApi;
}

function elapsed(state) {
  return Math.min(86400,state.position_seconds + (state.playing
    ? Math.max(0,(Date.now()-Date.parse(state.anchor_at))/1000) : 0));
}

export function mountCallYoutube(panel,client,search,setOpen) {
  panel.innerHTML = `
    <header class="call-youtube-header">
      <h2><span class="call-youtube-logo" aria-hidden="true"></span>YouTube na chamada</h2>
      <div class="call-youtube-header-actions">
        <button type="button" class="button" data-next disabled>Pular vídeo</button>
        <button type="button" class="button" data-fullscreen hidden>${icon('maximize')}<span>Tela cheia</span></button>
        <button type="button" class="button" data-close>Recolher</button>
      </div>
    </header>
    <div class="call-youtube-grid">
      <section aria-label="Vídeo compartilhado">
        <div class="call-youtube-theater" data-theater>
          <div class="call-youtube-player" data-player><p>Nenhum vídeo na fila.</p></div>
          <div class="call-youtube-fullscreen-actions">
            <button type="button" class="button" data-next disabled>Pular vídeo</button>
            <button type="button" class="button" data-exit-fullscreen>Sair da tela cheia</button>
          </div>
        </div>
        <button type="button" class="button" data-unlock hidden>Ativar reprodução neste dispositivo</button>
        <div class="call-youtube-controls">
          <button type="button" class="button" data-play disabled>Reproduzir para todos</button>
          <label>Posição para todos <input data-seek type="range" min="0" max="0" value="0" disabled></label>
          <label>Meu volume <input data-volume type="range" min="0" max="100" value="100"><output data-volume-value>100%</output></label>
        </div>
        <p class="meta" data-playback role="status"></p>
      </section>
      <section class="call-youtube-sidebar" aria-label="Busca e fila">
        <form data-find><label>Buscar vídeo ou colar um link
          <input name="query" type="search" maxlength="500" required></label>
          <button class="button" type="submit">Buscar ou adicionar</button>
        </form>
        <a class="call-youtube-link" data-external href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer">Abrir YouTube ↗</a>
        <p class="meta" data-feedback role="status"></p>
        <ul class="call-youtube-list" data-results aria-label="Resultados da busca"></ul>
        <button type="button" class="button" data-more hidden>Mais resultados</button>
        <h3>Fila compartilhada</h3>
        <ol class="call-youtube-list" data-queue></ol>
      </section>
    </div>`;
  const find = name => panel.querySelector('[data-'+name+']');
  const searchField = find('find').elements.namedItem('query');
  let state, player, loadedItem, ready = false, disposed = false, deafened = false;
  let lifecycle = 0, searchGeneration = 0, pageToken, query, busy = false, endedItem;
  const playerHost = find('player');
  const theater = find('theater');
  const fullscreen = find('fullscreen');
  const exitFullscreen = find('exit-fullscreen');
  const play = find('play');
  const skipButtons = panel.querySelectorAll('[data-next]');
  const seek = find('seek');
  const volume = find('volume');
  const feedback = find('feedback');
  const playback = find('playback');
  let dragging = false, needsGesture = false, dismissed = false;
  let localMuted = false, volumeAppliedAt = -Infinity;
  const videos = () => (state?.queue ?? []).filter(item => item && typeof item.key === 'string' && idPattern.test(item.id));
  const current = () => videos().find(item => item.key === state?.playing_item);

  function applyVolume() {
    if (!ready) return;
    volumeAppliedAt = performance.now();
    player.setVolume(Number(volume.value));
    if (deafened || localMuted) player.mute();
    else player.unMute();
  }
  function rememberPlayerVolume() {
    if (!ready || deafened || performance.now()-volumeAppliedAt < 500) return;
    const value = player.getVolume();
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    volume.value = String(value);
    localMuted = player.isMuted();
    find('volume-value').textContent = localMuted ? 'Mudo' : volume.value+'%';
  }
  function sync(force = false) {
    if (!ready || !current() || panel.hidden) return;
    const duration = player.getDuration();
    const position = elapsed(state);
    const playerState = player.getPlayerState();
    if (duration > 0 && Number.isFinite(duration)) {
      seek.max = String(duration);
      seek.disabled = false;
      if (!dragging) seek.value = String(Math.min(duration,position));
    }
    if (state.playing && endedItem === current().key && !force) return;
    if ((force || Math.abs(player.getCurrentTime()-position) > 2.5) && !(needsGesture && state.playing)) {
      if (duration > 0 && position < duration) player.seekTo(position,true);
    }
    if (!state.playing && playerState !== 2 && playerState !== 5) player.pauseVideo();
    if (state.playing && !needsGesture && [2,5,-1].includes(playerState)) player.playVideo();
  }
  function resetPlayer() {
    lifecycle++;
    rememberPlayerVolume();
    player?.destroy();
    player = loadedItem = endedItem = undefined;
    ready = needsGesture = dragging = false;
    seek.disabled = find('unlock').hidden = true;
    fullscreen.hidden = true;
    playerHost.replaceChildren();
  }
  async function renderPlayer(item) {
    resetPlayer();
    playback.textContent = '';
    if (!item) {
      playerHost.append(dom('p','','Nenhum vídeo na fila.'));
      return;
    }
    const ticket = lifecycle;
    loadedItem = item.key;
    playerHost.append(dom('p','','Carregando YouTube…'));
    try {
      const YT = await loadPlayer();
      if (disposed || panel.hidden || ticket !== lifecycle) return;
      const slot = dom('div');
      playerHost.replaceChildren(slot);
      player = new YT.Player(slot,{
        videoId:item.id,playerVars:{playsinline:1,fs:1,origin:location.origin,start:Math.floor(elapsed(state))},
        events:{
          onReady(event) {
            if (ticket !== lifecycle) return;
            ready = true;
            player = event.target;
            player.getIframe().allowFullscreen = true;
            fullscreen.hidden = !theater.requestFullscreen;
            applyVolume();
            sync(true);
          },
          onAutoplayBlocked() {
            if (ticket !== lifecycle) return;
            needsGesture = true;
            find('unlock').hidden = false;
          },
          onStateChange(event) {
            if (ticket !== lifecycle || !ready) return;
            if (event.data === 1) { needsGesture = false; find('unlock').hidden = true; }
            if (event.data === 0 && state?.playing && current()?.key === item.key) {
              endedItem = item.key;
              void advance(item.key);
            }
          },
          onError() {
            if (ticket === lifecycle) playback.textContent = 'Este vídeo não está disponível no player incorporado. Escolha o próximo da fila.';
          }
        }
      });
    } catch (error) {
      if (ticket === lifecycle) {
        playerHost.replaceChildren(dom('p','',error.message),labelButton('Tentar novamente',() => void renderPlayer(item)));
      }
    }
  }

  function receive(row) {
    if (!row || disposed || (state && row.revision < state.revision)) return;
    const previous = state;
    if (previous?.revision === row.revision) { sync(); return; }
    state = row;
    if (previous?.position_seconds !== row.position_seconds || previous?.playing !== row.playing) endedItem = undefined;
    const item = current();
    play.disabled = !item;
    for (const button of skipButtons) button.disabled = !item;
    play.textContent = state.playing ? 'Pausar para todos' : 'Reproduzir para todos';
    const queue = find('queue');
    queue.replaceChildren(...videos().map(video => {
      const entry = dom('li');
      const title = dom('span','',video.title || video.id);
      entry.append(title);
      if (video.key === item?.key) entry.append(dom('small','meta','Agora'));
      else entry.append(labelButton('Remover',() => void mutate(s => ({queue:s.queue.filter(v => v.key !== video.key)}))));
      return entry;
    }));
    if (panel.hidden) {
      if (item && state.playing && !dismissed) open();
      return;
    }
    if (item?.key !== loadedItem || (!item && !playerHost.childElementCount)) void renderPlayer(item);
    else sync(previous?.position_seconds !== row.position_seconds || previous?.playing !== row.playing);
  }

  async function read() {
    const {data,error} = await client.from(table).select('*').eq('id',true).single();
    if (error) throw error;
    receive(data);
  }
  async function mutate(change) {
    if (!state || busy || disposed) return;
    busy = true;
    try {
      for (let attempt=0;attempt<3;attempt++) {
        const patch = change(state);
        if (!patch) return;
        const {data,error} = await client.from(table).update(patch).eq('id',true).eq('revision',state.revision).select('*').maybeSingle();
        if (error) throw error;
        if (data) { receive(data); return; }
        await read();
      }
      throw Error('A fila mudou. Tente novamente.');
    } catch (error) { if (!disposed) feedback.textContent = error.message; }
    finally { busy = false; }
  }
  function add(video) {
    if (!state) { feedback.textContent = 'Aguarde a conexão com a fila.'; return; }
    const item = {id:video.id,key:crypto.randomUUID(),title:(video.title || 'Vídeo do YouTube').slice(0,160)};
    void mutate(s => {
      if (s.queue.length >= 30) throw Error('A fila já tem 30 vídeos.');
      const queue = [...s.queue,item];
      return s.playing_item ? {queue} : {queue,playing_item:item.key,playing:true,position_seconds:0};
    });
  }
  function advance(expected) {
    return mutate(s => {
      if (s.playing_item !== expected) return;
      const queue = s.queue.filter(item => item.key !== expected);
      return {queue,playing_item:queue[0]?.key ?? null,playing:queue.length > 0,position_seconds:0};
    });
  }
  async function findVideos(term,token) {
    const request = ++searchGeneration;
    feedback.textContent = 'Buscando no YouTube…';
    find('more').hidden = true;
    try {
      const result = await search(term,token);
      if (disposed || request !== searchGeneration) return;
      const list = find('results');
      if (!token) list.replaceChildren();
      for (const video of result.items) {
        const item = dom('li');
        const image = dom('img');
        image.alt = '';
        image.loading = 'lazy';
        image.src = 'https://i.ytimg.com/vi/'+video.id+'/mqdefault.jpg';
        const description = dom('span');
        const decode = value => String(value ?? '').replace(/&(amp|quot|apos|lt|gt|#39);/g,(_,name) =>
          ({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>','#39':"'"})[name]);
        const title = decode(video.title);
        description.append(dom('strong','',title),dom('small','meta',decode(video.channel)));
        item.append(image,description,labelButton('Adicionar',() => add({...video,title})));
        list.append(item);
      }
      query = term;
      pageToken = result.next;
      find('more').hidden = !pageToken;
      feedback.textContent = list.childElementCount ? '' : 'Nenhum vídeo encontrado.';
    } catch (error) { if (!disposed && request === searchGeneration) feedback.textContent = error.message; }
  }

  find('more').onclick = () => void findVideos(query,pageToken);
  function updateExternalLink() {
    const term = searchField.value.trim();
    const id = youtubeId(term);
    const link = find('external');
    link.href = id ? 'https://www.youtube.com/watch?v='+id :
      term ? 'https://www.youtube.com/results?'+new URLSearchParams({search_query:term}) : 'https://www.youtube.com/';
    link.textContent = term && !id ? 'Buscar no site do YouTube ↗' : 'Abrir YouTube ↗';
  }
  searchField.oninput = updateExternalLink;
  find('find').onsubmit = event => {
    event.preventDefault();
    const term = searchField.value.trim();
    if (!term) return;
    const id = youtubeId(term);
    if (id) {
      feedback.textContent = '';
      add({id,title:'YouTube · '+id});
      event.currentTarget.reset();
      updateExternalLink();
    } else if (term.length <= 120) void findVideos(term);
    else feedback.textContent = 'Use até 120 caracteres para pesquisar ou cole um link de vídeo válido.';
  };
  play.onclick = () => {
    const item = current();
    if (!item) return;
    const playing = !state.playing;
    if (playing && needsGesture && ready) { needsGesture = false; player.playVideo(); }
    void mutate(s => s.playing_item === item.key ? {playing,position_seconds:elapsed(s)} : undefined);
  };
  for (const button of skipButtons) button.onclick = () => void advance(current()?.key);
  seek.onpointerdown = () => { dragging = true; };
  seek.onpointerup = seek.onpointercancel = seek.onblur = () => { dragging = false; };
  seek.onchange = () => {
    dragging = false;
    const item = current();
    const position = Number(seek.value);
    void mutate(s => s.playing_item === item?.key ? {position_seconds:position} : undefined);
  };
  volume.oninput = () => {
    localMuted = false;
    find('volume-value').textContent = volume.value+'%';
    applyVolume();
  };
  find('unlock').onclick = () => {
    needsGesture = false;
    find('unlock').hidden = true;
    sync(true);
  };
  fullscreen.onclick = async () => {
    try {
      await theater.requestFullscreen();
      exitFullscreen.focus();
    }
    catch { playback.textContent = 'Use o botão de tela cheia no player do YouTube.'; }
  };
  exitFullscreen.onclick = async () => {
    if (document.fullscreenElement !== theater) return;
    await document.exitFullscreen();
    fullscreen.focus();
  };
  function close(restoreFocus=false) {
    dismissed = true;
    panel.hidden = true;
    resetPlayer();
    setOpen(false,restoreFocus);
  }
  function open(focusSearch=false) {
    dismissed = false;
    panel.hidden = false;
    setOpen(true);
    panel.parentElement.scrollTop = 0;
    if (focusSearch) searchField.focus({preventScroll:true});
    void renderPlayer(current());
  }
  find('close').onclick = () => close(true);
  const channel = client.channel('call-youtube')
    .on('postgres_changes',{event:'UPDATE',schema:'public',table},event => receive(event.new))
    .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
  async function refresh() {
    try { await read(); }
    catch (error) { if (!disposed && !state) feedback.textContent = 'Não foi possível conectar à fila. '+error.message; }
  }
  const timer = setInterval(() => {
    if (panel.hidden) return;
    rememberPlayerVolume();
    sync();
  },1250);
  const fallback = setInterval(() => { if (!panel.hidden) void refresh(); },6000);
  void refresh();
  return {
    toggle() {
      if (!panel.hidden) { close(); return; }
      open(true);
      void refresh();
    },
    setDeafened(value) {
      if (deafened === value) return;
      rememberPlayerVolume();
      deafened = value;
      applyVolume();
    },
    dispose() {
      disposed = true;
      clearInterval(timer);
      clearInterval(fallback);
      void client.removeChannel(channel);
      close();
      panel.replaceChildren();
    }
  };
}
