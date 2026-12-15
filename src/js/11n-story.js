/* =========================================================
   v3.30 INHERITANCE — the story start (UI).
   StoryFlow drives state.intro.step: NEW_COACH.EXE → Cutscene('intro') → FatherNotebook → DistrictMap → the Dashboard
   (phase 'wait', [ TO SATURDAY ]) → the trial-day draft. Every view is its own layer just under the boot screen
   (z-index --z-boot − 1) and is known to the Escape manager (only the cutscene and the read-only notebook react to Esc).
   No Math.random anywhere here: the random coach name and every roll are seeded.
   ========================================================= */
const storyReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Loads an <img>; a missing / broken file adds `no-art` to the view (each screen has a CSS fallback).
   v3.34: alt = the base picture of the place, tried once when a picked file fails (then the CSS fallback);
   shown(src) = called once with the file really shown (null = none) — the art pick journal. */
function storyArt(img, src, view, alt = null, shown = null) {
  let done = false;
  const ok = () => { view.classList.remove('no-art'); if (!done) { done = true; shown?.(img.getAttribute('src')); } };
  const fail = () => {
    if (alt && img.getAttribute('src') !== alt) { img.src = alt; return; }
    view.classList.add('no-art'); if (!done) { done = true; shown?.(null); }
  };
  view.classList.remove('no-art');
  img.onerror = fail;
  img.onload = ok;
  if (img.getAttribute('src') !== src) img.src = src;
  else if (img.complete) (img.naturalWidth ? ok : fail)();
}

/* ---------- NEW_COACH.EXE ---------- */
class CoachSetup {
  constructor(story) {
    this.story = story;
    this.view = document.getElementById('nc-view');
    this.first = document.getElementById('nc-first'); this.last = document.getElementById('nc-last');
    this.btn = document.getElementById('nc-start');
    this.rolls = 0;
    for (const el of [this.first, this.last]) {
      el.addEventListener('input', () => this.sync());
      el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.start(); } });
    }
    document.getElementById('nc-random').addEventListener('click', () => this.random());
    this.btn.addEventListener('click', () => this.start());
  }
  get isOpen() { return !this.view.hidden; }
  get mode() { return this.view.querySelector('input[name="nc-mode"]:checked')?.value || 'newbie'; }
  open() { this.view.hidden = false; this.sync(); this.first.focus(); }
  close() { this.view.hidden = true; }
  sync() {
    const ok = !!(this.first.value.trim() && this.last.value.trim());
    this.btn.disabled = !ok;
    this.btn.innerHTML = L.t('nc.start');
    document.getElementById('nc-status').textContent = L.t(ok ? 'nc.ready' : 'nc.need', { c: L.team(CLUB_NAME) });
  }
  /** Seeded by the world + a click counter: the same world offers the same names, Math.random is never touched. */
  random() {
    const r = seeded('coach#' + GameState.worldSeedOf(this.story.ui.state.globalPlayers || []) + '#' + this.rolls++);
    this.first.value = L.name(COACH_FIRST[Math.floor(r() * COACH_FIRST.length)]);
    this.last.value = L.name(LAST[Math.floor(r() * LAST.length)]);
    this.sync();
  }
  start() {
    if (this.btn.disabled) return;
    if (!this.story.ui.state.setCoach(this.first.value, this.last.value, this.mode)) return;
    this.close();
    this.story.ui.renderCoach(); this.story.ui.renderReadme();
    this.story.resume();
  }
}

