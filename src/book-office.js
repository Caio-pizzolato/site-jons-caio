import { unzipSync } from 'fflate';

const contents = {
  docx:/^word\/document\.xml$/,
  pptx:/^ppt\/slides\/slide\d+\.xml$/,
  xlsx:/^xl\/(?:sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/
};
const all = (node,name) => [...node.getElementsByTagNameNS('*',name)];
const words = node => all(node,'t').map(item => item.textContent).join('');

export function officePreview(bytes,format) {
  const decoder = new TextDecoder();
  const parser = new DOMParser();
  let size = 0;
  let entries = 0;
  let limited = false;
  const archive = unzipSync(bytes,{
    filter(file) {
      if (!contents[format].test(file.name)) return false;
      if (++entries > 40 || file.originalSize > 1_000_000 || size+file.originalSize > 3_000_000) {
        limited = true;
        return false;
      }
      size += file.originalSize;
      return true;
    }
  });
  const parse = name => {
    const xml = decoder.decode(archive[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('XML indisponível');
    const result = parser.parseFromString(xml,'application/xml');
    if (result.querySelector('parsererror')) throw Error('XML inválido');
    return result;
  };
  const pages = [];
  const files = Object.keys(archive).filter(name => !name.endsWith('sharedStrings.xml'))
    .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const shared = archive['xl/sharedStrings.xml'] ? all(parse('xl/sharedStrings.xml'),'si').map(words) : [];
  for (const [index,name] of files.entries()) {
    const xml = parse(name);
    if (format === 'xlsx') {
      const rows = all(xml,'row');
      limited ||= rows.length > 60;
      pages.push({label:'Planilha '+(index+1),rows:rows.slice(0,60).map(row => {
        const cells = all(row,'c');
        limited ||= cells.length > 24;
        return cells.slice(0,24).map(cell => {
          const value = all(cell,'v')[0]?.textContent || '';
          const kind = cell.getAttribute('t');
          const position = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0] || '';
          return {position,value:kind === 's' ? shared[Number(value)] || '' : kind === 'inlineStr' ? words(cell) : value};
        });
      })});
    } else {
      const paragraphs = all(xml,'p').map(words).filter(Boolean);
      limited ||= paragraphs.length > 160;
      pages.push({label:format === 'pptx' ? 'Slide '+(index+1) : '',paragraphs:paragraphs.slice(0,160)});
    }
  }
  return {pages,limited};
}
