/* =========================================================
   v3.31.2 SFX — procedural UI sounds (Web Audio, no audio files).
   Sound is a layer on top of visuals: nothing is conveyed ONLY by sound.

   Public API:
     Sfx.play(name, opts?)   one of SFX_RECIPES (unknown names are ignored)
                             opts: { pitch: ×frequency, vol: ×volume, now: true = skip the per-gesture arbitration }
     Sfx.cue(cueName)        mini-game cue events (cue: 'whistle' | 'count' | ...) — an alias of play(name, { now: true })
     Sfx.muted / Sfx.volume  settings (0–100), persisted in localStorage 'yam_sfx'
     Sfx.watchWindows(els)   window open / close sounds from the `hidden` attribute (only right after a player gesture)

   Rules: the AudioContext is created lazily on the first player gesture (autoplay policy); without Web Audio
   (Node, old browsers) every call is a silent no-op. Same sound ≤ once per 40 ms, ≤ 6 voices at once.
   Sounds of one gesture are arbitrated: within one event-loop task only the highest-priority one plays
   (a button that opens a window plays `open`, not `click` + `open`). Randomness: own PRNG, never Math.random
   (the smoke test counts Math.random calls).
   ========================================================= */

/* One recipe per sound — tweak the numbers here.
   A recipe is a tone or a list of tones. Tone fields:
     wave   'square' | 'triangle' | 'sine' | 'sawtooth' | 'noise'
     f      [start, end] Hz (exponential sweep over `dur`); noise: the band-pass centre
     at     start offset, ms (for 2-tone sounds)
     dur    ms (≤ 120; confirm / error ≤ 250)
     a d s r  ADSR: attack / decay ms, sustain level 0–1, release ms (inside `dur`)
     vol    0–1 before the master gain
     vib    optional [rate Hz, depth Hz] (whistle)
   prio = which sound wins when one gesture asks for several. */
const SFX_RECIPES = {
  click:   { prio: 1, tones: [{ wave: 'square',   f: [1700, 1100], dur: 22,  a: 1, d: 14, s: 0,   r: 6,   vol: 0.30 }] },
  toggle:  { prio: 2, tones: [{ wave: 'square',   f: [900, 1350],  dur: 40,  a: 1, d: 25, s: 0.2, r: 12,  vol: 0.26 }] },
  tab:     { prio: 2, tones: [{ wave: 'triangle', f: [620, 640],   dur: 35,  a: 1, d: 20, s: 0.3, r: 12,  vol: 0.45 },
                              { wave: 'triangle', f: [930, 950],   dur: 40,  a: 1, d: 25, s: 0.2, r: 12,  vol: 0.40, at: 28 }] },
  open:    { prio: 3, tones: [{ wave: 'triangle', f: [420, 880],   dur: 90,  a: 4, d: 50, s: 0.4, r: 30,  vol: 0.50 }] },
  close:   { prio: 3, tones: [{ wave: 'triangle', f: [820, 380],   dur: 90,  a: 2, d: 50, s: 0.3, r: 30,  vol: 0.50 }] },
  confirm: { prio: 5, tones: [{ wave: 'square',   f: [660, 660],   dur: 70,  a: 2, d: 30, s: 0.5, r: 25,  vol: 0.22 },
                              { wave: 'square',   f: [990, 990],   dur: 120, a: 2, d: 50, s: 0.4, r: 60,  vol: 0.22, at: 75 }] },
  cancel:  { prio: 5, tones: [{ wave: 'square',   f: [520, 300],   dur: 100, a: 2, d: 60, s: 0.3, r: 30,  vol: 0.20 }] },
  error:   { prio: 6, tones: [{ wave: 'triangle', f: [880, 870],   dur: 240, a: 2, d: 80, s: 0.35, r: 150, vol: 0.55 },
                              { wave: 'sine',     f: [1320, 1310], dur: 200, a: 2, d: 60, s: 0.2, r: 130, vol: 0.25 }] },
  pickup:  { prio: 4, tones: [{ wave: 'sine',     f: [320, 640],   dur: 60,  a: 3, d: 35, s: 0.3, r: 20,  vol: 0.55 }] },
  drop:    { prio: 4, tones: [{ wave: 'noise',    f: [700, 300],   dur: 70,  a: 1, d: 40, s: 0,   r: 25,  vol: 0.60 },
                              { wave: 'sine',     f: [240, 110],   dur: 80,  a: 1, d: 50, s: 0.2, r: 25,  vol: 0.60 }] },
  // reserved for mini-game cues (design-minigry §7): implemented, not wired to anything yet
  whistle: { prio: 4, tones: [{ wave: 'sine',     f: [2500, 2450], dur: 240, a: 8, d: 40, s: 0.7, r: 60,  vol: 0.30, vib: [32, 140] }] },
  count:   { prio: 4, tones: [{ wave: 'square',   f: [880, 880],   dur: 80,  a: 2, d: 30, s: 0.5, r: 30,  vol: 0.20 }] },
};

