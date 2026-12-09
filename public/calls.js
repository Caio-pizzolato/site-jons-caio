import { checked, dom, labelButton, wireForm } from './tool-ui.js';

export function mountCalls(root,client,access,userId) {
  root.innerHTML = `<header class="page-heading"><h1>Chamadas</h1><p>Sala de voz privada para perfis convidados.</p></header>
    <section class="private-call card" aria-label="Sala privada">
      <div class="section-heading"><h2>Sala privada</h2><p class="meta" data-connection>Aguardando conexão</p></div>
      <div class="actions" data-controls>
        <button class="button primary" type="button" data-join>Entrar na chamada</button>
        <button class="button" type="button" data-mic hidden>Ativar microfone</button>
        <button class="button" type="button" data-screen hidden>Compartilhar tela</button>
        <button class="button" type="button" data-noise hidden>Filtro de ruído avançado</button>
        <button class="button" type="button" data-sound hidden>Ativar som</button>
        <button class="button" type="button" data-leave hidden>Sair da chamada</button>
      </div>
      <div class="private-call-settings" hidden>
        <label>Microfone<select data-devices><option value="default">Padrão do sistema</option></select></label>
        <label class="option"><input type="checkbox" data-share-audio> Compartilhar também o áudio quando disponível</label>
      </div>
      <p class="meta" data-feedback role="status"></p>
      <ul class="private-call-people" aria-label="Participantes"></ul>
      <div class="private-call-media"></div>
    </section>`;
  const find = name => root.querySelector('[data-'+name+']');
  const feedback = find('feedback');
  const media = root.querySelector('.private-call-media');
  const roster = root.querySelector('.private-call-people');
  const preferences = root.querySelector('.private-call-settings');
  const join = find('join');
  let call, disposed = false, available = false;
  let rosterKey = '';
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
  function renderState({connection,canPlay,mic,sharing,filtering,participants}) {
    if (disposed) return;
    const connected = connection === 'connected';
    const busy = connection !== 'disconnected';
    find('connection').textContent = connected ? 'Conectado' : connection === 'reconnecting' ? 'Reconectando…'
      : busy ? 'Conectando…' : 'Fora da chamada';
    join.hidden = busy;
    join.disabled = !available;
    preferences.hidden = !connected;
    find('leave').hidden = !busy;
    for (const control of ['mic','screen','noise']) find(control).hidden = !connected;
    find('mic').textContent = mic ? 'Silenciar microfone' : 'Ativar microfone';
    find('screen').textContent = sharing ? 'Parar compartilhamento' : 'Compartilhar tela';
    find('screen').disabled = !navigator.mediaDevices?.getDisplayMedia;
    find('noise').setAttribute('aria-pressed',String(filtering));
    find('sound').hidden = !connected || canPlay;
    const key = JSON.stringify(participants);
    if (key === rosterKey) return;
    rosterKey = key;
    roster.replaceChildren(...participants.map(person => {
      const item = dom('li',person.speaking ? 'call-speaking' : '');
      const signal = {excellent:'Conexão excelente',good:'Conexão boa',poor:'Conexão instável',lost:'Conexão perdida'}[person.quality];
      item.append(dom('strong','',person.name),dom('small','meta',person.muted ? 'Microfone desligado' : person.speaking ? 'Falando' : 'Microfone ligado'));
      if (signal) item.append(dom('small','meta',signal));
      return item;
    }));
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
  function bind(control,action) {
    const button = find(control);
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      feedback.textContent = '';
      try { await action(); }
      catch (error) { report(error); }
      finally { button.disabled = control === 'join' && !available; }
    };
  }
  bind('join',async () => {
    const ticket = await api('join');
    const {createCall} = await import('./editor-assets/call-media.js');
    if (disposed) return;
    call?.close();
    const active = createCall(media, state => { if (call === active) renderState(state); });
    call = active;
    try { await call.join(ticket.url,ticket.token); }
    catch (error) { active.close(); throw error; }
    await refreshDevices();
  });
  bind('mic',async () => { await call.toggleMic(); await refreshDevices(); });
  bind('screen',() => call.toggleScreen(find('share-audio').checked));
  bind('noise',() => call.toggleFilter());
  bind('sound',() => call.enableSound());
  bind('leave',() => call.leave());
  find('devices').onchange = () => { void call?.chooseMic(find('devices').value).catch(report); };
  join.disabled = true;
  void api('status').then(result => {
    if (disposed) return;
    available = result.configured;
    join.disabled = !available;
    if (!available) feedback.textContent = 'A sala aguarda a configuração do LiveKit.';
  }).catch(report);

  if (access === 'owner') {
    const settings = dom('section','private-call card');
    settings.innerHTML = '<h2>Convites</h2><form><label>Nome de usuário<input name="username" placeholder="@usuario" required maxlength="25"></label><button class="button primary" type="submit">Conceder acesso</button><p class="meta" role="status"></p></form><ul class="private-call-people" aria-label="Perfis convidados"></ul>';
    root.append(settings);
    const form = settings.querySelector('form');
    const message = form.querySelector('[role=status]');
    const list = settings.querySelector('ul');
    async function loadInvites() {
      const invitations = checked(await client.from('call_access').select('user_id,flight_profiles(username)').eq('role','guest').order('user_id'));
      if (disposed) return;
      if (!invitations.length) { list.replaceChildren(dom('li','meta','Nenhum perfil convidado.')); return; }
      list.replaceChildren(...invitations.map(invite => {
        const item = dom('li');
        const label = '@'+(invite.flight_profiles?.username || 'convidado');
        const revoke = labelButton('Revogar acesso',async () => {
          revoke.disabled = true;
          try {
            const result = await api('revoke',{userId:invite.user_id});
            if (disposed) return;
            if (!result.disconnected) {
              message.textContent = 'Acesso revogado. Clique novamente para tentar encerrar uma conexão que ainda esteja ativa.';
              return;
            }
            message.textContent = result.revoked ? 'Acesso revogado para '+label+'.' : 'O acesso já estava revogado.';
            await loadInvites();
          } catch (error) { if (!disposed) message.textContent = error.message; }
          finally { revoke.disabled = false; }
        });
        revoke.setAttribute('aria-label','Revogar acesso de '+label);
        item.append(dom('strong','',label),revoke);
        return item;
      }));
    }
    wireForm(form,message,async data => {
      const username = data.get('username').trim().toLowerCase().replace(/^@/,'');
      if (!/^[a-z0-9_]{3,24}$/.test(username)) throw Error('Digite um nome de usuário válido.');
      const invited = checked(await client.from('flight_profiles').select('user_id').eq('username',username).maybeSingle());
      if (!invited) throw Error('Perfil não encontrado.');
      if (invited.user_id === userId) throw Error('Seu perfil já tem acesso.');
      const {error} = await client.from('call_access').insert({user_id:invited.user_id});
      if (error?.code === '23505') throw Error('Esse perfil já tem acesso.');
      if (error) throw error;
      if (disposed) return;
      form.reset();
      message.textContent = '@'+username+' já pode acessar Chamadas.';
      await loadInvites();
    });
    void loadInvites().catch(error => { if (!disposed) message.textContent = error.message; });
  }
  return () => { disposed = true; call?.close(); };
}
