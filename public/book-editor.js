import { dom, labelButton } from './tool-ui.js';
import { icon, iconNode } from './icons.js';
import { editBookChapters, renderBookChapters, bookText } from './book-content.js';
import { bookCover, resizeBookImage } from './book-media.js';

export function openBookEditor(book,{save,closed,draftScope}) {
  const draftPrefix = 'estudio:book-draft:'+draftScope;
  let draftKey = draftPrefix+(book.id || '');
  if (!book.id) draftKey += ':new:'+(book.shelfId || 'loose');
  let draft;
  try { draft = JSON.parse(localStorage.getItem(draftKey)); } catch {}
  const restored = draft?.type === 'livro' && (!book.id || draft.id === book.id)
    && confirm('Há um rascunho neste navegador. Recuperar a edição?');
  if (restored) book = {...book,...draft};
  const focusBefore = document.activeElement;
  const screen = dom('main','book-editor-screen');
  screen.setAttribute('aria-label','Editor de livros');
  screen.innerHTML = `
    <header class="book-editor-top">
      <button class="button book-back" type="button" aria-label="Voltar" data-back>${icon('arrow-left')} <span>Voltar</span></button>
      <input class="book-name" data-title placeholder="Livro sem título" maxlength="120" aria-label="Título do livro">
      <p class="book-save-status" role="status" data-status></p>
      <div class="book-top-actions">
        <button class="button" type="button" data-preview aria-pressed="false">${icon('eye')} Prévia</button>
        <button class="button" type="button" data-save>${icon('save')} Salvar</button>
      </div>
    </header>
    <div class="book-editor-grid">
      <aside class="book-editor-sidebar" aria-label="Estrutura do livro">
        <div class="book-editor-cover" data-cover></div>
        <button type="button" class="button book-settings-button" data-settings aria-pressed="false">${icon('sliders-horizontal')} Detalhes do livro</button>
        <div data-outline></div>
      </aside>
      <div class="book-editor-scroll">
        <div class="book-chapter-surface" data-authoring></div>
        <section class="book-reading-page" data-reading aria-label="Prévia do livro" hidden></section>
        <section class="book-reading-page book-details-page" data-details hidden>
          <h1>Detalhes do livro</h1>
          <div class="book-cover-fields">
            <div data-cover-preview></div>
            <div>
              <label>Enviar imagem de capa<input type="file" accept="image/jpeg,image/png,image/webp" data-cover-input></label>
              <button type="button" class="button" data-remove-cover>Remover imagem</button>
            </div>
          </div>
          <label>Matéria ou assunto<input maxlength="80" data-subject placeholder="Opcional"></label>
          <label>Área<select data-scope><option>Estudo pessoal</option><option>Faculdade</option></select></label>
          <label>Etiquetas<input maxlength="240" data-tags placeholder="Separe por vírgulas"></label>
          <label>Apresentação<textarea maxlength="24000" rows="4" data-intro></textarea></label>
          <label class="option"><input type="checkbox" data-favorite> Marcar como favorito</label>
        </section>
      </div>
    </div>`;
  const find = key => screen.querySelector('[data-'+key+']');
  const title = find('title');
  const status = find('status');
  const saveButton = find('save');
  const authoring = find('authoring');
  const reading = find('reading');
  const details = find('details');
  const coverInput = find('cover-input');
  title.value = book.title || '';
  find('subject').value = book.subject || '';
  find('scope').value = book.scope || 'Estudo pessoal';
  find('tags').value = (book.tags || []).join(', ');
  find('intro').value = book.body || '';
  find('favorite').checked = Boolean(book.favorite);

  const id = book.id || crypto.randomUUID();
  let dirty = Boolean(restored || book.unsaved);
  let scheduled;
  let protectedDraft = false;
  let version = 0;
  let saving = false;
  let coverVersion = 0;
  let coverTask;
  let cover = book.cover || '';
  let mode = 'write';
  const changed = () => {
    version++;
    dirty = true;
    protectedDraft = false;
    status.textContent = 'Alterações por salvar';
    schedule();
  };
  const readChapters = editBookChapters(authoring,book.chapters || (!book.id ? [{title:'Capítulo 1',format:'markdown'}] : []),{
    outline:find('outline'),
    edited:changed,
    selected:() => setMode('write')
  });
  authoring.addEventListener('input',changed);
  title.addEventListener('input',() => { changed(); updateCover(); });
  details.addEventListener('input',event => {
    if (event.target !== coverInput) changed();
    if (event.target === find('subject')) updateCover();
  });

  function updateCover() {
    const value = {cover,title:title.value.trim(),subject:find('subject').value.trim()};
    const tile = labelButton('',() => setMode('details'),'book-cover-button');
    tile.setAttribute('aria-label','Editar capa do livro');
    tile.append(bookCover(value));
    find('cover').replaceChildren(tile);
    find('cover-preview').replaceChildren(bookCover(value));
    find('remove-cover').hidden = !cover;
  }

  find('remove-cover').onclick = () => {
    coverVersion++;
    cover = '';
    coverInput.value = '';
    changed();
    updateCover();
  };
  coverInput.onchange = () => {
    const file = coverInput.files[0];
    if (!file) return;
    const token = ++coverVersion;
    changed();
    coverTask = resizeBookImage(file,{edge:850,max:210000}).then(value => {
      if (token !== coverVersion || !screen.isConnected) return;
      cover = value;
      updateCover();
    }).catch(error => {
      if (token === coverVersion && screen.isConnected) status.textContent = error.message;
    }).finally(() => { if (token === coverVersion) coverTask = undefined; });
    coverInput.value = '';
  };
  async function record() {
    await coverTask;
    const chapters = await readChapters();
    const result = {
      id,type:'livro',title:title.value.trim() || 'Livro sem título',cover,
      subject:find('subject').value.trim(),scope:find('scope').value,
      tags:[...new Set(find('tags').value.split(',').map(tag => tag.trim()).filter(Boolean))],
      favorite:find('favorite').checked,body:find('intro').value.trim(),chapters
    };
    if (book.copiedFrom) result.copiedFrom = book.copiedFrom;
    if (new TextEncoder().encode(JSON.stringify(result)).length > 1500000) {
      throw Error('Este livro atingiu o limite de armazenamento. Remova ou reduza imagens e anexos para salvar.');
    }
    return result;
  }

  function setMode(next) {
    mode = next;
    find('preview').setAttribute('aria-pressed',String(next === 'preview'));
    find('preview').replaceChildren(iconNode(next === 'preview' ? 'pencil' : 'eye'),next === 'preview' ? 'Editar' : 'Prévia');
    find('settings').setAttribute('aria-pressed',String(next === 'details'));
    authoring.hidden = next !== 'write';
    details.hidden = next !== 'details';
    reading.hidden = next !== 'preview';
    if (next === 'preview') {
      reading.replaceChildren(dom('p','meta','Preparando prévia…'));
      void record().then(value => {
        if (mode !== 'preview') return;
        const heading = dom('header','book-preview-header');
        heading.append(bookCover(value),dom('h1','',value.title));
        reading.replaceChildren(heading);
        if (value.body) reading.append(bookText(value.body,true));
        renderBookChapters(reading,value.chapters,undefined,true);
        if (!value.chapters.length) reading.append(dom('p','meta','Este livro ainda não tem capítulos.'));
      }).catch(error => { if (mode === 'preview') reading.replaceChildren(dom('p','meta',error.message)); });
    }
  }
  find('settings').onclick = () => setMode(mode === 'details' ? 'write' : 'details');
  find('preview').onclick = () => setMode(mode === 'preview' ? 'write' : 'preview');
  function schedule() {
    clearTimeout(scheduled);
    scheduled = setTimeout(() => void persist(),900);
  }
  async function persist(manual = false) {
    if (saving) return;
    clearTimeout(scheduled);
    saving = true;
    saveButton.disabled = true;
    const attempt = version;
    status.textContent = 'Salvando…';
    try {
      const value = await record();
      if (!screen.isConnected) return;
      try {
        localStorage.setItem(draftKey,JSON.stringify(value));
        protectedDraft = attempt === version;
      } catch {}
      await save(value);
      const canonicalKey = draftPrefix+value.id;
      if (draftKey !== canonicalKey) {
        try {
          if (protectedDraft && attempt !== version) localStorage.setItem(canonicalKey,JSON.stringify(value));
          localStorage.removeItem(draftKey);
        } catch {}
        draftKey = canonicalKey;
      }
      dirty = attempt !== version;
      if (!dirty) {
        try { localStorage.removeItem(draftKey); } catch {}
        protectedDraft = false;
        if (manual) {
          title.value = value.title;
          updateCover();
        }
      }
      status.textContent = dirty ? 'Alterações por salvar' : 'Salvo na biblioteca';
    } catch (error) {
      status.textContent = protectedDraft ? 'Falha ao sincronizar. Rascunho guardado neste navegador.' :
        error.message || 'Não foi possível salvar o livro.';
    } finally {
      saving = false;
      saveButton.disabled = false;
      if (attempt !== version && screen.isConnected) schedule();
    }
  }
  saveButton.onclick = () => void persist(true);
  const reconnect = () => { if (dirty) schedule(); };
  function leave(event) {
    if (!dirty || protectedDraft) return;
    event.preventDefault();
    event.returnValue = '';
  }
  async function close(force = false) {
    if (!force && saving) return;
    if (!force && dirty && !protectedDraft) await persist();
    if (!force && dirty && !protectedDraft && !confirm('Sair do editor sem guardar as alterações?')) return;
    clearTimeout(scheduled);
    window.removeEventListener('online',reconnect);
    window.removeEventListener('beforeunload',leave);
    screen.remove();
    for (const element of background) element.inert = false;
    document.body.classList.remove('book-editor-open');
    closed();
    if (focusBefore?.isConnected) focusBefore.focus();
  }
  find('back').onclick = () => close();
  screen.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveButton.click();
    }
  };

  const background = [...document.body.children].filter(node => node instanceof HTMLElement && !node.inert && node.tagName !== 'SCRIPT');
  for (const element of background) element.inert = true;
  document.body.append(screen);
  document.body.classList.add('book-editor-open');
  window.addEventListener('beforeunload',leave);
  window.addEventListener('online',reconnect);
  updateCover();
  status.textContent = dirty ? 'Rascunho recuperado' : book.id ? 'Salvo na biblioteca' : '';
  if (dirty) schedule();
  if (!book.id) authoring.querySelector('.book-writing')?.focus();
  else title.focus();
  return {close};
}
