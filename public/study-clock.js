import { checked } from './tool-ui.js';

const defaults = [{name:'Foco',kind:'focus',minutes:25},{name:'Pausa',kind:'break',minutes:5}];
export const focusSounds = {soft:'Sinos suaves',bright:'Toque brilhante',warm:'Acorde calmo',off:'Sem som'};
const melodies = {soft:[660,880,990],bright:[880,1175,880,1320],warm:[392,494,587]};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function startStudyClock(client,userId) {
  const clockKey = 'estudio-focus-'+userId;
  const pendingPrefix = 'estudio-focus-sync-'+userId+'-';
  const pending = new Set();
  const listeners = new Set();
  const settingsKey = clockKey+'-settings';
  let stages = defaults, sound = 'soft', autoAdvance = true;
  let index = 0, remaining = 25*60, endsAt = null, sessionId = null, finished = false, audio;
  let sending, lastAttempt = 0, closed = false;
  const stage = () => stages[index];
  const duration = () => stage().minutes*60;
  const signature = () => JSON.stringify(stages);
  try {
    const settings = JSON.parse(localStorage.getItem(settingsKey));
    if (Array.isArray(settings?.stages) && settings.stages.length && settings.stages.every(validStage)) stages = settings.stages;
    if (Object.hasOwn(focusSounds,settings?.sound)) sound = settings.sound;
    autoAdvance = settings?.autoAdvance !== false;
  } catch {}
  remaining = duration();
  try {
    const state = JSON.parse(sessionStorage.getItem(clockKey));
    const legacy = state && !state.plan && stages === defaults && typeof state.focus === 'boolean';
    if ((legacy || state?.plan === signature()) && Number.isFinite(state.remaining)) {
      index = legacy ? Number(!state.focus) : Math.min(stages.length-1,Math.max(0,Number.isInteger(state.index) ? state.index : 0));
      remaining = Math.max(0,Math.min(duration(),Math.ceil(state.remaining)));
      endsAt = Number.isFinite(state.endsAt) ? state.endsAt : null;
      sessionId = uuid.test(state.sessionId || '') ? state.sessionId : null;
      finished = state.finished === true;
    }
  } catch {}

  function validStage(entry) {
    return typeof entry?.name === 'string' && entry.name.length <= 45 && ['focus','break'].includes(entry.kind)
      && Number.isInteger(entry.minutes) && entry.minutes >= 1 && entry.minutes <= 180;
  }
  function save() {
    try { sessionStorage.setItem(clockKey,JSON.stringify({plan:signature(),index,remaining,endsAt,sessionId,finished})); }
    catch {}
  }
  function unlockAudio() {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      void audio.resume().catch(() => {});
    } catch {}
  }
  function playSound(choice) {
    if (!audio || !Object.hasOwn(melodies,choice)) return;
    const start = audio.currentTime + .025;
    melodies[choice].forEach((frequency,note) => {
      const when = start+note*.19;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.001,when);
      gain.gain.exponentialRampToValueAtTime(.14,when+.035);
      gain.gain.exponentialRampToValueAtTime(.001,when+.37);
      tone.connect(gain).connect(audio.destination);
      tone.start(when);
      tone.stop(when+.38);
    });
  }
  function enqueue(id) {
    pending.add(id);
    try { localStorage.setItem(pendingPrefix+id,'1'); }
    catch { /* Keep the session queued for this tab. */ }
  }
  function pendingIds() {
    const ids = new Set(pending);
    try {
      for (let i=0;i<localStorage.length;i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(pendingPrefix)) continue;
        const id = key.slice(pendingPrefix.length);
        if (uuid.test(id)) ids.add(id);
      }
    } catch { /* Use sessions already held in memory. */ }
    return [...ids].slice(0,40);
  }

  function flush() {
    if (closed) return Promise.resolve();
    if (sending) return sending;
    const ids = pendingIds();
    lastAttempt = Date.now();
    if (!ids.length) return Promise.resolve();
    sending = client.rpc('record_study_focus',{focus_ids:ids}).then(checked).then(() => {
      for (const id of ids) {
        pending.delete(id);
        try { localStorage.removeItem(pendingPrefix+id); }
        catch { /* Retrying a recorded ID is harmless. */ }
      }
    }).finally(() => { sending = undefined; });
    return sending;
  }

  function begin(deadline = Date.now()) {
    if (stage().kind === 'focus' && !sessionId) sessionId = crypto.randomUUID();
    endsAt = deadline+remaining*1000;
  }
  function tick() {
    let completed = null;
    while (endsAt !== null && endsAt <= Date.now()) {
      const deadline = endsAt;
      completed = stage().name;
      if (stage().kind === 'focus') enqueue(sessionId || crypto.randomUUID());
      endsAt = null;
      remaining = 0;
      sessionId = null;
      finished = index === stages.length-1;
      if (!finished) {
        index++;
        remaining = duration();
        if (autoAdvance) begin(deadline);
      }
      save();
    }
    if (completed) {
      playSound(sound);
      void flush().catch(() => {});
    }
    if (endsAt !== null) remaining = Math.max(0,Math.ceil((endsAt-Date.now())/1000));
    const state = {index,stage:stage(),stages,remaining,running:endsAt !== null,completed,finished};
    for (const listener of listeners) listener(state);
    return state;
  }
  function reset() {
    endsAt = null;
    remaining = duration();
    sessionId = null;
    finished = false;
    save();
    tick();
  }
  const interval = setInterval(() => {
    tick();
    if (Date.now()-lastAttempt > 15000) void flush().catch(() => {});
  },250);
  tick();
  void flush().catch(() => {});
  return {
    subscribe(listener) {
      listeners.add(listener);
      tick();
      return () => listeners.delete(listener);
    },
    settings:() => ({stages:stages.map(entry=>({...entry})),sound,autoAdvance}),
    configure(next) {
      if (!next.stages.length || next.stages.length > 16 || !next.stages.every(validStage) || !Object.hasOwn(focusSounds,next.sound)) {
        throw Error('Use entre 1 e 16 etapas, de 1 a 180 minutos cada.');
      }
      const replacePlan = JSON.stringify(next.stages) !== signature();
      ({stages,sound,autoAdvance} = next);
      try { localStorage.setItem(settingsKey,JSON.stringify(next)); } catch {}
      if (replacePlan) { index = 0; reset(); }
    },
    preview(choice) { unlockAudio(); playSound(choice); },
    toggle() {
      unlockAudio();
      tick();
      if (endsAt !== null) endsAt = null;
      else {
        if (finished) { index = 0; remaining = duration(); finished = false; }
        begin();
      }
      save();
      tick();
    },
    reset,
    next() { if (index < stages.length-1) { index++; reset(); } },
    flush,
    close() {
      closed = true;
      clearInterval(interval);
      listeners.clear();
      if (audio) void audio.close().catch(() => {});
    }
  };
}
