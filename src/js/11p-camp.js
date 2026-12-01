/* =========================================================
   v3.31 CAMP — the UI: TRIAL day arrival (trial-desk.webp), BIBS_VS_SHIRTS.EXE (the split, swaps, pencil, half-time,
   the latecomers), the internal match results, "Don't come any more" (in person / by phone), the season registration
   (roster-board.webp). The state lives in 05d-camp.js; the live match itself is the normal MATCHDAY screen (ctx.intra).
   ========================================================= */
/** One kid card at the trial desk: portrait, name, age, height, weight, "About me" (the v3.12 yard notes, 20 % untrue). */
function campKidCard(ui, p, pool, cls = '') {
  const s = ui.state, notes = DraftView.notes(p);
  const mate = notes.length < YARD.MAX || notes[0] === 'quiet' ? s.draftYardMate(p, pool) : null;
  const poolP = pool.map(id => s.globalPlayers.find(q => q.id === id)).filter(Boolean);
  return `<div class="arr-card ${cls}" data-pid="${p.id}">
    <span class="portrait arr-face">${p.portraitSvg}</span>
    <div class="arr-name">${esc(L.name(p.name))}</div>
    <dl class="arr-bio"><dt>${L.t('pi.age')}</dt><dd>${p.bio.age}</dd><dt>${L.t('pi.height')}</dt><dd>${L.t('pi.cm', { n: p.bio.height })}</dd>
      <dt>${L.t('pi.weight')}</dt><dd>${L.t('pi.kg', { n: p.bio.weight })}</dd></dl>
    <div class="arr-about">${L.t('camp.arr.about')}</div>
    <ul class="arr-notes" title="${esc(L.t('draft.notesTip'))}">${notes.filter(k => !(mate && k === 'quiet')).map(k => `<li class="${k === 'quiet' ? 'quiet' : ''}">${esc(L.t('yard.' + k))}</li>`).join('')}${mate ? `<li class="yardmate">${esc(L.t('draft.yardMate', { y: L.t('yard.street.' + kidRoots(p).yard), k: squadName(mate, poolP) }))}</li>` : ''}</ul>
  </div>`;
}

/* ---------- the trial-day desk ---------- */
class ArrivalView {
  constructor(ui) {
    this.ui = ui;
    this.layer = document.getElementById('arrival-view');
    this.grid = document.getElementById('arr-grid');
    this.shown = 0;
    const art = document.getElementById('arr-art');
    art.addEventListener('error', () => this.layer.classList.add('no-art'));   // a picture that fails → a plain desk
    art.src = CAMP.IMG.DESK;
    this.grid.addEventListener('click', () => this.revealAll());
    document.getElementById('arr-go').addEventListener('click', () => this.go());
  }
  get isOpen() { return !this.layer.hidden; }
  open() {
    if (this.ui.state.phase !== 'arrival') return;
    this.layer.hidden = false;
    this.shown = 0;
    this.render();
    clearInterval(this.t);
    const step = REDUCED_MOTION || this.ui.waitMs === 0 ? 0 : CAMP.CARD_MS;
    if (!step) this.revealAll();
    else this.t = setInterval(() => { this.shown++; this.render(); if (this.shown >= this.kids().length) clearInterval(this.t); }, step);
    this.ui.tutorial.refresh('arrival');
  }
  close() { clearInterval(this.t); this.layer.hidden = true; this.ui.tutorial.refresh('arrival'); }
  kids() { return this.ui.state.campArrivals(); }
  revealAll() { clearInterval(this.t); this.shown = this.kids().length; this.render(); }
  render() {
    const s = this.ui.state, kids = this.kids(), n = Math.min(this.shown, kids.length), pool = s.draft?.pool || [];
    this.layer.classList.toggle('compact', kids.length > CAMP.COMPACT_FROM - 1);
    this.grid.innerHTML = kids.slice(0, n).map((p, i) => campKidCard(this.ui, p, pool, i === n - 1 && n < kids.length ? 'desk' : '')).join('')
      + kids.slice(n).map(() => '<div class="arr-card empty"></div>').join('');
    document.getElementById('arr-count').textContent = L.t('camp.arr.count', { n, t: kids.length });
    const go = document.getElementById('arr-go'), all = n >= kids.length;
    go.disabled = !all;
    go.innerHTML = L.t('camp.arr.go');
    document.getElementById('arr-status').textContent = L.t(all ? 'camp.arr.ready' : 'camp.arr.skip');
  }
  go() {
    const ui = this.ui, s = ui.state;
    if (this.shown < this.kids().length) { this.revealAll(); return; }
    if (!s.finishArrival()) return;
    this.close();
    ui.cal.attach(s.calendar);
    ui.calMonth = null;
    ui.prepareMatch();
    ui.renderAll();
    ui.show('match');
    ui.campMatch.open();
  }
}

