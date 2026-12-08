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
  const jump = target => {
    scroll.scrollTo({top:scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 14});
    target.focus({preventScroll:true});
  };
  cover.tabIndex = -1;
  index.append(labelButton('Capa',() => jump(cover),'book-reading-link'));
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  renderBookChapters(page,chapters,progressKey,true);
  const sections = [...page.querySelectorAll(':scope > .book-chapter')];
  sections.forEach((section,i) => {
    section.tabIndex = -1;
    index.append(labelButton((i+1)+'. '+chapters[i].title,() => jump(section),'book-reading-link'));
  });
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
