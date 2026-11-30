/* =========================================================
   v2.6 — LOCKER ROOM ("LOCKER_ROOM.EXE", This Is the Police style roll call)
   Training days: START DAY → here → Proceed → training plan → END DAY.
   Match days: matchday dialog / Match tab → here → Proceed → Match screen.
   Arrivals are rolled once per day (GameState.runLocker). Kids who don't turn up are locked out of the
   XI, the bench and the training until the next morning. An empty locker can be investigated for 1 AP.
   ========================================================= */
class LockerRoom {
  static NOTE = { injury: '✚', suspended: '▮', home: '⌂', exhausted: 'Zz', skipped: '?', excused: '\u2302', overload: '\u270E', world: '\u2726' };   // v3.13: ✎ school / not recovered
  constructor(ui) {
    this.ui = ui;
    this.layer = document.getElementById('locker-room-view');
    this.grid = document.getElementById('lr-grid');
    document.getElementById('lr-x').addEventListener('click', () => this.close());
    document.getElementById('lr-proceed').addEventListener('click', () => this.proceed());
    document.getElementById('lr-fees').addEventListener('click', e => {   // v3.15: [ Remind ] (free)
      if (e.target.closest('[data-remind-all]:not([disabled])')) { if (this.state.remindAllFees()) this.render(); return; }   // v3.17
      const b = e.target.closest('[data-remind]');
      if (b && this.state.remindFee(b.dataset.remind)) this.render();
    });
    this.grid.addEventListener('click', e => {
      if (e.target.closest('[data-info]')) return;   // v2.7: the [i] opens the profile, not the roll call
      if (this.requestPending) return;               // v2.8: answer the kid first
      const box = e.target.closest('.lk.empty');
      if (box) this.investigate(box.dataset.pid);
    });
    document.addEventListener('keydown', e => {
      if (!this.isOpen || e.key !== 'Escape' || !this.ui.events.view.layer.hidden) return;
      e.preventDefault(); e.stopImmediatePropagation(); this.close();
    }, true);
  }
  get isOpen() { return !this.layer.hidden; }
  get state() { return this.ui.state; }

  /** Opens the room; the first time today the arrivals are rolled and the doors open one by one. */
  open() {
    const s = this.state;
    if (this.ui.modalLock) return;   // v3.5
    if (!(s.phase === 'matchday' || (s.phase === 'calendar' && this.ui.dayInfo(s.calendar.date).kind === 'training'))) return;
    if (this.ui.events.active) { this.ui.events.open(); return; }
    if (s.phase === 'calendar' && !s.weekState().confirmed) { this.ui.planner.open(); return; }   // v3.13: the plan comes first (v3.17: with the briefing + cash desk inside)
    if (s.kassaDue()) { this.ui.kassa.open(); return; }   // v3.15: KASSA.EXE first at the month's first stop
    if (!s.dayState().briefed) { this.ui.briefing.open(); return; }   // v2.8: morning briefing first
    this.ui.modal.close();   // v2.7: an open profile may stay — it sits above the room
    const lk = s.runLocker(s.phase === 'calendar');
    const reveal = !lk.revealed;
    lk.revealed = true;
    s.save();
    this.render(reveal);
    this.layer.hidden = false;
    document.getElementById('lr-proceed').focus();
    this.maybeRequest(reveal ? 1300 : 0);   // v2.8: a kid interrupts before you can look around
  }
  /** v2.8 excuse first, then v3.6 the out-of-position request (dropped if that kid is no longer here). */
  get pendingRequest() {
    const lk = this.state.dayState().locker;
    if (!lk) return null;
    if (lk.newbie && !lk.newbie.done && this.state.campNewbieToday()) return { id: 'newbie', r: lk.newbie };   // v3.31.1: "Coach, can I join?" first
    if (lk.request && !lk.request.done) return { id: 'excuse', r: lk.request };
    const pr = lk.posRequest;
    if (pr && !pr.done) {
      if (!lk.absent[pr.pid] && this.state.player(pr.pid)) return { id: 'posreq', r: pr };
      pr.done = true;
    }
    const cr = lk.capRequest, s = this.state;   // v3.8 captain's word (initiatives / resignation), only while he still wears the armband
    if (cr && !cr.done) {
      const here = id => id && !lk.absent[id] && s.player(id);
      if (s.duties.captain === cr.pid && here(cr.pid) && (cr.kind === 'resign' || here(cr.mate)))
        return { id: 'cap' + cr.kind, r: cr, cast: cr.kind === 'resign' ? { kid: cr.pid, ...(here(cr.hint) ? { hint: cr.hint } : {}) } : { kid: cr.pid, mate: cr.mate } };
      cr.done = true;
    }
    const pk = s.promiseCardKid();   // v3.22: the promise card — after the roll call, before Proceed
    if (pk && !lk.absent[pk.id]) return { id: 'promise', r: { pid: pk.id }, cast: { kid: pk.id } };
    return null;
  }
  get requestPending() { return !!this.pendingRequest; }
  maybeRequest(delay) {
    if (!this.requestPending) return;
    clearTimeout(this.reqTimer);
    this.reqTimer = setTimeout(() => {
      const q = this.pendingRequest;
      if (!this.isOpen || !q || this.ui.events.active) return;
      this.ui.profile.close();
      if (q.id === 'newbie') { this.ui.campNewbieAsk(); return; }   // v3.31.1: the camp's own talk (not an event)
      this.ui.events.fire(q.id, this.state.calendar.date, { cast: q.cast || { kid: q.r.pid } });
    }, delay);
  }
  close() { this.layer.hidden = true; this.ui.tutorial?.refresh('locker'); this.ui.renderDash(); }