/* ---------- CUTSCENE PLAYER: CUTSCENES rows → full-canvas frames, slow pan, typed lines ---------- */
class Cutscene {
  constructor(story) {
    this.story = story;
    this.view = document.getElementById('cs-view');
    this.art = document.getElementById('cs-art'); this.img = document.getElementById('cs-img');
    this.box = document.getElementById('cs-text');
    this.typer = new Typer(this.box);
    this.view.addEventListener('click', e => { if (e.target.closest('#cs-skip')) return; this.next(); });
    document.getElementById('cs-skip').addEventListener('click', e => { e.stopPropagation(); this.skip(); });
    document.addEventListener('keydown', e => {   // capture: Space / Enter belong to the cutscene while it plays
      if (!this.isOpen || (e.key !== ' ' && e.key !== 'Enter')) return;
      e.preventDefault(); e.stopImmediatePropagation(); this.next();
    }, true);
  }
  get isOpen() { return !this.view.hidden; }
  /** id = a CUTSCENES row (text = I18N keys) or (v3.32) a scene object { frames: [{ img, pan, text: [ready lines] }] } from a story rule. */
  play(id, onDone) {
    this.raw = typeof id === 'object' && !!id;
    this.scene = this.raw ? id : CUTSCENES[id]; this.id = this.raw ? null : id; this.fi = 0; this.li = 0; this.onDone = onDone;
    if (!this.scene || !this.scene.frames?.length) { onDone?.(); return; }
    this.view.hidden = false;
    this.frame();
  }
  frame() {
    const f = this.scene.frames[this.fi];
    this.art.className = 'cs-art';
    void this.art.offsetWidth;   // restart the pan
    this.art.className = 'cs-art pan-' + (storyReduced() ? 'none' : f.pan || 'in');
    this.art.style.setProperty('--cs-pan', CUTSCENE.PAN_MS + 'ms');
    const fi = this.fi, onFrame = this.scene.onFrame;
    storyArt(this.img, f.img, this.view, f.alt || null, onFrame ? src => { if (src) onFrame(fi, src); } : null);   // v3.34
    this.view.dataset.frame = this.fi + 1;
    this.box.innerHTML = '';
    this.line();
  }
  line() {
    const p = document.createElement('p');
    p.className = 'cs-line';
    this.box.appendChild(p);
    const t = this.scene.frames[this.fi].text[this.li] ?? '';
    this.typer.type(this.raw ? t : L.t(t), p);
  }
  /** Click / Space / Enter: finish the line first, then the next line, then the next frame. */
  next() {
    if (!this.isOpen) return;
    if (this.typer.finish()) return;
    const f = this.scene.frames[this.fi];
    if (this.li + 1 < f.text.length) { this.li++; this.line(); return; }
    if (this.fi + 1 < this.scene.frames.length) { this.fi++; this.li = 0; this.frame(); return; }
    this.end();
  }
  skip() { this.end(); }
  end() {
    if (!this.isOpen) return;
    this.typer.finish();
    this.view.hidden = true;
    const done = this.onDone; this.onDone = null;
    done?.();
  }
}

/* ---------- THE FATHER'S NOTEBOOK (the manifesto; later read-only from the Notebook) ---------- */
class FatherNotebook {
  constructor(story) {
    this.story = story;
    this.view = document.getElementById('fn-view');
    this.img = document.getElementById('fn-img');
    this.btn = document.getElementById('fn-close');
    this.btn.addEventListener('click', e => { e.stopPropagation(); this.close(); });
    this.view.addEventListener('click', () => this.revealAll());
    const box = (el, r) => Object.assign(document.getElementById(el).style, { left: r.x + '%', top: r.y + '%', width: r.w + '%', height: r.h + '%' });
    box('fn-left', FATHER_NOTEBOOK.LEFT); box('fn-right', FATHER_NOTEBOOK.RIGHT);
    document.getElementById('fn-art').style.setProperty('--fn-line', FATHER_NOTEBOOK.LINE);
  }
  get isOpen() { return !this.view.hidden; }
  /** intro: lines appear one by one, [ CLOSE THE NOTEBOOK ] goes on to the map. readOnly: everything at once, Esc closes. */
  open({ readOnly = false, onDone = null } = {}) {
    this.readOnly = readOnly; this.onDone = onDone;
    storyArt(this.img, FATHER_NOTEBOOK.IMG, this.view);
    const R = FATHER_NOTEBOOK.RULES, li = (k, i) => `<li class="fn-line" data-n="${i + 1}">${esc(L.t(k))}</li>`;
    document.getElementById('fn-left').innerHTML = `<ol class="fn-rules">${R.slice(0, 2).map(li).join('')}</ol>`;
    document.getElementById('fn-right').innerHTML = `<ol class="fn-rules" start="3">${R.slice(2).map((k, i) => li(k, i + 2)).join('')}</ol>`
      + `<p class="fn-line fn-hero">${esc(L.t(FATHER_NOTEBOOK.HERO))}</p>`;
    this.lines = [...this.view.querySelectorAll('.fn-line')];
    this.shown = 0;
    this.btn.innerHTML = L.t('fn.close');
    this.view.hidden = false;
    clearTimeout(this.t);
    if (readOnly || storyReduced()) this.revealAll(); else { this.btn.hidden = true; this.reveal(); }
    this.view.classList.toggle('ro', readOnly);
  }
  reveal() {
    if (this.shown >= this.lines.length) { this.btn.hidden = false; this.btn.focus(); return; }
    this.lines[this.shown++].classList.add('on');
    this.t = setTimeout(() => this.reveal(), FATHER_NOTEBOOK.REVEAL_MS);
  }
  revealAll() {
    clearTimeout(this.t);
    for (const l of this.lines || []) l.classList.add('on');
    this.shown = this.lines?.length || 0;
    this.btn.hidden = false;
  }
  close() {
    if (!this.isOpen || this.shown < this.lines.length) return;
    clearTimeout(this.t);
    this.view.hidden = true;
    const done = this.onDone; this.onDone = null;
    done?.();
  }
}

