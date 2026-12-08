import { checked, dom, labelButton, wireForm } from './tool-ui.js';
import { openLiveFile, readWorkspaceFile, readWorkspaceFiles } from './code-live.js';
import { createCompilerDiagnostics, mountTerminal } from './workspace-terminal.js';
import { createLanguageTools } from './code-language-tools.js';
import { connectCodeBackground } from './code-appearance.js';
import { icon, iconNode } from './icons.js';
import { fileGlyph, folderGlyph } from './explorer-icons.js';
import { cleanRemovedAssets, editableUpload, imagePreviewType, readAsset, uploadAsset } from './code-assets.js';

const repoPattern = /^[a-z0-9-]+\/[a-z0-9_.-]+$/i;
const entryFields = 'id,name,revision,asset_key,asset_size,asset_type';
const fileFields = entryFields+',room_id,content,updated_at';
const utf8 = new TextEncoder();

export function normalizeRepository(input) {
  const value = input.trim();
  if (!value) return '';
  let name = value;
  if (/^https:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.hostname !== 'github.com' || url.username || url.password || url.port) throw Error('Cole o link do repositório no GitHub.');
    name = url.pathname.replace(/^\/+|\/+$/g,'');
  }
  name = name.replace(/\.git$/i,'');
  if (!repoPattern.test(name) || ['.','..'].includes(name.split('/')[1])) {
    throw Error('Escolha um repositório na lista ou cole o link da página dele no GitHub.');
  }
  return name;
}

function repoField({mode,empty}) {
  return `<div class="repo-field">
    <p class="meta" data-repo-value>${empty}</p>
    <button type="button" class="button" data-pick-repo="${mode}">Escolher repositório</button>
    <details class="repo-manual"><summary>Colar um link manualmente</summary>
      <label>Link do repositório<input name="repo" placeholder="https://github.com/…" maxlength="240"></label>
    </details>
  </div>`;
}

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
  return {name:data.path || data.name,content};
}