  render(reveal = false) {
    const s = this.state, lk = s.dayState().locker;
    if (!lk) return;
    const match = s.phase === 'matchday', ctx = match ? s.matchContext() : null;
    const squad = [...s.squad].sort((a, b) => a.number - b.number);
    const present = squad.filter(p => !lk.absent[p.id]).length;
    this.grid.classList.toggle('many', squad.length >= CAMP.COMPACT_FROM);   // v3.31: the camp — compact lockers, 18 without scrolling
    this.grid.classList.toggle('packed', squad.length > CAMP.ARRIVE + CAMP.LATE);   // v3.31.1: 19–22 → 11 columns, still two rows
    this.grid.innerHTML = squad.map((p, i) => {
      const why = lk.absent[p.id], checked = lk.checked.includes(p.id), delay = reveal ? `style="animation-delay:${i * 70}ms"` : '';
      const plate = `<div class="lk-plate"><span class="lk-no">${p.number}</span>${this.ui.infoBtn(p)}<span class="pos ${p.position || 'none'}">${L.pos(p.position)}</span></div>`;   // v2.7: [i] / right-click → profile
      if (!why) {
        const e = Math.round(p.energy);
        return `<div class="lk here${reveal ? ' rv' : ''}" ${delay} data-pid="${p.id}">${plate}
          <div class="lk-in"><span class="portrait lk-face">${p.portraitSvg}</span></div>
          <div class="lk-name">${esc(squadName(p, s.squad))}</div>
          <div class="energy ${this.ui.energyClass(e)}"><i style="width:${e}%"></i><span>${e}%</span></div></div>`;
      }
      const load = why === 'overload' || why.startsWith('world:');   // v3.13: weekly load / v3.14: school or city event — known at once, no roll call (not truancy)
      const note = checked || load ? `<div class="lk-note open">${load ? (why === 'overload' || why === 'world:tests' ? LockerRoom.NOTE.overload : LockerRoom.NOTE.world) + ' ' : ''}${esc(L.t('lr.short.' + why))}</div>`
        : `<div class="lk-note">${LockerRoom.NOTE[why] && why !== 'skipped' && why !== 'exhausted' ? LockerRoom.NOTE[why] : '?'}</div>`;
      const can = !checked && !load && s.ap > 0;
      return `<div class="lk empty${reveal ? ' rv' : ''}${checked || load ? ' checked' : ''}${load ? ' load' : ''}${can ? ' can' : ''}" ${delay} data-pid="${p.id}" role="button" tabindex="0"
          title="${esc(checked || load ? L.t('lr.short.' + why) : can ? L.t('lr.investigate') : L.t('lr.noAp'))}">${plate}
        <div class="lk-in dark">${note}</div>
        <div class="lk-name">${esc(squadName(p, s.squad))}</div><div class="lk-miss">${L.t('lr.missing')}</div></div>`;
    }).join('');
    document.getElementById('lr-title').textContent = 'LOCKER_ROOM.EXE — ' + fmtDate(s.calendar.date, { weekday: 'long', day: 'numeric', month: 'short' });
    document.getElementById('lr-head').innerHTML = `
      <span class="lr-kind ${match ? 'k-match' : 'k-training'}">${match ? (ctx?.intra ? L.t('lr.kindIntra') : L.t('lr.kindMatch', { o: esc(L.team(ctx?.opp.name || '')) })) : L.t('lr.kindTraining')}</span>
      <span class="lr-count${present < 11 ? ' low' : ''}">${L.t('lr.arrived', { n: present, t: squad.length })}</span>
      <span class="lr-ap" title="${esc(L.t('ap.tip'))}">${L.t('ap.left')} <b>${s.ap}/${this.ui.apTotal()}</b></span>`;   // v3.13: weekly wallet
    const came = !match && lk.came && s.player(lk.came.a) && s.player(lk.came.b) ? lk.came : null, warn = match ? s.lockerBondWarning() : null;   // v3.25
    const nm = id => esc(L.name(s.player(id).name));
    if (came || warn) document.getElementById('lr-head').insertAdjacentHTML('beforeend', `<span class="lr-bond">${came
      ? L.t('lr.bond.came', { a: nm(came.a), b: nm(came.b) })
      : L.t('lr.bond.warn', { a: nm(warn.a), b: nm(warn.b), l: L.t('lr.bond.line.' + warn.line), d: esc(fmtDate(warn.date, { weekday: 'long' })) })}</span>`);
    this.renderFees(match, squad, lk);   // v3.15
    document.getElementById('lr-proceed').innerHTML = L.t('lr.toPitch');   // v2.8: [ HEAD TO PITCH ]
    document.getElementById('lr-status').textContent = L.t(present < 11 ? 'lr.statusShort' : 'lr.status');
    this.ui.tutorial?.refresh('locker');   // v3.31.1: camp.newbie
  }

