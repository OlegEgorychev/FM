/* =========================================================
   UI CONTROLLER
   ========================================================= */
class UIController {
  constructor(state) {
    this.state = state;
    this.engine = null;
    this.view = 'dash';
    this.logEntries = [];
    this.selected = null;        // team screen: player id picked for a swap (list row or pitch dot)
    this.teamMsg = '';
    this.mentality = 'balanced';
    this.speed = 1;
    this.tableMd = null;
    try { const s = Number(localStorage.getItem('yam_speed')); if (MatchEngine.SPEED[s]) this.speed = s; } catch (e) {}
    this.$ = id => document.getElementById(id);
    this.radar = new MatchView(this.$('radar-view'), this.$('radar'), {   // live 60 FPS pitch with camera
      onShake: () => this.shake(),
      onFlash: tone => this.flash(tone),
    });
    this.board = new RadarView(this.$('tac-board'), {
      labels: true, squad: () => this.state.squad,   // v3.24: namesakes get an initial (squadName)
      onDotClick: i => this.onBoardClick(i),
      onDrop: (i, srcId) => this.onDropSwap(this.state.lineup[i], srcId),
    });
    this.modal = new Modal();
    this.profile = new ProfileCard(this);
    this.teamCard = new TeamRosterCard(this);   // v1.7
    this.debug = new DebugConsole(this);         // v1.8
    this.events = new EventEngine(this);         // v1.9: narrative events + locker room dialogue
    this.locker = new LockerRoom(this);          // v2.6: who turned up today
    this.briefing = new MorningBriefing(this);   // v2.8: the morning routine
    this.draft = new DraftView(this);            // v3.1: the Yard Match intro
    this.summary = new MatchSummary(this);       // v2.1: full-time scoreboard
    this.planner = new WeekPlanner(this);        // v3.13: PLANNER.EXE (the weekly plan)
    this.kassa = new CashDesk(this);             // v3.15: KASSA.EXE (monthly fees)
    this.reviewView = new ReviewView(this);      // v3.19: REVIEW.EXE (the pick after a win / draw)
    this.afterView = new AfterGameView(this);    // v3.20: AFTER_GAME.EXE (remarks after a loss, praise / listen after a draw)
    this.tutorial = new Tutorial(this);          // v3.30: margin notes (TUTORIAL_HINTS)
    this.story = new StoryFlow(this);            // v3.30: NEW_COACH.EXE → intro → father's notebook → district map → wait
    this.storyRules = new StoryPlayer(this);     // v3.32: story rule cutscenes + "Season over"
    this.arrival = new ArrivalView(this);        // v3.31 camp: the trial-day desk
    this.campMatch = new CampMatchView(this);    // v3.31: BIBS_VS_SHIRTS.EXE (split, swaps, pencil, half-time)
    this.campResults = new CampResultsView(this);   // v3.31: the internal match counters
    this.campReg = new CampRegisterView(this);   // v3.31: the season registration
    this.state.onBudget = d => this.renderBudget(d);
    this.setupCalendar();
    this.bind();
    this.applyStatic();
    this.fillFormations();
    this.prepareMatch();
    this.renderAll();
    this.show('dash');
    this.autoOpenedFor = this.state.phase === 'post' && !this.state.talkPending ? this.state.lastReport : null;   // v3.23: a reload never re-opens a post-match window by itself (the Notebook button is the way back)
    if (this.state.noSquad) this.story.resume();   // v3.30: a new academy starts with the story (v3.1: the draft on the trial day)
    if (this.state.pendingEvent) this.events.open();   // v1.9: an unanswered dilemma survives a reload
    else if (this.state.talkPending && !this.state.lastReport.instant) this.summary.open(this.state.lastReport);   // v3.5: reload before the team talk → back to the Match Summary (v3.9: not for Quick Sim)
    this.checkUpdateNotice();
  }

  /* ---------- calendar wiring: event types + daily routines ---------- */
  setupCalendar() {
    const cal = this.cal = new CalendarEngine(this.state.calendar);
    cal.registerType('match', {
      blocking: true,
      label: ev => {
        const ctx = this.state.matchContext();
        if (!ctx || ctx.md !== ev.md) return `#${ev.md}`;
        return L.t('ev.match.label', { md: ev.md, o: esc(L.team(ctx.opp.name)), v: L.t('venue.' + ctx.venue) });
      },
      onArrive: ev => this.onMatchdayArrived(ev),
    });
    cal.registerType('friendly', {   // v3.29: a preseason friendly — the same day flow as a league match, nothing in the table
      blocking: true,
      label: ev => this.state.campIntra(ev) ? L.t('ev.intra.label') : L.t('ev.friendly.label', { o: esc(L.team(this.state.league.team(ev.opp)?.name || '')) }),   // v3.31: the camp's internal match
      onArrive: ev => this.onMatchdayArrived(ev),
    });
    // Future event types plug in here, e.g.:
    // cal.registerType('training', { blocking: false, label: ev => '…', onArrive: ev => this.state.applyTraining(ev) });
    // cal.registerType('dialogue', { blocking: true,  label: ev => '…', onArrive: ev => this.openDialogue(ev) });
    cal.onMorning = date => this.state.timeTick(date);   // v3.32: every new date (calendar run, CONTINUE, closed match day) → time.* signals
    cal.onDay(date => {   // v2.4/2.5 → v3.13: our training days + regimes come from the weekly plan (auto-sim: Tue + Thu Match Practice)
      const s = this.state, r = s.dayRoutine(date);
      s.repDaily(date);   // v2.8: faction reputation (board grant on the 1st, parents on Sundays, squad drift)
      s.weekReview(date);   // v3.13: Sunday — empty gym / overloaded week
      s.worldDaily(date);   // v3.14: who was away at the school / city event
      s.campDaily(date);   // v3.31: the morning after a phone cut his friends heard
      if (!r.training) return { key: 'cal.rest', vars: { n: ENERGY.DAILY_REST } };
      const ids = list => ({ list: list.map(p => ({ pid: p.id })) });
      if (r.improved.length) s.addDiary({ date, key: 'tr.improved', vars: { s: ids(r.improved) }, cls: 'tr' });
      if (r.plateau?.length) s.addDiary({ date, key: 'tr.plateau.' + REGIMES[r.plan].grow.group, vars: { s: ids(r.plateau) }, cls: 'tr' });   // v3.11: hit his ceiling
      if (r.hurt.length) s.addDiary({ date, key: 'tr.hurt', vars: { s: ids(r.hurt) }, cls: 'ev' });
      for (const o of r.observed || []) {
        s.addDiary({ date, key: o.key, vars: { k: { pid: o.pid } }, cls: 'tr' });   // v3.6 practice scouting
        if (o.capKey) s.addDiary({ date, key: o.capKey, vars: { k: { pid: o.pid } }, cls: 'tr' });   // v3.7 vocal leader / nerves
        if (o.clue) s.addDiary({ date, key: 'obs.clue', vars: { k: { pid: o.pid }, c: { clue: o.clue.textKey, pid: o.pid } }, cls: 'tr' });   // v3.18 role clue
      }
      const plan = { p: { plan: r.plan } };
      return r.skipped.length
        ? { key: 'cal.training', vars: { ...plan, a: r.attended, s: ids(r.skipped) }, cls: 'tr' }
        : { key: 'cal.trainingAll', vars: { ...plan, a: r.attended }, cls: 'tr' };
    });
  }