/* ---------- BIBS_VS_SHIRTS.EXE: the split before kick-off and at half-time ---------- */
class CampMatchView {
  constructor(ui) {
    this.ui = ui;
    this.layer = document.getElementById('campm-layer');
    this.body = document.getElementById('campm-body');
    this.sel = null;
    this.body.addEventListener('click', e => {
      const pen = e.target.closest('[data-pen]');
      if (pen) { this.pencil(pen.dataset.pen); return; }
      const row = e.target.closest('.cm-row[data-pid]');
      if (row && !e.target.closest('[data-info]')) this.pick(row.dataset.pid);
    });
    document.getElementById('campm-go').addEventListener('click', () => this.go(false));
    document.getElementById('campm-quick').addEventListener('click', () => this.go(true));
  }
  get isOpen() { return !this.layer.hidden; }
  get ht() { const e = this.ui.engine; return !!(e && e.paused && !e.finished); }
  open() {
    const ui = this.ui, s = ui.state, ctx = s.matchContext();
    if (!ctx?.intra || s.phase !== 'matchday') return;
    if (!ui.engine && !s.dayState().locker?.done) { ui.locker.open(); return; }
    if (ui.engine && !this.ht) return;
    if (s.campPrep().cancelled) { ui.campCancelDay(); return; }
    this.sel = null;
    this.layer.hidden = false;
    this.render();
    ui.tutorial.refresh('campmatch');
  }
  close() { this.layer.hidden = true; this.sel = null; this.ui.tutorial.refresh('campmatch'); }
  /** The ids on the pitch for a side (live engine at half-time, else today's split). */
  sideIds(si) {
    const e = this.ui.engine;
    return e ? e.sides[si].entries.map(x => (GameState.isGhost(x.p) || e.sentOff.has(x.p.id) && !e.everPlayed.has(x.p.id) ? null : x.p.id)) : this.ui.state.dayState().camp.sides[si];
  }
  render() {
    const ui = this.ui, s = ui.state, cp = s.dayState().camp || s.campPrep(), e = ui.engine, half = this.ht ? 2 : 1, slots = s.slots();
    if (!cp) return;
    const pen = cp.pencil[half] || [], energy = p => Math.round(e?.energy.get(p.id) ?? p.energy);
    const row = (id, i, si) => {
      const line = slots[i].line;
      if (!id) {   // v3.31.1: at half-time an empty shirt takes a kid who is watching
        const slot = e ? `slot:${si}:${i}` : null;
        return `<div class="cm-row empty${slot ? ' open' : ''}${slot && this.sel === slot ? ' sel' : ''}"${slot ? ` data-pid="${slot}" role="button" tabindex="0"` : ''}><span class="cm-line">${L.line(line)}</span><span class="cm-name">${L.t('camp.m.empty')}</span></div>`;
      }
      const p = s.player(id); if (!p) return '';
      const on = pen.includes(id), en = energy(p);
      return `<div class="cm-row${this.sel === id ? ' sel' : ''}${on ? ' pen' : ''}" data-pid="${id}" role="button" tabindex="0">
        <span class="cm-line">${L.line(line)}</span><span class="num">${p.number}</span><span class="portrait sm">${p.portraitSvg}</span>
        <span class="cm-name">${esc(squadName(p, s.squad))}${ui.infoBtn(p)}</span>
        <span class="energy ${ui.energyClass(en)}"><i style="width:${en}%"></i><span>${en}%</span></span>
        <button type="button" class="cm-pen${on ? ' on' : ''}" data-pen="${id}" aria-pressed="${on}" title="${esc(L.t('camp.m.penTip'))}">✎</button></div>`;
    };
    const col = si => `<div class="cm-side s${si}"><h3>${esc(L.team(CAMP.SIDES[si]))}</h3>${this.sideIds(si).map((id, i) => row(id, i, si)).join('')}</div>`;
    const sitting = e ? s.squad.filter(p => !e.everPlayed.has(p.id) || e.subbedOff.has(p.id)) : (cp.extra || []).map(id => s.player(id)).filter(Boolean);
    const watch = sitting.length ? `<div class="cm-out"><b>${L.t(e ? 'camp.m.watching' : 'camp.m.sitting')}</b> ${sitting.map(p => `<span class="cm-row mini${this.sel === p.id ? ' sel' : ''}" data-pid="${p.id}">${p.number}. ${esc(squadName(p, s.squad))}</span>`).join(' ')}</div>` : '';
    this.body.innerHTML = `<div class="cm-bar"><span>${L.t(half === 2 ? 'camp.m.half2' : 'camp.m.half1')}</span>
        <span class="cm-swaps">${L.t('camp.m.swaps', { n: CAMP.SWAPS - cp.swaps, m: CAMP.SWAPS })}</span>
        <span class="cm-pens">✎ ${L.t('camp.m.pens', { n: pen.length, m: CAMP.PENCIL })}</span></div>
      <div class="cm-cols">${col(0)}<div class="cm-vs">${e ? `${e.sides[0].score} : ${e.sides[1].score}` : 'vs'}</div>${col(1)}</div>${watch}
      <p class="cm-help">${L.t(this.sel ? (e && sitting.some(p => p.id === this.sel) ? 'camp.m.helpSelWatch' : 'camp.m.helpSel') : e ? 'camp.m.helpHt' : 'camp.m.help')}</p>`;
    document.getElementById('campm-title').textContent = 'BIBS_VS_SHIRTS.EXE — ' + fmtDate(s.calendar.date, { weekday: 'long', day: 'numeric', month: 'short' });
    const go = document.getElementById('campm-go'), q = document.getElementById('campm-quick');
    go.innerHTML = L.t(half === 2 ? 'camp.m.second' : 'camp.m.kick');
    q.hidden = half === 2;
    q.innerHTML = L.t('camp.m.quick');
    document.getElementById('campm-status').textContent = L.t(half === 2 ? 'camp.m.statusHt' : 'camp.m.status');
  }
  pick(id) {
    const s = this.ui.state, cp = s.dayState().camp, e = this.ui.engine;
    if (!this.sel) { this.sel = id; this.render(); return; }
    if (this.sel === id) { this.sel = null; this.render(); return; }
    const a = this.sel; this.sel = null;
    const slot = [a, id].find(x => String(x).startsWith('slot:')), kid = [a, id].find(x => !String(x).startsWith('slot:'));
    if (slot) {   // v3.31.1: a watching kid + an empty shirt → he comes on (not a swap); two empty shirts → nothing
      const [, si, i] = slot.split(':').map(Number), p = kid && kid !== slot ? s.player(kid) : null;
      if (e && p && !e.fillShirt(si, i, p)) { s.save(); this.ui.campRadarFromEngine(); this.ui.renderLiveRoster(); }
      this.render();
      return;
    }
    if (cp.swaps >= CAMP.SWAPS) { this.ui.alert(L.t('camp.swap.limit', { m: CAMP.SWAPS }), L.t('camp.m.title'), 'warn'); this.render(); return; }
    if (e) {   // half-time: both on the pitch → they change places; a kid sitting out can't come in (no substitutions here)
      const err = e.intraSwap(a, id);
      if (err) { this.render(); return; }
      cp.swaps++;
      for (const si of [0, 1]) { const g = e.sides[si].entries[0].p.id; if (!cp.gk.includes(g)) cp.gk.push(g); }
      s.save();
    } else {
      const err = s.campSwap(a, id);
      if (err) this.ui.alert(L.t(err, { m: CAMP.SWAPS }), L.t('camp.m.title'), 'warn');
    }
    if (e) this.ui.campRadarFromEngine(); else this.ui.prepareRadar();   // v3.31.1: at half-time the tokens follow the engine
    this.render();
  }
  pencil(id) {
    const s = this.ui.state, half = this.ht ? 2 : 1;
    if (!s.campPencil(id, half) && !(s.dayState().camp.pencil[half] || []).includes(id) && (s.dayState().camp.pencil[half] || []).length >= CAMP.PENCIL)
      this.ui.alert(L.t('camp.pen.full', { m: CAMP.PENCIL }), L.t('camp.m.title'), 'warn');
    this.render();
    this.ui.renderLiveRoster();
  }
  go(quick) {
    const ui = this.ui, s = ui.state, cp = s.dayState().camp;
    this.close();
    if (this.ui.engine) { ui.resumeMatch(); return; }
    cp.ready = true; cp.quick = !!quick;
    s.save();
    if (quick) { ui.onInstantSim(); return; }
    if (!ui.createEngine()) return;
    ui.engine.start();
    ui.renderAll();
  }
}

