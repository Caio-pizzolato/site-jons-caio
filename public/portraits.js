const group = document.querySelector('.portrait-flight');
const portraits = [...group.querySelectorAll('.portrait')];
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
  selected.hidden = completed;
  portraits.forEach(button => { button.disabled = false; });
}

for (const button of portraits) {
  button.addEventListener('click', async () => {
    if (active) return;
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
      audio.currentTime = 0;
      await audio.play();
    } catch {
      finish(false, true);
    }
  });
}

audio.addEventListener('ended', () => finish(true));
audio.addEventListener('error', () => finish(false, true));

function setEnabled(enabled) {
  group.hidden = !enabled;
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
  const enabled = group.hidden;
  setEnabled(enabled);
  try { localStorage.setItem(preference, String(!enabled)); }
  catch { /* The current page still honors the setting. */ }
});