/* ---------- THE DISTRICT MAP: exactly POSTER.PICK places ---------- */
class DistrictMap {
  constructor(story) {
    this.story = story;
    this.view = document.getElementById('dm-view');
    this.img = document.getElementById('dm-img');
    this.picks = [];
    this.view.addEventListener('click', e => {
      const b = e.target.closest('[data-place]');
      if (b && !b.disabled) { this.toggle(b.dataset.place); return; }
      if (e.target.closest('#dm-go')) this.confirm();
    });
  }
  get isOpen() { return !this.view.hidden; }
  open(onDone) {
    this.onDone = onDone; this.picks = [];
    storyArt(this.img, POSTER.IMG, this.view);
    this.view.hidden = false;
    this.render();
  }
  toggle(id) {
    const i = this.picks.indexOf(id);
    if (i >= 0) this.picks.splice(i, 1); else if (this.picks.length < POSTER.PICK) this.picks.push(id);
    this.render();
  }
  render() {
    const full = this.picks.length >= POSTER.PICK;
    const st = id => `${this.picks.includes(id) ? ' on' : ''}${full && !this.picks.includes(id) ? ' off' : ''}`;
    document.getElementById('dm-spots').innerHTML = POSTER.PLACES.map(p => `<button type="button" class="dm-spot${st(p.id)}" data-place="${p.id}"
      style="left:${p.x - p.rx}%;top:${p.y - p.ry}%;width:${2 * p.rx}%;height:${2 * p.ry}%" aria-pressed="${this.picks.includes(p.id)}"
      aria-label="${esc(L.t('dm.place.' + p.id))}"${full && !this.picks.includes(p.id) ? ' disabled' : ''}>
      <svg class="dm-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 52 C 6 22, 40 6, 62 9 S 97 34, 92 58 S 58 95, 34 90 S 3 70, 12 40"/></svg></button>`).join('');
    document.getElementById('dm-cards').innerHTML = POSTER.PLACES.map(p => `<button type="button" class="dm-card${st(p.id)}" data-place="${p.id}"
      aria-pressed="${this.picks.includes(p.id)}"${full && !this.picks.includes(p.id) ? ' disabled' : ''}>
      <span class="dm-ico" aria-hidden="true">${p.icon}</span><b>${esc(L.t('dm.place.' + p.id))}</b><small>${esc(L.t('dm.line.' + p.id))}</small></button>`).join('');
    document.getElementById('dm-count').textContent = L.t('dm.count', { n: this.picks.length, m: POSTER.PICK });
    const go = document.getElementById('dm-go');
    go.disabled = !full; go.innerHTML = L.t('dm.go');
    document.getElementById('dm-status').textContent = L.t(full ? 'dm.ready' : 'dm.need');
    this.story.ui.tutorial.refresh('map');
  }
  confirm() {
    if (this.picks.length !== POSTER.PICK) return;
    if (!this.story.ui.state.finishMap([...this.picks])) return;
    this.view.hidden = true;
    this.story.ui.tutorial.refresh('map');
    const done = this.onDone; this.onDone = null;
    done?.();
  }
}

/* ---------- THE FLOW ---------- */
class StoryFlow {
  constructor(ui) {
    this.ui = ui;
    this.coach = new CoachSetup(this);
    this.cutscene = new Cutscene(this);
    this.notebook = new FatherNotebook(this);
    this.map = new DistrictMap(this);
  }
  /** Where the game stands → the right screen (new game, reload mid-story, New Academy). */
  resume() {
    const ui = this.ui, s = ui.state;
    for (const v of [this.coach, this.cutscene, this.notebook, this.map]) v.view.hidden = true;
    if (s.phase === 'intro') {
      const step = s.intro?.step || 'coach';
      if (step === 'coach' || !s.coach) this.coach.open();
      else if (step === 'cutscene') this.cutscene.play('intro', () => { s.introStep('notebook'); this.resume(); });
      else if (step === 'notebook') this.notebook.open({ onDone: () => { s.introStep('map'); this.resume(); } });
      else this.map.open(() => this.toWait());
      return;
    }
    if (s.phase === 'draft') { ui.draft.open(); return; }   // a v3.30 save on the trial day: the old draft
    if (s.phase === 'arrival') { ui.arrival.open(); return; }   // v3.31: the camp's trial-day desk
    if (s.phase === 'wait') { ui.renderAll(); ui.show('dash'); }
  }
  toWait() { const ui = this.ui; ui.calMonth = null; ui.renderAll(); ui.show('dash'); }
  get isOpen() { return [this.coach, this.cutscene, this.notebook, this.map].some(v => v.isOpen); }
}
