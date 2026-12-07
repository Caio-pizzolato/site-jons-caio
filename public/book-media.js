import { dom } from './tool-ui.js';
import { iconNode } from './icons.js';

const rasterImage = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
export const validBookImage = value => typeof value === 'string' && rasterImage.test(value);

const colors = ['violet','indigo','teal','rose','amber','blue'];

export function bookCover(book) {
  const cover = dom('span','book-cover');
  cover.setAttribute('aria-hidden','true');
  const signature = [book.title,book.subject].filter(Boolean).join(' ');
  let key = 0;
  for (const character of signature) key = (key*31+character.codePointAt(0)) >>> 0;
  cover.dataset.tone = colors[key % colors.length];
  const face = dom('span','book-cover-face');
  if (validBookImage(book.cover)) {
    const image = dom('img');
    image.src = book.cover;
    image.alt = '';
    image.loading = 'lazy';
    face.classList.add('has-art');
    face.append(image);
  } else {
    const mark = dom('span','book-cover-mark');
    mark.append(iconNode('book-open'));
    const title = dom('span','book-cover-title',book.title || 'Livro sem título');
    face.append(mark,title);
  }
  cover.append(face);
  return cover;
}

export async function resizeBookImage(file,{edge = 1100, max = 235000} = {}) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12000000) {
    throw Error('Escolha uma imagem JPG, PNG ou WebP de até 12 MB.');
  }
  let image;
  try { image = await createImageBitmap(file); }
  catch { throw Error('Não foi possível abrir a imagem selecionada.'); }
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,edge/Math.max(image.width,image.height));
    const ctx = canvas.getContext('2d');
    for (const factor of [1,.8,.6]) {
      canvas.width = Math.max(1,Math.round(image.width*scale*factor));
      canvas.height = Math.max(1,Math.round(image.height*scale*factor));
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for (const quality of [.86,.7,.52]) {
        const value = canvas.toDataURL('image/webp',quality);
        if (value.length <= max && validBookImage(value)) return value;
      }
    }
    throw Error('A imagem é grande demais para este livro.');
  } finally { image.close(); }
}
