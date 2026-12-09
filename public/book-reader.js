import { dom, labelButton } from './tool-ui.js';
import { bookCover } from './book-media.js';
import { renderBookChapters } from './book-content.js';

export function mountBookReader(dialog, root, book, progressKey) {
  dialog.classList.add('book-reading-dialog');
  const header = root.querySelector(':scope > .dialog-header');
  const exit = header.querySelector('button.close, button.book-reader-exit');
  exit.classList.add('book-reader-exit');
  exit.textContent = 'Sair da leitura';
  exit.setAttribute('aria-label','Sair da leitura');
  const toolbar = dom('div','book-reader-toolbar');
  for (const control of root.querySelectorAll(':scope > .actions, :scope > #copy-public-book, :scope > #back-to-profile')) {
    toolbar.append(control);
  }
  if (toolbar.childElementCount) header.insertBefore(toolbar,header.lastElementChild);
  const layout = dom('div','book-reading-layout');
  const index = dom('nav','book-reading-index');
  index.setAttribute('aria-label','Sumário do livro');
  index.append(dom('h2','','Sumário'));
  const page = dom('article','book-reading-paper');
  const cover = dom('header','book-reading-front');
  cover.append(bookCover(book),dom('p','book-reading-subject',book.subject),dom('h2','',book.title));
  const introduction = book.body || book.introduction;
  if (introduction) cover.append(dom('p','reading',introduction));
  page.append(cover);
  const scroll = dom('div','book-reading-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role','region');
  scroll.setAttribute('aria-label','Conteúdo do livro');
  const navigation = [];
  const markActive = active => {
    for (const {section,button} of navigation) {
      if (section === active) button.setAttribute('aria-current','location');
      else button.removeAttribute('aria-current');
    }
  };
  const addLink = (title,section) => {
    section.tabIndex = -1;
    const button = labelButton(title,() => {
      const top = scroll.scrollTop + section.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 26;
      scroll.scrollTo({top});
      markActive(section);
      section.focus({preventScroll:true});
    },'book-reading-link');
    navigation.push({section,button});
    index.append(button);
  };
  addLink(introduction ? 'Introdução' : 'Capa',cover);
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  renderBookChapters(page,chapters,progressKey,true);
  const sections = [...page.querySelectorAll(':scope > .book-chapter')];
  sections.forEach((section,i) => {
    const chapter = 'Capítulo '+(i+1);
    section.prepend(dom('p','book-reading-kicker',chapter));
    addLink(chapter + ' — ' + chapters[i].title,section);
  });
  markActive(cover);
  scroll.addEventListener('scroll',() => {
    const boundary = scroll.getBoundingClientRect().top + 64;
    let active = cover;
    for (const {section} of navigation) {
      if (section.getBoundingClientRect().top > boundary) break;
      active = section;
    }
    if (scroll.scrollTop > 0 && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2) {
      active = navigation.at(-1).section;
    }
    markActive(active);
  },{passive:true});
  if (!chapters.length) page.append(dom('p','book-reading-empty','Este livro ainda não tem capítulos.'));
  scroll.append(page);
  layout.append(index,scroll);
  root.append(layout);
}

export function openSharedBook(book) {
  const dialog = dom('dialog','book-reading-dialog');
  dialog.setAttribute('aria-label',book.title);
  const content = dom('div','book-reading-content');
  const top = dom('header','dialog-header');
  const close = labelButton('Sair da leitura',() => dialog.close(),'button book-reader-exit');
  top.append(dom('h2','',book.title),close);
  content.append(top);
  dialog.append(content);
  document.body.append(dialog);
  mountBookReader(dialog,content,book);
  dialog.addEventListener('close',() => dialog.remove(),{once:true});
  dialog.showModal();
}