  /** v3.4: save a text file through the browser (no native dialogs). */
  download(name, text, mime = 'text/plain') {
    const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** v3.34 part 2: screen backgrounds by place (@office / @locker / @pitch), picked once a day without rares — a new `-day` file
      in assets/ becomes the base by itself, the old one the rainy / bad-week picture. Only sets a CSS variable when it changed. */
  renderScreenArt() {
    const s = this.state;
    if (!s.calendar?.date || typeof ArtPick === 'undefined') return;
    const a = ArtPick.screens(s), root = document.documentElement.style;
    for (const place of ['office', 'locker', 'pitch']) {
      const v = a[place] ? `url("${a[place]}")` : '';
      if (root.getPropertyValue('--art-' + place) !== v) { if (v) root.setProperty('--art-' + place, v); else root.removeProperty('--art-' + place); }
    }
  }
  renderAll() {
    document.body.classList.toggle('pre-squad', !!this.state.noSquad);   // v3.30: no team yet → only the Dashboard and ReadMe
    this.renderCoach();
    this.renderScreenArt();   // v3.34
    if (this.state.noSquad) {   // v3.1: no squad yet (v3.30: the story, the wait, the trial-day draft)
      if (this.state.phase === 'draft') this.draft?.render();
      if (this.state.phase === 'arrival' && this.arrival?.isOpen) this.arrival.render();   // v3.31
      if (this.state.phase === 'wait') this.renderWait();
      this.renderCampButtons?.();
      this.renderReadme(); this.renderBudget?.(); this.syncLocks();
      return;
    }
    this.renderCampButtons();   // v3.31: [ SEASON REGISTRATION ], body.camp-open (the League waits for the registration)
    this.renderLiveRoster(); this.renderAssistant(this.engine);
    this.renderDash();
    this.renderTeam();
    this.renderTable();
    this.renderNotebook();
    this.renderReadme();
    this.renderMatchChrome();
    this.syncLocks();
    this.renderShouts();
    this.renderSpeedBtns();
    this.renderBudget();
    if (this.debug?.isOpen) this.debug.render();   // v1.8
    if (this.locker?.isOpen) this.locker.render();   // v2.6
    if (this.briefing?.isOpen) this.briefing.render();   // v2.8
    if (this.summary?.isOpen) this.summary.render();   // v2.1
  }

  /* ---------- language ---------- */
  applyStatic() {
    document.documentElement.lang = L.code;
    document.title = `${L.t('doc.title')} v${APP_VERSION}`;
    this.$('app-title').innerHTML = `Youth Academy Manager <b>v${APP_VERSION}</b>`;
    document.querySelectorAll('[data-i18n]').forEach(el => { el.innerHTML = L.t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-aria]').forEach(el => { const v = L.t(el.dataset.i18nAria); el.setAttribute('aria-label', v); el.title = v; });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = L.t(el.dataset.i18nTitle); });   // v3.4
    this.$('fx-lbl').textContent = L.t(document.body.classList.contains('fx') ? 'ui.fxOn' : 'ui.fxOff');
    const b = this.$('btn-lang');
    b.textContent = L.code === 'ru' ? 'RU' : 'EN';
    b.title = L.t('ui.lang');
    this.syncSound?.();   // v3.31.2: the tray speaker's tooltip in the new language
  }

  setLang(code) {
    L.set(code);
    this.applyStatic();
    this.renderAll();
    if (this.events.view.isOpen) this.events.open();   // v1.9: re-translate the open dialogue
    if (this.engine) { this.renderLive(this.engine); this.relabelRadar(); } else this.prepareRadar();
    this.rerenderLog();
    this.profile.tick();
  }

  relabelRadar() {
    this.radar.relabel();
  }

  v(x) {
    if (x instanceof Player) return this.logName(x);   // v3.17: "J. Fletcher" when the surname is on the pitch twice
    if (x && typeof x === 'object' && Array.isArray(x.places)) return x.places.map(id => L.t('dm.place.' + id)).join(L.t('dm.and'));   // v3.30 diary
    if (x && typeof x === 'object' && 'plan' in x) return L.t('plan.' + x.plan);   // v2.5 diary
    if (x && typeof x === 'object' && 'talk' in x) return L.t('tt.name.' + x.talk);  // v3.5 diary
    if (x && typeof x === 'object' && 'talkReact' in x) return L.t('tt.react.' + x.talkReact);  // v3.9 diary
    if (x && typeof x === 'object' && 'why' in x) return L.t('lr.short.' + x.why);  // v2.6 diary
    if (x && typeof x === 'object' && 'pos' in x) return L.pos(x.pos);   // v3.6 diary
    if (x && typeof x === 'object' && 'role' in x) return L.tag(x.role);   // v3.19 diary
    if (x && typeof x === 'object' && 'focus' in x) return L.t('lesson.focus.' + x.focus);   // v3.16 diary
    if (x && typeof x === 'object' && 'coh' in x) return L.t('coh.band.' + x.coh);   // v3.21 diary: the band word
    if (x && typeof x === 'object' && 'clue' in x) { const p = this.state.player(x.pid);   // v3.16: a v3.6 / v3.7 clue line without its "Match practice:" lead
      return L.t(x.clue, { k: p ? L.name(p.name) : '?' }).replace(/^[^:{}]{1,30}:\s*/, ''); }
    if (x && typeof x === 'object' && 'name' in x && !('pid' in x)) return L.name(x.name);   // v3.16: an expelled kid
    if (x && typeof x === 'object' && 'pid' in x) { const p = this.state.player(x.pid); return p ? L.name(p.name) : '?'; }   // v1.9 diary
    if (x && typeof x === 'object' && Array.isArray(x.list)) return x.list.map(p => this.v(p)).join(', ');
    if (x && typeof x === 'object' && Array.isArray(x.fixtures)) return x.fixtures.map(f => this.fxText(f)).join('; ');
    if (x && typeof x === 'object' && 'date' in x && !('pid' in x)) return fmtDate(x.date, { day: 'numeric', month: 'long' });   // v3.29 diary: a date
    if (x && typeof x === 'object' && 'team' in x) return L.team(x.team);
    if (x && typeof x === 'object' && 'venue' in x) return L.t('venue.' + x.venue);
    return String(x);
  }
  /** v3.17: match-log name. Surname alone; a surname shared by two kids in this match (either side) → initial + surname;
      initial + surname still shared → + the club's first word (opponents and our kids can be namesakes). */
  logName(p) {
    const e = this.engine, sn = L.name(p.surname);
    if (!e) return sn;
    if (e._nameKey !== e.sides.map(x => x.all.length).join()) {   // built once per match (+ again after a sub enters `all`)
      const sur = new Map(), ini = new Map(), team = new Map();
      for (const side of e.sides) for (const q of side.all) {
        const k = q.surname, i = k + '|' + q.name[0];
        sur.set(k, (sur.get(k) || 0) + 1); ini.set(i, (ini.get(i) || 0) + 1); team.set(q.id, side.name);
      }
      e._names = { sur, ini, team }; e._nameKey = e.sides.map(x => x.all.length).join();
    }
    const n = e._names;
    if ((n.sur.get(p.surname) || 0) < 2) return sn;
    const full = L.name(p.name).split(' '), short = `${full[0][0]}. ${sn}`;
    if ((n.ini.get(p.surname + '|' + p.name[0]) || 0) < 2) return short;
    return `${short} (${L.team(n.team.get(p.id) || '').split(' ')[0]})`;
  }
  fxText(f) { const lg = this.state.league; return `${L.team(lg.team(f.home).name)} ${f.hg}-${f.ag} ${L.team(lg.team(f.away).name)}`; }

  entryText(e) {
    const vars = {};
    for (const k in e.vars) vars[k] = this.v(e.vars[k]);
    const pool = TXT[L.code][e.key];
    const text = pool ? fmt(pool[Math.floor(e.r * pool.length)], vars) : L.t(e.key, vars);
    return text + (e.suffix || '');
  }

  /* ---------- navigation ---------- */
  bind() {
    /* v3.5: MODAL LOCK — while the Match Summary is open nothing behind it reacts (taskbar, Start menu, desktop icons,
       right-click profiles, table rows…). The DOM behind is also `inert` (no focus / keyboard), see setModalLock(). */
    const MODAL_OK = '#msum-layer, #modal-layer, #talk-layer, a[download]';   // a[download]: ui.download() (LOG .CSV)
    for (const type of ['click', 'dblclick', 'mousedown', 'pointerdown', 'contextmenu', 'dragstart']) {
      window.addEventListener(type, e => {
        if (!this.modalLock || e.target.closest?.(MODAL_OK)) return;
        e.preventDefault(); e.stopImmediatePropagation();
      }, true);
    }
    /* v1.5: Player Profile Card — right-click any player element, or press its [i] button.
       Capture phase + stopPropagation so the [i] never triggers the click-to-swap underneath. */
    const pidOf = el => el?.closest('[data-info]')?.dataset.info || el?.closest('[data-pid]')?.dataset.pid
      || el?.closest('#roster .r-row, #live-roster .r-row')?.dataset.id || null;
    document.addEventListener('contextmenu', e => {
      const id = pidOf(e.target);
      if (!id) return;
      e.preventDefault();
      this.toggleStart(false);
      this.profile.open(id);
    });
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-info]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      this.profile.open(b.dataset.info);
    }, true);
    document.addEventListener('keydown', e => {   // Enter/Space on [i] must not also select the row
      if (e.target.closest?.('[data-info]') && (e.key === 'Enter' || e.key === ' ')) e.stopPropagation();
    }, true);
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => this.show(b.dataset.view)));
    document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { this.toggleStart(false); this.show(b.dataset.goto); }));
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => this.show('dash')));
    document.querySelectorAll('[data-desk]').forEach(b => b.addEventListener('click', () => this.show('desktop')));   // v3.33.1: _ (and × on the Dashboard)
    this.$('btn-desk').addEventListener('click', () => { this.toggleStart(false); this.toggleDesktop(); });
    this.$('btn-start').addEventListener('click', () => this.onStartButton());
    this.$('btn-instant').addEventListener('click', () => this.onInstantSim());   // v2.0
    this.$('btn-ver').addEventListener('click', () => this.show('readme'));
    this.$('btn-resume').addEventListener('click', () => this.resumeMatch());
    this.$('radar').addEventListener('click', e => {   // v3.31: a token of an internal match → the pencil
      const d = e.target.closest('.pl[data-pid]');
      if (d && this.engine?.intra && !this.engine.finished) this.campPencilClick(d.dataset.pid);
    });
    for (const id of ['btn-camp-reg', 'btn-camp-reg2']) this.$(id)?.addEventListener('click', () => this.campReg.open());   // v3.31
    const lr = this.$('live-roster');
    lr.addEventListener('click', e => { const row = e.target.closest('.r-row'); if (row) this.onLiveRosterClick(row.dataset.id); });
    lr.addEventListener('keydown', e => {
      const row = e.target.closest('.r-row');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.onLiveRosterClick(row.dataset.id); }
    });
    this.$('btn-sim').addEventListener('click', () => this.onDashAction());
    this.$('today-box').addEventListener('click', e => {   // v2.5: training plan
      const b = e.target.closest('[data-plan]');
      if (b) { this.state.setPlan(b.dataset.plan); this.renderDash(); }
      const o = e.target.closest('[data-observe]');   // v3.6: Practice Match — "Under Observation"
      if (o && !o.disabled) { this.state.toggleObserve(o.dataset.observe); this.renderDash(); }
      if (e.target.closest('[data-week]')) this.planner.open();   // v3.13: re-plan the rest of the week
    });
    // v1.6 calendar: month navigation + clickable day cells (info in the status bar)
    this.$('cal-prev').addEventListener('click', () => { this.calMonth = this.shiftMonth(this.viewMonth(), -1); this.renderCalendar(); });
    this.$('cal-next').addEventListener('click', () => { this.calMonth = this.shiftMonth(this.viewMonth(), 1); this.renderCalendar(); });
    this.$('cal-grid').addEventListener('click', e => { const c = e.target.closest('.cal-day[data-date]'); if (c) this.pickDay(c.dataset.date); });
    this.$('btn-full-table').addEventListener('click', () => this.show('table'));
    this.$('btn-startmenu').addEventListener('click', e => { e.stopPropagation(); this.toggleStart(); });
    document.addEventListener('click', e => { if (!e.target.closest('#startmenu')) this.toggleStart(false); });
    const flip = () => this.setLang(L.code === 'ru' ? 'en' : 'ru');
    this.$('btn-lang').addEventListener('click', flip);
    this.$('btn-lang-menu').addEventListener('click', () => { this.toggleStart(false); flip(); });
    try { document.body.classList.toggle('fx', localStorage.getItem('yam_fx') === '1'); } catch (e) {}
    this.$('btn-fx').addEventListener('click', () => {
      const on = document.body.classList.toggle('fx');
      try { localStorage.setItem('yam_fx', on ? '1' : '0'); } catch (e) {}
      this.applyStatic();
    });
    this.$('btn-reset').addEventListener('click', () => {
      this.toggleStart(false);
      if (this.live || this.cal.running) { this.alert(L.t('dlg.finishFirst'), L.t('dlg.academy')); return; }
      this.resetGame();
    });
    /* v2.7: ONE Escape manager. Window capture runs before every other key handler: Esc closes only the
       top-most open layer (highest computed z-index, later in the DOM on a tie) and stops there, so a profile
       opened over the Locker Room closes without closing the room. Event dialogues swallow Esc (forced choice). */
    const layers = () => [
      { el: this.story.coach.view, close: null },   // v3.30: the story screens (only the cutscene and the read-only notebook react)
      { el: this.story.cutscene.view, close: () => this.story.cutscene.skip() },
      { el: this.story.notebook.view, close: () => { if (this.story.notebook.readOnly) this.story.notebook.close(); } },
      { el: this.story.map.view, close: null },
      { el: this.events.view.layer, close: null },
      { el: this.reviewView.layer, close: null },   // v3.19: REVIEW.EXE closes only through a choice
      { el: this.afterView.layer, close: null },    // v3.20: AFTER_GAME.EXE too
      { el: this.modal.layer, close: () => this.modal.close() },
      { el: this.debug.layer, close: () => this.debug.close() },
      { el: this.summary.layer, close: () => this.summary.requestClose() },   // v3.5: no Esc-out before the team talk
      { el: this.teamCard.layer, close: () => this.teamCard.close() },
      { el: this.profile.layer, close: () => this.profile.close() },
      { el: this.locker.layer, close: () => this.locker.close() },
      { el: this.planner.layer, close: () => this.planner.close() },   // v3.13
      { el: this.kassa.layer, close: () => this.kassa.close() },       // v3.15
      { el: this.briefing.layer, close: () => this.briefing.close() },
    ];
    this.topLayer = () => {
      const z = el => parseInt(getComputedStyle(el).zIndex, 10) || 0;
      return layers().filter(l => l.el && !l.el.hidden)
        .sort((a, b) => z(b.el) - z(a.el) || (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1))[0] || null;
    };
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || document.getElementById('loading-overlay')) return;
      const top = this.topLayer();
      if (!top) return;
      e.preventDefault(); e.stopImmediatePropagation();
      top.close?.();
    }, true);
    /* v3.31.2 SFX: window open / close sounds come from the same layers (story screens excluded) + the camp dialogs;
       Sfx plays them only right after a player gesture, so automatic openings stay silent. */
    const storyEls = [this.story.coach.view, this.story.cutscene.view, this.story.notebook.view, this.story.map.view];
    Sfx.watchWindows([...layers().map(l => l.el).filter(el => !storyEls.includes(el)), ...['campm-layer', 'campr-layer', 'creg-layer'].map(id => this.$(id))]);
    this.bindSound();
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || this.modal.isOpen || this.profile.isOpen || this.teamCard.isOpen) return;
      this.toggleStart(false);
      if (this.selected) { this.clearSelection(); }
      if (this.liveSel) { this.liveSel = null; this.renderLiveRoster(); }
    });

    document.querySelectorAll('[data-shout]').forEach(b => b.addEventListener('click', () => {
      if (this.engine?.intra) return;   // v3.31: no shouts in an internal match
      this.mentality = b.dataset.shout;
      if (this.live) this.engine.setMentality(this.mentality);
      this.renderShouts();
      if (this.engine) this.renderAssistant(this.engine);
    }));
    document.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
      this.speed = Number(b.dataset.speed);
      try { localStorage.setItem('yam_speed', this.speed); } catch (e) {}
      if (this.live) this.engine.setSpeedMode(this.speed);
      this.renderSpeedBtns();
    }));
    this.$('formation').addEventListener('change', e => {
      if (this.live) { e.target.value = this.state.formation; return; }
      this.state.setFormation(e.target.value);
      this.selected = null;
      this.teamMsg = '';
      this.afterLineupChange();
    });
    this.$('btn-auto').addEventListener('click', () => {
      if (this.live) return;
      this.state.autoArrange(); this.state.save(); this.selected = null; this.teamMsg = '';
      this.afterLineupChange();
    });
    this.$('btn-clear').addEventListener('click', () => this.clearSelection());
    // click on empty space (window background, empty pitch, headers) cancels the selection
    this.$('win-team').addEventListener('click', e => {
      if (!this.selected) return;
      if (e.target.closest('.r-row, .pl, button, select, label, input, a, .titlebar')) return;
      this.clearSelection();
    });

    // match log: sticky auto-scroll + "new events" pill when the user scrolled up
    const log = this.$('log');
    log.addEventListener('scroll', () => { if (this.logAtBottom()) this.$('log-jump').hidden = true; });
    this.$('log-jump').addEventListener('click', () => { log.scrollTop = log.scrollHeight; this.$('log-jump').hidden = true; });

    // roster: click / keyboard / drag-and-drop
    const roster = this.$('roster');
    roster.addEventListener('click', e => {
      const rm = e.target.closest('[data-untag]');
      if (rm) { e.stopPropagation(); if (!this.live) { this.state.removeTag(rm.dataset.id, rm.dataset.untag); this.renderTeam(); } return; }
      const row = e.target.closest('.r-row');
      if (row) this.pick(row.dataset.id);
    });
    roster.addEventListener('keydown', e => {
      const row = e.target.closest('.r-row');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.pick(row.dataset.id); }
    });
    roster.addEventListener('dragstart', e => {
      const row = e.target.closest('.r-row'); if (!row || this.live) return;
      e.dataTransfer.setData('text/plain', row.dataset.id); e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
      this.swapDragId = row.dataset.id;   // v3.10: hover-target sync during drag
    });
    roster.addEventListener('dragend', e => { e.target.closest('.r-row')?.classList.remove('dragging'); this.endSwapDrag(); });
    roster.addEventListener('dragover', e => {
      const row = e.target.closest('.r-row'); if (!row) return;
      e.preventDefault();
      roster.querySelectorAll('.drop-over').forEach(r => r !== row && r.classList.remove('drop-over'));
      row.classList.add('drop-over');
      this.setSwapHover(row.dataset.id);
    });
    roster.addEventListener('dragleave', e => {
      e.target.closest('.r-row')?.classList.remove('drop-over');
      if (!roster.contains(e.relatedTarget)) this.setSwapHover(null);
    });
    roster.addEventListener('drop', e => {
      const row = e.target.closest('.r-row'); if (!row) return;
      e.preventDefault(); row.classList.remove('drop-over');
      this.endSwapDrag();
      this.onDropSwap(row.dataset.id, e.dataTransfer.getData('text/plain'));
    });
    /* v3.10: HOVER-TARGET SYNC — with a player selected (or dragged), hovering another kid in the list or on the
       tactics board marks him in BOTH places (.swap-hover-target), toggled in place: no re-render, Smart Swap classes untouched. */
    const board = this.$('tac-board');
    roster.addEventListener('mouseover', e => { const row = e.target.closest('.r-row'); if (row) this.setSwapHover(row.dataset.id); });
    roster.addEventListener('mouseleave', () => this.setSwapHover(null));
    board.addEventListener('mouseover', e => { const d = e.target.closest('.pl[data-pid]'); this.setSwapHover(d ? d.dataset.pid : null); this.drawBondLines(d ? d.dataset.pid : null); });
    board.addEventListener('mouseleave', () => { this.setSwapHover(null); this.drawBondLines(null); });
    board.addEventListener('dragstart', e => { const d = e.target.closest('.pl[data-pid]'); if (d && !this.live) this.swapDragId = d.dataset.pid; });
    board.addEventListener('dragend', () => this.endSwapDrag());
    board.addEventListener('dragover', e => { const d = e.target.closest('.pl[data-pid]'); if (d) this.setSwapHover(d.dataset.pid); });
    board.addEventListener('dragleave', e => { if (!board.contains(e.relatedTarget)) this.setSwapHover(null); });
    board.addEventListener('drop', () => this.endSwapDrag(), true);   // capture: before RadarView's drop → onDropSwap → renderTeam
    this.$('md-prev').addEventListener('click', () => { this.tableMd = Math.max(1, this.tableMd - 1); this.renderTable(); });
    const openTeam = e => { const tr = e.target.closest('tr[data-team]'); if (tr) this.teamCard.open(+tr.dataset.team); };
    this.$('table-body').addEventListener('click', openTeam);
    this.$('table-body').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTeam(e); } });
    this.$('top-scorers').addEventListener('click', openTeam);
    this.$('top-assists').addEventListener('click', openTeam);
    this.$('md-next').addEventListener('click', () => { this.tableMd = Math.min(this.state.league.matchdays, this.tableMd + 1); this.renderTable(); });

    this.$('notes-body').addEventListener('toggle', e => {   // v3.18: opening a name in "the rest of the squad" = opening his card
      const d = e.target.closest?.('details[data-cluekid]');
      if (!d || !d.open || !this.state.markCluesSeen(d.dataset.cluekid)) return;
      d.querySelector('summary .clue-badge')?.remove();
      this.dropClueBadge(d.dataset.cluekid);
    }, true);
    this.$('notes-body').addEventListener('click', e => {
      if (e.target.closest('#btn-back')) { this.closeMatchday(); return; }
      if (e.target.closest('#btn-nb-msum')) { this.summary.open(this.state.lastReport); return; }   // v3.9
      if (e.target.closest('#btn-fnote')) { this.story.notebook.open({ readOnly: true }); return; }   // v3.30: the father's notebook (read only)
      const tab = e.target.closest('[data-nbtab]'); if (tab) { this.nbTab = tab.dataset.nbtab; this.renderNotebook(); return; }   // v3.25
      const b = e.target.closest('[data-rmrole]'); if (!b || b.disabled) return;   // v3.19: the Notebook only takes roles away
      this.state.removeRole(b.dataset.id, b.dataset.rmrole);
      this.renderNotebook(); this.renderTeam(); this.renderDash();
    });
  }

  afterLineupChange() {
    this.renderTeam();
    this.renderDash();
    if (!this.engine) this.prepareMatch();
  }

  toggleStart(force) {
    const m = this.$('startmenu');
    if (this.modalLock) force = false;   // v3.5
    m.classList.toggle('open', force ?? !m.classList.contains('open'));
  }

  get live() { return !!(this.engine && !this.engine.finished); }

  /** v3.5: true while MATCH_SUMMARY.EXE is open — a blocking modal: no other window or navigation until it is left. */
  get modalLock() { return !!this.summary?.isOpen; }
  setModalLock(on) {
    document.body.classList.toggle('modal-lock', on);
    for (const id of ['desktop', 'taskbar', 'startmenu']) this.$(id).inert = on;
    if (on) {
      this.toggleStart(false);
      this.modal.close(); this.profile.close(); this.teamCard.close(); this.debug.close(); if (this.locker.isOpen) this.locker.close(); if (this.briefing.isOpen) this.briefing.close();
    }
  }

  /* ---------- MATCH: live roster & substitutions (left column, v1.1) ---------- */
  renderLiveRoster() {
    const eng = this.engine, s = this.state;
    if (s.matchContext()?.intra && (eng?.intra || s.phase === 'matchday')) { this.renderIntraRoster(); return; }   // v3.31: Bibs vs Shirts
    const onPitch = eng ? eng.sides[0].entries.map(e => e.p) : s.starters();
    const lines = eng ? eng.sides[0].entries.map(e => e.line) : s.slots().map(x => x.line);
    const onIds = onPitch.map(p => p.id);
    const bench = s.squad.filter(p => !onIds.includes(p.id)).sort((a, b) => posRank(a) - posRank(b) || a.number - b.number);
    const selP = this.liveSel ? s.player(this.liveSel) : null;
    const over = !!(eng && eng.finished) || (!eng && s.phase !== 'matchday');
    const row = (p, i, pitch) => {
      const status = eng?.sentOff.has(p.id) ? 'sent' : eng?.subbedOff.has(p.id) ? 'off' : '';
      const out = !pitch && !p.available;   // v2.2: can't come on
      const disabled = over || !!status || out;
      const selI = selP ? onIds.indexOf(selP.id) : -1, hc = !disabled ? this.swapHint(selP, p, selI >= 0 ? lines[selI] : null) : '';   // v3.28: by slot
      const hint = hc ? ' ' + hc : '';
      const sub = status ? L.t('lr.' + status) : out ? L.t('st.short.' + p.unavailableReason) : pitch ? L.line(lines[i]) : L.t('team.onBench');
      return `<div class="r-row lr${pitch ? ' starter' : ' bench'}${this.liveSel === p.id ? ' sel' : ''}${hint}${disabled ? ' disabled' : ''}"
          data-id="${p.id}" role="option" tabindex="${disabled ? -1 : 0}" aria-selected="${this.liveSel === p.id}" aria-disabled="${disabled}">
        <span class="portrait sm">${p.portraitSvg}</span><span class="num">${p.number}</span><span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span>
        <span class="lr-name"><b>${esc(squadName(p, this.state.squad))}${this.statusBadge(p)}</b><span class="lr-sub">${this.infoBtn(p)}<small>${sub}</small></span></span>
        <div class="energy"><i></i><span></span></div><span class="lr-cards"></span>
      </div>`;
    };
    const box = this.$('live-roster');
    const keep = box.scrollTop;
    box.innerHTML = `<div class="r-grp">${L.t('lr.onPitch')}</div>` + onPitch.map((p, i) => row(p, i, true)).join('')
      + `<div class="r-grp">${L.t('lr.bench')}</div>` + bench.map(p => row(p, -1, false)).join('');
    box.scrollTop = keep;
    this.lrRefs = [...box.querySelectorAll('.r-row')].map(el => ({ id: el.dataset.id, bar: el.querySelector('.energy'), fill: el.querySelector('.energy i'), txt: el.querySelector('.energy span'), cards: el.querySelector('.lr-cards'), last: '' }));
    this.$('lr-subs').textContent = eng ? L.t('lr.subs', { n: eng.subsUsed, m: MatchEngine.MAX_SUBS }) : L.t('lr.preMatch');
    const help = over ? 'lr.help.over' : this.liveSel ? 'lr.help.sel' : eng ? 'lr.help.live' : 'lr.help.pre';
    this.$('lr-help').textContent = L.t(help, { n: selP ? squadName(selP, this.state.squad) : '' });
    this.updateLiveRoster();
  }

  /** Cheap per-tick update: only energy bars and cards (rows are not rebuilt, so clicks are never lost). */
  updateLiveRoster() {
    const eng = this.engine, s = this.state;
    for (const r of this.lrRefs || []) {
      const p = s.player(r.id); if (!p) continue;
      const e = Math.round(eng?.energy.get(r.id) ?? p.energy);
      const st = eng?.stats.get(r.id);
      const sig = `${e}|${st?.yellow || 0}|${st?.red || 0}`;
      if (sig === r.last) continue;
      r.last = sig;
      r.bar.className = 'energy ' + this.energyClass(e);
      r.fill.style.width = e + '%';
      r.txt.textContent = e + '%';
      r.cards.innerHTML = st?.red ? '<i class="cd r"></i>' : st?.yellow ? '<i class="cd y"></i>' : '';
    }
  }

  onLiveRosterClick(id) {
    const eng = this.engine, s = this.state;
    if (eng?.intra || (!eng && s.matchContext()?.intra)) { this.campPencilClick(id); return; }   // v3.31: the pencil, no substitutions
    const row = this.$('live-roster').querySelector(`.r-row[data-id="${id}"]`);
    if (!row || row.classList.contains('disabled')) return;
    const isOn = x => eng ? eng.sides[0].entries.some(e => e.p.id === x) : s.isStarter(x);
    if (!this.liveSel) this.liveSel = id;
    else if (this.liveSel === id) this.liveSel = null;
    else if (!isOn(this.liveSel) && !isOn(id)) this.liveSel = id;   // two bench players: move the selection
    else if (eng && isOn(this.liveSel) === isOn(id)) this.liveSel = id;
    else {
      const a = this.liveSel; this.liveSel = null;
      if (eng) {                      // LIVE substitution
        const outId = isOn(a) ? a : id, inId = outId === a ? id : a;
        const err = eng.substitute(outId, s.player(inId));
        if (err) this.alert(L.t('sub.err.' + err, { m: MatchEngine.MAX_SUBS }), L.t('sub.err.title'), 'error');
      } else {                        // before kick-off: same rules as Team Management
        const err = s.swapPlayers(a, id);
        if (err) this.alert(L.t('team.err.' + err), L.t('team.err.title'), 'error');
        else { this.renderTeam(); this.prepareMatch(); return; }
      }
    }
    this.renderLiveRoster();
  }

  onSub(out, inP) {
    this.radar.substitute(out.id, inP);
    this.renderLiveRoster();
  }

  onHalfTime(eng) {
    if (eng.intra) {   // v3.31: the split window again (3 more swaps, a new pencil); the trial day: the latecomers first
      const cp = this.state.dayState().camp; if (cp) { cp.half = 2; cp.swaps = 0; this.state.save(); }
      this.renderMatchChrome(); this.renderLiveRoster();
      if (this.campLatePending()) this.campLateAsk(() => this.campMatch.open()); else this.campMatch.open();
      return;
    }
    const [a, b] = eng.sides;
    this.$('ht-score').textContent = `${L.team(a.name).replace(' U-14', '')}  ${a.score} - ${b.score}  ${L.team(b.name)}`;
    this.$('ht-banner').hidden = false;
    this.renderMatchChrome();
    this.renderAssistant(eng);
  }
  resumeMatch() {
    if (!this.engine || !this.engine.paused) return;
    this.$('ht-banner').hidden = true;
    this.engine.resume();
    this.renderMatchChrome();
  }

  /* ---------- MATCH: assistant coach (right column, v1.1) ---------- */
  assistantMessages(eng) {
    if (eng?.intra || (!eng && this.state.matchContext?.()?.intra)) return [{ key: eng?.finished ? 'asst.ft' : 'camp.asst', pr: 10 }];   // v3.31: nothing to manage — watch
    if (!eng) return this.state.phase === 'matchday' ? [{ key: 'asst.pre', pr: 10 }] : [];
    if (eng.finished) return [{ key: 'asst.ft', pr: 10 }];
    const [us, them] = eng.sides;
    const mine = us.entries.map(e => e.p).filter(p => !eng.sentOff.has(p.id));
    const en = p => Math.round(eng.energy.get(p.id) ?? 100);
    const st = p => eng.stats.get(p.id);
    const msgs = [];
    if (eng.paused) msgs.push({ key: 'asst.ht', vars: { t: mine.filter(p => en(p) < 45).length, c: mine.filter(p => st(p).yellow).length }, pr: 100 });
    mine.slice().sort((a, b) => en(a) - en(b)).slice(0, 2).forEach((p, i) => {
      const e = en(p);
      if (e < ENERGY.EXHAUSTED) msgs.push({ key: 'asst.exhausted', vars: { n: p, e }, pr: 90 - i });
      else if (e < 45) msgs.push({ key: 'asst.tiring', vars: { n: p, e }, pr: 45 - i });
    });
    mine.filter(p => st(p).yellow && !st(p).red).forEach(p => msgs.push({ key: 'asst.yellow', vars: { n: p }, pr: 80 }));
    if (us.players.some(p => eng.sentOff.has(p.id))) msgs.push({ key: 'asst.red', vars: { k: mine.length }, pr: 85 });
    const diff = us.score - them.score;
    if (diff < 0 && this.mentality !== 'attack') msgs.push({ key: eng.minute >= 70 ? 'asst.losingLate' : 'asst.losing', pr: eng.minute >= 70 ? 78 : 70 });
    if (diff > 0 && eng.minute >= 70 && this.mentality !== 'defend') msgs.push({ key: 'asst.protect', pr: 60 });
    if (eng.minute >= 15) {
      const t = eng.teamTotals(0), passes = t.passOk + t.passFail;
      const total = eng.possTicks[0] + eng.possTicks[1] || 1, share = Math.round(eng.possTicks[0] / total * 100);
      if (passes >= 20 && t.passOk / passes < 0.55) msgs.push({ key: 'asst.sloppy', vars: { r: Math.round(t.passOk / passes * 100) }, pr: 35 });
      if (share < 38) msgs.push({ key: 'asst.possession', vars: { p: share }, pr: 30 });
    }
    if (!msgs.length) msgs.push({ key: 'asst.good', pr: 0 });
    return msgs.sort((a, b) => b.pr - a.pr).slice(0, 3);
  }
  renderAssistant(eng) {
    const msgs = this.assistantMessages(eng);
    const html = msgs.map((m, i) => {
      const vars = {};
      for (const k in (m.vars || {})) vars[k] = esc(this.v(m.vars[k]));
      const lvl = m.pr >= 75 ? 'hi' : m.pr >= 45 ? 'mid' : 'lo';
      return `<div class="asst-msg ${lvl}${i === 0 ? ' top' : ''}"><span class="ic">${lvl === 'lo' ? 'i' : '!'}</span>${L.t(m.key, vars)}</div>`;
    }).join('');
    if (html !== this.asstHtml) { this.$('asst').innerHTML = html; this.asstHtml = html; }
  }
  get matchOpen() { return this.live || this.state.phase === 'matchday' || this.state.phase === 'post'; }
  get notesOpen() { return this.state.phase === 'post' && this.state.notebookUnlocked && !!this.state.lastReport; }
  /** v3.25: the Notebook's "Locker room" tab is there between matches too (the match tab stays locked). */
  get notesAvail() { return this.notesOpen || (!!this.state.bonds && !this.state.noSquad); }

  show(view) {
    if (this.swapHoverId) { this.swapHoverId = null; this.applySwapHover(); }   // v3.10: switching screens clears the swap hover
    if (this.modalLock) return;   // v3.5: the Match Summary decides where we go next
    if (view === 'notes' && !this.notesAvail) { this.alert(L.t('dlg.nbLocked'), L.t('dlg.nbTitle'), 'warn'); return; }
    if (view === 'notes' && !this.notesOpen) this.nbTab = 'locker';   // v3.25: between matches the Notebook opens on "Locker room"
    if (view === 'match' && !this.matchOpen) { this.alert(L.t('dlg.noMatch'), L.t('nav.match'), 'warn'); return; }
    if (view === 'table' && this.state.camp?.open) view = 'dash';   // v3.31: the League opens with the season registration
    if (view === 'desktop' && !this.canShowDesktop()) return;   // v3.33.1
    if (view === 'desktop' && this.view !== 'desktop') this.lastView = this.view;
    this.view = view;
    const scenes = { dash: 'scene-office', team: 'scene-squad', match: 'scene-match', table: 'scene-table', notes: 'scene-notes', readme: 'scene-office' };
    const scene = view === 'desktop' ? 'scene-office' : scenes[view];   // v3.33.1: the empty desktop = the office wallpaper
    // several views can share one backdrop (readme uses the office): compare by scene id, not by view name
    for (const id of new Set(Object.values(scenes))) this.$(id).classList.toggle('active', id === scene);
    for (const v of Object.keys(scenes)) this.$('win-' + v).classList.toggle('open', v === view);
    document.querySelectorAll('.tk[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    const desk = this.$('btn-desk');
    desk.classList.toggle('active', view === 'desktop'); desk.setAttribute('aria-pressed', String(view === 'desktop'));
    if (view === 'notes' && this.notesOpen) { this.$('tk-notes').classList.remove('alert'); this.markNotebookSeen(); this.autoOpenPost(); }   // v3.18; v3.23
    if (view === 'match') this.$('tk-match').classList.remove('alert');
    if (view === 'table') this.renderTable();
    if (view === 'dash') this.renderDash();
  }

  /** v3.33.1: "Show Desktop" (Win98) — every main window is minimized, the game state is untouched; windows come back through
      the desktop icons, the taskbar, or a second press (→ the window that was open). Read-only cards (player / team) close;
      any other dialog on top (an event choice, REVIEW / AFTER_GAME, the Match Summary, a story screen, the planner…) blocks it. */
  toggleDesktop() {
    if (this.view !== 'desktop') { this.show('desktop'); return; }
    const v = this.lastView;   // the window may have closed meanwhile (a match ended, the Notebook locked)
    const ok = v && v !== 'desktop' && !(v === 'match' && !this.matchOpen) && !(v === 'notes' && !this.notesAvail);
    this.show(ok ? v : 'dash');
  }
  canShowDesktop() {
    if (this.modalLock) return false;
    const LAYERS = '.modal-layer, .pinfo-layer, .talk-layer, .draft-layer, .arrival-layer, .creg-layer, .story-view, .briefing-layer, .planner-layer, .review-layer, .locker-layer';
    const open = [...document.querySelectorAll(LAYERS)].filter(el => !el.hidden && el.id !== 'pinfo-layer' && el.id !== 'troster-layer');
    if (open.length) return false;
    this.profile.close(); this.teamCard.close();
    return true;
  }

  /** v3.23: the post-match window (AFTER_GAME after a draw / loss, REVIEW after a win) opens by itself, once per match, when the
      Notebook is first shown AFTER the Coach's Word (a Quick Sim with the word still owed waits: the coach may still give it).
      One rule for all three results. The Notebook button / [ CONTINUE ] stay as the way back; a reload does not re-open it. */
  autoOpenPost() {
    const s = this.state, rep = s.lastReport;
    if (s.phase !== 'post' || !rep || this.autoOpenedFor === rep || s.talkPending) return;
    if (this.firePostEvent('open')) return;   // v3.27: "It's your fault" comes first
    if (!s.afterPending && !s.reviewPending) return;
    if (s.afterPending ? this.autoAfter : this.autoReview) return;   // auto-play / smoke decide by themselves at [ CONTINUE ]
    this.autoOpenedFor = rep;
    if (s.afterPending) this.afterView.open(); else this.reviewView.open();
    this.renderDash();
  }

  /** v3.31.2: tray speaker → Win98-style volume popup (slider + Mute). Settings live in Sfx (localStorage). */
  bindSound() {
    const btn = this.$('btn-snd'), pop = this.$('snd-pop'), vol = this.$('snd-vol'), mute = this.$('snd-mute'), val = this.$('snd-val');
    const sync = () => {
      vol.value = Sfx.volume; val.textContent = Sfx.volume; mute.checked = Sfx.muted;
      btn.classList.toggle('muted', Sfx.muted);
      btn.title = L.t(Sfx.muted ? 'snd.trayOff' : 'snd.tray');
      btn.setAttribute('aria-label', btn.title);
    };
    const open = on => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) { sync(); vol.focus(); } };
    btn.addEventListener('click', e => { e.stopPropagation(); open(pop.hidden); });
    vol.addEventListener('input', () => { Sfx.volume = vol.value; sync(); });
    vol.addEventListener('change', () => Sfx.play('click'));   // a sample at the new level
    mute.addEventListener('change', () => { Sfx.muted = mute.checked; sync(); });
    document.addEventListener('click', e => { if (!pop.hidden && !e.target.closest('#snd-pop, #btn-snd')) open(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { open(false); btn.focus(); } });
    Sfx.onChange(sync);
    this.syncSound = sync;
    sync();
  }

  alert(html, title, icon = 'info', buttons) { this.profile?.close(); this.teamCard?.close(); this.modal.show({ title, html, icon, buttons }); }

  /** Match / Notebook only exist in the navigation while the calendar has unlocked them. */
  syncLocks() {
    const m = this.matchOpen, n = this.notesAvail;   // v3.25: the "Locker room" tab keeps the Notebook in the navigation
    for (const id of ['tk-match', 'icon-match', 'sm-match']) this.$(id).hidden = !m;
    for (const id of ['tk-notes', 'icon-notes', 'sm-notes']) this.$(id).hidden = !n;
    this.$('dyn-sep').hidden = !(m || n);
    if ((this.view === 'match' && !m) || (this.view === 'notes' && !n)) this.show('dash');
    this.$('tray-date').textContent = fmtDate(this.cal.date, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /* ---------- JUICE: screen shake + CRT surge (triggered by the pitch renderer) ---------- */
  shake() {
    if (REDUCED_MOTION) return;
    const el = this.$('win-match').querySelector('.match-body');
    el.classList.remove('screen-shake'); void el.offsetWidth; el.classList.add('screen-shake');
    clearTimeout(this.shakeT); this.shakeT = setTimeout(() => el.classList.remove('screen-shake'), 300);
  }
  flash(tone = 'goal') {
    const el = this.$('surge');
    el.className = 'surge'; void el.offsetWidth; el.classList.add('surge-go', tone);
    clearTimeout(this.flashT); this.flashT = setTimeout(() => { el.className = 'surge'; }, 400);
  }

  /* ---------- README.TXT: version history ---------- */
  renderReadme() {
    const lang = L.code;
    const line = '='.repeat(52);
    this.$('btn-ver').textContent = 'v' + APP_VERSION;
    const coach = this.state.coachName?.();   // v3.30
    this.$('readme-body').innerHTML = `
      <div class="np-head">YOUTH ACADEMY MANAGER — ${L.t('readme.head')}
${L.t('readme.current', { v: APP_VERSION })}${coach ? '\n' + esc(L.t('readme.coach', { n: coach, c: L.team(this.state.clubName || CLUB_NAME) })) : ''}
${line}</div>` + PATCH_NOTES.map((n, i) => `
      <section class="np-ver${i === 0 ? ' latest' : ''}">
        <h3>v${n.v} — “${esc(n.name[lang])}”${i === 0 ? ` <span class="np-new">${L.t('readme.new')}</span>` : ''}</h3>
        <ul>${n[lang].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      </section>`).join('') + `<div class="np-foot">${line}\n${L.t('readme.foot')}</div>`;
    this.$('readme-status').textContent = L.t('readme.status', { v: APP_VERSION, n: PATCH_NOTES.length });
  }

  /** After an update, offer the patch notes once. */
  checkUpdateNotice() {
    let seen = null;
    try { seen = localStorage.getItem('yam_seen_version'); localStorage.setItem('yam_seen_version', APP_VERSION); } catch (e) {}
    if (seen === APP_VERSION || this.state.phase === 'intro') return;   // v3.30: a new game starts with the story, not the patch notes
    this.alert(L.t('update.text', { v: APP_VERSION }), L.t('update.title'), 'info', [
      { label: L.t('update.open'), primary: true, onClick: () => this.show('readme') },
      { label: L.t('modal.later') },
    ]);
  }

  /* ---------- DASHBOARD ---------- */
  seasonVars() { return { y: this.state.season, z: String(this.state.season + 1).slice(2) }; }

  renderDash() {
    if (this.state.phase === 'wait') { this.renderWait(); return; }   // v3.30
    if (this.state.noSquad) return;   // v3.1
    const s = this.state, lg = s.league, phase = s.phase;
    const date = this.cal.date;

    // LEFT: next event with a big opponent badge
    const ev = this.cal.nextEvent();
    const ctx = s.matchContext();
    if (ev) {
      const n = daysBetween(date, ev.date);
      const when = n <= 0 ? `<span class="today">${L.t('dash.today')}</span>` : n === 1 ? L.t('dash.tomorrow') : L.t('dash.inDays', { n });
      let sub = '', badge = emblemHTML(lg.team(0), 'lg');
      if (ev.type === 'friendly' && s.campIntra(ev)) {   // v3.31: the camp's internal match
        sub = `<span class="tag t-intra">${L.t('camp.tag')}</span> ` + L.t('ev.intra.sub', { date: fmtDate(ev.date, { weekday: 'short', day: 'numeric', month: 'short' }) });
      } else if (ev.type === 'friendly' && ctx?.friendly && ctx.ev.id === ev.id) {   // v3.29
        badge = emblemHTML(ctx.opp, 'lg');
        sub = `<span class="tag t-friendly">${L.t('fr.tag')}</span> ` + L.t('ev.friendly.sub', { date: fmtDate(ev.date, { weekday: 'short', day: 'numeric', month: 'short' }), f: ctx.opp.formation });
      } else if (ev.type === 'match' && ctx) {
        badge = emblemHTML(ctx.opp, 'lg');
        sub = `<span class="tag t-${ctx.venue}">${L.t('venue.' + ctx.venue)}</span> `
          + L.t('ev.match.sub', { date: fmtDate(ev.date, { weekday: 'short', day: 'numeric', month: 'short' }), pos: lg.position(ctx.opp.id), f: ctx.opp.formation });
      }
      this.$('next-event').innerHTML = `
        <div class="ne-row">${badge}<div class="ne-date"><div class="ev-when">${when}</div>
          <div class="ne-day">${fmtDate(ev.date, { day: 'numeric' })}</div>
          <div class="ne-month">${fmtDate(ev.date, { weekday: 'short', month: 'short' })}</div></div></div>
        <div class="ev-title">${this.cal.label(ev)}</div>
        <div class="ev-sub">${sub}</div>`;
    } else {
      this.$('next-event').innerHTML = `<div class="ne-row">${emblemHTML(lg.team(0), 'lg')}</div><div class="ev-title">${L.t('dash.none')}</div>`;
    }
    this.$('cal-legend').innerHTML = [...(s.calendar.trial ? ['trial'] : []), ...(s.calendar.events.some(e => s.campIntra(e)) ? ['intra'] : []), ...(s.calendar.events.some(e => e.type === 'friendly' && !s.campIntra(e)) ? ['friendly'] : []), 'match', 'W', 'D', 'L', 'training', 'rest', 'today']
      .map(k => `<li><i class="sw sw-${k}"></i>${L.t('cal.lg.' + k)}</li>`).join('');

    // club panel
    const row = s.userRow();
    const avg = Math.round(s.squad.reduce((a, p) => a + p.energy, 0) / s.squad.length);
    const tired = s.squad.filter(p => p.energy < ENERGY.TIRED).length;
    this.$('club-kv').innerHTML = `
      <dt>${L.t('dash.record')}</dt><dd>${L.t('dash.recordVal', row)}</dd>
      <dt>${L.t('dash.form')}</dt><dd>${this.formChips(row.form) || '—'}</dd>
      <dt>${L.t('dash.formation')}</dt><dd>${s.formation}</dd>
      <dt>${L.t('dash.rep')}</dt><dd class="rep-mini">${['board', 'parents', 'squad'].map(k => `<span title="${esc(L.t('rep.' + k))}">${L.t('rep.short.' + k)} <b>${s.rep[k]}</b></span>`).join(' ')}</dd>
      <dt>${L.t('dash.budget')}</dt><dd class="money${s.budget < 0 ? " debt" : ""}">${money(s.budget)}</dd>
      <dt>${L.t('dash.energy')}</dt><dd${tired ? ' class="warn"' : ''}>${L.t('dash.energyVal', { a: avg, t: tired })}</dd>`;

    // main action button
    const btn = this.$('btn-sim');
    const blk = this.dayBlockers()[0];
    btn.disabled = this.cal.running || this.live || this.events.active;
    btn.classList.toggle('pulse', phase === 'matchday' || phase === 'post');
    if (this.cal.running) btn.innerHTML = L.t('dash.simming');
    else if (phase === 'calendar') btn.innerHTML = L.t({ kassa: 'dash.kassa', briefing: 'dash.startDay', week: 'dash.planWeek', locker: 'dash.toLocker' }[blk] || 'dash.continue');   // v3.13 / v3.15
    else if (phase === 'matchday' && !s.dayState().briefed) btn.innerHTML = L.t('dash.startDay');
    else if (phase === 'matchday' && !s.dayState().locker?.done) btn.innerHTML = L.t('dash.startMatchDay');
    else if (phase === 'matchday') btn.innerHTML = L.t('dash.goMatch');
    else if (phase === 'post') btn.innerHTML = L.t('dash.close');
    else btn.innerHTML = L.t('dash.newSeason', { y: s.season + 1, z: String(s.season + 2).slice(2) });
    this.renderToday();   // v2.5
    this.$('sim-hint').innerHTML = phase === 'seasonEnd'
      ? L.t('dash.hint.seasonEnd', { pos: lg.position(0), pts: row.pts })
      : L.t('dash.hint.' + phase, { n: ENERGY.DAILY_REST });

    // CENTER: month grid + diary
    this.renderCalendar();
    this.renderTicker();

    // RIGHT: latest played matchday (or the first fixtures before any game), then the top 5
    const last = lg.playedMatchdays();
    const md = last || 1;
    this.$('md-fx-label').textContent = L.t(last ? 'dash.results' : 'dash.thisMd', { md });
    this.$('md-fixtures').innerHTML = lg.fixturesOf(md).map(f => this.fixtureHTML(f)).join('');
    this.renderMiniTable();

    this.$('dash-status').textContent = L.t('dash.status.' + phase);
    this.$('dash-season').textContent = `${L.t('dash.season', this.seasonVars())} · v${APP_VERSION}`;
    this.syncLocks();
  }

  /* ---------- v1.6 CALENDAR GRID (month view, Sunday first) ---------- */
  viewMonth() { return this.calMonth || this.cal.date.slice(0, 7); }      // 'YYYY-MM'; null = follow the current date
  shiftMonth(ym, k) { const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); }

  /** Everything the calendar knows about one day (done events included). */
  dayInfo(iso) {
    const s = this.state, lg = s.league;
    const ev = s.calendar.events.find(e => e.date === iso);
    if (ev?.type === 'match') {
      const f = lg.userFixture(ev.md), home = f.home === 0;
      const opp = lg.team(home ? f.away : f.home);
      let res = null;
      if (lg.played(f)) { const gf = home ? f.hg : f.ag, ga = home ? f.ag : f.hg; res = { r: gf > ga ? 'W' : gf < ga ? 'L' : 'D', gf, ga }; }
      return { kind: 'match', ev, f, opp, venue: home ? 'home' : 'away', res };
    }
    if (ev?.type === 'friendly' && s.campIntra(ev)) return { kind: 'intra', ev, trial: iso === s.calendar.trial };   // v3.31: Bibs vs Shirts (no result chip)
    if (ev?.type === 'friendly') return { kind: 'friendly', ev, opp: lg.team(ev.opp), venue: 'home', res: ev.res || null };   // v3.29 (the score only in the diary)
    if (iso === s.calendar.trial) return { kind: 'trial' };   // v3.30: the trial Saturday (circled in marker)
    if (s.noSquad) return { kind: 'off' };
    const start = s.seasonStartDate();
    const end = s.calendar.events[s.calendar.events.length - 1]?.date;
    if (!(start && iso >= start && iso <= end)) return { kind: 'off' };
    return { kind: this.trainedOn(iso) ? 'training' : 'rest' };   // v2.4 → v3.13: the weekly plan
  }
  /** v3.13: our training day — the current week's plan; earlier weeks from the diary (future weeks are not planned yet). */
  trainedOn(iso) {
    const s = this.state;
    if (s.isOurTraining(iso)) return true;
    return iso < s.weekState().start && s.diary.some(d => d.date === iso && /^cal\.training/.test(d.key));
  }

  renderCalendar() {
    const ym = this.viewMonth(), today = this.cal.date;
    const first = ym + '-01', lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;   // v2.4: Monday-first week
    const days = daysBetween(first, this.shiftMonth(ym, 1) + '-01');
    this.$('cal-month').textContent = fmtDate(first, { month: 'long', year: 'numeric' });
    this.$('cal-today').textContent = fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' });
    const wd = Array.from({ length: 7 }, (_, i) => `<div class="cal-wd${i >= 5 ? ' we' : ''}">${fmtDate(isoAdd('2002-09-02', i), { weekday: 'short' })}</div>`).join('');   // 2002-09-02 = Monday
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const n = i - lead + 1;
      if (i >= 35 && n > days) break;
      if (n < 1 || n > days) { cells += '<div class="cal-day out"></div>'; continue; }
      const iso = `${ym}-${String(n).padStart(2, '0')}`, d = this.dayInfo(iso);
      const cls = ['cal-day', d.kind, iso === today ? 'today' : '', iso < today ? 'past' : '', d.res ? 'r-' + d.res.r : ''].filter(Boolean).join(' ');
      let body = '';
      if (d.kind === 'intra') {   // v3.31
        body = `${d.trial ? '<svg class="cd-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M10 55 C 6 22, 42 5, 64 10 S 98 38, 90 62 S 55 96, 32 90 S 2 68, 14 36"/></svg>' : ''}<div class="cd-ev"><span class="cd-tag t-intra">${L.t('cal.intra')}</span></div>
          <div class="cd-opp">${esc(L.t('cal.intraSub'))}</div>`;
      } else if (d.kind === 'friendly') {   // v3.29
        body = `<div class="cd-ev">${emblemHTML(d.opp, 'xs')}<span class="cd-tag t-friendly">${L.t('cal.fr')}</span></div>
          <div class="cd-opp">${esc(L.team(d.opp.name))}</div>`;
      } else if (d.kind === 'match') {
        const tag = d.res ? `${d.res.gf}-${d.res.ga}` : `${L.t('cal.md')}${d.ev.md}`;
        body = `<div class="cd-ev">${emblemHTML(d.opp, 'xs')}<span class="cd-tag ${d.res ? 't-' + d.res.r : 't-match'}">${tag}</span></div>
          <div class="cd-opp">${esc(L.team(d.opp.name))}</div>`;
      } else if (d.kind === 'trial') {   // v3.30
        body = `<svg class="cd-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M10 55 C 6 22, 42 5, 64 10 S 98 38, 90 62 S 55 96, 32 90 S 2 68, 14 36"/></svg><div class="cd-trial">${L.t('cal.trial')}</div>`;
      } else if (d.kind === 'rest') body = '<div class="cd-rest"></div>';
      else if (d.kind === 'training') body = `<div class="cd-cone" aria-hidden="true"></div><div class="cd-tr">${L.t('cal.trShort')}</div>`;
      cells += `<div class="${cls}" data-date="${iso}" role="gridcell" tabindex="-1" title="${esc(this.dayText(iso, d))}"><span class="cd-n">${n}</span>${body}</div>`;
    }
    this.$('cal-grid').innerHTML = wd + cells;
    const span = this.state.calendar.events;
    this.$('cal-prev').disabled = span.length && this.shiftMonth(ym, -1) < span[0].date.slice(0, 7);
    this.$('cal-next').disabled = span.length && this.shiftMonth(ym, 1) > span[span.length - 1].date.slice(0, 7);
  }

  dayText(iso, d = this.dayInfo(iso)) {
    const when = fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' });
    if (d.kind === 'intra') return `${when}: ` + L.t('cal.info.intra');   // v3.31
    if (d.kind === 'friendly') return `${when}: ` + L.t('cal.info.friendly', { o: L.team(d.opp.name) });   // v3.29
    if (d.kind === 'trial') return `${when}: ` + L.t('cal.info.trial');   // v3.30
    if (d.kind === 'match') return `${when}: ` + L.t(d.res ? 'cal.info.played' : 'cal.info.match',
      { md: d.ev.md, o: L.team(d.opp.name), v: L.t('venue.' + d.venue), x: d.res?.gf, y: d.res?.ga });
    return `${when}: ` + L.t({ rest: 'cal.info.rest', training: 'cal.info.training' }[d.kind] || 'cal.info.off', { n: ENERGY.DAILY_REST, d: TRAINING.DRAIN, s: TRAINING.SHARP });
  }

  pickDay(iso) {
    this.$('cal-grid').querySelectorAll('.cal-day.sel').forEach(c => c.classList.remove('sel'));
    this.$('cal-grid').querySelector(`[data-date="${iso}"]`)?.classList.add('sel');
    this.$('dash-status').textContent = this.dayText(iso);
  }

  renderMiniTable() {
    const rows = this.state.league.table();
    const top = rows.slice(0, 5), mi = rows.findIndex(r => r.team.user);
    const tr = (r, i) => `<tr class="${r.team.user ? 'me' : ''}${i === 0 && r.p ? ' lead' : ''}"><td class="c pos-n">${i + 1}</td>
      <td class="tm"><div class="tm-in">${emblemHTML(r.team, 'xs')}<span>${esc(L.team(r.team.name))}</span></div></td><td class="c">${r.p}</td>
      <td class="c">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="c pts">${r.pts}</td></tr>`;
    this.$('mini-table').innerHTML = `<tr class="hd"><th class="c">${L.t('table.pos')}</th><th>${L.t('table.team')}</th><th class="c">${L.t('table.p')}</th><th class="c">${L.t('table.gd')}</th><th class="c">${L.t('table.pts')}</th></tr>`
      + top.map(tr).join('') + (mi >= 5 ? `<tr class="gap"><td colspan="5">⋯</td></tr>` + tr(rows[mi], mi) : '');
  }

  renderTicker() {
    const t = this.$('ticker');
    t.innerHTML = this.state.diary.slice(-40).map(d =>
      `<div class="tk-line ${d.cls || ''}"><span class="d">${fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>${esc(this.entryText({ ...d, r: 0 }))}</div>`).join('');
    t.scrollTop = t.scrollHeight;
  }

  formChips(form) { return form.map(r => `<span class="fc ${r}">${L.t('res.' + r)}</span>`).join(''); }

  fixtureHTML(f) {
    const lg = this.state.league;
    const me = f.home === 0 || f.away === 0;
    const score = lg.played(f) ? `${f.hg} - ${f.ag}` : 'vs';
    const H = lg.team(f.home), A = lg.team(f.away);
    return `<div class="fx${me ? ' me' : ''}"><span class="h">${esc(L.team(H.name))}${emblemHTML(H, 'xs')}</span><b>${score}</b><span class="a">${emblemHTML(A, 'xs')}${esc(L.team(A.name))}</span></div>`;
  }

  /** The one big button on the Dashboard changes with the phase of the matchday loop. */
  onDashAction() {
    const phase = this.state.phase;
    if (phase === 'wait') { this.toSaturday(); return; }   // v3.30: [ TO SATURDAY ]
    if (phase === 'matchday') { if (!this.state.dayState().locker?.done) this.locker.open(); else this.show('match'); return; }   // v2.6
    if (phase === 'post') { this.closeMatchday(); return; }
    if (phase === 'seasonEnd') {
      this.state.newSeason(this.state.season + 1);
      this.cal.attach(this.state.calendar);
      this.engine = null; this.tableMd = null;
      this.prepareMatch(); this.renderAll();
      return;
    }
    if (this.events.active) { this.events.open(); return; }   // a dilemma is still waiting for an answer
    const blk = this.dayBlockers()[0];
    if (blk === 'register') { this.campReg.open(); return; }    // v3.31: the deadline — the season registration can't be skipped
    if (blk === 'kassa') { this.kassa.open(); return; }         // v3.15: KASSA.EXE at the month's first stop
    if (blk === 'briefing') { this.briefing.open(); return; }   // v2.8: START DAY → morning briefing
    if (blk === 'week') { this.planner.open(); return; }        // v3.13: PLANNER.EXE until the week is confirmed
    if (blk === 'locker') { this.locker.open(); return; }       // v2.6: back to the locker room
    this.continueDays();   // v3.13: [ CONTINUE ] — empty days pass by themselves
  }

  /* ---------- v3.13 WEEKLY LOOP: plan on Monday → [ CONTINUE ] skips empty days → stops ----------
     Stops: the week is not confirmed (Monday), a planned training, the match day, any fired event. */
  /** Is today a day the coach has to look at? (calendar phase only; match days stop through the calendar itself) */
  isStopDay() {
    const s = this.state;
    return s.phase === 'calendar' && (!s.weekState().confirmed || s.isOurTraining(s.calendar.date) || s.campDeadlineDue());   // v3.31: the registration deadline
  }
  /** Mandatory tasks that block [ CONTINUE ] on a stop day: briefing → weekly plan → locker room. */
  dayBlockers() {
    const s = this.state, out = [];
    if (!this.isStopDay()) return out;
    if (s.campDeadlineDue()) { out.push('register'); return out; }   // v3.31: Fri before matchday 1 — first of all
    if (!s.weekState().confirmed) { out.push('week'); return out; }   // v3.17: Monday — briefing + cash desk live inside PLANNER.EXE
    if (s.kassaDue()) { out.push('kassa'); return out; }   // v3.15: the month's first stop opens with the cash desk
    if (!s.dayState().briefed) { out.push('briefing'); return out; }   // v2.8: START DAY → morning briefing
    if (!s.weekState().confirmed) { out.push('week'); return out; }   // v3.13: [ CONFIRM WEEK ]
    if (s.isOurTraining(s.calendar.date) && !s.dayState().locker?.done) out.push('locker');   // v2.6: locker room first
    return out;
  }
  /** [ CONTINUE ]: process today, then every empty day (routine + evening events) until the next stop. */
  continueDays() {
    const s = this.state;
    if (this.cal.running || s.phase !== 'calendar' || this.events.active || this.dayBlockers().length) { this.renderDash(); return; }
    s.autoFees = false;   // (auto-sim only)
    s.away = s.away || [];   // diary lines from here on go to the next morning briefing ("while you were away")
    this.contLoop(40);
  }
  /** The CONTINUE loop. v3.17: a training day's result opens at once (TRAINING REPORT); [ OK ] resumes the loop. */
  contLoop(guard) {
    const s = this.state;
    for (; guard > 0; guard--) {
      const trained = s.isOurTraining(s.calendar.date);
      const r = this.cal.step();
      if (r.stopped) { this.cal.types[r.stopped.type]?.onArrive?.(r.stopped); return; }   // safety: today was already a match day
      for (const info of r.infos) s.addDiary({ date: r.date, ...info });
      this.calMonth = null;
      s.save();
      if (trained && !(this.skipReports ?? window.YAM_SKIP_REPORTS) && this.briefing.openReport(r.date, () => { if (this.contAfter(r.date)) this.contLoop(guard - 1); })) { this.renderAll(); return; }
      if (!this.contAfter(r.date)) return;
    }
    this.renderAll();
  }
  /** After a processed day: evening events, the next morning, a stop day. true = keep skipping. */
  contAfter(date) {
    if (this.cal.nextEvent() && this.events.roll(date, { resume: false, cont: true })) { this.renderAll(); return false; }   // stop: an event
    if (!this.nextMorning()) return false;                                                 // stop: match day / season over
    if (this.state.campDeadlineDue() && !this.autoPolicy) { this.renderAll(); this.campReg.open(); return false; }   // v3.31: the registration deadline
    if (this.isStopDay()) { this.renderAll(); this.briefing.open(); return false; }        // stop: plan / training
    return true;
  }
  endDay() { this.continueDays(); }   // pre-v3.13 name (DEBUG / tests)
  /** A new morning: absences forgotten; a match day arrives at once (→ false), the season may end (→ false). */
  nextMorning() {
    const s = this.state;
    s.clearDayStatus();   // v2.6: yesterday's absences are forgotten
    if (s.phase === 'calendar' && this.cal.blockingToday()) {
      const r = this.cal.step();
      if (r.stopped) { this.cal.types[r.stopped.type]?.onArrive?.(r.stopped); return false; }
    }
    if (s.phase === 'calendar' && !this.cal.nextEvent()) { s.phase = 'seasonEnd'; s.save(); this.renderAll(); return false; }
    s.timeTick();   // v3.32: time.date / time.week / time.month (+ the health scan)
    return true;
  }
  /** After an evening event. cont = it stopped a [ CONTINUE ] run → keep skipping empty days to the next stop. */
  morning({ cont = false } = {}) {
    if (!this.nextMorning()) return;
    if (cont && this.isStopDay()) { this.renderAll(); this.briefing.open(); return; }
    if (cont && !this.dayBlockers().length) { this.continueDays(); return; }
    this.renderAll();
  }
  /** v3.15: after KASSA.EXE — on with the day: the match-day locker, or the next blocker (briefing → plan → locker). */
  resumeStop() {
    const s = this.state;
    if (s.phase === 'matchday') { this.locker.open(); return; }
    const b = this.dayBlockers()[0];
    if (b === 'briefing') this.briefing.open(); else if (b === 'week') this.planner.open(); else if (b === 'locker') this.locker.open(); else this.renderAll();
  }
  /** v3.13: auto-sim / tests — an unconfirmed week gets Tue + Thu Match Practice and is confirmed.
      v3.15: a new month's cash desk is confirmed with the normal fee.
      v3.21: under a policy (ui.autoPolicy) the cash desk goes through policyPick and the week gets POLICY.DAYS[policy]. */
  autoPlan() {
    const s = this.state, pol = this.autoPolicy;
    if (s.kassaDue()) {
      const lv = FINANCE.FEE_LEVELS, i = pol ? this.policyPick('kassa', lv.map(k => ({ key: k, def: k === FINANCE.DEFAULT_LEVEL }))) : lv.indexOf(FINANCE.DEFAULT_LEVEL);
      s.confirmKassa(lv[i]);
    }
    const w = s.weekState();
    if (w.confirmed) return;
    for (const k of pol ? POLICY.DAYS[pol] : WEEK.DEFAULT_DAYS) s.setWeekPlan(k, WEEK.DEFAULT_REGIME);
    if (pol) this.noteChoice('plan', 0, [{}], null, pol === 'first');   // the week is confirmed as it stands
    s.confirmWeek();
  }
  /** A new academy from scratch (Start menu → New game; v3.32: also "Season over" → New game). */
  resetGame() {
    this.cal.stop();
    this.state.reset(); this.cal.attach(this.state.calendar);
    this.engine = null; this.selected = null; this.tableMd = null;
    this.prepareMatch(); this.renderAll(); this.show('dash');
    if (this.state.noSquad) this.story.resume();   // v3.1: back to the Yard Match (v3.30: to the story)
  }
  /** v2.6: after a coach-initiated dialogue (office / roll call) the same day simply goes on. */
  afterManualEvent() { this.renderAll(); this.profile.tick(); if (this.locker?.isOpen) this.locker.maybeRequest(500); }   // v3.6: the next locker request waits its turn
  /** v2.5 debug / tests: the old non-stop simulation to the next match (Match Practice on training days).
      v3.21: autoSim({ policy }) — a scripted coach (POLICY.NAMES): every choice goes through policyPick(), the calendar runs fast,
      and one call moves the game one stop on: calendar → match day → Quick Sim → post-match windows → closed matchday.
      No policy = the old behaviour (DEBUG button, smoke). test/policy.js calls it in a loop. */
  autoSim({ policy = null } = {}) {
    const s = this.state;
    this.autoPolicy = POLICY.NAMES.includes(policy) ? policy : null;
    s.campNewbieAuto = this.autoPolicy ? () => this.campNewbiePolicy() : null;   // v3.31.1: a newcomer on a training day without the locker window
    if (this.autoPolicy) { this.policyStep(); return; }
    if (s.phase === 'post' && s.afterPending) { s.afterAuto(); this.afterView.close(); }   // v3.20: loss → first remark + keep, draw → praise
    if (s.phase === 'post' && s.reviewPending) { s.reviewPick(0); this.reviewView.close(); }   // v3.19: auto mode takes the first card
    if (s.phase === 'calendar' && !this.events.active) this.runCalendar();
  }
  /** v3.21: one policy step (see autoSim). */
  policyStep() {
    const s = this.state;
    if (this.events.active) { this.events.view.autoPick(); return; }
    if (s.phase === 'post') { this.policyPost(); return; }
    if (s.phase === 'matchday') {
      this.modal.close();
      if (!s.dayState().locker?.done) { const lk = s.runLocker(false); lk.done = true; lk.revealed = true; }   // who turned up (no locker window)
      if (s.matchContext()?.intra) {   // v3.31: the internal match — today's split as drawn, the pencil, Quick Sim
        const cp = s.campPrep(); cp.ready = true; cp.quick = true;
        this.policyPencil();
        this.onInstantSim();
        if (s.phase === 'post') this.policyPost();
        return;
      }
      if (['reference', 'greedy', 'overload', 'empty'].includes(this.autoPolicy)) s.oblKeepXI();   // v3.27: the coach keeps his word ("next to him" / "both start")
      this.onInstantSim();
      if (s.phase === 'post') this.policyPost();
      return;
    }
    if (s.phase === 'calendar' && this.policyCampDue()) this.policyRegister();   // v3.31: the season registration
    if (s.phase === 'calendar') { this.policyTalk(); this.runCalendar(); }
  }
  /** v3.25: every policy but `first` has one talk a week (1 AP): "How do you get on with X?" about the pair with the worst known
      note (else a random XI neighbour), then "Who are you mates with?". Straight through the state (the window is the human's). */
  policyTalk() {
    const s = this.state, w = s.weekState();
    if (this.autoPolicy === 'first' || !s.bonds || w.talked || s.ap < TALK.AP || this.events.active) return false;
    const worst = s.squad.flatMap(p => s.squad.filter(q => q.id > p.id).map(q => ({ a: p.id, b: q.id, k: s.knownBond(p.id, q.id) })))
      .filter(x => x.k && x.k.cls === 'bad').sort((x, y) => (x.k.band === 'war' ? 0 : 1) - (y.k.band === 'war' ? 0 : 1) || (y.k.date || '').localeCompare(x.k.date || ''))[0];
    let pair = worst ? [worst.a, worst.b] : null;
    if (!pair) { const nb = s.lineupNeighbours(); pair = nb.length ? nb[Math.floor(seeded(w.start + '#poltalk')() * nb.length)] : null; }
    const kid = pair && s.player(pair[0]);
    if (!kid || s.talkBlock(kid.id)) return false;
    s.spendAP(); w.talked = true;
    (kid.talk ||= {}).last = s.calendar.date;
    const conflict = this.autoPolicy !== 'random' && s.knowsConflict?.(pair[0], pair[1]);   // v3.27: reference asks "What happened between you and X?"
    s.talkAnswer(kid, conflict ? 'what' : 'how', pair[1]); s.talkAnswer(kid, 'mates');
    s.learnTwins(kid);
    const st = (s.stats ||= {}); st.talkAP = (st.talkAP || 0) + TALK.AP;
    s.save();
    return true;
  }
  /** v3.21: after the whistle — Coach's Word (not offered to `first`: Quick Sim never opens the summary), AFTER_GAME, REVIEW, close. */
  policyPost() {
    const s = this.state, pol = this.autoPolicy;
    this.modal.close(); this.summary.close?.();
    if (s.talkPending && pol !== 'first') {
      const keys = TEAM_TALK.KEYS;
      s.applyTeamTalk(keys[this.policyPick('word', keys.map(k => ({ key: k, out: talkOutcome(s.lastReport) })))]);
    }
    if (this.firePostEvent('policy', { anyTalk: true })) return;   // v3.27: the dialogue answers itself (autoPick), the next step goes on
    for (let guard = 0; s.afterPending && guard < 4; guard++) {
      const af = s.after;
      if (af.mode === 'draw') { if (this.policyPick('after', [{ key: 'praise' }, { key: 'listen' }]) === 0) s.afterPraise(); else s.afterListen(); continue; }
      if (af.stage === 'pick') {
        const opts = af.remarks.map((rm, i) => ({ key: 'remark', i })).concat(af.mode === 'loss' ? [{ key: 'skip' }] : []);
        const i = this.policyPick('after', opts);
        if (opts[i].key === 'skip') s.afterSkip(); else s.afterPick(i);
        continue;
      }
      const p = s.afterKid, o = p ? s.rethinkOptions(p) : { remove: [], swap: [], give: [] };   // rethink: the buttons in on-screen order
      const opts = [...o.remove.map(r => ({ key: 'remove', role: r })), ...o.swap.map(x => ({ key: 'swap', role: x.from, to: x.to })),
        ...o.give.map(t => ({ key: 'give', to: t })), { key: 'keep' }];
      const c = opts[this.policyPick('rethink', opts)];
      if (!s.afterRethink(c.key, c.role || null, c.to || null)) s.endAfter();
    }
    if (s.reviewPending) {
      const p = s.player(s.review.pid);
      const opts = s.review.cards.map(c => ({ key: c.type, role: c.role, confirmed: GameState.roleConfirmed(p, c.role) }));
      if (!opts.length || !s.reviewPick(this.policyPick('review', opts))) s.reviewSkip();
    }
    this.afterView.layer.hidden = true; this.reviewView.layer.hidden = true;
    this.closeMatchday();
  }
  /** v3.21: THE choice hook of the scripted coaches. options = the window's buttons in on-screen order ({ enabled: false } = greyed).
      `first` takes the first enabled one; the other policies ask POLICY_PICK[windowId] (null = first enabled). Logged in attention. */
  policyPick(windowId, options) {
    const pol = this.autoPolicy, ok = i => !!options[i] && options[i].enabled !== false;
    const first = options.findIndex((o, i) => ok(i));
    let i = first < 0 ? 0 : first;
    if (pol === 'random' && windowId.startsWith('talk:')) {   // v3.27: a seeded random enabled button in every event dialogue
      const en = options.map((o, j) => j).filter(ok), st = (this._rndN = (this._rndN || 0) + 1);
      if (en.length) i = en[Math.floor(seeded(this.state.calendar.date + '#rndpol#' + windowId + '#' + st)() * en.length)];
    } else if (pol && pol !== 'first') {   // v3.22: greedy overrides a few windows, everything else as reference
      const fn = (pol === 'greedy' && UIController.POLICY_GREEDY[windowId]) || UIController.POLICY_PICK[windowId];
      const r = fn?.(options, this.state); if (r != null && ok(r)) i = r;
    }
    if (windowId === 'kassa' && pol === 'first') i = Math.max(0, options.findIndex(o => o.def));   // "as it is": CONFIRM with the preselected level
    this.noteChoice(windowId, i, options, null);
    return i;
  }
  /** v3.21 reference choices per window (null = the first enabled button). */
  static POLICY_PICK = {
    'camp.newbie': (o, s) => (s.squad.length < CAMP.YES_UNDER ? 0 : 1),   // v3.31.1: "Yes" while the camp is < 20, then "Come on Saturday"
    kassa: o => o.findIndex(x => x.key === FINANCE.DEFAULT_LEVEL),
    word: o => { const out = o[0]?.out; return o.findIndex(x => x.key === (out === 'heavy' ? 'tough' : 'praise')); },   // result-appropriate line
    review: o => { const i = o.findIndex(x => x.confirmed); return i < 0 ? 0 : i; },   // a role his confirmed clues point to, else the first card
    after: () => 0,   // the first remark (draw: praise)
    rethink: o => o.findIndex(x => x.key === 'keep'),
    // v3.22 money offers: refuse the dad and the pool, take the scout's kit money and the showcase; poach → talk to the family (1 AP), else keep
    'talk:dad': o => o.findIndex(x => x.key === 'ev.dad.b'),
    'talk:pool': o => o.findIndex(x => x.key === 'ev.pool.b'),
    'talk:scout': o => o.findIndex(x => x.key === 'ev.scout.a'),
    'talk:scoutvisit': o => o.findIndex(x => x.key === 'ev.scoutvisit.a'),
    'talk:scoutpoach': o => { const t = o.findIndex(x => x.key === 'ev.scoutpoach.b'); return o[t]?.enabled !== false ? t : o.findIndex(x => x.key === 'ev.scoutpoach.a'); },
    'talk:promise': () => 0,   // keep
    'talk:twinmiss': o => { const t = o.findIndex(x => x.key === 'ev.twinmiss.b'); return o[t]?.enabled !== false ? t : o.findIndex(x => x.key === 'ev.twinmiss.c'); },   // v3.25
    // v3.27 conflicts: a [1 AP] option when it can afford one — the cause-matching one first, then the mediator, then the talk
    'talk:clash': o => UIController.firstOk(o, [x => x.hint, x => x.key === 'ev.clash.f', x => x.key === 'ev.clash.b']),
    'talk:blame': o => UIController.firstOk(o, [x => x.key === 'ev.blame.b']),
    'talk:fight': o => UIController.firstOk(o, [x => x.key === 'ev.fight.e', x => x.key === 'ev.fight.b']),
    'talk:envy': o => UIController.firstOk(o, [x => x.hint, x => x.key === 'ev.envy.b']),
    'talk:pairreq': o => UIController.firstOk(o, [x => x.key === 'ev.pairreq.b']),
    'talk:twinfight': o => UIController.firstOk(o, [x => x.hint, x => x.key === 'ev.twinfight.b', x => x.key === 'ev.twinfight.c']),
    'talk:fightmum': o => UIController.firstOk(o, [x => x.key === 'ev.fightmum.a']),
  };
  /** v3.27: the first option (in the given order of tests) that is enabled — or null. */
  static firstOk(o, tests) { for (const t of tests) { const i = o.findIndex(x => x.enabled !== false && t(x)); if (i >= 0) return i; } return null; }
  /** v3.22 `greedy`: takes every money offer, keeps every promise, accepts the showcase, lets a poached kid go. */
  static POLICY_GREEDY = {
    'talk:dad': o => o.findIndex(x => x.key === 'ev.dad.a'),
    'talk:pool': o => o.findIndex(x => x.key === 'ev.pool.a'),
    'talk:scoutpoach': o => o.findIndex(x => x.key === 'ev.scoutpoach.c'),
    'talk:poolloss': o => o.findIndex(x => x.key === 'ev.poolloss.a'),   // promise the start (then keep it)
  };
  /** v3.21 DEBUG attention metrics: every answered choice window (human click or policy pick). dt = ms from "ready" (text typed /
      window shown) to the click, null when unknown (policy picks). first = the first enabled button (or the preselected default). */
  noteChoice(windowId, i, options = [], dt = null, first = null) {
    const f = first ?? i === Math.max(0, options.findIndex(o => o && o.enabled !== false));
    this.state.noteAttention?.({ first: !!f, dt });
  }
  /** v3.19: REVIEW.EXE picks the first card by itself (smoke auto-play: window.YAM_AUTO_REVIEW; `ui.autoReview = false` to test the window). */
  get autoReview() { return this._autoReview ?? !!window.YAM_AUTO_REVIEW; }
  set autoReview(v) { this._autoReview = v; }
  /** v3.20: AFTER_GAME.EXE decides by itself (loss → first remark + keep, draw → praise); same smoke flag; `ui.autoAfter = false` to test the window. */
  get autoAfter() { return this._autoAfter ?? !!window.YAM_AUTO_REVIEW; }
  set autoAfter(v) { this._autoAfter = v; }

  /** v2.5: [ CALL INTO OFFICE ] — 1 action point, a short talk in the dialogue box. */
  /** v3.13 (replaces the v3.2 rule): why the coach can NOT call this kid in right now (i18n key), or null.
      Open at any stop while the kid is at the club: Monday (planner / dashboard, after the briefing) → every kid;
      a training or match day → the kids who turned up in the locker room. Then: at least 1 action point (weekly wallet). */
  officeBlock(id) {
    const s = this.state, p = s.player(id), d = s.dayState();
    if (!p) return 'office.blk.notHere';
    if (this.events.active || (this.engine && !this.engine.finished) || this.cal.running) return 'office.blk.busy';
    if (s.phase === 'calendar' && s.worldAway(id, s.calendar.date)) return 'office.blk.notHere';   // v3.14: away at the event today
    let here = false, absent = false;
    const atClub = s.phase === 'matchday' || (s.phase === 'calendar' && (d.briefed || !s.weekState().confirmed) && !this.briefing.isOpen);   // v3.17: Monday's one window = already at the club
    if (atClub && d.locker) { here = !d.locker.absent[id]; absent = !here; }        // training / match day: who turned up
    else if (atClub && s.phase === 'calendar' && weekKey(s.calendar.date) === 'mon') here = true;   // Monday: everyone
    if (!here) return absent ? 'office.blk.absent' : 'office.blk.notHere';
    if (s.ap < 1) return 'office.blk.noAp';
    return null;
  }
  canCallIn(id) { return !this.officeBlock(id); }
  /** v3.0 duties from PLAYER_INFO.EXE. v3.8: giving someone the armband opens the reaction dialogue (his hidden leadership);
      the duty only changes once the coach confirms. Busy (event / live match) → applied at once without a dialogue.
      Returns true when a dialogue took over. */
  assignDuty(duty, id) {
    const s = this.state;
    if (duty !== 'captain' || s.duties.captain === id || !s.player(id)) { s.setDuty(duty, id); return false; }
    if (this.events.active || (this.engine && !this.engine.finished)) { s.confirmCaptain(id, true); return false; }
    this.profile.close();
    return this.events.fire('capassign', s.calendar.date, { cast: { kid: id } });
  }
  /** v3.25: why [ Have a word ] is greyed (busy like the office, not at the club (v3.33.3), 0 AP, talked this week) — or null. */
  talkBlock(id) {
    if (this.events.active || (this.engine && !this.engine.finished) || this.cal.running || this.state.noSquad) return 'office.blk.busy';
    const where = this.officeBlock(id);   // v3.33.3: only a kid who is at the club right now (same rule as the office)
    if (where === 'office.blk.absent' || where === 'office.blk.notHere') return where;
    return this.state.talkBlock(id);
  }
  /** v3.25 the talk one-on-one: 1 AP for TALK.QUESTIONS questions, then the window closes. */
  haveWord(id) {
    const s = this.state, p = s.player(id);
    if (!p || this.talkBlock(id) || !s.spendAP()) return false;
    (p.talk ||= {}).last = s.calendar.date;
    this.profile.close();
    this.events.fire('bondtalk', s.calendar.date, { cast: { kid: id } });
    this.renderBudget();
    return true;
  }
  /** v3.25 PLAYER_INFO.EXE "In the squad": friends / doesn't get on — only what the coach's notes say (no numbers). */
  squadBondsBlock(p) {
    const s = this.state, links = s.knownLinks(p.id), nm = id => esc(squadName(s.player(id), s.squad));
    const good = links.filter(l => l.cls === 'good'), bad = links.filter(l => l.cls === 'bad');
    const tw = p.twinId && s.player(p.twinId);
    const line = (key, list) => list.length ? `<li><b>${L.t(key)}</b> ${list.map(l => `<span class="bn-${l.band}${l.stale ? ' stale' : ''}" title="${esc(L.t('bn.src.' + l.source))}">${BOND_ICONS[l.band] || ''} ${nm(l.id)}${l.confirmed ? ' ' + L.t('clue.confirmed') : ''}</span>`).join(', ')}</li>` : '';
    const two = links.map(l => this.sidesLine(p.id, l.id)).filter(Boolean).map(x => `<li>${x}</li>`).join('');   // v3.27: the two-sided view
    const body = (tw ? `<li>${L.t('bn.twin', { x: nm(tw.id) })}</li>` : '') + line('bn.friends', good) + line('bn.cold', bad) + two
      + (s.isLoner(p) && (p.bondNotes || []).some(n => n.band === 'alone') ? `<li>${L.t('bn.alone')}</li>` : '');
    return `<fieldset class="pi-bonds"><legend>${L.t('bn.legend')}</legend>${body ? `<ul>${body}</ul>` : `<p class="pi-none">${L.t('bn.none')}</p>`}</fieldset>`;
  }
  callIntoOffice(id) {
    if (!this.canCallIn(id) || !this.state.spendAP()) return;
    this.profile.close();
    this.events.fire('office', this.state.calendar.date, { cast: { kid: id } });
    this.renderBudget();
  }

  /** Visible day-by-day simulation. v1.9: after every non-match day the EventEngine may fire an event,
      which PAUSES the calendar; EventEngine.choose() calls runCalendar() again to resume. */
  runCalendar() {
    if (this.cal.running || this.state.phase !== 'calendar') return;
    this.calMonth = null;   // calendar view follows the days as they pass
    this.autoPlan();   // v3.13
    this.state.autoFees = this.autoPolicy !== 'first';   // v3.15: auto-sim reminds every present kid who still owes (v3.21: not the `first` script)
    this.cal.simulate({
      stepMs: this.autoPolicy ? 0 : 180,   // v3.21: policy runs don't need to be watched
      onStep: (date, infos) => {
        for (const info of infos) this.state.addDiary({ date, ...info });
        this.autoPlan();   // v3.13: a new week on the way (Monday) gets the default plan before its routine runs
        if (this.cal.nextEvent() && this.events.roll(date)) this.cal.stop();
        if (this.state.campDeadlineDue() || (this.autoPolicy && this.policyCampDue())) this.cal.stop();   // v3.31: the registration (deadline / a policy's Monday)
        if (this.autoPolicy) return;   // v3.21: policy runs draw and save at the stop only (test/policy.js speed)
        this.state.save();
        this.renderDash();
        this.renderTeam();
      },
      onStop: () => { this.state.autoFees = false; this.state.save(); this.renderAll(); },
    });
    this.renderDash();
  }

  /** v2.5 → v3.13: TODAY widget — date, the weekly AP wallet, the week strip, today's task (briefing / plan / locker / regime). */
  renderToday() {
    const s = this.state, box = this.$('today-box');
    if (!box) return;
    const d = s.dayState(), w = s.weekState(), info = this.dayInfo(s.calendar.date), live = s.phase === 'calendar', plan = s.todayPlan();
    const tot = this.apTotal();
    const pips = Array.from({ length: tot }, (_, i) => `<i class="${i < w.ap ? 'on' : ''}"></i>`).join('');
    let body = '';
    if (live && this.isStopDay() && !d.briefed) {   // v2.8: a stop starts with the morning briefing
      body = `<div class="td-req need">${L.t('today.briefReq')}</div><div class="td-note">${L.t('today.briefNote')}</div>`;
    } else if (live && !w.confirmed) {   // v3.13: PLANNER.EXE
      body = `<div class="td-req need">${L.t('today.weekReq')}</div><div class="td-note">${L.t('today.weekNote')}</div>`;
    } else if (live && info.kind === 'training' && !d.locker?.done) {   // v2.6: the locker room comes first
      body = `<div class="td-req need">${L.t('today.lockerReq')}</div><div class="td-note">${L.t('today.lockerNote')}</div>`;
    } else if (live && info.kind === 'training') {   // v3.13: the regime comes from the plan, still changeable today
      body = `<div class="td-req">${L.t('today.planSet')}</div><div class="td-note">${L.t('today.planChange')}</div><div class="plan-grid">`
        + REGIME_KEYS.map(k => `<button type="button" class="plan-btn${plan === k ? ' on' : ''}" data-plan="${k}" aria-pressed="${plan === k}">
            <b>${L.t('plan.' + k)}</b><small>${L.t('plan.' + k + '.d')}</small></button>`).join('') + '</div>'
        + (plan === 'match' ? this.observeHTML(d) : '');
    } else if (live) body = `<div class="td-note">${L.t(info.kind === 'rest' ? 'today.rest' : 'today.off', { n: ENERGY.DAILY_REST })}</div>`;
    else body = `<div class="td-note">${L.t('today.phase.' + s.phase)}</div>`;
    const strip = WEEK.KEYS.map((k, i) => {
      const date = isoAdd(w.start, i), m = s.matchOn(date), t = s.isOurTraining(date), we = s.worldEventOn(date);   // v3.15: ✦ world event (same tooltip as PLANNER.EXE)
      const ls = !t && !m ? s.lessonOn(date) : null, lk = ls && s.player(ls.id);   // v3.16: ☾ evening lesson
      const tip = fmtDate(date, { weekday: 'long', day: 'numeric', month: 'short' }) + ' · ' + (m ? L.t('today.kind.match') : t ? L.t('plan.' + w.plan[k]) : L.t('today.kind.rest'))
        + (we ? ' · ' + L.t('world.tip.' + we.id) : '') + (ls ? ' · ' + L.t('today.lessonTip', { k: lk ? L.name(lk.name) : '?', f: L.t('lesson.focus.' + ls.focus) }) : '');
      return `<span class="td-wd${date === s.calendar.date ? ' now' : ''}${date < s.calendar.date ? ' past' : ''}${m ? ' m' : t ? ' t' : ''}${we ? ' we' : ''}"
        title="${esc(tip)}">${esc(fmtDate(date, { weekday: 'narrow' }))}<i>${m ? '&#9917;' : t ? '&#9650;' : '·'}</i>${we ? '<b class="td-we">&#10022;</b>' : ''}${ls ? `<b class="td-ls${ls.cancelled ? ' x' : ''}">&#9790;</b>` : ''}</span>`;
    }).join('');
    const weekBtn = live && w.confirmed && s.plannableDays().length ? `<button type="button" class="btn td-weekbtn" data-week>${L.t('today.weekBtn')}</button>` : '';
    box.innerHTML = `<div class="td-head"><b>${fmtDate(s.calendar.date, { weekday: 'long', day: 'numeric', month: 'short' })}</b>
        <span class="td-kind k-${info.kind}">${L.t('today.kind.' + info.kind)}</span></div>
      <div class="td-ap" title="${esc(L.t('ap.tip'))}">${L.t('ap.left')} <span class="ap-pips">${pips}</span> <b>${w.ap}/${tot}</b></div>
      <div class="td-strip" aria-label="${esc(L.t('today.week'))}">${strip}</div>${body}${weekBtn}`;
  }
  /** v3.13: the size of this week's AP wallet (for pips and "n/m"). */
  apTotal() { const w = this.state.weekState(); return Math.max(w.apSources?.total || 0, w.ap); }

  /** v3.6: Practice Match — mark up to POS_HINT.OBSERVE_MAX present kids "Under Observation" (0 AP). */
  observeHTML(d) {
    const s = this.state, on = (d.observe || []).filter(id => s.player(id)), full = on.length >= POS_HINT.OBSERVE_MAX;
    const kids = s.squad.filter(p => p.available).sort((a, b) => a.number - b.number);
    return `<div class="obs-box"><div class="obs-head" title="${esc(L.t('obs.tip'))}">${L.t('obs.title')} <b>${on.length}/${POS_HINT.OBSERVE_MAX}</b></div>
      <div class="td-note">${L.t(on.length ? 'obs.picked' : 'obs.none')}</div><div class="obs-grid">`
      + kids.map(p => { const sel = on.includes(p.id);
        return `<button type="button" class="obs-btn${sel ? ' on' : ''}" data-observe="${p.id}" aria-pressed="${sel}"${!sel && full ? ' disabled' : ''}>
          <span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span> ${p.number}. ${esc(squadName(p, this.state.squad))}</button>`; }).join('')
      + '</div></div>';
  }

  /** v1.9: club budget in the taskbar header (+ a short green/red flash when it changes). */
  renderBudget(delta = 0) {
    const el = this.$('hdr-budget');
    if (!el) return;
    el.innerHTML = L.t('hdr.budget', { b: money(this.state.budget) }); el.classList.toggle('debt', this.state.budget < 0);
    const ap = this.$('hdr-ap');   // v2.5
    if (ap) { const n = this.state.ap; ap.innerHTML = L.t('hdr.ap', { n, m: this.apTotal() }); ap.classList.toggle('spent', n < 1); ap.title = L.t('ap.tip'); }   // v3.13: weekly wallet
    if (delta) { el.classList.remove('up', 'down'); void el.offsetWidth; el.classList.add(delta > 0 ? 'up' : 'down'); }
  }

  /** v2.2: after a match — served bans tick down, deal benches end, red cards = 1-match ban, some knocks become injuries. */
  applyAvailabilityAfterMatch(eng, ctx) {
    const s = this.state, date = s.calendar.date, shown = [];
    for (const p of s.squad) {
      if (p.suspensionMatches > 0 && !eng.everPlayed.has(p.id)) p.suspensionMatches--;
      if (p.hasFlag('Benched')) p.flags = p.flags.filter(f => f !== 'Benched');
      if (p.hasFlag('Showcase')) {   // v2.3: 90 minutes in front of the scout, whatever his legs said
        p.flags = p.flags.filter(f => f !== 'Showcase');
        if (!eng.everPlayed.has(p.id)) continue;
        p.energy = clamp(p.energy - EVENTS_CFG.SHOWCASE_DRAIN, 0, 100);
        const hurt = Math.random() < EVENTS_CFG.SHOWCASE_INJURY * (p.energy < ENERGY.TIRED ? 2 : 1);
        if (hurt) p.injuryDays = Math.max(p.injuryDays, rnd(...EVENTS_CFG.SHOWCASE_DAYS));
        s.addDiary({ date, key: hurt ? 'scout.hurt' : 'scout.done', vars: { k: { pid: p.id }, d: p.injuryDays }, cls: 'ev' });
        shown.push(p);
      }
    }
    this.schedulePoach(shown, date);   // v3.22
    for (const p of eng.sides[0].all) {
      const own = s.player(p.id); if (!own) continue;
      if (eng.st(p).red) {
        own.suspensionMatches = Math.max(own.suspensionMatches, EVENTS_CFG.RED_BAN);
        s.addDiary({ date, key: 'sus.red', vars: { k: { pid: own.id }, n: EVENTS_CFG.RED_BAN }, cls: 'ev' });
      }
      if (eng.injured.has(p.id) && Math.random() < EVENTS_CFG.KNOCK_TO_INJURY) {
        own.injuryDays = Math.max(own.injuryDays, s.capInjury(rnd(...EVENTS_CFG.KNOCK_DAYS), date));   // v3.29: ≤ 3 days before matchday 1
        s.addDiary({ date, key: 'inj.match', vars: { k: { pid: own.id }, d: own.injuryDays }, cls: 'ev' });
      }
    }
  }
  /** v3.29: after a friendly — a red card is only a diary line (no ban carries into the league); knocks ≤ PRESEASON.MAX_INJURY_DAYS. */
  applyFriendlyKnocks(eng) {
    const s = this.state, date = s.calendar.date;
    for (const p of eng.sides[0].all) {
      const own = s.player(p.id); if (!own) continue;
      if (eng.st(p).red) s.addDiary({ date, key: 'sus.redFr', vars: { k: { pid: own.id } }, cls: 'ev' });
      if (eng.injured.has(p.id) && Math.random() < EVENTS_CFG.KNOCK_TO_INJURY) {
        own.injuryDays = Math.max(own.injuryDays, s.capInjury(rnd(...EVENTS_CFG.KNOCK_DAYS), date));
        s.addDiary({ date, key: 'inj.match', vars: { k: { pid: own.id }, d: own.injuryDays }, cls: 'ev' });
      }
    }
  }
  /** v3.22: the delayed bill for the scout's $500 — he comes back for the best showcased kid who played (hidden overall),
      POACH_DAYS later with POACH_CHANCE (seeded by the date); at most once per season. */
  schedulePoach(shown, date) {
    const s = this.state;
    if (!shown.length || s.eventQueue.some(q => q.id === 'scoutpoach') || s.eventLog.some(e => e.id === 'scoutpoach' && e.season === s.season)) return;
    const r = seeded(date + '#poach');
    if (r() >= EVENTS_CFG.POACH_CHANCE) return;
    const kid = [...shown].sort((a, b) => b.overall - a.overall)[0];
    this.events.schedule('scoutpoach', { from: date, days: rndR(r, ...EVENTS_CFG.POACH_DAYS), by: 'scoutvisit', cast: { kid: kid.id } });
  }
  /** v3.0: exclusive duties as small badges (C / PK / CK). */
  dutyBadges(p) { return this.state.dutiesOf(p.id).map(d => `<span class="duty-badge d-${d}" title="${esc(L.t('duty.' + d))}">${L.t('duty.short.' + d)}</span>`).join(''); }
  /** v2.2: red cross (injured, days left) / red card (suspended, matches left) / deal lock. */
  statusBadge(p) {
    const r = p.unavailableReason;
    if (!r) return '';
    const n = r === 'inj' ? p.injuryDays : r === 'sus' ? p.suspensionMatches : r === 'home' ? p.awayDays : '';
    return `<span class="st-badge ${r}" title="${esc(L.t('st.' + r, { n }))}">${{ inj: '\u271A', sus: '<i></i>', home: '\u2302', deal: '$', absent: '?' }[r]}${n}</span>`;
  }

  /** v1.9 → v3.22: the promise is decided on the kick-off card (LOCKER_ROOM / createEngine), never by the lineup on its own.
      Here, at kick-off, the flag is cleared and the answer logged. A promised kid who could not play (injured / suspended / away /
      absent) never got a card: the father takes the money back, but no morale or Parents penalty (not the coach's fault). */
  checkPromises() {
    const s = this.state;
    for (const p of s.squad.filter(x => x.hasFlag('Promised_Start'))) {
      const pool = p.promiseBy === 'pool', choice = p.promiseChoice;
      p.flags = p.flags.filter(f => f !== 'Promised_Start');
      p.promiseBy = null; p.promiseChoice = null;
      const vars = { k: { pid: p.id }, m: '$' + EVENTS_CFG.DAD_REFUND, d: EVENTS_CFG.HOME_DAYS };
      let key, type = 'turn';
      if (choice === 'keep') { key = 'ev.promise.kept'; type = 'coach'; s.addDiary({ date: s.calendar.date, key, vars, cls: 'ev' }); }
      else if (choice === 'break') key = pool ? 'ev.promise.brokenPool' : 'ev.promise.brokenLog';   // the card's diary line is already written
      else {
        key = pool ? 'ev.promise.excusedPool' : 'ev.promise.excused';
        if (!pool) vars.m = '$' + -s.addMoney(-EVENTS_CFG.DAD_REFUND, 'donation', true);
        s.addDiary({ date: s.calendar.date, key, vars, cls: 'ev' });
      }
      if (this.engine) this.engine.log(type, key, { k: p, m: vars.m, d: EVENTS_CFG.HOME_DAYS }, 0);
    }
    s.save();
  }

  onMatchdayArrived(ev) {
    const s = this.state;
    s.phase = 'matchday';
    const ctx = s.matchContext();
    const vars = { md: ev.md, o: { team: ctx.opp.name }, v: L.t('venue.' + ctx.venue) };
    s.addDiary({ date: ev.date, key: ctx.intra ? 'cal.arriveIntra' : ctx.friendly ? 'cal.arriveFr' : 'cal.arrive', vars: { ...vars, v: { venue: ctx.venue } }, cls: 'hl' });   // v3.29: a friendly; v3.31: an internal match
    s.xiAutoDiary(s.ensureAvailableXI(), ev.date);
    s.save();
    this.engine = null;
    this.prepareMatch();
    this.renderAll();
    this.$('tk-match').classList.add('alert');
    // v3.24: the morning comes first — briefing (if there is anything new) → match-day event → "Match day" dialog → locker room.
    // The event roll waits for [ HEAD TO THE CLUB ] (dayState().mdWait survives a reload). Scripted coaches never see the briefing.
    if (!this.autoPolicy && !s.dayState().briefed && this.briefing.hasNews()) { s.dayState().mdWait = true; s.save(); this.briefing.open(); return; }
    this.matchdayMorning(ev);
  }
  /** v3.24: after the match-day briefing (or at once when there is none): the match-day event, else the "Match day" dialog. */
  matchdayMorning(ev = this.state.nextMatchEvent()) {
    const s = this.state;
    if (s.dayState().mdWait) { delete s.dayState().mdWait; s.save(); }
    if (ev && this.events.rollMatchDay(ev)) return;   // v2.2: match-day event BEFORE kick-off; the matchday dialog follows the choice
    this.showMatchdayDialog();
  }
  /** v3.27: the post-match conflict ("It's your fault") owed tonight — fired once the Coach's Word is behind us. */
  firePostEvent(from, { anyTalk = false } = {}) {
    const s = this.state, m = s.bondMeta?.clash;
    if (!m?.post || s.phase !== 'post' || (!anyTalk && s.talkPending) || this.events.active) return false;
    const p = m.post; m.post = null;
    if (!p.cast || !Object.values(p.cast).every(id => s.player(id))) return false;
    if (!this.events.fire(p.id, s.calendar.date, { after: 'post', cast: p.cast })) return false;
    s.pendingEvent.postFrom = from; s.save();
    return true;
  }
  /** v3.27: after "It's your fault" — back where the evening was going (AFTER_GAME / REVIEW / the closing). */
  afterPostEvent(pe) {
    if (this.autoPolicy) return;   // the policy loop picks the post-match windows up by itself
    if (pe.postFrom === 'close') this.closeMatchday(); else this.autoOpenPost();
  }
  /** v2.2: called by EventEngine.choose() after a match-day event. */
  afterMatchdayEvent() { this.prepareMatch(); this.renderAll(); this.showMatchdayDialog(); }
  showMatchdayDialog() {
    const s = this.state, ctx = s.matchContext(), ev = s.nextMatchEvent();
    if (!ctx || s.phase !== 'matchday') return;
    this.alert(L.t(ctx.intra ? 'dlg.intra' : ctx.friendly ? 'dlg.friendly' : 'dlg.matchday', { md: ev.md, o: esc(L.team(ctx.opp.name)), v: L.t('venue.' + ctx.venue) }), L.t(ctx.intra ? 'dlg.intraTitle' : ctx.friendly ? 'dlg.friendlyTitle' : 'dlg.matchdayTitle'), 'match', [
      { label: L.t('modal.toLocker'), primary: true, onClick: () => this.locker.open() },   // v2.6: who turned up?
      { label: L.t('modal.toTeam'), onClick: () => this.show('team') },
      { label: L.t('modal.later') },
    ]);
  }

  /** "Return to Dashboard": completes the matchday event and queues the next one. */
  closeMatchday() {
    const s = this.state;
    if (s.phase !== 'post') { this.show('dash'); return; }
    if (s.talkPending) {   // v3.5: no closing a live matchday before the team talk; v3.9: a Quick Sim may skip it
      if (!s.lastReport.instant) { this.summary.open(s.lastReport); return; }
      s.skipTeamTalk();
    }
    if (this.firePostEvent('close')) return;   // v3.27: "It's your fault" — after the Coach's Word, before AFTER_GAME
    if (s.afterPending) {   // v3.20: AFTER_GAME.EXE first (loss: remarks; draw: praise → REVIEW / listen); [ CONTINUE ] waits
      if (!this.autoAfter) { this.afterView.open(); this.renderDash(); return; }
      s.afterAuto();
    }
    s.after = null;
    this.afterView.layer.hidden = true;
    if (s.reviewPending) {   // v3.19: REVIEW.EXE — the evening stop after a win / draw; [ CONTINUE ] waits for a choice
      if (!this.autoReview) { this.reviewView.open(); this.renderDash(); return; }
      s.reviewPick(0);   // auto-sim / smoke auto-play: the first card
    }
    s.review = null;   // (a review for a kid who left the squad is dropped)
    this.reviewView.layer.hidden = true;
    const ev = s.nextMatchEvent();
    const rep = s.lastReport;
    this.cal.completeEvent(ev.id);
    s.tickInjuries();   // v2.2: the match day counts as a day of healing too
    s.clearDayStatus();   // v2.6
    this.cal.advanceDay();
    if (ev.intra || rep?.intra) { ev.intra = true; if (!rep?.cancelled) ev.res = { gf: rep.gf, ga: rep.ga }; s.addDiary({ date: ev.date, key: rep?.cancelled ? 'camp.cancelled' : 'camp.closed', vars: { x: rep.gf, y: rep.ga } }); }   // v3.31: Bibs vs Shirts (or too few came)
    else if (ev.type === 'friendly') { ev.res = { gf: rep.gf, ga: rep.ga }; s.addDiary({ date: ev.date, key: 'cal.closedFr', vars: { x: rep.gf, y: rep.ga, o: { team: rep.opponent } } }); }   // v3.29: the score lives in the diary
    else s.addDiary({ date: ev.date, key: 'cal.closed', vars: { md: ev.md, x: rep.gf, y: rep.ga, o: { team: rep.opponent }, pos: s.league.position(0) } });
    s.phase = this.cal.nextEvent() ? 'calendar' : 'seasonEnd';
    s.notebookUnlocked = false;   // POST-MATCH only exists until the matchday is closed
    this.engine = null;
    s.save();
    this.prepareMatch();
    this.renderAll();
    this.show('dash');
    if (s.phase === 'calendar') this.storyRules.playNow();   // v3.32: the new day began here (no event roll) — its story scene now
  }

  /* ---------- STANDINGS ---------- */
  renderTable() {
    const lg = this.state.league;
    const rows = lg.table();
    this.$('table-body').innerHTML = rows.map((r, i) => `
      <tr class="${r.team.user ? 'me' : ''}${i === 0 && r.p ? ' lead' : ''}" data-team="${r.team.id}" tabindex="0">
        <td class="c pos-n">${i + 1}</td><td class="tm"><div class="tm-in">${emblemHTML(r.team, 'sm')}<span>${esc(L.team(r.team.name))}</span></div></td>
        <td class="c">${r.p}</td><td class="c">${r.w}</td><td class="c">${r.d}</td><td class="c">${r.l}</td>
        <td class="c">${r.gf}</td><td class="c">${r.ga}</td><td class="c">${r.gd > 0 ? '+' : ''}${r.gd}</td>
        <td class="c pts">${r.pts}</td><td class="form">${this.formChips(r.form)}</td>
      </tr>`).join('');
    const playedMd = lg.playedMatchdays();
    if (this.tableMd == null) this.tableMd = Math.max(1, playedMd);
    this.$('md-label').textContent = L.t('table.md', { n: this.tableMd });
    this.$('md-prev').disabled = this.tableMd <= 1;
    this.$('md-next').disabled = this.tableMd >= lg.matchdays;
    this.$('md-results').innerHTML = lg.fixturesOf(this.tableMd).map(f => this.fixtureHTML(f)).join('');
    this.$('table-status').textContent = L.t('table.status', { n: playedMd });
    this.renderLeaders();
    this.teamCard.render();
  }

  /** v1.7: Top Scorers / Top Assists (AI kids + our academy). */
  renderLeaders() {
    const s = this.state, all = s.league.scorers(s.squad, s.seasonStats);
    const fill = (id, key) => {
      const top = League.leaders(all, key, 7);
      this.$(id).innerHTML = `<thead><tr><th class="c">${L.t('table.pos')}</th><th>${L.t('table.player')}</th><th class="c"></th><th class="c">${L.t(key === 'goals' ? 'table.g' : 'table.a')}</th></tr></thead><tbody>`
        + (top.length ? top.map((k, i) => `<tr class="${k.own ? 'me' : ''}${i === 0 ? ' lead' : ''}" data-team="${k.team.id}">
            <td class="c pos-n">${i + 1}</td><td class="nm">${esc(L.name(k.name))}</td>
            <td class="c">${emblemHTML(k.team, 'xs')}</td><td class="c pts">${k[key]}</td></tr>`).join('')
          : `<tr class="empty"><td colspan="4">${L.t('table.none')}</td></tr>`) + '</tbody>';
    };
    fill('top-scorers', 'goals');
    fill('top-assists', 'assists');
  }

  /* ---------- TEAM MANAGEMENT: roster (left) + tactics board (right) ---------- */
  fillFormations() {
    this.$('formation').innerHTML = FORMATION_KEYS.map(f => `<option value="${f}">${f}</option>`).join('');
  }

  /** Semantic energy colours: green > 70, yellow 30-70, red < 30 (stats halve below 50). */
  energyClass(e) { return e > 70 ? 'hi' : e >= 30 ? 'mid' : 'lo'; }

  renderTeam() {
    const s = this.state, live = this.live;
    if (live || (this.selected && !s.player(this.selected))) this.selected = null;
    const slots = s.slots();
    const byPos = (a, b) => posRank(a) - posRank(b) || a.number - b.number;   // v3.0: by the coach's tags

    const row = (p, starter) => {
      const e = Math.round(p.energy);
      const line = starter ? slots[s.lineup.indexOf(p.id)].line : null;
      // v3.31.1: one line per kid (≈ 28 px, 22 without scrolling) — the "in XI: …" line only when his tag doesn't match the slot (⚠)
      const off = starter && p.tag && NATURAL_LINE[p.tag] !== line;
      const sub = off ? `<small class="r-slot warn">&#9888; ${L.t('team.slot', { l: L.line(line) })}</small>` : '';
      const sel = this.selected === p.id;
      const hint = this.swapClass(p);
      const out = !p.available;   // v2.2: injured / suspended → locked out of the XI
      return `<div class="r-row ${starter ? 'starter' : 'bench'}${off ? ' two' : ''}${sel ? ' sel' : ''}${hint ? ' ' + hint : ''}${live ? ' locked' : ''}${out ? ' unavail' : ''}" data-id="${p.id}"
          role="option" tabindex="0" aria-selected="${sel}" draggable="${!live}"${hint === 'suggested-swap' || hint === 'maybe-swap' ? ` aria-description="${esc(L.t(hint === 'maybe-swap' ? 'team.maybeAria' : 'team.suggestedAria'))}"` : ''}>
        <span class="num">${p.number}</span>
        <span class="r-name"><span class="r-line"><span class="pos ${p.position || 'none'}" title="${esc(L.t(p.position ? 'team.posTitle' : 'team.posNone', { p: L.pos(p.position) }))}">${L.pos(p.position)}</span><b>${esc(L.name(p.name))}</b>${this.dutyBadges(p)}${this.statusBadge(p)}${this.clueBadge(p)}${this.infoBtn(p)}</span>${sub}</span>
        <div class="energy ${this.energyClass(e)}" title="${e}%"><i style="width:${e}%"></i><span>${e}%${e < ENERGY.TIRED ? ' ×' + fatigueMult(e).toFixed(2) : ''}</span></div>
        <span class="r-tags">${p.tags.length || p.flags?.length ? p.tags.map(t => this.tagChip(t, p.id, !live, null, true)).join('') + this.flagChips(p) : '<span class="empty">—</span>'}</span>
      </div>`;
    };
    const roster = this.$('roster');
    const keepScroll = roster.scrollTop;
    roster.innerHTML =
      `<div class="r-grp">${L.t('team.xi', { f: s.formation })}</div>` + s.starters().map(p => row(p, true)).join('') +
      `<div class="r-grp">${L.t('team.bench')} · ${s.bench().length}</div>` + s.bench().sort(byPos).map(p => row(p, false)).join('');
    roster.scrollTop = keepScroll;
    this.$('roster-title').textContent = L.t('team.roster', { n: s.squad.length });

    // tactics toolbar + line strength
    const sel = this.$('formation');
    sel.value = s.formation; sel.disabled = live;
    this.$('btn-auto').disabled = live;
    this.$('btn-clear').disabled = !this.selected;
    const c = lineCounts(s.formation), base = lineCounts('4-4-2');
    this.$('tac-strength').innerHTML = `<span class="lbl">${L.t('tac.strength')}:</span>` + [0, 1, 2].map(z => {
      const d = presence(c, z) - presence(base, z);
      const cls = d > 0.01 ? 'ok' : d < -0.01 ? 'bad' : '';
      return `<span class="chip ${cls}">${L.t('tac.z' + z)} <b>${d >= 0 ? '+' : ''}${d.toFixed(2)}</b></span>`;
    }).join('');
    const oop = s.outOfPosition();
    this.$('tac-warn').innerHTML = oop.length
      ? oop.map(({ p, line }) => `<span class="w">&#9888; ${L.t('tac.oop', { n: esc(squadName(p, this.state.squad)), p: L.pos(p.position), l: L.line(line) })}</span>`).join('')
      : `<span class="okmsg">&#10003; ${L.t('tac.allGood')}</span>`;

    // board: the starting XI exactly as the match engine will read it (state.lineup, slot order)
    this.board.setup([{ entries: slots.map((sl, i) => ({ ...sl, p: s.player(s.lineup[i]) })) }], { board: true });
    for (const d of this.$('tac-board').querySelectorAll('.pl[data-pid]')) { const b = this.clueBadge(s.player(d.dataset.pid)); if (b) d.insertAdjacentHTML('beforeend', b); }   // v3.18 📝
    this.board.highlight(this.selected, id => this.swapClass(s.player(id)));
    this.setSwapHover(this.swapHoverId);   // v3.10: re-apply (or drop, if nothing is selected any more) after the re-render
    this.drawBondLines(null);   // v3.25: the selected kid's known links
    const boardEl = this.$('tac-board');
    boardEl.classList.toggle('locked', live);
    boardEl.classList.toggle('armed', !!this.selected);
    this.$('swap-hint').hidden = !this.selected;

    const who = this.selected ? L.name(s.player(this.selected).name) : '';
    const selPos = this.selected ? L.pos(s.player(this.selected).position) : '';
    this.$('team-status').textContent = live ? L.t('squad.locked') : this.selected ? L.t('team.help.sel', { n: who, p: selPos }) : L.t('team.help.idle');
    this.$('team-msg').textContent = this.teamMsg;
  }

  /** v3.10: the kid the pointer (or a drag) is over while another one is selected/dragged. Classes are toggled in place
      on #roster .r-row[data-id] and #tac-board .pl[data-pid]; the selected/dragged kid himself is never a target. */
  setSwapHover(id) {
    const src = this.selected || this.swapDragId || null;
    if (!src || this.live || id === src || (id && !this.state.player(id))) id = null;
    this.swapHoverId = id;
    this.applySwapHover();
  }
  applySwapHover() {
    const id = this.swapHoverId, q = sel => document.querySelectorAll(sel);
    q('#roster .swap-hover-target, #tac-board .swap-hover-target').forEach(el => {
      if ((el.dataset.id || el.dataset.pid) !== id) el.classList.remove('swap-hover-target');
    });
    if (!id) return;
    this.$('roster').querySelector(`.r-row[data-id="${id}"]`)?.classList.add('swap-hover-target');
    this.$('tac-board').querySelector(`.pl[data-pid="${id}"]`)?.classList.add('swap-hover-target');   // bench kids have no dot: list only
  }
  endSwapDrag() { this.swapDragId = null; this.setSwapHover(null); }
  /** v3.25: lines from the hovered (else the selected) kid to his KNOWN links on the board — green solid = mates / best mates,
      red dashed = don't get on / at war. Only the coach's notes, never the hidden value. */
  drawBondLines(id) {
    const el = this.$('tac-board'), s = this.state;
    el.querySelector('.bond-lines')?.remove();
    id ||= this.selected;
    const me = id && this.board.dots.get(id);
    if (!me || !s.bonds) return;
    const lines = s.knownLinks(id).map(l => ({ l, d: this.board.dots.get(l.id) })).filter(x => x.d && (x.l.cls === 'good' || x.l.cls === 'bad'));
    if (!lines.length) return;
    el.insertAdjacentHTML('beforeend', `<svg class="bond-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.map(({ l, d }) =>
      `<line class="bl-${l.cls}" data-with="${l.id}" x1="${me.base.x}" y1="${me.base.y}" x2="${d.base.x}" y2="${d.base.y}" vector-effect="non-scaling-stroke"${l.cls === 'bad' ? ' stroke-dasharray="5 4"' : ''}/>`).join('')}</svg>`);
  }

  /** Smart swap highlighting: same natural position as the selected player = suggested, anything else = dimmed
      (still clickable — out-of-position swaps are allowed, just not recommended). */
  swapClass(p) {
    const selP = this.selected ? this.state.player(this.selected) : null;
    return this.swapHint(selP, p, selP ? this.state.slotLine(selP.id) : null);
  }
  /** v3.28: a kid ON THE PITCH (selLine = his slot's line) suggests that line's tag, not his own — a FWD in goal lights up
      the keepers; a faint dashed hint marks kids the coach has seen fit there (state.fitsLine). Bench kid (no line): by tag. */
  swapHint(selP, p, selLine) {
    if (!selP || p.id === selP.id) return '';
    const want = selLine ? LINE_POS[selLine] : selP.position;
    if (want && p.position === want) return 'suggested-swap';
    return selLine && this.state.fitsLine(p, selLine) ? 'maybe-swap' : 'dimmed-swap';
  }

  /** Unified swap: select one player (list row or pitch dot), then pick another (row or dot). */
  pick(id) {
    if (this.live) { this.alert(L.t('squad.locked'), L.t('team.err.title'), 'warn'); return; }
    const s = this.state;
    if (!this.selected) { this.selected = id; this.teamMsg = ''; }
    else if (this.selected === id) { this.selected = null; }
    else if (!s.isStarter(this.selected) && !s.isStarter(id)) { this.selected = id; }   // two bench players: just move the selection
    else { this.trySwap(this.selected, id); return; }
    this.renderTeam();
  }

  trySwap(a, b) {
    const s = this.state;
    const err = s.swapPlayers(a, b);
    this.selected = null;
    if (err) {
      this.alert(L.t('team.err.' + err), L.t('team.err.title'), 'error');
      this.renderTeam();
      return;
    }
    this.teamMsg = L.t('team.done', { a: squadName(s.player(a), this.state.squad), b: squadName(s.player(b), this.state.squad) });
    this.afterLineupChange();
  }

  onBoardClick(i) { this.pick(this.state.lineup[i]); }
  onDropSwap(targetId, srcId) {
    if (this.live || !srcId || !targetId || srcId === targetId || !this.state.player(srcId)) return;
    if (!this.state.isStarter(srcId) && !this.state.isStarter(targetId)) return;
    this.trySwap(srcId, targetId);
  }
  clearSelection() { this.selected = null; this.renderTeam(); }

  /** v1.5: small retro [i] button → Player Profile Card (left-click alternative to right-click). */
  infoBtn(p) {
    const t = esc(L.t('pi.open', { n: L.name(p.name) }));
    return `<button type="button" class="info-btn" data-info="${p.id}" tabindex="0" aria-label="${t}" title="${t}" draggable="false">i</button>`;
  }

  /** v1.9: story flags (e.g. PROMISED START) — visible, unlike the hidden numbers. */
  flagChips(p) { return (p.flags || []).map(f => `<span class="tag flag" title="${esc(FLAGS[f][L.code][1])}">${f === 'Showcase' ? '\u25C9' : '$'} ${esc(FLAGS[f][L.code][0])}</span>`).join(''); }
  /** v3.19: role chip "PLAYMAKER ●●○" (level pips); level from the kid unless given. */
  tagChip(tag, id, removable, level = null, short = false) {
    const tone = ROLE_BY_ID[tag]?.tone || 'neutral', p = this.state.player(id), lv = level ?? p?.roleLevel?.(tag) ?? 0;
    const cost = removable ? this.state.roleChangeCost(p, false, tag) : 0;   // v3.18
    const rm = cost ? L.t('squad.removeCost', { m: '\u2212' + Math.abs(cost) }) : L.t('squad.remove');
    const x = removable ? `<button type="button" data-untag="${esc(tag)}" data-id="${id}" aria-label="${esc(rm)}" title="${esc(rm)}">&times;</button>` : '';
    const pips = lv ? `<span class="pips" aria-label="${esc(L.t('rv.level', { l: lv }))}">${ReviewView.pips(lv)}</span>` : '';
    return `<span class="tag ${tone}" title="${esc(L.tag(tag) + (lv ? ' · ' + L.t('rv.level', { l: lv }) : '') + ' — ' + L.tagDesc(tag))}">${esc(short ? L.t('role.' + tag + '.s') : L.tag(tag))}${pips}${x}</span>`;
  }
  /** v3.19: "Playmaker 2, Engine 1" for the Notebook's stat line (old reports: the single v3.18 role). */
  roleNames(pr) { return pr.roles ? pr.roles.map(r => L.tag(r.id) + ' ' + r.level).join(', ') : L.tag(pr.role); }

  /* ---------- MATCH ---------- */
  renderShouts() {
    document.querySelectorAll('[data-shout]').forEach(b => {
      const on = b.dataset.shout === this.mentality;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
    });
  }
  renderSpeedBtns() {
    document.querySelectorAll('[data-speed]').forEach(b => {
      const on = Number(b.dataset.speed) === this.speed;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
    });
  }

  homeTeam() { return { name: this.state.clubName, players: this.state.starters(), formation: this.state.formation }; }

  prepareRadar() {
    const ctx = this.state.matchContext();
    if (ctx?.intra) {   // v3.31: today's split (empty shirts drawn as ghosts are left out)
      const cp = this.state.phase === 'matchday' ? this.state.campPrep() : null;
      if (!cp || cp.cancelled) { this.radar.setup([]); return; }
      const t = this.campTeams(cp);
      this.radar.setup([MatchEngine.buildSide(t.home, true), MatchEngine.buildSide(t.away, false)].map(sd => ({ ...sd, entries: sd.entries.filter(e => !GameState.isGhost(e.p)) })));
      return;
    }
    const home = MatchEngine.buildSide(this.homeTeam(), true);
    const sides = ctx ? [home, MatchEngine.buildSide(ctx.team, false)] : [home];
    this.radar.setup(sides);   // pre-match: both teams warm up in formation
  }

  prepareMatch() {
    if (this.state.noSquad) return;   // v3.1 (v3.30: the story / the wait)
    this.$('sb-score').textContent = '0 - 0';
    this.$('sb-min').textContent = "00'";
    this.$('sb-bar').style.width = '0%';
    this.$('sb-period').textContent = L.t('period.pre');
    this.$('carrier').textContent = '—'; this.$('poss').textContent = '—';
    this.logEntries = [];
    this.$('log').innerHTML = '';
    this.$('log-jump').hidden = true;
    const s = this.state, ctx = s.matchContext();
    if (ctx) {
      this.appendLog({ minute: 0, type: 'flavor', key: 'match.intro', vars: { a: { team: ctx.intra ? CAMP.SIDES[0] : s.clubName }, b: { team: ctx.opp.name } }, side: -1, r: 0 });
      this.appendLog({ minute: 0, type: 'coach', key: 'match.hintShouts', vars: {}, side: -1, r: 0 });
      const tired = s.starters().filter(p => p.energy < ENERGY.TIRED);
      if (tired.length) this.appendLog({ minute: 0, type: 'turn', key: 'match.tiredWarn', vars: { n: { list: tired } }, side: 0, r: 0 });
      const promised = s.squad.filter(p => p.hasFlag('Promised_Start'));   // v1.9
      for (const p of promised.filter(x => x.promiseChoice))   // v3.22: the card's answer (no line before it is given)
        this.appendLog({ minute: 0, type: p.promiseChoice === 'keep' ? 'coach' : 'turn', key: p.promiseChoice === 'keep' ? 'ev.promise.ok' : 'ev.promise.warn', vars: { k: p }, side: 0, r: 0 });
      const oop = s.outOfPosition().map(o => o.p);
      if (oop.length) this.appendLog({ minute: 0, type: 'turn', key: 'match.oopWarn', vars: { n: { list: oop } }, side: 0, r: 0 });
    }
    this.prepareRadar();
    this.$('ht-banner').hidden = true;
    this.liveSel = null;
    this.renderMatchChrome();
    this.renderTeamStats(MatchEngine.blankStats());
    this.renderLiveRoster();
    this.renderAssistant(null);
  }

  renderMatchChrome() {
    const s = this.state, e = this.engine, ctx = s.matchContext();
    const btn = this.$('btn-start'), sp = this.$('speed'), st = this.$('match-status');
    this.$('sb-home').textContent = ctx?.intra ? L.team(CAMP.SIDES[0]) : L.team(s.clubName).replace(' U-14', '');   // v3.31
    this.$('win-match').classList.toggle('intra', !!ctx?.intra);
    if (ctx) {
      const v = L.t('venue.' + ctx.venue);
      this.$('match-title').textContent = ctx.intra ? L.t('match.titleIntra') : ctx.friendly ? L.t('match.titleFr', { o: L.team(ctx.opp.name) }) : L.t('match.title', { n: ctx.md, v });   // v3.29; v3.31
      this.$('match-fixture').textContent = ctx.intra ? L.t('ev.intra.label') : L.t('match.venue', { c: L.team(s.clubName), v });   // v3.31
      this.$('sb-away').textContent = L.team(ctx.opp.name);
      this.$('forms').textContent = `${e ? e.sides[0].formation : s.formation} vs ${ctx.opp.formation}`;
    }
    let slow = false;
    if (!e) {
      const can = s.phase === 'matchday';
      btn.disabled = !can;
      btn.innerHTML = can ? L.t('match.start') : L.t('match.noMatch');
      sp.textContent = can ? L.t('match.ready') : '';
      st.textContent = can ? L.t('match.statusReady') : L.t('dlg.noMatch').replace(/<br>.*/, '');
    } else if (e.paused) {
      btn.disabled = false; btn.innerHTML = L.t('match.resume');
      sp.textContent = L.t('match.paused');
      st.textContent = L.t(e.intra ? 'camp.m.statusHt' : 'ht.tip');
    } else if (!e.finished) {
      slow = e.highlight;
      btn.disabled = true; btn.innerHTML = L.t('match.inProgress');
      sp.textContent = slow ? L.t('match.slow') : L.t('match.run', { x: e.speed });
      st.textContent = L.t('match.statusLive');
    } else {
      btn.disabled = false; btn.innerHTML = L.t('match.toNotes');
      sp.textContent = L.t('match.ft');
      st.textContent = s.lastReport ? L.t('match.end' + s.lastReport.result) : '';
    }
    sp.classList.toggle('slow', slow);
    const ib = this.$('btn-instant');   // v2.0
    ib.disabled = e ? e.finished : s.phase !== 'matchday';
    ib.innerHTML = L.t(e && !e.finished ? 'match.instantRest' : 'match.instant');
  }

  onStartButton() {
    if (this.engine && this.engine.finished) { this.show('notes'); return; }
    if (this.engine && this.engine.paused) { this.resumeMatch(); return; }
    if (this.engine) return;
    if (!this.createEngine()) return;
    this.engine.start();
    this.renderAll();
  }

  /** v2.0: [ INSTANT SIM MATCH ] — the same MatchEngine and the same tick() maths, driven by a synchronous loop
      instead of the timer. Works from the pre-match screen, at half-time or mid-match (sims the rest). */
  onInstantSim() {
    if (this.engine?.finished) return;
    if (this.state.matchContext()?.intra && this.state.phase === 'matchday') {   // v3.31: the internal match (the trial day stops at half-time)
      const cp = this.state.campPrep();
      if (cp.cancelled && !this.engine) { this.campCancelDay(); return; }
      if (!this.engine && !cp.ready && !this.autoPolicy) { this.campMatch.open(); return; }
      if (!this.engine) { cp.ready = true; if (cp.quick == null) cp.quick = true; }
      if (!this.engine && !this.createEngine()) return;
      this.campInstant();
      return;
    }
    if (!this.engine && !this.createEngine()) return;
    this.$('ht-banner').hidden = true;
    const t0 = performance.now();
    this.engine.runInstant();   // → onMatchEnd() → Notebook
    this.lastSimMs = performance.now() - t0;
  }

  /** Builds the engine for the current matchday (shared by the visual and the instant start). */
  createEngine() {
    if (this.state.phase !== 'matchday') { this.alert(L.t('dlg.noMatch'), L.t('nav.match'), 'warn'); return null; }
    if (this.events.active) { this.events.open(); return null; }   // v2.2: answer the match-day dilemma first
    if (!this.state.dayState().locker?.done) { this.locker.open(); return null; }   // v2.6: roll call before kick-off
    if (this.state.matchContext()?.intra) {   // v3.31: Bibs vs Shirts — the split window comes first
      if (this.state.campPrep().cancelled) { this.campCancelDay(); return null; }
      if (!this.state.campPrep().ready) { this.campMatch.open(); return null; }
      return this.campCreateEngine();
    }
    const fr = !!this.state.matchContext()?.friendly;               // v3.29: promises and the showcase belong to league matches
    const pk = fr ? null : this.state.promiseCardKid();             // v3.22: the promise card must be answered (visual + Quick Sim)
    if (pk) { this.events.fire('promise', this.state.calendar.date, { cast: { kid: pk.id } }); return null; }
    if (!fr) this.state.ensureShowcaseXI();                         // v2.3: the scout's three start
    if (!fr) this.state.ensurePromiseXI();                          // v3.22: the card's answer stands (keep → in, break → out)
    const fixes = this.state.ensureAvailableXI();                   // v2.2: nobody injured / suspended kicks off
    if (fixes.length) { this.renderTeam(); this.prepareMatch(); }
    const missing = this.state.starters().filter(p => !p.available).map(p => p.id);   // v2.6: not enough kids turned up → short-handed
    const ctx = this.state.matchContext();
    this.state.notebookUnlocked = false;
    this.syncLocks();
    this.engine = new MatchEngine(this.homeTeam(), ctx.team, {
      onLog: e => this.appendLog(e),
      onUpdate: eng => this.renderLive(eng),
      onSpeed: d => {
        this.radar.setTempo(d);
        this.renderMatchChrome();
      },
      onGoal: () => { const el = this.$('sb-score'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
      onEnd: eng => this.onMatchEnd(eng),
      onHalfTime: eng => this.onHalfTime(eng),
      onSub: (out, inP) => this.onSub(out, inP),
    }, { mentality: this.mentality, speed: this.speed, forceWin: !!this.state.cheats?.forceWin, missing, squadRep: this.state.rep.squad, duties: () => this.state.duties, md: ctx.md ?? ctx.seedKey,
      cohesion: [this.state.cohesion ?? COH.START, COH.AI],   // v3.21: our cohesion vs the AI clubs' fixed value
      bonds: this.state.bonds ? this.state.engineBonds() : null });   // v3.25: our bonds only (AI clubs have none)
    if (missing.length) this.engine.log('turn', 'lr.shortHanded', { n: 11 - missing.length }, 0);
    if (this.engine.forceWin) this.engine.log('coach', 'dbg.forceLog', {}, 0);
    if (!ctx.friendly) this.checkPromises();   // v1.9 (v3.29: not in a friendly)
    this.liveSel = null;
    this.radar.setup(this.engine.sides);
    return this.engine;
  }

  logLine(e) {
    const sideCls = e.side === 0 ? 'us' : e.side === 1 ? 'them' : '';
    const line = document.createElement('span');
    line.className = 'ln';
    line.innerHTML = `<span class="m">${pad2(e.minute)}'</span><span class="${sideCls} ${e.type}">${esc(this.entryText(e))}</span>`;
    return line;
  }
  logAtBottom() { const log = this.$('log'); return log.scrollHeight - log.scrollTop - log.clientHeight < 24; }
  /** Auto-scrolls to every new event; if the coach scrolled up to re-read, a "new events" pill appears instead. */
  appendLog(e) {
    const log = this.$('log');
    const stick = this.logAtBottom();
    this.logEntries.push(e);
    log.appendChild(this.logLine(e));
    while (log.children.length > 400) { log.removeChild(log.firstChild); this.logEntries.shift(); }
    if (stick) log.scrollTop = log.scrollHeight;
    else this.$('log-jump').hidden = false;
  }
  rerenderLog() {
    const log = this.$('log');
    const frag = document.createDocumentFragment();
    this.logEntries.forEach(e => frag.appendChild(this.logLine(e)));
    log.innerHTML = '';
    log.appendChild(frag);
    log.scrollTop = log.scrollHeight;
  }

  renderLive(eng) {
    const [a, b] = eng.sides;
    this.$('sb-score').textContent = `${a.score} - ${b.score}`;
    this.$('sb-min').textContent = `${pad2(eng.minute)}'`;
    this.$('sb-bar').style.width = `${(eng.minute / 90) * 100}%`;
    this.$('sb-period').textContent = L.t(eng.finished ? 'period.ft' : eng.minute <= 45 ? 'period.h1' : 'period.h2');
    this.$('carrier').textContent = eng.finished ? '—' : `#${eng.carrier.number} ${L.name(eng.carrier.name)} (${L.team(eng.sides[eng.poss].name)})`;
    const total = eng.possTicks[0] + eng.possTicks[1] || 1;
    this.$('poss').textContent = `${Math.round(eng.possTicks[0] / total * 100)}% - ${Math.round(eng.possTicks[1] / total * 100)}%`;
    this.renderTeamStats(eng.teamTotals(0));
    this.radar.onEngineUpdate(eng);
    this.updateLiveRoster();
    this.renderAssistant(eng);
    this.profile.tick();
  }

  renderTeamStats(t) {
    this.$('team-stats').innerHTML = `
      <dt>${L.t('st.passOk')}</dt><dd class="ok">${t.passOk}</dd>
      <dt>${L.t('st.passFail')}</dt><dd class="bad">${t.passFail}</dd>
      <dt>${L.t('st.tackles')}</dt><dd>${t.tackles}</dd>
      <dt>${L.t('st.dribbles')}</dt><dd>${t.dribbleOk}/${t.dribbleFail}</dd>
      <dt>${L.t('st.shots')}</dt><dd>${t.shots} (${t.onTarget})</dd>
      <dt>${L.t('st.goals')}</dt><dd class="ok">${t.goals}</dd>
      <dt>${L.t('st.saves')}</dt><dd>${t.saves}</dd>
      <dt>${L.t('st.intercepts')}</dt><dd>${t.intercepts}</dd>
      <dt>${L.t('st.cards')}</dt><dd class="${t.red ? 'bad' : ''}">${t.yellow}/${t.red}</dd>`;
  }

  /** Our match is over: record it, resolve the 4 AI fixtures instantly, update table, open the notebook. */
  onMatchEnd(eng) {
    const s = this.state, ctx = s.matchContext();
    if (ctx?.intra || eng.intra) { this.onIntraEnd(eng); return; }   // v3.31
    const [a, b] = eng.sides;
    // v3.4 match log (memory only): every duel + per-team summary, exported from the Match Summary
    const fr = !!ctx.friendly;   // v3.29: a preseason friendly — no table, no season stats, no REVIEW / AFTER_GAME, no bans
    this.lastMatchLog = eng.logData({ md: ctx.md ?? ctx.seedKey, friendly: fr, date: s.calendar.date, opponent: ctx.opp.name, venue: ctx.venue, oppStrength: ctx.opp.strength, squadRep: s.rep.squad, captain: s.duties?.captain || null });
    const result = a.score > b.score ? 'W' : a.score === b.score ? 'D' : 'L';
    if (!fr) {
      s.league.setUserResult(ctx.fixture, a.score, b.score);
      const others = s.league.simulateOthers(ctx.md);
      this.appendLog({ minute: 90, type: 'flavor', key: 'match.others', vars: { r: { fixtures: others } }, side: -1, r: 0 });
    }
    const played = a.all.filter(p => eng.everPlayed.has(p.id));   // starters + substitutes (v2.6: minus empty slots)
    // v3.23: the man of the match is chosen BEFORE the report — outfield kids only (whoever stood in goal / is tagged GK is never the subject of REVIEW)
    const outfield = played.filter(p => !eng.isGK(p) && !GameState.isKeeper(p)).map(p => [p.id, { ...eng.st(p) }]);
    const motm = s.pickMotm(outfield, s.calendar.date)?.pid || null;
    const sample = shuffle(played).slice(0, 3);   // (same Math.random consumption as before v3.23)
    if (motm && !sample.some(p => p.id === motm) && sample.length) sample[sample.length - 1] = played.find(p => p.id === motm);   // he replaces the last of the three
    s.lastReport = {
      md: ctx.md, ...(fr ? { friendly: true, fr: ctx.fr } : {}), opponent: ctx.opp.name, venue: ctx.venue, gf: a.score, ga: b.score, result, coh: Math.round(s.cohesion ?? COH.START),   // v3.21
      atmos: s.bonds ? +s.atmos().toFixed(3) : null,   // v3.25 (harness only — never shown)
      // v2.1: Match Summary data (identical for visual and instant matches: both come from the same tick())
      events: eng.matchEvents.map(e => ({ ...e })), ht: eng.htScore || null, instant: !!eng.instant,
      talk: null,   // v3.5: post-match team talk still owed (forced in the Match Summary)
      totals: [eng.teamTotals(0), eng.teamTotals(1)].map(t => ({ shots: t.shots, onTarget: t.onTarget, passOk: t.passOk, passFail: t.passFail, yellow: t.yellow, red: t.red })),
      poss: Math.round(eng.possTicks[0] / ((eng.possTicks[0] + eng.possTicks[1]) || 1) * 100),
      motm,
      players: sample.map(p => ({
        id: p.id, stats: { ...eng.st(p) },
        tired: eng.tired.has(p.id), oop: false, gk: eng.lineOf.get(p.id) === 'GK', role: (p.tags || [])[0] || null,   // v3.0
        roles: rolesOf(p).map(r => ({ id: r.id, level: r.level })),   // v3.19: both slots + levels
      })),
    };
    // v3.7 hidden captain traits: what the coach SAW of the armband + subtle clues about the 3 sampled kids (words only, seeded)
    const capRep = eng.captainReport();
    s.lastReport.capObs = captainObservation(capRep, ctx.md ?? ctx.seedKey);
    for (const pr of s.lastReport.players) { const k = psychClue(s.player(pr.id), ctx.md ?? ctx.seedKey, capRep?.id); if (k) pr.psy = k; }
    s.recordMatchClues(s.lastReport, s.calendar.date);   // v3.18: one clue per Notebook kid (an episode, sometimes wrong)
    if (!fr) {
      s.trackRoles(eng.everPlayed);   // v3.18: roles that played this match now cost morale to change
      s.tickComplaints(s.calendar.date);   // v3.20: parents' "wrong role" complaints count this match (before tonight's talk)
      s.startReview(result, outfield, s.calendar.date, ctx.md);   // v3.19: REVIEW.EXE owed after a win / draw (loss → streak); v3.23: outfield kids only
    }
    if (this.events.enabled) s.blameRoll(eng, result); else { const cm = s.clashMeta?.(); if (cm) { cm.post = null; cm.tilt = null; } }   // v3.27: "It's your fault" (before the remarks: it tilts them)
    if (!fr) {
      s.startAfter(result, played.map(p => [p.id, { ...eng.st(p) }]), eng.matchEvents, s.calendar.date, ctx.md);   // v3.20: AFTER_GAME.EXE after a loss / draw
      s.recordSeasonStats(played.map(p => [p.id, eng.st(p)]), new Set(played.filter(p => eng.isGK(p)).map(p => p.id)), eng.lineOf);   // v3.24: + who kept goal; v3.28: + line
      s.league.recordKids(b.all.map(p => [p.id, eng.st(p)]));
      s.league.aiAfterMatch(ctx.opp, new Map(b.all.map(p => [p.id, eng.energy.get(p.id)])));   // v3.4: the opponent keeps his tired legs   // v1.7: opponent kids feed the league leaders
    }
    s.recordCoachNotes(s.lastReport);
    s.applyLiveFatigue(eng);
    s.applyMatchDynamics(eng, result, capRep, { friendly: fr });
    s.trackPositions(eng);   // v3.6: out-of-position streaks (live + Quick Sim)
    if (!fr) s.trackCaptaincy(eng, result, capRep);   // v3.8: armband tenure, bench streaks, promised pitch time (before bans tick down); v3.29: league only
    s.bondMatch(eng, result);   // v3.25: side by side, assists, the win, blame, the fight for a place, twins
    s.lastReport.bondCause = s.bondCauseOf(eng);   // v3.25: a lost pass between two kids the coach knows don't get on
    if (fr) this.applyFriendlyKnocks(eng); else this.applyAvailabilityAfterMatch(eng, ctx);   // v2.2; v3.29: a friendly — knocks only (≤ 3 days), no bans
    s.signal('match.end', { opp: ctx.opp.id ?? ctx.opp.name, gf: a.score, ga: b.score, res: result, margin: a.score - b.score, md: ctx.md ?? null,   // v3.32
      venue: ctx.venue, scorers: played.filter(p => eng.st(p).goals > 0).map(p => p.id), motm, friendly: fr });
    s.scanHealth();   // v3.32: match injuries / knocks
    if (s.cheats?.forceWin) s.cheats.forceWin = false;   // v1.8: one-shot debug cheat
    this.debug?.render();
    s.phase = 'post';
    s.notebookUnlocked = true;
    this.nbTab = 'match';   // v3.25: a new match opens on its own tab
    s.save();
    if (!fr) this.tableMd = ctx.md;
    this.renderAll();
    this.$('tk-notes').classList.add('alert');
    if (eng.instant) {   // v2.0 Quick Sim
      this.renderLive(eng);
      this.appendLog({ minute: 90, type: 'coach', key: 'match.instantDone', vars: {}, side: -1, r: 0 });
      this.show('notes');   // v3.9: Quick Sim → straight to the Notebook; the Match Summary (+ team talk) opens only on request
      return;
    }
    // v2.1: full time → MATCH SUMMARY scoreboard first (a short beat so the final whistle lands on the pitch)
    setTimeout(() => { if (s.phase === 'post' && s.lastReport) this.summary.open(s.lastReport); }, 700);
  }

  /* ---------- v3.18 CLUES ---------- */
  /** One clue line: date, source icon, text, ✓ confirmed (never hidden, never resolved). */
  clueLine(p, c) {
    const ok = clueConfirmed(p.clues, c), src = L.t('clue.src.' + c.source, { r: c.ref });
    return `<li class="clue${c.seen ? '' : ' new'}${ok ? ' ok' : ''}" data-sig="${c.signal || ''}"><span class="cl-d">${esc(fmtDate(c.date, { day: 'numeric', month: 'short' }))}</span>`
      + `<span class="cl-src" title="${esc(src)}" aria-label="${esc(src)}">${CLUES.SOURCES[c.source] || '\u2022'}</span><span class="cl-t">${c.mix ? (this.state.twinsKnown(p) ? '<s>' : '') + esc(L.t('twins.mix', { k: L.name(p.name) })) + ' ' : ''}${esc(clueText(c))}${c.mix && this.state.twinsKnown(p) ? '</s>' : ''}</span>`
      + `${ok ? `<b class="cl-ok">${L.t('clue.confirmed')}</b>` : ''}</li>`;
  }
  /** Clues block, newest first; max → the rest folds into "All clues (n)". */
  cluesBlock(p, max = Infinity, keeper = false) {
    const list = [...(p.clues || [])].reverse();
    if (!list.length) return `<fieldset class="nb-clues"><legend>${L.t('nb.clues')}</legend><p class="pi-none">${L.t(keeper ? 'nb.cluesKeeper' : 'nb.cluesNone')}</p></fieldset>`;   // v3.23: a keeper has no roles yet
    const top = list.slice(0, max), rest = list.slice(max);
    return `<fieldset class="nb-clues"><legend>${L.t('nb.clues')}</legend><ul>${top.map(c => this.clueLine(p, c)).join('')}</ul>`
      + (rest.length ? `<details class="nb-more"><summary>${L.t('nb.cluesAll', { n: list.length })}</summary><ul>${rest.map(c => this.clueLine(p, c)).join('')}</ul></details>` : '')
      + '</fieldset>';
  }
  /** 📝 when he has clues the coach has not opened yet; hover = the latest CLUES.TIP. */
  clueBadge(p) {
    if (!unseenClues(p)) return '';
    const tip = [L.t('clue.badge'), ...[...p.clues].reverse().slice(0, CLUES.TIP).map(c => `${fmtDate(c.date, { day: 'numeric', month: 'short' })} ${CLUES.SOURCES[c.source] || ''} ${clueText(c)}`)].join('\n');
    return `<span class="clue-badge" title="${esc(tip)}" aria-label="${esc(tip)}">\u{1F4DD}</span>`;
  }
  /** The three Notebook cards are on screen → their clues are read. */
  markNotebookSeen() {
    const rep = this.state.lastReport;
    for (const pr of rep?.players || []) if (this.state.markCluesSeen(pr.id)) this.dropClueBadge(pr.id);
  }
  /** Read → take his 📝 off the roster row and the board dot in place (no re-render). */
  dropClueBadge(id) {
    document.querySelectorAll(`#roster .r-row[data-id="${id}"] .clue-badge, #tac-board .pl[data-pid="${id}"] .clue-badge`).forEach(b => b.remove());
  }

  /* ---------- NOTEBOOK ---------- */
  /** v3.7: one qualitative line about the kid who wore the armband (never the trait, never numbers). */
  captainNoteHTML(rep) {
    const o = rep.capObs, p = o && this.state.player(o.pid);
    if (!p) return '';
    return `<p class="nb-captain"><span class="duty-badge d-captain">C</span> <b>${L.t('nb.armband')}:</b> ${esc(L.t(o.key, { k: L.name(p.name) }))}</p>`;
  }
  /** v3.25: the Notebook's tabs — the match (as before) and "Locker room" (what the coach knows about the bonds). */
  nbTabs() {
    if (!this.state.bonds) return '';
    const t = this.nbTab || 'match';
    return `<div class="nb-tabs" role="tablist">${['match', 'locker'].map(k => `<button type="button" class="nb-tab${t === k ? ' on' : ''}" role="tab" aria-selected="${t === k}" data-nbtab="${k}">${L.t('nb.tab.' + k)}</button>`).join('')}</div>`;
  }
  /** "Locker room": loners on top, then every known link (icon · both names · the band word · source · date), both kids'
      words side by side, yard roots, the twins line. Never a number. */
  renderLockerTab() {
    const s = this.state, nm = id => esc(squadName(s.player(id), s.squad)), day = d => esc(fmtDate(d, { day: 'numeric', month: 'short' }));
    const notes = [];
    for (const p of s.squad) for (const n of p.bondNotes || []) notes.push({ owner: p.id, ...n });
    const lone = s.squad.map(p => ({ p, n: [...(p.bondNotes || [])].reverse().find(n => n.band === 'alone') })).filter(x => x.n);
    const pairs = new Map();
    for (const n of notes) if (n.with && s.player(n.with) && n.band !== 'yard') { const k = bondKey(n.owner, n.with); if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(n); }
    const rows = [...pairs.entries()].map(([k, list]) => { const [a, b] = k.split('|'); return { a, b, list, kb: s.knownBond(a, b) }; })
      .sort((x, y) => ((y.kb?.date || '') > (x.kb?.date || '') ? 1 : -1));
    const stale = d => d && isoDays(d, s.calendar.date) > BOND.STALE_DAYS;
    const words = list => {   // both kids' own words side by side (talk notes), the rest as a list
      const own = list.filter(n => n.source === 'talk' && n.by), other = list.filter(n => !(n.source === 'talk' && n.by));
      const side = own.length ? `<div class="bn-sides">${[...new Set(own.map(n => n.by.pid))].map(pid => { const n = own.filter(x => x.by.pid === pid).pop();
        return `<div class="bn-side${stale(n.date) ? ' stale' : ''}">${esc(bondNoteText(s, n))} <small>${day(n.date)}</small></div>`; }).join('')}</div>` : '';
      return side + (other.length ? `<ul class="bn-list">${other.slice(-4).reverse().map(n => `<li class="${stale(n.date) ? 'stale' : ''}${n.mix ? ' mix' + (s.twinsKnown(s.player(n.owner)) ? ' struck' : '') : ''}">`
        + `<span class="cl-src" title="${esc(L.t('bn.src.' + n.source))}">${BOND_SRC[n.source] || '\u2022'}</span> ${esc(bondNoteText(s, n))} <small>${day(n.date)}</small>${stale(n.date) ? ` <em class="bn-stale">${L.t('bn.staleTag')}</em>` : ''}</li>`).join('')}</ul>` : '');
    };
    const yard = notes.filter(n => n.band === 'yard' && s.player(n.with));
    const twins = s.squad.filter(p => p.twinId && s.player(p.twinId) && p.id < p.twinId && s.twinsKnown(p));
    const body = `
      ${lone.length ? `<fieldset class="bn-lone"><legend>${L.t('bn.loneHead')}</legend><ul>${lone.map(({ p, n }) => `<li class="${stale(n.date) ? 'stale' : ''}">${esc(L.t('bn.note.alone', { a: L.name(p.name) }))} <small>${day(n.date)}</small></li>`).join('')}</ul></fieldset>` : ''}
      <fieldset class="bn-pairs"><legend>${L.t('bn.pairsHead')}</legend>${rows.length ? rows.map(r => `<div class="bn-pair${r.kb?.stale ? ' stale' : ''}">
        <div class="bn-ph"><span class="bn-ico">${BOND_ICONS[r.kb?.band] || BOND_ICONS[r.list[r.list.length - 1].band] || '\u2022'}</span> <b>${nm(r.a)}</b> &amp; <b>${nm(r.b)}</b> — ${esc(L.t('bn.band.' + (r.kb?.band || r.list[r.list.length - 1].band)))}${r.kb?.confirmed ? ` <b class="cl-ok">${L.t('clue.confirmed')}</b>` : ''}${r.kb?.stale ? ` <em class="bn-stale">${L.t('bn.staleTag')}</em>` : ''}</div>
        ${this.sidesLine(r.a, r.b)}${words(r.list)}</div>`).join('') : `<p class="pi-none">${L.t('bn.pairsNone')}</p>`}</fieldset>
      ${yard.length ? `<fieldset class="bn-yard"><legend>${L.t('bn.yardHead')}</legend><ul>${yard.map(n => `<li>${BOND_SRC.yard} ${esc(L.t('bn.note.yard', { a: L.name(s.player(n.owner).name), b: L.name(s.player(n.with).name), y: L.t('yard.street.' + kidRoots(s.player(n.owner)).yard) }))}</li>`).join('')}</ul></fieldset>` : ''}
      ${twins.length ? `<fieldset class="bn-twins"><legend>${L.t('bn.twinsHead')}</legend><ul>${twins.map(p => { const c = twinCowlick(p, s.player(p.twinId)); return `<li>${esc(L.t('twins.line', { k: L.name(c.name) }))}</li>`; }).join('')}</ul></fieldset>` : ''}`;
    return `<div class="nb-locker">${body}</div>`;
  }
  /** v3.27: both kids' words side by side — "from Petya: mates · from Kolya: don't get on" (only when both have spoken). */
  sidesLine(a, b) {
    const s = this.state, sd = s.pairSides?.(a, b);
    if (!sd) return '';
    return `<p class="bn-twoside${sd.two ? ' differ' : ''}">${esc(L.t('bn.sides', { a: L.name(s.player(a).name), wa: L.t('bn.band.' + sd.a), b: L.name(s.player(b).name), wb: L.t('bn.band.' + sd.b) }))}</p>`;
  }
  /** v3.30: the father's notebook from the Notebook header (read only). */
  fatherBtn() { return `<div class="nb-father"><button class="btn" type="button" id="btn-fnote">&#9998; ${L.t('fn.btn')}</button></div>`; }
  /** v3.30: the coach's name in the Start menu header. */
  renderCoach() {
    const el = this.$('sm-coach'), n = this.state.coachName?.();
    if (!el) return;
    el.hidden = !n; el.textContent = n ? L.t('sm.coach', { n }) : '';
  }
  /** v3.30: the Dashboard before the team exists (16–20 Aug): the trial Saturday circled, one button [ TO SATURDAY ]. */
  renderWait() {
    const s = this.state, lg = s.league, date = this.cal.date, trial = s.calendar.trial, n = daysBetween(date, trial);
    const when = n <= 0 ? `<span class="today">${L.t('dash.today')}</span>` : n === 1 ? L.t('dash.tomorrow') : L.t('dash.inDays', { n });
    this.$('next-event').innerHTML = `
      <div class="ne-row">${emblemHTML(lg.team(0), 'lg')}<div class="ne-date"><div class="ev-when">${when}</div>
        <div class="ne-day">${fmtDate(trial, { day: 'numeric' })}</div>
        <div class="ne-month">${fmtDate(trial, { weekday: 'short', month: 'short' })}</div></div></div>
      <div class="ev-title">${L.t('wait.title')}</div>
      <div class="ev-sub">${L.t('wait.sub', { date: fmtDate(trial, { weekday: 'short', day: 'numeric', month: 'short' }) })}</div>`;
    this.$('today-box').innerHTML = `<div class="td-head"><b>${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'short' })}</b>
      <span class="td-kind k-off">${L.t('today.kind.off')}</span></div><div class="td-note">${L.t('wait.today')}</div>`;
    this.$('cal-legend').innerHTML = ['trial', 'friendly', 'match', 'today'].map(k => `<li><i class="sw sw-${k}"></i>${L.t('cal.lg.' + k)}</li>`).join('');
    this.$('club-kv').innerHTML = `${s.coach ? `<dt>${L.t('dash.coach')}</dt><dd>${esc(s.coachName())}</dd>` : ''}
      <dt>${L.t('dash.budget')}</dt><dd class="money${s.budget < 0 ? ' debt' : ''}">${money(s.budget)}</dd>
      <dt>${L.t('dash.squad')}</dt><dd>${L.t('wait.noTeam')}</dd>`;
    const btn = this.$('btn-sim');
    btn.disabled = !!this.waitT; btn.classList.add('pulse');
    btn.innerHTML = L.t(this.waitT ? 'dash.simming' : 'wait.btn');
    this.$('sim-hint').innerHTML = L.t('wait.hint');
    this.renderCalendar();
    this.renderTicker();
    this.$('md-fx-label').textContent = L.t('dash.thisMd', { md: 1 });
    this.$('md-fixtures').innerHTML = lg.fixturesOf(1).map(f => this.fixtureHTML(f)).join('');
    this.renderMiniTable();
    this.$('dash-status').textContent = L.t('dash.status.wait');
    this.$('dash-season').textContent = `${L.t('dash.season', this.seasonVars())} · v${APP_VERSION}`;
    this.$('tray-date').textContent = fmtDate(this.cal.date, { day: 'numeric', month: 'short', year: 'numeric' });
    this.tutorial.refresh('dashboard');
  }
  /** v3.30: [ TO SATURDAY ] — 16–20 Aug pass one by one (no squad routine: GameState.waitDay), then the trial-day draft opens.
      waitMs = 0 (tests / scripted coaches) runs them at once. */
  toSaturday() {
    const s = this.state;
    if (this.waitT || s.phase !== 'wait') return;
    const ms = this.autoPolicy ? 0 : this.waitMs ?? 260;
    const done = () => { clearInterval(this.waitT); this.waitT = null; this.calMonth = null; this.renderAll(); if (s.phase === 'draft') this.draft.open(); if (s.phase === 'arrival') this.arrival.open(); };   // v3.31
    if (!ms) { while (s.waitDay()); done(); return; }
    this.waitT = setInterval(() => { this.calMonth = null; if (s.waitDay()) this.renderWait(); else done(); }, ms);
    this.renderWait();
  }
  renderNotebook() {
    const body = this.$('notes-body');
    const rep = this.state.lastReport;
    if (this.state.bonds && this.nbTab === 'locker') {   // v3.25 (between matches show() opens this tab; the Match tab then shows the lock)
      body.innerHTML = this.fatherBtn() + this.nbTabs() + `<p class="nb-hint">${L.t('bn.hint')}</p>` + this.renderLockerTab();
      this.$('notes-status').textContent = L.t('bn.status');
      return;
    }
    if (!this.state.notebookUnlocked || !rep) {
      body.innerHTML = this.fatherBtn() + this.nbTabs() + `<div class="locked-msg">${L.t('notes.lockedMsg')}</div>`;
      this.$('notes-status').textContent = L.t('notes.locked');
      return;
    }
    const cards = rep.players.map(pr => {
      const { id, stats: s } = pr;
      const p = this.state.player(id);
      if (!p) return '';
      const season = this.state.seasonOf(id);
      const rateLine = (label, ok, fail, sOk, sFail) => {
        const tot = ok + fail, sTot = sOk + sFail;
        const r = tot ? Math.round(ok / tot * 100) : null, sr = sTot ? Math.round(sOk / sTot * 100) : null;
        return `<b>${label}:</b> <span style="${rateStyle(r)}">${tot ? `${ok}/${tot}` : '—'}${r != null ? ` (${r}%)` : ''}</span>`
          + ` <span class="avg">(${L.t('nb.season')}: <span style="${rateStyle(sr)}">${sr != null ? sr + '%' : '—'}</span>)</span>`;
      };
      const lines = [
        rateLine(L.t('nb.passes'), s.passOk, s.passFail, season.passOk, season.passFail),
        rateLine(L.t('nb.tackles'), s.tackles, s.tacklesLost, season.tackles, season.tacklesLost),
        rateLine(L.t('nb.dribbles'), s.dribbleOk, s.dribbleFail, season.dribbleOk, season.dribbleFail),
        L.t('nb.intercepts', { a: s.intercepts || 0, b: season.intercepts || 0 }),
        L.t('nb.shots', { a: s.shots, b: s.onTarget, c: s.goals, g: season.goals }),
      ];
      if (pr.gk || s.saves) lines.push(L.t('nb.saves', { a: s.saves, b: season.saves }));
      if (s.yellow || s.red) lines.push(L.t('notes.cards', { a: s.yellow, b: s.red }));
      lines.push(`${L.t('notes.energy', { a: Math.round(p.energy) })} · ${L.t('nb.apps', { n: season.apps })}`);
      if (pr.roles?.length || (!pr.roles && pr.role)) lines.push(esc(L.t('note.role', { r: this.roleNames(pr) })));   // v3.18: a stat line, not part of the coach's note
      const note = coachNote(p, s, pr).filter(k => k in I18N.en).map(k => L.t(k)).join(' ');
      // v3.19: roles come only from REVIEW.EXE — the Notebook can only take one away (v3.18 cost; free until it has played a match)
      const btns = rolesOf(p).map(r => {
        const cost = this.state.roleChangeCost(p, false, r.id);
        const price = `<em class="role-cost">${esc(cost ? L.t('role.cost', { m: '\u2212' + Math.abs(cost) }) : L.t('notes.removeFree'))}</em>`;
        return `<button class="btn" data-rmrole="${r.id}" data-id="${p.id}" title="${esc(L.tagDesc(r.id))}">${L.t('notes.remove', { t: esc(L.tag(r.id)) })}${price}</button>`;
      }).join('');
      return `<article class="card" data-pid="${p.id}">
        <div class="nb-face"><span class="portrait lg">${p.portraitSvg}</span></div>
        <h3><span class="num dark">${p.number}</span>${esc(L.name(p.name))}<span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span>${this.dutyBadges(p)}${id === rep.motm ? `<span class="motm" title="${esc(L.t('nb.motm'))}">\u2606 ${L.t('nb.motm')}</span>` : ''}</h3>
        <ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul>
        <p class="coach-note"><b>${L.t('nb.coachNote')}:</b> ${esc(note)}</p>
        <div class="cur tags">${p.tags.map(t => this.tagChip(t, p.id, false)).join('') || `<span style="color:#6f6754">${L.t('notes.noTags')}</span>`}</div>
        <div class="rm-roles">${btns}</div>
        ${this.cluesBlock(p, CLUES.TIP, pr.gk || GameState.isKeeper(p))}
      </article>`;
    }).join('');
    // v3.18: everybody else who has clues — collapsed; opening a name = opening his card (marks his clues read)
    const inCards = new Set(rep.players.map(pr => pr.id));
    const others = this.state.squad.filter(p => !inCards.has(p.id) && p.clues?.length).sort((a, b) => unseenClues(b) - unseenClues(a) || a.number - b.number);
    const otherHtml = others.length ? `<fieldset class="nb-others"><legend>${L.t('nb.otherClues')}</legend><p class="nb-legend">${L.t('nb.otherHint')}</p>
      ${others.map(p => `<details class="nb-kid" data-cluekid="${p.id}" data-pid="${p.id}"><summary><span class="num dark">${p.number}</span> ${esc(L.name(p.name))}
        <span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span>${p.tags.map(t => this.tagChip(t, p.id, false)).join('')}${this.clueBadge(p)}</summary>
        ${this.cluesBlock(p)}</details>`).join('')}</fieldset>` : '';
    const back = this.state.phase === 'post' ? `<div class="row-btns"><button class="btn go big" id="btn-back">${L.t(this.state.afterPending ? 'notes.backAfter' : this.state.reviewPending ? 'notes.backReview' : 'notes.back')}</button></div>` : '';
    body.innerHTML = this.fatherBtn() + this.nbTabs() + `
      <div class="nb-head">
        <h2>${L.t(rep.friendly ? 'notes.headFr' : 'notes.head', { n: rep.md, o: esc(L.team(rep.opponent)) })}</h2>
        <span class="res ${rep.result}">${L.t('res.' + rep.result)} &nbsp;${rep.gf} - ${rep.ga}</span>
      </div>
      ${this.state.phase === 'post' ? `<p class="nb-talk${this.state.talkPending ? ' pending' : ''}">${L.t(this.state.talkPending ? 'tt.nbPending' : 'tt.nbDone')} <button class="btn" id="btn-nb-msum" type="button">${L.t('tt.nbOpen')}</button></p>` : ''}
      <p class="nb-hint">${L.t('notes.hint')}</p>
      <p class="nb-legend"><span style="${rateStyle(80)}">■ &gt; 75%</span> · <span style="${rateStyle(30)}">■ &lt; 40%</span> · ${L.t('nb.legend')}</p>
      ${this.captainNoteHTML(rep)}<div class="cards">${cards}</div>${otherHtml}${back}`;
    this.$('notes-status').textContent = L.t(rep.friendly ? 'notes.statusFr' : 'notes.status', { n: rep.md });
  }
}

