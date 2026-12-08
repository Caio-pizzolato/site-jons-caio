const group = document.querySelector('.portrait-flight');
let portraits = new Map();
let enabled = true;
let onOverview = false;
const played = new Set();
const defaultSound = '/voce-vem-almocar.mp3';
const toggle = document.querySelector('#portrait-toggle');
const preference = 'estudio-rostos-desativados';
const audio = document.querySelector('#portrait-audio');
const stage = document.querySelector('.portrait-stage');
const photo = stage.querySelector('img');
const name = stage.querySelector('[data-portrait-name]');
const nowPlaying = document.querySelector('#portrait-now-playing');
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
  nowPlaying.textContent = '';
  if (!completed) audio.pause();
  if (failed) {
    status.hidden = false;
    status.textContent = 'Não foi possível tocar o áudio. Clique na foto para tentar novamente.';
  }
  if (completed) played.add(selected.dataset.id);
  selected.hidden = completed;
  portraits.forEach(({button}) => { button.disabled = false; });
}

group.addEventListener('click', async event => {
    const button = event.target.closest('.portrait');
    if (!button || active) return;
    const start = button.getBoundingClientRect();
    const hadFocus = document.activeElement === button;
    active = button;
    status.hidden = true;
    portraits.forEach(({button}) => { button.disabled = true; });
    photo.src = button.querySelector('img').src;
    name.textContent = button.dataset.username;
    nowPlaying.textContent = 'Tocando áudio de '+button.dataset.username;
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
  group.hidden = portraits.size === 0 || !enabled || !onOverview;
  toggle.setAttribute('aria-pressed', String(enabled));
  if (!enabled || !onOverview) {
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

export function setPortraitPage(visible) {
  onOverview = visible;
  setEnabled(enabled);
}

export function setPortraits(profiles) {
  const next = new Map();
  for (const [index,profile] of (profiles || []).entries()) {
    const previous = portraits.get(profile.user_id);
    if (previous?.avatar === profile.avatar) {
      previous.button.dataset.sound = profile.sound || '';
      previous.button.dataset.username = profile.username;
      previous.button.setAttribute('aria-label','Tocar áudio de '+profile.username);
      next.set(profile.user_id,previous);
      continue;
    }
    if (!profile.avatar || played.has(profile.user_id)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'portrait profile-portrait' + (index % 2 ? ' portrait-second' : '');
    button.dataset.id = profile.user_id;
    button.dataset.sound = profile.sound || '';
    button.dataset.username = profile.username;
    button.style.setProperty('--flight-delay', '-' + ((index + 1) * 8.4 % 22) + 's');
    button.style.setProperty('--still-left', (15 + index * 13 % 65) + '%');
    button.style.setProperty('--still-top', (17 + index * 19 % 54) + '%');
    button.setAttribute('aria-label', 'Tocar áudio de ' + profile.username);
    const image = document.createElement('img');
    image.alt = '';
    button.hidden = true;
    image.addEventListener('load', () => {
      if (image.naturalWidth > 0 && !played.has(profile.user_id)) button.hidden = false;
    }, {once:true});
    image.src = profile.avatar;
    button.append(image);
    next.set(profile.user_id,{button, avatar:profile.avatar});
  }

  for (const [id,{button}] of portraits) {
    if (next.get(id)?.button !== button) {
      if (active === button) finish(false);
      button.remove();
    }
  }
  portraits = next;
  for (const {button} of portraits.values()) {
    button.disabled = Boolean(active);
    if (!button.isConnected) group.append(button);
  }
  setEnabled(enabled);
}