export function mountCode(root,client,userId,addToBook) {
  root.innerHTML = `<header class="code-workspace-bar">
      <a class="button code-home" href="#inicio">${icon('arrow-left')} Início</a>
      <h1>Estúdio de código</h1>
      <button class="button" id="code-explorer-toggle" type="button" aria-controls="code-explorer" aria-expanded="true">${icon('panel-left')} Explorador</button>
      <button class="button" id="code-terminal-open" type="button" aria-controls="workspace-terminal" aria-expanded="false" disabled>${icon('terminal')} Terminal</button>
    </header>
    <section class="code-workspace" aria-label="Editor de código">
      <aside class="code-sidebar" id="code-explorer" aria-label="Projetos e arquivos">
      <details class="study-details github-account"><summary>Meu GitHub</summary>
        <p class="meta" id="github-account-state">Conecte sua conta para usar seus repositórios.</p>
        <div class="actions"><button class="button" id="github-connect" type="button">Conectar GitHub</button>
          <button class="button" id="github-disconnect" type="button" hidden>Desconectar</button>
          <a class="button" href="https://github.com/apps/estudio-pessoal-publicador/installations/new" target="_blank" rel="noopener noreferrer">Autorizar repositórios</a>
        </div>
      </details>
      <h2>Projetos</h2><div id="room-list"></div>
        <details class="study-details"><summary>Criar projeto</summary>
          <form id="room-create"><label>Nome<input name="title" required maxlength="100"></label>${repoField({mode:'write',empty:'Sem repositório vinculado. Opcional.'})}<button class="button primary" type="submit">Criar projeto</button></form>
        </details>
        <div id="room-tools" hidden>
          <div class="explorer-heading"><h2>Explorador</h2>
            <div class="explorer-tools">
              <button class="explorer-action" id="explorer-new-file" type="button" aria-label="Novo arquivo" title="Novo arquivo">${icon('file-plus')}</button>
              <button class="explorer-action" id="explorer-new-folder" type="button" aria-label="Nova pasta" title="Nova pasta">${icon('folder-plus')}</button>
              <button class="explorer-action" id="explorer-upload" type="button" aria-label="Enviar arquivos do computador" title="Enviar arquivos">${icon('upload')}</button>
            </div>
          </div>
          <div id="explorer-drop-area">
            <p id="active-folder" class="meta code-project-root" title="Solte aqui para mover para a raiz"></p>
            <div id="file-list" class="file-explorer" aria-label="Arquivos do projeto" tabindex="0"></div>
          </div>
          <input id="explorer-upload-input" type="file" multiple hidden>
          <details class="study-details" id="repo-tools"><summary>Importar do GitHub</summary><form id="repo-import">${repoField({mode:'read',empty:'Escolha de onde importar o arquivo.'})}<label>Caminho<input name="path" required maxlength="300" placeholder="src/index.js"></label><label>Branch, tag ou commit<input name="ref" maxlength="120" placeholder="Padrão do repositório"></label><button class="button" type="submit">Importar arquivo</button></form></details>
          <details class="study-details" id="room-repo" hidden><summary>Vincular GitHub</summary><form id="repo-link-form">${repoField({mode:'write',empty:'Sem repositório vinculado.'})}<button class="button" type="submit">Salvar vínculo</button></form></details>
          <details class="study-details" id="invite-tools" hidden><summary>Convidar colega</summary><label>Buscar por nome de usuário<input id="invite-search" type="search" maxlength="24" autocomplete="off"></label><div class="invite-list" id="invite-list" aria-label="Pessoas cadastradas"></div><p class="meta" id="invite-status" role="status"></p><button class="button" id="room-delete" type="button">Excluir projeto</button></details>
        </div>
      </aside>
      <div class="code-main"><div class="code-header"><div><strong id="code-title">Escolha um projeto</strong><p class="meta" id="code-meta"></p></div><a class="button" id="repo-link" target="_blank" rel="noopener noreferrer" hidden>Ver no GitHub</a></div>
        <div id="editor-tools" hidden>
          <div class="actions code-actions">
            <select id="code-background" aria-label="Fundo do código" title="Fundo do código"></select>
            <button class="button primary" id="code-run" type="button">${icon('play')} Executar</button>
            <button class="button" id="code-check" type="button">${icon('list-checks')} Verificar código</button>
            <button class="button" id="code-undo" type="button" title="Desfazer (Ctrl+Z)" disabled>${icon('undo-2')} Desfazer</button>
            <button class="button" id="code-redo" type="button" title="Refazer (Ctrl+Y ou Ctrl+Shift+Z)" disabled>${icon('redo-2')} Refazer</button>
            <button class="button" id="code-save" type="button" title="Salvar">${icon('save')} <span class="code-tool-label">Salvar</span></button>
            <button class="button" id="code-format" type="button" title="Formatar">${icon('braces')} <span class="code-tool-label">Formatar</span></button>
            <button class="button" id="code-problems" type="button" title="Problemas">${icon('circle-help')} <span class="code-tool-label">Problemas</span></button>
            <button class="button" id="code-intelligence" type="button" title="Ferramentas de linguagem">${icon('command')} <span class="code-tool-label">Ferramentas de linguagem</span></button>
            <button class="button" id="code-search" type="button" title="Buscar">${icon('search')} <span class="code-tool-label">Buscar</span></button>
            <button class="button" id="code-wrap" type="button" aria-pressed="false" title="Quebrar linhas">${icon('list-minus')} <span class="code-tool-label">Quebrar linhas</span></button>
            <button class="button" id="code-copy" type="button" title="Copiar">${icon('copy')} <span class="code-tool-label">Copiar</span></button>
            <button class="button" id="code-paste" type="button" title="Colar (Ctrl+V)">${icon('clipboard-paste')} <span class="code-tool-label">Colar</span></button>
            <button class="button" id="code-to-book" type="button" title="Adicionar ao livro">${icon('book-open')} <span class="code-tool-label">Adicionar ao livro</span></button>
            <button class="button" id="code-download" type="button" title="Baixar">${icon('download')} <span class="code-tool-label">Baixar</span></button>
            <button class="button primary" id="code-publish" type="button" hidden title="Publicar no GitHub">${icon('git-branch')} <span class="code-tool-label">Publicar no GitHub</span></button>
          </div>
          <div id="code-editor" class="code-surface code-mirror"></div>
          <div class="code-footer"><span id="code-language"></span><span id="code-position"></span><span>Colaboração ao vivo</span></div>
        </div>
        <section id="code-asset" class="code-asset" aria-label="Anexo do projeto" hidden>
          <div id="code-asset-symbol"></div><h2 id="code-asset-name"></h2><p class="meta" id="code-asset-detail"></p>
          <button class="button primary" id="code-asset-download" type="button">${icon('download')} Baixar anexo</button>
          <img id="code-asset-image" alt="" hidden>
        </section>
        <section id="workspace-terminal" class="workspace-terminal" aria-label="Terminal do projeto" hidden>
          <header class="terminal-bar">
            <strong>Terminal</strong>
            <div class="terminal-actions"><button class="button" data-terminal-stop type="button" disabled>Interromper</button><a class="button" data-terminal-artifact hidden>Baixar compilação</a></div>
            <button class="button terminal-return" data-terminal-hide type="button" title="Recolher terminal (Esc)">Voltar ao código ${icon('x')}</button>
          </header>
          <pre role="log" tabindex="0" aria-label="Saída do terminal"></pre>
          <form><label><span class="terminal-prompt" aria-hidden="true">$</span><input name="command" aria-label="Comando do terminal" autocomplete="off" spellcheck="false" placeholder="run src/main.ts" required></label><button class="button" type="submit">Enviar</button></form>
          <details><summary>Entrada para o programa</summary><label>Uma resposta por linha<textarea rows="2" maxlength="12000"></textarea></label></details>
        </section>
        <p id="code-empty" class="empty">Abra um arquivo ou crie um projeto para começar.</p><p class="status" role="status"></p>
      </div>
    </section>
    <div id="explorer-menu" class="explorer-menu" role="menu" aria-label="Ações do Explorador" hidden></div>
    <dialog class="code-delete-dialog" aria-labelledby="code-delete-title">
      <div class="dialog-header"><h2 id="code-delete-title">Excluir item</h2></div>
      <form id="code-delete-form">
        <p id="code-delete-path" class="meta"></p><p id="code-delete-description"></p>
        <div class="actions">
          <button type="button" class="button" id="code-delete-cancel">Cancelar</button>
          <button type="submit" class="button code-delete-confirm">${icon('trash-2')} Excluir</button>
        </div>
        <p class="meta" id="code-delete-status" role="status"></p>
      </form>
    </dialog>
    <dialog class="code-rename-dialog" aria-labelledby="code-rename-title">
      <div class="dialog-header"><h2 id="code-rename-title">Renomear</h2></div>
      <form id="code-rename-form">
        <p id="code-rename-path" class="meta"></p>
        <label>Novo nome<input name="name" required maxlength="120" autocomplete="off" spellcheck="false"></label>
        <div class="actions">
          <button type="button" class="button" id="code-rename-cancel">Cancelar</button>
          <button type="submit" class="button primary">Renomear</button>
        </div>
        <p class="meta" id="code-rename-status" role="status"></p>
      </form>
    </dialog>
    <dialog class="repo-dialog" aria-labelledby="repo-picker-title">
      <div class="dialog-header"><h2 id="repo-picker-title">Escolher repositório</h2><button class="button close" type="button" aria-label="Fechar seletor">×</button></div>
      <p class="meta" id="repo-picker-description"></p>
      <div class="repo-picker-toolbar">
        <input type="search" id="repo-query" placeholder="Buscar pelo nome" aria-label="Buscar repositório pelo nome">
        <button type="button" class="button" id="repo-refresh">Atualizar lista</button>
      </div>
      <div class="repo-results" id="repo-results" aria-label="Repositórios autorizados"></div>
      <p class="meta" id="repo-picker-status" role="status"></p>
      <div class="actions">
        <button type="button" class="button" id="repo-picker-connect">Conectar GitHub</button>
        <a class="button" href="https://github.com/apps/estudio-pessoal-publicador/installations/new" target="_blank" rel="noopener noreferrer">Autorizar mais repositórios</a>
        <button type="button" class="button" id="repo-picker-clear">Limpar escolha</button>
      </div>
    </dialog>
    <dialog class="publish-dialog" aria-labelledby="publish-title">
      <div class="dialog-header"><h2 id="publish-title">Publicar no GitHub</h2><button class="button close" type="button" aria-label="Fechar publicação">×</button></div>
      <form id="publish-form">
        <p class="meta" id="publish-repo"></p>
        <label>Caminho no repositório<input name="path" required maxlength="240"></label>
        <label>Título do pull request<input name="title" required maxlength="120"></label>
        <button class="button primary" type="submit">Revisar alterações</button>
      </form>
      <div id="publish-review" hidden>
        <p class="meta" id="publish-target"></p>
        <div class="publish-sides"><section><h3>No GitHub</h3><pre id="publish-before"></pre></section><section><h3>No Estúdio</h3><pre id="publish-after"></pre></section></div>
        <div class="actions"><button class="button primary" id="publish-confirm" type="button">Criar pull request</button></div>
      </div>
      <p class="status" id="publish-status" role="status"></p>
    </dialog>`;

  const find = selector => root.querySelector(selector);
  connectCodeBackground(find('#code-background'));
  const status = find('.code-main .status');
  const surface = find('#code-editor');
  const publishDialog = find('.publish-dialog');
  const publishForm = find('#publish-form');
  const publishStatus = find('#publish-status');
  let editor, publishApproval;
  let githubConnected = false;
  let editorPromise;
  const intelligence = createLanguageTools(() => readWorkspaceFiles(client,room.id,current && live ? {id:current.id,content:live.value()} : undefined));
  const codeChoices = dom('dialog','code-intelligence-dialog');
  codeChoices.setAttribute('aria-labelledby','code-intelligence-title');
  root.append(codeChoices);
  function chooseAction(title,actions) {
    const heading = dom('h2','',title);
    heading.id = 'code-intelligence-title';
    const choices = dom('div','code-intelligence-choices');
    for (const action of actions) choices.append(labelButton(action.title,() => {
      codeChoices.close();
      action.run();
      editor?.focus();
    }));
    const cancel = labelButton('Cancelar',() => codeChoices.close());
    codeChoices.replaceChildren(heading,choices,cancel);
    if (!codeChoices.open) codeChoices.showModal();
  }
  const projectKey = () => JSON.stringify(files.filter(file => !file.asset_key).map(file =>
    [file.name,file.id === current?.id ? null : file.revision]));
  let lastAnalysisRefresh = 0;
  const loadEditor = () => editorPromise ||= import('./editor-assets/editor.js').then(({createEditor}) => {
    if (disposed) return;
    editor = createEditor(surface,{
      change:onEdit,
      save:() => live?.flush(),
      undo:() => live?.undo(),
      redo:() => live?.redo(),
      projectPaths:() => files.filter(file => !file.asset_key).map(file => file.name),
      intelligence:(action,path,source,position,extra) => room && current && live
        ? intelligence.request(room.id,Math.floor(Date.now()/45000)+projectKey(),action,path,source,position,extra)
        : Promise.resolve(null),
      notice:message => { if (!disposed) status.textContent = message; },
      choose:chooseAction,
      navigate:async target => {
        const file = files.find(file => file.name === target.path && !file.asset_key);
        if (!file) return;
        try {
          await openFile(file);
          if (current?.id === file.id) editor.reveal(target.from,target.to);
        } catch (error) { report(error); }
      },
      renameFile:name => { if (current) openRename(current.name,current.id,name); },
      position:(line,column) => { find('#code-position').textContent = 'Ln ' + line + ', Col ' + column; }
    });
  }).catch(() => { editorPromise = undefined; throw Error('O editor não carregou. Tente abrir o arquivo novamente.'); });
  let rooms = [], files = [], savedFolders = [];
  let room, current, live, disposed = false, polling = false;
  let sequence = 0;
  let filesRequest = 0;
  const report = error => { if (!disposed) status.textContent = error.message || 'A operação falhou.'; };
  const compiler = createCompilerDiagnostics(root,
    job => readWorkspaceFiles(client,job.roomId,{id:job.fileId,content:job.source}),
    (job,files,issues) => {
      if (room?.id === job.roomId && current?.id === job.fileId && current.name === job.entry &&
        live?.value() === job.source && files.get(job.entry) === job.source) {
        editor.setWorkspaceProblems(issues.filter(issue => issue.file === job.entry));
      }
    });
  function scheduleCompiler() {
    if (room && current && live) compiler.schedule({roomId:room.id,fileId:current.id,entry:current.name,source:live.value()});
  }
  const workspace = find('.code-workspace');
  const sidebar = find('#code-explorer');
  const explorerButton = find('#code-explorer-toggle');
  const terminalButton = find('#code-terminal-open');
  const compactWorkspace = window.matchMedia('(max-width: 740px)');
  function setExplorerVisible(visible) {
    sidebar.hidden = !visible;
    workspace.classList.toggle('explorer-closed',!visible);
    explorerButton.setAttribute('aria-expanded',String(visible));
  }
  explorerButton.onclick = () => setExplorerVisible(sidebar.hidden);
  const terminal = mountTerminal(find('#workspace-terminal'),{
    onVisibility:visible => {
      terminalButton.setAttribute('aria-expanded',String(visible));
      workspace.classList.toggle('terminal-open',visible);
      if (visible && compactWorkspace.matches && current) setExplorerVisible(false);
    },
    returnToCode:() => {
      if (current && live) editor.focus();
      else terminalButton.focus();
    },
    getEntry:() => current?.asset_key ? undefined : current?.name,
    getPaths:() => [...savedFolders.map(folder => folder.name+'/'),...files.map(file => file.name)].sort(),
    snapshot:async () => {
      if (!room) throw Error('Abra um projeto primeiro.');
      const source = current && live ? {id:current.id,content:live.value()} : undefined;
      return readWorkspaceFiles(client,room.id,source);
    },
    diagnostics:(snapshot,issues) => {
      if (current && live && snapshot.get(current.name) === live.value()) {
        editor.setWorkspaceProblems(issues.filter(issue => issue.file === current.name));
      }
    }
  });
  find('#code-run').onclick = () => terminal.command('run');
  find('#code-check').onclick = () => {
    if (/\.(?:html?|css|jsonc?|md)$/i.test(current?.name || '')) {
      editor.refreshIntelligence();
      editor.problems();
    } else terminal.command('check');
  };
  terminalButton.onclick = () => terminal.toggle();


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

  const openFolders = new Map();

  const renameDialog = find('.code-rename-dialog');
  const renameForm = find('#code-rename-form');
  const renameInput = renameForm.elements.name;
  const renameStatus = find('#code-rename-status');
  const deleteDialog = find('.code-delete-dialog');
  const deleteForm = find('#code-delete-form');
  const deleteStatus = find('#code-delete-status');
  let deleteTarget, previewUrl;
  let cleaning;
  const cleanup = (reap = false) => cleaning ||= cleanRemovedAssets(client,{reap}).finally(() => { cleaning = undefined; });
  let renameTarget;

  function openRename(path,fileId,suggestion = '') {
    if (!room || disposed || renameDialog.open || renameForm.querySelector('[type="submit"]').disabled) return;
    renameTarget = {roomId:room.id,path,fileId};
    const name = path.split('/').at(-1);
    find('#code-rename-title').textContent = fileId ? 'Renomear arquivo' : 'Renomear pasta';
    find('#code-rename-path').textContent = path;
    renameStatus.textContent = '';
    renameInput.value = suggestion || name;
    renameDialog.showModal();
    renameInput.focus();
    const dot = renameInput.value.lastIndexOf('.');
    renameInput.setSelectionRange(0,fileId && dot > 0 ? dot : renameInput.value.length);
  }

  const tree = find('#file-list');
  const dropArea = find('#explorer-drop-area');
  const projectRoot = find('#active-folder');
  const menu = find('#explorer-menu');
  const uploadInput = find('#explorer-upload-input');
  let menuAnchor, uploadTarget, draft, dropTarget, activeUpload, draggedFile, expandDrop;
  const movingFiles = new Set();

  function closeMenu(restoreFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (restoreFocus && menuAnchor?.isConnected) menuAnchor.focus();
    menuAnchor = undefined;
  }

  function showMenu({path = '',fileId,anchor,x,y}) {
    if (!room) return;
    closeMenu();
    const items = fileId ? [
      ['pencil','Renomear',() => openRename(path,fileId)],
      ['folder-open','Mover para…',() => chooseMove(fileId,path)],
      ['copy','Copiar caminho',() => copyPath(path)],
      ['download','Baixar arquivo',() => downloadEntry(fileId)],
      ['trash-2','Excluir',() => openDelete(path,fileId)]
    ] : [
      ['file-plus','Novo arquivo',() => startEntry(path,false)],
      ['folder-plus','Nova pasta',() => startEntry(path,true)],
      ['upload','Enviar arquivos',() => selectUpload(path)]
    ];
    if (!fileId && path) items.push(['pencil','Renomear',() => openRename(path)],['copy','Copiar caminho',() => copyPath(path)],
      ['trash-2','Excluir pasta',() => openDelete(path)]);
    menu.replaceChildren();
    for (const [glyph,label,run] of items) {
      const item = labelButton(label,() => {
        closeMenu(true);
        void Promise.resolve().then(run).catch(report);
      },'explorer-menu-item');
      item.prepend(iconNode(glyph));
      if (glyph === 'trash-2') item.classList.add('explorer-menu-danger');
      item.setAttribute('role','menuitem');
      menu.append(item);
    }
    menuAnchor = anchor;
    menu.hidden = false;
    const rect = anchor.getBoundingClientRect();
    const left = Number.isFinite(x) ? x : rect.left;
    const top = Number.isFinite(y) ? y : rect.bottom;
    menu.style.left = Math.max(6,Math.min(left,window.innerWidth-menu.offsetWidth-6))+'px';
    menu.style.top = Math.max(6,Math.min(top,window.innerHeight-menu.offsetHeight-6))+'px';
    menu.firstElementChild.focus();
  }

  menu.onkeydown = event => {
    const items = [...menu.children];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeMenu(true);
    } else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length-1 :
        (index+items.length+(event.key === 'ArrowUp' ? -1 : 1)) % items.length;
      items[next]?.focus();
    }
  };

  function outsideMenu(event) { if (!menu.contains(event.target)) closeMenu(); }
  document.addEventListener('pointerdown',outsideMenu);

  function entryActions(node,path,fileId) {
    const open = event => {
      event.preventDefault();
      event.stopPropagation();
      showMenu({path,fileId,anchor:node.matches('summary') ? node : node.querySelector('.code-file'),
        x:event.type === 'contextmenu' ? event.clientX : undefined,y:event.type === 'contextmenu' ? event.clientY : undefined});
    };
    node.addEventListener('contextmenu',open);
    node.addEventListener('keydown',event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event);
      if (event.key !== 'F2' && event.key !== 'Delete') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Delete') openDelete(path,fileId);
      else openRename(path,fileId);
    });
    const action = labelButton('',event => {
      event.preventDefault();
      showMenu({path,fileId,anchor:action});
    },'explorer-action explorer-more');
    action.append(iconNode('ellipsis'));
    action.title = 'Ações de '+path;
    action.setAttribute('aria-label',action.title);
    action.setAttribute('aria-haspopup','menu');
    return action;
  }

  tree.oncontextmenu = event => {
    event.preventDefault();
    showMenu({anchor:tree,x:event.clientX,y:event.clientY});
  };
  tree.onkeydown = event => {
    if (event.target !== tree || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
    event.preventDefault();
    showMenu({anchor:tree});
  };
  find('#explorer-new-file').onclick = () => startEntry('',false);
  find('#explorer-new-folder').onclick = () => startEntry('',true);
  find('#explorer-upload').onclick = () => selectUpload('');
  uploadInput.onchange = () => {
    const files = [...uploadInput.files];
    uploadInput.value = '';
    if (uploadTarget) void importLocalFiles(files,uploadTarget).catch(report);
  };

  function copyPath(path) {
    return navigator.clipboard.writeText(path).then(() => { status.textContent = 'Caminho copiado.'; });
  }

  async function downloadEntry(fileId) {
    if (current?.id === fileId && live) { downloadText(current.name,live.value()); return; }
    const targetRoom = room.id;
    const asset = files.find(file => file.id === fileId && file.asset_key);
    if (asset) {
      const blob = await readAsset(client,asset.asset_key);
      if (!disposed && room?.id === targetRoom) downloadBlob(asset.name,blob);
      return;
    }
    const entry = await readWorkspaceFile(client,targetRoom,fileId);
    if (!disposed && room?.id === targetRoom) downloadText(entry.name,entry.content);
  }

  function selectUpload(parent) {
    uploadTarget = {roomId:room.id,parent};
    uploadInput.click();
  }

  function clearDrop() {
    clearTimeout(expandDrop);
    dropTarget?.classList.remove('explorer-drop-target');
    dropTarget = undefined;
  }
  function endFileDrag() {
    draggedFile?.row.classList.remove('explorer-dragging');
    draggedFile = undefined;
    dropArea.classList.remove('explorer-moving');
    clearDrop();
  }
  const parentOf = path => path.slice(0,Math.max(0,path.lastIndexOf('/')));
  function dropLocation(event) {
    const folder = event.target.closest('.code-folder');
    return {parent:folder?.dataset.path || '',target:folder?.firstElementChild || projectRoot,folder};
  }
  dropArea.ondragover = event => {
    const internal = draggedFile?.roomId === room?.id && Boolean(draggedFile);
    if (!internal && !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const {parent,target,folder} = dropLocation(event);
    if (internal && parent === parentOf(draggedFile.path)) {
      event.dataTransfer.dropEffect = 'none';
      clearDrop();
      return;
    }
    event.dataTransfer.dropEffect = internal ? 'move' : 'copy';
    if (target === dropTarget) return;
    clearDrop();
    dropTarget = target;
    target.classList.add('explorer-drop-target');
    if (internal && folder && !folder.open) expandDrop = setTimeout(() => {
      if (dropTarget === target && folder.isConnected) folder.open = true;
    },600);
  };
  dropArea.ondragleave = event => {
    if (!(event.relatedTarget instanceof Node) || !dropArea.contains(event.relatedTarget)) clearDrop();
  };
  dropArea.ondrop = event => {
    const {parent} = dropLocation(event);
    if (draggedFile) {
      event.preventDefault();
      const file = draggedFile;
      endFileDrag();
      void moveFile(file,parent).catch(report);
      return;
    }
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    clearDrop();
    if (room) void importLocalFiles([...event.dataTransfer.files],{roomId:room.id,parent}).catch(report);
  };

  async function moveFile(file,parent) {
    if (disposed || room?.id !== file.roomId || parentOf(file.path) === parent || movingFiles.has(file.id)) return;
    movingFiles.add(file.id);
    try {
      const destination = checked(await client.rpc('move_code_file',{
        target_room:file.roomId,target_file:file.id,source_path:file.path,destination_folder:parent
      }));
      if (disposed || room?.id !== file.roomId) return;
      const opened = openFolders.get(file.roomId);
      for (let path = parent; path; path = parentOf(path)) opened?.add(path);
      status.textContent = 'Arquivo movido para '+(parent || 'a raiz do projeto')+'.';
      try { await fileList(file.roomId); }
      catch { if (room?.id === file.roomId) status.textContent = 'Arquivo movido. Atualizando o Explorador…'; return; }
      if (!disposed && room?.id === file.roomId) {
        [...tree.querySelectorAll('.code-file-row')].find(row => row.dataset.path === destination)?.querySelector('.code-file')?.focus();
      }
    } finally { movingFiles.delete(file.id); }
  }

  function chooseMove(id,path) {
    const roomId = room.id;
    const folders = new Set(['']);
    for (const name of [...savedFolders.map(folder => folder.name+'/'),...files.map(file => file.name)]) {
      for (let folder = parentOf(name); folder; folder = parentOf(folder)) folders.add(folder);
    }
    const destinations = [...folders].filter(folder => folder !== parentOf(path)).sort((a,b) => a.localeCompare(b,'pt-BR'));
    if (!destinations.length) { status.textContent = 'Crie uma pasta para mover este arquivo.'; return; }
    chooseAction('Mover '+path.split('/').at(-1)+' para…',destinations.map(folder => ({
      title:folder || 'Raiz do projeto',run:() => void moveFile({id,path,roomId},folder).catch(report)
    })));
  }

  function entryName(value) {
    const name = value.trim();
    if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) throw Error('Digite apenas o nome, sem barras.');
    return name;
  }
  const joinPath = (parent,name) => parent ? parent+'/'+name : name;

  async function importLocalFiles(selected,target) {
    if (!selected.length || disposed || room?.id !== target.roomId) return;
    if (activeUpload) throw Error('Já há um envio de arquivos em andamento.');
    if (selected.length > 30) throw Error('Envie até 30 arquivos de cada vez.');
    const operation = {};
    activeUpload = operation;
    const errors = [];
    let uploaded = 0;
    status.textContent = 'Enviando arquivos…';
    try {
      for (const file of selected) {
        if (disposed || room?.id !== target.roomId) return;
        try {
          const name = joinPath(target.parent,entryName(file.name));
          const content = await editableUpload(file);
          if (disposed || room?.id !== target.roomId) return;
          if (content === null) await uploadAsset(client,{roomId:target.roomId,userId,name,file});
          else checked(await client.from('code_files').insert({room_id:target.roomId,name,content}));
          uploaded++;
        } catch (error) {
          errors.push(file.name+' ('+(error.message || 'envio falhou')+')');
        }
      }
      if (room?.id !== target.roomId || disposed) return;
      if (uploaded && target.parent) markFolderOpen(target.roomId,target.parent);
      await fileList(target.roomId);
      if (room?.id === target.roomId) status.textContent =
        uploaded+' '+(uploaded === 1 ? 'arquivo enviado.' : 'arquivos enviados.')+
        (errors.length ? ' Falhas em '+errors.slice(0,3).join(', ')+(errors.length > 3 ? ' e mais '+(errors.length-3) : '')+'.' : '');
    } finally {
      if (activeUpload === operation) activeUpload = undefined;
      if (errors.length) void cleanup().catch(() => {});
    }
  }

  function markFolderOpen(roomId,path) {
    const opened = openFolders.get(roomId) || new Set();
    const parts = path.split('/');
    for (let i=1;i<=parts.length;i++) opened.add(parts.slice(0,i).join('/'));
    openFolders.set(roomId,opened);
  }

  function cancelEntry(restore = true) {
    if (!draft) return;
    draft.form.remove();
    draft = undefined;
    if (restore) {
      tree.dataset.signature = '';
      if (room) explorer();
      tree.focus();
    }
  }

  function startEntry(parent,folder) {
    if (!room || disposed) return;
    if (draft?.saving) { draft.input.focus(); return; }
    cancelEntry(false);
    const form = dom('form','explorer-inline-form');
    const icon = folder ? folderGlyph('') : fileGlyph('');
    const input = dom('input');
    input.name = 'name';
    input.maxLength = 120;
    input.required = true;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = folder ? 'Nome da pasta' : 'Nome do arquivo';
    input.setAttribute('aria-label',input.placeholder);
    const confirm = dom('button','explorer-action');
    confirm.type = 'submit';
    confirm.title = folder ? 'Criar pasta' : 'Criar arquivo';
    confirm.setAttribute('aria-label',confirm.title);
    confirm.append(iconNode('check'));
    const problem = dom('small','explorer-inline-error');
    problem.setAttribute('role','status');
    form.append(icon,input,confirm,problem);
    const entry = {form,input,parent,roomId:room.id,saving:false};
    draft = entry;
    if (parent) markFolderOpen(room.id,parent);
    tree.dataset.signature = '';
    explorer();
    input.focus();
    form.onkeydown = event => {
      if (event.key !== 'Escape' || entry.saving) return;
      event.preventDefault();
      cancelEntry();
    };
    wireForm(form,problem,async data => {
      if (disposed || room?.id !== entry.roomId) return;
      const name = joinPath(parent,entryName(data.get('name')));
      entry.saving = true;
      try {
        if (folder) {
          checked(await client.from('code_folders').insert({room_id:entry.roomId,name}));
          if (draft === entry) cancelEntry();
          await fileList(entry.roomId);
        } else {
          await addFile(entry.roomId,name,'',() => {
            if (draft === entry) cancelEntry(false);
          });
          if (current?.name === name) editor.focus();
        }
      } finally { entry.saving = false; }
    });
  }

  function deleteEntryButton(path,fileId) {
    const label = 'Excluir '+path;
    const button = labelButton('',event => {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      openDelete(path,fileId);
    },'explorer-action explorer-delete');
    button.title = label;
    button.setAttribute('aria-label',label);
    button.append(iconNode('trash-2'));
    return button;
  }

  function openDelete(path,fileId) {
    if (!room || disposed || deleteDialog.open || deleteForm.querySelector('[type="submit"]').disabled) return;
    deleteTarget = {roomId:room.id,path,fileId};
    find('#code-delete-title').textContent = fileId ? 'Excluir arquivo?' : 'Excluir pasta?';
    find('#code-delete-path').textContent = path;
    find('#code-delete-description').textContent = fileId
      ? 'O arquivo será removido do projeto para todos os colaboradores.'
      : 'A pasta e todo o conteúdo dela serão removidos para todos os colaboradores.';
    deleteStatus.textContent = '';
    deleteDialog.showModal();
    find('#code-delete-cancel').focus();
  }

  find('#code-delete-cancel').onclick = () => deleteDialog.close();
  wireForm(deleteForm,deleteStatus,async () => {
    const target = deleteTarget;
    if (!target || room?.id !== target.roomId) throw Error('O projeto mudou. Abra o item novamente.');
    deleteStatus.textContent = 'Excluindo…';
    checked(await client.rpc('delete_code_entry',{
      target_room:target.roomId,source_path:target.path,target_file:target.fileId || null
    }));
    deleteDialog.close();
    if (!disposed && room?.id === target.roomId) {
      if (current && (target.fileId ? current.id === target.fileId : current.name.startsWith(target.path+'/'))) {
        resetOpenFile(true);
        showFilePath(room.title);
      }
      files = files.filter(file => target.fileId ? file.id !== target.fileId : !file.name.startsWith(target.path+'/'));
      if (!target.fileId) savedFolders = savedFolders.filter(folder => folder.name !== target.path && !folder.name.startsWith(target.path+'/'));
      explorer();
      status.textContent = target.fileId ? 'Arquivo excluído.' : 'Pasta excluída.';
      try { await fileList(target.roomId); }
      catch { if (room?.id === target.roomId) status.textContent = 'Item excluído. Atualizando o Explorador…'; }
      if (room?.id === target.roomId) tree.focus();
    }
    try { await cleanup(); }
    catch { if (!disposed && room?.id === target.roomId) status.textContent = 'Item excluído. A limpeza dos anexos será retomada depois.'; }
  });

  find('#code-rename-cancel').onclick = () => renameDialog.close();
  wireForm(renameForm,renameStatus,async data => {
    const request = renameTarget;
    if (!request || room?.id !== request.roomId) throw Error('O projeto mudou. Abra o item novamente.');
    const newName = data.get('name').trim();
    if (!newName || newName === '.' || newName === '..' || /[\\/]/.test(newName)) {
      throw Error('Informe um nome válido, sem barras.');
    }
    if (newName === request.path.split('/').at(-1)) { renameDialog.close(); return; }
    renameStatus.textContent = 'Renomeando…';
    const destination = checked(await client.rpc('rename_code_entry',{
      target_room:request.roomId,source_path:request.path,new_name:newName,target_file:request.fileId || null
    }));
    renameDialog.close();
    if (disposed || room?.id !== request.roomId) return;
    if (!request.fileId) {
      const opened = openFolders.get(request.roomId);
      if (opened) for (const path of [...opened]) {
        if (path !== request.path && !path.startsWith(request.path+'/')) continue;
        opened.delete(path);
        opened.add(destination+path.slice(request.path.length));
      }
    }
    status.textContent = request.fileId ? 'Arquivo renomeado.' : 'Pasta renomeada.';
    try { await fileList(request.roomId); }
    catch { if (room?.id === request.roomId) status.textContent = 'Item renomeado. Atualizando o Explorador…'; return; }
    if (disposed || room?.id !== request.roomId) return;
    const item = [...find('#file-list').querySelectorAll('[data-path]')].find(node => node.dataset.path === destination);
    item?.querySelector(request.fileId ? '.code-file' : 'summary')?.focus();
  });


  function explorer() {
    const target = find('#file-list');
    const signature = JSON.stringify([current?.id,savedFolders.map(({name}) => name),files.map(({id,name}) => [id,name])]);
    if (target.dataset.signature === signature) return;
    target.dataset.signature = signature;
    const opened = openFolders.get(room.id) || new Set();
    openFolders.set(room.id,opened);
    const focusedDraft = Boolean(draft && document.activeElement === draft.input);
    const selection = focusedDraft ? [draft.input.selectionStart,draft.input.selectionEnd] : [];
    target.replaceChildren();
    if (!draft && !files.length && !savedFolders.length) target.append(dom('p','meta explorer-empty','Solte arquivos aqui ou crie um arquivo.'));
    const folders = new Map([['',target]]);
    function ensureFolder(path) {
      if (folders.has(path)) return folders.get(path);
      const split = path.lastIndexOf('/');
      const parent = ensureFolder(path.slice(0,Math.max(0,split)));
      const name = path.slice(split+1);
      const folder = dom('details','code-folder');
      folder.dataset.path = path;
      folder.open = opened.has(path) || current?.name.startsWith(path+'/') || false;
      if (folder.open) opened.add(path);
      const summary = dom('summary','code-folder-label');
      summary.title = path;
      const chevron = iconNode('chevron-right');
      chevron.classList.add('explorer-chevron');
      const actions = dom('span','folder-actions');
      actions.append(entryActions(summary,path),deleteEntryButton(path));
      summary.append(chevron,folderGlyph(name,true),dom('span','explorer-name',name),actions);
      folder.append(summary);
      folder.ontoggle = () => {
        if (!folder.isConnected) return;
        if (folder.open) opened.add(path);
        else opened.delete(path);
      };
      const next = [...parent.children].find(child => child.classList.contains('code-file-row') ||
        (child.classList.contains('code-folder') && child.dataset.path.localeCompare(path) > 0));
      parent.insertBefore(folder,next || null);
      folders.set(path,folder);
      return folder;
    }
    for (const folder of savedFolders) ensureFolder(folder.name);
    for (const file of files) {
      const segments = file.name.split('/').filter(Boolean);
      const name = segments.pop() || file.name;
      const folder = ensureFolder(segments.join('/'));
      const button = labelButton(name,() => openFile(file).catch(report),'code-item code-file');
      button.replaceChildren(fileGlyph(name),dom('span','explorer-name',name));
      button.title = file.name;
      if (current?.id === file.id) button.setAttribute('aria-current','true');
      const row = dom('div','code-file-row');
      row.dataset.path = file.name;
      button.draggable = true;
      button.ondragstart = event => {
        if (!room || movingFiles.has(file.id)) { event.preventDefault(); return; }
        closeMenu();
        draggedFile = {id:file.id,path:file.name,roomId:room.id,row};
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain',file.name);
        dropArea.classList.add('explorer-moving');
        requestAnimationFrame(() => { if (draggedFile?.row === row) row.classList.add('explorer-dragging'); });
      };
      button.ondragend = endFileDrag;
      row.append(button,entryActions(row,file.name,file.id),deleteEntryButton(file.name,file.id));
      folder.append(row);
    }
    if (draft?.roomId === room.id) {
      const parent = folders.get(draft.parent);
      if (parent) {
        if (parent !== target) parent.open = true;
        const firstChild = parent === target ? parent.firstChild : parent.firstChild?.nextSibling;
        parent.insertBefore(draft.form,firstChild || null);
        if (focusedDraft) {
          draft.input.focus();
          draft.input.setSelectionRange(...selection);
        }
      } else cancelEntry(false);
    }
  }

  async function roomList() {
    rooms = checked(await client.from('code_rooms').select('id,owner_id,title,repo').order('created_at').limit(100));
    if (!disposed) list(rooms,find('#room-list'),room?.id,openRoom);
  }

  async function fileList(roomId) {
    const request = ++filesRequest;
    const [result,folders] = await Promise.all([
      client.from('code_files').select(entryFields).eq('room_id',roomId).eq('asset_ready',true).order('name').limit(100).then(checked),
      client.from('code_folders').select('name').eq('room_id',roomId).order('name').limit(500).then(checked)
    ]);
    if (disposed || room?.id !== roomId || request !== filesRequest) return;
    const previousProject = projectKey();
    files = result;
    savedFolders = folders;
    const updated = current && files.find(file => file.id === current.id);
    if (updated && updated.name !== current.name) {
      current = {...current,name:updated.name};
      if (current.asset_key) {
        find('#code-asset-name').textContent = current.name.split('/').at(-1);
        find('#code-asset-symbol').replaceChildren(fileGlyph(current.name));
      } else find('#code-language').textContent = editor.rename(current.name);
      showFilePath(current.name);
    } else if (current && !updated && files.length < 100) {
      resetOpenFile(true);
      showFilePath(room.title);
      status.textContent = 'O arquivo aberto foi excluído do projeto.';
    }
    if (live && (projectKey() !== previousProject || Date.now()-lastAnalysisRefresh >= 45000)) {
      lastAnalysisRefresh = Date.now();
      editor.refreshIntelligence();
      if (projectKey() !== previousProject) scheduleCompiler();
    }
    explorer();
  }

  function onEdit(value,options) {
    if (!live) return;
    const size = utf8.encode(value).length;
    if (size > 100000 && size >= utf8.encode(live.value()).length) {
      editor.set(live.value());
      report(Error('O arquivo atingiu o limite de 100 KB.'));
    } else {
      live.edit(value,options);
      scheduleCompiler();
    }
  }

  function showFilePath(path) {
    find('#code-title').textContent = path.split('/').at(-1);
    find('#code-meta').textContent = path.split('/').join(' / ');
  }

  function showHistory(canUndo,canRedo) {
    find('#code-undo').disabled = !canUndo;
    find('#code-redo').disabled = !canRedo;
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    const image = find('#code-asset-image');
    image.removeAttribute('src');
    image.hidden = true;
    find('#code-asset').hidden = true;
  }

  function resetOpenFile(discard = false) {
    sequence++;
    compiler.reset();
    live?.close({discard});
    live = undefined;
    current = undefined;
    showHistory(false,false);
    editor?.hide();
    clearPreview();
    find('#editor-tools').hidden = true;
    find('#code-empty').hidden = false;
  }

  function showAsset(file,request) {
    current = file;
    const name = file.name.split('/').at(-1);
    const units = file.asset_size >= 1000000 ? [1000000,'MB'] : file.asset_size >= 1000 ? [1000,'KB'] : [1,'B'];
    const size = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(file.asset_size/units[0]);
    showFilePath(file.name);
    find('#code-asset-symbol').replaceChildren(fileGlyph(name));
    find('#code-asset-name').textContent = name;
    find('#code-asset-detail').textContent = size+' '+units[1]+(file.asset_type === 'application/octet-stream' ? '' : ' · '+file.asset_type);
    find('#code-asset').hidden = false;
    find('#code-empty').hidden = true;
    status.textContent = '';
    if (compactWorkspace.matches) setExplorerVisible(false);
    explorer();
    const type = imagePreviewType(file);
    if (type) void readAsset(client,file.asset_key).then(blob => {
      if (disposed || request !== sequence) return;
      previewUrl = URL.createObjectURL(new Blob([blob],{type}));
      const image = find('#code-asset-image');
      image.alt = name;
      image.src = previewUrl;
      image.hidden = false;
    }).catch(error => { if (request === sequence) report(error); });
  }

  find('#code-asset-download').onclick = () => {
    if (current?.asset_key) void downloadEntry(current.id).catch(report);
  };

  async function openFile(item) {
    if (current?.id === item.id) return;
    resetOpenFile();
    const request = sequence;
    if (item.asset_key) { showAsset(item,request); return; }
    status.textContent = 'Conectando ao editor ao vivo…';
    const [data] = await Promise.all([client.from('code_files').select(fileFields).eq('id',item.id).single(),loadEditor()]);
    const file = checked(data);
    if (disposed || request !== sequence || room?.id !== file.room_id) return;
    if (file.asset_key) { showAsset(file,request); return; }
    const isOpen = () => !disposed && request === sequence;
    const connection = await openLiveFile(client,file,userId,{
      getSelection:() => isOpen() ? editor.selection() : null,
      onRemote:(value,caret) => { if (isOpen()) { editor.set(value,caret); scheduleCompiler(); } },
      onHistory:(canUndo,canRedo) => { if (isOpen()) showHistory(canUndo,canRedo); },
      onStatus:message => { if (isOpen()) status.textContent = message; }
    });
    if (!isOpen()) { connection.close(); return; }
    live = connection;
    current = file;
    find('#code-language').textContent = editor.load(file.name,connection.value());
    scheduleCompiler();
    find('#code-position').textContent = 'Ln 1, Col 1';
    find('#code-publish').hidden = room.owner_id !== userId || !room.repo;
    showFilePath(file.name);
    find('#editor-tools').hidden = false;
    find('#code-empty').hidden = true;
    if (compactWorkspace.matches) setExplorerVisible(false);
    explorer();
  }

  async function openRoom(item) {
    resetOpenFile();
    room = item;
    files = [];
    savedFolders = [];
    terminal.reset();
    intelligence.close();
    closeMenu();
    cancelEntry(false);
    endFileDrag();
    terminalButton.disabled = false;
    status.textContent = '';
    find('#code-title').textContent = item.title;
    find('#code-meta').textContent = '';
    find('#editor-tools').hidden = true;
    find('#code-empty').hidden = false;
    find('#room-tools').hidden = false;
    projectRoot.textContent = 'Raiz · '+item.title;
    find('#invite-tools').hidden = item.owner_id !== userId;
    find('#invite-search').value = '';
    find('#invite-list').replaceChildren();
    find('#invite-status').textContent = '';
    inviteRequest++;
    if (item.owner_id === userId && find('#invite-tools').open) void listInvitees();
    find('#room-repo').hidden = item.owner_id !== userId;
    setRepo(item);
    find('#file-list').replaceChildren();
    find('#file-list').dataset.signature = '';
    list(rooms,find('#room-list'),item.id,openRoom);
    await fileList(item.id);
  }

  function setRepo(item) {
    const repoLink = find('#repo-link');
    repoLink.hidden = !item.repo;
    if (item.repo) repoLink.href = 'https://github.com/' + item.repo;
    setRepository(find('#repo-import'),item.repo);
    setRepository(find('#repo-link-form'),item.repo);
    find('#code-publish').hidden = item.owner_id !== userId || !item.repo;
  }

  wireForm(find('#repo-link-form'),status,async data => {
    const target = room;
    const repo = normalizeRepository(data.get('repo'));
    const updated = checked(await client.from('code_rooms').update({repo}).eq('id',target.id).select('id,owner_id,title,repo').single());
    if (room?.id !== target.id) return;
    room = updated;
    setRepo(updated);
    status.textContent = repo ? 'Vínculo salvo.' : 'Vínculo removido.';
  });

  async function addFile(roomId,name,content,onCreated) {
    if (!name || utf8.encode(content).length > 100000) throw Error('Confira o nome e o limite de 100 KB.');
    const file = checked(await client.from('code_files').insert({room_id:roomId,name,content}).select('id,name').single());
    onCreated?.();
    await fileList(roomId);
    if (room?.id === roomId) await openFile(file);
  }

  wireForm(find('#room-create'),status,async data => {
    const title = data.get('title').trim();
    const repo = normalizeRepository(data.get('repo'));
    if (!title) throw Error('Informe um nome para o projeto.');
    const item = checked(await client.from('code_rooms').insert({title,repo}).select('id,owner_id,title,repo').single());
    find('#room-create').reset();
    setRepository(find('#room-create'),'');
    await roomList();
    await openRoom(item);
  });

  wireForm(find('#repo-import'),status,async data => {
    const roomId = room.id;
    const repo = normalizeRepository(data.get('repo')), path = data.get('path').trim(), ref = data.get('ref').trim();
    const file = githubConnected ? await requestGitHub('/api/github-connect',{action:'import',repo,path,ref}) : await githubFile(repo,path,ref);
    await addFile(roomId,file.name,file.content);
    status.textContent = 'Arquivo importado para o projeto.';
  });

  let inviteRequest = 0;
  let inviteTimer;
  const inviteTools = find('#invite-tools');
  const inviteSearch = find('#invite-search');
  const inviteList = find('#invite-list');
  const inviteStatus = find('#invite-status');

  async function listInvitees(after = '') {
    const target = room;
    if (disposed || !target || target.owner_id !== userId || !inviteTools.open) return;
    const request = ++inviteRequest;
    const name = inviteSearch.value.trim().toLowerCase();
    if (!after) inviteList.replaceChildren();
    if (!/^[a-z0-9_]*$/.test(name)) {
      inviteStatus.textContent = 'Busque por letras, números ou _.';
      return;
    }
    inviteStatus.textContent = 'Carregando pessoas…';
    try {
      let query = client.from('flight_profiles').select('user_id,username')
        .neq('user_id',userId).order('username').limit(21);
      if (name) query = query.ilike('username','%'+name.replaceAll('_','\\_')+'%');
      if (after) query = query.gt('username',after);
      const [people, members] = await Promise.all([
        query.then(checked),
        client.from('code_room_members').select('user_id').eq('room_id',target.id).then(checked)
      ]);
      if (disposed || request !== inviteRequest || room?.id !== target.id) return;
      const joined = new Set(members.map(member => member.user_id));
      inviteStatus.textContent = people.length ? '' : 'Nenhuma pessoa encontrada.';
      for (const person of people.slice(0,20)) {
        const button = labelButton('@'+person.username,async () => {
          button.disabled = true;
          try {
            checked(await client.rpc('invite_to_code_room',{room:target.id,invited_username:person.username}));
            button.textContent = '@'+person.username+' · Com acesso';
            if (room?.id === target.id) inviteStatus.textContent = 'Acesso concedido a @'+person.username+'.';
          } catch (error) {
            button.disabled = false;
            if (room?.id === target.id) inviteStatus.textContent = error.message;
          }
        },'code-item invite-person');
        if (joined.has(person.user_id)) {
          button.disabled = true;
          button.textContent += ' · Com acesso';
        }
        inviteList.append(button);
      }
      if (people.length > 20) {
        const more = labelButton('Mais pessoas',() => {
          more.remove();
          void listInvitees(people[19].username);
        });
        inviteList.append(more);
      }
    } catch (error) {
      if (!disposed && request === inviteRequest) inviteStatus.textContent = error.message;
    }
  }

  inviteTools.ontoggle = () => {
    if (inviteTools.open) void listInvitees();
    else inviteRequest++;
  };
  inviteSearch.oninput = () => {
    inviteRequest++;
    inviteList.replaceChildren();
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(listInvitees,180);
  };

  find('#room-delete').onclick = async () => {
    const target = room;
    if (!target || !confirm('Excluir este projeto e todos os seus arquivos?')) return;
    try {
      checked(await client.from('code_rooms').delete().eq('id',target.id));
      if (room?.id === target.id) {
        resetOpenFile(true);
        terminal.reset();
        terminalButton.disabled = true;
        setExplorerVisible(true);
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
      try { await cleanup(); }
      catch { if (!disposed && !room) status.textContent = 'Projeto excluído. A limpeza dos anexos será retomada depois.'; }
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

  for (const action of ['undo','redo']) find('#code-'+action).onclick = () => {
    live?.[action]();
    editor?.focus();
  };
  find('#code-save').onclick = () => live?.flush();
  find('#code-search').onclick = () => editor.search();
  find('#code-problems').onclick = () => editor.problems();
  find('#code-intelligence').onclick = () => chooseAction('Ferramentas de linguagem',[
    {title:'Ir até a definição · F12',run:() => editor.definition()},
    {title:'Encontrar referências · Shift+F12 · JavaScript e TypeScript',run:() => editor.references()},
    {title:'Correções rápidas · Ctrl+.',run:() => editor.quickFix()}
  ]);
  find('#code-wrap').onclick = event => event.currentTarget.setAttribute('aria-pressed',String(editor.wrap()));
  find('#code-format').onclick = async () => {
    try { status.textContent = await editor.format(); }
    catch (error) { report(error); }
  };
  find('#code-paste').onclick = async () => {
    const connection = live;
    if (!connection) return;
    try {
      const value = await navigator.clipboard.readText();
      if (live === connection) editor.paste(value);
    } catch {
      if (live === connection) {
        editor.focus();
        status.textContent = 'Para colar, use Ctrl+V ou ⌘V no editor.';
      }
    }
  };
  find('#code-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(editor.read()); status.textContent = 'Código copiado.'; }
    catch (error) { report(error); }
  };
  find('#code-to-book').onclick = () => {
    if (current && room && live) addToBook({name:current.name,content:live.value(),project:room.title});
  };
  find('#code-download').onclick = () => {
    if (current && live) downloadText(current.name,live.value());
  };

  function downloadText(path,content) {
    downloadBlob(path,new Blob([content],{type:'text/plain'}));
  }

  function downloadBlob(path,blob) {
    const url = URL.createObjectURL(blob);
    const link = dom('a');
    link.href = url;
    link.download = path.split('/').at(-1);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),10000);
  }

  async function requestGitHub(route,body) {
    const {session} = checked(await client.auth.getSession());
    if (!session) throw Error('Entre novamente para publicar.');
    const response = await fetch(route,{
      method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Não foi possível publicar.');
    return result;
  }

  const githubLabel = find('#github-account-state');
  const connect = find('#github-connect');
  const disconnect = find('#github-disconnect');
  const repoDialog = find('.repo-dialog');
  const repoQuery = find('#repo-query');
  const repoResults = find('#repo-results');
  const repoMessage = find('#repo-picker-status');
  const repoConnect = find('#repo-picker-connect');
  const repoRefresh = find('#repo-refresh');
  const oauthResult = new URL(location.href).searchParams.get('github');
  let targetForm, repoMode, repoChoices = [], pickerRequest = 0;

  function setRepository(form,value) {
    form.elements.repo.value = value;
    form.querySelector('[data-repo-value]').textContent = value || 'Nenhum repositório escolhido.';
  }

  function displayRepositories() {
    const query = repoQuery.value.trim().toLowerCase();
    repoResults.replaceChildren();
    const matches = repoChoices.filter(repo =>
      (repoMode !== 'write' || repo.push) && repo.name.toLowerCase().includes(query));
    if (!matches.length) {
      repoMessage.textContent = query ? 'Nenhum repositório corresponde à busca.' : 'Nenhum repositório disponível. Autorize os repositórios que quer usar no GitHub e atualize a lista.';
      return;
    }
    repoMessage.textContent = matches.length + (matches.length === 1 ? ' repositório' : ' repositórios');
    for (const repo of matches) {
      const [owner,name] = repo.name.split('/');
      const button = labelButton('','', 'repo-choice');
      button.append(dom('strong','',name),dom('span','meta',owner + ' · ' + (repo.private?'Privado':'Público')),
        dom('span','badge',repo.push?'Publicação':'Leitura'));
      button.onclick = () => {
        setRepository(targetForm,repo.name);
        repoDialog.close();
      };
      repoResults.append(button);
    }
  }

  async function updateGitHub() {
    const account = await requestGitHub('/api/github-connect',{action:'status'});
    if (disposed) return false;
    githubConnected = account.connected;
    connect.hidden = githubConnected;
    disconnect.hidden = !githubConnected;
    githubLabel.textContent = githubConnected ? 'Conectado como ' + account.login : 'Conecte sua conta para usar seus repositórios.';
    if (!githubConnected) repoChoices = [];
    return githubConnected;
  }

  async function loadChoices() {
    const request = ++pickerRequest;
    repoRefresh.disabled = true;
    repoResults.replaceChildren();
    repoMessage.textContent = 'Buscando repositórios no GitHub…';
    try {
      const connected = await updateGitHub();
      if (request !== pickerRequest || disposed) return;
      repoConnect.hidden = connected;
      repoQuery.disabled = !connected;
      if (!connected) {
        repoMessage.textContent = 'Conecte sua conta do GitHub para ver seus repositórios.';
        return;
      }
      const {repositories} = await requestGitHub('/api/github-connect',{action:'repositories'});
      if (request !== pickerRequest || disposed) return;
      repoChoices = repositories;
      displayRepositories();
    } catch (error) {
      if (request === pickerRequest) repoMessage.textContent = error.message;
    } finally {
      if (request === pickerRequest) repoRefresh.disabled = false;
    }
  }

  async function connectAccount(button,target) {
    button.disabled = true;
    try {
      const result = await requestGitHub('/api/github-connect',{action:'start'});
      location.assign(result.url);
    } catch (error) { target.textContent = error.message; }
    finally { button.disabled = false; }
  }

  for (const button of root.querySelectorAll('[data-pick-repo]')) {
    const form = button.closest('form');
    form.elements.repo.oninput = () => {
      form.querySelector('[data-repo-value]').textContent = form.elements.repo.value || 'Nenhum repositório escolhido.';
    };
    button.onclick = () => {
      targetForm = form;
      repoMode = button.dataset.pickRepo;
      repoQuery.value = '';
      repoQuery.disabled = true;
      find('#repo-picker-description').textContent = repoMode === 'write' ?
        'Selecione onde você quer abrir pull requests.' : 'Selecione de onde você quer importar um arquivo.';
      repoDialog.showModal();
      void loadChoices();
    };
  }

  repoDialog.querySelector('.close').onclick = () => repoDialog.close();
  repoDialog.addEventListener('close',() => { pickerRequest++; });
  repoQuery.oninput = displayRepositories;
  repoRefresh.onclick = loadChoices;
  repoConnect.onclick = () => connectAccount(repoConnect,repoMessage);
  find('#repo-picker-clear').onclick = () => { setRepository(targetForm,''); repoDialog.close(); };
  connect.onclick = () => connectAccount(connect,githubLabel);
  disconnect.onclick = async () => {
    disconnect.disabled = true;
    try { await requestGitHub('/api/github-connect',{action:'disconnect'}); await updateGitHub(); }
    catch (error) { githubLabel.textContent = error.message; }
    finally { disconnect.disabled = false; }
  };

  updateGitHub().then(() => {
    if (oauthResult === 'erro') githubLabel.textContent = 'A autorização não foi concluída. Tente novamente.';
    if (oauthResult) {
      const clean = new URL(location.href);
      clean.searchParams.delete('github');
      history.replaceState(null,'',clean);
      find('.github-account').open = true;
    }
  }).catch(error => { githubLabel.textContent = error.message; });

  publishDialog.querySelector('.close').onclick = () => publishDialog.close();
  publishForm.addEventListener('input',() => {
    publishApproval = undefined;
    find('#publish-review').hidden = true;
    publishStatus.replaceChildren();
  });
  find('#code-publish').onclick = () => {
    publishApproval = undefined;
    find('#publish-review').hidden = true;
    publishStatus.replaceChildren();
    publishForm.elements.path.value = current.name;
    publishForm.elements.title.value = ('Atualiza ' + current.name).slice(0,120);
    find('#publish-repo').textContent = room.repo;
    publishDialog.showModal();
  };

  wireForm(publishForm,publishStatus,async data => {
    const candidate = {roomId:room.id,fileId:current.id,path:data.get('path').trim(),title:data.get('title').trim()};
    await live.flush();
    const review = await requestGitHub('/api/github-publish',{action:'review',...candidate});
    if (review.after !== editor.read()) throw Error('Ainda há mudanças por sincronizar. Tente revisar novamente em instantes.');
    publishApproval = {...candidate,reference:review.reference};
    const before = find('#publish-before');
    const after = find('#publish-after');
    const language = candidate.path.split('.').at(-1);
    before.textContent = review.before ?? 'Arquivo novo';
    after.textContent = review.after;
    void import('./editor-assets/editor.js').then(({colorCode}) => {
      if (publishApproval?.reference !== review.reference) return;
      if (review.before != null) colorCode(before,review.before,language);
      colorCode(after,review.after,language);
    }).catch(() => {});
    find('#publish-target').textContent = room.repo + ' · ' + review.base + ' · ' + candidate.path;
    find('#publish-review').hidden = false;
    publishStatus.textContent = '';
  });

  find('#publish-confirm').onclick = async event => {
    if (!publishApproval) return;
    const button = event.currentTarget;
    const approval = publishApproval;
    button.disabled = true;
    try {
      await live.flush();
      const result = await requestGitHub('/api/github-publish',{action:'publish',...approval});
      publishApproval = undefined;
      find('#publish-review').hidden = true;
      const link = dom('a','button','Abrir pull request');
      link.href = result.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      publishStatus.replaceChildren(dom('span','','Pull request criado. '),link);
    } catch (error) { publishStatus.textContent = error.message; }
    finally { button.disabled = false; }
  };

  roomList().catch(report);
  void cleanup(true).catch(() => {});
  return () => { disposed = true; document.removeEventListener('pointerdown',outsideMenu); clearInterval(watch); terminal.close(); compiler.close(); intelligence.close(); live?.close(); clearPreview(); editor?.destroy(); };
}
