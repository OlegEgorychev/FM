/* =========================================================
   v3.31 CAMP — UIController methods (after 12-ui.js: the class must exist). Views: 11p-camp.js; state: 05d-camp.js.
   ========================================================= */
Object.assign(UIController.prototype, {
  /** The empty shirt of a short-handed side (v2.6 `missing`): a clone of a squad kid under a ghost id, never on the pitch. */
  campGhost(si, i) {
    const g = new Player(JSON.parse(JSON.stringify(this.state.squad[0])));
    Object.assign(g, { id: `ghost${si}_${i}`, name: '—', number: 0, energy: 100, clues: [], flags: [] });
    return g;
  },
  campTeams(cp) {
    const s = this.state, ghosts = [];
    const make = (ids, si) => ids.map((id, i) => { const p = id && s.player(id); if (p) return p; const g = this.campGhost(si, i); ghosts.push(g.id); return g; });
    return { home: { name: CAMP.SIDES[0], players: make(cp.sides[0], 0), formation: s.formation }, away: { name: CAMP.SIDES[1], players: make(cp.sides[1], 1), formation: s.formation }, ghosts };
  },
  /** MatchEngine(home = Bibs, away = Shirts): no cohesion / bond terms, neutral rep, no captain, no shouts, no Force Win. */
  campCreateEngine() {
    const s = this.state, cp = s.campPrep(), t = this.campTeams(cp);
    s.notebookUnlocked = false;
    this.syncLocks();
    this.engine = new MatchEngine(t.home, t.away, {
      onLog: e => this.appendLog(e),
      onUpdate: eng => this.renderLive(eng),
      onSpeed: d => { this.radar.setTempo(d); this.renderMatchChrome(); },
      onGoal: () => { const el = this.$('sb-score'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
      onEnd: eng => this.onMatchEnd(eng),
      onHalfTime: eng => this.onHalfTime(eng),
      onSub: (out, inP) => this.onSub(out, inP),
    }, { intra: true, mentality: 'balanced', oppMentality: 'balanced', speed: this.speed, forceWin: false, missing: t.ghosts, squadRep: 50,
      duties: () => ({}), md: s.calendar.date + '#intra', cohesion: [null, null], bonds: null });
    if (t.ghosts.length) this.engine.log('turn', 'camp.short', { n: cp.n }, -1);
    this.liveSel = null;
    this.campRadarFromEngine();
    return this.engine;
  },
  /** The pitch tokens from the engine's sides (empty shirts: no token) — at kick-off and after half-time changes. */
  campRadarFromEngine() {
    if (!this.engine) return;
    this.radar.setup(this.engine.sides.map(sd => ({ ...sd, entries: sd.entries.filter(e => !GameState.isGhost(e.p)) })));
    this.campMarkTokens();
  },
  /** The live roster of an internal match: both sides, the pencil marks; a click pencils the kid for this half. */
  renderIntraRoster() {
    const s = this.state, eng = this.engine, cp = s.dayState().camp, slots = s.slots();
    const half = eng && (eng.htLogged || eng.minute > 45) ? 2 : 1, pen = cp?.pencil?.[half] || [];
    const sideIds = si => eng ? eng.sides[si].entries.map(e => e.p).filter(p => !GameState.isGhost(p)) : (cp?.sides[si] || []).map(id => id && s.player(id)).filter(Boolean);
    const lineOf = (p, si) => eng ? eng.lineOf.get(p.id) : slots[(cp?.sides[si] || []).indexOf(p.id)]?.line;
    const over = !!eng?.finished;
    const row = (p, si) => {
      const st = eng?.sentOff.has(p.id) ? 'sent' : eng?.subbedOff.has(p.id) ? 'off' : '', on = pen.includes(p.id);
      return `<div class="r-row lr starter intra s${si}${on ? ' pen' : ''}${over || st ? ' disabled' : ''}" data-id="${p.id}" role="option" tabindex="${over ? -1 : 0}" aria-selected="${on}">
        <span class="portrait sm">${p.portraitSvg}</span><span class="num">${p.number}</span><span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span>
        <span class="lr-name"><b>${esc(squadName(p, s.squad))}${on ? ' <span class="lr-pen">\u270E</span>' : ''}</b><span class="lr-sub">${this.infoBtn(p)}<small>${st ? L.t('lr.' + st) : L.line(lineOf(p, si) || 'MID')}</small></span></span>
        <div class="energy"><i></i><span></span></div><span class="lr-cards"></span></div>`;
    };
    const box = this.$('live-roster'), keep = box.scrollTop;
    const out = s.squad.filter(p => ![0, 1].some(si => sideIds(si).includes(p)));
    box.innerHTML = [0, 1].map(si => `<div class="r-grp s${si}">${esc(L.team(CAMP.SIDES[si]))}</div>` + sideIds(si).map(p => row(p, si)).join('')).join('')
      + (out.length ? `<div class="r-grp">${L.t('camp.m.sitting')}</div>` + out.map(p => `<div class="r-row lr bench disabled" data-id="${p.id}"><span class="portrait sm">${p.portraitSvg}</span><span class="num">${p.number}</span><span class="pos none"></span><span class="lr-name"><b>${esc(squadName(p, s.squad))}</b><span class="lr-sub">${this.infoBtn(p)}</span></span><div class="energy"><i></i><span></span></div><span class="lr-cards"></span></div>`).join('') : '');
    box.scrollTop = keep;
    this.lrRefs = [...box.querySelectorAll('.r-row')].map(el => ({ id: el.dataset.id, bar: el.querySelector('.energy'), fill: el.querySelector('.energy i'), txt: el.querySelector('.energy span'), cards: el.querySelector('.lr-cards') }));
    this.$('lr-subs').textContent = L.t('camp.m.pens', { n: pen.length, m: CAMP.PENCIL }) + ' · ' + L.t(half === 2 ? 'camp.m.half2' : 'camp.m.half1');
    this.$('lr-help').textContent = L.t(over ? 'lr.help.over' : 'camp.lr.help', { m: CAMP.PENCIL });
    this.updateLiveRoster();
    this.campMarkTokens();
  },
  /** Pencil from the live roster or a token on the pitch (this half; before kick-off = the first half). */
  campPencilClick(id) {
    const s = this.state, eng = this.engine;
    if (eng?.finished || !s.player(id) || s.phase !== 'matchday') return;
    const half = eng && (eng.htLogged || eng.minute > 45) ? 2 : 1, cp = s.campPrep(), l = cp.pencil[half] || [];
    if (!s.campPencil(id, half) && !l.includes(id) && l.length >= CAMP.PENCIL) this.alert(L.t('camp.pen.full', { m: CAMP.PENCIL }), L.t('camp.m.title'), 'warn');
    this.renderLiveRoster();
    if (this.campMatch.isOpen) this.campMatch.render();
  },
  campMarkTokens() {
    const cp = this.state.dayState?.().camp, eng = this.engine, half = eng && (eng.htLogged || eng.minute > 45) ? 2 : 1, pen = cp?.pencil?.[half] || [];
    this.$('radar-view').classList.toggle('intra', !!this.state.matchContext?.()?.intra);
    for (const d of this.$('radar').querySelectorAll('.pl[data-pid]')) d.classList.toggle('pen', pen.includes(d.dataset.pid));
  },
  /** 21 Aug half-time: "Two latecomers" → [ Let them play ] (v3.31.1: an empty shirt first — the side with fewer kids; only with no empty
      shirt left he replaces the most tired kid of a side) / [ Let them watch ] (they can still pull on an empty shirt in the split window). */
  campLatePending() { const c = this.state.camp; return !!c && !c.lateDone && c.late.length && this.state.calendar.date === Object.values(c.arrived)[0]; },
  campLateAsk(done) {
    const s = this.state, kids = s.camp.late.map(id => s.globalPlayers.find(p => p.id === id)).filter(Boolean);
    const answer = mode => {
      const eng = this.engine, joined = s.campLateJoin(mode);
      if (mode === 'play' && eng) joined.forEach((p, i) => {
        const ghosts = si => eng.sides[si].entries.map((x, k) => (GameState.isGhost(x.p) ? k : -1)).filter(k => k >= 0);
        const free = [0, 1].filter(si => ghosts(si).length).sort((a, b) => ghosts(b).length - ghosts(a).length || a - b)[0];
        if (free != null) { eng.fillShirt(free, ghosts(free)[0], p); return; }
        const si = i % 2, on = eng.sides[si].entries.map(x => x.p).filter(q => !GameState.isGhost(q) && !eng.sentOff.has(q.id));
        const tired = on.filter(q => !eng.isGK(q)).sort((a, b) => eng.energy.get(a.id) - eng.energy.get(b.id) || a.number - b.number)[0];
        if (tired) eng.substitute(tired.id, p, si);
      });
      this.campRadarFromEngine();
      this.renderLiveRoster();
      done?.();
    };
    if (this.autoPolicy) { const i = this.policyPick('camp.late', [{ key: 'play' }, { key: 'watch' }]); answer(i === 1 ? 'watch' : 'play'); return; }
    this.modal.show({ title: L.t('camp.late.title'), icon: 'info',
      html: `<p>${esc(L.t('camp.late.text', { a: L.name(kids[0]?.name || ''), b: L.name(kids[1]?.name || '') }))}</p><div class="late-faces">${kids.map(p => `<span class="portrait">${p.portraitSvg}</span>`).join('')}</div>`,
      buttons: [{ label: L.t('camp.late.btnPlay'), primary: true, onClick: () => answer('play') }, { label: L.t('camp.late.btnWatch'), onClick: () => answer('watch') }] });
  },
  /** Too few kids came for two sides of CAMP.MIN_SIDE: no internal match today (a message, the day closes). */
  campCancelDay() {
    const s = this.state;
    if (s.phase !== 'matchday') return;
    this.campMatch.close?.();
    s.campCancelMatch();
    if (this.autoPolicy) return;
    this.alert(L.t('camp.cancel.text', { n: CAMP.MIN_SIDE * 2 }), L.t('camp.cancel.title'), 'warn', [{ label: L.t('ui.ok'), primary: true, onClick: () => this.closeMatchday() }]);
  },
  /** Quick Sim of an internal match: the trial day stops at half-time for the latecomers, then finishes. */
  campInstant() {
    const eng = this.engine, t0 = performance.now();
    this.$('ht-banner').hidden = true;
    const late = this.campLatePending();
    eng.runInstant({ untilHT: late });
    if (eng.finished) { this.lastSimMs = performance.now() - t0; return; }
    this.campLateAsk(() => { const t1 = performance.now(); eng.runInstant(); this.lastSimMs = performance.now() - t1; });
  },
  /** Full time of an internal match: the counters, the pencil clues, the results window (no Coach's Word / REVIEW / AFTER / table). */
  onIntraEnd(eng) {
    const s = this.state, cp = s.dayState().camp;
    this.lastMatchLog = eng.logData({ md: 'intra', friendly: true, intra: true, date: s.calendar.date, opponent: CAMP.SIDES[1], venue: 'home', oppStrength: null, squadRep: 50, captain: null });
    const g = s.campMatchEnd(eng, { instant: !!cp?.quick && !(cp.pencil[2] || []).length });
    this.debug?.render();
    this.renderAll();
    if (eng.instant) this.renderLive(eng);
    if (this.autoPolicy) return;
    this.campResults.open(g);
  },
  /** "Don't come any more" from the profile: in person (only if he is here today) / by phone (not during a live match). */
  campCutAsk(id) {
    const s = this.state, p = s.player(id);
    if (!p || !s.camp?.open) return;
    const live = this.engine && !this.engine.finished, blk = live ? 'camp.cutNo.live' : s.campCutBlock(id);
    if (blk) { this.alert(L.t(blk, { m: CAMP.MIN }), L.t('camp.cut.title'), 'warn'); return; }
    const away = s.campCutBlock(id, 'person');
    this.profile.close();
    this.modal.show({ title: L.t('camp.cut.title'), icon: 'warn', html: `<p>${esc(L.t('camp.cut.ask', { k: L.name(p.name) }))}</p>${away ? `<p class="cut-why">${esc(L.t(away))}</p>` : ''}`,
      buttons: [
        { label: L.t('camp.cut.person'), primary: !away, disabled: !!away, title: away ? L.t(away) : '', onClick: () => this.campCutDo(id, 'person') },
        { label: L.t('camp.cut.phone'), primary: !!away, onClick: () => this.campCutDo(id, 'phone') },
        { label: L.t('squad.cancel') },
      ] });
  },
  campCutDo(id, how) {
    const s = this.state, p = s.player(id), face = p?.portraitSvg, r = s.campCut(id, how);
    if (!r) return;
    const after = () => {
      const tw = r.twin ? s.globalPlayers.find(q => q.id === r.twin) : null;
      if (tw) this.alert(L.t('camp.cut.twinGone', { k: L.name(tw.name) }), L.t('camp.cut.title'), 'info');
      this.prepareMatch(); this.renderAll();
    };
    if (how === 'person') {
      this.campTalk({ face, name: L.name(r.name), role: L.t('camp.chip'), text: L.t('camp.react.' + r.react, { b: L.name(r.other || '') }),
        choices: [{ key: 'camp.react.ok', tone: 'neutral' }], strip: 'talk.strip.touch' }, after);   // v3.31.1: "On the touchline", no budget
      return;
    }
    const who = L.t('camp.call.who.' + r.who, { k: L.name(r.name) });
    this.modal.show({ title: L.t('camp.call.title'), icon: 'info', html: `<p class="call-who">${esc(who)}</p><p class="call-line">— ${esc(L.t('camp.call.' + r.line))}</p>`, buttons: [{ label: L.t('camp.call.hang'), primary: true, onClick: after }] });
  },
  /** A one-line dialogue in the v3.17 talk box (the event engine is not involved). done(choice) after the click. */
  campTalk(d, done) {
    const view = this.events.view, eng = view.engine;
    view.engine = { choose: c => { view.engine = eng; view.close(); done?.(c); } };
    view.show(d);
  },
  /** v3.31.1 word of mouth: "Coach, can I join you?" in the locker room — his portrait, "On the touchline", no budget.
      [ Yes, get changed ] / [ Come on Saturday ] / [ No, we're full ]. */
  campNewbieAsk() {
    const s = this.state, p = s.campNewbieToday();
    if (!p || this.events.view.isOpen) return;
    const from = p.campFrom || 'school', keys = ['yes', 'sat', 'no'];
    const answer = c => { s.campNewbieAnswer(c?.ans || 'yes'); this.renderAll(); if (this.locker.isOpen) { this.locker.render(); this.locker.maybeRequest(300); } this.tutorial?.refresh('locker'); };
    if (this.autoPolicy) { answer({ ans: this.campNewbiePolicy() }); return; }
    this.campTalk({ face: p.portraitSvg, name: L.name(p.name), role: L.t('camp.nb.role', { p: L.t('camp.nb.place.' + from) }),
      text: L.t('camp.nb.ask', { line: L.t('camp.nb.line.' + from) }), strip: 'talk.strip.touch',
      choices: keys.map((k, i) => ({ key: 'camp.nb.' + k, ans: k, tone: ['green', 'gray', 'gray'][i] })) }, answer);
  },
  /** The scripted coaches: reference / greedy / overload / random "Yes" while the camp is < CAMP.YES_UNDER, then "Come on Saturday";
      first / empty the first button. */
  campNewbiePolicy() {
    const keys = ['yes', 'sat', 'no'], i = this.policyPick('camp.newbie', keys.map(k => ({ key: k })));
    return keys[i] || 'yes';
  },
  /** The registration button on the Dashboard / Team (≥ CAMP.MIN in the camp). */
  renderCampButtons() {
    const s = this.state, open = !!s.camp?.open && !s.noSquad;
    document.body.classList.toggle('camp-open', open);
    for (const id of ['btn-camp-reg', 'btn-camp-reg2']) {
      const b = this.$(id); if (!b) continue;
      b.hidden = !open;
      if (!open) continue;
      b.disabled = s.squad.length < CAMP.MIN || (this.engine && !this.engine.finished) || s.phase === 'matchday' && !!this.engine;
      b.innerHTML = L.t('camp.g.btn', { n: s.squad.length });
      b.title = L.t('camp.g.btnTip', { a: CAMP.MIN, b: CAMP.MAX });
    }
  },
  /* ----- the scripted coaches (test/policy.js) ----- */
  /** reference / greedy / overload / random: on the Monday after CAMP.POLICY_AFTER internal matches; first / empty: at the deadline. */
  policyCampDue() {
    const s = this.state, c = s.camp;
    if (!c?.open || s.phase !== 'calendar') return false;
    if (s.campDeadlineDue()) return true;
    if (['first', 'empty'].includes(this.autoPolicy)) return false;
    return c.games.length >= CAMP.POLICY_AFTER && new Date(s.calendar.date + 'T00:00:00Z').getUTCDay() === 1;
  },
  /** The registration of a scripted coach: 15 by the average rating in the camp (+1 per ✓ confirmed clue), or the first 15 by arrival. */
  policyRegister() {
    const s = this.state, pol = this.autoPolicy, kids = [...s.squad];
    let order;
    if (['first', 'empty'].includes(pol)) order = (s.camp.order || []).map(id => s.player(id)).filter(Boolean).concat(kids.filter(p => !s.camp.order.includes(p.id)));
    else {
      const score = p => (s.campAvg(p.id).avg ?? 0) + (p.clues || []).filter(c => clueConfirmed(p.clues, c)).length;
      order = kids.sort((a, b) => score(b) - score(a) || a.number - b.number);
    }
    const pick = order.slice(0, CAMP.MAX);
    // the keeper is mandatory: reference & co. take the kid who did best in goal in the internal matches (saves − goals against per
    // game, what everyone saw), first / empty the first keeper candidate by arrival; he replaces the last pick if he isn't in
    const inGoal = p => { const r = s.camp.games.flatMap(g => g.rows.filter(x => x.id === p.id && x.gk)); return r.length ? r.reduce((a, x) => a + (x.saves || 0) - (x.conceded || 0), 0) / r.length : null; };
    const cands = order.filter(p => s.campKeeperCand(p));
    const gk = ['first', 'empty'].includes(pol) ? cands[0] : [...cands].sort((a, b) => (inGoal(b) ?? -99) - (inGoal(a) ?? -99) || order.indexOf(a) - order.indexOf(b))[0];
    if (gk && !pick.includes(gk)) pick[pick.length - 1] = gk;
    this.noteChoice('register', 0, [{}], null, pol === 'first');
    return s.campRegister(pick.map(p => p.id));
  },
  /** The pencil of a scripted coach: the CAMP.PENCIL kids with the fewest camp clues (not `first` / `empty`). */
  policyPencil() {
    const s = this.state, cp = s.campPrep();
    if (['first', 'empty'].includes(this.autoPolicy)) return;
    const on = [...cp.sides[0], ...cp.sides[1]].filter(Boolean).map(id => s.player(id)).filter(Boolean);
    const n = p => (p.clues || []).filter(c => c.source === 'camp').length;
    cp.pencil[1] = on.sort((a, b) => n(a) - n(b) || a.number - b.number).slice(0, CAMP.PENCIL).map(p => p.id);
  },
});