const SFX_CFG = {
  MAX_GAIN: 0.22,       // master gain at volume 100 (still quiet)
  LOWPASS: 4200,        // Hz, takes the edge off square waves
  JITTER: 0.03,         // ±3 % pitch per play
  THROTTLE_MS: 40,      // the same sound at most once per 40 ms
  MAX_VOICES: 6,
  GESTURE_MS: 400,      // a window that opens / closes this soon after a player gesture gets open / close
  DEFAULTS: { muted: false, volume: 60 },
  KEY: 'yam_sfx',
};

const Sfx = (() => {
  const G = typeof globalThis !== 'undefined' ? globalThis : {};
  const AC = G.AudioContext || G.webkitAudioContext || null;
  const now = () => (G.performance?.now ? G.performance.now() : Date.now());
  let ctx = null, master = null, noiseBuf = null;
  let voices = [];                 // end times (ctx seconds) of the tones still playing
  const last = {};                 // name → performance.now() of the last play
  const played = [];               // the last 32 sounds actually rendered (DEBUG / smoke test)
  let pending = null, lastGesture = -1e9;
  let seed = 0x9e3779b9;           // xorshift32 for the pitch jitter (never Math.random)
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

  /* settings: lazy migration (missing fields → defaults) */
  const settings = { ...SFX_CFG.DEFAULTS };
  try {
    const raw = G.localStorage?.getItem(SFX_CFG.KEY);
    const s = raw ? JSON.parse(raw) : {};
    if (typeof s.muted === 'boolean') settings.muted = s.muted;
    if (Number.isFinite(s.volume)) settings.volume = Math.max(0, Math.min(100, Math.round(s.volume)));
  } catch (e) {}
  const save = () => { try { G.localStorage?.setItem(SFX_CFG.KEY, JSON.stringify(settings)); } catch (e) {} };
  const listeners = [];
  const changed = () => { save(); applyGain(); for (const f of listeners) { try { f(settings); } catch (e) {} } };

  const targetGain = () => settings.muted ? 0 : Math.pow(settings.volume / 100, 2) * SFX_CFG.MAX_GAIN;
  function applyGain() {
    if (!master) return;
    try { const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(targetGain(), t, 0.015); } catch (e) {}
  }

  /** Creates / resumes the AudioContext. Only called from a player gesture. */
  function ensure() {
    if (!AC || settings.muted) return null;
    try {
      if (!ctx) {
        ctx = new AC();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = SFX_CFG.LOWPASS; lp.Q.value = 0.5;
        master = ctx.createGain(); master.gain.value = targetGain();
        master.connect(lp); lp.connect(ctx.destination);
        const n = Math.floor(ctx.sampleRate * 0.25);
        noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { ctx = null; master = null; }
    return ctx;
  }

  function tone(t, start, pitch, volMul) {
    const dur = t.dur / 1000, a = t.a / 1000, d = t.d / 1000, r = t.r / 1000;
    const peak = (t.vol ?? 0.5) * volMul, sus = peak * (t.s ?? 0);
    const env = ctx.createGain();
    const g = env.gain;
    g.setValueAtTime(0.0001, start);
    g.linearRampToValueAtTime(peak, start + a);
    g.linearRampToValueAtTime(Math.max(sus, 0.0001), start + a + d);
    g.setValueAtTime(Math.max(sus, 0.0001), Math.max(start + a + d, start + dur - r));
    g.linearRampToValueAtTime(0.0001, start + dur);
    let src, freqParam;
    const f0 = t.f[0] * pitch, f1 = t.f[1] * pitch;
    if (t.wave === 'noise') {
      src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
      freqParam = bp.frequency; src.connect(bp); bp.connect(env);
    } else {
      src = ctx.createOscillator(); src.type = t.wave;
      freqParam = src.frequency; src.connect(env);
      if (t.vib) {
        const lfo = ctx.createOscillator(), lg = ctx.createGain();
        lfo.frequency.value = t.vib[0]; lg.gain.value = t.vib[1];
        lfo.connect(lg); lg.connect(src.frequency);
        lfo.start(start); lfo.stop(start + dur + 0.02);
      }
    }
    freqParam.setValueAtTime(f0, start);
    if (f1 !== f0) freqParam.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    env.connect(master);
    src.start(start); src.stop(start + dur + 0.02);
    voices.push(start + dur);
  }

  function render(name, opts) {
    const rec = SFX_RECIPES[name];
    if (!rec || !ensure() || !master || ctx.state === 'closed') return;
    const t0 = now();
    if (t0 - (last[name] ?? -1e9) < SFX_CFG.THROTTLE_MS) return;
    const ct = ctx.currentTime;
    voices = voices.filter(e => e > ct);
    if (voices.length + rec.tones.length > SFX_CFG.MAX_VOICES) return;
    last[name] = t0;
    played.push(name); if (played.length > 32) played.shift();
    const pitch = (opts?.pitch ?? 1) * (1 + (rnd() * 2 - 1) * SFX_CFG.JITTER), vol = opts?.vol ?? 1;
    try { for (const t of rec.tones) tone(t, ct + 0.005 + (t.at || 0) / 1000, pitch, vol); } catch (e) {}
  }

  const api = {
    get available() { return !!AC; },
    get muted() { return settings.muted; },
    set muted(v) { settings.muted = !!v; if (!v) ensure(); changed(); },
    get volume() { return settings.volume; },
    set volume(v) { settings.volume = Math.max(0, Math.min(100, Math.round(+v || 0))); changed(); },
    get names() { return Object.keys(SFX_RECIPES); },
    get played() { return played; },
    get state() { return ctx ? ctx.state : 'none'; },
    onChange(f) { listeners.push(f); },
    /** One gesture → one sound: requests within the same task are merged, the highest prio wins. */
    play(name, opts) {
      try {
        const rec = SFX_RECIPES[name];
        if (!rec || !AC || settings.muted) return;
        if (opts?.now) { render(name, opts); return; }
        if (pending) { if (rec.prio > SFX_RECIPES[pending.name].prio) { pending.name = name; pending.opts = opts; } return; }
        pending = { name, opts };
        setTimeout(api.flush, 0);   // fallback; normally flushed at the end of the event's dispatch (see wiring)
      } catch (e) {}
    },
    /** Plays the merged sound of the current gesture now. */
    flush() { const p = pending; pending = null; if (p) render(p.name, p.opts); },
    cue(cueName, opts) { api.play(cueName, { ...opts, now: true }); },
    /** Marks a player gesture (pointer / key) and unlocks audio. */
    gesture() { lastGesture = now(); ensure(); },
    get recentGesture() { return now() - lastGesture < SFX_CFG.GESTURE_MS; },
    /** Window open / close from the `hidden` attribute, only right after a player gesture (no sounds for automatic events). */
    watchWindows(els) {
      if (!G.MutationObserver) return;
      try {
        const mo = new MutationObserver(list => {
          if (!api.recentGesture) return;
          for (const m of list) {
            const was = m.oldValue !== null, is = m.target.hidden;
            if (was && !is) api.play('open'); else if (!was && is) api.play('close');
          }
        });
        for (const el of els) if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
      } catch (e) {}
    },
  };
  return api;
})();

/* Delegated wiring: one capture listener on document maps the element to a sound.
   Override per element with data-sfx="confirm|cancel|tab|toggle|close|none|…" (on the element or an ancestor). */
const SFX_RULES = [
  ['[role="tab"], .nb-tab, .pinfo-tab, [data-dtab], [data-view], [data-goto]', 'tab'],
  ['input[type="checkbox"], input[type="radio"], [aria-pressed], .r-row, .pl[data-pid], [role="option"]', 'toggle'],
  ['.btn.go', 'confirm'],
  ['button, [role="button"], a[href], .btn, summary', 'click'],
];
(() => {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  const isDisabled = el => el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('disabled');
  const soundFor = target => {
    const el = target?.closest?.('[data-sfx], ' + SFX_RULES.map(r => r[0]).join(', '));
    if (!el) return null;
    const ctl = el.closest('button, [role="button"], input, a, .btn') || el;
    if (isDisabled(ctl)) return 'error';
    const tagged = el.closest('[data-sfx]');
    if (tagged && (tagged === el || tagged.contains(el))) return tagged.dataset.sfx === 'none' ? null : tagged.dataset.sfx;
    for (const [sel, name] of SFX_RULES) if (el.matches(sel)) return name;
    return null;
  };
  // window capture, registered before the UI's own handlers (this file loads first): the Escape manager stops Esc there
  const gesture = () => Sfx.gesture();
  for (const t of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(t, gesture, { capture: true, passive: true });
  // end of dispatch (window, bubble): every handler and its MutationObserver microtasks have run → play the gesture's winner.
  // Esc is stopped at window capture by the Escape manager, so keyup flushes it; the setTimeout fallback covers the rest.
  const flush = () => queueMicrotask(Sfx.flush);
  for (const t of ['click', 'pointerdown', 'keydown', 'keyup', 'drop', 'dragstart']) window.addEventListener(t, flush);
  // disabled controls never fire click → the error sound comes from pointerdown
  document.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const el = e.target?.closest?.('button, input, [aria-disabled="true"], .btn');
    if (el && isDisabled(el)) Sfx.play('error');
  }, true);
  // click also covers Enter / Space on focused buttons, links and inputs
  document.addEventListener('click', e => {
    Sfx.gesture();
    const s = soundFor(e.target);
    if (s && s !== 'error') Sfx.play(s);
  }, true);
  // keyboard activation of non-native controls (roster rows, cards with tabindex): same sound as a click
  document.addEventListener('keydown', e => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
    const t = e.target;
    if (!t?.closest || t.closest('button, a[href], input, select, textarea, summary')) return;
    const s = soundFor(t);
    if (s) Sfx.play(s);
  }, true);
  // native drag & drop (lineup, roster): pickup on drag start, drop when a target accepted it (bubble phase: after its handler)
  document.addEventListener('dragstart', e => { if (e.target?.closest?.('[draggable="true"], .r-row, .pl[data-pid]')) Sfx.play('pickup'); }, true);
  document.addEventListener('drop', e => { if (e.defaultPrevented) Sfx.play('drop'); });
})();