  /** v3.15: the "Fees" panel on training days of the month (after the fee day): ✓ paid / ✗ owes / waived / ½, free [ Remind ]. */
  renderFees(match, squad, lk) {
    const s = this.state, f = s.fees, box = document.getElementById('lr-fees');
    const show = !match && f && f.started && f.month === s.monthOf();
    box.hidden = !show;
    if (!show) { box.innerHTML = ''; return; }
    const got = Object.values(f.got || {}).reduce((a, b) => a + b, 0), paid = squad.filter(p => f.status[p.id] === 'paid').length;
    const mark = { paid: '&#10003;', owed: '&#10007;', waived: '&ndash;', half: '&frac12;' };
    const canAll = squad.some(p => s.remindable(p.id));   // v3.17: [ Remind everyone ]
    box.innerHTML = `<div class="lrf-head"><b>${L.t('fee.title')}</b> <span>${L.t('fee.sum', { m: '$' + f.amount, p: paid, t: squad.length, g: '$' + got })}</span>`
      + `<button type="button" class="btn lrf-btn lrf-all" id="lrf-all" data-remind-all="1"${canAll ? '' : ' disabled'} title="${esc(L.t('fee.remindAllTip'))}">${L.t('fee.remindAll')}</button></div><div class="lrf-list">`
      + squad.map(p => {
        const st = f.status[p.id] || 'owed', here = !lk.absent[p.id], owes = s.feeOwes(p.id), rem = f.reminded[p.id];
        const btn = owes && here ? (rem ? `<small class="lrf-rem">${L.t('fee.reminded')}</small>` : `<button type="button" class="btn lrf-btn" data-remind="${p.id}">${L.t('fee.remind')}</button>`) : '';
        return `<div class="lrf-row st-${st}${here ? '' : ' away'}" title="${esc(L.t('fee.st.' + st))}"><i>${mark[st] || '?'}</i><span>${p.number}. ${esc(squadName(p, s.squad))}</span>${btn}</div>`;
      }).join('') + '</div>';
  }

  /** Roll call: 1 AP, a short phone call about one empty locker. */
  investigate(pid) {
    const s = this.state, lk = s.dayState().locker;
    if (!lk || !lk.absent[pid] || lk.absent[pid] === 'overload' || lk.absent[pid].startsWith('world:') || lk.checked.includes(pid) || this.ui.events.active) return;   // v3.13: no roll call for 'overload'
    if (!s.spendAP()) { document.getElementById('lr-status').textContent = L.t('lr.noAp'); return; }
    lk.checked.push(pid);
    s.save();
    this.ui.renderBudget();
    this.render();
    this.ui.events.fire('rollcall', s.calendar.date, { cast: { kid: pid } });
  }

  /** Proceed: only the kids who came move on (absent starters are replaced), then plan / match. */
  proceed() {
    const s = this.state, lk = s.dayState().locker;
    if (!lk || this.ui.events.active) return;
    if (this.requestPending) { this.maybeRequest(0); return; }   // v2.8
    lk.done = true;
    s.xiAutoDiary(s.ensureAvailableXI());
    const miss = Object.keys(lk.absent).length;
    s.addDiary({ date: s.calendar.date, key: miss ? 'lr.diary' : 'lr.diaryAll', vars: { n: s.squad.length - miss, t: s.squad.length,
      s: { list: Object.keys(lk.absent).map(pid => ({ pid })) } }, cls: 'tr' });
    s.save();
    this.layer.hidden = true;
    this.ui.prepareMatch();
    this.ui.renderAll();
    this.ui.show(s.phase === 'matchday' ? 'match' : 'dash');
    if (s.phase === 'matchday' && s.matchContext()?.intra) this.ui.campMatch.open();   // v3.31: Bibs vs Shirts — the split first
  }
}
