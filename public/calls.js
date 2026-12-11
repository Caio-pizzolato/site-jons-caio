import { checked, dom, labelButton } from './tool-ui.js';
import { icon, iconNode } from './icons.js';
import { validBookImage } from './book-media.js';
import { createCallSounds } from './call-sounds.js';
import { mountCallYoutube } from './call-youtube.js';

export function mountCalls(root,client,access,userId) {
  root.innerHTML = `<section class="call-hud" aria-label="Sala privada">
      <header class="call-hud-header">
        <a class="button call-back" href="#inicio" aria-label="Voltar ao Estúdio">${icon('arrow-left')}</a>
        <span class="call-hud-icon">${icon('headphones')}</span>
        <div><p class="call-kicker">Chamadas</p><h1>Sala privada</h1></div>
        <p class="call-connection" data-connection aria-live="polite">Fora da chamada</p>
        <span class="call-network" data-network hidden>
          <span class="call-network-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span data-ping>— ms</span>
        </span>
      </header>
      <div class="call-stage">
        <section class="call-youtube" id="call-youtube-panel" aria-label="YouTube na chamada" hidden></section>
        <div class="call-waiting">
          <span class="call-waiting-orb">${icon('headphones')}</span>
          <strong data-wait-title>Buscando participantes…</strong>
          <p class="meta">A entrada é exclusiva para perfis convidados.</p>
        </div>
        <div class="private-call-media"></div>
        <ul class="call-roster" aria-label="Participantes" data-density="few"></ul>
      </div>
      <div class="call-dock" data-controls aria-label="Controles da chamada">
        <button class="button primary call-control" type="button" data-join>${icon('phone-call')}<span>Entrar na chamada</span></button>
        <button class="button call-control" type="button" data-mic hidden></button>
        <button class="button call-control" type="button" data-deafen hidden></button>
        <div class="call-share-controls" data-share-controls hidden>
          <select data-share-source aria-label="Fonte do compartilhamento">
            <option value="window">Janela ou aplicativo</option>
            <option value="browser">Aba do navegador</option>
            <option value="monitor">Tela inteira</option>
          </select>
          <button class="button call-control" type="button" data-screen></button>
          <label class="call-share-audio" data-share-audio-option>
            <input type="checkbox" data-share-audio checked> Incluir áudio
          </label>
        </div>
        <button class="button call-control" type="button" data-noise hidden aria-pressed="false">${icon('sliders-horizontal')}<span>Reduzir ruído</span></button>
        <button class="button call-control" type="button" data-youtube aria-controls="call-youtube-panel" aria-expanded="false" hidden><span class="call-youtube-logo" aria-hidden="true"></span><span>YouTube</span></button>
        <button class="button call-control" type="button" data-sound hidden>${icon('volume-2')}<span>Ativar som</span></button>
        <button class="button call-control call-hangup" type="button" data-leave hidden>${icon('phone-off')}<span>Sair da chamada</span></button>
      </div>
      <div class="private-call-settings" hidden>
        <label>Microfone<select data-devices><option value="default">Padrão do sistema</option></select></label>
      </div>
      <p class="call-feedback meta" data-feedback role="status"></p>
    </section>`;
  const find = name => root.querySelector('[data-'+name+']');
  const feedback = find('feedback');
  const media = root.querySelector('.private-call-media');
  const roster = root.querySelector('.call-roster');
  const hud = root.querySelector('.call-hud');
  const volumePanel = dom('div','call-volume-panel');
  volumePanel.hidden = true;
  volumePanel.setAttribute('role','dialog');
  volumePanel.setAttribute('aria-label','Volume individual');
  volumePanel.innerHTML = '<label><span data-volume-name></span><output>100%</output><input type="range" min="0" max="200" value="100" aria-label="Volume individual em porcentagem"></label><button class="button" type="button">Voltar a 100%</button>';
  hud.after(volumePanel);
  const volumeSlider = volumePanel.querySelector('input');
  const volumeValue = volumePanel.querySelector('output');
  let volumeTarget;
  const waiting = root.querySelector('.call-waiting');
  const preferences = root.querySelector('.private-call-settings');
  const join = find('join');
  const sounds = createCallSounds();
  let call, youtube, disposed = false, available = false, connectionState = 'disconnected', previewPending = false;
  const participantsById = new Map();
  const profiles = new Map();
  const pendingProfiles = new Set();
  const pendingControls = new Set();
  let localPing = null;
  const pingQuality = ping => ping === null ? 'unknown' : ping <= 120 ? 'good' : ping <= 240 ? 'fair' : 'poor';
  const connectionLabels = {unknown:'Qualidade da conexão indisponível',good:'Conexão boa',fair:'Conexão regular',poor:'Conexão instável'};
  function closeVolume(restoreFocus = false) {
    if (restoreFocus) volumeTarget?.avatar.focus();
    volumeTarget?.avatar.setAttribute('aria-expanded','false');
    volumeTarget = undefined;
    volumePanel.hidden = true;
  }
  function updateVolume(percent) {
    if (!volumeTarget) return;
    call.setVolume(volumeTarget.id,percent,volumeTarget.screen);
    volumeSlider.value = String(percent);
    volumeValue.textContent = percent+'%';
  }
  function openVolume(entry,event) {
    if (!call || entry.avatar.disabled) return;
    event.preventDefault();
    closeVolume();
    volumeTarget = entry;
    entry.avatar.setAttribute('aria-expanded','true');
    const fullscreen = document.fullscreenElement;
    if (fullscreen?.contains(entry.avatar)) fullscreen.append(volumePanel);
    else hud.after(volumePanel);
    volumePanel.querySelector('[data-volume-name]').textContent = entry.name.textContent;
    volumeSlider.value = String(call.getVolume(entry.id,entry.screen));
    volumeValue.textContent = volumeSlider.value+'%';
    volumePanel.hidden = false;
    const anchor = entry.avatar.getBoundingClientRect();
    const x = event.clientX || anchor.right;
    const y = event.clientY || anchor.bottom;
    volumePanel.style.left = Math.max(8,Math.min(x,window.innerWidth-volumePanel.offsetWidth-8))+'px';
    volumePanel.style.top = Math.max(8,Math.min(y,window.innerHeight-volumePanel.offsetHeight-8))+'px';
    volumeSlider.focus();
  }
  const dismissVolume = event => { if (!volumePanel.contains(event.target)) closeVolume(); };
  document.addEventListener('pointerdown',dismissVolume);
  volumePanel.onkeydown = event => { if (event.key === 'Escape') closeVolume(true); };
  volumeSlider.oninput = () => updateVolume(volumeSlider.valueAsNumber);
  volumePanel.querySelector('button').onclick = () => updateVolume(100);
  function screenVolume(event) {
    const frame = event.target.closest('.call-screen');
    const button = frame?.querySelector('[data-screen-volume]');
    if (!button || (event.type === 'click' && !button.contains(event.target))) return;
    openVolume({id:frame.dataset.presenter,avatar:button,name:frame.querySelector('.call-screen-name'),screen:true},event);
  }
  media.onclick = media.oncontextmenu = screenVolume;
  async function api(action,extra={}) {
    const {data,error} = await client.auth.getSession();
    if (error || data.session?.user.id !== userId) throw Error('Entre novamente no Estúdio.');
    const response = await fetch('/api/calls',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
      body:JSON.stringify({action,...extra})
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Não foi possível acessar as chamadas.');
    return result;
  }
  function report(error) {
    if (!disposed) feedback.textContent = error.message || 'Não foi possível concluir a ação.';
  }
  function labelControl(control,label,glyph) {
    if (control.dataset.label === label) return;
    control.dataset.label = label;
    control.replaceChildren(iconNode(glyph),dom('span','',label));
  }
  function paintPortrait(entry) {
    const profile = profiles.get(entry.id);
    const name = profile?.display_name || entry.displayName;
    entry.name.textContent = name;
    if (entry.picture.dataset.source === (profile?.avatar || '')) return;
    entry.picture.dataset.source = profile?.avatar || '';
    if (!validBookImage(profile?.avatar)) {
      entry.picture.textContent = name.slice(0,2).toUpperCase();
      return;
    }
    const image = dom('img');
    image.src = profile.avatar;
    image.alt = '';
    image.decoding = 'async';
    image.onerror = () => { if (image.isConnected) entry.picture.textContent = name.slice(0,2).toUpperCase(); };
    entry.picture.replaceChildren(image);
  }
  function loadPortraits(people) {
    const ids = people.map(person => person.id).filter(id => !profiles.has(id) && !pendingProfiles.has(id));
    if (!ids.length) return;
    ids.forEach(id => pendingProfiles.add(id));
    void client.from('study_people').select('user_id,display_name,avatar').in('user_id',ids).then(result => {
      if (disposed || result.error) return;
      ids.forEach(id => profiles.set(id,null));
      for (const profile of result.data) {
        profiles.set(profile.user_id,profile);
        const entry = participantsById.get(profile.user_id);
        if (entry) paintPortrait(entry);
      }
    }).finally(() => ids.forEach(id => pendingProfiles.delete(id))).catch(() => {});
  }
  function setVoice(entry,level,speaking,bands) {
    const amplitude = speaking ? Math.min(1,Math.max(.14,Math.sqrt(Number(level) || 0))) : 0;
    const value = amplitude.toFixed(2);
    if (entry.voice !== value) {
      entry.voice = value;
      entry.item.style.setProperty('--voice',value);
    }
    if (bands && speaking) bands.forEach((strength,index) => {
      entry.spectrum.style.setProperty('--band-'+index,Math.min(1,strength).toFixed(2));
    });
  }
  function renderRoster(people,preview=false) {
    const present = new Set(people.map(person => person.id));
    for (const [id,entry] of participantsById) if (!present.has(id)) {
      if (volumeTarget === entry) closeVolume();
      entry.item.remove();
      participantsById.delete(id);
    }
    roster.dataset.density = people.length <= 2 ? 'few' : people.length <= 6 ? 'group' : 'crowd';
    for (const person of people) {
      let entry = participantsById.get(person.id);
      if (!entry) {
        const item = dom('li','call-participant');
        item.style.setProperty('--float-delay',String(-(participantsById.size%7)*.72)+'s');
        const avatar = dom('button','call-avatar');
        avatar.type = 'button';
        const spectrum = dom('span','call-spectrum');
        spectrum.setAttribute('aria-hidden','true');
        for (let index=0;index<32;index++) {
          const bar = dom('i');
          bar.style.setProperty('--angle',index*11.25+'deg');
          bar.style.setProperty('--band','var(--band-'+(index%6)+', .45)');
          bar.style.setProperty('--weight',String(.36+((index*17)%11)*.07));
          spectrum.append(bar);
        }
        const ripples = dom('span','call-ripples');
        ripples.setAttribute('aria-hidden','true');
        ripples.append(dom('i'),dom('i'),dom('i'));
        const picture = dom('span','call-portrait');
        const badge = dom('span','call-mic-badge');
        avatar.append(ripples,spectrum,picture,badge);
        const name = dom('strong','call-name');
        const signal = dom('small','call-person-state');
        const network = dom('span','call-network call-person-network');
        network.setAttribute('role','img');
        const bars = dom('span','call-network-bars');
        bars.setAttribute('aria-hidden','true');
        bars.append(dom('i'),dom('i'),dom('i'),dom('i'));
        network.append(bars);
        item.append(avatar,network,name,signal);
        roster.append(item);
        entry = {id:person.id,item,avatar,picture,name,badge,signal,spectrum,network};
        avatar.oncontextmenu = avatar.onclick = event => openVolume(entry,event);
        participantsById.set(person.id,entry);
      }
      entry.displayName = person.name;
      paintPortrait(entry);
      entry.avatar.disabled = preview || person.id === userId || connectionState !== 'connected';
      if (!entry.avatar.disabled) {
        entry.avatar.setAttribute('aria-label','Ajustar volume de '+entry.name.textContent);
        entry.avatar.setAttribute('aria-haspopup','dialog');
        if (volumeTarget !== entry) entry.avatar.setAttribute('aria-expanded','false');
      }
      entry.item.classList.toggle('call-speaking',person.speaking && !person.muted);
      entry.item.classList.toggle('call-muted',person.muted);
      entry.badge.hidden = preview;
      entry.network.hidden = preview;
      const quality = {excellent:'good',good:'fair',poor:'poor',lost:'poor'}[person.quality] || 'unknown';
      paintPersonNetwork(entry,quality);
      if (entry.muted !== person.muted) {
        entry.muted = person.muted;
        entry.badge.replaceChildren(iconNode(person.muted ? 'mic-off' : 'mic'));
      }
      const signal = preview ? 'Na chamada' : person.muted ? 'No mudo' : person.speaking ? 'Falando' : person.quality === 'poor' ? 'Conexão instável' : 'Microfone ligado';
      if (entry.signal.textContent !== signal) entry.signal.textContent = signal;
      setVoice(entry,person.level,person.speaking && !person.muted);
    }
    loadPortraits(people);
  }
  function paintPersonNetwork(entry,quality) {
    const ownPing = entry.id === userId ? localPing : null;
    if (ownPing !== null) quality = pingQuality(ownPing);
    const label = connectionLabels[quality]+(ownPing === null ? '' : ' · '+ownPing+' ms');
    if (entry.network.title === label) return;
    entry.network.dataset.quality = quality;
    entry.network.title = label;
    entry.network.setAttribute('aria-label',label);
  }
  function renderNetwork(ping) {
    localPing = ping;
    const own = participantsById.get(userId);
    if (own) paintPersonNetwork(own,pingQuality(ping));
    const indicator = find('network');
    const quality = pingQuality(ping);
    const label = {unknown:'Medindo a latência',good:'Conexão boa',fair:'Conexão regular',poor:'Latência alta'}[quality];
    const reading = ping === null ? '— ms' : ping+' ms';
    indicator.dataset.quality = quality;
    indicator.title = ping === null ? label : label+' · '+reading;
    indicator.setAttribute('aria-label',indicator.title);
    if (find('ping').textContent !== reading) find('ping').textContent = reading;
  }
  function renderState({connection,canPlay,mic,deafened=false,sharing,filtering,participants}) {
    if (disposed) return;
    connectionState = connection;
    const connected = connection === 'connected';
    if (connection === 'disconnected') {
      youtube?.dispose();
      youtube = undefined;
      setYoutubeOpen(false);
    } else youtube?.setDeafened(deafened);
    if (!connected || (volumeTarget?.screen && !volumeTarget.avatar.isConnected)) closeVolume();
    find('network').hidden = !connected;
    if (!connected) renderNetwork(null);
    const busy = connection !== 'disconnected';
    const connectionLabel = connected ? 'Ao vivo · '+participants.length : connection === 'reconnecting' ? 'Reconectando…'
      : busy ? 'Conectando…' : 'Fora da chamada';
    if (find('connection').textContent !== connectionLabel) find('connection').textContent = connectionLabel;
    hud.dataset.connected = String(connected);
    hud.dataset.deafened = String(deafened);
    hud.dataset.sharing = String(Boolean(media.querySelector('.call-screen')));
    waiting.hidden = participants.length > 0;
    join.hidden = !access || busy;
    join.disabled = !available || pendingControls.has('join');
    preferences.hidden = !connected;
    find('leave').hidden = !busy;
    for (const control of ['mic','deafen','share-controls','noise','youtube']) find(control).hidden = !connected;
    labelControl(find('mic'),mic ? 'Silenciar microfone' : 'Ativar microfone',mic ? 'mic' : 'mic-off');
    labelControl(find('deafen'),deafened ? 'Voltar a ouvir' : 'Silenciar chamada',deafened ? 'volume-x' : 'headphones');
    find('deafen').setAttribute('aria-pressed',String(deafened));
    syncAudioControls();
    labelControl(find('screen'),sharing ? 'Parar compartilhamento' : 'Compartilhar tela','monitor-up');
    find('screen').disabled = !navigator.mediaDevices?.getDisplayMedia || pendingControls.has('screen');
    find('share-source').hidden = sharing || !navigator.mediaDevices?.getDisplayMedia;
    find('share-audio-option').hidden = find('share-source').hidden || find('share-source').value === 'monitor';
    find('mic').setAttribute('aria-pressed',String(mic));
    find('screen').setAttribute('aria-pressed',String(sharing));
    find('noise').setAttribute('aria-pressed',String(filtering));
    find('sound').hidden = !connected || canPlay || deafened;
    renderRoster(participants);
    if (!busy) void refreshPreview();
  }
  async function refreshPreview() {
    if (disposed || previewPending || connectionState !== 'disconnected' || document.hidden) return;
    previewPending = true;
    try {
      const result = await api('preview');
      if (disposed || connectionState !== 'disconnected') return;
      waiting.hidden = result.participants.length > 0;
      find('wait-title').textContent = !result.configured ? 'Sala indisponível no momento' : 'Sala vazia';
      const count = result.participants.length;
      find('connection').textContent = count ? 'Ao vivo · '+count : 'Fora da chamada';
      hud.dataset.preview = String(count > 0);
      renderRoster(result.participants,true);
    } catch {
      if (disposed || connectionState !== 'disconnected') return;
      renderRoster([],true);
      waiting.hidden = false;
      hud.dataset.preview = 'false';
      find('connection').textContent = 'Presença indisponível';
      find('wait-title').textContent = 'Prévia indisponível no momento';
    } finally { previewPending = false; }
  }
  async function refreshDevices() {
    const devices = find('devices');
    const selected = devices.value;
    const list = await navigator.mediaDevices?.enumerateDevices() || [];
    if (disposed) return;
    devices.replaceChildren(new Option('Padrão do sistema','default'));
    for (const [index,device] of list.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default').entries()) {
      devices.add(new Option(device.label || 'Microfone '+(index+1),device.deviceId));
    }
    if ([...devices.options].some(option => option.value === selected)) devices.value = selected;
  }
  function syncAudioControls() {
    const changing = pendingControls.has('mic') || pendingControls.has('deafen');
    find('mic').disabled = changing || hud.dataset.deafened === 'true';
    find('deafen').disabled = changing;
  }
  function bind(control,action) {
    const button = find(control);
    button.onclick = async () => {
      if (button.disabled) return;
      pendingControls.add(control);
      button.disabled = true;
      const audioControl = control === 'mic' || control === 'deafen';
      if (audioControl) syncAudioControls();
      feedback.textContent = '';
      try { await action(); }
      catch (error) { report(error); }
      finally {
        pendingControls.delete(control);
        if (audioControl) syncAudioControls();
        else button.disabled = control === 'join' && !available;
      }
    };
  }
  bind('join',async () => {
    sounds.unlock();
    const ticket = await api('join');
    const {createCall} = await import('./editor-assets/call-media.js');
    if (disposed) return;
    hud.dataset.preview = 'false';
    call?.close();
    const active = createCall(media,state => { if (call === active) renderState(state); },people => {
      if (disposed || call !== active) return;
      for (const person of people) {
        const entry = participantsById.get(person.identity);
        if (entry) setVoice(entry,person.level,person.speaking,person.bands);
      }
    },cue => { if (!disposed && call === active) sounds.play(cue); },ping => {
      if (!disposed && call === active) renderNetwork(ping);
    });
    call = active;
    try { await call.join(ticket.url,ticket.token); }
    catch (error) { active.close(); throw error; }
    await refreshDevices();
  });
  bind('mic',async () => { await call.toggleMic(); await refreshDevices(); });
  bind('deafen',() => call.toggleDeafen());
  function setYoutubeOpen(open,restoreFocus=false) {
    hud.dataset.youtubeOpen = String(open);
    const button = find('youtube');
    button.setAttribute('aria-expanded',String(open));
    if (restoreFocus) button.focus();
  }
  find('youtube').onclick = () => {
    if (connectionState !== 'connected') return;
    if (!youtube) {
      youtube = mountCallYoutube(hud.querySelector('#call-youtube-panel'),client,
        (query,pageToken) => api('youtube-search',{query,pageToken}),setYoutubeOpen);
      youtube.setDeafened(hud.dataset.deafened === 'true');
    }
    youtube.toggle();
  };
  find('share-source').onchange = () => {
    find('share-audio-option').hidden = find('share-source').value === 'monitor';
  };
  bind('screen',async () => {
    const surface = find('share-source').value;
    const withAudio = surface !== 'monitor' && find('share-audio').checked;
    const result = await call.toggleScreen(withAudio,surface);
    if (disposed || !result.sharing || !withAudio) return;
    feedback.textContent = result.audio ? 'Tela compartilhada com áudio.' :
      'Compartilhando sem som. Na janela do navegador, marque o áudio da aba ou do aplicativo, se disponível.';
  });
  bind('noise',() => call.toggleFilter());
  bind('sound',() => call.enableSound());
  bind('leave',() => call.leave());
  find('devices').onchange = () => { void call?.chooseMic(find('devices').value).catch(report); };
  join.hidden = !access;
  join.disabled = true;
  if (access) {
    void api('status').then(result => {
      if (disposed) return;
      available = result.configured;
      join.disabled = !available;
      if (!available) feedback.textContent = 'A sala aguarda a configuração do LiveKit.';
    }).catch(report);
  } else feedback.textContent = 'Você pode ver a prévia. Para entrar, peça um convite ao Caio.';
  const previewTimer = setInterval(() => void refreshPreview(),8000);
  const refreshVisible = () => { if (!document.hidden) void refreshPreview(); };
  document.addEventListener('visibilitychange',refreshVisible);
  void refreshPreview();

  if (access === 'owner') {
    const settings = dom('dialog','call-invites');
    settings.setAttribute('aria-labelledby','call-invites-title');
    settings.innerHTML = '<div class="section-heading"><h2 id="call-invites-title">Convites</h2><button class="button" data-close-invites type="button">Fechar</button></div><p class="meta">Selecione quem pode entrar na chamada.</p><p class="meta" role="status"></p><ul class="call-invite-profiles" aria-label="Perfis disponíveis"></ul>';
    const openInvites = labelButton('Convites',() => {
      settings.showModal();
      void loadInvites(0);
    },'button call-invite-button');
    openInvites.prepend(iconNode('users'));
    find('connection').before(openInvites);
    settings.querySelector('[data-close-invites]').onclick = () => settings.close();
    hud.after(settings);
    const message = settings.querySelector('[role=status]');
    const list = settings.querySelector('ul');
    const pageSize = 24;
    let request = 0;
    const more = labelButton('Mostrar mais perfis',() => void loadInvites(list.children.length));
    more.hidden = true;
    list.after(more);

    function profileRow(person,hasAccess) {
      const name = person.display_name || '@'+person.username;
      const item = dom('li');
      const picture = dom('span','call-invite-picture',name.replace(/^@/,'').slice(0,2).toUpperCase());
      picture.setAttribute('aria-hidden','true');
      if (validBookImage(person.avatar)) {
        const image = dom('img');
        image.alt = '';
        image.loading = 'lazy';
        image.onerror = () => image.remove();
        image.src = person.avatar;
        picture.append(image);
      }
      const identity = dom('span','call-invite-identity');
      identity.append(dom('strong','',name));
      if (person.display_name) identity.append(dom('small','meta','@'+person.username));
      const action = dom('span','call-invite-action');
      let retry = false;
      const button = labelButton('',async () => {
        button.disabled = true;
        try {
          if (hasAccess || retry) {
            const result = await api('revoke',{userId:person.user_id});
            hasAccess = false;
            retry = !result.disconnected;
            message.textContent = retry ? 'Acesso revogado. Tente encerrar a conexão novamente.' : 'Acesso revogado para '+name+'.';
          } else {
            const {error} = await client.from('call_access').insert({user_id:person.user_id});
            if (error && error.code !== '23505') throw error;
            hasAccess = true;
            message.textContent = name+' já pode entrar na chamada.';
          }
          updateButton();
        } catch (error) { message.textContent = error.message; }
        finally { button.disabled = false; }
      },'call-invite-profile');
      function updateButton() {
        action.textContent = retry ? 'Encerrar conexão' : hasAccess ? 'Revogar acesso' : 'Permitir';
        button.dataset.allowed = String(hasAccess);
        button.setAttribute('aria-label',action.textContent+' · '+name+(hasAccess ? ' · Acesso liberado' : ''));
      }
      button.append(picture,identity,action);
      updateButton();
      item.append(button);
      return item;
    }
    async function loadInvites(start) {
      const ticket = ++request;
      if (!start) list.replaceChildren();
      more.hidden = true;
      message.textContent = 'Carregando perfis…';
      try {
        const people = checked(await client.from('study_people').select('user_id,username,display_name,avatar')
          .neq('user_id',userId).order('username').order('user_id').range(start,start+pageSize));
        const page = people.slice(0,pageSize);
        const guests = page.length ? checked(await client.from('call_access').select('user_id')
          .eq('role','guest').in('user_id',page.map(person => person.user_id))) : [];
        if (disposed || ticket !== request) return;
        const allowed = new Set(guests.map(guest => guest.user_id));
        list.append(...page.map(person => profileRow(person,allowed.has(person.user_id))));
        message.textContent = list.children.length ? '' : 'Nenhum outro perfil cadastrado.';
        more.hidden = people.length <= pageSize;
      } catch {
        if (disposed || ticket !== request) return;
        message.textContent = 'Não foi possível carregar os perfis.';
        message.append(' ',labelButton('Tentar novamente',() => void loadInvites(start)));
      }
    }
  }
  return () => {
    disposed = true;
    clearInterval(previewTimer);
    document.removeEventListener('visibilitychange',refreshVisible);
    document.removeEventListener('pointerdown',dismissVolume);
    volumePanel.remove();
    youtube?.dispose();
    call?.close();
    sounds.close();
  };
}