/* ---------- the internal match results: counters for everyone who played (no hidden skills) ---------- */
class CampResultsView {
  static COLS = ['num', 'name', 'side', 'min', 'pass', 'tackles', 'intercepts', 'drib', 'shots', 'goals', 'assists', 'saves', 'rating'];
  constructor(ui) {
    this.ui = ui;
    this.layer = document.getElementById('campr-layer');
    this.body = document.getElementById('campr-body');
    this.sort = { k: 'rating', dir: -1 };
    this.body.addEventListener('click', e => {
      const th = e.target.closest('th[data-sort]');
      if (!th) return;
      const k = th.dataset.sort;
      this.sort = { k, dir: this.sort.k === k ? -this.sort.dir : (k === 'name' || k === 'num' || k === 'side' ? 1 : -1) };
      this.render();
    });
    document.getElementById('campr-go').addEventListener('click', () => { this.close(); this.ui.closeMatchday(); });
  }
  get isOpen() { return !this.layer.hidden; }
  open(game = this.ui.state.camp?.games.at(-1)) { if (!game) return; this.game = game; this.layer.hidden = false; this.render(); }
  close() { this.layer.hidden = true; }
  val(r, k) {
    const s = this.ui.state, p = s.player(r.id) || s.globalPlayers.find(x => x.id === r.id);
    return { num: p?.number ?? 0, name: p ? squadName(p, s.squad.length ? s.squad : [p]) : '?' /* as shown in the row */, side: r.side, min: r.min, pass: r.passOk, tackles: r.tackles, intercepts: r.intercepts,
      drib: r.dribbleOk, shots: r.shots, goals: r.goals, assists: r.assists, saves: r.saves, rating: r.rating }[k];
  }
  render() {
    const s = this.ui.state, g = this.game, { k, dir } = this.sort;
    const rows = [...g.rows].sort((a, b) => { const x = this.val(a, k), y = this.val(b, k); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || this.val(a, 'num') - this.val(b, 'num'); });
    const head = CampResultsView.COLS.map(c => `<th data-sort="${c}" class="${c === k ? 'on ' + (dir > 0 ? 'up' : 'down') : ''}" title="${esc(L.t('camp.r.tip.' + c))}">${L.t('camp.r.' + c)}</th>`).join('');
    const body = rows.map(r => {
      const p = s.player(r.id) || s.globalPlayers.find(x => x.id === r.id), gone = !s.player(r.id);
      return `<tr data-pid="${gone ? '' : r.id}" class="${gone ? 'gone' : ''}"><td class="c">${p?.number ?? ''}</td><td class="nm">${esc(p ? squadName(p, s.squad.length ? s.squad : [p]) : '?')}${g.pencil.includes(r.id) ? ' <span class="cr-pen" title="' + esc(L.t('camp.r.penTip')) + '">\u{1F3BD}</span>' : ''}${r.gk ? ' <small class="cr-gk">' + L.t('camp.r.gk') + '</small>' : ''}</td>
        <td class="c side s${r.side}">${L.t('camp.r.side' + r.side)}</td><td class="c">${r.min}'</td><td class="c">${r.passOk}/${r.passFail}</td><td class="c">${r.tackles}</td><td class="c">${r.intercepts}</td>
        <td class="c">${r.dribbleOk}/${r.dribbleFail}</td><td class="c">${r.shots} <small>(${r.onTarget})</small></td><td class="c">${r.goals}</td><td class="c">${r.assists}</td><td class="c">${r.saves}</td>
        <td class="c rt">${r.rating.toFixed(1)}</td></tr>`;
    }).join('');
    this.body.innerHTML = `<div class="cr-score"><b>${esc(L.team(CAMP.SIDES[0]))}</b> ${g.score[0]} : ${g.score[1]} <b>${esc(L.team(CAMP.SIDES[1]))}</b></div>
      <div class="cr-wrap sunken"><table class="grid cr-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
      <p class="cr-help">${L.t('camp.r.help')}</p>`;
    document.getElementById('campr-title').textContent = L.t('camp.r.title') + ' — ' + fmtDate(g.date, { day: 'numeric', month: 'short' });
  }
}

