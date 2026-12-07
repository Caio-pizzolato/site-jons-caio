import { checked, dom, labelButton, wireForm } from './tool-ui.js';
import { openLiveFile } from './code-live.js';

const repoPattern = /^[a-z0-9-]+\/[a-z0-9_.-]+$/i;
const fileFields = 'id,room_id,name,content,revision,updated_at';
const utf8 = new TextEncoder();

export async function githubFile(repo,path,ref) {
  if (!repoPattern.test(repo)) throw Error('Informe o repositório no formato dono/nome.');
  const segments = path.split('/');
  if (!path || segments.some(segment => !segment || segment === '.' || segment === '..')) throw Error('Informe o caminho de um arquivo.');
  const url = new URL('https://api.github.com/repos/' + repo + '/contents/' + segments.map(encodeURIComponent).join('/'));
  if (ref) url.searchParams.set('ref',ref);
  const response = await fetch(url,{headers:{Accept:'application/vnd.github+json'}});
  if (!response.ok) throw Error(response.status === 403 ? 'O GitHub limitou as consultas. Tente novamente mais tarde.' : 'Arquivo público não encontrado no GitHub.');
  const data = await response.json();
  if (data.type !== 'file' || data.encoding !== 'base64' || data.size > 100000) throw Error('Escolha um arquivo de texto público de até 100 KB.');
  const bytes = Uint8Array.from(atob(data.content.replace(/\s/g,'')),character => character.charCodeAt(0));
  const content = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if (content.includes('\0')) throw Error('O arquivo selecionado não é texto.');
  return {name:data.name,content};
}

