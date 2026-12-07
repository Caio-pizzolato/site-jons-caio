import { checked } from './tool-ui.js';

const focusLength = 25*60;
const breakLength = 5*60;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function startStudyClock(client,userId) {
  const clockKey = 'estudio-focus-'+userId;
  const pendingPrefix = 'estudio-focus-sync-'+userId+'-';
  const pending = new Set();
  const listeners = new Set();
  let focus = true, remaining = focusLength, endsAt = null, sessionId = null;
  let sending, lastAttempt = 0, closed = false;
  try {
    const state = JSON.parse(sessionStorage.getItem(clockKey));
    if (state && typeof state.focus === 'boolean' && Number.isFinite(state.remaining)) {
      focus = state.focus;
      remaining = Math.max(0,Math.min(focus ? focusLength : breakLength,Math.ceil(state.remaining)));
      endsAt = Number.isFinite(state.endsAt) ? state.endsAt : null;
      sessionId = uuid.test(state.sessionId || '') ? state.sessionId : null;
    }
  } catch { /* The timer can run without session storage. */ }

  function save() {
    try { sessionStorage.setItem(clockKey,JSON.stringify({focus,remaining,endsAt,sessionId})); }
    catch { /* The timer remains usable when storage is unavailable. */ }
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

  function tick() {
    let completed = null;
    if (endsAt !== null) {
      remaining = Math.max(0,Math.ceil((endsAt-Date.now())/1000));
      if (!remaining) {
        endsAt = null;
        completed = focus ? 'focus' : 'break';
        if (focus) enqueue(sessionId || crypto.randomUUID());
        sessionId = null;
        save();
        if (focus) void flush().catch(() => {});
      }
    }
    const state = {focus,remaining,running:endsAt !== null,completed};
    for (const listener of listeners) listener(state);
    return state;
  }

  function reset() {
    endsAt = null;
    remaining = focus ? focusLength : breakLength;
    sessionId = null;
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
    toggle() {
      tick();
      if (endsAt !== null) endsAt = null;
      else {
        if (!remaining) remaining = focus ? focusLength : breakLength;
        if (focus && !sessionId) sessionId = crypto.randomUUID();
        endsAt = Date.now()+remaining*1000;
      }
      save();
      tick();
    },
    reset,
    swap() { focus = !focus; reset(); },
    flush,
    close() { closed = true; clearInterval(interval); listeners.clear(); }
  };
}