/* ---------- the season registration (roster-board.webp) ---------- */
class CampRegisterView {
  constructor(ui) {
    this.ui = ui;
    this.layer = document.getElementById('creg-layer');
    this.picks = [];
    const art = document.getElementById('creg-art');
    art.addEventListener('error', () => this.layer.classList.add('no-art'));
    art.src = CAMP.IMG.BOARD;
    this.layer.addEventListener('click', e => {
      const add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]'), back = e.target.closest('[data-back]');
      if (e.target.closest('[data-info]')) return;
      if (add) this.toggle(add.dataset.add);
      else if (rm) this.toggle(rm.dataset.rm);
      else if (back) { if (this.ui.state.campReturn(back.dataset.back)) { this.ui.renderAll(); this.render(); } }
    });
    document.getElementById('creg-go').addEventListener('click', () => this.submit());
    document.getElementById('creg-x').addEventListener('click', () => this.close());
    document.addEventListener('keydown', e => {
      if (!this.isOpen || e.key !== 'Escape' || this.ui.modal.isOpen) return;
      e.preventDefault(); e.stopImmediatePropagation(); this.close();
    }, true);
  }
  get isOpen() { return !this.layer.hidden; }
  get forced() { return this.ui.state.campDeadlineDue(); }
  open() {
    const s = this.ui.state;
    if (!s.camp?.open || this.ui.engine && !this.ui.engine.finished) return;
    this.picks = this.picks.filter(id => s.player(id));
    this.layer.hidden = false;
    this.render();
  }
  close() { if (this.forced && this.ui.state.camp?.open) return; this.layer.hidden = true; }
  toggle(id) {
    const i = this.picks.indexOf(id);
    if (i >= 0) this.picks.splice(i, 1); else if (this.picks.length < CAMP.MAX) this.picks.push(id);
    this.render();
  }
  render() {
    const ui = this.ui, s = ui.state, kids = [...s.squad].sort((a, b) => a.number - b.number);
    const cl = p => (p.clues || []).filter(c => c.source === 'camp').length;
    const left = kids.map(p => { const a = s.campAvg(p.id), on = this.picks.includes(p.id);
      return `<div class="cg-row${on ? ' on' : ''}${s.campKeeperCand(p) ? ' gk' : ''}" data-add="${p.id}" role="button" tabindex="0"><span class="num">${p.number}</span><span class="portrait sm">${p.portraitSvg}</span>
        <span class="cg-name">${esc(squadName(p, s.squad))}${ui.infoBtn(p)}</span><span class="cg-tag">${p.tag ? L.t('tag.pos.' + p.tag) : '—'}</span>
        <span class="cg-n" title="${esc(L.t('camp.g.nTip'))}">${a.n}</span><span class="cg-avg" title="${esc(L.t('camp.g.avgTip'))}">${a.avg == null ? '—' : a.avg.toFixed(1)}</span>
        <span class="cg-cl" title="${esc(L.t('camp.g.clTip'))}">${cl(p) ? '\u{1F3BD}' + cl(p) : ''}</span></div>`; }).join('');
    const board = Array.from({ length: CAMP.MAX }, (_, i) => { const p = s.player(this.picks[i]);
      return `<div class="cg-line${p ? ' set' : ''}"${p ? ` data-rm="${p.id}" role="button" tabindex="0"` : ''}><i>${i + 1}</i>${p ? `<b>${esc(L.name(p.name))}</b>` : ''}</div>`; }).join('');
    const n = this.picks.length, blk = s.campRegisterBlock(this.picks), forced = this.forced;
    const back = forced && s.squad.length < CAMP.MIN ? s.campReturnable() : [];
    document.getElementById('creg-left').innerHTML = `<div class="cg-head"><span>#</span><span></span><span>${L.t('team.colName')}</span><span>${L.t('team.colRole')}</span><span>${L.t('camp.g.n')}</span><span>${L.t('camp.g.avg')}</span><span>\u{1F3BD}</span></div>${left}`
      + (back.length ? `<div class="cg-back"><b>${L.t('camp.g.back')}</b>${back.map(x => `<button type="button" class="btn small" data-back="${x.id}">${esc(L.name(x.name))} · ${x.avg?.avg == null ? '—' : x.avg.avg.toFixed(1)}</button>`).join('')}</div>` : '');
    document.getElementById('creg-board').innerHTML = board;
    document.getElementById('creg-count').textContent = L.t('camp.g.count', { n, a: CAMP.MIN, b: CAMP.MAX });
    document.getElementById('creg-count').classList.toggle('ok', !blk);
    document.getElementById('creg-dead').hidden = !forced;
    document.getElementById('creg-x').hidden = forced;
    const go = document.getElementById('creg-go');
    go.disabled = !!blk; go.innerHTML = L.t('camp.g.go');
    document.getElementById('creg-status').textContent = blk ? L.t(blk + '.why', { a: CAMP.MIN, b: CAMP.MAX }) : L.t('camp.g.ready', { n });
  }
  submit() {
    const ui = this.ui, s = ui.state;
    if (s.campRegisterBlock(this.picks)) return;
    ui.modal.show({ title: L.t('camp.g.title'), icon: 'warn', html: `<p>${esc(L.t('camp.g.confirm'))}</p>`, buttons: [
      { label: L.t('camp.g.yes'), primary: true, onClick: () => this.commit() },
      { label: L.t('squad.cancel') },
    ] });
  }
  commit() {
    const ui = this.ui, s = ui.state;
    if (!s.campRegister(this.picks)) return;
    this.picks = [];
    this.layer.hidden = true;
    ui.prepareMatch();
    ui.renderAll();
    ui.show('dash');
  }
}
