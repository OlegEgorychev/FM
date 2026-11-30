/* =========================================================
   v3.30 TUTORIAL FRAMEWORK — margin notes as data (TUTORIAL_HINTS in 00-utils-data.js), state.tut in the save.
   One note per screen at most: a handwritten line in the window's status-bar slot (#tut-<screen>); click or HINT.AUTO_HIDE_MS
   → seen, copied to the diary (type 'margin'). The "?" title-bar button (#help-<screen>) lists the notes this screen has shown.
   veteran sees only mode 'all'; legacy (old saves, ?nointro test games) sees none. UNLOCKS is declared, empty until v3.33.
   ========================================================= */
class Tutorial {
  static SCREENS = { dashboard: '#win-dash > .statusbar', map: '#dm-view .statusbar', draft: '.dr-status',
    arrival: '.arr-status', campmatch: '#campm-layer .statusbar', profile: '#pinfo-layer .statusbar', locker: '#locker-room-view .statusbar' };   // v3.31: the camp screens (v3.31.1: + locker)
  constructor(ui) {
    this.ui = ui; this.cur = {}; this.timers = {};
    for (const screen of Object.keys(Tutorial.SCREENS)) {
      const slot = document.getElementById('tut-' + screen);
      slot?.addEventListener('click', e => { e.stopPropagation(); if (slot.dataset.hint) this.markSeen(slot.dataset.hint, screen); });
      document.getElementById('help-' + screen)?.addEventListener('click', e => { e.stopPropagation(); this.toggleHelp(screen); });
    }
  }
  static byId(id) { return TUTORIAL_HINTS.find(h => h.id === id) || null; }
  /** The note this screen should show now (or null). */
  pick(screen) {
    const s = this.ui.state, t = s.tut;
    if (!t || t.legacy) return null;
    const ok = h => { try { return !!h.when(s); } catch (e) { return false; } };
    return TUTORIAL_HINTS.filter(h => h.screen === screen && !t.seen[h.id] && (h.mode === 'all' || t.mode === 'newbie')
      && (h.after || []).every(a => t.seen[a]) && ok(h)).sort((a, b) => a.prio - b.prio)[0] || null;
  }
  refresh(screen) {
    const slot = document.getElementById('tut-' + screen), bar = document.querySelector(Tutorial.SCREENS[screen]);
    if (!slot) return null;
    const h = this.visible(screen) ? this.pick(screen) : null;
    if (h && this.cur[screen] === h.id && !slot.hidden) return h;
    clearTimeout(this.timers[screen]);
    this.cur[screen] = h?.id || null;
    slot.hidden = !h; bar?.classList.toggle('has-tut', !!h);
    if (!h) { delete slot.dataset.hint; return null; }
    slot.textContent = L.t(h.text); slot.dataset.hint = h.id; slot.title = L.t('tut.clickTip');
    this.timers[screen] = setTimeout(() => this.markSeen(h.id, screen), HINT.AUTO_HIDE_MS);
    return h;
  }
  markSeen(id, screen = Tutorial.byId(id)?.screen) {
    const s = this.ui.state, t = s.tut, h = Tutorial.byId(id);
    if (!t || !h || t.seen[id]) return;
    const date = s.calendar?.date || null;
    t.seen[id] = date;
    t.log.push({ id, date, screen });
    s.addDiary({ date, key: h.text, cls: 'margin', type: 'margin' });
    s.save();
    clearTimeout(this.timers[screen]); this.cur[screen] = null;
    this.refresh(screen);
    if (!this.ui.state.noSquad || this.ui.state.phase === 'wait') this.ui.renderTicker?.();
    if (!document.getElementById('tut-help-' + screen)?.hidden) this.toggleHelp(screen, true);
  }
  /** The ids this screen has shown (in order). */
  shownOn(screen) { return [...new Set((this.ui.state.tut?.log || []).filter(e => e.screen === screen).map(e => e.id))]; }
  toggleHelp(screen, keep = false) {
    const box = document.getElementById('tut-help-' + screen);
    if (!box) return;
    if (!keep && !box.hidden) { box.hidden = true; return; }
    const ids = this.shownOn(screen);
    box.innerHTML = `<b>${esc(L.t('tut.help'))}</b>` + (ids.length ? `<ul>${ids.map(id => `<li>${esc(L.t(Tutorial.byId(id).text))}</li>`).join('')}</ul>` : `<p>${esc(L.t('tut.helpNone'))}</p>`);
    box.hidden = false;
  }
  /** DEBUG.EXE: forget every note (keeps the mode) / switch newbie ↔ veteran. */
  reset() { const s = this.ui.state; s.tut = GameState.freshTut(s.tut?.mode || 'newbie'); s.save(); this.refreshAll(); }
  setMode(mode) { const s = this.ui.state; s.tut = { ...(s.tut && !s.tut.legacy ? s.tut : GameState.freshTut()), mode, legacy: false }; s.save(); this.refreshAll(); }
  refreshAll() { for (const k of Object.keys(Tutorial.SCREENS)) this.refresh(k); }
  /** A note is only shown (and its timer only runs) while its screen is actually on top. */
  visible(screen) {
    const ui = this.ui, story = ui.story;
    if (screen === 'map') return !!story?.map.isOpen;
    if (screen === 'draft') return !!ui.draft?.isOpen;
    if (screen === 'arrival') return !!ui.arrival?.isOpen;   // v3.31
    if (screen === 'campmatch') return !!ui.campMatch?.isOpen;
    if (screen === 'locker') return !!ui.locker?.isOpen && !ui.events.view.isOpen;   // v3.31.1
    if (screen === 'profile') return !!ui.profile?.isOpen && !!ui.state.camp?.open && !!ui.state.player(ui.profile.id);
    return ui.view === 'dash' && !story?.isOpen && !ui.draft?.isOpen && !ui.arrival?.isOpen;
  }
}
