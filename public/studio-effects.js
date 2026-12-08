const pointerEffects = matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)');
const surfaces = '#view .hero, #view .card, #view .library-shelf, .chat-room-header, .code-workspace-bar, .book-editor-top';
let target, frame, clientX, clientY;

function clear() {
  target?.classList.remove('studio-under-pointer');
  target = undefined;
}

document.addEventListener('pointermove',event => {
  if (!pointerEffects.matches || event.pointerType !== 'mouse') return;
  const next = event.target instanceof Element ? event.target.closest(surfaces) : null;
  if (target !== next) {
    clear();
    target = next;
  }
  if (!target) return;
  ({clientX,clientY} = event);
  if (frame !== undefined) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    if (!target?.isConnected) { clear(); return; }
    const box = target.getBoundingClientRect();
    target.style.setProperty('--studio-x',Math.round(clientX-box.left)+'px');
    target.style.setProperty('--studio-y',Math.round(clientY-box.top)+'px');
    target.classList.add('studio-under-pointer');
  });
},{passive:true});

document.documentElement.addEventListener('pointerleave',clear);
window.addEventListener('blur',clear);
pointerEffects.addEventListener('change',clear);
