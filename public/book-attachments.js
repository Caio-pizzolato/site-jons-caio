import { dom, labelButton } from './tool-ui.js';

const pdfAssets = '/editor-assets/pdf/';
const images = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif'};
const audioTypes = {mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac'};
const videoTypes = {mp4:'video/mp4',webm:'video/webm',ogv:'video/ogg'};
const textTypes = new Set(['txt','md','csv','tsv','json','log','xml','yaml','yml','html','css','js','ts','py','java','c','cpp','sql']);
const officeTypes = new Set(['docx','xlsx','pptx']);
const decode = data => Uint8Array.from(atob(data),character => character.charCodeAt(0));

class BookPdf extends HTMLElement {
  connectedCallback() {
    const load = () => {
      this.observer?.disconnect();
      this.observer = undefined;
      const controller = new AbortController();
      this.controller = controller;
      void this.load(controller.signal);
    };
    this.replaceChildren(dom('p','meta','Prévia do PDF'));
    if (!('IntersectionObserver' in window)) { load(); return; }
    this.observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) load();
    },{rootMargin:'200px'});
    this.observer.observe(this);
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    this.controller?.abort();
    void this.task?.destroy().catch(() => {});
  }

  async load(signal) {
    const status = dom('p','meta','Carregando PDF…');
    status.setAttribute('role','status');
    this.replaceChildren(status);
    try {
      const pdfjs = await import(pdfAssets+'pdf.min.mjs');
      if (signal.aborted) return;
      pdfjs.GlobalWorkerOptions.workerSrc = pdfAssets+'pdf.worker.min.mjs';
      this.task = pdfjs.getDocument({
        data:decode(this.data),enableXfa:false,isEvalSupported:false,
        cMapUrl:pdfAssets+'cmaps/',cMapPacked:true,
        standardFontDataUrl:pdfAssets+'standard_fonts/',wasmUrl:pdfAssets+'wasm/',iccUrl:pdfAssets+'iccs/'
      });
      const document = await this.task.promise;
      if (signal.aborted) return;
      let current = 1;
      const pageArea = dom('div','book-pdf-page');
      const previous = labelButton('Anterior',() => void render(current-1));
      const next = labelButton('Próxima',() => void render(current+1));
      const controls = dom('div','book-pdf-controls');
      const transcript = dom('details','book-pdf-transcript');
      const text = dom('p');
      transcript.append(dom('summary','','Texto da página'),text);
      controls.append(previous,status,next);
      this.replaceChildren(controls,pageArea,transcript);
      async function render(number) {
        previous.disabled = next.disabled = true;
        try {
          const page = await document.getPage(number);
          if (signal.aborted) return;
          const normal = page.getViewport({scale:1});
          const viewport = page.getViewport({scale:Math.min(2,1500/Math.max(normal.width,normal.height))});
          const canvas = dom('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute('role','img');
          canvas.setAttribute('aria-label','Página '+number+' do PDF');
          await page.render({canvas,viewport,annotationMode:pdfjs.AnnotationMode.DISABLE}).promise;
          if (signal.aborted) return;
          pageArea.replaceChildren(canvas);
          current = number;
          status.textContent = 'Página '+current+' de '+document.numPages;
          text.textContent = 'Extraindo texto…';
          void page.getTextContent().then(content => {
            if (!signal.aborted && current === number) text.textContent = content.items.map(item => item.str || '').join(' ').trim() || 'Esta página não tem texto selecionável.';
          }).catch(() => { if (!signal.aborted && current === number) text.textContent = 'Texto indisponível para esta página.'; });
        } catch {
          if (!signal.aborted) status.textContent = 'Não foi possível exibir esta página.';
        } finally {
          previous.disabled = current <= 1;
          next.disabled = current >= document.numPages;
        }
      }
      await render(1);
    } catch {
      if (!signal.aborted) status.textContent = 'Não foi possível abrir este PDF. Use Baixar.';
    }
  }
}

customElements.define('book-pdf-preview',BookPdf);

async function renderOffice(panel,data,format) {
  const status = panel.firstElementChild;
  try {
    const {officePreview} = await import('./editor-assets/book-office.js');
    const result = officePreview(decode(data),format);
    if (!result.pages.length) { status.textContent = 'Prévia indisponível para este arquivo.'; return; }
    status.textContent = result.limited ? 'Prévia parcial. Baixe o arquivo para ver todo o conteúdo.' : 'Prévia do conteúdo';
    for (const page of result.pages) {
      const group = dom('section','book-office-section');
      if (page.label) group.append(dom('h4','',page.label));
      if (page.rows) {
        const scroller = dom('div','book-office-table');
        const table = dom('table');
        const body = dom('tbody');
        for (const values of page.rows) {
          const row = dom('tr');
          let priorColumn = 0;
          for (const {position,value} of values) {
            const column = [...position].reduce((number,letter)=>number*26+letter.charCodeAt(0)-64,0);
            if (column > 24) continue;
            while (column && priorColumn < column-1) { row.append(dom('td')); priorColumn++; }
            row.append(dom('td','',value));
            priorColumn++;
          }
          body.append(row);
        }
        table.append(body);
        table.setAttribute('aria-label',page.label);
        scroller.append(table);
        group.append(scroller);
      } else {
        for (const paragraph of page.paragraphs) group.append(dom('p','',paragraph));
      }
      panel.append(group);
    }
  } catch { status.textContent = 'Prévia indisponível para este arquivo.'; }
}

export function bookAttachment(block) {
  const figure = dom('figure','book-attachment-preview');
  const filename = (typeof block.filename === 'string' && block.filename || 'Arquivo').split(/[\\/]/).at(-1);
  const extension = filename.split('.').at(-1).toLowerCase();
  const download = labelButton('Baixar',() => {
    try {
      const link = dom('a');
      const url = URL.createObjectURL(new Blob([decode(block.data)],{type:'application/octet-stream'}));
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),10000);
    } catch { download.textContent = 'Arquivo indisponível'; }
  });
  download.setAttribute('aria-label','Baixar '+filename);
  const caption = dom('figcaption','book-attachment-caption');
  caption.append(dom('span','',filename),download);
  figure.append(caption);
  if (extension === 'pdf') {
    const viewer = dom('book-pdf-preview');
    viewer.data = block.data;
    figure.append(viewer);
  } else if ([images,audioTypes,videoTypes].some(types => Object.hasOwn(types,extension))) {
    const image = Object.hasOwn(images,extension);
    const audio = Object.hasOwn(audioTypes,extension);
    const media = dom(image ? 'img' : audio ? 'audio' : 'video');
    if (image) { media.alt = block.body || filename; media.loading = 'lazy'; }
    else { media.controls = true; media.preload = 'metadata'; media.setAttribute('aria-label',filename); }
    media.src = 'data:'+(images[extension] || audioTypes[extension] || videoTypes[extension])+';base64,'+block.data;
    figure.append(media);
  } else if (textTypes.has(extension)) {
    try {
      figure.append(dom('pre','book-attachment-text',new TextDecoder().decode(decode(block.data))));
    } catch { figure.append(dom('p','meta','Prévia indisponível.')); }
  } else if (officeTypes.has(extension)) {
    const panel = dom('div','book-office-preview');
    panel.append(dom('p','meta','Carregando prévia…'));
    figure.append(panel);
    void renderOffice(panel,block.data,extension);
  }
  return figure;
}
