const group = document.querySelector('.portrait-flight');
const originals = [...group.querySelectorAll('.portrait')];
let portraits = originals;
let signedIn = false;
let enabled = true;
const played = new Set();
const defaultSound = '/voce-vem-almocar.mp3';
const toggle = document.querySelector('#portrait-toggle');
const preference = 'estudio-rostos-desativados';
const audio = document.querySelector('#portrait-audio');
const stage = document.querySelector('.portrait-stage');
const photo = stage.querySelector('img');
const status = document.querySelector('.portrait-status');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let active;
let flight;

function finish(completed, failed = false) {
  if (!active) return;
  const selected = active;
  active = undefined;
  flight?.cancel();
  stage.hidden = true;
  if (!completed) audio.pause();
  if (failed) {
    status.hidden = false;
    status.textContent = 'Não foi possível tocar o áudio. Clique na foto para tentar novamente.';
  }
  if (completed) played.add(selected.dataset.id || selected.querySelector('img').getAttribute('src'));
  selected.hidden = completed;
  portraits.forEach(button => { button.disabled = false; });
}

group.addEventListener('click', async event => {
    const button = event.target.closest('.portrait');
    if (!button || active) return;
    const start = button.getBoundingClientRect();
    const hadFocus = document.activeElement === button;
    active = button;
    status.hidden = true;
    portraits.forEach(portrait => { portrait.disabled = true; });
    photo.src = button.querySelector('img').src;
    stage.classList.toggle('is-second', button.classList.contains('portrait-second'));
    stage.hidden = false;
    button.hidden = true;
    if (hadFocus) document.querySelector('#conteudo').focus({preventScroll:true});

    if (!reducedMotion.matches) {
      const end = photo.getBoundingClientRect();
      const x = start.x + start.width / 2 - end.x - end.width / 2;
      const y = start.y + start.height / 2 - end.y - end.height / 2;
      flight = photo.animate([
        {transform: 'translate(' + x + 'px,' + y + 'px) rotate(-720deg) scale(' + start.width / end.width + ')'},
        {transform: 'translate(0,0) rotate(0deg) scale(1)'}
      ], {duration:1000,easing:'cubic-bezier(.18,.72,.23,1)'});
    }

    try {
      audio.src = button.dataset.sound || defaultSound;
      await audio.play();
    } catch {
      if (active === button) finish(false, true);
    }
});

audio.addEventListener('ended', () => finish(true));
audio.addEventListener('error', () => finish(false, true));

function setEnabled(value) {
  enabled = value;
  group.hidden = !signedIn || !enabled;
  toggle.setAttribute('aria-pressed', String(enabled));
  if (!enabled) {
    finish(false);
    status.hidden = true;
  }
}

try {
  setEnabled(localStorage.getItem(preference) !== 'true');
} catch {
  setEnabled(true);
}

toggle.addEventListener('click', () => {
  setEnabled(!enabled);
  try { localStorage.setItem(preference, String(!enabled)); }
  catch { /* The current page still honors the setting. */ }
});

export function setPortraits(profiles) {
  finish(false);
  signedIn = Boolean(profiles);
  const generated = (profiles || []).map((profile,index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'portrait profile-portrait' + (index % 2 ? ' portrait-second' : '');
    button.dataset.id = profile.user_id;
    button.style.setProperty('--flight-delay', '-' + ((index + 1) * 8.4 % 22) + 's');
    button.style.setProperty('--still-left', (15 + index * 13 % 65) + '%');
    button.style.setProperty('--still-top', (17 + index * 19 % 54) + '%');
    button.setAttribute('aria-label', 'Tocar áudio de ' + profile.username);
    if (profile.sound) button.dataset.sound = profile.sound;
    const image = document.createElement('img');
    image.alt = '';
    image.src = profile.avatar;
    button.append(image);
    return button;
  });
  portraits = signedIn ? [...originals, ...generated] : originals;
  for (const button of portraits) {
    button.hidden = played.has(button.dataset.id || button.querySelector('img').getAttribute('src'));
  }
  group.replaceChildren(...portraits);
  setEnabled(enabled);
}
