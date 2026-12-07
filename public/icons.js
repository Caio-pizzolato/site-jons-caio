import { paths } from './editor-assets/icon-paths.js';

const aliases = {
  home:'house',check:'square-check',calendar:'calendar-days',code:'code-xml',
  game:'gamepad-2',chat:'message-circle',photo:'image',down:'arrow-down'
};

export function icon(name) {
  const key = Object.hasOwn(aliases,name) ? aliases[name] : name;
  const body = Object.hasOwn(paths,key) ? paths[key] : paths.file;
  return '<svg class="site-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+body+'</svg>';
}

export function iconNode(name) {
  const node = document.createElement('template');
  node.innerHTML = icon(name);
  return node.content.firstElementChild;
}