export function mountCode(root,client,userId) {
  root.innerHTML = `<header class="page-heading tools-heading"><h1>Estúdio de código</h1><p>Crie um projeto privado, convide colegas e edite arquivos no mesmo espaço.</p></header>
    <section class="code-workspace" aria-label="Editor de código">
      <aside class="code-sidebar"><h2>Projetos</h2><div id="room-list"></div>
        <details class="study-details"><summary>Criar projeto</summary>
          <form id="room-create"><label>Nome<input name="title" required maxlength="100"></label><label>GitHub público<input name="repo" placeholder="dono/repositório" maxlength="120"></label><button class="button primary" type="submit">Criar projeto</button></form>
        </details>
        <div id="room-tools" hidden><h2>Arquivos</h2><div id="file-list"></div>
          <details class="study-details"><summary>Novo arquivo</summary><form id="file-create"><label>Nome<input name="name" required maxlength="120" placeholder="index.js"></label><button class="button" type="submit">Adicionar arquivo</button></form></details>
          <details class="study-details" id="repo-tools"><summary>Importar do GitHub</summary><form id="repo-import"><label>Repositório público<input name="repo" required maxlength="120" placeholder="dono/repositório"></label><label>Caminho<input name="path" required maxlength="300" placeholder="src/index.js"></label><label>Branch, tag ou commit<input name="ref" maxlength="120" placeholder="Padrão do repositório"></label><button class="button" type="submit">Importar arquivo</button></form></details>
          <details class="study-details" id="invite-tools" hidden><summary>Convidar colega</summary><form id="room-invite"><label>Nome de usuário<input name="username" required maxlength="24"></label><button class="button" type="submit">Convidar</button></form><button class="button" id="room-delete" type="button">Excluir projeto</button></details>
        </div>
      </aside>
      <div class="code-main"><div class="code-header"><div><strong id="code-title">Escolha um projeto</strong><p class="meta" id="code-meta"></p></div><a class="button" id="repo-link" target="_blank" rel="noopener noreferrer" hidden>Ver no GitHub</a></div>
        <div id="editor-tools" hidden>
          <div class="actions code-actions"><button class="button" id="code-save" type="button">Salvar</button><button class="button" id="code-copy" type="button">Copiar</button><button class="button" id="code-download" type="button">Baixar</button><button class="button" id="code-json" type="button">Formatar JSON</button><button class="button" id="code-live" type="button" disabled>Editor ao vivo</button></div>
          <form class="code-search" id="code-search"><input type="search" name="query" maxlength="200" placeholder="Buscar no arquivo" aria-label="Buscar no arquivo"><button class="button" type="submit">Próxima ocorrência</button></form>
          <div class="code-surface"><pre id="code-lines" aria-hidden="true"></pre><textarea id="code-editor" aria-label="Código do arquivo" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea></div>
        </div>
        <p id="code-empty" class="empty">Abra um arquivo ou crie um projeto para começar.</p><p class="status" role="status"></p>
      </div>
    </section>`;

  const find = selector => root.querySelector(selector);
  const status = find('[role="status"]');
  const editor = find('#code-editor');
  const lines = find('#code-lines');
  let rooms = [], files = [];
  let room, current, live, disposed = false, polling = false;
  let composing = false;
  let sequence = 0;
  const report = error => { if (!disposed) status.textContent = error.message || 'A operação falhou.'; };

  function updateLines() {
    const count = editor.value.split('\n').length;
    if (lines.dataset.count !== String(count)) {
      lines.textContent = Array.from({length:count},(_,i) => String(i+1)).join('\n');
      lines.dataset.count = String(count);
    }
    lines.scrollTop = editor.scrollTop;
    const selection = editor.value.slice(0,editor.selectionStart);
    const column = selection.length - selection.lastIndexOf('\n');
    find('#code-meta').textContent = 'Ln ' + selection.split('\n').length + ', Col ' + column;
  }

  function list(items,target,activeId,onSelect) {
    const previous = target.dataset.signature;
    const signature = JSON.stringify([activeId,items.map(item => [item.id,item.title || item.name])]);
    if (signature === previous) return;
    target.dataset.signature = signature;
    target.replaceChildren();
    if (!items.length) target.append(dom('p','meta','Nenhum item ainda.'));
    for (const item of items) {
      const button = labelButton(item.title || item.name,() => onSelect(item).catch(report),'code-item');
      if (item.id === activeId) button.setAttribute('aria-current','true');
      target.append(button);
    }
  }

  async function roomList() {
    rooms = checked(await client.from('code_rooms').select('id,owner_id,title,repo').order('created_at').limit(100));
    if (!disposed) list(rooms,find('#room-list'),room?.id,openRoom);
  }

  async function fileList(roomId) {
    const result = checked(await client.from('code_files').select('id,name,revision').eq('room_id',roomId).order('name').limit(100));
    if (disposed || room?.id !== roomId) return;
    files = result;
    list(files,find('#file-list'),current?.id,openFile);
  }

  function onEdit() {
    if (!live || composing) return;
    const size = utf8.encode(editor.value).length;
    if (size > 100000 && size >= utf8.encode(live.value()).length) {
      editor.value = live.value();
      report(Error('O arquivo atingiu o limite de 100 KB.'));
    } else live.edit(editor.value);
    updateLines();
  }

  async function openFile(item) {
    if (current?.id === item.id && live) return;
    live?.close();
    live = undefined;
    current = undefined;
    editor.disabled = true;
    find('#editor-tools').hidden = true;
    find('#code-empty').hidden = false;
    status.textContent = 'Conectando ao editor ao vivo…';
    const request = ++sequence;
    const file = checked(await client.from('code_files').select(fileFields).eq('id',item.id).single());
    if (disposed || request !== sequence || room?.id !== file.room_id) return;
    const isOpen = () => !disposed && request === sequence;
    const connection = await openLiveFile(client,file,userId,{
      getSelection:() => isOpen() ? [editor.selectionStart,editor.selectionEnd] : null,
      onRemote:(value,caret) => {
        if (!isOpen() || composing) return;
        const fallback = editor.selectionStart;
        const scroll = editor.scrollTop;
        editor.value = value;
        editor.setSelectionRange(caret?.[0] ?? fallback,caret?.[1] ?? fallback);
        editor.scrollTop = scroll;
        updateLines();
      },
      onStatus:message => { if (isOpen()) status.textContent = message; }
    });
    if (!isOpen()) { connection.close(); return; }
    live = connection;
    current = file;
    editor.value = connection.value();
    editor.disabled = false;
    find('#code-title').textContent = file.name;
    find('#editor-tools').hidden = false;
    find('#code-empty').hidden = true;
    find('#code-json').hidden = !file.name.toLowerCase().endsWith('.json');
    updateLines();
    list(files,find('#file-list'),file.id,openFile);
  }

  async function openRoom(item) {
    live?.close();
    live = undefined;
    sequence++;
    room = item;
    current = null;
    status.textContent = '';
    find('#code-title').textContent = item.title;
    find('#code-meta').textContent = '';
    find('#editor-tools').hidden = true;
    find('#code-empty').hidden = false;
    find('#room-tools').hidden = false;
    find('#invite-tools').hidden = item.owner_id !== userId;
    const repoLink = find('#repo-link');
    repoLink.hidden = !item.repo;
    if (item.repo) repoLink.href = 'https://github.com/' + item.repo;
    find('#repo-import').elements.repo.value = item.repo;
    find('#file-list').replaceChildren();
    find('#file-list').dataset.signature = '';
    list(rooms,find('#room-list'),item.id,openRoom);
    await fileList(item.id);
  }

  async function addFile(roomId,name,content) {
    if (!name || utf8.encode(content).length > 100000) throw Error('Confira o nome e o limite de 100 KB.');
    const file = checked(await client.from('code_files').insert({room_id:roomId,name,content}).select('id,name').single());
    await fileList(roomId);
    if (room?.id === roomId) await openFile(file);
  }

  wireForm(find('#room-create'),status,async data => {
    const title = data.get('title').trim();
    const repo = data.get('repo').trim();
    if (!title || (repo && !repoPattern.test(repo))) throw Error('Informe um nome e, se quiser, um repositório no formato dono/nome.');
    const item = checked(await client.from('code_rooms').insert({title,repo}).select('id,owner_id,title,repo').single());
    find('#room-create').reset();
    await roomList();
    await openRoom(item);
  });

  wireForm(find('#file-create'),status,async data => {
    const roomId = room.id;
    await addFile(roomId,data.get('name').trim(),'');
    find('#file-create').reset();
  });

  wireForm(find('#repo-import'),status,async data => {
    const roomId = room.id;
    const file = await githubFile(data.get('repo').trim(),data.get('path').trim(),data.get('ref').trim());
    await addFile(roomId,file.name,file.content);
    status.textContent = 'Arquivo público importado para o projeto.';
  });

  wireForm(find('#room-invite'),status,async data => {
    checked(await client.rpc('invite_to_code_room',{room:room.id,invited_username:data.get('username')}));
    find('#room-invite').reset();
    status.textContent = 'Convite registrado. O projeto aparecerá para a outra conta.';
  });

  find('#room-delete').onclick = async () => {
    const target = room;
    if (!target || !confirm('Excluir este projeto e todos os seus arquivos?')) return;
    try {
      checked(await client.from('code_rooms').delete().eq('id',target.id));
      if (room?.id === target.id) {
        live?.close();
        sequence++;
        room = current = live = undefined;
        find('#room-tools').hidden = true;
        find('#editor-tools').hidden = true;
        find('#repo-link').hidden = true;
        find('#code-title').textContent = 'Escolha um projeto';
        find('#code-meta').textContent = '';
        find('#code-empty').hidden = false;
      }
      await roomList();
      status.textContent = 'Projeto excluído.';
    } catch (error) { report(error); }
  };

  const watch = setInterval(async () => {
    if (disposed || polling || document.hidden) return;
    polling = true;
    try {
      await roomList();
      if (room) await fileList(room.id);
    } catch (error) { report(error); }
    finally { polling = false; }
  },2000);

  editor.addEventListener('input',onEdit);
  editor.addEventListener('compositionstart',() => {
    composing = true;
    live?.beginComposition(editor.selectionStart,editor.selectionEnd);
  });
  editor.addEventListener('compositionend',event => {
    composing = false;
    if (!live) return;
    live.endComposition(event.data);
    editor.value = live.value();
    updateLines();
  });
  for (const event of ['keyup','click','scroll','select']) editor.addEventListener(event,updateLines);
  editor.addEventListener('keydown',event => {
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      editor.setRangeText('  ',editor.selectionStart,editor.selectionEnd,'end');
      onEdit();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void live?.flush();
    }
  });
  wireForm(find('#code-search'),status,async data => {
    const query = data.get('query');
    if (!query) return;
    const text = editor.value.toLowerCase();
    const match = text.indexOf(query.toLowerCase(),editor.selectionEnd);
    const index = match < 0 ? text.indexOf(query.toLowerCase()) : match;
    if (index < 0) { status.textContent = 'Nenhuma ocorrência encontrada.'; return; }
    editor.focus();
    editor.setSelectionRange(index,index+query.length);
    const line = editor.value.slice(0,index).split('\n').length;
    editor.scrollTop = Math.max(0,(line-3)*parseFloat(getComputedStyle(editor).lineHeight));
    updateLines();
    status.textContent = 'Ocorrência encontrada na linha ' + line + '.';
  });
  find('#code-save').onclick = () => live?.flush();
  find('#code-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(editor.value); status.textContent = 'Código copiado.'; }
    catch (error) { report(error); }
  };
  find('#code-download').onclick = () => {
    const url = URL.createObjectURL(new Blob([editor.value],{type:'text/plain'}));
    const link = dom('a');
    link.href = url;
    link.download = current.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),10000);
  };
  find('#code-json').onclick = () => {
    try { editor.value = JSON.stringify(JSON.parse(editor.value),null,2) + '\n'; onEdit(); }
    catch { report(Error('O JSON contém erros de sintaxe.')); }
  };

  roomList().catch(report);
  return () => { disposed = true; clearInterval(watch); live?.close(); };
}
